// Oda (lobi) mantığı — saf fonksiyonlar. Durable Object yalnızca bunları çağırır ve sonucu kaydeder.
import {
  shiftGame,
  type GameAction,
  GameError,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROLE_SET_ERROR_TEXT,
  assignRoles,
  createGame,
  defaultRoleCounts,
  freeBotName,
  BOT_LEVELS,
  newBots,
  isRoleCountsDraft,
  makeConfig,
  musicFor,
  publicStatus,
  reduce,
  validateRoleCounts,
  viewFor,
  type BotLevel,
  type BotRecap,
  type BotsState,
  type Effect,
  type ErrorCode,
  type GameEvent,
  type GameState,
  type Millis,
  type PlayerId,
  type PlayerView,
  type RoomSettings,
} from "@vk/engine";

/** Kopan oyuncu bu süreden sonra host'un ekranında "Oyundan çıkar" ile görünür (S9). */
export const RECONNECT_GRACE_MS = 2 * 60_000;
export const MAX_NAME_LENGTH = 16;
export const MAX_AVATAR_CHARS = 60_000;

export const DEFAULT_SETTINGS: RoomSettings = {
  dayDurationMs: 240_000,
  nightTurnMaxMs: 20_000,
  nightTurnMinMs: 20_000,
  votingMode: "CLOSED",
  chaos: false,
  customRoles: null,
};

export interface Member {
  id: PlayerId;
  name: string;
  avatar: string | null;
  /** sessionToken'ın SHA-256 özeti; token'ın kendisi saklanmaz. */
  tokenHash: string;
  joinedAt: Millis;
  /** null = bağlı (veya hiç bağlanmadı ama yeni katıldı). */
  disconnectedSince: Millis | null;
  /** Botsa seviyesi (insanlarda yok). */
  bot?: BotLevel;
  /** Oyun sürerken kendisi ayrıldı: adı oyun bitene kadar listede kalır, lobiye dönülünce silinir. */
  left?: true;
}

export interface RoomRecord {
  code: string;
  createdAt: Millis;
  status: "LOBBY" | "IN_GAME" | "POST_GAME";
  hostId: PlayerId;
  narratorId: PlayerId;
  members: Member[];
  settings: RoomSettings;
  game: GameState | null;
  /** Avukat şarkılarından sıradaki: her kullanımda değişir, oyunlar arasında korunur. */
  lawyerSong?: 0 | 1;
  /** Ölülerin yılan oyunu rekoru (oyun başında sıfırlanır). */
  snakeBest?: { playerId: PlayerId; score: number } | null;
  /** Botların hafızası, sohbeti ve bekleyen hamleleri; botsuz oyunda yok. */
  bots?: BotsState | null;
  /** Kurucu oyun sırasında çıktıysa çıktığı an; dönene kadar oyun durur. */
  pausedAt?: Millis | null;
  /** Son bağlantı / mesaj anı; kimse yokken oda bu kadar sonra silinir. */
  lastActivityAt: Millis;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: ErrorCode; message: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: ErrorCode, message: string): Result<T> => ({ ok: false, error, message });

export function normalizeName(raw: string): string {
  return raw.normalize("NFC").replace(/\s+/g, " ").trim();
}

const sameName = (a: string, b: string) => a.toLocaleLowerCase("tr") === b.toLocaleLowerCase("tr");

function validateProfile(rawName: string, avatar: string | null): Result<{ name: string; avatar: string | null }> {
  const name = normalizeName(rawName);
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    return fail("GECERSIZ_HAMLE", `Kullanıcı adı 1–${MAX_NAME_LENGTH} karakter olmalı`);
  }
  if (avatar !== null) {
    if (avatar.length > MAX_AVATAR_CHARS || !/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(avatar)) {
      return fail("GECERSIZ_HAMLE", "Profil fotoğrafı geçersiz veya çok büyük");
    }
  }
  return ok({ name, avatar });
}

export function createRoom(
  code: string,
  playerId: PlayerId,
  tokenHash: string,
  rawName: string,
  avatar: string | null,
  now: Millis,
): Result<RoomRecord> {
  const profile = validateProfile(rawName, avatar);
  if (!profile.ok) return profile;
  return ok({
    code,
    createdAt: now,
    status: "LOBBY",
    hostId: playerId,
    narratorId: playerId,
    members: [{ id: playerId, ...profile.value, tokenHash, joinedAt: now, disconnectedSince: null }],
    settings: { ...DEFAULT_SETTINGS },
    game: null,
    lastActivityAt: now,
  });
}

/**
 * Odaya katılma. Aynı ad, bağlı olmayan bir üyeye aitse o üyenin yerine geçilir
 * (token kaybolduğunda geri dönme yolu, docs/01 §8) ve token yenilenir.
 */
export function joinRoom(
  room: RoomRecord,
  newPlayerId: PlayerId,
  tokenHash: string,
  rawName: string,
  avatar: string | null,
  now: Millis,
  isConnected: (id: PlayerId) => boolean,
): Result<{ room: RoomRecord; playerId: PlayerId; rejoined: boolean }> {
  const profile = validateProfile(rawName, avatar);
  if (!profile.ok) return profile;
  const { name } = profile.value;

  const existing = room.members.find((m) => sameName(m.name, name));
  if (existing?.bot && room.status !== "IN_GAME") {
    // Ad insanın olur; bot boştaki başka bir ada geçer.
    const renamed = freeBotName(room.members.map((m) => m.name), Math.random);
    room = { ...room, members: room.members.map((m) => (m.id === existing.id ? { ...m, name: renamed } : m)) };
  } else if (existing && !existing.bot) {
    if (isConnected(existing.id)) return fail("AD_ALINMIS", "Bu kullanıcı adı odada kullanılıyor");
    const { left: _left, ...back } = existing; // ayrıldıysa geri döndü
    const members = room.members.map((m) =>
      m.id === existing.id ? { ...back, tokenHash, avatar: profile.value.avatar ?? m.avatar } : m,
    );
    return ok({ room: { ...room, members }, playerId: existing.id, rejoined: true });
  }

  if (room.status === "IN_GAME") return fail("OYUN_BASLADI", "Oyun başladı; yalnızca oyundaki oyuncular geri dönebilir");
  if (room.members.length >= MAX_PLAYERS) return fail("ODA_DOLU", `Oda dolu (en fazla ${MAX_PLAYERS} kişi)`);

  const member: Member = { id: newPlayerId, ...profile.value, tokenHash, joinedAt: now, disconnectedSince: null };
  return ok({ room: { ...room, members: [...room.members, member] }, playerId: newPlayerId, rejoined: false });
}

/** Kurucu yokken geçen süre kadar botların bekleyen saatleri de ileri kayar. */
const shiftBots = (bots: BotsState, ms: Millis): BotsState => ({
  ...bots,
  plan: Object.fromEntries(Object.entries(bots.plan).map(([id, p]) => [id, { ...p, at: p.at + ms }])),
  say: bots.say.map((s) => ({ ...s, at: s.at + ms })),
});

export function findByTokenHash(room: RoomRecord, tokenHash: string): Member | undefined {
  return room.members.find((m) => m.tokenHash === tokenHash);
}

export function markConnected(room: RoomRecord, playerId: PlayerId, now: Millis): RoomRecord {
  if (playerId === room.hostId && room.pausedAt != null) {
    // Kurucu döndü: oyun kaldığı saniyeden sürer.
    room = { ...room, pausedAt: null, game: room.game && shiftGame(room.game, now - room.pausedAt), ...(room.bots ? { bots: shiftBots(room.bots, now - room.pausedAt) } : {}) };
  }
  return { ...room, members: room.members.map((m) => (m.id === playerId ? { ...m, disconnectedSince: null } : m)) };
}

export function markDisconnected(room: RoomRecord, playerId: PlayerId, now: Millis): RoomRecord {
  return {
    ...room,
    ...(playerId === room.hostId && room.status === "IN_GAME" ? { pausedAt: room.pausedAt ?? now } : {}),
    members: room.members.map((m) => (m.id === playerId && m.disconnectedSince === null ? { ...m, disconnectedSince: now } : m)),
  };
}

export function updateSettings(room: RoomRecord, by: PlayerId, patch: Partial<RoomSettings>): Result<RoomRecord> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Ayarları yalnızca oda kurucusu değiştirebilir");
  if (room.status === "IN_GAME") return fail("OYUN_BASLADI", "Oyun sırasında ayar değişmez");
  const s = { ...room.settings, ...patch };
  const inRange = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  if (!inRange(s.dayDurationMs, 30_000, 600_000)) return fail("GECERSIZ_HAMLE", "Gündüz süresi 30 sn – 10 dk olmalı");
  if (!inRange(s.nightTurnMaxMs, 20_000, 300_000)) return fail("GECERSIZ_HAMLE", "Gece tur süresi 20 sn – 5 dk olmalı");
  if (!inRange(s.nightTurnMinMs, 5_000, s.nightTurnMaxMs)) return fail("GECERSIZ_HAMLE", "En kısa tur süresi en uzun süreyi aşamaz");
  if (s.votingMode !== "OPEN" && s.votingMode !== "CLOSED") return fail("GECERSIZ_HAMLE", "Oylama tipi geçersiz");
  if (s.chaos !== undefined && typeof s.chaos !== "boolean") return fail("GECERSIZ_HAMLE", "Kaos modu ayarı geçersiz");
  if (s.customRoles !== null && !isRoleCountsDraft(s.customRoles)) return fail("GECERSIZ_HAMLE", "Rol sayıları geçersiz");
  return ok({ ...room, settings: s });
}

/** Kurucu lobiye bot ekler; botun oturumu yoktur, hep bağlı sayılır. */
export function addBot(room: RoomRecord, by: PlayerId, level: BotLevel, id: PlayerId, now: Millis, rnd: () => number = Math.random): Result<RoomRecord> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Botu yalnızca oda kurucusu ekleyebilir");
  if (room.status !== "LOBBY") return fail("OYUN_BASLADI", "Bot yalnızca lobide eklenebilir");
  if (!BOT_LEVELS.includes(level)) return fail("GECERSIZ_HAMLE", "Bot seviyesi geçersiz");
  if (room.members.length >= MAX_PLAYERS) return fail("ODA_DOLU", `Oda dolu (en fazla ${MAX_PLAYERS} kişi)`);
  const name = freeBotName(room.members.map((m) => m.name), rnd);
  return ok({ ...room, members: [...room.members, { id, name, avatar: null, tokenHash: "", joinedAt: now, disconnectedSince: null, bot: level }] });
}

/** Lobide host herkesi çıkarabilir. Oyun sırasında çıkarma motora (REMOVE_PLAYER) gider — Task 4. */
export function kickFromLobby(room: RoomRecord, by: PlayerId, target: PlayerId): Result<RoomRecord> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Oyuncuyu yalnızca oda kurucusu çıkarabilir");
  if (target === by) return fail("GECERSIZ_HAMLE", "Kendini çıkaramazsın");
  if (room.status === "IN_GAME") return fail("GECERSIZ_HAMLE", "Oyun sırasında çıkarma henüz desteklenmiyor");
  if (!room.members.some((m) => m.id === target)) return fail("GECERSIZ_HAMLE", "Oyuncu bulunamadı");
  return ok(removeMember(room, target));
}

/** Odadan ayrılma. Kurucu ayrılırsa null döner: oyun biter, oda herkes için kapanır. Oyun sürerken ayrılan oyuncu ölmüş sayılır. */
export function leaveRoom(room: RoomRecord, playerId: PlayerId, now: Millis): Result<GameStep | null> {
  if (playerId === room.hostId) return ok(null);
  if (room.status !== "IN_GAME") return ok({ room: removeMember(room, playerId), effects: [] });
  // Kurucu yokken saatler durur: ayrılma da durduğu ana yazılır.
  const { pausedAt } = room;
  const res = applyGameEvent({ ...room, pausedAt: null }, { type: "REMOVE_PLAYER", playerId, now: pausedAt ?? now });
  if (!res.ok) return res;
  const members = res.value.room.members.map((m) => (m.id === playerId ? { ...m, left: true as const, tokenHash: "", disconnectedSince: now } : m));
  return ok({ room: { ...res.value.room, members, pausedAt: res.value.room.status === "IN_GAME" ? (pausedAt ?? null) : null }, effects: res.value.effects });
}

function removeMember(room: RoomRecord, playerId: PlayerId): RoomRecord {
  const members = room.members.filter((m) => m.id !== playerId);
  const successor = members.find((m) => !m.bot)?.id ?? room.hostId; // en eski insan üye
  return {
    ...room,
    members,
    hostId: room.hostId === playerId ? successor : room.hostId,
    narratorId: room.narratorId === playerId ? successor : room.narratorId,
  };
}

/** Oyuncuya özel görünüm: oda + (varsa) oyun + anlatıcıya müzik. */
export function roomView(room: RoomRecord, playerId: PlayerId, isConnected: (id: PlayerId) => boolean): PlayerView {
  const game = room.game;
  const status = game ? publicStatus(game) : null;
  const isNarrator = playerId === room.narratorId;
  return {
    code: room.code,
    status: room.status,
    me: { id: playerId, isHost: playerId === room.hostId, isNarrator },
    players: room.members.map((m) => ({
      id: m.id,
      name: m.name,
      connected: m.bot !== undefined || isConnected(m.id),
      disconnectedSince: isConnected(m.id) ? null : m.disconnectedSince,
      isHost: m.id === room.hostId,
      alive: status?.[m.id]?.alive ?? null,
      revealed: status?.[m.id]?.revealed ?? null,
      bot: m.bot ?? null,
    })),
    settings: room.settings,
    paused: room.pausedAt != null,
    game: game ? viewFor(game, playerId) : null,
    music: game && isNarrator ? musicFor(game) : null,
    snakeBest: snakeBestView(room),
    botChat: game?.phase.kind === "DAY" ? (room.bots?.chat.filter((m) => m.round === game.round) ?? []) : [],
    botRecap: room.status === "POST_GAME" && room.bots ? botRecap(room.bots) : null,
  };
}

/** Oyun sonu dökümü; oyun sürerken gerçek düşünceler hiçbir telefona gitmez. */
function botRecap(bots: BotsState): BotRecap[] {
  const rounds = [...new Set([...bots.chat, ...bots.thoughts].map((x) => x.round))].sort((a, b) => a - b);
  return rounds.flatMap((round) =>
    Object.keys(bots.seats).flatMap((by) => {
      const said = bots.chat.filter((m) => m.round === round && m.by === by).map((m) => m.line);
      const thought = bots.thoughts.find((x) => x.round === round && x.by === by);
      return said.length > 0 || thought ? [{ round, by, said, thought: thought ? { target: thought.target, evil: thought.evil } : null }] : [];
    }),
  );
}

export const MAX_SNAKE_SCORE = 400;

function snakeBestView(room: RoomRecord): PlayerView["snakeBest"] {
  const b = room.snakeBest;
  const m = b && room.members.find((x) => x.id === b.playerId);
  return b && m ? { name: m.name, score: b.score } : null;
}

/** Yalnızca ölü oyuncuların yılan skoru geçerlidir; rekor yalnızca yükselir. */
export function recordSnake(room: RoomRecord, by: PlayerId, score: unknown): Result<RoomRecord> {
  const me = room.game?.players[by];
  if (room.status !== "IN_GAME" || !me || me.alive) return fail("GECERSIZ_HAMLE", "Yılan oyunu yalnızca ölenler içindir");
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > MAX_SNAKE_SCORE) return fail("GECERSIZ_HAMLE", "Skor geçersiz");
  if (room.snakeBest && room.snakeBest.score >= score) return ok(room);
  return ok({ ...room, snakeBest: { playerId: by, score } });
}

// ── Oyun ────────────────────────────────────────────────────────────────

export interface GameStep {
  room: RoomRecord;
  effects: Effect[];
}

export function startGame(room: RoomRecord, by: PlayerId, now: Millis, seed: number, gameId: string): Result<GameStep> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Oyunu yalnızca oda kurucusu başlatabilir");
  if (room.status === "IN_GAME") return fail("OYUN_BASLADI", "Oyun zaten sürüyor");
  const ids = room.members.map((m) => m.id);
  if (ids.length < MIN_PLAYERS) return fail("GECERSIZ_HAMLE", `En az ${MIN_PLAYERS} oyuncu gerekli`);
  const counts = room.settings.customRoles ?? defaultRoleCounts(ids.length);
  const errors = validateRoleCounts(counts, ids.length);
  if (errors.length > 0) return fail("GECERSIZ_HAMLE", errors.map((e) => ROLE_SET_ERROR_TEXT[e]).join(". "));

  const assignment = assignRoles(ids, counts, seed);
  const { state, effects } = createGame({ id: gameId, playerIds: ids, assignment, config: makeConfig(room.settings), now, lawyerSong: room.lawyerSong ?? (seed % 2 === 0 ? 0 : 1) });
  const levels = Object.fromEntries(room.members.flatMap((m) => (m.bot ? [[m.id, m.bot]] : [])));
  const bots = Object.keys(levels).length > 0 ? newBots(levels, seed ^ 0x5bd1e995) : null;
  return ok({ room: { ...room, status: "IN_GAME", game: state, snakeBest: null, bots, lastActivityAt: now }, effects });
}

const PLAYER_ACTIONS: ReadonlySet<string> = new Set<GameAction["type"]>(["ACK_ROLE", "DAY_VOTE", "HUNTER_FIRE", "HUNTER_TARGET", "BET", "NIGHT_PICK", "LETTER", "DEFEND", "SHEPHERD_PICK", "REVENGE_PICK"]);

/** Telefondan gelen hamle. Yalnızca oyuncu hamleleri geçer; TICK, REMOVE_PLAYER gibi olayları telefon gönderemez. */
export function applyPlayerAction(room: RoomRecord, by: PlayerId, action: GameAction | undefined, now: Millis): Result<GameStep> {
  if (!action || !PLAYER_ACTIONS.has(action.type)) return fail("GECERSIZ_HAMLE", "Geçersiz hamle");
  return applyGameEvent(room, { ...action, by, now } as GameEvent);
}

/** Motor olayını uygular; oyun biterse oda POST_GAME olur. */
export function applyGameEvent(room: RoomRecord, event: GameEvent): Result<GameStep> {
  if (!room.game || room.status !== "IN_GAME") return fail("GECERSIZ_HAMLE", "Şu an oyun yok");
  if (room.pausedAt != null) return fail("GECERSIZ_HAMLE", "Oda kurucusunun dönmesi bekleniyor");
  let next;
  try {
    next = reduce(room.game, event);
  } catch (e) {
    if (e instanceof GameError) return fail("GECERSIZ_HAMLE", e.message);
    throw e;
  }
  const defended = next.state.lawyersUsed.length > (room.game.lawyersUsed?.length ?? 0);
  const ended = next.effects.some((e) => e.type === "GAME_ENDED");
  return ok({ room: { ...room, game: next.state, ...(defended ? { lawyerSong: next.state.lawyerSong === 1 ? (0 as const) : (1 as const) } : {}), ...(ended ? { status: "POST_GAME" as const } : {}) }, effects: next.effects });
}

/** Kaydın ardından kurucunun telefonunun kendi sesiyle okuyacağı metin (adlar ve mektup önceden kaydedilemez). */
export function speechFor(room: RoomRecord, e: Extract<Effect, { type: "NARRATE" }>, lang: "tr" | "en" = "tr"): string | undefined {
  const en = lang === "en";
  const name = (id: PlayerId | undefined) => room.members.find((m) => m.id === id)?.name;
  if (e.letter) {
    const to = name(e.letter.to);
    if (en) return `${to ? `${to}, there` : "There"} is a letter for you. ${e.letter.text}`;
    return `${to ? `${to}, sana` : "Sana"} bir mektup var. ${e.letter.text}`;
  }
  const [a, b] = (e.who ?? []).map(name);
  if (e.clip === "LAWYER" && a) return en ? `${a} cannot be hanged today.` : `${a} bu gündüz asılamaz.`;
  if (e.clip === "SACRIFICE" && a && b) return en ? `${a} gave their life for ${b}.` : `${a}, ${b} için kendini feda etti.`;
  return undefined;
}

export function playAgain(room: RoomRecord, by: PlayerId): Result<RoomRecord> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Yeni oyunu yalnızca oda kurucusu açabilir");
  if (room.status !== "POST_GAME") return fail("GECERSIZ_HAMLE", "Oyun henüz bitmedi");
  return ok({ ...room, status: "LOBBY", game: null, bots: null, members: room.members.filter((m) => !m.left) });
}

/** Oyun sırasında host, 2 dakikadır bağlı olmayan oyuncuyu çıkarabilir (S9). */
export function kickFromGame(room: RoomRecord, by: PlayerId, target: PlayerId, now: Millis, isConnected: (id: PlayerId) => boolean): Result<GameStep> {
  if (by !== room.hostId) return fail("YETKI_YOK", "Oyuncuyu yalnızca oda kurucusu çıkarabilir");
  const member = room.members.find((m) => m.id === target);
  if (!member) return fail("GECERSIZ_HAMLE", "Oyuncu bulunamadı");
  if (isConnected(target) || member.disconnectedSince === null || now - member.disconnectedSince < RECONNECT_GRACE_MS) {
    return fail("GECERSIZ_HAMLE", "Oyuncu ancak 2 dakikadır bağlı değilse oyundan çıkarılabilir");
  }
  return applyGameEvent(room, { type: "REMOVE_PLAYER", playerId: target, now });
}
