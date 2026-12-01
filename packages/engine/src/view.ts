// Oyuncuya özel görünüm ve anlatıcı müziği. Başkasının rolü yalnızca kurallar izin verdiğinde görünür.
import { eligibleVoters, nightOptions, revengeOptions } from "./game.ts";
import type { MusicState } from "./narration.ts";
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
    me: { role: me.role, alive: me.alive, knownAllies: knownAllies(state, playerId) },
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
      if (p.step === "VAMPIRES_LOOK" && me.role === "VAMPIR") reveal = knownAllies(state, playerId);
      if (p.step === "LOVERS_LOOK" && me.loverId) reveal = [me.loverId];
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
        canVote: open && eligible.includes(playerId) && day?.votes[playerId] === undefined,
        myVote: day?.votes[playerId] ?? null,
        drunk: day?.drunk === playerId,
        votedCount: day ? eligible.filter((id) => day.votes[id] !== undefined).length : 0,
        eligibleCount: eligible.length,
        // Açık oylamada kim kime oy verdi herkes görür; kapalıda hiç gösterilmez.
        votes: state.config.votingMode === "OPEN" && day ? { ...day.votes } : null,
        canFire: open && me.alive && me.role === "AVCI" && !state.hunterBulletUsed,
      };
    }
    case "HUNTER_AIM":
      return { kind: "HUNTER_AIM", endsAt: p.endsAt, hunterId: p.hunterId, amHunter: p.hunterId === playerId };
    case "VOTE_REVEAL": {
      // Kapalı oylamada sayılar da gizli kalır; yalnızca sonuç görünür.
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
        const needsConfirm = p.turn === "VAMPIR" || p.turn === "DUKTUR" || p.turn === "POLIS";
        const confirmedList = night.confirmed ?? [];
        const pendingPick = night.pending?.[playerId] ?? null;
        myTurn = {
          options: nightOptions(state, playerId),
          myPick: (p.turn === "DUKTUR" || p.turn === "POLIS") && !confirmedList.includes(playerId) ? pendingPick : myPick,
          needsConfirm,
          confirmed: confirmedList.includes(playerId),
          alliesConfirmed: p.turn === "VAMPIR" ? confirmedList.filter((v) => v !== playerId) : [],
          allyPicks,
          result,
        };
      }
      return { kind: "NIGHT", turn: p.turn, stage: p.stage, endsAt: p.endsAt, myTurn };
    }
    case "DAWN":
      return { kind: "DAWN", endsAt: p.endsAt, doctorSaved: p.doctorSaved, nobodyDied: p.deaths.length === 0 && !p.doctorSaved };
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

/** Anlatıcı telefonda şu an çalması gereken müzik (docs/02 §8). */
export function musicFor(state: GameState): MusicState | null {
  const p = state.phase;
  const c = state.config;
  switch (p.kind) {
    case "DAY":
      return p.stage === "INTRO"
        ? { cue: "DAY_INTRO", loop: false, volume: 1, maxMs: c.dayIntroMs, since: state.phaseStartedAt }
        : { cue: "DAY_LOOP", loop: true, volume: 0.5, maxMs: null, since: state.phaseStartedAt };
    case "NIGHT":
      if (p.stage === "ACT" && p.turn === "DUKTUR") return { cue: "DOCTOR_THEME", loop: true, volume: 1, maxMs: null, since: state.phaseStartedAt };
      if (p.stage === "ACT" && p.turn === "POLIS") return { cue: "POLICE_THEME", loop: true, volume: 1, maxMs: null, since: state.phaseStartedAt };
      return { cue: "NIGHT_AMBIENCE", loop: true, volume: 0.5, maxMs: null, since: state.nightStartedAt ?? state.phaseStartedAt };
    case "VOTE_REVEAL":
      return p.stage === "SUSPENSE"
        ? { cue: "DOCTOR_THEME", loop: false, volume: 1, maxMs: c.lynchSuspenseMs, since: state.phaseStartedAt }
        : null;
    case "DEATH_CHAIN": {
      const snd = p.chain.sound;
      return snd ? { cue: snd.cue, loop: false, volume: 1, maxMs: null, plays: 2, since: snd.since } : null;
    }
    default:
      return null;
  }
}
