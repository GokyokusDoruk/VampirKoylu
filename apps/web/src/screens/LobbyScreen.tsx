import { useEffect, useRef, useState } from "react";
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROLES,
  ROLE_SET_ERROR_TEXT,
  defaultRoleCounts,
  totalRoles,
  maxRoleCount,
  validateRoleCounts,
  type ClientMessage,
  type PlayerView,
  type RoleCounts,
  type RoleId,
  type RoomSettings,
} from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { RoleArt } from "../RoleArt.tsx";
import { ROLE_GUIDE } from "../roleInfo.ts";
import { unlockNarration } from "../narrator.ts";
import { PUBLIC_ORIGIN } from "../config.ts";
import type { RoomState } from "../useRoom.ts";

/** Kopan oyuncu bu süreden sonra host'a "geç kaldı" olarak gösterilir (docs/01 §8, S9). */
const GRACE_MS = 2 * 60_000;

interface Props {
  room: RoomState & { send: (m: ClientMessage) => void; clearError: () => void };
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
  const { view, avatars, conn, error, send, clearError } = room;
  const now = useNow(room.clockOffset);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(clearError, 4000);
    return () => clearTimeout(id);
  }, [error, clearError]);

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
  const custom = view.settings.customRoles;
  const problem = count < MIN_PLAYERS ? `En az ${MIN_PLAYERS} oyuncu gerekli` : custom ? roleProblem(custom, count) : null;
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

      <RoleSetup count={count} custom={custom} editable={isHost && conn === "open"} onChange={(customRoles) => send({ t: "UPDATE_SETTINGS", settings: { customRoles } })} />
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
            disabled={problem !== null}
            onClick={() => {
              unlockNarration(); // anlatıcı sesi bu dokunuşla açılır
              send({ t: "START_GAME" });
            }}
          >
            {problem ?? "Oyunu Başlat"}
          </button>
        ) : (
          <p className="muted center-text">
            {view.players.some((p) => p.isHost && !p.connected)
              ? `Oda kurucusu ${view.players.find((p) => p.isHost)?.name} çıktı; geri dönmesi bekleniyor…`
              : "Oda kurucusunun oyunu başlatması bekleniyor…"}
          </p>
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

const ROLE_ORDER: readonly RoleId[] = ["VAMPIR", "KURT_ADAM", "YARASA", "KOYLU", "MUHTAR", "DUKTUR", "FEDAI", "POLIS", "YEDEK_POLIS", "FALCI", "MEDYUM", "BEKCI", "SARHOS", "DEDIKODUCU", "KAYNANA", "TURKUCU", "KELEPCECI", "KAHVECI", "BUYUCU", "AVUKAT", "COBAN", "POSTACI", "BERBER", "AVCI", "KUCUK_ENISTE", "SEVGILI", "KUMARBAZ", "TARIKATCI"];

/** Rol setindeki ilk sorun (yoksa null): oyun bu düzelmeden başlamaz. */
function roleProblem(counts: RoleCounts, players: number): string | null {
  const diff = players - totalRoles(counts);
  if (diff > 0) return `${diff} rol eksik`;
  if (diff < 0) return `${-diff} rol fazla`;
  const first = validateRoleCounts(counts, players)[0];
  return first ? ROLE_SET_ERROR_TEXT[first] : null;
}

const TEAM_LABEL = { KOYLU: "Köylü takımı", VAMPIR: "Vampir takımı", TEK: "Tek başına" } as const;

/** Rolün gece ve gündüz ne yaptığını anlatan pencere. Kapat, boşluğa dokunma ve Esc ile kapanır. */
function RoleDialog({ role, onClose }: { role: RoleId; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  const { label, team } = ROLES[role];
  const { night, day, note } = ROLE_GUIDE[role];
  return (
    <dialog ref={ref} className="role-dialog" aria-label={label} onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
      <div className="role-dialog-body">
        <RoleArt role={role} size={96} />
        <h3 className={team === "VAMPIR" ? "vamp" : ""}>{label}</h3>
        <span className="muted">{TEAM_LABEL[team]}</span>
        <dl>
          <dt>🌙 Gece</dt>
          <dd>{night}</dd>
          <dt>☀️ Gündüz</dt>
          <dd>{day}</dd>
          {note && (
            <>
              <dt>❗ Unutma</dt>
              <dd>{note}</dd>
            </>
          )}
        </dl>
        <button className="btn primary" onClick={() => ref.current?.close()}>
          Kapat
        </button>
      </div>
    </dialog>
  );
}

/** Rol sayıları: kurucu ayarlar. Hiç dokunmadıysa (custom = null) oyuncu sayısına göre öneri geçerlidir. */
function RoleSetup({ count, custom, editable, onChange }: { count: number; custom: RoleCounts | null; editable: boolean; onChange: (c: RoleCounts | null) => void }) {
  const suggestion = defaultRoleCounts(Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, count)));
  // Sunucu cevabı gelmeden yapılan art arda dokunuşlar kaybolmasın: değişiklikler yerel taslakta birikir.
  const [draft, setDraft] = useState<RoleCounts | null>(custom);
  const draftRef = useRef(draft);
  const [openRole, setOpenRole] = useState<RoleId | null>(null); // penceresi açık olan rol
  const change = (next: RoleCounts | null) => {
    draftRef.current = next;
    setDraft(next);
    onChange(next);
  };
  const counts = (editable ? draft : custom) ?? suggestion;
  const step = (role: RoleId, by: number) => {
    const base = draftRef.current ?? suggestion;
    change({ ...base, [role]: Math.max(0, (base[role] ?? 0) + by) });
  };
  const automatic = (editable ? draft : custom) === null;
  const problem = automatic || count < MIN_PLAYERS ? null : roleProblem(counts, count);
  const shown = editable ? ROLE_ORDER : ROLE_ORDER.filter((r) => (counts[r] ?? 0) > 0);

  return (
    <section>
      <h2>
        Roller {!editable && <span className="muted">(oda kurucusu ayarlar)</span>}
      </h2>
      <p className="muted small">Ne yaptığını görmek için role dokun.</p>
      <ul className="role-setup">
        {shown.map((role) => {
          const n = counts[role] ?? 0;
          const by = role === "SEVGILI" ? 2 : 1; // Sevgililer çifttir
          const max = maxRoleCount(role);
          const label = ROLES[role].label;
          return (
            <li key={role} className={n === 0 ? "none" : ""}>
              <button className="role-about" aria-haspopup="dialog" onClick={() => setOpenRole(role)}>
                <RoleArt role={role} size={40} />
                <span className="pname">{label}</span>
              </button>
              {editable && (
                <button className="step" aria-label={`${label} azalt`} disabled={n <= 0} onClick={() => step(role, -by)}>
                  −
                </button>
              )}
              <b className="role-n">{n}</b>
              {editable && (
                <button className="step" aria-label={`${label} artır`} disabled={n >= max} onClick={() => step(role, by)}>
                  +
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {openRole && <RoleDialog role={openRole} onClose={() => setOpenRole(null)} />}
      <p className={`role-total${problem ? " bad" : ""}`} role="status">
        Toplam <b>{totalRoles(counts)}</b> rol / <b>{count}</b> oyuncu{problem ? ` — ${problem}` : ""}
      </p>
      {count >= MIN_PLAYERS && (
        <div className="role-tip">
          <p>
            💡 <b>{count} kişi için önerimiz:</b>{" "}
            {ROLE_ORDER.filter((r) => suggestion[r])
              .map((r) => `${suggestion[r]} ${ROLES[r].label}`)
              .join(", ")}
          </p>
          {editable && !automatic && (
            <button className="btn small-btn" onClick={() => change(null)}>
              Öneriyi uygula
            </button>
          )}
        </div>
      )}
      <p className="muted small">
        Rol çizimleri:{" "}
        <a href="https://game-icons.net" target="_blank" rel="noreferrer">
          game-icons.net
        </a>{" "}
        (Lorc, Delapouite ve diğerleri),{" "}
        <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
          CC BY 3.0
        </a>
        . Anons sesi: Piper TTS,{" "}
        <a href="https://github.com/marytts/dfki-ot-data" target="_blank" rel="noreferrer">
          DFKI Türkçe ses verisi
        </a>{" "}
        (değiştirildi),{" "}
        <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">
          CC BY-NC-SA 4.0
        </a>
      </p>
    </section>
  );
}

const DAY_OPTIONS = [120_000, 180_000, 240_000, 360_000, 480_000, 600_000];
const TURN_OPTIONS = [20_000, 30_000, 45_000, 60_000, 90_000, 120_000, 180_000];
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
