// Her oda kodu için bir Durable Object: bağlantılar, kalıcılık, yayın. Kurallar room.ts / @vk/engine'de.
import { DurableObject } from "cloudflare:workers";
import { GhostBoard, nextDeadline, randomSeed, upgradeGame, type ClientMessage, type Effect, type ErrorCode, type ErrorResponse, type JoinResponse, type PlayerId, type ServerMessage } from "@vk/engine";
import { nextBotAt, runBots, syncBots } from "./bots.ts";
import {
  addBot,
  createRoom,
  applyGameEvent,
  applyPlayerAction,
  findByTokenHash,
  kickFromGame,
  joinRoom,
  kickFromLobby,
  leaveRoom,
  speechFor,
  markConnected,
  markDisconnected,
  playAgain,
  recordSnake,
  startGame,
  roomView,
  updateSettings,
  type GameStep,
  type Result,
  type RoomRecord,
} from "./room.ts";
import { hashToken, newPlayerId, newToken } from "./token.ts";

export interface Env {
  ROOMS: DurableObjectNamespace<RoomDO>;
}

interface Attachment {
  /** RESUME ile doğrulanana kadar null. */
  playerId: PlayerId | null;
}

/** Odada kimse bağlı değilken oda bu kadar sonra kapanır (son kişinin çıkışından itibaren). */
const EMPTY_TTL_MS = 30 * 60_000;
/** Bağlı telefon olsa da hiçbir hareket olmazsa (unutulmuş ekran) oda bu kadar sonra kapanır. */
const STALE_TTL_MS = 3 * 60 * 60_000;
const GHOST_BROADCAST_MS = 200;
/** Oda kapanınca açık telefonlara gösterilen neden. */
const CLOSED_REASON = "Oda uzun süre kullanılmadığı için kapandı";

/** Kapatma kodları (istemci yeniden bağlanmayı denememeli). */
export const CLOSE_KICKED = 4000;
export const CLOSE_REPLACED = 4001;
export const CLOSE_BAD_SESSION = 4002;

export type CreateOutcome = { kind: "OK"; response: JoinResponse } | { kind: "TAKEN" } | { kind: "ERROR"; error: ErrorResponse };

/** Oyunun bir sonraki son tarihi; oyun yoksa ya da kurucu beklendiği için durduysa null. */
const runningDeadline = (room: RoomRecord) => (room.game && room.status === "IN_GAME" && room.pausedAt == null ? nextDeadline(room.game) : null);

export class RoomDO extends DurableObject<Env> {
  private room: RoomRecord | null = null;
  /** Hayalet renkleri: saniyeler içinde söndüğü için kaydedilmez. */
  private ghosts = new GhostBoard();
  private ghostTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      const room = (await ctx.storage.get<RoomRecord>("room")) ?? null;
      this.room = room?.game ? { ...room, game: upgradeGame(room.game) } : room;
    });
  }

  // ── RPC (Worker'dan) ──────────────────────────────────────────────────

  async create(code: string, name: string, avatar: string | null): Promise<CreateOutcome> {
    if (this.room) return { kind: "TAKEN" };
    const token = newToken();
    const playerId = newPlayerId();
    const res = createRoom(code, playerId, await hashToken(token), name, avatar, Date.now());
    if (!res.ok) return { kind: "ERROR", error: { error: res.error, message: res.message } };
    await this.save(res.value);
    return { kind: "OK", response: { code, playerId, token } };
  }

  async join(name: string, avatar: string | null): Promise<JoinResponse | ErrorResponse> {
    if (!this.room) return { error: "ODA_YOK", message: "Bu kodla bir oda yok" };
    const token = newToken();
    const res = joinRoom(this.room, newPlayerId(), await hashToken(token), name, avatar, Date.now(), (id) => this.isConnected(id));
    if (!res.ok) return { error: res.error, message: res.message };
    const { room, playerId, rejoined } = res.value;
    if (rejoined) this.closeSocketsOf(playerId, CLOSE_REPLACED, "Başka cihazdan girildi");
    await this.save(room);
    const member = room.members.find((m) => m.id === playerId)!;
    this.broadcast({ t: "AVATARS", avatars: { [playerId]: member.avatar } });
    this.broadcastViews();
    return { code: room.code, playerId, token };
  }

  // ── WebSocket ─────────────────────────────────────────────────────────

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket bekleniyor", { status: 426 });
    // Oda yoksa da bağlantıyı kabul et: ilk mesajda "Oda kapandı" (4002) ile kapanır,
    // böylece eski oturumu kayıtlı telefon sonsuza kadar yeniden bağlanmayı denemez.
    const pair = new WebSocketPair();
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const room = this.room;
    if (!room) return ws.close(CLOSE_BAD_SESSION, "Oda kapandı");
    let msg: ClientMessage;
    try {
      msg = JSON.parse(typeof raw === "string" ? raw : new TextDecoder().decode(raw)) as ClientMessage;
    } catch {
      return this.sendError(ws, "GECERSIZ_HAMLE", "Mesaj okunamadı");
    }

    const playerId = (ws.deserializeAttachment() as Attachment).playerId;
    if (playerId === null) {
      if (msg.t !== "RESUME") return ws.close(CLOSE_BAD_SESSION, "Önce oturum doğrulanmalı");
      return this.resume(ws, room, msg.token);
    }

    switch (msg.t) {
      case "RESUME":
        return this.sendError(ws, "GECERSIZ_HAMLE", "Oturum zaten doğrulandı");
      case "UPDATE_SETTINGS":
        return this.apply(ws, updateSettings(room, playerId, msg.settings));
      case "KICK": {
        if (room.status === "IN_GAME") {
          return this.applyStep(ws, kickFromGame(room, playerId, msg.playerId, Date.now(), (id) => this.isConnected(id)));
        }
        const res = kickFromLobby(room, playerId, msg.playerId);
        if (res.ok) this.closeSocketsOf(msg.playerId, CLOSE_KICKED, "Odadan çıkarıldın");
        return this.apply(ws, res);
      }
      case "ADD_BOT":
        return this.apply(ws, addBot(room, playerId, msg.level, newPlayerId(), Date.now()));
      case "LEAVE": {
        const res = leaveRoom(room, playerId, Date.now());
        if (!res.ok) return this.sendError(ws, res.error, res.message);
        this.closeSocketsOf(playerId, CLOSE_KICKED, "Odadan ayrıldın");
        if (res.value === null) {
          // Kurucu ayrıldı: herkes ana sayfaya döner. Bağlı olmayanlar dönünce "Oda kapandı" görür.
          this.room = null;
          for (const s of this.sockets()) s.ws.close(CLOSE_BAD_SESSION, "Oda kurucusu ayrıldı, oyun sonlandı");
          await this.ctx.storage.deleteAll();
          return;
        }
        return this.applyStep(ws, { ok: true, value: res.value });
      }
      case "NARRATION_DONE":
        // Yalnızca anlatıcı telefonun haberi geçerli; oyun yoksa sessizce yok say.
        if (playerId !== room.narratorId || room.status !== "IN_GAME") return;
        return this.applyStep(ws, applyGameEvent(room, { type: "NARRATION_DONE", clip: msg.clip, now: Date.now() }));
      case "SNAKE_SCORE":
        return this.apply(ws, recordSnake(room, playerId, msg.score));
      case "GHOST_TAP":
        // Geçersiz dokunuş (gece başladı, hedef öldü…) sessizce yok sayılır.
        if (!room.game || room.status !== "IN_GAME" || room.pausedAt != null) return;
        if (this.ghosts.tap(room.game, playerId, msg.target, msg.color, Date.now())) this.broadcastGhosts();
        return;
      case "START_GAME":
        return this.applyStep(ws, startGame(room, playerId, Date.now(), randomSeed(), crypto.randomUUID()));
      case "PLAY_AGAIN":
        return this.apply(ws, playAgain(room, playerId));
      case "GAME":
        return this.applyStep(ws, applyPlayerAction(room, playerId, msg.action, Date.now()));
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async alarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const deadline = runningDeadline(room);
    if (now >= this.expiresAt(room)) {
      this.room = null;
      for (const ws of this.ctx.getWebSockets()) ws.close(CLOSE_BAD_SESSION, CLOSED_REASON);
      await this.ctx.storage.deleteAll();
      return;
    }
    if (deadline !== null && deadline <= now) {
      const res = applyGameEvent(room, { type: "TICK", now });
      if (res.ok) {
        await this.save(res.value.room);
        this.runEffects(res.value.effects);
        this.broadcastViews();
        return;
      }
    }
    const botAt = nextBotAt(room);
    if (botAt !== null && botAt <= now) {
      const step = runBots(room, now, this.ghosts.heat(now));
      await this.save(step.room);
      this.runEffects(step.effects);
      this.broadcastViews();
      return;
    }
    await this.scheduleAlarm();
  }

  // ── Yardımcılar ───────────────────────────────────────────────────────

  private async resume(ws: WebSocket, room: RoomRecord, token: unknown): Promise<void> {
    const member = typeof token === "string" ? findByTokenHash(room, await hashToken(token)) : undefined;
    if (!member) return ws.close(CLOSE_BAD_SESSION, "Oturum geçersiz");
    this.closeSocketsOf(member.id, CLOSE_REPLACED, "Başka sekmeden bağlanıldı", ws);
    ws.serializeAttachment({ playerId: member.id } satisfies Attachment);
    await this.save(markConnected(room, member.id, Date.now()));
    this.send(ws, { t: "WELCOME", code: room.code, playerId: member.id });
    this.send(ws, { t: "AVATARS", avatars: Object.fromEntries(room.members.map((m) => [m.id, m.avatar])) });
    this.broadcastViews();
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const playerId = (ws.deserializeAttachment() as Attachment | null)?.playerId ?? null;
    if (!this.room || playerId === null) return;
    if (this.isConnected(playerId, ws)) return; // başka sekmesi hâlâ açık
    const room = markDisconnected(this.room, playerId, Date.now());
    // Son kişi de çıktıysa boş kalma süresi şimdi başlar.
    await this.save(this.sockets().some((s) => s.ws !== ws) ? room : { ...room, lastActivityAt: Date.now() });
    this.broadcastViews();
  }

  private async applyStep(ws: WebSocket, res: Result<GameStep>): Promise<void> {
    if (!res.ok) return this.sendError(ws, res.error, res.message);
    await this.save(res.value.room);
    this.runEffects(res.value.effects);
    this.broadcastViews();
  }

  /** Motorun yan etkileri: anonslar yalnızca anlatıcı telefona gider. */
  private runEffects(effects: Effect[]): void {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    for (const e of effects) {
      if (e.type !== "NARRATE") continue;
      const text = speechFor(room, e);
      const textEn = speechFor(room, e, "en");
      for (const s of this.sockets()) {
        if (s.playerId === room.narratorId) this.send(s.ws, { t: "NARRATE", clip: e.clip, ...(text ? { text } : {}), ...(textEn ? { textEn } : {}), serverNow: now });
      }
    }
  }

  private async apply(ws: WebSocket, res: { ok: true; value: RoomRecord } | { ok: false; error: ErrorCode; message: string }) {
    if (!res.ok) return this.sendError(ws, res.error, res.message);
    await this.save(res.value);
    this.broadcastViews();
  }

  private async save(room: RoomRecord): Promise<void> {
    room = syncBots(room, Date.now());
    this.room = this.sockets().length > 0 ? { ...room, lastActivityAt: Date.now() } : room;
    await this.ctx.storage.put("room", this.room);
    await this.scheduleAlarm();
  }

  /** Odanın kendiliğinden kapanacağı an: boşsa 30 dk, bağlı ama hareketsizse 3 sa sonra. */
  private expiresAt(room: RoomRecord): number {
    const last = room.lastActivityAt ?? room.createdAt; // eski kayıtlarda alan yok
    return last + (this.sockets().length > 0 ? STALE_TTL_MS : EMPTY_TTL_MS);
  }

  /** Alarm: oyunun bir sonraki son tarihi, sıradaki bot hamlesi ya da odanın kapanma anı, hangisi önceyse. */
  private async scheduleAlarm(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const idleAt = this.expiresAt(room);
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 10, Math.min(idleAt, runningDeadline(room) ?? Infinity, nextBotAt(room) ?? Infinity)));
  }

  private sockets(): { ws: WebSocket; playerId: PlayerId }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const a = ws.deserializeAttachment() as Attachment | null;
      return a?.playerId && ws.readyState === WebSocket.OPEN ? [{ ws, playerId: a.playerId }] : [];
    });
  }

  private isConnected(playerId: PlayerId, except?: WebSocket): boolean {
    return this.sockets().some((s) => s.playerId === playerId && s.ws !== except);
  }

  private closeSocketsOf(playerId: PlayerId, code: number, reason: string, except?: WebSocket): void {
    for (const s of this.sockets()) {
      if (s.playerId === playerId && s.ws !== except) s.ws.close(code, reason);
    }
  }

  private broadcastViews(): void {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const connected = (id: PlayerId) => this.isConnected(id);
    for (const s of this.sockets()) {
      this.send(s.ws, { t: "SNAPSHOT", view: roomView(room, s.playerId, connected), serverNow: now });
    }
  }

  /** Çok dokunuş tek yayında toplanır: saniyede en çok 5 mesaj. */
  private broadcastGhosts(): void {
    this.ghostTimer ??= setTimeout(() => {
      this.ghostTimer = null;
      this.broadcast({ t: "GHOSTS", heat: this.ghosts.heat(Date.now()) });
    }, GHOST_BROADCAST_MS);
  }

  private broadcast(msg: ServerMessage): void {
    for (const s of this.sockets()) this.send(s.ws, msg);
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // kapanmakta olan soket; close olayı ayrıca gelecek
    }
  }

  private sendError(ws: WebSocket, code: ErrorCode, message: string): void {
    this.send(ws, { t: "ERROR", code, message });
  }
}
