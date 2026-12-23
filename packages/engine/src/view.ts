// Oyuncuya özel görünüm ve anlatıcı müziği. Başkasının rolü yalnızca kurallar izin verdiğinde görünür.
import { betOptions, dayCounts, decoyOptions, eligibleVoters, nightOptions, revealOf, revengeOptions, voteDecided } from "./game.ts";
import type { MusicCue, MusicPlan, MusicState } from "./narration.ts";
import type { GameView, NightResult, PhaseView } from "./protocol.ts";
import { ROLES, gambleTarget, isEvil, isPolice } from "./roles.ts";
import type { GameState, NightTurnKind, PlayerId, RevealCategory, RoleId } from "./types.ts";

export interface PublicStatus {
  alive: boolean;
  revealed: RevealCategory | null;
}

/** Herkesin gördüğü canlı/ölü durumu, ölülerin (ve silahını çeken Avcı'nın) açıklanan kategorisi (S1). */
export function publicStatus(state: GameState): Record<PlayerId, PublicStatus> {
  const out: Record<PlayerId, PublicStatus> = {};
  for (const p of Object.values(state.players)) {
    out[p.id] = { alive: p.alive, revealed: !p.alive || state.huntersFired.includes(p.id) ? revealOf(state, p.id) : null };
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
    me: { role: me.role, alive: me.alive, knownAllies: knownAllies(state, playerId), note: state.notes?.[playerId] ?? null, gamble: me.role === "KUMARBAZ" ? { hits: state.gambleHits, need: gambleTarget(state.startingCount) } : null },
    allRoles,
  };
}

function knownAllies(state: GameState, playerId: PlayerId): PlayerId[] {
  const me = state.players[playerId]!;
  if (isEvil(me.role)) return state.order.filter((id) => id !== playerId && isEvil(state.players[id]!.role));
  if (me.loverId) return [me.loverId];
  return [];
}

/** Yaşayan Polis ya da Yedek Polis için yaşayan diğer polisler; başkası için null. */
function policeMates(state: GameState, playerId: PlayerId): { id: PlayerId; role: RoleId }[] | null {
  const me = state.players[playerId]!;
  if (!me.alive || !isPolice(me.role)) return null;
  return state.order.filter((id) => id !== playerId && state.players[id]!.alive && isPolice(state.players[id]!.role)).map((id) => ({ id, role: state.players[id]!.role }));
}

function phaseView(state: GameState, playerId: PlayerId): PhaseView {
  const me = state.players[playerId]!;
  const p = state.phase;
  switch (p.kind) {
    case "SETUP": {
      let reveal: PlayerId[] | null = null;
      if ((p.step === "VAMPIRES_LOOK" && isEvil(me.role)) || (p.step === "LOVERS_LOOK" && me.role === "SEVGILI")) reveal = knownAllies(state, playerId);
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
        bet:
          p.stage === "BET" && me.alive
            ? { options: betOptions(state, playerId), lynch: day?.bets[playerId]?.lynch ?? null, night: day?.bets[playerId]?.night ?? null }
            : null,
        lastCall: day?.lastCall ?? false,
        drunkIds: p.stage === "DRUNK" ? (day?.drunks ?? []).filter((id) => state.players[id]!.alive) : [],
        canVote: open && eligible.includes(playerId) && day?.votes[playerId] === undefined,
        myVote: day?.votes[playerId] ?? null,
        drunk: day?.drunks.includes(playerId) ?? false,
        votedCount: day ? eligible.filter((id) => day.votes[id] !== undefined).length : 0,
        eligibleCount: eligible.length,
        decided: voteDecided(state),
        // Açık oylamada kim kime oy verdi herkes görür; kapalıda hiç gösterilmez.
        votes: state.config.votingMode === "OPEN" && day ? { ...day.votes } : null,
        tally: dayCounts(state, true),
        gossiped: [...new Set(day?.gossiped ?? [])].filter((id) => state.players[id]!.alive),
        silenced: (day?.silenced ?? []).filter((id) => state.players[id]!.alive),
        singers: (day?.singers ?? []).filter((id) => state.players[id]!.alive),
        cuffs: (day?.cuffs ?? []).filter((c) => c.every((id) => state.players[id]!.alive)),
        canFire: open && me.alive && me.role === "AVCI" && !state.huntersFired.includes(playerId),
      };
    }
    case "HUNTER_AIM":
      return { kind: "HUNTER_AIM", stage: p.stage ?? "AIM", endsAt: p.endsAt, hunterId: p.hunterId, amHunter: p.hunterId === playerId, target: p.hunterId === playerId ? (p.target ?? null) : null };
    case "VOTE_REVEAL": {
      // "Oylama bitti" ekranında sonuç henüz gönderilmez; kapalı oylamada sayılar hiç gönderilmez.
      if (p.stage === "CLOSED") return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result: { kind: "NO_VOTES" }, verdict: null };
      const verdict = p.verdict ?? null; // eski kayıtlarda yok
      // Karar ekranında ölecek kişi henüz gönderilmez.
      if (p.stage === "VERDICT") return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result: { kind: "NO_VOTES" }, verdict };
      const r = p.result;
      const result = r.kind === "NO_VOTES" ? r : { ...r, counts: state.config.votingMode === "OPEN" ? dayCounts(state, true) : {} };
      return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result, verdict };
    }
    case "NIGHT": {
      const myTurnActive = p.stage === "ACT" && me.alive && ROLES[me.role].nightTurn === p.turn && state.night !== null;
      const myTurn = myTurnActive ? turnView(state, playerId, p.turn, true) : null;
      return { kind: "NIGHT", turn: p.turn, stage: p.stage, endsAt: p.endsAt, policeMates: p.turn === "POLIS" && p.stage === "ACT" ? policeMates(state, playerId) : null, myTurn };
    }
    case "NIGHT_CHAOS": {
      const role = ROLES[me.role].nightTurn;
      let myTurn: Extract<PhaseView, { kind: "NIGHT_CHAOS" }>["myTurn"] = null;
      if (me.alive && state.night) {
        if (p.stage === "ACT") myTurn = { turn: role, ...turnView(state, playerId, role, false) };
        // Bekçi'nin sonucu tüm hamleler belli olunca sonuç ekranında görünür.
        else if (p.stage === "RESULT" && role === "BEKCI") myTurn = { turn: role, ...turnView(state, playerId, role, true) };
      }
      return { kind: "NIGHT_CHAOS", stage: p.stage, endsAt: p.endsAt, policeMates: p.stage === "ACT" ? policeMates(state, playerId) : null, myTurn };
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
            ? { enisteId: p.chain.activeRevenge, amEniste: p.chain.activeRevenge === playerId, options: revengeOptions(state), target: p.chain.activeRevenge === playerId ? (p.chain.revengeTarget ?? null) : null }
            : null,
      };
    }
    case "GAME_OVER":
      return { kind: "GAME_OVER", result: p.result };
  }
}

/** Anlatıcı telefonda şu an çalması gerekenler (docs/02 §8): arka fon + öne çıkan ses. */
/** Gece turu boyunca dönen müzik. */
const TURN_MUSIC: Record<NightTurnKind, MusicCue> = {
  VAMPIR: "VAMPIRE_TURN",
  DUKTUR: "DOCTOR_THEME",
  FEDAI: "GUARD_TURN",
  POLIS: "POLICE_TURN",
  FALCI: "FORTUNE_TURN",
  MEDYUM: "MEDIUM_TURN",
  SARHOS: "DRUNK_TURN",
  DEDIKODUCU: "GOSSIP_TURN",
  KAYNANA: "SILENCE_TURN",
  TURKUCU: "SINGER_TURN",
  KELEPCECI: "CUFF_TURN",
  BEKCI: "WATCH_TURN",
};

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
      if (p.stage === "BET") return { bed: { ...loop("BET_MUSIC", 0.5, state.phaseStartedAt), until: p.endsAt }, fx: null };
      // Tartışma müziği: konuşmayı bastırmayacak kadar kısık döngü. Avcı molasından sonra kaldığı yerden sürer.
      if (p.stage === "OPEN") {
        const missed = state.day?.hunterMissedAt; // Avcı süreyi kaçırdı: tartışmayı uzun süre bastırmasın
        return { bed: loop("DAY_MUSIC", 0.15, state.day?.openedAt ?? state.phaseStartedAt), fx: missed ? once("HUNTER_TWIST", missed, 1, 1, 12_000) : null };
      }
      return null;
    }
    case "HUNTER_AIM":
      if (p.target) return { bed: null, fx: once("HUNTER_SHOT", p.firedAt ?? state.phaseStartedAt) };
      return { bed: null, fx: once("HUNTER_DRAW", p.drawnAt ?? state.phaseStartedAt) };
    case "NIGHT":
      // Tur müziği rolün sahibi ölüyken de çalar; yalnızca tur sürerken (anonslar sessiz), tur biterken kısılarak.
      if (p.stage !== "ACT") return null;
      return { bed: { ...loop(TURN_MUSIC[p.turn], 1, state.phaseStartedAt), until: p.endsAt }, fx: null };
    case "VOTE_REVEAL":
      if (p.stage === "VERDICT" && p.verdict && p.verdict.tied.length > 0) return { bed: null, fx: once("TIE_DRAW", state.phaseStartedAt) };
      return { bed: null, fx: p.stage === "SUSPENSE" ? once("DOCTOR_THEME", state.phaseStartedAt, 1, 1, c.lynchSuspenseMs) : null };
    case "DAWN": {
      if (p.stage === "WAKE") return null; // "gece bitti" anonsu
      // Duktur hayat kurtardıysa yüksek sesle alkış.
      if (p.doctorSaved) return { bed: null, fx: once("APPLAUSE", state.phaseStartedAt, 3, 1.6) };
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

type TurnBody = {
  options: PlayerId[];
  myPick: PlayerId | null;
  /** Seçimini yaptı; artık değiştiremez. */
  done: boolean;
  allyPicks: Record<PlayerId, PlayerId> | null;
  /** Falcı / Kelepçeci: ilk kişi; Yarasa: kurban oyu (ikinci seçimi bekliyor). */
  firstPick: PlayerId | null;
  result: NightResult | null;
  /** Vampir takımı: Yarasa'nın önceki gece öğrendikleri. */
  teamIntel: { target: PlayerId; role: RoleId }[];
};

/**
 * Gece seçim ekranının gövdesi. turn=null: rolü olmayanın sahte seçimi (kaos modu).
 * showWatch: Bekçi'nin sonucu gösterilsin mi (sıralı gecede seçer seçmez; kaosta gece sonunda).
 */
function turnView(state: GameState, playerId: PlayerId, turn: NightTurnKind | null, showWatch: boolean): TurnBody {
  const night = state.night!;
  const done = night.done.includes(playerId);
  if (!turn) return { options: decoyOptions(state, playerId), myPick: night.decoys[playerId] ?? null, done, allyPicks: null, firstPick: null, result: null, teamIntel: [] };
  const seer = night.seers[playerId];
  const watch = night.watches[playerId];
  const fortune = night.fortunes[playerId];
  const spirit = night.spirits[playerId];
  const scout = night.scouts[playerId];
  const myPick = {
    VAMPIR: night.vampireVotes[playerId],
    TURKUCU: night.songs[playerId],
    KELEPCECI: night.cuffs[playerId]?.[1],
    DUKTUR: night.protects[playerId],
    POLIS: seer?.target,
    SARHOS: night.drunks[playerId],
    BEKCI: watch?.target,
    FEDAI: night.guards[playerId],
    DEDIKODUCU: night.gossips[playerId],
    KAYNANA: night.silences[playerId],
    FALCI: fortune?.targets[1],
    MEDYUM: spirit?.target,
  }[turn];
  return {
    options: nightOptions(state, playerId),
    myPick: myPick ?? null,
    done,
    allyPicks:
      turn === "VAMPIR" ? Object.fromEntries(Object.entries(night.vampireVotes).filter(([v]) => v !== playerId && state.players[v]!.alive)) : null,
    firstPick: night.fortuneFirst[playerId] ?? (state.players[playerId]!.role === "YARASA" ? (night.vampireVotes[playerId] ?? null) : null),
    result: seer
      ? { kind: "SEER", ...seer }
      : fortune
        ? { kind: "FORTUNE", ...fortune }
        : spirit
          ? { kind: "SPIRIT", ...spirit }
          : scout
          ? { kind: "SCOUT", ...scout }
          : watch && showWatch
            ? { kind: "WATCH", ...watch }
            : null,
    teamIntel: turn === "VAMPIR" ? (state.lastScouts ?? []) : [],
  };
}
