// Oyuncuya özel görünüm ve anlatıcı müziği. Başkasının rolü yalnızca kurallar izin verdiğinde görünür.
import { betOptions, currentLetter, dayCounts, decoyOptions, eligibleVoters, inCafe, isTie, nightOptions, nightTurnOf, picksAfterVote, policeDuty, resultsAtEnd, revealOf, revengeOptions, shepherdOptions, voteDecided } from "./game.ts";
import type { MusicCue, MusicPlan, MusicState } from "./narration.ts";
import type { GameView, NightResult, PhaseView } from "./protocol.ts";
import { gambleTarget, isEvil, isPolice } from "./roles.ts";
import type { GameState, NightRecord, NightTurnKind, PlayerId, RevealCategory, RoleId, SeerResult } from "./types.ts";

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
  // Ölüler de rolleri oyun bitene kadar bilmez (hayaletler, docs/01 §19).
  const hasRole = (role: RoleId) => Object.values(state.players).some((p) => p.role === role);
  const allRoles: Record<PlayerId, RoleId> | null =
    over ? Object.fromEntries(Object.values(state.players).map((p) => [p.id, p.role])) : null;

  return {
    round: state.round,
    phase: phaseView(state, playerId),
    me: { role: me.role, alive: me.alive, knownAllies: knownAllies(state, playerId), note: state.notes?.[playerId] ?? null, gamble: me.role === "KUMARBAZ" ? { hits: state.gambleHits, need: gambleTarget(state.startingCount) } : null, cult: me.role === "TARIKATCI" ? cultView(state, playerId) : null, shaved: state.shaved[playerId] ?? {}, seen: state.seen[playerId] ?? {}, sides: knownSides(state, playerId), scouted: scoutedFor(state, me.role), cultMates: state.cult.includes(playerId) ? state.order.filter((id) => state.cult.includes(id)) : [] },
    doubts: { wolf: hasRole("KURT_ADAM"), curse: hasRole("BUYUCU") },
    allRoles,
  };
}

function cultView(state: GameState, leader: PlayerId): { members: PlayerId[]; left: number } {
  const alive = state.order.filter((id) => id !== leader && state.players[id]!.alive);
  const members = alive.filter((id) => state.cult.includes(id));
  return { members, left: alive.length - members.length };
}

function knownAllies(state: GameState, playerId: PlayerId): PlayerId[] {
  const me = state.players[playerId]!;
  if (isEvil(me.role)) return state.order.filter((id) => id !== playerId && isEvil(state.players[id]!.role));
  if (me.loverId) return [me.loverId];
  return [];
}

function scoutedFor(state: GameState, role: RoleId): Record<PlayerId, RoleId> {
  if (!isEvil(role)) return {};
  const fresh = role === "YARASA" ? (state.lastScouts ?? []).map((s) => [s.target, s.role] as const) : [];
  return { ...state.scouted, ...Object.fromEntries(fresh) };
}

/** İsimlerin rengi. Polis yanıltıldıysa gördüğü renk kalır; gerçek ancak herkese açıklanınca düzelir. */
function knownSides(state: GameState, playerId: PlayerId): Record<PlayerId, SeerResult> {
  const me = state.players[playerId]!;
  const side = (id: PlayerId): SeerResult => (isEvil(state.players[id]!.role) ? "VAMPIR" : "KOYLU");
  const others = state.order.filter((id) => id !== playerId);
  if (isEvil(me.role)) return Object.fromEntries(others.map((id) => [id, side(id)]));
  const out: Record<PlayerId, SeerResult> = { ...state.seen[playerId] };
  for (const [id, role] of Object.entries(state.shaved[playerId] ?? {})) out[id] = role === "VAMPIR_TAKIMI" ? "VAMPIR" : "KOYLU";
  Object.assign(out, state.learned?.[playerId]);
  if (me.loverId) out[me.loverId] = "KOYLU";
  for (const id of others) {
    if (state.huntersFired.includes(id) || (out[id] && !state.players[id]!.alive)) out[id] = side(id); // rolü / kategorisi herkese açıklandı
  }
  return out;
}

/** Yaşayan Polis ya da Yedek Polis için yaşayan diğer polisler; başkası için null. */
function policeMates(state: GameState, playerId: PlayerId): { id: PlayerId; role: RoleId }[] | null {
  const me = state.players[playerId]!;
  if (!me.alive || !isPolice(me.role)) return null;
  return state.order.filter((id) => id !== playerId && state.players[id]!.alive && isPolice(state.players[id]!.role)).map((id) => ({ id, role: state.players[id]!.role }));
}

function isSamePair(a: PlayerId[], b: PlayerId[] | undefined): boolean {
  return b !== undefined && a.every((id) => b.includes(id));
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
        letter: currentLetter(state),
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
        // Kelepçelenenleri yalnızca onları kelepçeleyen ve kelepçelenenlerin kendisi bilir.
        cuffs: (day?.cuffs ?? []).filter((c) => c.every((id) => state.players[id]!.alive) && (c.includes(playerId) || isSamePair(c, state.lastCuffs[playerId]))),
        defended: day?.defended && state.players[day.defended]!.alive ? day.defended : null,
        canDefend: open && me.alive && me.role === "AVUKAT" && !state.lawyersUsed.includes(playerId),
        canFire: open && me.alive && me.role === "AVCI" && !state.huntersFired.includes(playerId),
      };
    }
    case "HUNTER_AIM":
      return { kind: "HUNTER_AIM", stage: p.stage ?? "AIM", endsAt: p.endsAt, hunterId: p.hunterId, amHunter: p.hunterId === playerId, target: p.hunterId === playerId ? (p.target ?? null) : null };
    case "VOTE_REVEAL": {
      // "Oylama bitti" ekranında sonuç henüz gönderilmez; kapalı oylamada sayılar hiç gönderilmez.
      if (p.stage === "CLOSED") return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result: { kind: "NO_VOTES" }, verdict: null, defense: null };
      const verdict = p.verdict ?? null; // eski kayıtlarda yok
      // Karar ekranında ölecek kişi henüz gönderilmez.
      if (p.stage === "VERDICT") return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result: { kind: "NO_VOTES" }, verdict, defense: null };
      const r = p.result;
      const result = r.kind === "NO_VOTES" ? r : { ...r, counts: state.config.votingMode === "OPEN" ? dayCounts(state, true) : {} };
      // Avukat kendini kurtaramaz.
      const lawyer = p.stage === "SUSPENSE" && me.alive && me.role === "AVUKAT" && r.kind === "ELIMINATED" && r.target !== playerId;
      const defense = !lawyer ? null : p.defended ? "USED" : state.lawyersUsed.includes(playerId) ? null : "READY";
      return { kind: "VOTE_REVEAL", stage: p.stage, endsAt: p.endsAt, result, verdict, defense };
    }
    case "NIGHT": {
      const acting = p.stage === "ACT" && me.alive && state.night !== null;
      const wakes = acting && (nightTurnOf(state, playerId) === p.turn || (p.turn === "POLIS" && isPolice(me.role)));
      const cafe = wakes && inCafe(state, playerId);
      const myTurn = acting && !cafe && nightTurnOf(state, playerId) === p.turn ? turnView(state, playerId, p.turn, "ALL") : null;
      return { kind: "NIGHT", turn: p.turn, stage: p.stage, endsAt: p.endsAt, policeMates: p.turn === "POLIS" && p.stage === "ACT" && !cafe ? policeMates(state, playerId) : null, policeDuty: myTurn && p.turn === "POLIS" ? policeDuty(state, playerId) : null, cafe, cafeGuests: wakes && !cafe && p.turn !== "KAHVECI" ? Object.values(state.night!.coffees) : [], myTurn };
    }
    case "NIGHT_CHAOS": {
      const role = nightTurnOf(state, playerId);
      let myTurn: Extract<PhaseView, { kind: "NIGHT_CHAOS" }>["myTurn"] = null;
      if (me.alive && state.night) {
        const late = resultsAtEnd(state);
        if (p.stage === "ACT") myTurn = { turn: role, ...turnView(state, playerId, role, late ? "NONE" : "NO_WATCH") };
        // Bekçi'nin (Kahveci ya da Büyücü oyundaysa herkesin) sonucu tüm hamleler belli olunca görünür.
        else if (p.stage === "RESULT" && (role === "BEKCI" || late)) myTurn = { turn: role, ...turnView(state, playerId, role, "ALL") };
      }
      return { kind: "NIGHT_CHAOS", stage: p.stage, endsAt: p.endsAt, policeMates: p.stage === "ACT" ? policeMates(state, playerId) : null, policeDuty: myTurn ? policeDuty(state, playerId) : null, myTurn };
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
        shepherd:
          p.chain.frame?.kind === "SHEPHERD_PICK"
            ? { cobanId: p.chain.frame.playerId, amCoban: p.chain.frame.playerId === playerId, options: shepherdOptions(state), target: p.chain.frame.playerId === playerId ? (p.chain.shepherdTarget ?? null) : null }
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
  KAHVECI: "CAFE_TURN",
  TARIKATCI: "CULT_TURN",
  BUYUCU: "WIZARD_TURN",
  BERBER: "BARBER_TURN",
  POSTACI: "POSTMAN_TURN",
  BEKCI: "WATCH_TURN",
};

/** Yalnız gündüz müziği başa sarar; diğer sesler bir kez çalıp susar (alkış 3 kez). */
export function musicFor(state: GameState): MusicPlan | null {
  const p = state.phase;
  const once = (cue: MusicCue, since: number, volume = 1): MusicState => ({ cue, loop: false, volume, since });
  const bed = (s: MusicState): MusicPlan => ({ bed: s, fx: null });
  const fx = (s: MusicState): MusicPlan => ({ bed: null, fx: s });
  switch (p.kind) {
    case "SETUP":
      return p.step === "LOOK_ROLE" ? bed(once("ROLE_LOOK", state.phaseStartedAt, 0.6)) : null;
    case "DAY": {
      if (p.stage === "BET") return bed({ ...once("BET_MUSIC", state.phaseStartedAt, 0.8), until: p.endsAt });
      if (p.stage === "DEFENSE") return fx({ ...once(state.lawyerSong === 1 ? "LAWYER_2" : "LAWYER_1", state.phaseStartedAt), until: p.endsAt });
      if (p.stage === "MAIL") return bed({ ...once("LETTER_SONG", state.phaseStartedAt), until: p.endsAt });
      if (p.stage !== "OPEN") return null;
      // Tartışma müziği konuşmayı bastırmayacak kadar kısık döner. Avcı molasından sonra kaldığı yerden sürer.
      const day = state.day;
      const quiet = day?.quietAt !== undefined && Object.keys(day.votes).length === 0;
      return {
        bed: { cue: "DAY_MUSIC", loop: true, volume: 0.25, since: day?.openedAt ?? state.phaseStartedAt },
        fx: quiet ? { ...once("NO_VOTES", day.quietAt!), solo: true } : day?.hunterMissedAt !== undefined ? once("VILLAGER_TAKEN", day.hunterMissedAt) : null,
      };
    }
    case "HUNTER_AIM":
      return fx(p.target ? once("HUNTER_SHOT", p.firedAt ?? state.phaseStartedAt) : once("HUNTER_DRAW", p.drawnAt ?? state.phaseStartedAt));
    case "NIGHT":
      // Rolün sahibi ölüyken de çalar; yalnızca tur sürerken (anonslar sessiz).
      // Mektup yazma süresi uzun (45 sn): 16 saniyelik şarkısı tekrarlanır.
      return p.stage === "ACT" ? bed({ ...once(TURN_MUSIC[p.turn], state.phaseStartedAt), until: p.endsAt, ...(p.turn === "POSTACI" ? { plays: 3 } : {}) }) : null;
    case "VOTE_REVEAL":
      return isTie(p) && (p.stage === "SUSPENSE" || p.stage === "RESULT") ? fx(once("TIE_DRAW", state.phaseStartedAt)) : null;
    case "DAWN":
      if (p.stage === "WAKE") return null; // "gece bitti" anonsu
      if (p.doctorSaved) return fx({ ...once("APPLAUSE", state.phaseStartedAt), plays: 3 });
      return p.deaths.length > 0 ? fx(once("NIGHT_DEATH", state.phaseStartedAt)) : null;
    case "DEATH_CHAIN": {
      // Çoban seçerken kendi şarkısı; seçince geri sayımla birlikte kısılır.
      if (p.chain.frame?.kind === "SHEPHERD_PICK") return fx({ ...once("SHEPHERD_SONG", state.phaseStartedAt), until: p.endsAt });
      if (p.chain.frame?.kind === "REVENGE") return fx({ ...once("ENISTE_CHOOSE", state.phaseStartedAt), until: p.endsAt, plays: 2 });
      const snd = p.chain.sound;
      // Zincirin son ekranındaysak ses o ekranla birlikte kısılarak biter.
      return snd ? fx({ ...once(snd.cue, snd.since), until: p.chain.frame?.kind === "FAREWELL" ? p.endsAt : null }) : null;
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
  /** Falcı / Kelepçeci: ilk kişi; Postacı: mektubun sahibi; Yarasa: kurban oyu (ikinci adımı bekliyor). */
  firstPick: PlayerId | null;
  result: NightResult | null;
  /** Vampir takımı: Yarasa'nın önceki gece öğrendikleri. */
  teamIntel: { target: PlayerId; role: RoleId }[];
};

/**
 * Gece seçim ekranının gövdesi. turn=null: rolü olmayanın sahte seçimi (kaos modu).
 * show: hangi sonuçlar görünsün. Sıralı gecede seçer seçmez hepsi; kaosta Bekçi'ninki (NO_WATCH) ya da hepsi (NONE) sona kalır.
 */
function turnView(state: GameState, playerId: PlayerId, turn: NightTurnKind | null, show: "ALL" | "NO_WATCH" | "NONE"): TurnBody {
  const night = state.night!;
  const done = night.done.includes(playerId);
  const guest = state.phase.kind === "NIGHT_CHAOS" && show === "ALL" && Object.values(night.coffees).includes(playerId);
  if (!turn) return { options: decoyOptions(state, playerId), myPick: night.decoys[playerId] ?? null, done, allyPicks: null, firstPick: null, result: guest ? { kind: "CAFE" } : null, teamIntel: [] };
  const seer = night.seers[playerId];
  const watch = night.watches[playerId];
  const fortune = night.fortunes[playerId];
  const spirit = night.spirits[playerId];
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
    KAHVECI: night.coffees[playerId],
    TARIKATCI: night.converts[playerId],
    BUYUCU: night.curses[playerId],
    BERBER: night.shaves[playerId]?.target,
    POSTACI: night.letters[playerId]?.to,
  }[turn];
  return {
    options: nightOptions(state, playerId),
    myPick: myPick ?? null,
    done,
    allyPicks:
      turn === "VAMPIR" ? Object.fromEntries(Object.entries(night.vampireVotes).filter(([v]) => v !== playerId && state.players[v]!.alive)) : null,
    firstPick: night.fortuneFirst[playerId] ?? (picksAfterVote(state.players[playerId]!.role) ? (night.vampireVotes[playerId] ?? null) : null),
    result: show === "NONE" ? null : guest ? { kind: "CAFE" } : nightResult(night, playerId, show === "ALL"),
    teamIntel: turn === "VAMPIR" ? (state.lastScouts ?? []) : [],
  };
}

function nightResult(night: NightRecord, id: PlayerId, showWatch: boolean): NightResult | null {
  if (night.missed[id]) return { kind: "MISSED", target: night.missed[id] };
  if (night.seers[id]) return { kind: "SEER", ...night.seers[id] };
  if (night.fortunes[id]) return { kind: "FORTUNE", ...night.fortunes[id] };
  if (night.spirits[id]) return { kind: "SPIRIT", ...night.spirits[id] };
  if (night.scouts[id]) return { kind: "SCOUT", ...night.scouts[id] };
  if (night.shaves[id]) return { kind: "SHAVE", ...night.shaves[id] };
  if (night.curses[id]) return { kind: "CURSE", target: night.curses[id] };
  if (night.watches[id] && showWatch) return { kind: "WATCH", ...night.watches[id] };
  return null;
}
