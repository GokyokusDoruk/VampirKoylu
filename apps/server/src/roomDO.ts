// Her oda kodu için bir Durable Object: bağlantılar, kalıcılık, yayın. Kurallar room.ts / @vk/engine'de.
import { DurableObject } from "cloudflare:workers";
import type { ClientMessage, ErrorCode, ErrorResponse, JoinResponse, PlayerId, ServerMessage } from "@vk/engine";
import {
  createRoom,
  findByTokenHash,
  joinRoom,
  kickFromLobby,
  leaveRoom,
  markConnected,
  markDisconnected,
  roomView,
  updateSettings,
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

/** Hiç bağlantı yokken oda bu kadar sonra silinir. */
const IDLE_TTL_MS = 6 * 60 * 60_000;

/** Kapatma kodları (istemci yeniden bağlanmayı denememeli). */
export const CLOSE_KICKED = 4000;
export const CLOSE_REPLACED = 4001;
export const CLOSE_BAD_SESSION = 4002;

export type CreateOutcome = { kind: "OK"; response: JoinResponse } | { kind: "TAKEN" } | { kind: "ERROR"; error: ErrorResponse };

export class RoomDO extends DurableObject<Env> {
  private room: RoomRecord | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<RoomRecord>("room")) ?? null;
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
    if (!this.room) return new Response("Oda yok", { status: 404 });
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
        const res = kickFromLobby(room, playerId, msg.playerId);
        if (res.ok) this.closeSocketsOf(msg.playerId, CLOSE_KICKED, "Odadan çıkarıldın");
        return this.apply(ws, res);
      }
      case "LEAVE": {
        const res = leaveRoom(room, playerId);
        if (!res.ok) return this.sendError(ws, res.error, res.message);
        this.closeSocketsOf(playerId, CLOSE_KICKED, "Odadan ayrıldın");
        if (res.value === null) {
          this.room = null;
          await this.ctx.storage.deleteAll();
          return;
        }
        await this.save(res.value);
        return this.broadcastViews();
      }
      case "START_GAME":
      case "PLAY_AGAIN":
      case "GAME":
        // Task 4: motorun createGame / reduce fonksiyonlarına bağlanacak.
        return this.sendError(ws, "GECERSIZ_HAMLE", "Oyun motoru henüz bağlı değil");
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.onSocketGone(ws);
  }

  override async alarm(): Promise<void> {
    if (this.ctx.getWebSockets().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + IDLE_TTL_MS);
      return;
    }
    this.room = null;
    await this.ctx.storage.deleteAll();
  }

  // ── Yardımcılar ───────────────────────────────────────────────────────

  private async resume(ws: WebSocket, room: RoomRecord, token: unknown): Promise<void> {
    const member = typeof token === "string" ? findByTokenHash(room, await hashToken(token)) : undefined;
    if (!member) return ws.close(CLOSE_BAD_SESSION, "Oturum geçersiz");
    this.closeSocketsOf(member.id, CLOSE_REPLACED, "Başka sekmeden bağlanıldı", ws);
    ws.serializeAttachment({ playerId: member.id } satisfies Attachment);
    await this.save(markConnected(room, member.id));
    this.send(ws, { t: "WELCOME", code: room.code, playerId: member.id });
    this.send(ws, { t: "AVATARS", avatars: Object.fromEntries(room.members.map((m) => [m.id, m.avatar])) });
    this.broadcastViews();
  }

  private async onSocketGone(ws: WebSocket): Promise<void> {
    const playerId = (ws.deserializeAttachment() as Attachment | null)?.playerId ?? null;
    if (!this.room || playerId === null) return;
    if (this.isConnected(playerId, ws)) return; // başka sekmesi hâlâ açık
    await this.save(markDisconnected(this.room, playerId, Date.now()));
    this.broadcastViews();
  }

  private async apply(ws: WebSocket, res: { ok: true; value: RoomRecord } | { ok: false; error: ErrorCode; message: string }) {
    if (!res.ok) return this.sendError(ws, res.error, res.message);
    await this.save(res.value);
    this.broadcastViews();
  }

  private async save(room: RoomRecord): Promise<void> {
    this.room = room;
    await this.ctx.storage.put("room", room);
    await this.ctx.storage.setAlarm(Date.now() + IDLE_TTL_MS);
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
