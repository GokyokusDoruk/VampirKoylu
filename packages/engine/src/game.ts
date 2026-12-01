// Oyun motoru: createGame / reduce / nextDeadline. Kurallar: docs/01-kurallar-state-machine.md
// Durum dışarıdan değişmez: reduce gelen durumun kopyası üzerinde çalışır.
import type { RoleAssignment } from "./assignRoles.ts";
import { DEFAULT_CLIP_MS, type ClipId } from "./narration.ts";
import type { Effect, GameEvent } from "./protocol.ts";
import { NIGHT_TURN_ORDER, ROLES, loversThreshold } from "./roles.ts";
import { createRng } from "./rng.ts";
import type {
  DeathCause,
  GameConfig,
  GameResult,
  GamePlayer,
  GameState,
  Millis,
  NightRecord,
  NightTurnKind,
  PendingDeath,
  Phase,
  PlayerId,
  RevealFrame,
  RoomSettings,
  SetupStep,
  VoteResult,
  Winner,
} from "./types.ts";

export const GAME_TIMINGS = {
  lastCallMs: 10_000,
  revengeMs: 30_000,
  hunterAimMs: 45_000,
  setupLookMs: 30_000,
  voteRevealMs: 5_000,
  dayIntroMs: 3_000,
  /** Sahibi ölü rolün turu bu aralıkta rastgele sürer (S12). */
  deadTurnMinMs: 17_000,
  deadTurnMaxMs: 45_000,
  // Ses dosyalarının süreleri: bu sesler bitmeden ilgili adım kapanmaz.
  dayIntroSongMs: 14_800, //  gündüz girişi (7,4 sn × 2)
  drunkDayMs: 22_700,
  drunkTurnMs: 9_400,
  watchmanMs: 16_000,
  lynchSuspenseMs: 8_000,
  /** "Rolüne bak" adımının üst sınırı (herkes "Gördüm" derse erken biter). */
  roleLookMaxMs: 90_000,
  /** Sabah "DOKTOR KURTARDI" / "kimse ölmedi" mesajının ekranda kalma süresi. */
  dawnMessageMs: 5_000,
} as const;

export class GameError extends Error {
  readonly code = "GECERSIZ_HAMLE";
}

export interface Transition {
  state: GameState;
  effects: Effect[];
}

export function makeConfig(settings: RoomSettings, clipDurationsMs: Record<string, Millis> = DEFAULT_CLIP_MS): GameConfig {
  const { customRoles: _ignored, ...rest } = settings;
  return { ...rest, ...GAME_TIMINGS, clipDurationsMs };
}

// ── Kurulum ──────────────────────────────────────────────────────────────

export interface CreateGameInput {
  id: string;
  /** Masa sırası. */
  playerIds: readonly PlayerId[];
  assignment: RoleAssignment;
  config: GameConfig;
  now: Millis;
}

export function createGame(input: CreateGameInput): Transition {
  const { id, playerIds, assignment, config, now } = input;
  const players: Record<PlayerId, GamePlayer> = {};
  for (const pid of playerIds) {
    const role = assignment.roles[pid];
    if (!role) throw new GameError(`Rol atanmamış oyuncu: ${pid}`);
    players[pid] = { id: pid, role, alive: true, death: null, loverId: null };
  }
  if (assignment.lovers) {
    const [a, b] = assignment.lovers;
    players[a]!.loverId = b;
    players[b]!.loverId = a;
  }
  const rolesInGame = new Set(Object.values(players).map((p) => p.role));
  const nightTurns = NIGHT_TURN_ORDER.filter((t) => [...rolesInGame].some((r) => ROLES[r].nightTurn === t));

  const state: GameState = {
    id,
    startedAt: now,
    config,
    rng: assignment.rng,
    startingCount: playerIds.length,
    loversThreshold: loversThreshold(playerIds.length),
    order: [...playerIds],
    players,
    nightTurns,
    phase: { kind: "SETUP", step: "LOOK_ROLE", endsAt: now },
    phaseStartedAt: now,
    nightStartedAt: null,
    round: 1,
    day: null,
    night: null,
    lastProtected: null,
    lastDrunk: null,
    hunterBulletUsed: false,
    deathSeq: 0,
    acknowledged: [],
  };
  const effects: Effect[] = [];
  enterSetup(state, "LOOK_ROLE", now, effects);
  return { state, effects };
}

// ── Olay işleme ──────────────────────────────────────────────────────────

const MAX_STEPS_PER_EVENT = 200;

export function reduce(prev: GameState, event: GameEvent): Transition {
  const state = structuredClone(prev);
  const effects: Effect[] = [];
  const now = event.now;

  switch (event.type) {
    case "TICK":
      break;
    case "ACK_ROLE":
      ackRole(state, event.by, now);
      break;
    case "NIGHT_PICK":
      nightPick(state, event.by, event.target, now);
      break;
    case "REMOVE_PLAYER":
      removePlayer(state, event.playerId, now, effects);
      break;
    case "DAY_VOTE":
      dayVote(state, event.by, event.target, now, effects);
      break;
    case "DAY_UNVOTE":
      dayUnvote(state, event.by);
      break;
    case "NARRATION_DONE":
      narrationDone(state, event.clip, now);
      break;
    case "NIGHT_CONFIRM":
      nightConfirm(state, event.by, now);
      break;
    case "HUNTER_FIRE":
      hunterFire(state, event.by, now, effects);
      break;
    case "HUNTER_TARGET":
      hunterTarget(state, event.by, event.target, now, effects);
      break;
    case "REVENGE_PICK":
      revengePick(state, event.by, event.target, now);
      break;
  }

  // Süresi dolmuş adımları sırayla ilerlet (sunucu alarmı geç kalmış olabilir).
  for (let i = 0; i < MAX_STEPS_PER_EVENT; i++) {
    const deadline = nextDeadline(state);
    if (deadline === null || deadline > now) break;
    advance(state, now, effects);
  }
  return { state, effects };
}

export function nextDeadline(state: GameState): Millis | null {
  const p = state.phase;
  if (p.kind === "GAME_OVER") return null;
  // Gündüz: sayaç 10 sn'ye inince "SON 10 SANİYE" uyarısı için ara durak (S4).
  if (p.kind === "DAY" && p.stage === "OPEN" && state.day && !state.day.lastCall) {
    return p.endsAt - state.config.lastCallMs;
  }
  return p.endsAt;
}

function advance(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  switch (p.kind) {
    case "SETUP":
      return advanceSetup(state, p.step, now, effects);
    case "DAY":
      if (p.stage === "INTRO" && state.day!.drunk && state.players[state.day!.drunk]?.alive) {
        // Sarhoş herkese duyurulur; adım şarkı bitince kapanır.
        setPhase(state, { kind: "DAY", round: p.round, stage: "DRUNK", endsAt: now + state.config.drunkDayMs }, now);
        return;
      }
      if (p.stage !== "OPEN") {
        setPhase(state, { kind: "DAY", round: p.round, stage: "OPEN", endsAt: now + state.config.dayDurationMs }, now);
        return;
      }
      if (!state.day!.lastCall) {
        state.day!.lastCall = true;
        return;
      }
      return tallyVotes(state, now, effects);
    case "NIGHT":
      return advanceNight(state, now, effects);
    case "DAWN":
      if (p.deaths.length > 0) return startDeathChain(state, p.deaths, { kind: "AFTER_DAWN" }, now, effects);
      return afterChain(state, { kind: "AFTER_DAWN" }, now, effects);
    case "DEATH_CHAIN":
      return advanceDeathChain(state, now, effects);
    case "HUNTER_AIM":
      // Avcı süre içinde hedef seçmedi: vazgeçmiş sayılır, mermi korunur.
      return resumeDay(state, p.resumeRemainingMs, now, effects);
    case "VOTE_REVEAL":
      if (p.stage === "SUSPENSE" && p.result.kind === "ELIMINATED") {
        return startDeathChain(state, [{ playerId: p.result.target, cause: "LINC" }], { kind: "AFTER_LYNCH" }, now, effects, {
          victimAlreadyShown: true,
        });
      }
      return startNight(state, now, effects);
    case "GAME_OVER":
      return;
  }
}

/** Anlatıcı telefondan haber gelmezse (sesi kapalı, bağlantı yok) adım bu süre sonunda ilerler. */
function announceTimeoutMs(state: GameState, clip: ClipId): Millis {
  return Math.round(clipMs(state, clip) * 1.5) + 3_000;
}

/** Anlatıcı telefon anonsu okumayı bitirdi: şarkı ve sayaç şimdi başlar. */
function narrationDone(state: GameState, clip: ClipId, now: Millis): void {
  const p = state.phase;
  if (p.kind === "NIGHT") {
    const expected = p.stage === "ANNOUNCE" ? `TURN_WAKE_${p.turn}` : p.stage === "CLOSE" ? `TURN_SLEEP_${p.turn}` : null;
    if (clip === expected) p.endsAt = Math.min(p.endsAt, now);
    return;
  }
  const pure: SetupStep[] = ["EYES_CLOSE", "VAMPIRES_SLEEP", "LOVERS_SLEEP", "WAKE"];
  if (p.kind === "SETUP" && pure.includes(p.step) && clip === SETUP_CLIP[p.step]) p.endsAt = Math.min(p.endsAt, now);
}

// ── Tanışma gecesi ──────────────────────────────────────────────────────

const SETUP_CLIP: Record<SetupStep, ClipId> = {
  LOOK_ROLE: "SETUP_LOOK_ROLE",
  EYES_CLOSE: "SETUP_EYES_CLOSE",
  VAMPIRES_LOOK: "VAMPIRES_WAKE",
  VAMPIRES_SLEEP: "VAMPIRES_SLEEP",
  LOVERS_LOOK: "LOVERS_WAKE",
  LOVERS_SLEEP: "LOVERS_SLEEP",
  WAKE: "SETUP_WAKE_DISCUSS",
};

function enterSetup(state: GameState, step: SetupStep, now: Millis, effects: Effect[]): void {
  const clip = SETUP_CLIP[step];
  const extra =
    step === "LOOK_ROLE" ? state.config.roleLookMaxMs : step === "VAMPIRES_LOOK" || step === "LOVERS_LOOK" ? state.config.setupLookMs : 0;
  state.lookAcks = [];
  const speech = extra === 0 ? announceTimeoutMs(state, clip) : clipMs(state, clip);
  setPhase(state, { kind: "SETUP", step, endsAt: now + speech + extra }, now);
  narrate(effects, clip);
}

function advanceSetup(state: GameState, step: SetupStep, now: Millis, effects: Effect[]): void {
  const hasLovers = Object.values(state.players).some((p) => p.loverId !== null);
  const order: SetupStep[] = ["LOOK_ROLE", "EYES_CLOSE", "VAMPIRES_LOOK", "VAMPIRES_SLEEP"];
  if (hasLovers) order.push("LOVERS_LOOK", "LOVERS_SLEEP");
  order.push("WAKE");
  const next = order[order.indexOf(step) + 1];
  if (next) return enterSetup(state, next, now, effects);
  startDay(state, 1, now, effects);
}

function ackRole(state: GameState, by: PlayerId, now: Millis): void {
  const p = state.phase;
  if (p.kind === "SETUP" && (p.step === "VAMPIRES_LOOK" || p.step === "LOVERS_LOOK")) return ackLook(state, p, by, now);
  if (p.kind !== "SETUP" || p.step !== "LOOK_ROLE") throw new GameError("Şu an rol onayı beklenmiyor");
  requirePlayer(state, by);
  if (!state.acknowledged.includes(by)) state.acknowledged.push(by);
  if (state.order.every((id) => state.acknowledged.includes(id))) {
    // Herkes gördü: "Herkes rolüne baksın" anonsu bittiyse hemen devam.
    p.endsAt = Math.max(now, state.phaseStartedAt + clipMs(state, "SETUP_LOOK_ROLE"));
  }
}

/** Vampirler / Sevgililer birbirini görünce "Gördüm" der; hepsi deyince adım beklemeden biter. */
export function lookers(state: GameState, step: SetupStep): PlayerId[] {
  return state.order.filter((id) => {
    const pl = state.players[id]!;
    return step === "VAMPIRES_LOOK" ? pl.role === "VAMPIR" : step === "LOVERS_LOOK" ? pl.loverId !== null : false;
  });
}

function ackLook(state: GameState, p: Extract<Phase, { kind: "SETUP" }>, by: PlayerId, now: Millis): void {
  const group = lookers(state, p.step);
  if (!group.includes(by)) throw new GameError("Şu an senin sıran değil");
  state.lookAcks ??= [];
  if (!state.lookAcks.includes(by)) state.lookAcks.push(by);
  if (group.every((id) => state.lookAcks!.includes(id))) {
    const clip: ClipId = p.step === "VAMPIRES_LOOK" ? "VAMPIRES_WAKE" : "LOVERS_WAKE";
    p.endsAt = Math.max(now, state.phaseStartedAt + clipMs(state, clip));
  }
}

// ── Gündüz (Task 4: yalnızca giriş + sayaç; oylama Task 5) ───────────────

function startDay(state: GameState, round: number, now: Millis, effects: Effect[]): void {
  state.round = round;
  state.nightStartedAt = null;
  const drunk = round > 1 && state.lastDrunk && state.players[state.lastDrunk]?.alive ? state.lastDrunk : null;
  state.day = { round, votes: {}, drunk, lastCall: false, startedAt: now };
  // Sarhoş duyurulacaksa giriş şarkısı bitene kadar beklenir ki sesler üst üste binmesin.
  const introMs = drunk ? state.config.dayIntroSongMs : state.config.dayIntroMs;
  setPhase(state, { kind: "DAY", round, stage: "INTRO", endsAt: now + introMs }, now);
  void effects; // gündüz anonsu yok: yalnızca ekran yazısı ve müzik
}

/** Bugün oy kullanabilecekler: canlı ve sarhoş olmayan. */
export function eligibleVoters(state: GameState): PlayerId[] {
  const day = state.day;
  return state.order.filter((id) => state.players[id]!.alive && id !== day?.drunk);
}

function dayVote(state: GameState, by: PlayerId, target: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !day) throw new GameError("Şu an oylama yok");
  const me = requirePlayer(state, by);
  if (!me.alive) throw new GameError("Ölüler oy veremez");
  if (day.drunk === by) throw new GameError("Sarhoşsun, bugün oy kullanamazsın");
  if (day.votes[by] !== undefined) throw new GameError("Oyunu zaten verdin; oy geri alınamaz");
  if (target === by || !state.players[target]?.alive) throw new GameError("Bu oyuncuya oy verilemez");
  day.votes[by] = target;
  checkAllVoted(state, now, effects);
}

/** "Oyumu değiştir": oy hakkı geri gelir. */
function dayUnvote(state: GameState, by: PlayerId): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !day) throw new GameError("Şu an oylama yok");
  if (day.votes[by] === undefined) throw new GameError("Henüz oy vermedin");
  delete day.votes[by];
}

/** Herkes oy verdiyse sayaç son 10 saniyeye iner (S4). */
function checkAllVoted(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !day) return;
  const voters = eligibleVoters(state);
  if (voters.length === 0 || !voters.every((v) => day.votes[v] !== undefined)) return;
  p.endsAt = Math.min(p.endsAt, now + state.config.lastCallMs);
  day.lastCall = true;
  void effects;
}

function tallyVotes(state: GameState, now: Millis, effects: Effect[]): void {
  const day = state.day!;
  const counts: Record<PlayerId, number> = {};
  for (const [voter, target] of Object.entries(day.votes)) {
    if (state.players[voter]?.alive && state.players[target]?.alive) counts[target] = (counts[target] ?? 0) + 1;
  }
  const best = Math.max(0, ...Object.values(counts));
  const top = state.order.filter((id) => best > 0 && counts[id] === best);
  const result: VoteResult =
    best === 0 ? { kind: "NO_VOTES" } : top.length === 1 ? { kind: "ELIMINATED", target: top[0]!, counts } : { kind: "TIE", counts };

  if (result.kind === "ELIMINATED") {
    setPhase(state, { kind: "VOTE_REVEAL", round: state.round, stage: "SUSPENSE", endsAt: now + state.config.lynchSuspenseMs, result }, now);
    return;
  }
  setPhase(state, { kind: "VOTE_REVEAL", round: state.round, stage: "RESULT", endsAt: now + state.config.voteRevealMs, result }, now);
}

// ── Avcı ─────────────────────────────────────────────────────────────────

function hunterFire(state: GameState, by: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "DAY" || p.stage !== "OPEN") throw new GameError("Avcı yalnızca gündüz ateş edebilir");
  const me = requirePlayer(state, by);
  if (!me.alive || me.role !== "AVCI") throw new GameError("Silahın yok");
  if (state.hunterBulletUsed) throw new GameError("Mermin kalmadı");
  setPhase(
    state,
    { kind: "HUNTER_AIM", round: state.round, hunterId: by, endsAt: now + state.config.hunterAimMs, resumeRemainingMs: Math.max(0, p.endsAt - now) },
    now,
  );
}

function hunterTarget(state: GameState, by: PlayerId, target: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "HUNTER_AIM" || p.hunterId !== by) throw new GameError("Şu an nişan almıyorsun");
  if (target === by || !state.players[target]?.alive) throw new GameError("Bu oyuncu vurulamaz");
  state.hunterBulletUsed = true;
  const deaths: PendingDeath[] = [{ playerId: target, cause: "AVCI_ATISI" }];
  if (ROLES[state.players[target]!.role].team !== "VAMPIR") deaths.push({ playerId: by, cause: "AVCI_BEDELI" });
  startDeathChain(state, deaths, { kind: "DAY_RESUME", remainingMs: p.resumeRemainingMs, lastCall: state.day?.lastCall ?? false }, now, effects);
}

/**
 * Avcı atışından (veya vazgeçmesinden) sonra gündüz kaldığı yerden sürer.
 * Ölenlerin oyları silinir; ölen birine oy verenlerin hakkı iade edilir.
 * İade son 10 saniyede olduysa sayaç yeniden gündüz süresine döner (onaylı kural).
 */
function resumeDay(state: GameState, remainingMs: Millis, now: Millis, effects: Effect[]): void {
  const day = state.day!;
  let refunded = false;
  for (const [voter, target] of Object.entries(day.votes)) {
    if (!state.players[voter]!.alive) delete day.votes[voter];
    else if (!state.players[target]!.alive) {
      delete day.votes[voter];
      refunded = true;
    }
  }
  let remaining = remainingMs;
  if (refunded && day.lastCall) {
    remaining = state.config.dayDurationMs;
    day.lastCall = false;
  }
  setPhase(state, { kind: "DAY", round: day.round, stage: "OPEN", endsAt: now + remaining }, now);
  checkAllVoted(state, now, effects);
}

// ── Gece ─────────────────────────────────────────────────────────────────

function emptyNight(round: number): NightRecord {
  return {
    round,
    vampireVotes: {},
    vampireTarget: null,
    attackingVampire: null,
    protect: null,
    seer: null,
    drunk: null,
    watch: null,
  };
}

function startNight(state: GameState, now: Millis, effects: Effect[]): void {
  state.night = emptyNight(state.round);
  state.nightStartedAt = now;
  const first = state.nightTurns[0];
  if (!first) return resolveDawn(state, now, effects);
  narrate(effects, "NIGHT_FALLS");
  enterTurn(state, first, "ANNOUNCE", now, effects, clipMs(state, "NIGHT_FALLS"));
}

function enterTurn(
  state: GameState,
  turn: NightTurnKind,
  stage: "ANNOUNCE" | "ACT" | "CLOSE",
  now: Millis,
  effects: Effect[],
  leadMs = 0,
): void {
  const round = state.round;
  if (stage === "ANNOUNCE") {
    narrate(effects, `TURN_WAKE_${turn}`);
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + leadMs + announceTimeoutMs(state, `TURN_WAKE_${turn}`), minEndsAt: null }, now);
    return;
  }
  if (stage === "CLOSE") {
    narrate(effects, `TURN_SLEEP_${turn}`);
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + announceTimeoutMs(state, `TURN_SLEEP_${turn}`), minEndsAt: null }, now);
    return;
  }
  const max = state.config.nightTurnMaxMs;
  if (turnActors(state, turn).length === 0) {
    // Sahibi ölü: süre rastgele (S12), yoksa sessizlik ölümü ele verir.
    const min = Math.min(state.config.deadTurnMinMs, max);
    const deadMax = Math.max(min, Math.min(state.config.deadTurnMaxMs, max));
    const rng = createRng(state.rng);
    const duration = min + rng.int(deadMax - min + 1);
    state.rng = rng.state;
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + duration, minEndsAt: null }, now);
    return;
  }
  // minEndsAt: turun şarkısı (Sarhoş, Bekçi) yarıda kesilmesin.
  const song = turn === "SARHOS" ? state.config.drunkTurnMs : turn === "BEKCI" ? state.config.watchmanMs : 0;
  setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + max, minEndsAt: song ? now + song : null }, now);
}

function advanceNight(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "NIGHT") return;
  if (p.stage === "ANNOUNCE") return enterTurn(state, p.turn, "ACT", now, effects);
  if (p.stage === "ACT") {
    if (p.turn === "VAMPIR") finalizeVampires(state);
    return enterTurn(state, p.turn, "CLOSE", now, effects);
  }
  const next = state.nightTurns[state.nightTurns.indexOf(p.turn) + 1];
  if (next) return enterTurn(state, next, "ANNOUNCE", now, effects);
  resolveDawn(state, now, effects);
}

/** Bu turda aksiyon alabilecek canlı oyuncular. */
export function turnActors(state: GameState, turn: NightTurnKind): PlayerId[] {
  return state.order.filter((id) => {
    const p = state.players[id]!;
    return p.alive && ROLES[p.role].nightTurn === turn;
  });
}

/** Gece seçiminde hedef olabilecek oyuncular (kısıtlar docs/01 §2). */
export function nightOptions(state: GameState, actor: PlayerId): PlayerId[] {
  const me = state.players[actor];
  const turn = me ? ROLES[me.role].nightTurn : null;
  if (!me || !turn) return [];
  return state.order.filter((id) => {
    const p = state.players[id]!;
    if (!p.alive) return false;
    switch (turn) {
      case "VAMPIR":
        return p.role !== "VAMPIR";
      case "DUKTUR":
        return id !== actor && id !== state.lastProtected;
      case "SARHOS":
        return id !== actor && id !== state.lastDrunk;
      case "POLIS":
      case "BEKCI":
        return id !== actor;
    }
  });
}

function nightPick(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  const night = state.night;
  if (p.kind !== "NIGHT" || p.stage !== "ACT" || !night) throw new GameError("Şu an gece seçimi yapılamaz");
  const me = requirePlayer(state, by);
  if (!me.alive || ROLES[me.role].nightTurn !== p.turn) throw new GameError("Şu an senin sıran değil");
  if (!nightOptions(state, by).includes(target)) throw new GameError("Bu oyuncu seçilemez");

  night.confirmed ??= [];
  night.pending ??= {};
  if (night.confirmed.includes(by)) throw new GameError("Seçimini onayladın, artık değiştiremezsin");

  // Seçili kişiye bir daha dokunmak seçimi kaldırır; onaylanana kadar değiştirilebilir.
  if (p.turn === "VAMPIR") {
    if (night.vampireVotes[by] === target) delete night.vampireVotes[by];
    else night.vampireVotes[by] = target;
    return;
  }
  if (night.pending[by] === target) delete night.pending[by];
  else night.pending[by] = target; // onaylanmazsa geçersiz
}

/** Her gece turunda seçim onayla kesinleşir. */
export const CONFIRM_TURNS: readonly NightTurnKind[] = ["VAMPIR", "DUKTUR", "POLIS", "SARHOS", "BEKCI"];

function nightConfirm(state: GameState, by: PlayerId, now: Millis): void {
  const p = state.phase;
  const night = state.night;
  if (p.kind !== "NIGHT" || p.stage !== "ACT" || !night) throw new GameError("Şu an onaylanacak seçim yok");
  const me = requirePlayer(state, by);
  if (!me.alive || ROLES[me.role].nightTurn !== p.turn) throw new GameError("Şu an senin sıran değil");
  night.confirmed ??= [];
  night.pending ??= {};
  if (night.confirmed.includes(by)) return;
  const target = p.turn === "VAMPIR" ? night.vampireVotes[by] : night.pending[by];
  if (!target) throw new GameError("Önce birini seç");
  night.confirmed.push(by);

  if (p.turn === "VAMPIR") {
    // Son 10 saniye ancak tüm canlı vampirler onaylayınca başlar.
    if (turnActors(state, "VAMPIR").every((v) => night.confirmed!.includes(v))) startLastCall(state, p, now);
    return;
  }
  if (p.turn === "DUKTUR") night.protect = target;
  if (p.turn === "POLIS") night.seer = { target, result: ROLES[state.players[target]!.role].seer };
  if (p.turn === "SARHOS") night.drunk = target;
  if (p.turn === "BEKCI") night.watch = { target, seen: pickVisitor(state, night, target, by) };
  startLastCall(state, p, now);
}

/** Hamle tamamlandı: sayaç son 10 saniyeye iner (turun şarkısı yarıda kalmayacak şekilde). */
function startLastCall(state: GameState, p: Extract<Phase, { kind: "NIGHT" }>, now: Millis): void {
  p.endsAt = Math.min(p.endsAt, Math.max(now + state.config.lastCallMs, p.minEndsAt ?? 0));
}

function finalizeVampires(state: GameState): void {
  const night = state.night!;
  const voters = turnActors(state, "VAMPIR");
  const tally = new Map<PlayerId, PlayerId[]>();
  for (const v of voters) {
    const t = night.vampireVotes[v];
    if (t && state.players[t]?.alive) tally.set(t, [...(tally.get(t) ?? []), v]);
  }
  const rng = createRng(state.rng);
  if (tally.size === 0) {
    // Hiç oy yoksa vampirler adına rastgele bir kurban seçilir.
    const options = state.order.filter((id) => state.players[id]!.alive && state.players[id]!.role !== "VAMPIR");
    if (voters.length === 0 || options.length === 0) return;
    night.vampireTarget = rng.pick(options);
    night.attackingVampire = rng.pick(voters);
    state.rng = rng.state;
    return;
  }
  const best = Math.max(...[...tally.values()].map((vs) => vs.length));
  const tied = state.order.filter((id) => (tally.get(id)?.length ?? 0) === best);
  const target = rng.pick(tied);
  night.vampireTarget = target;
  night.attackingVampire = rng.pick(tally.get(target)!);
  state.rng = rng.state;
}

/** Bekçi: hedefe bu gece gelenlerden rastgele biri (Bekçi turu en sonda olduğu için tüm ziyaretler bellidir). */
function pickVisitor(state: GameState, night: NightRecord, target: PlayerId, watcher: PlayerId): PlayerId | null {
  const visitors: PlayerId[] = [];
  const add = (turn: NightTurnKind, hit: boolean) => {
    if (!hit) return;
    for (const a of turnActors(state, turn)) if (a !== watcher && a !== target) visitors.push(a);
  };
  add("DUKTUR", night.protect === target);
  add("POLIS", night.seer?.target === target);
  add("SARHOS", night.drunk === target);
  if (night.vampireTarget === target && night.attackingVampire && night.attackingVampire !== target) {
    visitors.push(night.attackingVampire);
  }
  const unique = [...new Set(visitors)];
  if (unique.length === 0) return null;
  const rng = createRng(state.rng);
  const seen = rng.pick(unique);
  state.rng = rng.state;
  return seen;
}

function resolveDawn(state: GameState, now: Millis, effects: Effect[]): void {
  const night = state.night ?? emptyNight(state.round);
  const victim = night.vampireTarget;
  const doctorSaved = victim !== null && night.protect === victim;
  const deaths: PendingDeath[] = victim !== null && !doctorSaved ? [{ playerId: victim, cause: "VAMPIR" }] : [];
  state.lastProtected = night.protect;
  state.lastDrunk = night.drunk;

  const endsAt = now + (deaths.length === 0 ? state.config.dawnMessageMs : 3_000);
  void effects;
  setPhase(state, { kind: "DAWN", round: state.round, endsAt, doctorSaved, deaths }, now);
}

// ── Ölüm zinciri: sahne sahne açıklama ──────────────────────────────────
//
// Her ölüm bir dizi sahne (RevealFrame) olarak herkesin ekranında oynar:
//   Öldürülen oyuncu → … → "X KÖYLÜYDÜ"
//   Sevgili ise      → "SEVGİLİSİ DE Y"
//   Küçük Enişte ise → 10 sn geri sayım (intikam) → "Küçük Enişte yanında" → … → "Z götürdü"
// Zincir bitince: "OYUNA VEDA ETTİ(LER) …" → "Yaşayan vampir sayısı: N" → kazanma kontrolü.

type ChainReturn = Extract<Phase, { kind: "DEATH_CHAIN" }>["chain"]["returnTo"];

/** Sahne süreleri (ms). REVENGE süresi config.revengeMs'tir. */
export const FRAME_MS: Record<Exclude<RevealFrame["kind"], "REVENGE">, Millis> = {
  VICTIM: 3_000,
  DOTS: 2_000,
  ROLE: 3_500,
  LOVER: 3_500,
  NO_REVENGE: 2_500,
  ENISTE_TAKES: 2_500,
  TOOK: 3_500,
  FAREWELL: 4_000,
  VAMPIRES_LEFT: 3_500,
};

function startDeathChain(
  state: GameState,
  deaths: PendingDeath[],
  returnTo: ChainReturn,
  now: Millis,
  effects: Effect[],
  opts: { victimAlreadyShown?: boolean } = {},
): void {
  setPhase(
    state,
    {
      kind: "DEATH_CHAIN",
      endsAt: now,
      chain: {
        queue: [...deaths],
        frames: [],
        frame: null,
        died: [],
        farewellDone: false,
        // Linçte "Öldürülen oyuncu" sahnesi gerilim adımında zaten gösterildi.
        skipNextVictim: opts.victimAlreadyShown ?? false,
        pendingRevenge: [],
        activeRevenge: null,
        returnTo,
        // Vampirler gece birini öldürdüyse sabahki ses zincir boyunca sürer.
        ...(returnTo.kind === "AFTER_DAWN" ? { sound: { cue: "NIGHT_KILL" as const, since: dawnSince(state, now), plays: 2, maxMs: null } } : {}),
      },
    },
    now,
  );
  advanceDeathChain(state, now, effects);
}

/** Sabah ekranı açıldığı an (ölüm sesi oradan başlar). */
function dawnSince(state: GameState, now: Millis): Millis {
  return state.phase.kind === "DAWN" ? state.phaseStartedAt : now;
}

function advanceDeathChain(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN") return;
  const chain = p.chain;

  // İntikam süresi doldu ve seçim yapılmadı: kimse ölmez (S5).
  if (chain.frame?.kind === "REVENGE" && chain.activeRevenge !== null) {
    chain.frames.unshift({ kind: "NO_REVENGE", enisteId: chain.activeRevenge });
    chain.activeRevenge = null;
  }

  for (let guard = 0; guard < 100; guard++) {
    // 1) Sıradaki sahne
    const frame = chain.frames.shift();
    if (frame) {
      chain.frame = frame;
      state.phaseStartedAt = now;
      if (frame.kind === "REVENGE") {
        chain.activeRevenge = frame.enisteId;
        p.endsAt = now + state.config.revengeMs;
      } else {
        p.endsAt = now + (FRAME_MS[frame.kind] ?? 3_000);
      }
      if (frame.kind === "ENISTE_TAKES") chain.sound = { cue: "ENISTE_DEATH", since: now, plays: 2, maxMs: null };
      // Rol açıklanınca ses efekti (anlatıcı telefonda; zincir boyunca sürer, sonraki rol sesi onu değiştirir).
      if (frame.kind === "ROLE") {
        const fromDawn = chain.returnTo.kind === "AFTER_DAWN";
        if (frame.category === "VAMPIR") chain.sound = { cue: "VAMPIRE_DEATH", since: now, plays: 1, maxMs: 15_000 };
        // Gece öldürülen köylü için sabahki "gece ölünce" sesi zaten çalıyor.
        else if (frame.category === "KOYLU" && !fromDawn) chain.sound = { cue: "VILLAGER_DEATH", since: now, plays: 2, maxMs: null };
      }
      return;
    }

    // 2) Sıradaki ölüm → sahneleri
    const death = chain.queue.shift();
    if (death) {
      const victim = state.players[death.playerId];
      if (!victim?.alive) continue; // aynı kişi iki kez ölmez
      kill(state, victim, death.cause);
      chain.died.push(victim.id);
      const category = ROLES[victim.role].reveal;

      if (death.cause === "UZUNTU") {
        chain.frames.push({ kind: "LOVER", playerId: victim.id });
      } else if (death.cause === "INTIKAM") {
        chain.frames.push({ kind: "ENISTE_TAKES" }, { kind: "DOTS" }, { kind: "TOOK", playerId: victim.id });
        // Götürülenin rolü yalnızca zincir sürecekse söylenir (Sevgili / Enişte).
        if (category === "SEVGILI" || category === "KUCUK_ENISTE") chain.frames.push({ kind: "ROLE", playerId: victim.id, category });
      } else {
        if (!chain.skipNextVictim) chain.frames.push({ kind: "VICTIM", playerId: victim.id });
        chain.frames.push({ kind: "DOTS" }, { kind: "ROLE", playerId: victim.id, category });
      }
      chain.skipNextVictim = false;

      // Sevgili partneri hemen ardından ölür; Enişte'nin intikamı otomatik ölümlerden sonra gelir.
      if (victim.loverId && state.players[victim.loverId]?.alive) {
        chain.queue.unshift({ playerId: victim.loverId, cause: "UZUNTU" });
      }
      if (victim.role === "KUCUK_ENISTE") chain.pendingRevenge.push(victim.id);
      continue;
    }

    // 3) Otomatik ölümler bitti: sıradaki Küçük Enişte intikamını seçer (docs/01 §5).
    const eniste = chain.pendingRevenge.shift();
    if (eniste !== undefined) {
      chain.frames.push({ kind: "REVENGE", enisteId: eniste });
      continue;
    }

    // 4) Veda ve yaşayan vampir sayısı
    if (!chain.farewellDone && chain.died.length > 0) {
      chain.farewellDone = true;
      const vampires = Object.values(state.players).filter((x) => x.alive && ROLES[x.role].team === "VAMPIR").length;
      chain.frames.push({ kind: "FAREWELL", playerIds: [...chain.died] }, { kind: "VAMPIRES_LEFT", count: vampires });
      continue;
    }

    // 5) Zincir bitti; kazanma kontrolü ancak şimdi yapılır.
    chain.frame = null;
    return afterChain(state, chain.returnTo, now, effects);
  }
  throw new GameError("Ölüm zinciri sonlanmadı");
}

/** Küçük Enişte'nin intikam seçimi: canlı herhangi biri (Duktur koruması işlemez). */
export function revengeOptions(state: GameState): PlayerId[] {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN" || p.chain.activeRevenge === null) return [];
  const eniste = p.chain.activeRevenge;
  return state.order.filter((id) => id !== eniste && state.players[id]!.alive);
}

function revengePick(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN" || p.chain.activeRevenge !== by) throw new GameError("Şu an intikam sırası sende değil");
  if (!revengeOptions(state).includes(target)) throw new GameError("Bu oyuncu seçilemez");
  p.chain.activeRevenge = null;
  p.chain.queue.push({ playerId: target, cause: "INTIKAM" });
  p.endsAt = now; // geri sayım biter, zincir hemen devam eder
}

function afterChain(state: GameState, returnTo: ChainReturn, now: Millis, effects: Effect[]): void {
  const result = checkWin(state, now);
  if (result) return endGame(state, result, now, effects);
  switch (returnTo.kind) {
    case "AFTER_DAWN":
      return startDay(state, state.round + 1, now, effects);
    case "AFTER_LYNCH":
      return startNight(state, now, effects);
    case "DAY_RESUME":
      return resumeDay(state, returnTo.remainingMs, now, effects);
    case "AFTER_REMOVAL":
      throw new GameError("Bu dönüş henüz desteklenmiyor"); // Task 5–6
  }
}

function removePlayer(state: GameState, playerId: PlayerId, now: Millis, effects: Effect[]): void {
  const p = requirePlayer(state, playerId);
  if (!p.alive) return;
  kill(state, p, "AYRILDI");
  if (p.loverId && state.players[p.loverId]?.alive) kill(state, state.players[p.loverId]!, "UZUNTU");
  if (state.phase.kind === "GAME_OVER") return;
  const result = checkWin(state, now);
  if (result) endGame(state, result, now, effects);
}

// ── Kazanma ──────────────────────────────────────────────────────────────

/** docs/01 §7 — yalnızca zincir tamamen çözüldükten sonra çağrılır. */
export function checkWin(state: GameState, now: Millis): GameResult | null {
  const all = Object.values(state.players);
  const alive = all.filter((p) => p.alive);
  const seerDied = all.some((p) => p.role === "POLIS" && !p.alive);
  const result = (winner: Winner, winners: PlayerId[]): GameResult => ({ winner, winners, endedAt: now, seerDied });

  if (alive.length === 0) return result("BERABERE", []);
  const lovers = all.filter((p) => p.loverId !== null);
  if (lovers.length === 2 && lovers.every((p) => p.alive) && alive.length <= state.loversThreshold) {
    return result("SEVGILILER", lovers.map((p) => p.id));
  }
  const vampires = alive.filter((p) => ROLES[p.role].team === "VAMPIR").length;
  if (vampires === 0) return result("KOYLU", all.filter((p) => ROLES[p.role].team === "KOYLU").map((p) => p.id));
  if (vampires >= alive.length - vampires) return result("VAMPIR", all.filter((p) => ROLES[p.role].team === "VAMPIR").map((p) => p.id));
  return null;
}

function endGame(state: GameState, result: GameResult, now: Millis, effects: Effect[]): void {
  setPhase(state, { kind: "GAME_OVER", result }, now);
  effects.push({ type: "GAME_ENDED", result });
}

// ── Yardımcılar ─────────────────────────────────────────────────────────

function setPhase(state: GameState, phase: Phase, now: Millis): void {
  state.phase = phase;
  state.phaseStartedAt = now;
}

function narrate(effects: Effect[], clip: ClipId): void {
  effects.push({ type: "NARRATE", clip });
}

function clipMs(state: GameState, clip: ClipId): Millis {
  return state.config.clipDurationsMs[clip] ?? DEFAULT_CLIP_MS[clip];
}

function kill(state: GameState, player: GamePlayer, cause: DeathCause): void {
  player.alive = false;
  player.death = { cause, round: state.round, seq: ++state.deathSeq };
}

function requirePlayer(state: GameState, id: PlayerId): GamePlayer {
  const p = state.players[id];
  if (!p) throw new GameError("Oyuncu bu oyunda değil");
  return p;
}
