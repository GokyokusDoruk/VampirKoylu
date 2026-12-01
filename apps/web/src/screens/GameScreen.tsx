import { useEffect, useRef, useState, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { MUSIC_CUES, REVEAL_LABELS, ROLES, type RevealCategory, type RevealFrame, type RoleId, type ClientMessage, type GameAction, type PhaseView, type PlayerId, type PlayerView, type PublicPlayer } from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { music } from "../music.ts";
import { say, isNarrationUnlocked, onNarrationUnlock, ttsSupported, unlockNarration } from "../narrator.ts";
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
  // Ölüler telefonlarını kapatabilir; anlatıcı telefon ise her zaman açık kalmalı.
  useWakeLock(game.me.alive || view.me.isNarrator);
  useNarratorMusic(view, room.clockOffset);
  useNarratorFrames(view);

  useEffect(() => {
    if (!room.error) return;
    const t = setTimeout(room.clearError, 4000);
    return () => clearTimeout(t);
  }, [room.error, room.clearError]);

  const phase = game.phase;
  const dark = phase.kind === "NIGHT" || (phase.kind === "SETUP" && phase.step !== "LOOK_ROLE" && phase.step !== "WAKE");

  const hold = useHoldToReveal();

  if (hold.open) {
    return (
      <main className="screen center role-only" {...hold.handlers}>
        <div className={`role-only-name${ROLES[game.me.role].team === "VAMPIR" ? " vamp" : ""}`}>{ROLES[game.me.role].label}</div>
        <p className="role-only-desc">{ROLE_INFO[game.me.role]}</p>
      </main>
    );
  }

  return (
    <main className={`screen game ${dark ? "night" : "day"}`} {...hold.handlers}>
      {room.conn !== "open" && <div className="banner warn">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {view.me.isNarrator && <NarratorBar />}
      {!game.me.alive && phase.kind !== "GAME_OVER" && (
        <div className="banner dead">
          {view.me.isNarrator
            ? "Öldün. Anlatıcı sensin: anonslar ve müzik bu telefondan çaldığı için telefonunu açık tut."
            : "Öldün. Artık oy veremezsin; istersen telefonunu kapatabilirsin."}
        </div>
      )}

      <div className="phase-fade" key={phaseKey(phase)}>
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
      </div>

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
            <h1 className="title">{phase.step === "VAMPIRES_LOOK" ? "Diğer vampirlerle tanış" : "Sevgilinle tanış"}</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
            {phase.reveal.length === 0 && <p className="muted">Bu oyunda tek vampir sensin.</p>}
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? "Diğerleri bekleniyor…" : "Gördüm"}
            </button>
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
          <DayVoting phase={phase} view={view} now={now} act={act} avatarOf={avatarOf} onKick={onKick} />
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
              // Onaylı turlarda onaya kadar değiştirilebilir; Sarhoş / Bekçi'de ilk dokunuş kesindir.
              const locked = mt.needsConfirm ? mt.confirmed : mt.myPick !== null;
              const alliesDone = allies.filter((n) => mt.alliesConfirmed.some((v) => name(v) === n));
              return (
                <li key={id}>
                  <button
                    className={`pick${mt.myPick === id ? " on" : ""}`}
                    disabled={locked}
                    onClick={() => act({ type: "NIGHT_PICK", target: id })}
                  >
                    <Avatar name={name(id)} src={avatarOf(id)} size={60} />
                    <span>{name(id)}</span>
                    {allies.length > 0 && (
                      <small className="ally">
                        {allies.map((n) => (alliesDone.includes(n) ? `${n} ✓` : n)).join(", ")}
                      </small>
                    )}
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
          {mt.needsConfirm && !mt.confirmed && (
            <button className="btn primary big sticky-bottom" disabled={!mt.myPick} onClick={() => act({ type: "NIGHT_CONFIRM" })}>
              {mt.myPick ? `${name(mt.myPick)} — Onayla` : "Birini seç, sonra onayla"}
            </button>
          )}
          {mt.needsConfirm && !mt.confirmed && (
            <p className="muted center-text">
              {phase.turn === "VAMPIR"
                ? "Onaylayana kadar değiştirebilirsin. Tüm vampirler onaylayınca tur erken biter."
                : phase.turn === "DUKTUR"
                  ? "Onaylamazsan bu gece kimseyi korumamış olursun."
                  : "Onaylamazsan sorgu yapılmamış sayılır."}
            </p>
          )}
          {mt.confirmed && !mt.result && <p className="muted center-text">Onaylandı. Gözlerini kapatmaya hazırlan.</p>}
          {!mt.needsConfirm && mt.myPick && !mt.result && <p className="muted center-text">Seçimin alındı. Gözlerini kapatmaya hazırlan.</p>}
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
      const rv = phase.revenge;
      if (rv && rv.amEniste) {
        return (
          <>
            <header className="phase-head">
              <span className="label">KÜÇÜK ENİŞTE</span>
              <Countdown ms={left} big />
            </header>
            <h1 className="title">Sinirlendin! Kimi yanında götüreceksin?</h1>
            <p className="muted center-text">Süre biterse kimseyi götüremezsin. Duktur'un koruması işe yaramaz.</p>
            <ul className="pick-grid">
              {rv.options.map((id) => (
                <li key={id}>
                  <button className="pick" onClick={() => act({ type: "REVENGE_PICK", target: id })}>
                    <Avatar name={name(id)} src={avatarOf(id)} size={60} />
                    <span>{name(id)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        );
      }
      if (rv) {
        return (
          <Center>
            <div className="big-banner bad">KÜÇÜK ENİŞTE SİNİRLENDİ!</div>
            <Avatar name={name(rv.enisteId)} src={avatarOf(rv.enisteId)} size={110} />
            <h1 className="title">{name(rv.enisteId)}</h1>
            <p className="lead">birini yanında götürecek…</p>
            <Countdown ms={left} big />
          </Center>
        );
      }
      return <RevealFrameView frame={phase.frame} name={name} avatarOf={avatarOf} />;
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
      return <HunterAim phase={phase} view={view} left={left} act={act} name={name} avatarOf={avatarOf} />;

    case "VOTE_REVEAL": {
      const r = phase.result;
      if (r.kind === "ELIMINATED" && phase.stage === "SUSPENSE") {
        return (
          <Center>
            <p className="lead">Köy kararını verdi…</p>
            <Avatar name={name(r.target)} src={avatarOf(r.target)} size={150} />
            <h1 className="title big-title">{name(r.target)}</h1>
            {Object.keys(r.counts).length > 0 && <p className="muted">{r.counts[r.target]} oy</p>}
          </Center>
        );
      }
      return (
        <Center>
          <h1 className="title">{r.kind === "TIE" ? "Oylar eşit" : r.kind === "NO_VOTES" ? "Kimse oy vermedi" : "Karar verildi"}</h1>
          <p className="lead">Bugün kimse ölmedi.</p>
          {r.kind === "TIE" && Object.keys(r.counts).length > 0 && (
            <ul className="tally">
              {Object.entries(r.counts)
                .sort((a, b) => b[1] - a[1])
                .map(([id, n]) => (
                  <li key={id}>
                    {name(id)} <b>{n}</b>
                  </li>
                ))}
            </ul>
          )}
        </Center>
      );
    }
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
function useWakeLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    // Mobil uygulamada yerel eklenti; tarayıcıda Screen Wake Lock API.
    if (Capacitor.isNativePlatform()) {
      void KeepAwake.keepAwake().catch(() => undefined);
      return () => void KeepAwake.allowSleep().catch(() => undefined);
    }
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
  }, [enabled]);
}

type DayPhase = Extract<PhaseView, { kind: "DAY" }>;

function DayVoting({ phase, view, now, act, avatarOf, onKick }: { phase: DayPhase; view: PlayerView; now: number; act: (a: GameAction) => void; avatarOf: (id: PlayerId) => string | null | undefined; onKick: (id: PlayerId) => void }) {
  const [selected, setSelected] = useState<PlayerId | null>(null);
  const [confirmFire, setConfirmFire] = useState(false);
  const me = view.me.id;
  const name = (id: PlayerId) => view.players.find((p) => p.id === id)?.name ?? "?";
  const votes = phase.votes;
  const votersFor = (id: PlayerId) => (votes ? Object.entries(votes).filter(([, t]) => t === id).map(([v]) => name(v)) : []);

  return (
    <>
      {phase.drunk && <div className="banner warn">Sarhoşsun! Bugün oy kullanamazsın.</div>}
      {phase.lastCall && phase.canVote && <div className="banner last-call">SON 10 SANİYE — oyunu ver!</div>}

      {phase.canFire && (
        <button
          className={`btn fire${confirmFire ? " armed" : ""}`}
          onClick={() => {
            if (!confirmFire) return setConfirmFire(true);
            setConfirmFire(false);
            act({ type: "HUNTER_FIRE" });
          }}
          onBlur={() => setConfirmFire(false)}
        >
          {confirmFire ? "Emin misin? Dokun ve ATEŞ ET" : "🔫 Ateş et (tek mermi)"}
        </button>
      )}

      <p className="muted center-text">
        {phase.myVote ? `Oyun: ${name(phase.myVote)}` : phase.canVote ? "Tartışma başlasın! Oyunu ver." : "Tartışma başlasın!"}{" "}
        <b>({phase.votedCount}/{phase.eligibleCount} oy)</b>
      </p>

      {phase.myVote && (
        <button className="btn" onClick={() => act({ type: "DAY_UNVOTE" })}>
          Oyumu değiştir
        </button>
      )}

      <ul className="players vote-list">
        {view.players.filter((p) => p.id !== me).map((p) => {
          const dead = p.alive === false;
          const off = p.disconnectedSince ? now - p.disconnectedSince : 0;
          const canPick = phase.canVote && !dead && p.id !== me;
          const voters = votersFor(p.id);
          return (
            <li key={p.id} className={`${dead ? "dead-row" : ""}${selected === p.id ? " selected" : ""}${phase.myVote === p.id ? " voted" : ""}`}>
              <button className="row-btn" disabled={!canPick} onClick={() => setSelected(p.id)}>
                <Avatar name={p.name} src={avatarOf(p.id)} size={44} dim={dead || !p.connected} />
                <span className="pname">
                  {p.name}
                  {voters.length > 0 && <small className="voters">← {voters.join(", ")}</small>}
                </span>
                {p.revealed && <span className={`tagx ${p.revealed === "VAMPIR" ? "bad" : ""}`}>{REVEAL_LABELS[p.revealed]}</span>}
                {!p.connected && !dead && <span className={`status${off >= GRACE_MS ? " late" : ""}`}>koptu</span>}
              </button>
              {view.me.isHost && !p.connected && !dead && off >= GRACE_MS && (
                <button className="btn small-btn" onClick={() => onKick(p.id)}>
                  Oyundan çıkar
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {phase.canVote && (
        <button
          className="btn primary big sticky-bottom"
          disabled={!selected}
          onClick={() => {
            if (selected) act({ type: "DAY_VOTE", target: selected });
            setSelected(null);
          }}
        >
          {selected ? `${name(selected)} için oy ver` : "Bir oyuncu seç"}
        </button>
      )}
    </>
  );
}

function HunterAim({ phase, view, left, act, name, avatarOf }: { phase: Extract<PhaseView, { kind: "HUNTER_AIM" }>; view: PlayerView; left: number | null; act: (a: GameAction) => void; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  if (!phase.amHunter) {
    return (
      <Center>
        <div className="big-banner bad">AVCI NİŞAN ALIYOR</div>
        <Avatar name={name(phase.hunterId)} src={avatarOf(phase.hunterId)} size={110} />
        <h1 className="title">{name(phase.hunterId)}</h1>
        <p className="muted">Tartışma durdu.</p>
        <Countdown ms={left} big />
      </Center>
    );
  }
  const targets = view.players.filter((p) => p.alive !== false && p.id !== view.me.id);
  return (
    <>
      <header className="phase-head">
        <span className="label">NİŞAN AL</span>
        <Countdown ms={left} big />
      </header>
      <p className="muted center-text">Vampiri vurursan yaşarsın; köylüyü vurursan ikiniz de ölürsünüz. Süre biterse mermin sende kalır.</p>
      <ul className="pick-grid">
        {targets.map((p) => (
          <li key={p.id}>
            <button className="pick" onClick={() => act({ type: "HUNTER_TARGET", target: p.id })}>
              <Avatar name={p.name} src={avatarOf(p.id)} size={60} />
              <span>{p.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Anlatıcı telefonda, sunucunun istediği müziği çalar (yeniden bağlanınca aynı parçaya döner). */
function useNarratorMusic(view: PlayerView, clockOffset: number) {
  const m = view.me.isNarrator ? view.music : null;
  const narrator = view.me.isNarrator;
  useEffect(() => {
    if (narrator) music.preload(MUSIC_CUES);
  }, [narrator]);
  const key2 = m ? `${m.bed?.cue}|${m.bed?.since}|${m.fx?.cue}|${m.fx?.since}` : "";
  useEffect(() => {
    music.apply(m, Date.now() + clockOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca parça değişince
  }, [key2]);
  useEffect(() => () => music.stop(), []);
}

/** Faz değişince içerik yumuşakça belirsin (aynı faz içindeki güncellemelerde değil). */
function phaseKey(p: PhaseView): string {
  switch (p.kind) {
    case "SETUP":
      return `S:${p.step}`;
    case "DAY":
      return `D:${p.stage}`;
    case "NIGHT":
      return `N:${p.turn}:${p.myTurn ? "me" : "x"}`;
    case "VOTE_REVEAL":
      return `V:${p.stage}`;
    case "DEATH_CHAIN":
      return `C:${JSON.stringify(p.frame)}`;
    default:
      return p.kind;
  }
}

/** "X KÖYLÜYDÜ" gibi ekleri doğru yazılmış rol cümlesi. */
export const ROLE_WAS: Record<RevealCategory, string> = {
  VAMPIR: "VAMPİRDİ",
  KOYLU: "KÖYLÜYDÜ",
  SEVGILI: "SEVGİLİYDİ",
  KUCUK_ENISTE: "KÜÇÜK ENİŞTEYDİ",
};

const joinNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}`);

/** Ölüm açıklamasının bir sahnesi (herkesin ekranında aynı). */
function RevealFrameView({ frame, name, avatarOf }: { frame: RevealFrame | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  if (!frame) return <Center><p className="muted pulse">…</p></Center>;
  switch (frame.kind) {
    case "VICTIM":
      return (
        <Center>
          <p className="label-lg">ÖLDÜRÜLEN OYUNCU</p>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={150} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
        </Center>
      );
    case "DOTS":
      return (
        <Center>
          <p className="dots" aria-label="bekleniyor">
            <span>.</span><span>.</span><span>.</span>
          </p>
        </Center>
      );
    case "ROLE":
      return (
        <Center>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={110} />
          <h1 className="title">{name(frame.playerId)}</h1>
          <div className={`big-banner ${frame.category === "VAMPIR" ? "bad" : ""}`}>{ROLE_WAS[frame.category]}</div>
        </Center>
      );
    case "LOVER":
      return (
        <Center>
          <p className="label-lg">SEVGİLİSİ DE</p>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={130} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
        </Center>
      );
    case "REVENGE":
      return null; // REVENGE ayrı çizilir (geri sayım + seçim)
    case "NO_REVENGE":
      return (
        <Center>
          <h1 className="title">Küçük Enişte</h1>
          <p className="lead">kimseyi yanında götürmedi.</p>
        </Center>
      );
    case "ENISTE_TAKES":
      return (
        <Center>
          <div className="big-banner bad">KÜÇÜK ENİŞTE YANINDA</div>
        </Center>
      );
    case "TOOK":
      return (
        <Center>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={130} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          <p className="label-lg">GÖTÜRDÜ</p>
        </Center>
      );
    case "FAREWELL":
      return (
        <Center>
          <p className="label-lg">{frame.playerIds.length > 1 ? "OYUNA VEDA ETTİLER" : "OYUNA VEDA ETTİ"}</p>
          <ul className="people-row">
            {frame.playerIds.map((id) => (
              <li key={id}>
                <Avatar name={name(id)} src={avatarOf(id)} size={80} dim />
                <span>{name(id)}</span>
              </li>
            ))}
          </ul>
        </Center>
      );
    case "VAMPIRES_LEFT":
      return (
        <Center>
          <p className="label-lg">YAŞAYAN VAMPİR SAYISI</p>
          <div className="vampire-count">{frame.count}</div>
        </Center>
      );
  }
}

/** Anlatıcı telefonun bu sahnede okuyacağı cümle. */
export function frameSpeech(frame: RevealFrame, name: (id: PlayerId) => string): string | null {
  switch (frame.kind) {
    case "VICTIM":
      return `Öldürülen oyuncu: ${name(frame.playerId)}.`;
    case "DOTS":
      return null;
    case "ROLE":
      return `${name(frame.playerId)}, ${ROLE_WAS[frame.category].toLocaleLowerCase("tr")}.`;
    case "LOVER":
      return `Sevgilisi de, ${name(frame.playerId)}.`;
    case "REVENGE":
      return `Küçük Enişte sinirlendi! On saniyesi var.`;
    case "NO_REVENGE":
      return "Küçük Enişte kimseyi yanında götürmedi.";
    case "ENISTE_TAKES":
      return "Küçük Enişte yanında…";
    case "TOOK":
      return `${name(frame.playerId)} götürdü.`;
    case "FAREWELL":
      return `Oyuna veda ${frame.playerIds.length > 1 ? "ettiler" : "etti"}: ${joinNames(frame.playerIds.map(name))}.`;
    case "VAMPIRES_LEFT":
      return `Yaşayan vampir sayısı: ${frame.count}.`;
  }
}

/** Anlatıcı telefon, ölüm açıklamasının her sahnesini sesli okur (isimlerle). */
function useNarratorFrames(view: PlayerView) {
  const phase = view.game?.phase;
  const frame = view.me.isNarrator && phase?.kind === "DEATH_CHAIN" ? phase.frame : null;
  const key = frame && phase && "endsAt" in phase ? `${JSON.stringify(frame)}|${phase.endsAt}` : "";
  useEffect(() => {
    if (!frame) return;
    const text = frameSpeech(frame, (id) => view.players.find((p) => p.id === id)?.name ?? "");
    if (text) say(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca sahne değişince
  }, [key]);
}

/**
 * Ekranda boş bir yere basılı tutunca (düğme, seçim kartı vb. dışında) yalnızca oyuncunun rolü görünür;
 * parmak kalkınca ekran geri gelir.
 */
function useHoldToReveal() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setOpen(false);
  };
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest("button, a, input, select, textarea, label")) return;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setOpen(true), 450);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
  return { open, handlers };
}
