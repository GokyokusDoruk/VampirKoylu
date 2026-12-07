// Oyuncuya özel görünüm ve anlatıcı müziği. Başkasının rolü yalnızca kurallar izin verdiğinde görünür.
import { decoyOptions, eligibleVoters, nightOptions, revengeOptions } from "./game.ts";
import type { MusicPlan, MusicState } from "./narration.ts";
import type { GameView, PhaseView } from "./protocol.ts";
import { ROLES } from "./roles.ts";
import type { GameState, NightTurnKind, PlayerId, RevealCategory, RoleId, SeerResult } from "./types.ts";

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
      const myTurnActive = p.stage === "ACT" && me.alive && ROLES[me.role].nightTurn === p.turn && state.night !== null;
      const myTurn = myTurnActive ? { ...turnView(state, playerId, p.turn, true), needsConfirm: true } : null;
      return { kind: "NIGHT", turn: p.turn, stage: p.stage, endsAt: p.endsAt, myTurn };
    }
    case "NIGHT_CHAOS": {
      const role = ROLES[me.role].nightTurn;
      let myTurn: Extract<PhaseView, { kind: "NIGHT_CHAOS" }>["myTurn"] = null;
      if (me.alive && state.night) {
        if (p.stage === "ACT") myTurn = { turn: role, ...turnView(state, playerId, role, false) };
        // Bekçi'nin sonucu tüm hamleler belli olunca sonuç ekranında görünür.
        else if (p.stage === "RESULT" && role === "BEKCI") myTurn = { turn: role, ...turnView(state, playerId, role, true) };
      }
      return { kind: "NIGHT_CHAOS", stage: p.stage, endsAt: p.endsAt, myTurn };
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
      // Gündüz müziği yok: yalnızca sarhoş duyurusunda onun şarkısı çalar; tartışma sessizdir.
      if (p.stage === "DRUNK") return { bed: null, fx: once("DRUNK_DAY", state.phaseStartedAt) };
      return null;
    }
    case "NIGHT": {
      // Gece arka fonu %75 kısık.
      const nightBed = loop("NIGHT_AMBIENCE", 0.25, state.nightStartedAt ?? state.phaseStartedAt);
      if (p.stage !== "ACT") return { bed: nightBed, fx: null };
      const ending = (m: MusicState): MusicState => ({ ...m, until: p.endsAt }); // tur biterken kısılarak
      if (p.turn === "DUKTUR") return { bed: ending(loop("DOCTOR_THEME", 1, state.phaseStartedAt)), fx: null };
      if (p.turn === "SARHOS") return { bed: nightBed, fx: ending(once("DRUNK_TURN", state.phaseStartedAt)) };
      return { bed: nightBed, fx: null };
    }
    case "NIGHT_CHAOS":
      // Kaos gecesinde rol şarkıları yok: yalnızca gece fonu.
      return { bed: loop("NIGHT_AMBIENCE", 0.25, state.nightStartedAt ?? state.phaseStartedAt), fx: null };
    case "VOTE_REVEAL":
      return { bed: null, fx: p.stage === "SUSPENSE" ? once("DOCTOR_THEME", state.phaseStartedAt, 1, 1, c.lynchSuspenseMs) : null };
    case "DAWN": {
      if (p.stage === "WAKE") return null; // "gece bitti" anonsu
      // Duktur hayat kurtardıysa yüksek sesle alkış; vampirler öldürdüyse "gece ölünce" sesi.
      if (p.doctorSaved) return { bed: null, fx: once("APPLAUSE", state.phaseStartedAt, 3, 1.6) };
      if (p.deaths.length > 0) return { bed: null, fx: once("NIGHT_KILL", state.phaseStartedAt, 1) };
      return null;
    }
    case "DEATH_CHAIN": {
      const snd = p.chain.sound;
      if (!snd) return null;
      // Zincirin son ekranındaysak ses o ekranla birlikte kısılarak biter.
      const last = p.chain.frame?.kind === "FAREWELL" ? p.endsAt : null;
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

type TurnBody = {
  options: PlayerId[];
  myPick: PlayerId | null;
  confirmed: boolean;
  alliesConfirmed: PlayerId[];
  allyPicks: Record<PlayerId, PlayerId> | null;
  result: { kind: "SEER"; target: PlayerId; result: SeerResult } | { kind: "WATCH"; target: PlayerId; seen: PlayerId | null } | null;
};

/**
 * Gece seçim ekranının gövdesi. turn=null: rolü olmayanın sahte seçimi (kaos modu).
 * showWatch: Bekçi'nin sonucu gösterilsin mi (sıralı gecede seçer seçmez; kaosta gece sonunda).
 */
function turnView(state: GameState, playerId: PlayerId, turn: NightTurnKind | null, showWatch: boolean): TurnBody & { needsConfirm: true } {
  const night = state.night!;
  const confirmedList = night.confirmed ?? [];
  const confirmed = confirmedList.includes(playerId);
  const pending = night.pending?.[playerId] ?? null;
  if (!turn) {
    return { options: decoyOptions(state, playerId), myPick: pending, needsConfirm: true, confirmed, alliesConfirmed: [], allyPicks: null, result: null };
  }
  const allyPicks =
    turn === "VAMPIR"
      ? Object.fromEntries(Object.entries(night.vampireVotes).filter(([v]) => v !== playerId && state.players[v]!.alive))
      : null;
  const recorded =
    turn === "VAMPIR"
      ? (night.vampireVotes[playerId] ?? null)
      : turn === "DUKTUR"
        ? night.protect
        : turn === "POLIS"
          ? (night.seer?.target ?? null)
          : turn === "SARHOS"
            ? night.drunk
            : (night.watch?.target ?? null);
  const result =
    turn === "POLIS" && night.seer
      ? { kind: "SEER" as const, target: night.seer.target, result: night.seer.result }
      : turn === "BEKCI" && night.watch && showWatch
        ? { kind: "WATCH" as const, target: night.watch.target, seen: night.watch.seen }
        : null;
  return {
    options: nightOptions(state, playerId),
    myPick: turn !== "VAMPIR" && !confirmed ? pending : recorded,
    needsConfirm: true,
    confirmed,
    alliesConfirmed: turn === "VAMPIR" ? confirmedList.filter((v) => v !== playerId) : [],
    allyPicks,
    result,
  };
}
