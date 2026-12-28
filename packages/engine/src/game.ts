// Oyun motoru: createGame / reduce / nextDeadline. Kurallar: docs/01-kurallar-state-machine.md
// Durum dışarıdan değişmez: reduce gelen durumun kopyası üzerinde çalışır.
import type { RoleAssignment } from "./assignRoles.ts";
import { DEFAULT_CLIP_MS, type ClipId, type MusicCue } from "./narration.ts";
import type { Effect, GameEvent } from "./protocol.ts";
import { NIGHT_TURN_ORDER, ROLES, gambleTarget, isEvil, isPolice, voteWeight } from "./roles.ts";
import { createRng } from "./rng.ts";
import type {
  DeathCause,
  GameConfig,
  GameResult,
  GamePlayer,
  GameState,
  InfoNote,
  Letter,
  Millis,
  NightRecord,
  NightTurnKind,
  PendingDeath,
  Phase,
  PlayerId,
  PoliceDuty,
  RevealCategory,
  RevealFrame,
  RoomSettings,
  SeerResult,
  SetupStep,
  ShavedRole,
  VoteResult,
  DeathChainState,
  VoteVerdict,
  Winner,
} from "./types.ts";
import { SKIP_VOTE } from "./types.ts";

export const GAME_TIMINGS = {
  /** Süre dolarken "SON 10 SANİYE" uyarısı. */
  lastCallMs: 10_000,
  chaosNightMs: 20_000,
  /** Seçim / oylama tamamlanınca kalan sayım (tüm roller, vampirler ve gündüz): 3 sn. */
  roleLastCallMs: 3_000,
  revengeMs: 20_000,
  hunterAimMs: 20_000,
  hunterRevealMs: 4_000,
  betMs: 20_000,
  setupLookMs: 20_000,
  voteRevealMs: 3_000,
  dayIntroMs: 3_000,
  /** Sahibi ölü rolün turu bu aralıkta rastgele sürer (S12). */
  deadTurnMinMs: 6_000,
  deadTurnMaxMs: 10_000,
  /** "X SARHOŞ" duyurusu. */
  drunkDayMs: 5_650,
  letterMs: 45_000,
  lynchSuspenseMs: 3_000,
  /** "Rolüne bak" adımının üst sınırı (herkes "Gördüm" derse erken biter). */
  roleLookMaxMs: 90_000,
  /** Sabah "DOKTOR KURTARDI" yazısı (alkış sesi iki kez sığsın diye biraz uzun). */
  dawnMessageMs: 6_500,
} as const;

export class GameError extends Error {
  readonly code = "GECERSIZ_HAMLE";
}

export interface Transition {
  state: GameState;
  effects: Effect[];
}

export function makeConfig(settings: RoomSettings, clipDurationsMs: Record<string, Millis> = DEFAULT_CLIP_MS): GameConfig {
  const { customRoles: _ignored, chaos, ...rest } = settings;
  return { ...rest, chaos: chaos === true, ...GAME_TIMINGS, clipDurationsMs };
}

// ── Kurulum ──────────────────────────────────────────────────────────────

export interface CreateGameInput {
  id: string;
  /** Masa sırası. */
  playerIds: readonly PlayerId[];
  assignment: RoleAssignment;
  config: GameConfig;
  now: Millis;
  lawyerSong?: 0 | 1;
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
    lawyerSong: input.lawyerSong ?? 0,
    rng: assignment.rng,
    startingCount: playerIds.length,
    order: [...playerIds],
    players,
    nightTurns,
    phase: { kind: "SETUP", step: "LOOK_ROLE", endsAt: now },
    phaseStartedAt: now,
    nightStartedAt: null,
    round: 1,
    day: null,
    night: null,
    lastProtected: {},
    lastDrunk: {},
    lastGossip: {},
    lastSilence: {},
    lastSong: {},
    lastCuffs: {},
    lastCoffee: {},
    lastCurse: {},
    lastLetters: [],
    cult: [],
    shaved: {},
    seen: {},
    lawyersUsed: [],
    gambleHits: 0,
    huntersFired: [],
    deathSeq: 0,
    acknowledged: [],
  };
  const effects: Effect[] = [];
  enterSetup(state, "LOOK_ROLE", now, effects);
  return { state, effects };
}

/** Güncelleme sırasında süren (eski biçimde kayıtlı) oyunu yeni biçime çevirir; yeni biçime dokunmaz. */
/** Kurucu yokken duran oyunu sürdürür: tüm anlar duraklama süresi kadar ileri alınır, kalan süreler değişmez. */
export function shiftGame(state: GameState, ms: Millis): GameState {
  const TIMES = new Set(["startedAt", "endedAt", "phaseStartedAt", "nightStartedAt", "endsAt", "openedAt", "since", "quietAt", "hunterMissedAt", "drawnAt", "firedAt"]);
  const walk = (v: unknown, key: string, all: boolean): unknown => {
    if (typeof v === "number") return all || TIMES.has(key) ? v + ms : v;
    if (Array.isArray(v)) return v.map((x) => walk(x, "", all));
    if (v !== null && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k, all || k === "deadDoneAt")]));
    }
    return v;
  };
  return { ...(walk(state, "", false) as GameState), config: state.config };
}

export function upgradeGame(saved: GameState): GameState {
  if (Array.isArray(saved.huntersFired)) return saved.cult && saved.lastCuffs && saved.seen ? saved : withNewRoleFields(structuredClone(saved));
  type OldNight = { protect?: PlayerId | null; seer?: NightRecord["seers"][string] | null; drunk?: PlayerId | null; watch?: NightRecord["watches"][string] | null; confirmed?: PlayerId[] };
  type Old = { hunterBulletUsed?: boolean; lastProtected?: unknown; lastDrunk?: unknown; day?: { drunk?: PlayerId | null } | null; night?: OldNight | null };
  const state = structuredClone(saved);
  const old = saved as unknown as Old;
  const ofRole = (role: GamePlayer["role"]) => state.order.concat(Object.keys(state.players)).find((id) => state.players[id]?.role === role);
  const by = <T>(role: GamePlayer["role"], value: T | null | undefined): Record<PlayerId, T> => {
    const id = ofRole(role);
    return id && value ? { [id]: value } : {};
  };
  const hunter = ofRole("AVCI");
  state.huntersFired = old.hunterBulletUsed && hunter ? [hunter] : [];
  state.lastProtected = by("DUKTUR", old.lastProtected as PlayerId | null);
  state.lastDrunk = by("SARHOS", old.lastDrunk as PlayerId | null);
  if (state.day) state.day.drunks = old.day?.drunk ? [old.day.drunk] : [];
  if (state.night) {
    const n = old.night ?? {};
    state.night = {
      ...state.night,
      protects: by("DUKTUR", n.protect),
      seers: by("POLIS", n.seer),
      drunks: by("SARHOS", n.drunk),
      watches: by("BEKCI", n.watch),
      decoys: {},
      done: n.confirmed ?? [],
    };
  }
  return withNewRoleFields(state);
}

/** Sonradan eklenen rollerden önce kaydedilmiş oyuna boş alanlarını ekler. */
function withNewRoleFields(state: GameState): GameState {
  state.lastGossip ??= {};
  state.lastSilence ??= {};
  state.lastSong ??= {};
  state.lastCuffs ??= {};
  state.lastCoffee ??= {};
  state.lastCurse ??= {};
  state.lastLetters ??= [];
  state.cult ??= [];
  state.shaved ??= {};
  state.seen ??= {};
  state.lawyersUsed ??= [];
  state.gambleHits ??= 0;
  state.config = { ...GAME_TIMINGS, ...state.config };
  if (state.day) state.day = { ...state.day, gossiped: state.day.gossiped ?? [], silenced: state.day.silenced ?? [], singers: state.day.singers ?? [], cuffs: state.day.cuffs ?? [], bets: state.day.bets ?? {}, letters: state.day.letters ?? [], lettersRead: state.day.lettersRead ?? 0 };
  if (state.phase.kind === "HUNTER_AIM") state.phase.stage ??= "AIM";
  // Avcı atışından sonra eskiden gündüz kaldığı yerden sürerdi; artık baştan başlar.
  if (state.phase.kind === "DEATH_CHAIN" && (state.phase.chain.returnTo.kind as string) === "DAY_RESUME") state.phase.chain.returnTo = { kind: "DAY_RESTART" };
  if (state.night) state.night = { ...emptyNight(state.night.round), ...state.night };
  return state;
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
    case "NARRATION_DONE":
      narrationDone(state, event.clip, now);
      break;
    case "HUNTER_FIRE":
      hunterFire(state, event.by, now, effects);
      break;
    case "HUNTER_TARGET":
      hunterTarget(state, event.by, event.target, now);
      break;
    case "BET":
      placeBet(state, event.by, event.target, now);
      break;
    case "LETTER":
      writeLetter(state, event.by, event.text, now);
      break;
    case "DEFEND":
      defend(state, event.by, event.target, now, effects);
      break;
    case "SHEPHERD_PICK":
      shepherdPick(state, event.by, event.target, now);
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
  if (p.kind === "DAY" && p.stage === "OPEN" && state.day) {
    // Gündüz: sayaç 10 sn'ye inince "SON 10 SANİYE" uyarısı için ara durak (S4).
    const next = state.day.lastCall ? p.endsAt : p.endsAt - state.config.lastCallMs;
    return Math.min(next, quietDeadline(state) ?? next);
  }
  return p.endsAt;
}

/** Tartışma açılalı bu kadar oldu ve hiç oy yoksa sessizlik sesi çalar. */
const QUIET_MS = 60_000;

/** Kimse oy vermediyse sessizlik sesinin çalacağı an; gündüz ondan önce bitiyorsa yok. */
function quietDeadline(state: GameState): Millis | null {
  const p = state.phase;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !state.day || state.day.quietAt !== undefined || Object.keys(state.day.votes).length > 0) return null;
  const at = state.phaseStartedAt + QUIET_MS;
  return at < p.endsAt ? at : null;
}

function advance(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  switch (p.kind) {
    case "SETUP":
      return advanceSetup(state, p.step, now, effects);
    case "DAY":
      if (p.stage === "BET") return enterDayIntro(state, now, effects);
      if (p.stage === "INTRO" && state.day!.drunks.some((id) => state.players[id]?.alive)) {
        // Sarhoş herkese duyurulur; adım şarkı bitince kapanır.
        setPhase(state, { kind: "DAY", round: p.round, stage: "DRUNK", endsAt: now + state.config.drunkDayMs }, now);
        return;
      }
      if (p.stage === "DEFENSE") {
        setPhase(state, { kind: "DAY", round: p.round, stage: "OPEN", endsAt: now + (p.resumeMs ?? SAVED_EXTRA_MS) }, now);
        return;
      }
      if ((p.stage === "INTRO" || p.stage === "DRUNK") && state.day!.letters.length > 0) {
        setPhase(state, { kind: "DAY", round: p.round, stage: "MAIL", endsAt: now + SONG_MS }, now); // önce şarkısı
        return;
      }
      if (p.stage !== "OPEN" && readNextLetter(state, now, effects)) return;
      if (p.stage !== "OPEN") {
        state.day!.openedAt = now;
        setPhase(state, { kind: "DAY", round: p.round, stage: "OPEN", endsAt: now + state.config.dayDurationMs }, now);
        return;
      }
      if (nextDeadline(state) === quietDeadline(state)) {
        state.day!.quietAt = now;
        return;
      }
      if (!state.day!.lastCall) {
        state.day!.lastCall = true;
        return;
      }
      return tallyVotes(state, now, effects);
    case "NIGHT":
      return advanceNight(state, now, effects);
    case "NIGHT_CHAOS":
      return advanceChaos(state, now, effects);
    case "DAWN":
      if (p.stage === "WAKE") {
        const ms = p.deaths.length === 0 || p.doctorSaved ? state.config.dawnMessageMs : READ_MS;
        setPhase(state, { ...p, stage: "RESULT", endsAt: now + ms }, now);
        return;
      }
      if (p.deaths.length > 0) {
        // Ölüm sesi sabah yazısında başladı; o ekranda alkış çaldıysa şimdi başlar.
        const sound = { cue: "NIGHT_DEATH", since: p.doctorSaved ? now : state.phaseStartedAt } as const;
        return startDeathChain(state, p.deaths, { kind: "AFTER_DAWN" }, now, effects, { sound });
      }
      return afterChain(state, { kind: "AFTER_DAWN" }, now, effects);
    case "DEATH_CHAIN":
      return advanceDeathChain(state, now, effects);
    case "HUNTER_AIM":
      if (p.stage === "REVEAL") {
        setPhase(state, { ...p, stage: "AIM", endsAt: now + state.config.hunterAimMs }, now);
        return;
      }
      // Son sayım bitti: Avcı ateş eder (bu arada ikisinden biri oyundan çıkarıldıysa atış olmaz).
      if (p.target && state.players[p.target]!.alive && state.players[p.hunterId]!.alive) return shoot(state, p.hunterId, p.target, p.firedAt ?? now, now, effects);
      // Avcı süre içinde hedef seçmedi: mermisi boşa gitti, gündüz kaldığı yerden sürer.
      if (!p.target && state.players[p.hunterId]!.alive) state.day!.hunterMissedAt = now;
      return resumeDay(state, p.resumeRemainingMs, now, effects);
    case "VOTE_REVEAL":
      if (p.stage === "CLOSED" && p.verdict) {
        const ms = p.verdict.muhtar !== null ? VERDICT_LONG_MS : READ_MS;
        setPhase(state, { ...p, stage: "VERDICT", endsAt: now + ms }, now);
        return;
      }
      if (p.stage === "CLOSED" || p.stage === "VERDICT") {
        const suspense = p.result.kind === "ELIMINATED";
        // Avukat'ın rolü oyundaysa (ölü ya da hakkını kullanmış olsa da) karar verecek kadar beklenir.
        const base = suspense ? (lawyerInGame(state) ? LAWYER_SUSPENSE_MS : state.config.lynchSuspenseMs) : state.config.voteRevealMs;
        const ms = isTie(p) ? Math.max(base, TIE_RESULT_MS) : base;
        setPhase(state, { ...p, stage: suspense ? "SUSPENSE" : "RESULT", endsAt: now + ms }, now);
        return;
      }
      if (p.stage === "SUSPENSE" && p.defended && p.result.kind === "ELIMINATED") return protectClient(state, p.result.target, SAVED_EXTRA_MS, now, effects);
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

/** Yalnızca yazı olan ekranların okunma süresi. */
const READ_MS = 3_000;
/** Avukat ve mektup ekranları şarkıları bitene kadar kalır (lawyer_1/2.mp3, letter.mp3). */
const SONG_MS = 10_000;
/** Muhtar açıklaması olan karar ekranı. */
const VERDICT_LONG_MS = 4_500;
/** Beraberlikte sonucun açıklandığı ekran: beraberlik sesi (5,5 sn) sığsın. */
const TIE_RESULT_MS = 5_600;
/** Oylama berabere bitti mi (eski kayıtlarda verdict yok). */
export const isTie = (p: Extract<Phase, { kind: "VOTE_REVEAL" }>): boolean => (p.verdict?.tied.length ?? 0) > 0;
/** Avukat rolü oyundaysa (ölmüş olsa da) oylar kesinleşince sayılan süre; asılacak kişi görünürken LAWYER_SUSPENSE_MS. */
const LAWYER_MS = 10_000;
const LAWYER_SUSPENSE_MS = 5_000;
/** Avukat tartışmada kullanınca kalan süreye eklenen; asılacak kişiyi kurtarınca açılan yeni süre. */
const DEFENSE_EXTRA_MS = 30_000;
const SAVED_EXTRA_MS = 60_000;
/** Ölmek üzere olan Çoban'ın seçim süresi. */
const SHEPHERD_PICK_MS = 10_000;
/** Kayıttan sonra telefonun kendi sesiyle okunan ad(lar)ın süresi. */
const NAMES_MS = 4_000;
/** Anons ekranı, anons erken bitse de en az bu kadar görünür. */
const MIN_SCREEN_MS = 2_000;

/** Anlatıcı telefondan haber gelmezse (sesi kapalı, bağlantı yok) adım bu süre sonunda ilerler. */
function announceTimeoutMs(state: GameState, clip: ClipId): Millis {
  return Math.round(clipMs(state, clip) * 1.5) + 3_000;
}

/** Anlatıcı telefon anonsu okumayı bitirdi: sonraki adım (şarkı ve sayaç) şimdi başlar. */
function narrationDone(state: GameState, clip: ClipId, now: Millis): void {
  const p = state.phase;
  const finish = (expected: ClipId | null, minMs = 0) => {
    if (clip === expected && "endsAt" in p && p.endsAt !== null) p.endsAt = Math.min(p.endsAt, Math.max(now, state.phaseStartedAt + minMs));
  };
  switch (p.kind) {
    case "NIGHT":
      if (p.stage === "ANNOUNCE") finish(wakeClip(state, p.turn));
      else if (p.stage === "CLOSE") finish(`TURN_SLEEP_${p.turn}`);
      return;
    case "NIGHT_CHAOS":
      if (p.stage === "INTRO") finish("CHAOS_START");
      return;
    case "SETUP":
      if (p.step === "EYES_CLOSE" || p.step === "VAMPIRES_SLEEP" || p.step === "LOVERS_SLEEP" || p.step === "WAKE") finish(SETUP_CLIP[p.step], MIN_SCREEN_MS);
      return;
    case "DAY":
      if (p.stage === "INTRO") finish("DAY_START", READ_MS);
      else if (p.stage === "DEFENSE") finish("LAWYER", SONG_MS);
      else if (p.stage === "LETTER") finish("LETTER", READ_MS + currentLetter(state)!.text.length * 50);
      return;
    case "VOTE_REVEAL":
      if (p.stage === "CLOSED") finish("VOTE_CLOSED", MIN_SCREEN_MS);
      return;
    case "DAWN":
      if (p.stage === "WAKE") finish(state.config.chaos ? "CHAOS_END" : "NIGHT_END", MIN_SCREEN_MS);
      return;
  }
}

// ── Tanışma gecesi ──────────────────────────────────────────────────────

const SETUP_CLIP: Record<SetupStep, ClipId | null> = {
  LOOK_ROLE: null,
  EYES_CLOSE: "NIGHT_START",
  VAMPIRES_LOOK: "VAMPIRES_WAKE",
  VAMPIRES_SLEEP: "EYES_CLOSE",
  LOVERS_LOOK: "LOVERS_WAKE",
  LOVERS_SLEEP: "EYES_CLOSE",
  WAKE: "SETUP_WAKE",
};

const SETUP_ORDER: readonly SetupStep[] = ["LOOK_ROLE", "EYES_CLOSE", "VAMPIRES_LOOK", "VAMPIRES_SLEEP", "LOVERS_LOOK", "LOVERS_SLEEP", "WAKE"];

function enterSetup(state: GameState, step: SetupStep, now: Millis, effects: Effect[]): void {
  const clip = SETUP_CLIP[step];
  let duration: Millis;
  if (step === "LOOK_ROLE") duration = state.config.roleLookMaxMs;
  else if (step === "VAMPIRES_LOOK") duration = clipMs(state, "VAMPIRES_WAKE") + state.config.setupLookMs;
  else if (step === "LOVERS_LOOK") duration = clipMs(state, "LOVERS_WAKE") + state.config.setupLookMs;
  else duration = announceTimeoutMs(state, clip!);
  state.lookAcks = [];
  setPhase(state, { kind: "SETUP", step, endsAt: now + duration }, now);
  if (clip) narrate(effects, clip);
}

function advanceSetup(state: GameState, step: SetupStep, now: Millis, effects: Effect[]): void {
  let next = SETUP_ORDER[SETUP_ORDER.indexOf(step) + 1];
  // Sevgili yoksa sevgililer adımları atlanır.
  const hasLovers = Object.values(state.players).some((pl) => pl.role === "SEVGILI");
  while (next && !hasLovers && (next === "LOVERS_LOOK" || next === "LOVERS_SLEEP")) next = SETUP_ORDER[SETUP_ORDER.indexOf(next) + 1];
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
    p.endsAt = now; // herkes gördü
  }
}

/** Vampirler birbirini görünce "Gördüm" der; hepsi deyince adım beklemeden biter. */
export function lookers(state: GameState, step: SetupStep): PlayerId[] {
  if (step === "VAMPIRES_LOOK") return state.order.filter((id) => isEvil(state.players[id]!.role));
  if (step === "LOVERS_LOOK") return state.order.filter((id) => state.players[id]!.role === "SEVGILI");
  return [];
}

function ackLook(state: GameState, p: Extract<Phase, { kind: "SETUP" }>, by: PlayerId, now: Millis): void {
  const group = lookers(state, p.step);
  if (!group.includes(by)) throw new GameError("Şu an senin sıran değil");
  state.lookAcks ??= [];
  if (!state.lookAcks.includes(by)) state.lookAcks.push(by);
  if (group.every((id) => state.lookAcks!.includes(id))) {
    p.endsAt = Math.max(now, state.phaseStartedAt + clipMs(state, p.step === "LOVERS_LOOK" ? "LOVERS_WAKE" : "VAMPIRES_WAKE"));
  }
}

// ── Gündüz (Task 4: yalnızca giriş + sayaç; oylama Task 5) ───────────────

function startDay(state: GameState, round: number, now: Millis, effects: Effect[]): void {
  state.round = round;
  state.nightStartedAt = null;
  const drunks = round > 1 ? [...new Set(Object.values(state.lastDrunk))].filter((id) => state.players[id]?.alive) : [];
  const aliveTargets = (last: Record<PlayerId, PlayerId>) => (round > 1 ? Object.values(last).filter((id) => state.players[id]?.alive) : []);
  state.day = { round, votes: {}, drunks, gossiped: aliveTargets(state.lastGossip), silenced: [...new Set(aliveTargets(state.lastSilence))], singers: [...new Set(aliveTargets(state.lastSong))], cuffs: round > 1 ? Object.values(state.lastCuffs) : [], bets: {}, defended: null, letters: round > 1 ? state.lastLetters : [], lettersRead: 0, lastCall: false };
  // Kumarbaz ölmüş olsa bile kumar ekranı açılır; yoksa öldüğü anlaşılır.
  if (Object.values(state.players).some((p) => p.role === "KUMARBAZ")) {
    setPhase(state, { kind: "DAY", round, stage: "BET", endsAt: now + state.config.betMs }, now);
    narrate(effects, "GAMBLE_START");
    return;
  }
  enterDayIntro(state, now, effects);
}

function enterDayIntro(state: GameState, now: Millis, effects: Effect[]): void {
  // Anons bitince sarhoş duyurusu / tartışma sayacı ve gündüz sesi başlar.
  setPhase(state, { kind: "DAY", round: state.round, stage: "INTRO", endsAt: now + announceTimeoutMs(state, "DAY_START") }, now);
  narrate(effects, "DAY_START");
}

/** LETTER adımında okunan mektup. */
export function currentLetter(state: GameState): Letter | null {
  const p = state.phase;
  return p.kind === "DAY" && p.stage === "LETTER" && state.day ? (state.day.letters[state.day.lettersRead - 1] ?? null) : null;
}

/** Sıradaki mektubu herkese okur; okunacak mektup kalmadıysa false. */
function readNextLetter(state: GameState, now: Millis, effects: Effect[]): boolean {
  const day = state.day!;
  const letter = day.letters[day.lettersRead];
  if (!letter) return false;
  day.lettersRead++;
  // Kayıt + metnin okunuşu (~90 ms/harf, ad dahil); anlatıcıdan "bitti" gelirse erken geçer.
  const reading = letter.text.length * 90 + 3_000;
  setPhase(state, { kind: "DAY", round: day.round, stage: "LETTER", endsAt: now + announceTimeoutMs(state, "LETTER") + Math.round(reading * 1.5) }, now);
  effects.push({ type: "NARRATE", clip: "LETTER", letter });
  return true;
}

/** Kumar ekranında seçilebilecekler: kendisi dışında canlı herkes. */
export function betOptions(state: GameState, by: PlayerId): PlayerId[] {
  return state.order.filter((id) => id !== by && state.players[id]!.alive);
}

/** Sabah kumarı: önce bugün asılacak, sonra bu gece ölecek kişi. Canlı herkes oynar, yalnızca Kumarbaz'ınki sayılır. */
function placeBet(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "BET" || !day) throw new GameError("Şu an kumar oynanmıyor");
  if (!requirePlayer(state, by).alive) throw new GameError("Ölüler kumar oynayamaz");
  const bet = day.bets[by];
  if (bet?.night) throw new GameError("Tahminini yaptın, artık değiştiremezsin");
  if (!betOptions(state, by).includes(target)) throw new GameError("Bu oyuncu seçilemez");
  day.bets[by] = bet ? { ...bet, night: target } : { lynch: target, night: null };
  if (state.order.every((id) => !state.players[id]!.alive || day.bets[id]?.night)) p.endsAt = Math.min(p.endsAt, now + state.config.roleLastCallMs);
}

/** Asılan ya da gece ölen açıklandı: yaşayan Kumarbaz bildiyse sayısı artar; hedefe ulaştıysa oyunu kazanır. */
function settleBet(state: GameState, cause: "LINC" | "VAMPIR", now: Millis): GameResult | null {
  const gambler = Object.values(state.players).find((p) => p.role === "KUMARBAZ");
  const bet = gambler && state.day?.bets[gambler.id];
  if (!gambler?.alive || !bet) return null;
  const guess = cause === "LINC" ? bet.lynch : bet.night;
  const death = guess ? state.players[guess]?.death : null;
  // Vampirlerin kurbanı yerine Fedai öldüyse gecenin ölüsü odur.
  const real = death?.cause === "FEDA" ? "VAMPIR" : death?.cause;
  if (!death || real !== cause || death.round !== state.round) return null;
  state.gambleHits++;
  if (state.gambleHits < gambleTarget(state.startingCount)) return null;
  return { winner: "KUMARBAZ", winners: [gambler.id], endedAt: now };
}

/** Kelepçeyle (birden fazla Kelepçeci varsa zincirleme) bağlı canlı oyuncular; kendisi dahil. */
function cuffedWith(state: GameState, id: PlayerId): PlayerId[] {
  const group = [id];
  for (const x of group) {
    for (const pair of state.day?.cuffs ?? []) {
      if (!pair.includes(x) || !pair.every((y) => state.players[y]?.alive)) continue;
      for (const y of pair) if (!group.includes(y)) group.push(y);
    }
  }
  return group;
}

/** Bugün oy kullanabilecekler: canlı ve sarhoş olmayan. */
export function eligibleVoters(state: GameState): PlayerId[] {
  const day = state.day;
  return state.order.filter((id) => state.players[id]!.alive && !day?.drunks.includes(id));
}

function dayVote(state: GameState, by: PlayerId, target: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !day) throw new GameError("Şu an oylama yok");
  const me = requirePlayer(state, by);
  if (!me.alive) throw new GameError("Ölüler oy veremez");
  if (day.drunks.includes(by)) throw new GameError("Sarhoşsun, bugün oy kullanamazsın");
  if (day.votes[by] !== undefined) throw new GameError("Oyunu zaten verdin; oy geri alınamaz");
  if (target !== SKIP_VOTE && (target === by || !state.players[target]?.alive)) throw new GameError("Bu oyuncuya oy verilemez");
  if (target === day.defended) throw new GameError("Avukat onu koruyor; bu gündüz ona oy verilemez");
  const group = cuffedWith(state, by);
  if (group.includes(target)) throw new GameError("Kelepçeli olduğun kişiye oy veremezsin");
  // Kelepçeliler aynı kişiye oy verir: ilk oy veren hepsinin oyunu belirler (sarhoşun oyu yine yoktur).
  for (const id of group) if (!day.drunks.includes(id) && day.votes[id] === undefined) day.votes[id] = target;
  checkAllVoted(state, now, effects);
}

/**
 * Kalan oylar sonucu artık değiştiremez mi? Ekranda görünen sayılarla ve oyunda Muhtar varsa (ölmüş olsa da)
 * bir oy payla bakılır: oylamanın erken bitmesi Muhtar'ın kime oy verdiğini ele vermez.
 */
export function voteDecided(state: GameState): boolean {
  const votes = state.day?.votes ?? {};
  if (Object.keys(votes).length === 0) return false; // dedikodu tek başına kimseyi astırmaz
  const left = eligibleVoters(state).filter((id) => votes[id] === undefined).length;
  const muhtars = Object.values(state.players).filter((p) => p.role === "MUHTAR").length;
  const [first = 0, second = 0] = Object.values(dayCounts(state, true)).sort((a, b) => b - a);
  return first - second > left + muhtars;
}

/** Herkes oy verdiyse ya da sonuç kesinleştiyse sayaç son 3 saniyeye (Avukat rolü oyundaysa 10 saniyeye) iner. */
function checkAllVoted(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  const day = state.day;
  if (p.kind !== "DAY" || p.stage !== "OPEN" || !day) return;
  const voters = eligibleVoters(state);
  if (voters.length === 0 || !(voters.every((v) => day.votes[v] !== undefined) || voteDecided(state))) return;
  p.endsAt = Math.min(p.endsAt, now + (lawyerInGame(state) ? LAWYER_MS : state.config.roleLastCallMs));
  day.lastCall = true;
  void effects;
}

/**
 * Hedef başına oy: Muhtar 2 sayılır, dedikodu 1 ekler.
 * shown: ekranda görünen sayı; Muhtar belli olmasın diye onun oyu da 1 görünür.
 */
export function dayCounts(state: GameState, shown = false): Record<PlayerId, number> {
  const counts: Record<PlayerId, number> = {};
  const add = (target: PlayerId, n: number) => {
    if (target === state.day?.defended) return; // dedikodu da Avukat'ın müvekkiline işlemez
    if (target === SKIP_VOTE || state.players[target]?.alive) counts[target] = (counts[target] ?? 0) + n;
  };
  for (const [voter, target] of Object.entries(state.day?.votes ?? {})) {
    const p = state.players[voter];
    if (p?.alive) add(target, shown ? 1 : voteWeight(p.role));
  }
  for (const target of state.day?.gossiped ?? []) add(target, 1);
  return counts;
}

/** En çok oyu alanlar (oyuncu sırasıyla, SKIP_VOTE en sonda). */
function topVoted(state: GameState, counts: Record<PlayerId, number>): PlayerId[] {
  const best = Math.max(0, ...Object.values(counts));
  return [...state.order, SKIP_VOTE].filter((id) => best > 0 && counts[id] === best);
}

/** Beraberlik var mı; ekranda görünen sayılarla gerçek sonuç Muhtar yüzünden ayrışıyor mu. */
function voteVerdict(state: GameState, top: PlayerId[]): VoteVerdict {
  const shown = topVoted(state, dayCounts(state, true));
  const same = shown.length === top.length && shown.every((id) => top.includes(id));
  if (top.length > 1) return { tied: top, muhtar: same ? null : "MADE_TIE" };
  return { tied: [], muhtar: same ? null : "BROKE_TIE" }; // tek Muhtar en fazla eşitliği bozabilir
}

function tallyVotes(state: GameState, now: Millis, effects: Effect[]): void {
  const day = state.day!;
  const counts = Object.keys(day.votes).length > 0 ? dayCounts(state) : {}; // dedikodu tek başına kimseyi astırmaz
  const top = topVoted(state, counts);
  // Eşitlikte eşit oyu alanlar (Kimse ölmesin dahil) arasından rastgele biri çıkar; herkesin şansı eşittir.
  let chosen: PlayerId | undefined = top[0];
  const drawn = top.length > 1;
  if (drawn) {
    const rng = createRng(state.rng);
    chosen = rng.pick(top);
    state.rng = rng.state;
  }
  const result: VoteResult =
    top.length === 0
      ? { kind: "NO_VOTES" }
      : chosen === SKIP_VOTE
        ? { kind: "SKIPPED", counts, ...(drawn ? { drawn: true } : {}) }
        : { kind: "ELIMINATED", target: chosen!, counts, ...(drawn ? { drawn: true } : {}) };

  setPhase(state, { kind: "VOTE_REVEAL", round: state.round, stage: "CLOSED", endsAt: now + announceTimeoutMs(state, "VOTE_CLOSED"), result, verdict: top.length > 0 ? voteVerdict(state, top) : null }, now);
  narrate(effects, "VOTE_CLOSED");
}

// ── Avukat ───────────────────────────────────────────────────────────────

/** Rol oyunda mı; sahibi ölmüş ya da hakkını kullanmış olsa da süreler aynı kalır ki belli olmasın. */
const lawyerInGame = (state: GameState): boolean => Object.values(state.players).some((p) => p.role === "AVUKAT");

/** Avukat (oyunda bir kez): tartışmada istediğini, sonra yalnızca asılmak üzere olanı korur; kendini koruyamaz. */
function defend(state: GameState, by: PlayerId, target: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  const me = requirePlayer(state, by);
  if (me.role !== "AVUKAT" || !me.alive) throw new GameError("Savunma hakkın yok");
  if (state.lawyersUsed.includes(by)) throw new GameError("Savunma hakkını kullandın");
  if (target === by) throw new GameError("Kendini savunamazsın");
  if (p.kind === "DAY" && p.stage === "OPEN") {
    if (!state.players[target]?.alive) throw new GameError("Bu oyuncu savunulamaz");
    state.lawyersUsed.push(by);
    return protectClient(state, target, Math.max(0, p.endsAt - now) + DEFENSE_EXTRA_MS, now, effects);
  }
  if (p.kind !== "VOTE_REVEAL" || p.stage !== "SUSPENSE" || p.result.kind !== "ELIMINATED" || p.result.target !== target) throw new GameError("Şu an bu oyuncuyu savunamazsın");
  state.lawyersUsed.push(by);
  p.defended = true; // süre kısalmaz: Avukat'ın dokunduğu an belli olmasın
}

/** Müvekkil herkese duyurulur, bütün oylar iade edilir; gündüz `resumeMs` süreyle devam eder. Avukat'ın kim olduğu söylenmez. */
function protectClient(state: GameState, client: PlayerId, resumeMs: Millis, now: Millis, effects: Effect[]): void {
  const day = state.day!;
  day.defended = client;
  day.votes = {};
  day.lastCall = false;
  delete day.quietAt;
  delete day.hunterMissedAt;
  setPhase(state, { kind: "DAY", round: day.round, stage: "DEFENSE", endsAt: now + Math.max(SONG_MS, announceTimeoutMs(state, "LAWYER") + NAMES_MS), resumeMs }, now);
  effects.push({ type: "NARRATE", clip: "LAWYER", who: [client] });
}

// ── Avcı ─────────────────────────────────────────────────────────────────

function hunterFire(state: GameState, by: PlayerId, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "DAY" || p.stage !== "OPEN") throw new GameError("Avcı yalnızca oylama bitmeden ateş edebilir");
  const me = requirePlayer(state, by);
  if (!me.alive || me.role !== "AVCI") throw new GameError("Silahın yok");
  if (state.huntersFired.includes(by)) throw new GameError("Mermin kalmadı");
  // Silahını çekti: kimliği herkese açıklanır, geri dönüş yok; seçmezse de mermisi gider.
  state.huntersFired.push(by);
  setPhase(
    state,
    { kind: "HUNTER_AIM", round: state.round, stage: "REVEAL", hunterId: by, drawnAt: now, endsAt: now + state.config.hunterRevealMs, resumeRemainingMs: Math.max(0, p.endsAt - now) },
    now,
  );
}

function hunterTarget(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  if (p.kind !== "HUNTER_AIM" || p.stage === "REVEAL" || p.hunterId !== by) throw new GameError("Şu an nişan almıyorsun");
  if (target === by || !state.players[target]?.alive) throw new GameError("Bu oyuncu vurulamaz");
  if (p.target) throw new GameError("Hedefini seçtin, artık değiştiremezsin");
  p.target = target;
  p.firedAt = now;
  p.endsAt = Math.min(p.endsAt, now + state.config.roleLastCallMs);
}

function shoot(state: GameState, by: PlayerId, target: PlayerId, firedAt: Millis, now: Millis, effects: Effect[]): void {
  const deaths: PendingDeath[] = [{ playerId: target, cause: "AVCI_ATISI" }];
  if (ROLES[state.players[target]!.role].team !== "VAMPIR") deaths.push({ playerId: by, cause: "AVCI_BEDELI" });
  startDeathChain(state, deaths, { kind: "DAY_RESTART" }, now, effects, {
    sound: { cue: "HUNTER_SHOT", since: firedAt },
  });
}

/**
 * Avcı ateş etmeden süresi dolduysa gündüz kaldığı yerden sürer.
 * Bu sırada oyundan çıkarılanların ve onlara verilen oylar silinir.
 */
function resumeDay(state: GameState, remainingMs: Millis, now: Millis, effects: Effect[]): void {
  const day = state.day!;
  delete day.quietAt;
  for (const [voter, target] of Object.entries(day.votes)) {
    if (!state.players[voter]!.alive || (target !== SKIP_VOTE && !state.players[target]!.alive)) delete day.votes[voter];
  }
  setPhase(state, { kind: "DAY", round: day.round, stage: "OPEN", endsAt: now + remainingMs }, now);
  checkAllVoted(state, now, effects);
}

/** Avcı ateş etti: tüm oylar silinir, yaşayanlar tam süreyle yeniden oy verir. */
function restartDay(state: GameState, now: Millis): void {
  const day = state.day!;
  day.votes = {};
  day.lastCall = false;
  delete day.quietAt;
  delete day.hunterMissedAt;
  setPhase(state, { kind: "DAY", round: day.round, stage: "OPEN", endsAt: now + state.config.dayDurationMs }, now);
}

// ── Gece ─────────────────────────────────────────────────────────────────

function emptyNight(round: number): NightRecord {
  return {
    round,
    vampireVotes: {},
    vampireTarget: null,
    attackingVampire: null,
    protects: {},
    seers: {},
    drunks: {},
    watches: {},
    guards: {},
    gossips: {},
    silences: {},
    songs: {},
    cuffs: {},
    scouts: {},
    coffees: {},
    curses: {},
    converts: {},
    shaves: {},
    letters: {},
    missed: {},
    fortuneFirst: {},
    fortunes: {},
    spirits: {},
    decoys: {},
    done: [],
  };
}

function startNight(state: GameState, now: Millis, effects: Effect[]): void {
  for (const { target, role } of state.lastScouts ?? []) (state.scouted ??= {})[target] = role; // artık bütün takım bilir
  state.night = emptyNight(state.round);
  state.nightStartedAt = now;
  if (state.config.chaos) return startChaosNight(state, now, effects);
  const first = state.nightTurns[0];
  if (!first) return resolveDawn(state, now, effects);
  narrate(effects, "NIGHT_START");
  enterTurn(state, first, "ANNOUNCE", now, effects, clipMs(state, "NIGHT_START"));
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
    const clip = wakeClip(state, turn);
    narrate(effects, clip);
    const wait = announceTimeoutMs(state, clip);
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + leadMs + wait }, now);
    return;
  }
  if (stage === "CLOSE") {
    narrate(effects, `TURN_SLEEP_${turn}`);
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + announceTimeoutMs(state, `TURN_SLEEP_${turn}`) }, now);
    return;
  }
  const max = turn === "POSTACI" ? Math.max(state.config.letterMs, state.config.nightTurnMaxMs) : state.config.nightTurnMaxMs;
  if (readyActors(state, turn).length === 0) {
    // Sahibi ölü (S12) ya da seçebileceği kimse yok (ölen yokken Medyum): tur rastgele 6–10 sn sürer (son sayım dahil).
    const { deadTurnMinMs: min, deadTurnMaxMs: deadMax } = state.config;
    const rng = createRng(state.rng);
    const duration = Math.min(max, min + rng.int(deadMax - min + 1));
    state.rng = rng.state;
    setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + duration }, now);
    return;
  }
  setPhase(state, { kind: "NIGHT", round, turn, stage, endsAt: now + max }, now);
}

/** İlk tur "Gece başlıyor…" ardından; sonrakiler önceki turun kapanışını da içerir (tek cümle, daha hızlı). */
function wakeClip(state: GameState, turn: NightTurnKind): ClipId {
  return state.nightTurns.indexOf(turn) > 0 ? `TURN_NEXT_${turn}` : `TURN_WAKE_${turn}`;
}

function advanceNight(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "NIGHT") return;
  if (p.stage === "ANNOUNCE") return enterTurn(state, p.turn, "ACT", now, effects);
  if (p.stage === "ACT") {
    if (p.turn === "VAMPIR") finalizeVampires(state);
    const following = state.nightTurns[state.nightTurns.indexOf(p.turn) + 1];
    // Sonraki tur varsa kapanış anonsu onun açılışına eklenir; yalnızca son turdan sonra ayrı kapanış okunur.
    if (following) return enterTurn(state, following, "ANNOUNCE", now, effects);
    return enterTurn(state, p.turn, "CLOSE", now, effects);
  }
  const next = state.nightTurns[state.nightTurns.indexOf(p.turn) + 1];
  if (next) return enterTurn(state, next, "ANNOUNCE", now, effects);
  resolveDawn(state, now, effects);
}

/**
 * Yedek Polis'in durumu: Polis öldüyse ya da bu gece kahvedeyse görev onda. Kaos gecesinde kahve gece sonunda
 * belli olur; Kahveci oyundaysa Yedek de seçer (MAYBE), Polis kahvede çıkarsa seçimi geçerli olur.
 */
export function policeDuty(state: GameState, id: PlayerId): PoliceDuty | null {
  const me = state.players[id]!;
  if (me.role !== "YEDEK_POLIS" || !me.alive) return null;
  const all = Object.values(state.players);
  const chief = all.find((p) => p.role === "POLIS" && p.alive);
  if (!chief) return "DEAD";
  if (cafeGuests(state).includes(chief.id)) return "CAFE";
  return state.phase.kind === "NIGHT_CHAOS" && state.phase.stage === "ACT" && all.some((p) => p.role === "KAHVECI") ? "MAYBE" : null;
}

/** Oyuncunun bu geceki turu. Yedek Polis yalnızca Polis öldüyse ya da kahvedeyse araştırır. */
export function nightTurnOf(state: GameState, id: PlayerId): NightTurnKind | null {
  const { role } = state.players[id]!;
  if (role === "YEDEK_POLIS" && Object.values(state.players).some((p) => p.role === "POLIS" && p.alive) && policeDuty(state, id) !== "CAFE") return null;
  return ROLES[role].nightTurn;
}

/** Bu turda aksiyon alabilecek canlı oyuncular. */
export function turnActors(state: GameState, turn: NightTurnKind): PlayerId[] {
  return state.order.filter((id) => {
    const p = state.players[id]!;
    return p.alive && nightTurnOf(state, id) === turn;
  });
}

/** Bu turda seçecek kimsesi olan canlı oyuncular; tur bunlar seçince biter. Kahvedeki oynayamaz. */
function readyActors(state: GameState, turn: NightTurnKind): PlayerId[] {
  return turnActors(state, turn).filter((id) => !inCafe(state, id) && nightOptions(state, id).length > 0);
}

/**
 * Kahveye kapatılanlar: o gece ne oynar ne de hedef olur. Kaos gecesinde herkes aynı anda seçtiği için
 * seçim sürerken belli edilmez; gece sonunda uygulanır (settleChaos).
 */
function cafeGuests(state: GameState): PlayerId[] {
  if (state.phase.kind === "NIGHT_CHAOS" && state.phase.stage === "ACT") return [];
  return Object.values(state.night?.coffees ?? {});
}

/** Kahvede olduğu için rolünü oynayamıyor mu. Kahveciler aynı anda seçer: birbirlerini engelleyemez. */
export function inCafe(state: GameState, id: PlayerId): boolean {
  return state.players[id]!.role !== "KAHVECI" && cafeGuests(state).includes(id);
}

/** Vampir turunda kurban oyundan sonra ikinci bir seçim yapanlar. */
export const picksAfterVote = (role: GamePlayer["role"]): boolean => role === "YARASA";

/** Kaos gecesinde sonuçlar (Polis, Falcı…) ancak herkes seçince kesinleşir: Kahveci ya da Büyücü sonucu değiştirebilir. */
export function resultsAtEnd(state: GameState): boolean {
  return state.config.chaos && Object.values(state.players).some((p) => p.role === "KAHVECI" || p.role === "BUYUCU");
}

/** Gece seçiminde hedef olabilecek oyuncular (kısıtlar docs/01 §2). */
export function nightOptions(state: GameState, actor: PlayerId): PlayerId[] {
  const me = state.players[actor];
  const turn = me ? nightTurnOf(state, actor) : null;
  if (!me || !turn) return [];
  const guests = turn === "KAHVECI" ? [] : cafeGuests(state);
  const others = decoyOptions(state, actor).filter((id) => !guests.includes(id));
  if (turn === "MEDYUM") return state.order.filter((id) => !state.players[id]!.alive);
  // Falcı iki kişi ister: ikisi de yoksa fal bakamaz.
  if (turn === "FALCI" && others.length < 2) return [];
  if (turn === "KELEPCECI") {
    const free = others.filter((id) => !state.lastCuffs[actor]?.includes(id));
    return free.length < 2 ? [] : free.filter((id) => id !== state.night?.fortuneFirst[actor]);
  }
  return state.order.filter((id) => {
    const p = state.players[id]!;
    if (!p.alive || guests.includes(id)) return false;
    switch (turn) {
      case "VAMPIR":
        return !isEvil(p.role);
      case "BUYUCU":
        return id !== actor && id !== state.lastCurse[actor];
      case "KAHVECI":
        return id !== actor && id !== state.lastCoffee[actor];
      case "TARIKATCI":
        return id !== actor && !state.cult.includes(id);
      case "BERBER":
        return id !== actor && !state.shaved[actor]?.[id]; // rolünü zaten biliyor
      case "POSTACI":
        return id !== actor;
      case "DUKTUR":
        return id !== actor && id !== state.lastProtected[actor];
      case "SARHOS":
        return id !== actor && id !== state.lastDrunk[actor];
      case "DEDIKODUCU":
        return id !== actor && id !== state.lastGossip[actor];
      case "KAYNANA":
        return id !== actor && id !== state.lastSilence[actor];
      case "TURKUCU":
        return id !== actor && id !== state.lastSong[actor];
      case "FALCI":
        return id !== actor && id !== state.night?.fortuneFirst[actor];
      case "POLIS":
        return !isPolice(p.role); // Yedek Polis'i zaten tanıyor
      case "FEDAI":
      case "BEKCI":
        return id !== actor;
    }
  });
}

/** Seçim penceresi açık mı: sıralı gecede kendi turu, kaos gecesinde herkes için ACT. */
function actingTurn(state: GameState, by: PlayerId): { turn: NightTurnKind | null; chaos: boolean } {
  const p = state.phase;
  const me = requirePlayer(state, by);
  if (!me.alive) throw new GameError("Şu an senin sıran değil");
  const myTurn = nightTurnOf(state, by);
  if (inCafe(state, by)) throw new GameError("Kahvedesin; bu gece rolünü oynayamazsın");
  if (p.kind === "NIGHT_CHAOS" && p.stage === "ACT") return { turn: myTurn, chaos: true };
  if (p.kind === "NIGHT" && p.stage === "ACT" && myTurn === p.turn) return { turn: myTurn, chaos: false };
  throw new GameError(p.kind === "NIGHT" && p.stage === "ACT" ? "Şu an senin sıran değil" : "Şu an gece seçimi yapılamaz");
}

/** Gecede rolü olmayanın sahte seçimi: canlı herkes (kendisi hariç). */
export function decoyOptions(state: GameState, by: PlayerId): PlayerId[] {
  const backup = policeDuty(state, by) === "MAYBE"; // seçimi sorgu sayılabilir: Polis'i zaten tanıyor
  return state.order.filter((id) => id !== by && state.players[id]!.alive && !(backup && isPolice(state.players[id]!.role)));
}

/** Tek dokunuş kesindir: seçim o an kaydedilir ve değiştirilemez. */
function nightPick(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  const night = state.night;
  if (!night) throw new GameError("Şu an gece seçimi yapılamaz");
  const { turn, chaos } = actingTurn(state, by);
  if (night.done.includes(by)) throw new GameError("Seçimini yaptın, artık değiştiremezsin");
  const options = turn ? nightOptions(state, by) : decoyOptions(state, by);
  if (!options.includes(target)) throw new GameError("Bu oyuncu seçilemez");
  if (turn === "POSTACI") {
    night.fortuneFirst[by] = target; // mektubun sahibi; metni gönderene kadar değiştirebilir
    return;
  }
  if ((turn === "FALCI" || turn === "KELEPCECI") && night.fortuneFirst[by] === undefined) {
    night.fortuneFirst[by] = target; // ilk kişi; ikinci dokunuşta tamamlanır
    return;
  }
  const { role: myRole } = state.players[by]!;
  if (picksAfterVote(myRole) && night.vampireVotes[by] === undefined) {
    night.vampireVotes[by] = target; // önce kurban; ikinci dokunuşta rol öğrenir
    return;
  }
  night.done.push(by);

  switch (turn) {
    case null: // rolü olmayanın seçimi yalnızca görünüş içindir
      night.decoys[by] = target;
      if (policeDuty(state, by) === "MAYBE") afterPick(state, night, now);
      return;
    case "VAMPIR": {
      if (myRole === "YARASA") night.scouts[by] = { target, role: state.players[target]!.role };
      else night.vampireVotes[by] = target;
      break;
    }
    case "BUYUCU":
      night.curses[by] = target;
      break;
    case "KAHVECI":
      night.coffees[by] = target;
      if (!chaos) (state.notes ??= {})[target] = { kind: "CAFE", round: night.round };
      break;
    case "TARIKATCI":
      night.converts[by] = target;
      break;
    case "BERBER":
      night.shaves[by] = { target, role: shavedRole(state.players[target]!.role) };
      break;
    case "TURKUCU":
      night.songs[by] = target;
      break;
    case "KELEPCECI":
      night.cuffs[by] = [night.fortuneFirst[by]!, target];
      break;
    case "DUKTUR":
      night.protects[by] = target;
      break;
    case "POLIS":
      night.seers[by] = { target, result: seerResult(state, target) };
      break;
    case "SARHOS":
      night.drunks[by] = target;
      break;
    case "FEDAI":
      night.guards[by] = target;
      break;
    case "DEDIKODUCU":
      night.gossips[by] = target;
      break;
    case "KAYNANA":
      night.silences[by] = target;
      break;
    case "FALCI": {
      // Gerçek takıma bakar: Polis'in köylü gördüğü Kurt Adam'ı fal ele verebilir.
      const targets: [PlayerId, PlayerId] = [night.fortuneFirst[by]!, target];
      const same = isEvil(state.players[targets[0]]!.role) === isEvil(state.players[targets[1]]!.role);
      night.fortunes[by] = { targets, same };
      break;
    }
    case "MEDYUM": {
      night.spirits[by] = { target, role: state.players[target]!.role };
      break;
    }
    case "BEKCI": {
      // Sıralı gecede hemen, kaos gecesinde tüm hamleler bitince (gece sonunda) hesaplanır.
      const seen = chaos ? null : pickVisitor(state, night, target, by);
      night.watches[by] = { target, seen };
      if (!chaos) (state.notes ??= {})[by] = { kind: "WATCH", round: night.round, target, seen };
      break;
    }
  }

  if (!resultsAtEnd(state)) writeNote(state, night, by);
  afterPick(state, night, now);
}

const shavedRole = (role: GamePlayer["role"]): ShavedRole => (isEvil(role) ? "VAMPIR_TAKIMI" : role);

/** Polis'in gördüğü; Büyücü'nün büyülediği kişi ters görünür. */
function seerResult(state: GameState, target: PlayerId): SeerResult {
  const { seer } = ROLES[state.players[target]!.role];
  if (!Object.values(state.night!.curses).includes(target)) return seer;
  return seer === "VAMPIR" ? "KOYLU" : "VAMPIR";
}

/** Rolün o gece öğrendiğini / yaptığını oyuncunun notuna yazar (Bekçi ve vampir oyu ayrıca yazılır). */
function writeNote(state: GameState, night: NightRecord, by: PlayerId): void {
  const { round } = night;
  const note: InfoNote | null = night.scouts[by]
    ? { kind: "SCOUT", round, ...night.scouts[by] }
    : night.curses[by]
      ? { kind: "CURSE", round, target: night.curses[by] }
      : night.protects[by]
        ? { kind: "SAVE", round, target: night.protects[by] }
        : night.seers[by]
          ? { kind: "SEER", round, ...night.seers[by] }
          : night.fortunes[by]
            ? { kind: "FORTUNE", round, ...night.fortunes[by] }
            : night.spirits[by]
              ? { kind: "SPIRIT", round, ...night.spirits[by] }
              : night.shaves[by]
                ? { kind: "SHAVE", round, ...night.shaves[by] }
                : null;
  if (note) (state.notes ??= {})[by] = note;
}

export const MAX_LETTER_LENGTH = 120;

/** Postacı mektubu yazıp gönderir; gönderince değiştiremez. Süre dolarsa mektup bırakılmaz. */
function writeLetter(state: GameState, by: PlayerId, raw: unknown, now: Millis): void {
  const night = state.night;
  if (!night) throw new GameError("Şu an mektup yazılamaz");
  if (actingTurn(state, by).turn !== "POSTACI") throw new GameError("Mektubu yalnızca Postacı yazar");
  if (night.done.includes(by)) throw new GameError("Mektubunu gönderdin, artık değiştiremezsin");
  const to = night.fortuneFirst[by];
  if (!to) throw new GameError("Önce mektubun kime gideceğini seç");
  const text = typeof raw === "string" ? raw.normalize("NFC").replace(/[\s\p{C}]+/gu, " ").trim() : "";
  if (!text) throw new GameError("Mektup boş olamaz");
  if (text.length > MAX_LETTER_LENGTH) throw new GameError(`Mektup en fazla ${MAX_LETTER_LENGTH} harf olabilir`);
  night.letters[by] = { to, text };
  night.done.push(by);
  afterPick(state, night, now);
}

/** Herkes hamlesini yaptıysa son sayım başlar. */
function afterPick(state: GameState, night: NightRecord, now: Millis): void {
  const p = state.phase;
  if (p.kind === "NIGHT_CHAOS") {
    // Tüm canlı aktif roller seçince son sayım; sahibi ölü rollerin sahte süresinden önce bitmez.
    const actors = [...state.nightTurns.flatMap((t) => readyActors(state, t)), ...state.order.filter((id) => policeDuty(state, id) === "MAYBE")];
    if (actors.every((id) => night.done.includes(id))) {
      const deadLatest = Math.max(0, ...Object.values(night.deadDoneAt ?? {}));
      p.endsAt = Math.min(p.endsAt, Math.max(now + state.config.roleLastCallMs, deadLatest));
    }
    return;
  }
  if (p.kind === "NIGHT" && readyActors(state, p.turn).every((id) => night.done.includes(id))) startLastCall(p, now, state.config.roleLastCallMs);
}

/** Hamle tamamlandı: sayaç son saniyelere iner (süre zaten daha azsa uzamaz). */
function startLastCall(p: Extract<Phase, { kind: "NIGHT" }>, now: Millis, countMs: Millis): void {
  p.endsAt = Math.min(p.endsAt, now + countMs);
}

// ── Kaos gecesi: tüm roller aynı anda ─────────────────────────────────────

function startChaosNight(state: GameState, now: Millis, effects: Effect[]): void {
  setPhase(state, { kind: "NIGHT_CHAOS", round: state.round, stage: "INTRO", endsAt: now + announceTimeoutMs(state, "CHAOS_START") }, now);
  narrate(effects, "CHAOS_START");
}

function advanceChaos(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "NIGHT_CHAOS") return;
  const night = state.night!;
  if (p.stage === "INTRO") {
    // Sahibi ölü roller de "oynuyormuş" gibi: rastgele bir an tamamlanmış sayılır.
    const { deadTurnMinMs: min, deadTurnMaxMs: max } = state.config;
    const rng = createRng(state.rng);
    night.deadDoneAt = {};
    for (const turn of state.nightTurns) {
      if (readyActors(state, turn).length === 0) night.deadDoneAt[turn] = now + min + rng.int(max - min + 1);
    }
    state.rng = rng.state;
    setPhase(state, { kind: "NIGHT_CHAOS", round: p.round, stage: "ACT", endsAt: now + (state.nightTurns.includes("POSTACI") ? Math.max(state.config.letterMs, state.config.chaosNightMs) : state.config.chaosNightMs) }, now);
    return;
  }
  if (p.stage === "ACT") {
    if (resultsAtEnd(state)) settleChaos(state, night);
    finalizeVampires(state);
    // Bekçi'nin sonucu tüm hamleler belli olunca hesaplanır.
    state.notes ??= {};
    for (const id of turnActors(state, "BEKCI")) {
      const watch = night.watches[id];
      if (!watch) continue;
      watch.seen = pickVisitor(state, night, watch.target, id);
      state.notes[id] = { kind: "WATCH", round: night.round, target: watch.target, seen: watch.seen };
    }
    // Bekçi rolü oyunda varsa (canlı olsun olmasın) ya da sonuçlar sona kaldıysa herkes için kısa bir sonuç ekranı: süreden ölüm anlaşılmaz.
    if (state.nightTurns.includes("BEKCI") || resultsAtEnd(state)) {
      setPhase(state, { kind: "NIGHT_CHAOS", round: p.round, stage: "RESULT", endsAt: now + 5_000 }, now);
      return;
    }
  }
  resolveDawn(state, now, effects);
}

/** Kaos gecesi: herkes seçti; kahvedekilerin hamleleri ve onlara yapılanlar silinir, Polis sonuçları büyüye göre düzelir. */
function settleChaos(state: GameState, night: NightRecord): void {
  const guests = Object.values(night.coffees);
  // Polis kahvedeyse Yedek Polis'in seçimi o gecenin sorgusudur (sonucu aşağıda büyüye göre hesaplanır).
  for (const id of state.order) {
    const target = night.decoys[id];
    if (target && !guests.includes(id) && state.players[id]!.alive && state.players[id]!.role === "YEDEK_POLIS" && guests.some((g) => state.players[g]!.role === "POLIS")) night.seers[id] = { target, result: "KOYLU" };
  }
  const clean = <T>(record: Record<PlayerId, T>, targets: (v: T) => PlayerId[]): boolean => {
    let missed = false;
    for (const [by, value] of Object.entries(record)) {
      const away = targets(value).find((id) => guests.includes(id));
      if (guests.includes(by)) delete record[by];
      else if (away !== undefined) {
        delete record[by];
        night.missed[by] = away;
        missed = true;
      }
    }
    return missed;
  };
  const one = (id: PlayerId) => [id];
  const missedAttack = clean(night.vampireVotes, one);
  if (missedAttack && Object.keys(night.vampireVotes).length === 0) night.attackMissed = true;
  for (const record of [night.protects, night.drunks, night.guards, night.gossips, night.silences, night.songs, night.curses, night.converts]) clean(record, one);
  clean(night.seers, (v) => [v.target]);
  clean(night.watches, (v) => [v.target]);
  clean(night.scouts, (v) => [v.target]);
  clean(night.shaves, (v) => [v.target]);
  clean(night.spirits, () => []);
  clean(night.letters, (v) => [v.to]);
  clean(night.cuffs, (v) => v);
  clean(night.fortunes, (v) => v.targets);
  for (const seer of Object.values(night.seers)) seer.result = seerResult(state, seer.target);
  const notes = (state.notes ??= {});
  for (const id of state.order) {
    if (!state.players[id]!.alive) continue;
    if (guests.includes(id)) notes[id] = { kind: "CAFE", round: night.round };
    else if (night.missed[id]) notes[id] = { kind: "MISSED", round: night.round, target: night.missed[id] };
    else writeNote(state, night, id);
  }
}

function finalizeVampires(state: GameState): void {
  const night = state.night!;
  if (night.attackMissed) return;
  const guests = Object.values(night.coffees);
  const voters = turnActors(state, "VAMPIR").filter((id) => !guests.includes(id));
  const tally = new Map<PlayerId, PlayerId[]>();
  for (const v of voters) {
    const t = night.vampireVotes[v];
    if (t && state.players[t]?.alive) tally.set(t, [...(tally.get(t) ?? []), v]);
  }
  const rng = createRng(state.rng);
  if (tally.size === 0) {
    // Hiç oy yoksa vampirler adına rastgele bir kurban seçilir.
    const options = state.order.filter((id) => state.players[id]!.alive && !isEvil(state.players[id]!.role) && !guests.includes(id));
    if (voters.length === 0 || options.length === 0) return;
    night.vampireTarget = rng.pick(options);
    night.attackingVampire = rng.pick(voters);
    state.rng = rng.state;
    noteKill(state, night, voters);
    return;
  }
  const best = Math.max(...[...tally.values()].map((vs) => vs.length));
  const tied = state.order.filter((id) => (tally.get(id)?.length ?? 0) === best);
  const target = rng.pick(tied);
  night.vampireTarget = target;
  night.attackingVampire = rng.pick(tally.get(target)!);
  state.rng = rng.state;
  noteKill(state, night, voters);
}

function noteKill(state: GameState, night: NightRecord, voters: PlayerId[]): void {
  if (!night.vampireTarget) return;
  state.notes ??= {};
  for (const v of voters) if (!night.scouts[v]) state.notes[v] = { kind: "KILL", round: night.round, target: night.vampireTarget };
}

/** Bekçi: hedefe bu gece gelenlerden rastgele biri (Bekçi turu en sonda olduğu için tüm ziyaretler bellidir). */
function pickVisitor(state: GameState, night: NightRecord, target: PlayerId, watcher: PlayerId): PlayerId | null {
  const visitors: PlayerId[] = [];
  const add = (actor: PlayerId, visited: PlayerId) => {
    if (visited === target && state.players[actor]?.alive && actor !== watcher && actor !== target) visitors.push(actor);
  };
  for (const [actor, to] of Object.entries(night.protects)) add(actor, to);
  for (const [actor, seer] of Object.entries(night.seers)) add(actor, seer.target);
  for (const [actor, to] of Object.entries(night.drunks)) add(actor, to);
  for (const [actor, to] of Object.entries(night.guards)) add(actor, to);
  for (const [actor, to] of Object.entries(night.gossips)) add(actor, to);
  for (const [actor, to] of Object.entries(night.silences)) add(actor, to);
  for (const [actor, to] of Object.entries(night.songs)) add(actor, to);
  for (const visits of [night.curses, night.converts]) for (const [actor, to] of Object.entries(visits)) add(actor, to);
  for (const [actor, shave] of Object.entries(night.shaves)) add(actor, shave.target);
  for (const [actor, letter] of Object.entries(night.letters)) add(actor, letter.to);
  for (const [actor, scout] of Object.entries(night.scouts)) add(actor, scout.target);
  for (const [actor, pair] of Object.entries(night.cuffs)) for (const to of pair) add(actor, to);
  for (const [actor, fortune] of Object.entries(night.fortunes)) for (const to of fortune.targets) add(actor, to);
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

function learn(state: GameState, who: PlayerId, target: PlayerId, side: SeerResult): void {
  if (who !== target) ((state.learned ??= {})[who] ??= {})[target] = side;
}

function resolveDawn(state: GameState, now: Millis, effects: Effect[]): void {
  const night = state.night ?? emptyNight(state.round);
  const attacked = night.vampireTarget;
  const isProtected = (id: PlayerId) => Object.values(night.protects).includes(id);
  // Vampir takımından birini tıraş eden Berber, vampirlerin hedefi gibi ölüm tehlikesindedir.
  const shavers = state.order.filter((id) => night.shaves[id]?.role === "VAMPIR_TAKIMI");
  const deaths: PendingDeath[] = [];
  let doctorSaved = false;
  for (const target of new Set([...(attacked !== null ? [attacked] : []), ...shavers])) {
    if (isProtected(target)) {
      doctorSaved = true;
      continue;
    }
    // Duktur kurtarmadıysa Fedai onun yerine ölür. Vampirlerin öldürdüğü Fedai görevini yapamaz; Duktur Fedai'yi koruduysa ikisi de yaşar.
    const guard = state.order.find((id) => night.guards[id] === target && state.players[id]!.alive && (id !== attacked || isProtected(id)));
    if (guard) {
      (state.notes ??= {})[guard] = { kind: "SACRIFICE", round: night.round, target };
      if (isProtected(guard)) doctorSaved = true;
      else deaths.push({ playerId: guard, cause: "FEDA", saved: target });
      continue;
    }
    const shaved = shavers.includes(target);
    if (target === attacked) deaths.push({ playerId: target, cause: "VAMPIR", ...(shaved ? { shaved } : {}) });
    else deaths.push({ playerId: target, cause: "TIRAS" });
  }
  // Yaşayan Berber'in ve Polis'in öğrendikleri kendi ekranlarında kalıcı yazar.
  for (const [barber, { target, role }] of Object.entries(night.shaves)) {
    if (!deaths.some((d) => d.playerId === barber)) (state.shaved[barber] ??= {})[target] = role;
  }
  for (const [police, { target, result }] of Object.entries(night.seers)) (state.seen[police] ??= {})[target] = result;
  for (const [medium, { target, role }] of Object.entries(night.spirits)) learn(state, medium, target, isEvil(role) ? "VAMPIR" : "KOYLU");
  // Polis turunda uyanan (sıralı gecede kahvede olmayan) polisler birbirini tanır.
  const police = state.order.filter((id) => state.players[id]!.alive && isPolice(state.players[id]!.role));
  for (const id of police) {
    if (!state.config.chaos && Object.values(night.coffees).includes(id)) continue;
    for (const mate of police) if (mate !== id) learn(state, id, mate, "KOYLU");
  }
  state.lastProtected = night.protects;
  state.lastDrunk = night.drunks;
  state.lastGossip = night.gossips;
  state.lastSilence = night.silences;
  state.lastSong = night.songs;
  state.lastCuffs = night.cuffs;
  state.lastCoffee = night.coffees;
  state.lastCurse = night.curses;
  state.lastLetters = Object.values(night.letters);
  for (const id of Object.values(night.converts)) if (!state.cult.includes(id)) state.cult.push(id);
  // İki Yarasa aynı kişiye baktıysa bir kez yazılır.
  state.lastScouts = Object.values(night.scouts).filter((s, i, all) => all.findIndex((x) => x.target === s.target) === i);

  const endClip: ClipId = state.config.chaos ? "CHAOS_END" : "NIGHT_END";
  setPhase(state, { kind: "DAWN", round: state.round, stage: "WAKE", endsAt: now + announceTimeoutMs(state, endClip), doctorSaved, deaths }, now);
  narrate(effects, endClip);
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
export const FRAME_MS: Record<Exclude<RevealFrame["kind"], "REVENGE" | "SHEPHERD_PICK" | "SACRIFICE" | "LAST_SHAVE">, Millis> = {
  ROLE: 4_000, // intro (bulanık yüz) ise ROLE_INTRO_MS
  SHEPHERD: 6_000,
  LOVER: 6_000,
  REMORSE: 6_000,
  NO_REVENGE: 3_000,
  ENISTE_TAKES: 3_000,
  TOOK: 5_000,
  FAREWELL: 6_000,
};

/** Bulanık yüz + ad yazımı + rol açıklaması tek ekranda. */
const ROLE_INTRO_MS = 6_000;
/** Bu ekranda rol yazısı yüz açıldıktan sonra çıkar; ses de o ana denk gelsin. */
const ROLE_REVEAL_DELAY_MS = 2_300;

function startDeathChain(
  state: GameState,
  deaths: PendingDeath[],
  returnTo: ChainReturn,
  now: Millis,
  effects: Effect[],
  opts: { victimAlreadyShown?: boolean; sound?: DeathChainState["sound"] } = {},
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
        ...(opts.sound ? { sound: opts.sound } : {}),
      },
    },
    now,
  );
  advanceDeathChain(state, now, effects);
}

/** Rol açıklanınca çalacak ses; null: çalan ses sürer. */
function roleSound(cause: DeathCause, category: RevealCategory): MusicCue | null {
  const taken = cause === "AVCI_ATISI" || cause === "INTIKAM"; // Avcı vurdu / Küçük Enişte götürdü
  if (category === "SEVGILI") return taken ? "LOVER_TAKEN" : "LOVER_DEATH";
  if (isEvil(category)) return cause === "INTIKAM" ? "ENISTE_VAMPIRE" : cause === "LINC" ? "VAMPIRE_HANGED" : null;
  if (taken) return "VILLAGER_TAKEN";
  return cause === "LINC" && (category === "KOYLU" || category === "AVCI") ? "VILLAGER_TAKEN" : null;
}

function advanceDeathChain(state: GameState, now: Millis, effects: Effect[]): void {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN") return;
  const chain = p.chain;

  // İntikam sayımı bitti: seçtiği ölür; seçim yapılmadıysa kimse ölmez (S5).
  if (chain.frame?.kind === "REVENGE" && chain.activeRevenge !== null) {
    const target = chain.revengeTarget;
    if (target && state.players[target]!.alive) chain.queue.push({ playerId: target, cause: "INTIKAM" });
    else chain.frames.unshift({ kind: "NO_REVENGE", enisteId: chain.activeRevenge });
    chain.activeRevenge = null;
    chain.revengeTarget = null;
  }

  // Çoban seçtiyse o kişinin gerçek rolü açıklanır; seçmediyse sahne çıkmaz.
  if (chain.frame?.kind === "SHEPHERD_PICK") {
    const target = state.players[chain.shepherdTarget ?? ""];
    if (target?.alive) {
      chain.frames.unshift({ kind: "SHEPHERD", playerId: chain.frame.playerId, target: target.id, role: target.role });
      for (const id of state.order) learn(state, id, target.id, isEvil(target.role) ? "VAMPIR" : "KOYLU"); // herkes öğrendi
    }
    chain.shepherdTarget = null;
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
      } else if (frame.kind === "SHEPHERD_PICK") {
        p.endsAt = now + SHEPHERD_PICK_MS;
      } else if (frame.kind === "SACRIFICE") {
        effects.push({ type: "NARRATE", clip: "SACRIFICE", who: [frame.playerId, frame.saved] });
        p.endsAt = now + clipMs(state, "SACRIFICE") + NAMES_MS + 1_000;
      } else if (frame.kind === "LAST_SHAVE") {
        const clip = frame.both ? "LAST_SHAVE_BOTH" : "LAST_SHAVE";
        narrate(effects, clip);
        p.endsAt = now + clipMs(state, clip) + MIN_SCREEN_MS;
      } else {
        p.endsAt = now + (frame.kind === "ROLE" && frame.intro ? ROLE_INTRO_MS : FRAME_MS[frame.kind]);
      }
      // Rol açıklanınca ses efekti (anlatıcı telefonda; zincir boyunca sürer, sonraki rol sesi onu değiştirir).
      if (frame.kind === "ROLE") {
        const cue = roleSound(state.players[frame.playerId]!.death!.cause, frame.category);
        if (cue) chain.sound = { cue, since: now + (frame.intro ? ROLE_REVEAL_DELAY_MS : 0) }; // rol yazısı çıkınca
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
      if (death.cause === "TIRAS" || death.shaved) {
        // Berber olduğu ve öldüğü herkese açıklanıyor: gece turu da artık oynanmaz.
        state.lastShaved = victim.id;
        state.nightTurns = state.nightTurns.filter((k) => k !== "BERBER");
      }
      const category = revealOf(state, victim.id);
      (chain.labels ??= {})[victim.id] = category;

      // Gündüz ölen (asılan, vurulan, Küçük Enişte'nin götürdüğü) Çoban önce birini afişe eder.
      const byDay = death.cause === "LINC" || death.cause === "AVCI_ATISI" || death.cause === "INTIKAM";
      const shepherd: RevealFrame[] = victim.role === "COBAN" && byDay && state.order.some((id) => state.players[id]!.alive) ? [{ kind: "SHEPHERD_PICK", playerId: victim.id }] : [];

      if (death.cause === "FEDA" && death.saved) {
        chain.frames.push({ kind: "SACRIFICE", playerId: victim.id, saved: death.saved });
        chain.frames.push({ kind: "ROLE", playerId: victim.id, category, intro: false });
      } else if (death.cause === "TIRAS" || death.shaved) {
        chain.frames.push({ kind: "LAST_SHAVE", playerId: victim.id, both: death.shaved === true }); // Berber olduğu açıklanır
      } else if (death.cause === "UZUNTU") {
        chain.frames.push({ kind: "LOVER", playerId: victim.id });
      } else if (death.cause === "AVCI_BEDELI") {
        chain.frames.push({ kind: "REMORSE", playerId: victim.id }); // Avcı olduğu zaten açıklandı
      } else if (death.cause === "INTIKAM") {
        chain.frames.push({ kind: "ENISTE_TAKES" }, { kind: "TOOK", playerId: victim.id }, ...shepherd);
        chain.frames.push({ kind: "ROLE", playerId: victim.id, category, intro: false });
      } else {
        // Linçte yüz zaten gerilim ekranında göründü: doğrudan rol; diğerlerinde bulanık yüz + ad + rol tek ekranda.
        chain.frames.push(...shepherd, { kind: "ROLE", playerId: victim.id, category, intro: !chain.skipNextVictim && shepherd.length === 0 });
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
      chain.frames.push({ kind: "FAREWELL", playerIds: [...chain.died], labels: { ...chain.labels }, vampiresLeft: vampires });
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

/** Ölmek üzere olan Çoban'ın seçebilecekleri: yaşayan herkes. */
export function shepherdOptions(state: GameState): PlayerId[] {
  return state.order.filter((id) => state.players[id]!.alive);
}

function shepherdPick(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN" || p.chain.frame?.kind !== "SHEPHERD_PICK" || p.chain.frame.playerId !== by) throw new GameError("Şu an seçim sırası sende değil");
  if (!shepherdOptions(state).includes(target)) throw new GameError("Bu oyuncu seçilemez");
  if (p.chain.shepherdTarget) throw new GameError("Seçimini yaptın, artık değiştiremezsin");
  p.chain.shepherdTarget = target;
  p.endsAt = Math.min(p.endsAt!, now + state.config.roleLastCallMs);
}

function revengePick(state: GameState, by: PlayerId, target: PlayerId, now: Millis): void {
  const p = state.phase;
  if (p.kind !== "DEATH_CHAIN" || p.chain.activeRevenge !== by) throw new GameError("Şu an intikam sırası sende değil");
  if (!revengeOptions(state).includes(target)) throw new GameError("Bu oyuncu seçilemez");
  if (p.chain.revengeTarget) throw new GameError("Seçimini yaptın, artık değiştiremezsin");
  p.chain.revengeTarget = target;
  p.endsAt = Math.min(p.endsAt!, now + state.config.roleLastCallMs);
}

function afterChain(state: GameState, returnTo: ChainReturn, now: Millis, effects: Effect[]): void {
  // Kumarbaz hedefine ulaştıysa oyun o anda biter.
  const jackpot = returnTo.kind === "AFTER_LYNCH" ? settleBet(state, "LINC", now) : returnTo.kind === "AFTER_DAWN" ? settleBet(state, "VAMPIR", now) : null;
  if (jackpot) return endGame(state, jackpot, now, effects);
  const result = checkWin(state, now);
  if (result) return endGame(state, result, now, effects);
  switch (returnTo.kind) {
    case "AFTER_DAWN":
      return startDay(state, state.round + 1, now, effects);
    case "AFTER_LYNCH":
      return startNight(state, now, effects);
    case "DAY_RESTART":
      return restartDay(state, now);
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
  const result = (winner: Winner, winners: PlayerId[]): GameResult => ({ winner, winners, endedAt: now });

  if (alive.length === 0) return result("BERABERE", []);
  // Yaşayan herkes tarikattaysa Tarikatçı tek başına kazanır.
  const leader = alive.find((p) => p.role === "TARIKATCI");
  if (leader && alive.every((p) => p === leader || state.cult.includes(p.id))) return result("TARIKATCI", [leader.id]);
  const vampires = alive.filter((p) => ROLES[p.role].team === "VAMPIR").length;
  if (vampires === 0) return result("KOYLU", all.filter((p) => ROLES[p.role].team === "KOYLU").map((p) => p.id));
  // Sayı eşitlenince vampirler kazanır (sarhoşluk hesaba katılmaz; Tarikatçı ve Kumarbaz köylü tarafında sayılır).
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

/** Herkese açıklanan kategori: silahını çekmiş Avcı artık Avcı olarak bilinir, çekmemişse Köylü görünür. */
export function revealOf(state: GameState, id: PlayerId): RevealCategory {
  if (state.lastShaved === id) return "BERBER";
  return state.huntersFired.includes(id) ? "AVCI" : ROLES[state.players[id]!.role].reveal;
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
