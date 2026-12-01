import type { ErrorResponse, JoinResponse } from "@vk/engine";
import { API_ORIGIN } from "./config.ts";
import type { Profile } from "./storage.ts";

async function post(path: string, body: unknown): Promise<JoinResponse> {
  let res: Response;
  try {
    res = await fetch(API_ORIGIN + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.");
  }
  const data = (await res.json().catch(() => null)) as JoinResponse | ErrorResponse | null;
  if (!res.ok || !data || "error" in data) throw new Error(data && "message" in data ? data.message : "Bir şeyler ters gitti");
  return data;
}

export const createRoom = (p: Profile) => post("/api/rooms", p);
export const joinRoom = (code: string, p: Profile) => post(`/api/rooms/${encodeURIComponent(code)}/join`, p);
