// Worker giriş noktası: HTTP API (oda kur / katıl) ve WebSocket yönlendirmesi.
import type { CreateRoomRequest, ErrorResponse } from "@vk/engine";
import { RoomDO, type Env } from "./roomDO.ts";
import { randomRoomCode } from "./token.ts";

export { RoomDO };

const CODE_RE = /^\d{4}$/;
const MAX_CODE_ATTEMPTS = 25;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...CORS } });
}

function error(status: number, body: ErrorResponse): Response {
  return json(body, status);
}

const STATUS: Partial<Record<ErrorResponse["error"], number>> = {
  ODA_YOK: 404,
  ODA_DOLU: 409,
  AD_ALINMIS: 409,
  OYUN_BASLADI: 409,
};

async function readProfile(request: Request): Promise<CreateRoomRequest | null> {
  try {
    const body = (await request.json()) as Partial<CreateRoomRequest>;
    if (typeof body.name !== "string") return null;
    return { name: body.name, avatar: typeof body.avatar === "string" ? body.avatar : null };
  } catch {
    return null;
  }
}

const room = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });

    // POST /api/rooms — oda kur
    if (path === "/api/rooms" && request.method === "POST") {
      const profile = await readProfile(request);
      if (!profile) return error(400, { error: "GECERSIZ_HAMLE", message: "Kullanıcı adı gerekli" });
      for (let i = 0; i < MAX_CODE_ATTEMPTS; i++) {
        const code = randomRoomCode();
        const outcome = await room(env, code).create(code, profile.name, profile.avatar);
        if (outcome.kind === "OK") return json(outcome.response, 201);
        if (outcome.kind === "ERROR") return error(400, outcome.error);
      }
      return error(503, { error: "ODA_DOLU", message: "Boş oda kodu bulunamadı, tekrar dene" });
    }

    // POST /api/rooms/:code/join — odaya katıl
    const join = /^\/api\/rooms\/([^/]+)\/join$/.exec(path);
    if (join && request.method === "POST") {
      const code = join[1]!;
      if (!CODE_RE.test(code)) return error(400, { error: "KOD_GECERSIZ", message: "Oda kodu 4 haneli olmalı" });
      const profile = await readProfile(request);
      if (!profile) return error(400, { error: "GECERSIZ_HAMLE", message: "Kullanıcı adı gerekli" });
      const res = await room(env, code).join(profile.name, profile.avatar);
      return "error" in res ? error(STATUS[res.error] ?? 400, res) : json(res);
    }

    // GET /ws/:code — WebSocket
    const ws = /^\/ws\/([^/]+)$/.exec(path);
    if (ws) {
      const code = ws[1]!;
      if (!CODE_RE.test(code)) return new Response("Oda kodu geçersiz", { status: 400 });
      return room(env, code).fetch(request);
    }

    return new Response("Bulunamadı", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
