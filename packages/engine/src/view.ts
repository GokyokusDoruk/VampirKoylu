// Oyuncuya özel görünüm ve anlatıcı müziği. Başkasının rolü yalnızca kurallar izin verdiğinde görünür.
import { eligibleVoters, nightOptions, revengeOptions } from "./game.ts";
import type { MusicPlan, MusicState } from "./narration.ts";
import type { GameView, PhaseView } from "./protocol.ts";
import { ROLES } from "./roles.ts";
import type { GameState, PlayerId, RevealCategory, RoleId } from "./types.ts";

export interface PublicStatus {
  alive: boolean;
  revealed: RevealCategory | null;
}

/** Herkesin gördüğü canlı/ölü durumu ve ölülerin açıklanan kategorisi (S1). */
export function publicStatus(state: GameState): Record<PlayerId, PublicStatus> {
  const out: Record<PlayerId, PublicStatus> = {};
  for (const p of Object.values(state.players)) {
    out[p.id] = { alive: p.alive, revealed: p.alive ? null : ROLES[p.role].reveal };
  }
  // Ölümü şu an açıklanan oyuncunun kategorisi açıklama ekranıyla birlikte görünür; diğerleri zaten ölü.
  return out;
}

export function viewFor(state: GameState, playerId: PlayerId): GameView | null {
  const me = state.players[playerId];
  if (!me) return null;
  const over = state.phase.kind === "GAME_OVER";
  const allRoles: Record<PlayerId, RoleId> | null =
    !me.alive || over ? Object.fromEntries(Object.values(state.players).map((p) => [p.id, p.role])) : null;

  return {
    round: state.round,
    phase: phaseView(state, playerId),
    me: { role: me.role, alive: me.alive, knownAllies: knownAllies(state, playerId), note: state.notes?.[playerId] ?? null },
    allRoles,
  };
}

function knownAllies(state: GameState, playerId: PlayerId): PlayerId[] {
  const me = state.players[playerId]!;
  if (me.role === "VAMPIR") return state.order.filter((id) => id !== playerId && state.players[id]!.role === "VAMPIR");
  if (me.loverId) return [me.loverId];
  return [];
}

function phaseView(state: GameState, playerId: PlayerId): PhaseView {
  const me = state.players[playerId]!;
  const p = state.phase;
  switch (p.kind) {
    case "SETUP": {
      let reveal: PlayerId[] | null = null;
      if ((p.step === "VAMPIRES_LOOK" && me.role === "VAMPIR") || (p.step === "LOVERS_LOOK" && me.role === "SEVGILI")) reveal = knownAllies(state, playerId);
      const look = p.step === "VAMPIRES_LOOK" || p.step === "LOVERS_LOOK";
      const acknowledged = look ? (state.lookAcks ?? []).includes(playerId) : state.acknowledged.includes(playerId);
      return { kind: "SETUP", step: p.step, endsAt: p.endsAt, acknowledged, reveal };
    }
    case "DAY": {
      const day = state.day;
      const eligible = eligibleVoters(state);
      const open = p.stage === "OPEN";
      return {
        kind: "DAY",
        stage: p.stage,
        endsAt: p.endsAt,
        lastCall: day?.lastCall ?? false,
        drunkId: p.stage === "DRUNK" ? (day?.drunk ?? null) : null,
        canVote: open && eligible.includes(playerId) && day?.votes[playerId] === undefined,
        myVote: day?.votes[playerId] ?? null,
        drunk: day?.drunk === playerId,
        votedCount: day ? eligible.filter((id) => day.votes[id] !== undefined).length : 0,
        eligibleCount: eligible.length,
        // Açık oylamada kim kime oy verdi herkes görür; kapalıda hiç gösterilmez.
        votes: state.config.votingMode === "OPEN" && day ? { ...day.votes } : null,
        tally: countVotes(day?.votes ?? {}),
        canFire: open && me.alive && me.role === "AVCI" && !state.hunterBulletUsed,
      };
    }
    case "HUNTER_AIM":
      return { kind: "HUNTER_AIM", endsAt: p.endsAt, hunterId: p.hunterId, amHunter: p.hunterId === playerId };
    case "VOTE_REVEAL": {
      // "Oylama bitti" ekranında sonuç henüz gönderilmez; kapalı oylamada sayılar hiç gönderilmez.
      if (p.stage === "CLOSED") return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result: { kind: "NO_VOTES" } };
      const r = p.result;
      const result = state.config.votingMode === "OPEN" || r.kind === "NO_VOTES" ? r : { ...r, counts: {} };
      return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result };
    }
    case "NIGHT": {
      const night = state.night;
      const myTurnActive = p.stage === "ACT" && me.alive && ROLES[me.role].nightTurn === p.turn && night !== null;
      let myTurn: Extract<PhaseView, { kind: "NIGHT" }>["myTurn"] = null;
      if (myTurnActive && night) {
        const allyPicks =
          p.turn === "VAMPIR"
            ? Object.fromEntries(Object.entries(night.vampireVotes).filter(([v]) => v !== playerId && state.players[v]!.alive))
            : null;
        const myPick =
          p.turn === "VAMPIR"
            ? (night.vampireVotes[playerId] ?? null)
            : p.turn === "DUKTUR"
              ? night.protect
              : p.turn === "POLIS"
                ? (night.seer?.target ?? null)
                : p.turn === "SARHOS"
                  ? night.drunk
                  : (night.watch?.target ?? null);
        const result =
          p.turn === "POLIS" && night.seer
            ? { kind: "SEER" as const, target: night.seer.target, result: night.seer.result }
            : p.turn === "BEKCI" && night.watch
              ? { kind: "WATCH" as const, target: night.watch.target, seen: night.watch.seen }
              : null;
        const needsConfirm = true;
        const confirmedList = night.confirmed ?? [];
        const pendingPick = night.pending?.[playerId] ?? null;
        myTurn = {
          options: nightOptions(state, playerId),
          myPick: p.turn !== "VAMPIR" && !confirmedList.includes(playerId) ? pendingPick : myPick,
          needsConfirm,
          confirmed: confirmedList.includes(playerId),
          alliesConfirmed: p.turn === "VAMPIR" ? confirmedList.filter((v) => v !== playerId) : [],
          allyPicks,
          result,
        };
      }
      return { kind: "NIGHT", turn: p.turn, stage: p.stage, endsAt: p.endsAt, myTurn };
    }
    case "DAWN": {
      const shown = p.stage === "RESULT";
      return {
        kind: "DAWN",
        stage: p.stage,
        endsAt: p.endsAt,
        doctorSaved: shown && p.doctorSaved,
        nobodyDied: shown && p.deaths.length === 0 && !p.doctorSaved,
      };
    }
    case "DEATH_CHAIN": {
      return {
        kind: "DEATH_CHAIN",
        endsAt: p.endsAt,
        frame: p.chain.frame,
        revenge:
          p.chain.activeRevenge !== null
            ? { enisteId: p.chain.activeRevenge, amEniste: p.chain.activeRevenge === playerId, options: revengeOptions(state) }
            : null,
      };
    }
    case "GAME_OVER":
      return { kind: "GAME_OVER", result: p.result };
  }
}

/** Anlatıcı telefonda şu an çalması gerekenler (docs/02 §8): arka fon + öne çıkan ses. */
export function musicFor(state: GameState): MusicPlan | null {
  const p = state.phase;
  const c = state.config;
  const loop = (cue: MusicState["cue"], volume: number, since: number): MusicState => ({ cue, loop: true, volume, maxMs: null, since });
  const once = (cue: MusicState["cue"], since: number, plays = 1, volume = 1, maxMs: number | null = null): MusicState => ({
    cue,
    loop: false,
    volume,
    maxMs,
    plays,
    since,
  });
  switch (p.kind) {
    case "DAY": {
      // Anons sırasında müzik yok; sarhoş duyurusunda onun şarkısı; sayaç açılınca gündüz sesi (1 tekrar).
      if (p.stage === "INTRO") return null;
      if (p.stage === "DRUNK") return { bed: null, fx: once("DRUNK_DAY", state.phaseStartedAt) };
      return {
        bed: loop("DAY_LOOP", 0.5, state.phaseStartedAt),
        fx: once("DAY_INTRO", state.day?.openedAt ?? state.phaseStartedAt),
      };
    }
    case "NIGHT": {
      // Gece arka fonu %75 kısık.
      const nightBed = loop("NIGHT_AMBIENCE", 0.25, state.nightStartedAt ?? state.phaseStartedAt);
      if (p.stage !== "ACT") return { bed: nightBed, fx: null };
      const ending = (m: MusicState): MusicState => ({ ...m, until: p.endsAt }); // tur biterken kısılarak
      if (p.turn === "DUKTUR") return { bed: ending(loop("DOCTOR_THEME", 1, state.phaseStartedAt)), fx: null };
      if (p.turn === "POLIS") return { bed: nightBed, fx: ending(once("POLICE_THEME", state.phaseStartedAt)) };
      if (p.turn === "SARHOS") return { bed: nightBed, fx: ending(once("DRUNK_TURN", state.phaseStartedAt)) };
      if (p.turn === "BEKCI") return { bed: nightBed, fx: ending(once("WATCHMAN_THEME", state.phaseStartedAt)) };
      return { bed: nightBed, fx: null };
    }
    case "VOTE_REVEAL":
      return { bed: null, fx: p.stage === "SUSPENSE" ? once("DOCTOR_THEME", state.phaseStartedAt, 1, 1, c.lynchSuspenseMs) : null };
    case "DAWN": {
      if (p.stage === "WAKE") return null; // "gece bitti" anonsu
      // Duktur hayat kurtardıysa yüksek sesle alkış; vampirler öldürdüyse "gece ölünce" sesi.
      if (p.doctorSaved) return { bed: null, fx: once("APPLAUSE", state.phaseStartedAt, 3, 1.6) };
      if (p.deaths.length > 0) return { bed: null, fx: once("NIGHT_KILL", state.phaseStartedAt, 2) };
      return null;
    }
    case "DEATH_CHAIN": {
      const snd = p.chain.sound;
      if (!snd) return null;
      // Zincirin son ekranındaysak ses o ekranla birlikte kısılarak biter.
      const last = p.chain.frame?.kind === "VAMPIRES_LEFT" ? p.endsAt : null;
      return { bed: null, fx: { ...once(snd.cue, snd.since, snd.plays ?? 2, 1, snd.maxMs ?? null), until: last } };
    }
    default:
      return null;
  }
}

/** Hedef başına oy sayısı. */
function countVotes(votes: Record<PlayerId, PlayerId>): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const target of Object.values(votes)) out[target] = (out[target] ?? 0) + 1;
  return out;
}
