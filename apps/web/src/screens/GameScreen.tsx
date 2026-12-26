import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { MAX_LETTER_LENGTH, MUSIC_CUES, NARRATION_TEXT, REVEAL_LABELS, ROLES, ghostHeat, isEvil, SKIP_VOTE, type GhostColor, type InfoNote, type VoteVerdict, type NightTurnKind, type RevealCategory, type RevealFrame, type RoleId, type ClientMessage, type GameAction, type PhaseView, type PlayerId, type PlayerView, type PoliceDuty, type PublicPlayer, type SeerResult, type ShavedRole } from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { Center } from "../Fit.tsx";
import { RoleArt } from "../RoleArt.tsx";
import { Snake } from "../Snake.tsx";
import { BigFace, Mystery } from "../Mystery.tsx";
import { music } from "../music.ts";
import { isNarrationUnlocked, narrationFailed, onNarrationUnlock, ttsSupported, unlockNarration } from "../narrator.ts";
import { ROLE_INFO, TURN_PROMPT } from "../roleInfo.ts";
import type { RoomState } from "../useRoom.ts";

const GRACE_MS = 2 * 60_000;

/** Bu telefonda adı yeşil yazılacaklar: tarikat üyesine üyeler (kendisi dahil), Tarikatçı'ya tarikatı. Başkasında boş. */
const CultContext = createContext<readonly PlayerId[]>([]);

/** Berber'in tıraş edip rolünü öğrendikleri: yalnızca onun ekranında adın altında yazar. */
const ShavedContext = createContext<Readonly<Record<PlayerId, ShavedRole>>>({});

/** Polis'in sorguladıklarının son sonucu: yalnızca onun ekranında adın altında yazar. */
const SeenContext = createContext<Readonly<Record<PlayerId, SeerResult>>>({});

const TEAM_TEXT: Record<SeerResult, string> = { VAMPIR: "Vampir takımı", KOYLU: "Köylü takımı" };
const shavedLabel = (role: ShavedRole) => (role === "VAMPIR_TAKIMI" ? TEAM_TEXT.VAMPIR : ROLES[role].label);

/** Polis'in sonucu neden yanlış olabilir; yalnızca o rol oyundaysa yazar. */
function seerDoubt(result: SeerResult, { wolf, curse }: { wolf: boolean; curse: boolean }): string | null {
  if (result === "VAMPIR") return curse ? `Büyülenmiş ${wolf ? "Kurt Adam veya köylü" : "köylü"} de olabilir.` : null;
  const maybe = [wolf && "Kurt Adam", curse && "büyülenmiş vampir"].filter(Boolean).join(" veya ");
  return maybe ? `${maybe[0]!.toLocaleUpperCase("tr")}${maybe.slice(1)} de olabilir.` : null;
}

function PName({ id, children }: { id: PlayerId; children: ReactNode }) {
  const shaved = useContext(ShavedContext)[id];
  const seen = useContext(SeenContext)[id];
  return (
    <span className={useContext(CultContext).includes(id) ? "cult-name" : undefined}>
      {children}
      {shaved && <small className="shaved">✂️ {shavedLabel(shaved)}</small>}
      {seen && <small className={`seen ${seen === "VAMPIR" ? "bad" : "good"}`}>👮 {TEAM_TEXT[seen]}</small>}
    </span>
  );
}

interface Props {
  room: RoomState & { send: (m: ClientMessage) => void; clearError: () => void };
  view: PlayerView;
  onLeave: () => void;
}

export function GameScreen({ room, view, onLeave }: Props) {
  const game = view.game!;
  const now = useNow(room.clockOffset);
  const act = (action: GameAction) => room.send({ t: "GAME", action });
  const players = view.players;
  const byId = (id: PlayerId) => players.find((p) => p.id === id);
  const avatarOf = (id: PlayerId) => room.avatars[id];
  // Ölüler telefonlarını kapatabilir; anlatıcı telefon ise her zaman açık kalmalı.
  useWakeLock(game.me.alive || view.me.isNarrator);
  useNarratorMusic(view, room.clockOffset, room.conn);

  useEffect(() => {
    if (!room.error) return;
    const t = setTimeout(room.clearError, 4000);
    return () => clearTimeout(t);
  }, [room.error, room.clearError]);

  const phase = game.phase;
  const dark = phase.kind === "NIGHT" || phase.kind === "NIGHT_CHAOS" || (phase.kind === "SETUP" && phase.step !== "LOOK_ROLE" && phase.step !== "WAKE");

  const hold = useHoldToReveal();
  const [snakeOpen, setSnakeOpen] = useState(false);

  if (hold.open) {
    return (
      <main className="screen center role-only" {...hold.handlers}>
        <Center>
        <div><RoleArt role={game.me.role} size={150} /></div>
        <div className={`role-only-name${ROLES[game.me.role].team === "VAMPIR" ? " vamp" : ""}`}>{ROLES[game.me.role].label}</div>
        <p className="role-only-desc">{ROLE_INFO[game.me.role]}</p>
        {game.me.gamble && <p className="role-only-note">🎲 Doğru tahminin: {game.me.gamble.hits} / {game.me.gamble.need}</p>}
        {game.me.cult && <p className="role-only-note">🕯️ Tarikatında {game.me.cult.members.length} kişi var, {game.me.cult.left} kişi kaldı</p>}
        {game.me.cultMates.length > 0 && <p className="role-only-note cult-name">🕯️ Tarikattasın</p>}
        {game.me.note && <p className="role-only-note">{noteText(game.me.note, (id) => byId(id)?.name ?? "?")}</p>}
        {game.me.role === "SEVGILI" &&
          game.me.knownAllies.map((id) => <PartnerLine key={id} name={byId(id)?.name ?? "?"} avatar={avatarOf(id)} />)}
        </Center>
      </main>
    );
  }

  if (view.paused && !view.me.isHost) {
    const host = players.find((p) => p.isHost);
    return (
      <main className={`screen game ${dark ? "night" : "day"}`}>
        <Center>
          <p className="label-lg">OYUN DURDU</p>
          <Avatar name={host?.name ?? "?"} src={host && avatarOf(host.id)} size={120} dim />
          <h1 className="title">Oda kurucusu {host?.name} çıktı</h1>
          <p className="lead pulse">Geri dönmesi bekleniyor…</p>
          <p className="muted">Döndüğünde oyun kaldığı saniyeden devam eder.</p>
        </Center>
      </main>
    );
  }

  return (
    <main className={`screen game ${dark ? "night" : "day"}`} {...hold.handlers}>
      {room.conn !== "open" && <div className="banner warn">Bağlantı koptu, yeniden bağlanılıyor…</div>}
      {view.me.isNarrator && <NarratorBar />}
      {/* Çoban seçimini yapana kadar ölmüş sayılmaz. */}
      {!game.me.alive && phase.kind !== "GAME_OVER" && !(phase.kind === "DEATH_CHAIN" && phase.shepherd?.amCoban) && (
        <div className="banner dead">
          <div className="dead-title">☠ VEFAT ETTİN</div>
          {view.me.isNarrator
            ? "Anlatıcı sensin: anonslar ve müzik bu telefondan çaldığı için telefonunu açık tut."
            : "Artık oy veremezsin ama gündüzleri isimleri boyayıp ipucu verebilirsin."}
          <div className="dead-actions">
            <button className="btn small-btn" onClick={() => setSnakeOpen(true)}>🐍 Yılan oyna</button>
            {view.snakeBest && <span className="muted">En yüksek: {view.snakeBest.name} — {view.snakeBest.score}</span>}
          </div>
        </div>
      )}
      {snakeOpen && !game.me.alive && (
        <Snake best={view.snakeBest} onScore={(score) => score > 0 && room.send({ t: "SNAKE_SCORE", score })} onClose={() => setSnakeOpen(false)} />
      )}

      <div className="phase-fade" key={phaseKey(phase)}>
      <ShavedContext value={game.me.shaved}>
      <SeenContext value={game.me.seen}>
      <CultContext value={game.me.cult?.members ?? game.me.cultMates}>
      <PhaseBody
        phase={phase}
        view={view}
        now={now}
        act={act}
        byId={byId}
        avatarOf={avatarOf}
        onLeave={() => {
          room.send({ t: "LEAVE" });
          onLeave();
        }}
        onPlayAgain={() => room.send({ t: "PLAY_AGAIN" })}
        onKick={(id) => room.send({ t: "KICK", playerId: id })}
        ghosts={room.ghosts}
        onGhost={(target, color) => room.send({ t: "GHOST_TAP", target, color })}
      />
      </CultContext>
      </SeenContext>
      </ShavedContext>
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
  onLeave: () => void;
  onKick: (id: PlayerId) => void;
  ghosts: RoomState["ghosts"];
  onGhost: (id: PlayerId, color: GhostColor) => void;
}

function PhaseBody({ phase, view, now, act, byId, avatarOf, onPlayAgain, onLeave, onKick, ghosts, onGhost }: BodyProps) {
  const game = view.game!;
  const name = (id: PlayerId) => byId(id)?.name ?? "?";
  const left = "endsAt" in phase && phase.endsAt !== null ? phase.endsAt - now : null;

  switch (phase.kind) {
    case "SETUP": {
      if (phase.step === "LOOK_ROLE") {
        return (
          <Center>
            <h1 className="title">Rolüne bak</h1>
            <RoleCard role={game.me.role}>
              {game.me.role === "SEVGILI" && game.me.knownAllies.map((id) => <PartnerLine key={id} name={name(id)} avatar={avatarOf(id)} />)}
            </RoleCard>
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? "Diğerleri bekleniyor…" : "Gördüm"}
            </button>
          </Center>
        );
      }
      if (phase.step === "VAMPIRES_LOOK" && phase.reveal) {
        return (
          <Center>
            <h1 className="title">Diğer vampirlerle tanış</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
            {phase.reveal.length === 0 && <p className="muted">Bu oyunda tek vampir sensin.</p>}
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? "Diğerleri bekleniyor…" : "Gördüm"}
            </button>
            <Countdown ms={left} />
          </Center>
        );
      }
      if (phase.step === "LOVERS_LOOK" && phase.reveal) {
        return (
          <Center>
            <h1 className="title">Sevgilinle tanış</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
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
      if (phase.stage === "BET") return <BetTable bet={phase.bet} left={left} name={name} avatarOf={avatarOf} act={act} />;
      if (phase.stage === "DRUNK" && phase.drunkIds.length > 0) {
        const many = phase.drunkIds.length > 1;
        return (
          <Center>
            {many ? (
              <PeopleRow ids={phase.drunkIds} name={name} avatarOf={avatarOf} />
            ) : (
              phase.drunkIds.map((id) => (
                <div key={id} className="center-col">
                  <Avatar name={name(id)} src={avatarOf(id)} size={150} />
                  <h1 className="title big-title">{name(id)}</h1>
                </div>
              ))
            )}
            <div className="big-banner">SARHOŞ</div>
            <p className="lead">{many ? "Bugün oy kullanamazlar." : "Bugün oy kullanamaz."}</p>
          </Center>
        );
      }
      if (phase.stage === "INTRO") {
        return (
          <Center>
            <h1 className="title big-title">GÜNDÜZ BAŞLADI</h1>
          </Center>
        );
      }
      if (phase.stage === "DEFENSE" && phase.defended) {
        return (
          <Center>
            <div className="big-banner">AVUKAT MÜVEKKİLİNİ SEÇTİ</div>
            <Avatar name={name(phase.defended)} src={avatarOf(phase.defended)} size={130} />
            <h1 className="title big-title">{name(phase.defended)}</h1>
            <p className="lead">Bu gündüz asılamaz; kimse ona oy veremez.</p>
            <p className="muted">Verilen oylar geri verildi. Tartışma sürüyor.</p>
          </Center>
        );
      }
      if (phase.stage === "MAIL") {
        return (
          <Center>
            <RoleArt role="POSTACI" size={150} />
            <h1 className="title big-title">MEKTUP VAR</h1>
            <p className="lead">Postacı bu gece birine mektup bıraktı. Birazdan okunacak…</p>
          </Center>
        );
      }
      if (phase.stage === "LETTER" && phase.letter) {
        const { to, text } = phase.letter;
        return (
          <Center>
            <p className="label-lg">📮 MEKTUP VAR</p>
            <Avatar name={name(to)} src={avatarOf(to)} size={110} />
            <h1 className="title">{name(to)}</h1>
            <blockquote className="letter">{text}</blockquote>
            <p className="muted">Kimin yazdığı bilinmiyor.</p>
          </Center>
        );
      }
      return (
        <>
          <header className="phase-head">
            <span className="label">GÜNDÜZ {game.round}</span>
            <Countdown ms={left} big />
          </header>
          <DayVoting phase={phase} view={view} now={now} act={act} avatarOf={avatarOf} onKick={onKick} ghosts={ghosts} onGhost={onGhost} />
          {game.me.alive && <HoldHint />}
        </>
      );

    case "NIGHT": {
      const mt = phase.myTurn;
      const mates = phase.policeMates;
      if (phase.cafe) return <InCafe left={left} />;
      if (!mt && mates) {
        // Yedek Polis: seçim yapmaz, yalnızca Polis'le tanışır.
        return (
          <Center>
            <h1 className="title">Polis ile tanış</h1>
            <PeopleRow ids={mates.filter((m) => m.role === "POLIS").map((m) => m.id)} name={name} avatarOf={avatarOf} />
            <p className="muted">Sen Yedek Polis'sin. Bu gece görev Polis'te. O görevini yapamazsa sen devralırsın.</p>
            <Countdown ms={left} />
          </Center>
        );
      }
      if (!mt) return <EyesClosed label={game.me.alive ? undefined : `Gece · ${ROLES_TURN[phase.turn]} sırası`} />;
      return (
        <>
          <header className="phase-head">
            <span className="label">GECE · {ROLES_TURN[phase.turn]}</span>
            <Countdown ms={left} big />
          </header>
          <PoliceMates mates={mates} name={name} />
          <PoliceDutyBanner duty={phase.policeDuty} />
          <NightPicker mt={mt} title={TURN_PROMPT[phase.turn]} left={left} name={name} avatarOf={avatarOf} act={act} doubts={game.doubts} turn={phase.turn} />
        </>
      );
    }

    case "NIGHT_CHAOS": {
      if (phase.stage === "INTRO") {
        return (
          <Center>
            <h1 className="title big-title">KAOS GECESİ</h1>
            <p className="lead">Herkes aynı anda seçim yapıyor.</p>
          </Center>
        );
      }
      const mt = phase.myTurn;
      if (phase.stage === "RESULT") {
        if (mt?.result) {
          return (
            <Center>
              <h1 className="title">Gece bitiyor…</h1>
              {phase.policeDuty === "CAFE" && <div className="banner warn">Amirin kahvedeydi. Bu gece sorguyu sen yaptın.</div>}
              <ResultCard result={mt.result} name={name} doubts={game.doubts} />
            </Center>
          );
        }
        return (
          <Center>
            <h1 className="title">Gece bitiyor…</h1>
          </Center>
        );
      }
      if (!mt) return <EyesClosed label="Gece" />;
      // Herkeste aynı başlık: ekran rolü ele vermez.
      return (
        <>
          <header className="phase-head">
            <span className="label">KAOS GECESİ</span>
            <Countdown ms={left} big />
          </header>
          <PoliceMates mates={phase.policeMates} name={name} />
          <PoliceDutyBanner duty={phase.policeDuty} />
          <NightPicker mt={mt} title="Gece seçimini yap" left={left} name={name} avatarOf={avatarOf} act={act} doubts={game.doubts} turn={mt.turn} />
        </>
      );
    }

    case "DAWN":
      if (phase.stage === "WAKE") {
        return (
          <Center>
            <h1 className="title big-title">Herkes gözünü açsın</h1>
            <p className="lead">Gece bitti.</p>
          </Center>
        );
      }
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
      if (rv?.target) return <Chosen title="YANINDA GÖTÜRÜYORSUN" id={rv.target} left={left} name={name} avatarOf={avatarOf} />;
      if (rv && rv.amEniste) {
        return (
          <>
            <header className="phase-head">
              <span className="label">KÜÇÜK ENİŞTE</span>
              <Countdown ms={left} big />
            </header>
            <h1 className="title">Sinirlendin! Kimi yanında götüreceksin?</h1>
            <p className="muted center-text">Süre biterse kimseyi götüremezsin. Duktur'un koruması işe yaramaz.</p>
            <p className="muted center-text">Dokunduğun kişi 3 saniye sonra ölür; geri dönüş yok.</p>
            <TenseCountdown ms={left} />
            <PickGrid ids={rv.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "REVENGE_PICK", target: id })} />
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
            <TenseCountdown ms={left} />
          </Center>
        );
      }
      const sh = phase.shepherd;
      if (sh?.target) return <Chosen title="AFİŞE EDİYORSUN" id={sh.target} left={left} name={name} avatarOf={avatarOf} />;
      if (sh?.amCoban) {
        return (
          <>
            <header className="phase-head">
              <span className="label">ÇOBAN</span>
              <Countdown ms={left} big />
            </header>
            <h1 className="title">Ölmeden önce kimi afişe edeceksin?</h1>
            <p className="muted center-text">Seçtiğin kişinin rolü herkese açıklanır. Süre biterse kimse açıklanmaz.</p>
            <TenseCountdown ms={left} />
            <PickGrid ids={sh.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "SHEPHERD_PICK", target: id })} />
          </>
        );
      }
      if (sh) {
        return (
          <Center>
            <div className="big-banner">{name(sh.cobanId).toLocaleUpperCase("tr")} ÇOBANDI</div>
            <Avatar name={name(sh.cobanId)} src={avatarOf(sh.cobanId)} size={110} />
            <p className="lead">Ölmeden önce birini afişe edecek…</p>
            <Countdown ms={left} big />
            <TenseCountdown ms={left} />
          </Center>
        );
      }
      return <RevealFrameView frame={phase.frame} name={name} avatarOf={avatarOf} />;
    }

    case "GAME_OVER": {
      const res = phase.result;
      const title = { KOYLU: "Köylüler kazandı!", VAMPIR: "Vampirler kazandı!", KUMARBAZ: "Kumarbaz kazandı!", TARIKATCI: "Tarikatçı kazandı!", BERABERE: "Kimse kazanamadı" }[res.winner];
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
                    <span className={role && isEvil(role) ? "tagx bad" : "tagx"}>{role ? ROLES[role].label : "—"}</span>
                    {role && <RoleArt role={role} size={34} />}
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
            <>
              <p className="muted center-text">
                {view.players.some((p) => p.isHost && !p.connected)
                  ? `Oda kurucusu ${view.players.find((p) => p.isHost)?.name} çıktı; geri dönmesi bekleniyor…`
                  : "Oda kurucusunun yeni oyunu açması bekleniyor…"}
              </p>
              <button className="btn" onClick={onLeave}>
                Odadan ayrıl
              </button>
            </>
          )}
        </>
      );
    }

    case "HUNTER_AIM":
      return <HunterAim phase={phase} view={view} left={left} act={act} name={name} avatarOf={avatarOf} />;

    case "VOTE_REVEAL": {
      const r = phase.result;
      if (phase.stage === "CLOSED") {
        return (
          <Center>
            <h1 className="title big-title">OYLAMA BİTTİ</h1>
          </Center>
        );
      }
      const v = phase.verdict;
      if (phase.stage === "VERDICT" && v) {
        return (
          <Center>
            <VoteVerdictText verdict={v} name={name} />
          </Center>
        );
      }
      // Karar yazısı üstte küçük kalır; altında ölen kişi açıklanır.
      const head = v ? <VoteVerdictText verdict={v} name={name} small /> : <p className="verdict-line">KİMSE OY VERMEDİ</p>;
      if (r.kind === "ELIMINATED") {
        return (
          <Center>
            {head}
            <Mystery name={name(r.target)} src={avatarOf(r.target)} label="ÖLEN KİŞİ…" />
            {phase.defense === "READY" && (
              <button className="btn primary big" onClick={() => act({ type: "DEFEND", target: r.target })}>
                ⚖️ {name(r.target)} kurtulsun (tek hakkın)
              </button>
            )}
            {phase.defense === "USED" && <p className="lead">⚖️ Kurtardın. Birazdan açıklanacak.</p>}
          </Center>
        );
      }
      return (
        <Center>
          {head}
          <p className="label-lg">ÖLEN KİŞİ…</p>
          <h1 className="title big-title role-pop">KİMSE ÖLMEDİ</h1>
        </Center>
      );
    }
  }
}

const ROLES_TURN = { VAMPIR: "Vampirler", DUKTUR: "Duktur", FEDAI: "Fedai", POLIS: "Polis", SARHOS: "Sarhoş", BEKCI: "Bekçi", FALCI: "Falcı", MEDYUM: "Medyum", DEDIKODUCU: "Dedikoducu", KAYNANA: "Kaynana", TURKUCU: "Türkücü", KELEPCECI: "Kelepçeci", KAHVECI: "Kahveci", TARIKATCI: "Tarikatçı", BUYUCU: "Büyücü", POSTACI: "Postacı", BERBER: "Berber" } as const;

function EyesClosed({ label }: { label?: string | undefined }) {
  return (
    <div className="eyes-closed">
      <div className="moon" aria-hidden="true" />
      <p>{label ?? "Gözlerini kapat"}</p>
    </div>
  );
}

/** Sırası geldi ama Kahveci onu kapattı. */
function InCafe({ left }: { left: number | null }) {
  return (
    <Center>
      <RoleArt role="KAHVECI" size={150} />
      <h1 className="title">Kahvedesin</h1>
      <p className="lead">Kahveci seni bu gece kahveye kapattı. Rolünü oynayamazsın ama kimse de sana dokunamaz.</p>
      <Countdown ms={left} />
    </Center>
  );
}

/** Yedek Polis görevi devraldı (ya da kaos gecesinde devralabilir). */
function PoliceDutyBanner({ duty }: { duty: PoliceDuty | null }) {
  if (!duty) return null;
  const text = {
    DEAD: "Polis öldü. Görevini sen yap!",
    CAFE: "Amirin kahvede, sen görevdesin! Kimi sorgulayacağını sen seç.",
    MAYBE: "Sen de birini seç. Amirin bu gece kahvedeyse sorguyu sen yapmış olursun.",
  }[duty];
  return <div className="banner warn">{text}</div>;
}

/** Polis'in ekranında Yedek Polis'in (kaos gecesinde Yedek Polis'inkinde Polis'in) adı. */
function PoliceMates({ mates, name }: { mates: { id: PlayerId; role: RoleId }[] | null; name: (id: PlayerId) => string }) {
  if (!mates?.length) return null;
  return (
    <div className="result">
      {mates.map((m) => (
        <div key={m.id}>
          {ROLES[m.role].label}: <b>{name(m.id)}</b>
        </div>
      ))}
    </div>
  );
}

function PeopleRow({ ids, name, avatarOf }: { ids: PlayerId[]; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  return (
    <ul className="people-row">
      {ids.map((id) => (
        <li key={id}>
          <Avatar name={name(id)} src={avatarOf(id)} size={88} />
          <PName id={id}>{name(id)}</PName>
        </li>
      ))}
    </ul>
  );
}

/** Basılı tutunca rolü gösteren kart (yanındakiler görmesin). */
export function RoleCard({ role, children }: { role: RoleId; children?: ReactNode }) {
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
          <RoleArt role={role} size={120} />
          <span className="role-name">{meta.label}</span>
          <span className="role-desc">{ROLE_INFO[role]}</span>
          {children}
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
  const [audio, setAudio] = useState(music.status());
  useEffect(() => onNarrationUnlock(setOn), []);
  useEffect(() => {
    const id = setInterval(() => setAudio(music.status()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!ttsSupported()) return <div className="banner warn">Bu tarayıcı sesli anonsu desteklemiyor.</div>;
  if (!on) {
    return (
      <button className="banner narrator btn-like" onClick={unlockNarration}>
        🔇 Anlatıcı sesi kapalı — açmak için dokun
      </button>
    );
  }
  // Ses motoru uykuya geçtiyse (telefon kilidi, başka uygulama) tek dokunuşla geri açılır.
  if (audio.state !== "running") {
    return (
      <button className="banner narrator stopped btn-like" onClick={unlockNarration}>
        ⚠ Ses motoru durdu — açmak için dokun
      </button>
    );
  }
  if (narrationFailed()) {
    return (
      <button className="banner narrator stopped btn-like" onClick={unlockNarration}>
        ⚠ Anons okunamadı — sesi açmak için dokun
      </button>
    );
  }
  return (
    <div className="banner narrator">
      🔊 Anlatıcı sensin — telefonunun sesini aç, ekranı kapatma.
      {audio.failures > 0 && <span className="muted"> · {audio.failures} ses yüklenemedi</span>}
    </div>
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

function DayVoting({ phase, view, now, act, avatarOf, onKick, ghosts, onGhost }: { ghosts: RoomState["ghosts"]; onGhost: (id: PlayerId, color: GhostColor) => void; phase: DayPhase; view: PlayerView; now: number; act: (a: GameAction) => void; avatarOf: (id: PlayerId) => string | null | undefined; onKick: (id: PlayerId) => void }) {
  const [confirmFire, setConfirmFire] = useState(false);
  const [defending, setDefending] = useState(false);
  const me = view.me.id;
  const name = (id: PlayerId) => (id === SKIP_VOTE ? "Kimse ölmesin" : (view.players.find((p) => p.id === id)?.name ?? "?"));
  const votes = phase.votes;
  const heatOf = (id: PlayerId) => ghostHeat(ghosts.heat[id] ?? 0, Date.now() - ghosts.at);
  const amGhost = view.players.find((p) => p.id === me)?.alive === false;
  const votersFor = (id: PlayerId) => (votes ? Object.entries(votes).filter(([, t]) => t === id).map(([v]) => name(v)) : []);

  return (
    <>
      {view.game!.me.cultMates.length > 0 && <p className="center-text cult-name">🕯️ Tarikattasın. Yeşil yazılanlar tarikat üyeleri; lideri kimse bilmez.</p>}
      {phase.drunk && <div className="banner warn">Sarhoşsun! Bugün oy kullanamazsın.</div>}
      {phase.silenced.includes(me) && <div className="banner warn">Kaynana seni susturdu! Bugün konuşamazsın ama oy verebilirsin.</div>}
      {phase.silenced.some((id) => id !== me) && (
        <p className="center-text day-mark">🤫 {phase.silenced.filter((id) => id !== me).map(name).join(", ")} bugün konuşamaz.</p>
      )}
      {phase.gossiped.length > 0 && <p className="center-text day-mark">🗣️ {phase.gossiped.map(name).join(", ")} hakkında dedikodu var: fazladan oyla başlıyor.</p>}
      {phase.singers.includes(me) && <div className="banner warn">🎤 Türkücü seni seçti! Bugün yalnızca şarkı söyleyerek konuşabilirsin.</div>}
      {phase.singers.some((id) => id !== me) && (
        <p className="center-text day-mark">🎤 {phase.singers.filter((id) => id !== me).map(name).join(", ")} bugün yalnızca şarkı söyleyerek konuşabilir.</p>
      )}
      {phase.cuffs.map(([a, b]) =>
        a === me || b === me ? (
          <div key={a + b} className="banner warn">🔗 {name(a === me ? b : a)} ile kelepçelisin! İlk oy vereniniz ikinizin de oyunu belirler.</div>
        ) : (
          <p key={a + b} className="center-text day-mark">🔗 {name(a)} ile {name(b)} kelepçeli: aynı kişiye oy verirler.</p>
        ),
      )}
      <TenseCountdown ms={phase.endsAt - now} />

      {phase.canFire && !confirmFire && (
        <button className="btn fire" onClick={() => setConfirmFire(true)}>
          🔫 Ateş et (tek mermi)
        </button>
      )}
      {phase.canFire && confirmFire && (
        <div className="fire-confirm" role="alertdialog" aria-label="Ateş onayı">
          <p>Emin misin? Onaylarsan herkese Avcı olduğun açıklanır; vazgeçemezsin.</p>
          <div>
            <button className="btn" onClick={() => setConfirmFire(false)}>
              İptal
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setConfirmFire(false);
                act({ type: "HUNTER_FIRE" });
              }}
            >
              Ateş et
            </button>
          </div>
        </div>
      )}

      {phase.defended && <p className="center-text day-mark">⚖️ {name(phase.defended)} Avukat'ın müvekkili: bu gündüz ona oy verilemez.</p>}
      {phase.canDefend && !defending && (
        <button className="btn" onClick={() => setDefending(true)}>
          ⚖️ Müvekkil seç (tek hakkın)
        </button>
      )}
      {phase.canDefend && defending && (
        <div className="defend-box" role="dialog" aria-label="Müvekkil seç">
          <p>Kimi savunuyorsun? Dokunduğun kişiye bugün oy verilemez ve bütün oylar geri verilir. Adın söylenmez.</p>
          <PickGrid
            ids={view.players.filter((p) => p.alive !== false && p.id !== me).map((p) => p.id)}
            name={name}
            avatarOf={avatarOf}
            onPick={(id) => {
              setDefending(false);
              act({ type: "DEFEND", target: id });
            }}
          />
          <button className="btn" onClick={() => setDefending(false)}>
            Vazgeç
          </button>
        </div>
      )}

      <p className="muted center-text">
        {phase.myVote ? `Oyun: ${name(phase.myVote)}` : phase.canVote ? "Tartışma başlasın! Oy vermek için bir isme dokun; oy geri alınamaz." : "Tartışma başlasın!"}{" "}
        <b>({phase.votedCount}/{phase.eligibleCount} oy)</b>
      </p>
      {phase.decided && phase.votedCount < phase.eligibleCount && <p className="center-text day-mark">Sonuç kesinleşti: kalan oylar değiştiremez, oylama bitiyor.</p>}

      {amGhost && (
        <div className="ghost-help">
          <b>👻 Hayaletsin: yaşayanlara ipucu ver</b>
          <span>Kimin ne olduğunu düşünüyorsan ismini boya. Ne kadar sık dokunursan renk o kadar canlanır. Kimin boyadığı görünmez.</span>
        </div>
      )}

      <ul className="players vote-list">
        {view.players.map((p) => {
          const dead = p.alive === false;
          const off = p.disconnectedSince ? now - p.disconnectedSince : 0;
          const canPick = phase.canVote && !dead && p.id !== me && p.id !== phase.defended;
          const voters = votersFor(p.id);
          const heat = dead ? 0 : heatOf(p.id);
          return (
            <li
              key={p.id}
              className={`${dead ? "dead-row" : ""}${phase.myVote === p.id ? " voted" : ""}${heat ? ` ghosted ${heat > 0 ? "good" : "bad"}` : ""}`}
              style={heat ? ({ "--heat": Math.abs(heat).toFixed(2) } as CSSProperties) : undefined}
            >
              <button className="row-btn" disabled={!canPick} onClick={() => act({ type: "DAY_VOTE", target: p.id })}>
                <Avatar name={p.name} src={avatarOf(p.id)} size={44} dim={dead || !p.connected} />
                <span className="pname">
                  <PName id={p.id}>{p.name}</PName>
                  {p.id === me && <span className="muted"> (sen)</span>}
                  {!dead && phase.silenced.includes(p.id) && " 🤫"}
                  {!dead && phase.singers.includes(p.id) && " 🎤"}
                  {!dead && phase.cuffs.some((c) => c.includes(p.id)) && " 🔗"}
                  {!dead && phase.gossiped.includes(p.id) && " 🗣️"}
                  {p.id === phase.defended && " ⚖️"}
                  {heat !== 0 && <small className="ghost-word">{heat > 0 ? "KÖYLÜ" : "VAMPİR"}</small>}
                  {voters.length > 0 && <small className="voters">← {voters.join(", ")}</small>}
                </span>
                {!dead && <VoteCount n={phase.tally[p.id] ?? 0} voters={phase.eligibleCount} />}
                {p.revealed && <span className={`tagx ${isEvil(p.revealed) ? "bad" : ""}`}>{REVEAL_LABELS[p.revealed]}</span>}
                {!p.connected && !dead && <span className={`status${off >= GRACE_MS ? " late" : ""}`}>koptu</span>}
              </button>
              {amGhost && !dead && (
                <span className="ghost-taps">
                  <button className="good" aria-label={`${p.name} köylü`} onClick={() => onGhost(p.id, "KOYLU")} />
                  <button className="bad" aria-label={`${p.name} vampir`} onClick={() => onGhost(p.id, "VAMPIR")} />
                </span>
              )}
              {view.me.isHost && !p.connected && !dead && off >= GRACE_MS && (
                <button className="btn small-btn" onClick={() => onKick(p.id)}>
                  Oyundan çıkar
                </button>
              )}
            </li>
          );
        })}
        <li className={`skip-row${phase.myVote === SKIP_VOTE ? " voted" : ""}`}>
          <button className="row-btn" disabled={!phase.canVote} onClick={() => act({ type: "DAY_VOTE", target: SKIP_VOTE })}>
            <span className="skip-icon" aria-hidden="true" />
            <span className="pname">
              Gündüz kimse ölmesin
              {votersFor(SKIP_VOTE).length > 0 && <small className="voters">← {votersFor(SKIP_VOTE).join(", ")}</small>}
            </span>
            <VoteCount n={phase.tally[SKIP_VOTE] ?? 0} voters={phase.eligibleCount} />
          </button>
        </li>
      </ul>

    </>
  );
}

/** Seçim yapıldı: hamle son sayım bitince gerçekleşir. */
function Chosen({ title, id, left, name, avatarOf }: { title: string; id: PlayerId; left: number | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  return (
    <Center>
      <div className="big-banner bad">{title}</div>
      <Avatar name={name(id)} src={avatarOf(id)} size={110} />
      <h1 className="title">{name(id)}</h1>
      <Countdown ms={left} big />
      <TenseCountdown ms={left} />
    </Center>
  );
}

function HunterAim({ phase, view, left, act, name, avatarOf }: { phase: Extract<PhaseView, { kind: "HUNTER_AIM" }>; view: PlayerView; left: number | null; act: (a: GameAction) => void; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  if (phase.stage === "REVEAL") {
    return (
      <Center>
        <Mystery name={name(phase.hunterId)} src={avatarOf(phase.hunterId)} label="DİKKAT!">
          <div className="role-reveal role-pop">
            <RoleArt role="AVCI" size={200} />
            <div className="big-banner">
              {name(phase.hunterId).toLocaleUpperCase("tr")} AVCIYDI
              <br />
              VE SİLAHINI DOĞRULTUYOR
            </div>
          </div>
        </Mystery>
      </Center>
    );
  }
  if (!phase.amHunter) {
    return (
      <Center>
        <div className="big-banner bad">AVCI NİŞAN ALIYOR</div>
        <Avatar name={name(phase.hunterId)} src={avatarOf(phase.hunterId)} size={110} />
        <h1 className="title">{name(phase.hunterId)}</h1>
        <p className="muted">Tartışma durdu.</p>
        <Countdown ms={left} big />
        <TenseCountdown ms={left} />
      </Center>
    );
  }
  if (phase.target) return <Chosen title="ATEŞ EDİYORSUN" id={phase.target} left={left} name={name} avatarOf={avatarOf} />;
  const targets = view.players.filter((p) => p.alive !== false && p.id !== view.me.id);
  return (
    <>
      <header className="phase-head">
        <span className="label">NİŞAN AL</span>
        <Countdown ms={left} big />
      </header>
      <p className="muted center-text">Vampiri vurursan yaşarsın; köylüyü vurursan ikiniz de ölürsünüz. Süre biterse mermin boşa gider.</p>
      <p className="muted center-text">Dokunduğun kişiye 3 saniye sonra ateş edilir; geri dönüş yok.</p>
      <TenseCountdown ms={left} />
      <PickGrid ids={targets.map((p) => p.id)} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "HUNTER_TARGET", target: id })} />
    </>
  );
}

/** Anlatıcı telefonda, sunucunun istediği müziği çalar (yeniden bağlanınca aynı parçaya döner). */
function useNarratorMusic(view: PlayerView, clockOffset: number, conn: string) {
  const m = view.me.isNarrator ? view.music : null;
  const narrator = view.me.isNarrator;
  useEffect(() => {
    if (narrator) {
      music.preload(MUSIC_CUES);
      music.preloadVoices(Object.keys(NARRATION_TEXT));
    }
  }, [narrator]);
  // `until` (adımın bitişi) değişince de uygula: onayla kısalan turda ses o ana göre kısılsın.
  const key2 = m ? `${m.bed?.cue}|${m.bed?.since}|${m.bed?.until}|${m.fx?.cue}|${m.fx?.since}|${m.fx?.until}` : "";
  useEffect(() => {
    music.apply(m, Date.now() + clockOffset);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca parça değişince
  }, [key2]);
  // Bağlantı kopup geri gelince: sunucunun şimdiki durumuna göre sesi baştan kur (kaldığı yerden).
  const wasOpen = useRef(true);
  useEffect(() => {
    if (conn === "open" && !wasOpen.current && narrator) music.apply(view.music, Date.now() + clockOffset, true);
    wasOpen.current = conn === "open";
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca bağlantı durumu değişince
  }, [conn]);
  useEffect(() => () => music.stop(), []);
}

/** Faz değişince içerik yumuşakça belirsin (aynı faz içindeki güncellemelerde değil). */
const MUHTAR_TEXT = { BROKE_TIE: "Muhtar beraberliği bozdu", MADE_TIE: "Muhtar oyları eşitledi" } as const;
const listTr = new Intl.ListFormat("tr", { type: "conjunction" });

/** "BERABERLİK VAR — X ve Y" / "BERABERLİK YOK — Muhtar beraberliği bozdu". */
function VoteVerdictText({ verdict, name, small }: { verdict: VoteVerdict; name: (id: PlayerId) => string; small?: boolean }) {
  const tie = verdict.tied.length > 0;
  return (
    <div className={`verdict${small ? " small" : ""}`}>
      <p className="verdict-line">BERABERLİK {tie ? "VAR" : "YOK"}</p>
      {verdict.muhtar && <p className="verdict-muhtar">{MUHTAR_TEXT[verdict.muhtar]}</p>}
      {tie && <p className="verdict-names">{listTr.format(verdict.tied.map((id) => (id === SKIP_VOTE ? "Kimse ölmesin" : name(id))))}</p>}
    </div>
  );
}

function phaseKey(p: PhaseView): string {
  switch (p.kind) {
    case "SETUP":
      return `S:${p.step}`;
    case "DAY":
      return `D:${p.stage}`;
    case "HUNTER_AIM":
      return `H:${p.stage}`;
    case "NIGHT":
      return `N:${p.turn}:${p.myTurn ? "me" : "x"}`;
    case "NIGHT_CHAOS":
      return `K:${p.stage}:${p.myTurn ? "me" : "x"}`;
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
  AVCI: "AVCIYDI",
};


/** Veda listesinde "Köylü = Ad" biçimindeki rol adı. */
const FAREWELL_LABEL: Record<RevealCategory, string> = {
  VAMPIR: "Vampir",
  KOYLU: "Köylü",
  SEVGILI: "Sevgili",
  KUCUK_ENISTE: "Küçük Enişte",
  AVCI: "Avcı",
};

/** Ölüm açıklamasının bir sahnesi (herkesin ekranında aynı). */
function RevealFrameView({ frame, name, avatarOf }: { frame: RevealFrame | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  if (!frame) return <Center><p className="muted pulse">…</p></Center>;
  switch (frame.kind) {
    case "ROLE": {
      // Rol yazısının arkasında o rolün resmi belirir.
      const banner = (
        <div className="role-reveal role-pop">
          <RoleArt role={frame.category} size={200} />
          <div className={`big-banner ${isEvil(frame.category) ? "bad" : ""}`}>{ROLE_WAS[frame.category]}</div>
        </div>
      );
      if (frame.intro) {
        // Bulanık yüz, ad harf harf yazılır, yüz açılır, ardından rol.
        return (
          <Center>
            <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label="BİR OYUNCU ÖLDÜ…">
              {banner}
            </Mystery>
          </Center>
        );
      }
      return (
        <Center>
          <p className="label-lg">BU OYUNCU ÖLDÜ</p>
          <BigFace name={name(frame.playerId)} src={avatarOf(frame.playerId)} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          {banner}
        </Center>
      );
    }
    case "SHEPHERD":
      return (
        <Center>
          <p className="label-lg">{name(frame.playerId).toLocaleUpperCase("tr")} ÇOBANDI</p>
          <p className="lead">Afişe ettiği kişi:</p>
          <Avatar name={name(frame.target)} src={avatarOf(frame.target)} size={110} />
          <h1 className="title big-title">{name(frame.target)}</h1>
          <RoleArt role={frame.role} size={110} />
          <div className={`big-banner role-pop ${isEvil(frame.role) ? "bad" : "good"}`}>{ROLES[frame.role].label.toLocaleUpperCase("tr")}</div>
        </Center>
      );
    case "LOVER":
      return (
        <Center>
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label="SEVGİLİSİ DE…">
            <div className="big-banner bad">{name(frame.playerId).toLocaleUpperCase("tr")} DE<br />SEVGİLİYDİ<br />AŞKINDAN ÖLDÜ</div>
          </Mystery>
        </Center>
      );
    case "REMORSE":
      return (
        <Center>
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label="AVCI…">
            <div className="big-banner bad">VİCDAN AZABINA YENİLDİ<br />VE O DA ÖLDÜ</div>
          </Mystery>
        </Center>
      );
    case "SACRIFICE":
      return (
        <Center>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={130} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          <div className="big-banner role-pop">{name(frame.saved).toLocaleUpperCase("tr")} İÇİN<br />KENDİNİ FEDA ETTİ</div>
        </Center>
      );
    case "LAST_SHAVE":
      return (
        <Center>
          <RoleArt role="BERBER" size={120} />
          <div className="big-banner bad">BERBER SON TIRAŞINI YAPTI</div>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={110} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          {frame.both && <p className="lead">Vampirler de Berber'i seçti.</p>}
        </Center>
      );
    case "SHEPHERD_PICK":
      return null; // ayrı çizilir (geri sayım + seçim)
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
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label="YANINDA GÖTÜRDÜ…">
            <div className="big-banner bad">BU OYUNCU DA ÖLDÜ</div>
          </Mystery>
        </Center>
      );
    case "FAREWELL":
      return (
        <Center>
          <p className="label-lg">{frame.playerIds.length > 1 ? "OYUNA VEDA ETTİLER" : "OYUNA VEDA ETTİ"}</p>
          <ul className="people-row farewell">
            {frame.playerIds.map((id) => (
              <li key={id}>
                <Avatar name={name(id)} src={avatarOf(id)} size={frame.playerIds.length <= 2 ? 120 : frame.playerIds.length <= 4 ? 96 : 76} />
                <span className="farewell-line">
                  <b>{FAREWELL_LABEL[frame.labels[id] ?? "KOYLU"]}</b> = {name(id)}
                </span>
              </li>
            ))}
          </ul>
          <p className="label-lg">YAŞAYAN VAMPİR SAYISI</p>
          <div className="vampire-count small">{frame.vampiresLeft}</div>
        </Center>
      );
  }
}


/**
 * Ekranda boş bir yere basılı tutunca (düğme, seçim kartı vb. dışında) yalnızca oyuncunun rolü görünür;
 * parmak kalkınca ekran geri gelir.
 */
/** Rolün son bilgisi, rolün altında tek satır. */
function noteText(n: InfoNote, name: (id: PlayerId) => string): string {
  const head = `Gece ${n.round}: `;
  switch (n.kind) {
    case "KILL":
      return `${head}${name(n.target)} adlı oyuncuyu hedef aldın`;
    case "SAVE":
      return `${head}${name(n.target)} adlı oyuncuyu kurtardın`;
    case "SEER":
      return `${head}${name(n.target)} ${n.result === "VAMPIR" ? "vampir" : "köylü"} takımından göründü`;
    case "WATCH":
      return n.seen
        ? `${head}${name(n.target)} adlı oyuncuya ${name(n.seen)} uğradı`
        : `${head}${name(n.target)} adlı oyuncuya kimse uğramadı`;
    case "SACRIFICE":
      return `${head}${name(n.target)} yerine kendini feda ettin`;
    case "FORTUNE":
      return `${head}${name(n.targets[0])} ile ${name(n.targets[1])} ${n.same ? "aynı takımda" : "farklı takımlarda"}`;
    case "SPIRIT":
      return `${head}${name(n.target)} aslında ${ROLES[n.role].label} rolündeydi`;
    case "SCOUT":
      return `${head}${name(n.target)}: ${ROLES[n.role].label}`;
    case "CURSE":
      return `${head}${name(n.target)} adlı oyuncuyu büyüledin`;
    case "SHAVE":
      return n.role === "VAMPIR_TAKIMI" ? `${head}${name(n.target)} vampir takımından çıktı` : `${head}${name(n.target)}: ${ROLES[n.role].label}`;
    case "CAFE":
      return `${head}Kahveci seni kahveye kapattı`;
    case "MISSED":
      return `${head}${name(n.target)} kahvedeydi, hamlen boşa gitti`;
  }
}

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

/** Kişi seçimi: tek dokunuş yeterli, onay yok. */
function PickGrid({ ids, name, avatarOf, onPick }: { ids: PlayerId[]; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined; onPick: (id: PlayerId) => void }) {
  return (
    <ul className="pick-grid">
      {ids.map((id) => (
        <li key={id}>
          <button className="pick" onClick={() => onPick(id)}>
            <Avatar name={name(id)} src={avatarOf(id)} size={60} />
            <PName id={id}>{name(id)}</PName>
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Son 10 saniye: ekranı kaplayan, her saniye vuran geri sayım.
 * Dokunuşları geçirir (pointer-events: none); alttaki seçimler yapılabilir.
 */
function TenseCountdown({ ms }: { ms: number | null }) {
  if (ms === null || ms <= 0 || ms > 10_000) return null;
  const n = Math.ceil(ms / 1000);
  return createPortal(
    <div className={`tense${n <= 3 ? " final" : ""}`} style={{ "--heat": (11 - n) / 10 } as React.CSSProperties} aria-hidden="true">
      <span key={n}>{n}</span>
    </div>,
    document.body,
  );
}

/** Sevgilinin partneri (yalnızca kendi ekranında, rol açıkken). */
function PartnerLine({ name, avatar }: { name: string; avatar: string | null | undefined }) {
  return (
    <span className="partner">
      <Avatar name={name} src={avatar} size={48} />
      <span>
        Sevgilin: <b>{name}</b>
      </span>
    </span>
  );
}

/** Toplam oy: az oy yeşil, arttıkça sarıdan kırmızıya (oy verebileceklerin yarısı = tam kırmızı). */
function VoteCount({ n, voters }: { n: number; voters: number }) {
  if (n === 0) return null;
  const full = Math.max(2, Math.ceil(voters / 2));
  const heat = Math.min(1, (n - 1) / (full - 1));
  return (
    <span className="vote-count" style={{ background: `hsl(${Math.round(120 * (1 - heat))} 70% 38%)` }} aria-label={`${n} oy`}>
      {n}
    </span>
  );
}

/** Sabah kumarı: canlı herkes aynı ekranı görür ki Kumarbaz belli olmasın. */
function BetTable({ bet, left, name, avatarOf, act }: { bet: DayPhase["bet"]; left: number | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined; act: (a: GameAction) => void }) {
  if (!bet || bet.night) {
    return (
      <Center>
        <h1 className="title big-title">KUMAR ZAMANI</h1>
        {bet?.lynch && bet.night && (
          <p className="lead">
            Asılacak: <b>{name(bet.lynch)}</b>
            <br />
            Gece ölecek: <b>{name(bet.night)}</b>
          </p>
        )}
        <p className="muted pulse">{bet ? "Diğerleri bekleniyor…" : "Yaşayanlar tahmin yapıyor…"}</p>
        <Countdown ms={left} />
      </Center>
    );
  }
  return (
    <>
      <header className="phase-head">
        <span className="label">KUMAR ZAMANI · {bet.lynch ? "2" : "1"}/2</span>
        <Countdown ms={left} big />
      </header>
      <TenseCountdown ms={left} />
      <h1 className="title">{bet.lynch ? "Bu gece kim öldürülecek?" : "Bugün kim asılacak?"}</h1>
      <p className="muted center-text">Herkes tahmin eder ama yalnızca Kumarbaz'ın tahmini sayılır.</p>
      <PickGrid key={bet.lynch ? "night" : "lynch"} ids={bet.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "BET", target: id })} />
    </>
  );
}

type Doubts = NonNullable<PlayerView["game"]>["doubts"];
type NightTurnView = NonNullable<Extract<PhaseView, { kind: "NIGHT" | "NIGHT_CHAOS" }>["myTurn"]>;

/** Gece seçimi (sıralı gece ve kaos): dokunulan kişi hemen seçilir. Sonuç, liste kaydırılmış olsa da üstte görünür. */
function NightPicker({
  mt,
  title,
  left,
  name,
  avatarOf,
  act,
  turn,
  doubts,
}: {
  mt: NightTurnView;
  title: string;
  left: number | null;
  name: (id: PlayerId) => string;
  avatarOf: (id: PlayerId) => string | null | undefined;
  act: (a: GameAction) => void;
  turn: NightTurnKind | null;
  doubts: Doubts;
}) {
  return (
    <>
      {!mt.done && mt.options.length > 0 && <TenseCountdown ms={left} />}
      <h1 className="title">{title}</h1>
      {(mt.teamIntel ?? []).map((s) => (
        <div key={s.target} className="result">
          🦇 Yarasa dün gece öğrendi: {name(s.target)} <b>{ROLES[s.role].label.toLocaleUpperCase("tr")}</b>
        </div>
      ))}
      {mt.done ? (
        <div className="pick-done" role="status">
          {mt.result ? (
            <ResultCard result={mt.result} name={name} doubts={doubts} />
          ) : (
            <div className="result">
              Seçimin: <b>{mt.myPick ? name(mt.myPick) : "—"}</b>
            </div>
          )}
        </div>
      ) : mt.options.length === 0 ? (
        <p className="muted center-text">{turn === "MEDYUM" ? "Henüz ölen yok; bu gece konuşacak kimse yok." : "Bu gece seçebileceğin kimse yok."}</p>
      ) : turn === "POSTACI" && mt.firstPick ? (
        <LetterForm to={name(mt.firstPick)} onSend={(text) => act({ type: "LETTER", text })} />
      ) : mt.firstPick ? (
        <div className="pick-done" role="status">
          <div className="result">
            {turn === "VAMPIR" ? "Kurban oyun" : "İlk kişi"}: <b>{name(mt.firstPick)}</b>. {turn === "VAMPIR" ? "Şimdi rolünü öğreneceğin kişiyi seç." : "Şimdi ikinci kişiyi seç."}
          </div>
        </div>
      ) : turn === "FALCI" || turn === "KELEPCECI" ? (
        <p className="muted center-text">Sırayla iki kişiye dokun; seçimlerini değiştiremezsin.</p>
      ) : turn === "POSTACI" ? (
        <p className="muted center-text">Önce mektubun sahibine dokun, sonra yaz. Mektup gündüz herkese okunur, adın söylenmez.</p>
      ) : (
        <p className="muted center-text">Dokunduğun kişi hemen seçilir; değiştiremezsin.</p>
      )}
      <ul className="pick-grid">
        {mt.options.map((id) => {
          const allies = mt.allyPicks ? Object.entries(mt.allyPicks).filter(([, t]) => t === id).map(([v]) => v) : [];
          return (
            <li key={id}>
              <button className={`pick${(mt.myPick ?? (turn === "POSTACI" ? mt.firstPick : null)) === id ? " on" : ""}`} disabled={mt.done} onClick={() => act({ type: "NIGHT_PICK", target: id })}>
                <Avatar name={name(id)} src={avatarOf(id)} size={60} />
                <PName id={id}>{name(id)}</PName>
                {allies.map((v) => (
                  <small key={v} className="ally">
                    {name(v)}
                  </small>
                ))}
                {turn === "VAMPIR" && mt.myPick === id && <small className="ally mine">Sen</small>}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Gece öğrenilen bilgi. */
function ResultCard({ result, name, doubts }: { doubts: Doubts; result: NonNullable<NightTurnView["result"]>; name: (id: PlayerId) => string }) {
  switch (result.kind) {
    case "SEER":
      return (
        <div className={`result seer ${result.result === "VAMPIR" ? "bad" : "good"}`}>
          <RoleArt role={result.result} size={96} />
          <span>
            {name(result.target)}: <b>{result.result === "VAMPIR" ? "VAMPİR TAKIMINDAN" : "KÖYLÜ TAKIMINDAN"}</b>
            {seerDoubt(result.result, doubts) && <small className="doubt">{seerDoubt(result.result, doubts)}</small>}
          </span>
        </div>
      );
    case "WATCH":
      return <WatchResult target={result.target} seen={result.seen} name={name} />;
    case "FORTUNE":
      return (
        <div className="result seer">
          <RoleArt role="FALCI" size={72} />
          <span>
            {name(result.targets[0])} ile {name(result.targets[1])}: <b>{result.same ? "AYNI TAKIM" : "FARKLI TAKIM"}</b>
          </span>
        </div>
      );
    case "SPIRIT":
    case "SCOUT":
      return (
        <div className={`result seer ${isEvil(result.role) ? "bad" : "good"}`}>
          <RoleArt role={result.role} size={96} />
          <span>
            {name(result.target)}: <b>{ROLES[result.role].label.toLocaleUpperCase("tr")}</b>
          </span>
        </div>
      );
    case "SHAVE":
      return result.role === "VAMPIR_TAKIMI" ? (
        <div className="result bad">
          ✂️ <b>{name(result.target)}</b> vampir takımından! Duktur ya da Fedai seni kurtarmazsa sabah öleceksin.
        </div>
      ) : (
        <div className="result seer good">
          <RoleArt role={result.role} size={96} />
          <span>
            {name(result.target)}: <b>{ROLES[result.role].label.toLocaleUpperCase("tr")}</b>
          </span>
        </div>
      );
    case "CURSE":
      return (
        <div className="result">
          Büyülediğin: <b>{name(result.target)}</b>. Polis bu gece ona bakarsa tersini görür.
        </div>
      );
    case "CAFE":
      return <div className="result">☕ Kahveci seni bu gece kahveye kapattı. Hamlen sayılmadı ama kimse de sana dokunamadı.</div>;
    case "MISSED":
      return (
        <div className="result">
          ☕ <b>{name(result.target)}</b> bu gece kahvedeydi; hamlen boşa gitti.
        </div>
      );
  }
}

/** Tek dokunuşla yazılan hazır cümleler (süre kısa). */
const LETTER_IDEAS = ["Senden şüpheleniyorum.", "Sana güveniyorum.", "Dün gece seni gördüm.", "Bugün dikkatli ol."];

/** Postacı'nın mektubu. Alttaki listeden başka birine dokunursa mektubun sahibi değişir. */
function LetterForm({ to, onSend }: { to: string; onSend: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form
      className="letter-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onSend(text);
      }}
    >
      <label>
        Mektup kime: <b>{to}</b>
        <textarea value={text} rows={3} maxLength={MAX_LETTER_LENGTH} placeholder="Mektubunu yaz…" onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="letter-ideas">
        {LETTER_IDEAS.map((idea) => (
          <button key={idea} type="button" className="btn small-btn" onClick={() => setText(idea)}>
            {idea}
          </button>
        ))}
      </div>
      <button className="btn primary" disabled={!text.trim()}>
        Mektubu gönder
      </button>
    </form>
  );
}

function WatchResult({ target, seen, name }: { target: PlayerId; seen: PlayerId | null; name: (id: PlayerId) => string }) {
  return (
    <div className="result">
      Bu gece {name(target)} kişisine {seen ? <><b>{name(seen)}</b> geldi.</> : "kimse gelmedi."}
    </div>
  );
}
