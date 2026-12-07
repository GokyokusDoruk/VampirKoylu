import { useEffect, useState } from "react";
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROLES,
  defaultRoleCounts,
  type ClientMessage,
  type PlayerView,
  type RoleId,
  type RoomSettings,
} from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { unlockNarration } from "../narrator.ts";
import { PUBLIC_ORIGIN } from "../config.ts";
import type { RoomState } from "../useRoom.ts";

/** Kopan oyuncu bu süreden sonra host'a "geç kaldı" olarak gösterilir (docs/01 §8, S9). */
const GRACE_MS = 2 * 60_000;

interface Props {
  room: RoomState & { send: (m: ClientMessage) => void; clearError: () => void; reclaim: () => void };
  onLeave: () => void;
}

function useNow(offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(id);
  }, [offset]);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function LobbyScreen({ room, onLeave }: Props) {
  const { view, avatars, conn, error, send, clearError, reclaim } = room;
  const now = useNow(room.clockOffset);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(clearError, 4000);
    return () => clearTimeout(id);
  }, [error, clearError]);

  if (conn === "replaced") {
    return (
      <main className="screen center">
        <section className="card stack">
          <p>Bu oyun başka bir sekmede veya cihazda açıldı.</p>
          <button className="btn primary" onClick={reclaim}>
            Bu cihazda devam et
          </button>
        </section>
      </main>
    );
  }
  if (!view) {
    return (
      <main className="screen center">
        <p className="muted pulse">Odaya bağlanılıyor…</p>
        <button className="btn" onClick={onLeave}>
          Vazgeç
        </button>
      </main>
    );
  }

  const isHost = view.me.isHost;
  const count = view.players.length;
  const share = async () => {
    const url = `${PUBLIC_ORIGIN}/?kod=${view.code}`;
    try {
      if (navigator.share) await navigator.share({ title: "Vampir Köylü", text: `Oda kodu: ${view.code}`, url });
      else await navigator.clipboard.writeText(url);
    } catch {
      /* kullanıcı vazgeçti */
    }
  };

  return (
    <main className="screen lobby">
      {conn !== "open" && <div className="banner warn">Bağlantı koptu, yeniden bağlanılıyor…</div>}

      <header className="room-code">
        <span className="label">ODA KODU</span>
        <button className="code" onClick={() => void share()} title="Paylaş">
          {view.code}
        </button>
        <span className="muted">Kodu masadakilere söyle ya da dokunup paylaş</span>
      </header>

      <section>
        <h2>
          Oyuncular <span className="muted">{count}/{MAX_PLAYERS}</span>
        </h2>
        <ul className="players">
          {view.players.map((p) => {
            const offFor = p.disconnectedSince ? now - p.disconnectedSince : 0;
            return (
              <li key={p.id} className={p.id === view.me.id ? "me-row" : ""}>
                <Avatar name={p.name} src={avatars[p.id]} size={52} dim={!p.connected} />
                <span className="pname">
                  {p.name}
                  {p.isHost && <span title="Oda kurucusu"> 👑</span>}
                </span>
                {!p.connected && (
                  <span className={`status${offFor >= GRACE_MS ? " late" : ""}`}>
                    {p.disconnectedSince ? `koptu · ${mmss(offFor)}` : "bekleniyor"}
                  </span>
                )}
                {isHost && p.id !== view.me.id && (
                  <button className="kick" aria-label={`${p.name} oyuncusunu çıkar`} onClick={() => send({ t: "KICK", playerId: p.id })}>
                    ✕
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <RolePreview count={count} />
      <Settings view={view} editable={isHost} onChange={(s) => send({ t: "UPDATE_SETTINGS", settings: s })} />

      {error && (
        <p className="toast" role="alert">
          {error}
        </p>
      )}

      <footer className="actions">
        {isHost ? (
          <button
            className="btn primary big"
            disabled={count < MIN_PLAYERS}
            onClick={() => {
              unlockNarration(); // anlatıcı sesi bu dokunuşla açılır
              send({ t: "START_GAME" });
            }}
          >
            {count < MIN_PLAYERS ? `En az ${MIN_PLAYERS} oyuncu gerekli` : "Oyunu Başlat"}
          </button>
        ) : (
          <p className="muted center-text">Oda kurucusunun oyunu başlatması bekleniyor…</p>
        )}
        <button
          className="btn ghost"
          onClick={() => {
            send({ t: "LEAVE" });
            onLeave();
          }}
        >
          Odadan ayrıl
        </button>
      </footer>
    </main>
  );
}

function RolePreview({ count }: { count: number }) {
  if (count < MIN_PLAYERS) return null;
  const counts = defaultRoleCounts(count);
  return (
    <section>
      <h2>Bu oyundaki roller</h2>
      <ul className="roles">
        {(Object.entries(counts) as [RoleId, number][])
          .filter(([, n]) => n > 0)
          .map(([role, n]) => (
            <li key={role} className={ROLES[role].team === "VAMPIR" ? "vamp" : ""}>
              {ROLES[role].label}
              {n > 1 && <b> ×{n}</b>}
            </li>
          ))}
      </ul>
    </section>
  );
}

const DAY_OPTIONS = [120_000, 180_000, 240_000, 360_000, 480_000, 600_000];
const TURN_OPTIONS = [30_000, 45_000, 60_000, 90_000, 120_000, 180_000];
const fmt = (ms: number) => (ms >= 60_000 ? `${ms / 60_000} dk` : `${ms / 1000} sn`);

function Settings({ view, editable, onChange }: { view: PlayerView; editable: boolean; onChange: (s: Partial<RoomSettings>) => void }) {
  const s = view.settings;
  return (
    <section>
      <h2>Ayarlar {!editable && <span className="muted">(oda kurucusu değiştirir)</span>}</h2>
      <div className="settings">
        <Select label="Gündüz süresi" value={s.dayDurationMs} options={DAY_OPTIONS} disabled={!editable} onChange={(v) => onChange({ dayDurationMs: v })} />
        <Select label="Gece hamle süresi" value={s.nightTurnMaxMs} options={TURN_OPTIONS} disabled={!editable} onChange={(v) => onChange({ nightTurnMaxMs: v })} />
        <div className="setting">
          <span>Oylama</span>
          <div className="segmented" role="radiogroup" aria-label="Oylama">
            {(["OPEN", "CLOSED"] as const).map((m) => (
              <button
                key={m}
                role="radio"
                aria-checked={s.votingMode === m}
                className={s.votingMode === m ? "on" : ""}
                disabled={!editable}
                onClick={() => onChange({ votingMode: m })}
              >
                {m === "OPEN" ? "Açık" : "Kapalı"}
              </button>
            ))}
          </div>
        </div>
        <div className="setting chaos-setting">
          <span>
            Kaos modu
            <small className="muted"> geceleri tüm roller aynı anda oynar</small>
          </span>
          <div className="segmented" role="radiogroup" aria-label="Kaos modu">
            {([false, true] as const).map((on) => (
              <button
                key={String(on)}
                role="radio"
                aria-checked={(s.chaos === true) === on}
                className={(s.chaos === true) === on ? "on" : ""}
                disabled={!editable}
                onClick={() => onChange({ chaos: on })}
              >
                {on ? "Açık" : "Kapalı"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function Select(props: { label: string; value: number; options: number[]; disabled: boolean; onChange: (v: number) => void }) {
  const { label, value, options, disabled, onChange } = props;
  const all = options.includes(value) ? options : [...options, value].sort((a, b) => a - b);
  return (
    <label className="setting">
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))}>
        {all.map((o) => (
          <option key={o} value={o}>
            {fmt(o)}
          </option>
        ))}
      </select>
    </label>
  );
}
