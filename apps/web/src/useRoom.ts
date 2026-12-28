// Odaya WebSocket bağlantısı: kopunca kendiliğinden yeniden bağlanır, her bağlanmada tam görünüm alır.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, GhostHeat, PlayerView, ServerMessage } from "@vk/engine";
import { wsUrl } from "./config.ts";
import { narrate, onNarrationIdle } from "./narrator.ts";
import type { Session } from "./storage.ts";

const CLOSE_KICKED = 4000;
const CLOSE_REPLACED = 4001;
const CLOSE_BAD_SESSION = 4002;

export type ConnState = "connecting" | "open" | "reconnecting" | "replaced";

export interface RoomState {
  conn: ConnState;
  view: PlayerView | null;
  avatars: Record<string, string | null>;
  /** Hayaletlerin boyadığı isimler ve bu bilginin geldiği an (cihaz saati). */
  ghosts: { heat: GhostHeat; at: number };
  /** sunucu saati − cihaz saati */
  clockOffset: number;
  error: string | null;
}

/** `onEnded`: odadan çıkarıldı, ayrıldı veya oturum geçersiz — oturum silinmeli. */
export function useRoom(session: Session, onEnded: (reason: string) => void) {
  const [state, setState] = useState<RoomState>({ conn: "connecting", view: null, avatars: {}, ghosts: { heat: {}, at: 0 }, clockOffset: 0, error: null });
  const wsRef = useRef<WebSocket | null>(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const reclaimRef = useRef<() => void>(() => undefined);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let stopped = false;
    let retry = 0;
    let replaced = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const connect = () => {
      if (stopped) return;
      clearTimeout(timer);
      const ws = new WebSocket(wsUrl(session.code));
      wsRef.current = ws;
      ws.onopen = () => {
        retry = 0;
        ws.send(JSON.stringify({ t: "RESUME", token: session.token } satisfies ClientMessage));
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(String(e.data)) as ServerMessage;
        setState((s) => {
          switch (msg.t) {
            case "WELCOME":
              return { ...s, conn: "open", error: null };
            case "SNAPSHOT":
              return { ...s, conn: "open", view: msg.view, clockOffset: msg.serverNow - Date.now() };
            case "AVATARS":
              return { ...s, avatars: { ...s.avatars, ...msg.avatars } };
            case "GHOSTS":
              return { ...s, ghosts: { heat: msg.heat, at: Date.now() } };
            case "ERROR":
              return { ...s, error: msg.message };
            case "NARRATE":
              narrate(msg.clip, { tr: msg.text, en: msg.textEn ?? msg.text });
              return s;
          }
        });
      };
      ws.onclose = (e) => {
        if (wsRef.current !== ws || stopped) return;
        if (e.code === CLOSE_KICKED || e.code === CLOSE_BAD_SESSION) {
          stopped = true;
          onEndedRef.current(e.reason || "Odadan çıktın");
          return;
        }
        if (e.code === CLOSE_REPLACED) {
          stopped = true;
          replaced = true;
          setState((s) => ({ ...s, conn: "replaced" }));
          return;
        }
        setState((s) => ({ ...s, conn: "reconnecting" }));
        timer = setTimeout(connect, Math.min(500 * 2 ** retry++, 5000));
      };
    };

    // Anlatıcı telefon: anons bitince sunucuya haber ver (sayaç ve şarkı o an başlar).
    const stopIdle = onNarrationIdle((clip) => {
      const ws = wsRef.current;
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "NARRATION_DONE", clip } satisfies ClientMessage));
    });

    // Telefon uyanınca / internet gelince beklemeden yeniden bağlan.
    const wake = () => {
      const ws = wsRef.current;
      // Oyun başka sekmede açılınca bu sekme bırakılmıştı; oyuncu buraya dönünce kendiliğinden devralır.
      if (replaced && document.visibilityState === "visible") return reclaimRef.current();
      if (!stopped && document.visibilityState === "visible" && (!ws || ws.readyState === WebSocket.CLOSED)) connect();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    connect();

    return () => {
      stopped = true;
      stopIdle();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      wsRef.current?.close(1000);
      wsRef.current = null;
    };
  }, [session.code, session.token, generation]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const clearError = useCallback(() => setState((s) => ({ ...s, error: null })), []);
  /** "Başka sekmede açıldı" sonrası bu cihazı yeniden bağla. */
  const reclaim = useCallback(() => {
    setState((s) => ({ ...s, conn: "connecting" }));
    setGeneration((g) => g + 1);
  }, []);
  reclaimRef.current = reclaim;

  return { ...state, send, clearError, reclaim };
}
