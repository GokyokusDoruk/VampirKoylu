import { useEffect, useState, type ReactNode } from "react";
import { REVEAL_LABELS, ROLES, type RoleId, type ClientMessage, type GameAction, type PhaseView, type PlayerId, type PlayerView, type PublicPlayer } from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { isNarrationUnlocked, onNarrationUnlock, ttsSupported, unlockNarration } from "../narrator.ts";
import { ROLE_INFO, TURN_PROMPT } from "../roleInfo.ts";
import type { RoomState } from "../useRoom.ts";

const GRACE_MS = 2 * 60_000;

interface Props {
  room: RoomState & { send: (m: ClientMessage) => void; clearError: () => void };
  view: PlayerView;
}

export function GameScreen({ room, view }: Props) {
  const game = view.game!;
  const now = useNow(room.clockOffset);
  const act = (action: GameAction) => room.send({ t: "GAME", action });
  const players = view.players;
  const byId = (id: PlayerId) => players.find((p) => p.id === id);
  const avatarOf = (id: PlayerId) => room.avatars[id];
  useWakeLock();

  useEffect(() => {
    if (!room.error) return;
    const t = setTimeout(room.clearError, 4000);
    return () => clearTimeout(t);
  }, [room.error, room.clearError]);

  const phase = game.phase;
  const dark = phase.kind === "NIGHT" || (phase.kind === "SETUP" && phase.step !== "LOOK_ROLE" && phase.step !== "WAKE");

  return (
    <main className={`screen game ${dark ? "night" : "day"}`}>
      {room.conn !== "open" && <div className="banner warn">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {view.me.isNarrator && <NarratorBar />}
      {!game.me.alive && phase.kind !== "GAME_OVER" && (
        <div className="banner dead">Öldün. Artık oy veremezsin; talimatlara uyman gerekmiyor, sessizce izle.</div>
      )}

      <PhaseBody
        phase={phase}
        view={view}
        now={now}
        act={act}
        byId={byId}
        avatarOf={avatarOf}
        onPlayAgain={() => room.send({ t: "PLAY_AGAIN" })}
        onKick={(id) => room.send({ t: "KICK", playerId: id })}
      />

      {room.error && (
        <p className="toast" role="alert">
          {room.error}
        </p>
      )}
    </main>
  );
}

interface BodyProps {
  phase: PhaseView;
  view: PlayerView;
  now: number;
  act: (a: GameAction) => void;
  byId: (id: PlayerId) => PublicPlayer | undefined;
  avatarOf: (id: PlayerId) => string | null | undefined;
  onPlayAgain: () => void;
  onKick: (id: PlayerId) => void;
}

function PhaseBody({ phase, view, now, act, byId, avatarOf, onPlayAgain, onKick }: BodyProps) {
  const game = view.game!;
  const name = (id: PlayerId) => byId(id)?.name ?? "?";
  const left = "endsAt" in phase && phase.endsAt !== null ? phase.endsAt - now : null;

  switch (phase.kind) {
    case "SETUP": {
      if (phase.step === "LOOK_ROLE") {
        return (
          <Center>
            <h1 className="title">Rolüne bak</h1>
            <RoleCard role={game.me.role} />
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? "Diğerleri bekleniyor…" : "Gördüm"}
            </button>
          </Center>
        );
      }
      if ((phase.step === "VAMPIRES_LOOK" || phase.step === "LOVERS_LOOK") && phase.reveal) {
        return (
          <Center>
            <h1 className="title">{phase.step === "VAMPIRES_LOOK" ? "Diğer vampirler" : "Sevgilin"}</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
            {phase.reveal.length === 0 && <p className="muted">Bu oyunda tek vampir sensin.</p>}
            <Countdown ms={left} />
          </Center>
        );
      }
      if (phase.step === "WAKE") return <Center><h1 className="title">Gözlerini aç</h1></Center>;
      return <EyesClosed />;
    }

    case "DAY":
      if (phase.stage === "INTRO") {
        return (
          <Center>
            <h1 className="title big-title">GÜNDÜZ BAŞLADI</h1>
          </Center>
        );
      }
      return (
        <>
          <header className="phase-head">
            <span className="label">GÜNDÜZ {game.round}</span>
            <Countdown ms={left} big />
          </header>
          {phase.drunk && <div className="banner warn">Sarhoşsun! Bugün oy kullanamazsın.</div>}
          <p className="muted center-text">Tartışın. Oylama bir sonraki sürümde gelecek.</p>
          <PlayerGrid view={view} now={now} avatarOf={avatarOf} onKick={onKick} />
          {!game.me.alive || game.allRoles ? null : <HoldHint />}
        </>
      );

    case "NIGHT": {
      const mt = phase.myTurn;
      if (!mt) return <EyesClosed label={game.me.alive ? undefined : `Gece · ${ROLES_TURN[phase.turn]} sırası`} />;
      return (
        <>
          <header className="phase-head">
            <span className="label">GECE · {ROLES_TURN[phase.turn]}</span>
            <Countdown ms={left} big />
          </header>
          <h1 className="title">{TURN_PROMPT[phase.turn]}</h1>
          <ul className="pick-grid">
            {mt.options.map((id) => {
              const allies = mt.allyPicks ? Object.entries(mt.allyPicks).filter(([, t]) => t === id).map(([v]) => name(v)) : [];
              const locked = phase.turn !== "VAMPIR" && mt.myPick !== null;
              return (
                <li key={id}>
                  <button
                    className={`pick${mt.myPick === id ? " on" : ""}`}
                    disabled={locked}
                    onClick={() => act({ type: "NIGHT_PICK", target: id })}
                  >
                    <Avatar name={name(id)} src={avatarOf(id)} size={60} />
                    <span>{name(id)}</span>
                    {allies.length > 0 && <small className="ally">{allies.join(", ")}</small>}
                  </button>
                </li>
              );
            })}
          </ul>
          {mt.result?.kind === "SEER" && (
            <div className={`result ${mt.result.result === "VAMPIR" ? "bad" : "good"}`}>
              {name(mt.result.target)}: <b>{mt.result.result === "VAMPIR" ? "VAMPİR" : "KÖYLÜ"}</b>
            </div>
          )}
          {mt.result?.kind === "WATCH" && (
            <div className="result">
              {mt.result.seen ? (
                <>
                  Bu gece {name(mt.result.target)} kişisine <b>{name(mt.result.seen)}</b> geldi.
                </>
              ) : (
                <>Bu gece {name(mt.result.target)} kişisine kimse gelmedi.</>
              )}
            </div>
          )}
          {mt.myPick && phase.turn !== "VAMPIR" && !mt.result && <p className="muted center-text">Seçimin alındı. Gözlerini kapatmaya hazırlan.</p>}
          {phase.turn === "VAMPIR" && <p className="muted center-text">Süre bitene kadar seçimini değiştirebilirsin.</p>}
        </>
      );
    }

    case "DAWN":
      return (
        <Center>
          <h1 className="title">Sabah oldu</h1>
          {phase.doctorSaved && <div className="big-banner good">DOKTOR KURTARDI</div>}
          {phase.nobodyDied && <p className="lead">Bu gece kimse ölmedi.</p>}
          {!phase.doctorSaved && !phase.nobodyDied && <p className="lead">Bu gece biri öldü…</p>}
        </Center>
      );

    case "DEATH_CHAIN": {
      const r = phase.revealing;
      if (!r) return <Center><p className="muted pulse">…</p></Center>;
      return (
        <Center>
          <Avatar name={name(r.playerId)} src={avatarOf(r.playerId)} size={140} />
          <h1 className="title">{name(r.playerId)}</h1>
          <p className="lead">{r.heartbreak ? "üzüntüden öldü" : "öldü"}</p>
          <div className={`big-banner ${r.category === "VAMPIR" ? "bad" : ""}`}>{REVEAL_LABELS[r.category]}</div>
        </Center>
      );
    }

    case "GAME_OVER": {
      const res = phase.result;
      const title = { KOYLU: "Köylüler kazandı!", VAMPIR: "Vampirler kazandı!", SEVGILILER: "Sevgililer kazandı!", BERABERE: "Kimse kazanamadı" }[res.winner];
      const won = res.winners.includes(view.me.id);
      return (
        <>
          <Center>
            <h1 className="title big-title">{title}</h1>
            <p className="lead">{won ? "Kazandın 🎉" : "Kaybettin"}</p>
          </Center>
          <section>
            <h2>Roller</h2>
            <ul className="players">
              {view.players.map((p) => {
                const role = game.allRoles?.[p.id];
                return (
                  <li key={p.id}>
                    <Avatar name={p.name} src={avatarOf(p.id)} size={44} dim={p.alive === false} />
                    <span className="pname">{p.name}</span>
                    <span className={role === "VAMPIR" ? "tagx bad" : "tagx"}>{role ? ROLES[role].label : "—"}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          {view.me.isHost ? (
            <button className="btn primary big" onClick={onPlayAgain}>
              Yeni oyun (lobiye dön)
            </button>
          ) : (
            <p className="muted center-text">Oda kurucusunun yeni oyunu açması bekleniyor…</p>
          )}
        </>
      );
    }

    case "HUNTER_AIM":
    case "VOTE_REVEAL":
      return <Center><p className="muted">Bu bölüm bir sonraki sürümde.</p></Center>;
  }
}

const ROLES_TURN = { VAMPIR: "Vampirler", DUKTUR: "Duktur", POLIS: "Polis", SARHOS: "Sarhoş", BEKCI: "Bekçi" } as const;

function Center({ children }: { children: ReactNode }) {
  return <div className="center-col">{children}</div>;
}

function EyesClosed({ label }: { label?: string | undefined }) {
  return (
    <div className="eyes-closed">
      <div className="moon" aria-hidden="true" />
      <p>{label ?? "Gözlerini kapat"}</p>
    </div>
  );
}

function PeopleRow({ ids, name, avatarOf }: { ids: PlayerId[]; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  return (
    <ul className="people-row">
      {ids.map((id) => (
        <li key={id}>
          <Avatar name={name(id)} src={avatarOf(id)} size={88} />
          <span>{name(id)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Basılı tutunca rolü gösteren kart (yanındakiler görmesin). */
export function RoleCard({ role }: { role: RoleId }) {
  const [open, setOpen] = useState(false);
  const meta = ROLES[role];
  return (
    <button
      className={`role-card${open ? " open" : ""}${meta.team === "VAMPIR" ? " vamp" : ""}`}
      onPointerDown={() => setOpen(true)}
      onPointerUp={() => setOpen(false)}
      onPointerLeave={() => setOpen(false)}
      onPointerCancel={() => setOpen(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {open ? (
        <>
          <span className="role-name">{meta.label}</span>
          <span className="role-desc">{ROLE_INFO[role]}</span>
        </>
      ) : (
        <span className="role-hidden">Görmek için basılı tut</span>
      )}
    </button>
  );
}

function HoldHint() {
  return <p className="muted center-text small">Rolün gündüz gizli kalır; kimse telefonunu kanıt olarak gösteremez.</p>;
}

function PlayerGrid({ view, now, avatarOf, onKick }: { view: PlayerView; now: number; avatarOf: (id: PlayerId) => string | null | undefined; onKick: (id: PlayerId) => void }) {
  return (
    <ul className="players">
      {view.players.map((p) => {
        const off = p.disconnectedSince ? now - p.disconnectedSince : 0;
        return (
          <li key={p.id} className={p.alive === false ? "dead-row" : ""}>
            <Avatar name={p.name} src={avatarOf(p.id)} size={44} dim={p.alive === false || !p.connected} />
            <span className="pname">{p.name}</span>
            {p.revealed && <span className={`tagx ${p.revealed === "VAMPIR" ? "bad" : ""}`}>{REVEAL_LABELS[p.revealed]}</span>}
            {!p.connected && p.alive !== false && <span className={`status${off >= GRACE_MS ? " late" : ""}`}>koptu</span>}
            {view.me.isHost && !p.connected && p.alive !== false && off >= GRACE_MS && (
              <button className="btn small-btn" onClick={() => onKick(p.id)}>
                Oyundan çıkar
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function Countdown({ ms, big = false }: { ms: number | null; big?: boolean }) {
  if (ms === null) return null;
  const s = Math.max(0, Math.ceil(ms / 1000));
  const text = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : String(s);
  return <span className={`countdown${big ? " big" : ""}${s <= 10 ? " urgent" : ""}`}>{text}</span>;
}

function NarratorBar() {
  const [on, setOn] = useState(isNarrationUnlocked());
  useEffect(() => onNarrationUnlock(setOn), []);
  if (!ttsSupported()) return <div className="banner warn">Bu tarayıcı sesli anonsu desteklemiyor.</div>;
  if (on) return <div className="banner narrator">🔊 Anlatıcı sensin — telefonunun sesini aç, ekranı kapatma.</div>;
  return (
    <button className="banner narrator btn-like" onClick={unlockNarration}>
      🔇 Anlatıcı sesi kapalı — açmak için dokun
    </button>
  );
}

function useNow(offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), 250);
    return () => clearInterval(id);
  }, [offset]);
  return now;
}

/** Oyun boyunca ekranı açık tut (docs/01 §8): kilitlenen telefon bağlantıyı koparır. */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        if ("wakeLock" in navigator && document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen");
      } catch {
        /* desteklenmiyor veya reddedildi */
      }
    };
    void request();
    const onVis = () => void request();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release();
    };
  }, []);
}
