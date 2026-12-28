import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Capacitor } from "@capacitor/core";
import { KeepAwake } from "@capacitor-community/keep-awake";
import { MAX_LETTER_LENGTH, MUSIC_CUES, ROLES, ghostHeat, isEvil, SKIP_VOTE, type GhostColor, type InfoNote, type VoteVerdict, type NightTurnKind, type RevealCategory, type RevealFrame, type RoleId, type ClientMessage, type GameAction, type PhaseView, type PlayerId, type PlayerView, type PoliceDuty, type PublicPlayer, type SeerResult, type ShavedRole } from "@vk/engine";
import { Avatar } from "../Avatar.tsx";
import { BotChat, BotRecapList, BotTag } from "../BotChat.tsx";
import { Center } from "../Fit.tsx";
import { LeaveButton } from "../LeaveButton.tsx";
import { RoleArt } from "../RoleArt.tsx";
import { Snake } from "../Snake.tsx";
import { BigFace, Mystery } from "../Mystery.tsx";
import { music } from "../music.ts";
import { isNarrationUnlocked, narrationFailed, onNarrationUnlock, preloadNarration, ttsSupported, unlockNarration } from "../narrator.ts";
import { listOf, revealLabel, rich, roleInfo, roleName, serverText, t, turnPrompt, up, getLang } from "../i18n/index.tsx";
import type { TextKey } from "../i18n/en.ts";
import type { RoomState } from "../useRoom.ts";

const GRACE_MS = 2 * 60_000;

/** Bu telefonda adı yeşil yazılacaklar: tarikat üyesine üyeler (kendisi dahil), Tarikatçı'ya tarikatı. Başkasında boş. */
const CultContext = createContext<readonly PlayerId[]>([]);

/** Berber'in tıraş edip rolünü öğrendikleri: yalnızca onun ekranında adın altında yazar. */
const ShavedContext = createContext<Readonly<Record<PlayerId, ShavedRole>>>({});

/** Polis'in sorguladıklarının son sonucu: yalnızca onun ekranında adın altında yazar. */
const SeenContext = createContext<Readonly<Record<PlayerId, SeerResult>>>({});

/** Yarasa'nın öğrendiği roller: yalnızca vampir takımının ekranında adın altında yazar. */
const ScoutedContext = createContext<Readonly<Record<PlayerId, RoleId>>>({});

/** Bu telefonun sahibinin bildiği takımlar: vampir takımı kırmızı, diğerleri yeşil. */
const SidesContext = createContext<Readonly<Record<PlayerId, SeerResult>>>({});

const teamText = (team: SeerResult) => (team === "VAMPIR" ? t("Vampir takımı") : t("Köylü takımı"));
const shavedLabel = (role: ShavedRole) => (role === "VAMPIR_TAKIMI" ? teamText("VAMPIR") : roleName(role));

/** Polis'in sonucu neden yanlış olabilir; yalnızca o rol oyundaysa yazar. */
function seerDoubt(result: SeerResult, { wolf, curse }: { wolf: boolean; curse: boolean }): string | null {
  if (result === "VAMPIR") {
    if (!curse) return null;
    return wolf ? t("Büyülenmiş Kurt Adam veya köylü de olabilir.") : t("Büyülenmiş köylü de olabilir.");
  }
  if (wolf && curse) return t("Kurt Adam veya büyülenmiş vampir de olabilir.");
  if (wolf) return t("Kurt Adam da olabilir.");
  return curse ? t("Büyülenmiş vampir de olabilir.") : null;
}

function PName({ id, children }: { id: PlayerId; children: ReactNode }) {
  const shaved = useContext(ShavedContext)[id];
  const seen = useContext(SeenContext)[id];
  const side = useContext(SidesContext)[id];
  const scouted = useContext(ScoutedContext)[id];
  const cult = useContext(CultContext).includes(id);
  return (
    <span className={side ? (side === "VAMPIR" ? "side-bad" : "side-good") : cult ? "cult-name" : undefined}>
      {children}
      {cult && " 🕯️"}
      {scouted && <small className="shaved">🦇 {roleName(scouted)}</small>}
      {shaved && <small className="shaved">✂️ {shavedLabel(shaved)}</small>}
      {seen && <small className={`seen ${seen === "VAMPIR" ? "bad" : "good"}`}>👮 {teamText(seen)}</small>}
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
        <div className={`role-only-name${ROLES[game.me.role].team === "VAMPIR" ? " vamp" : ""}`}>{roleName(game.me.role)}</div>
        <p className="role-only-desc">{roleInfo(game.me.role)}</p>
        {game.me.gamble && <p className="role-only-note">{t("🎲 Doğru tahminin: {hits} / {need}", { hits: game.me.gamble.hits, need: game.me.gamble.need })}</p>}
        {game.me.cult && <p className="role-only-note">{t("🕯️ Tarikatında {n} kişi var, {left} kişi kaldı", { n: game.me.cult.members.length, left: game.me.cult.left })}</p>}
        {game.me.cultMates.length > 0 && <p className="role-only-note cult-name">{t("🕯️ Tarikattasın")}</p>}
        {game.me.note && <p className="role-only-note">{noteText(game.me.note, (id) => byId(id)?.name ?? "?")}</p>}
        {game.me.role === "SEVGILI" &&
          game.me.knownAllies.map((id) => <PartnerLine key={id} name={byId(id)?.name ?? "?"} avatar={avatarOf(id)} />)}
        </Center>
      </main>
    );
  }

  const leaveButton = (
    <LeaveButton
      view={view}
      className="leave-top"
      onLeave={() => {
        room.send({ t: "LEAVE" });
        onLeave();
      }}
    />
  );

  if (view.paused && !view.me.isHost) {
    const host = players.find((p) => p.isHost);
    return (
      <main className={`screen game ${dark ? "night" : "day"}`}>
        {leaveButton}
        <Center>
          <p className="label-lg">{t("OYUN DURDU")}</p>
          <Avatar name={host?.name ?? "?"} src={host && avatarOf(host.id)} size={120} dim />
          <h1 className="title">{t("Oda kurucusu {name} çıktı", { name: host?.name ?? "?" })}</h1>
          <p className="lead pulse">{t("Geri dönmesi bekleniyor…")}</p>
          <p className="muted">{t("Döndüğünde oyun kaldığı saniyeden devam eder.")}</p>
        </Center>
      </main>
    );
  }

  return (
    <main className={`screen game ${dark ? "night" : "day"}`} {...hold.handlers}>
      {leaveButton}
      {room.conn !== "open" && <div className="banner warn">{t("Bağlantı koptu, yeniden bağlanılıyor…")}</div>}
      {view.me.isNarrator && <NarratorBar />}
      {/* Çoban seçimini yapana kadar ölmüş sayılmaz. */}
      {!game.me.alive && phase.kind !== "GAME_OVER" && !(phase.kind === "DEATH_CHAIN" && phase.shepherd?.amCoban) && (
        <div className="banner dead">
          <div className="dead-title">{t("☠ VEFAT ETTİN")}</div>
          {view.me.isNarrator
            ? t("Anlatıcı sensin: anonslar ve müzik bu telefondan çaldığı için telefonunu açık tut.")
            : t("Artık oy veremezsin ama gündüzleri isimleri boyayıp ipucu verebilirsin.")}
          <div className="dead-actions">
            <button className="btn small-btn" onClick={() => setSnakeOpen(true)}>{t("🐍 Yılan oyna")}</button>
            {view.snakeBest && <span className="muted">{t("En yüksek: {name} — {score}", { name: view.snakeBest.name, score: view.snakeBest.score })}</span>}
          </div>
        </div>
      )}
      {snakeOpen && !game.me.alive && (
        <Snake best={view.snakeBest} onScore={(score) => score > 0 && room.send({ t: "SNAKE_SCORE", score })} onClose={() => setSnakeOpen(false)} />
      )}

      <div className="phase-fade" key={phaseKey(phase)}>
      <SidesContext value={game.me.sides}>
      <ScoutedContext value={game.me.scouted}>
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
        onPlayAgain={() => room.send({ t: "PLAY_AGAIN" })}
        onKick={(id) => room.send({ t: "KICK", playerId: id })}
        ghosts={room.ghosts}
        onGhost={(target, color) => room.send({ t: "GHOST_TAP", target, color })}
      />
      </CultContext>
      </SeenContext>
      </ShavedContext>
      </ScoutedContext>
      </SidesContext>
      </div>

      {room.error && (
        <p className="toast" role="alert">
          {serverText(room.error)}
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
  ghosts: RoomState["ghosts"];
  onGhost: (id: PlayerId, color: GhostColor) => void;
}

function PhaseBody({ phase, view, now, act, byId, avatarOf, onPlayAgain, onKick, ghosts, onGhost }: BodyProps) {
  const game = view.game!;
  const name = (id: PlayerId) => byId(id)?.name ?? "?";
  const left = "endsAt" in phase && phase.endsAt !== null ? phase.endsAt - now : null;

  switch (phase.kind) {
    case "SETUP": {
      if (phase.step === "LOOK_ROLE") {
        return (
          <Center>
            <h1 className="title">{t("Rolüne bak")}</h1>
            <RoleCard role={game.me.role}>
              {game.me.role === "SEVGILI" && game.me.knownAllies.map((id) => <PartnerLine key={id} name={name(id)} avatar={avatarOf(id)} />)}
            </RoleCard>
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? t("Diğerleri bekleniyor…") : t("Gördüm")}
            </button>
          </Center>
        );
      }
      if (phase.step === "VAMPIRES_LOOK" && phase.reveal) {
        return (
          <Center>
            <h1 className="title">{t("Diğer vampirlerle tanış")}</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
            {phase.reveal.length === 0 && <p className="muted">{t("Bu oyunda tek vampir sensin.")}</p>}
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? t("Diğerleri bekleniyor…") : t("Gördüm")}
            </button>
            <Countdown ms={left} />
          </Center>
        );
      }
      if (phase.step === "LOVERS_LOOK" && phase.reveal) {
        return (
          <Center>
            <h1 className="title">{t("Sevgilinle tanış")}</h1>
            <PeopleRow ids={phase.reveal} name={name} avatarOf={avatarOf} />
            <button className="btn primary big" disabled={phase.acknowledged} onClick={() => act({ type: "ACK_ROLE" })}>
              {phase.acknowledged ? t("Diğerleri bekleniyor…") : t("Gördüm")}
            </button>
            <Countdown ms={left} />
          </Center>
        );
      }
      if (phase.step === "WAKE") return <Center><h1 className="title">{t("Gözlerini aç")}</h1></Center>;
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
            <div className="big-banner">{t("SARHOŞ")}</div>
            <p className="lead">{many ? t("Bugün oy kullanamazlar.") : t("Bugün oy kullanamaz.")}</p>
          </Center>
        );
      }
      if (phase.stage === "INTRO") {
        return (
          <Center>
            <h1 className="title big-title">{t("GÜNDÜZ BAŞLADI")}</h1>
          </Center>
        );
      }
      if (phase.stage === "DEFENSE" && phase.defended) {
        return (
          <Center>
            <div className="big-banner">{t("AVUKAT MÜVEKKİLİNİ SEÇTİ")}</div>
            <Avatar name={name(phase.defended)} src={avatarOf(phase.defended)} size={130} />
            <h1 className="title big-title">{name(phase.defended)}</h1>
            <p className="lead">{t("Bu gündüz asılamaz; kimse ona oy veremez.")}</p>
            <p className="muted">{t("Verilen oylar geri verildi. Tartışma sürüyor.")}</p>
          </Center>
        );
      }
      if (phase.stage === "MAIL") {
        return (
          <Center>
            <RoleArt role="POSTACI" size={150} />
            <h1 className="title big-title">{t("MEKTUP VAR")}</h1>
            <p className="lead">{t("Postacı bu gece birine mektup bıraktı. Birazdan okunacak…")}</p>
          </Center>
        );
      }
      if (phase.stage === "LETTER" && phase.letter) {
        const { to, text } = phase.letter;
        return (
          <Center>
            <p className="label-lg">{t("📮 MEKTUP VAR")}</p>
            <Avatar name={name(to)} src={avatarOf(to)} size={110} />
            <h1 className="title">{name(to)}</h1>
            <blockquote className="letter">{text}</blockquote>
            <p className="muted">{t("Kimin yazdığı bilinmiyor.")}</p>
          </Center>
        );
      }
      return (
        <>
          <header className="phase-head">
            <span className="label">{t("GÜNDÜZ {n}", { n: game.round })}</span>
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
            <CafeNote ids={phase.cafeGuests} name={name} />
            <h1 className="title">{t("Polis ile tanış")}</h1>
            <PeopleRow ids={mates.filter((m) => m.role === "POLIS").map((m) => m.id)} name={name} avatarOf={avatarOf} />
            <p className="muted">{t("Sen Yedek Polis'sin. Bu gece görev Polis'te. O görevini yapamazsa sen devralırsın.")}</p>
            <Countdown ms={left} />
          </Center>
        );
      }
      if (!mt) return <EyesClosed label={game.me.alive ? undefined : t("Gece · {turn} sırası", { turn: t(ROLES_TURN[phase.turn]) })} />;
      return (
        <>
          <header className="phase-head">
            <span className="label">{t("GECE · {turn}", { turn: t(ROLES_TURN[phase.turn]) })}</span>
            <Countdown ms={left} big />
          </header>
          <PoliceMates mates={mates} name={name} />
          <PoliceDutyBanner duty={phase.policeDuty} />
          <CafeNote ids={phase.cafeGuests} name={name} />
          <NightPicker mt={mt} cafeGuests={phase.cafeGuests} title={turnPrompt(phase.turn)} left={left} name={name} avatarOf={avatarOf} act={act} doubts={game.doubts} turn={phase.turn} />
        </>
      );
    }

    case "NIGHT_CHAOS": {
      if (phase.stage === "INTRO") {
        return (
          <Center>
            <h1 className="title big-title">{t("KAOS GECESİ")}</h1>
            <p className="lead">{t("Herkes aynı anda seçim yapıyor.")}</p>
          </Center>
        );
      }
      const mt = phase.myTurn;
      if (phase.stage === "RESULT") {
        if (mt?.result) {
          return (
            <Center>
              <h1 className="title">{t("Gece bitiyor…")}</h1>
              {phase.policeDuty === "CAFE" && <div className="banner warn">{t("Amirin kahvedeydi. Bu gece sorguyu sen yaptın.")}</div>}
              <ResultCard result={mt.result} name={name} doubts={game.doubts} />
            </Center>
          );
        }
        return (
          <Center>
            <h1 className="title">{t("Gece bitiyor…")}</h1>
          </Center>
        );
      }
      if (!mt) return <EyesClosed label={t("Gece")} />;
      // Herkeste aynı başlık: ekran rolü ele vermez.
      return (
        <>
          <header className="phase-head">
            <span className="label">{t("KAOS GECESİ")}</span>
            <Countdown ms={left} big />
          </header>
          <PoliceMates mates={phase.policeMates} name={name} />
          <PoliceDutyBanner duty={phase.policeDuty} />
          <NightPicker mt={mt} title={t("Gece seçimini yap")} left={left} name={name} avatarOf={avatarOf} act={act} doubts={game.doubts} turn={mt.turn} />
        </>
      );
    }

    case "DAWN":
      if (phase.stage === "WAKE") {
        return (
          <Center>
            <h1 className="title big-title">{t("Herkes gözünü açsın")}</h1>
            <p className="lead">{t("Gece bitti.")}</p>
          </Center>
        );
      }
      return (
        <Center>
          <h1 className="title">{t("Sabah oldu")}</h1>
          {phase.doctorSaved && <div className="big-banner good">{t("DOKTOR KURTARDI")}</div>}
          {phase.nobodyDied && <p className="lead">{t("Bu gece kimse ölmedi.")}</p>}
          {!phase.doctorSaved && !phase.nobodyDied && <p className="lead">{t("Bu gece biri öldü…")}</p>}
        </Center>
      );

    case "DEATH_CHAIN": {
      const rv = phase.revenge;
      if (rv?.target) return <Chosen title={t("YANINDA GÖTÜRÜYORSUN")} id={rv.target} left={left} name={name} avatarOf={avatarOf} />;
      if (rv && rv.amEniste) {
        return (
          <>
            <header className="phase-head">
              <span className="label">{t("KÜÇÜK ENİŞTE")}</span>
              <Countdown ms={left} big />
            </header>
            <h1 className="title">{t("Sinirlendin! Kimi yanında götüreceksin?")}</h1>
            <p className="muted center-text">{t("Süre biterse kimseyi götüremezsin. Duktur'un koruması işe yaramaz.")}</p>
            <p className="muted center-text">{t("Dokunduğun kişi 3 saniye sonra ölür; geri dönüş yok.")}</p>
            <TenseCountdown ms={left} />
            <PickGrid ids={rv.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "REVENGE_PICK", target: id })} />
          </>
        );
      }
      if (rv) {
        return (
          <Center>
            <div className="big-banner bad">{t("KÜÇÜK ENİŞTE SİNİRLENDİ!")}</div>
            <Avatar name={name(rv.enisteId)} src={avatarOf(rv.enisteId)} size={110} />
            <h1 className="title">{name(rv.enisteId)}</h1>
            <p className="lead">{t("birini yanında götürecek…")}</p>
            <Countdown ms={left} big />
            <TenseCountdown ms={left} />
          </Center>
        );
      }
      const sh = phase.shepherd;
      if (sh?.target) return <Chosen title={t("AFİŞE EDİYORSUN")} id={sh.target} left={left} name={name} avatarOf={avatarOf} />;
      if (sh?.amCoban) {
        return (
          <>
            <header className="phase-head">
              <span className="label">{t("ÇOBAN")}</span>
              <Countdown ms={left} big />
            </header>
            <h1 className="title">{t("Ölmeden önce kimi afişe edeceksin?")}</h1>
            <p className="muted center-text">{t("Seçtiğin kişinin rolü herkese açıklanır. Süre biterse kimse açıklanmaz.")}</p>
            <TenseCountdown ms={left} />
            <PickGrid ids={sh.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "SHEPHERD_PICK", target: id })} />
          </>
        );
      }
      if (sh) {
        return (
          <Center>
            <div className="big-banner">{t("{name} ÇOBANDI", { name: up(name(sh.cobanId)) })}</div>
            <Avatar name={name(sh.cobanId)} src={avatarOf(sh.cobanId)} size={110} />
            <p className="lead">{t("Ölmeden önce birini afişe edecek…")}</p>
            <Countdown ms={left} big />
            <TenseCountdown ms={left} />
          </Center>
        );
      }
      return <RevealFrameView frame={phase.frame} name={name} avatarOf={avatarOf} />;
    }

    case "GAME_OVER": {
      const res = phase.result;
      const title = { KOYLU: t("Köylüler kazandı!"), VAMPIR: t("Vampirler kazandı!"), KUMARBAZ: t("Kumarbaz kazandı!"), TARIKATCI: t("Tarikatçı kazandı!"), BERABERE: t("Kimse kazanamadı") }[res.winner];
      const won = res.winners.includes(view.me.id);
      return (
        <>
          <Center>
            <h1 className="title big-title">{title}</h1>
            <p className="lead">{won ? t("Kazandın 🎉") : t("Kaybettin")}</p>
          </Center>
          <section>
            <h2>{t("Roller")}</h2>
            <ul className="players">
              {view.players.map((p) => {
                const role = game.allRoles?.[p.id];
                return (
                  <li key={p.id}>
                    <Avatar name={p.name} src={avatarOf(p.id)} size={44} dim={p.alive === false} />
                    <span className="pname">{p.name} <BotTag level={p.bot} /></span>
                    <span className={role && isEvil(role) ? "tagx bad" : "tagx"}>{role ? roleName(role) : "—"}</span>
                    {role && <RoleArt role={role} size={34} />}
                  </li>
                );
              })}
            </ul>
          </section>
          {view.botRecap && <BotRecapList recap={view.botRecap} name={name} />}
          {view.me.isHost ? (
            <button className="btn primary big" onClick={onPlayAgain}>
              {t("Yeni oyun (lobiye dön)")}
            </button>
          ) : (
            <p className="muted center-text">
              {view.players.some((p) => p.isHost && !p.connected)
                ? t("Oda kurucusu {name} çıktı; geri dönmesi bekleniyor…", { name: view.players.find((p) => p.isHost)?.name ?? "?" })
                : t("Oda kurucusunun yeni oyunu açması bekleniyor…")}
            </p>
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
            <h1 className="title big-title">{t("OYLAMA BİTTİ")}</h1>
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
      const head = v ? <VoteVerdictText verdict={v} name={name} small /> : <p className="verdict-line">{t("KİMSE OY VERMEDİ")}</p>;
      if (r.kind === "ELIMINATED") {
        return (
          <Center>
            {head}
            <Mystery name={name(r.target)} src={avatarOf(r.target)} label={t("ÖLEN KİŞİ…")} />
            {phase.defense === "READY" && (
              <button className="btn primary big" onClick={() => act({ type: "DEFEND", target: r.target })}>
                {t("⚖️ {name} kurtulsun (tek hakkın)", { name: name(r.target) })}
              </button>
            )}
            {phase.defense === "USED" && <p className="lead">{t("⚖️ Kurtardın. Birazdan açıklanacak.")}</p>}
          </Center>
        );
      }
      return (
        <Center>
          {head}
          <p className="label-lg">{t("ÖLEN KİŞİ…")}</p>
          <h1 className="title big-title role-pop">{t("KİMSE ÖLMEDİ")}</h1>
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
      <p>{label ?? t("Gözlerini kapat")}</p>
    </div>
  );
}

/** Sırası geldi ama Kahveci onu kapattı. */
function InCafe({ left }: { left: number | null }) {
  return (
    <Center>
      <RoleArt role="KAHVECI" size={150} />
      <h1 className="title">{t("Kahvedesin")}</h1>
      <p className="lead">{t("Kahveci seni bu gece kahveye kapattı. Rolünü oynayamazsın ama kimse de sana dokunamaz.")}</p>
      <Countdown ms={left} />
    </Center>
  );
}

/** Gece uyanan herkes kahvedekinin kim olduğunu görür. */
function CafeNote({ ids, name }: { ids: PlayerId[]; name: (id: PlayerId) => string }) {
  return ids.map((id) => (
    <div key={id} className="banner warn">
      {t("☕ {name} kahveye kapatıldı; bu gece seçilemez.", { name: name(id) })}
    </div>
  ));
}

/** Yedek Polis görevi devraldı (ya da kaos gecesinde devralabilir). */
function PoliceDutyBanner({ duty }: { duty: PoliceDuty | null }) {
  if (!duty) return null;
  const text = {
    DEAD: t("Polis öldü. Görevini sen yap!"),
    CAFE: t("Amirin kahvede, sen görevdesin! Kimi sorgulayacağını sen seç."),
    MAYBE: t("Sen de birini seç. Amirin bu gece kahvedeyse sorguyu sen yapmış olursun."),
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
          {roleName(m.role)}: <b>{name(m.id)}</b>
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
          <span className="role-name">{roleName(role)}</span>
          <span className="role-desc">{roleInfo(role)}</span>
          {children}
        </>
      ) : (
        <span className="role-hidden">{t("Görmek için basılı tut")}</span>
      )}
    </button>
  );
}

function HoldHint() {
  return <p className="muted center-text small">{t("Rolün gündüz gizli kalır; kimse telefonunu kanıt olarak gösteremez.")}</p>;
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
  if (!ttsSupported()) return <div className="banner warn">{t("Bu tarayıcı sesli anonsu desteklemiyor.")}</div>;
  if (!on) {
    return (
      <button className="banner narrator btn-like" onClick={unlockNarration}>
        {t("🔇 Anlatıcı sesi kapalı — açmak için dokun")}
      </button>
    );
  }
  // Ses motoru uykuya geçtiyse (telefon kilidi, başka uygulama) tek dokunuşla geri açılır.
  if (audio.state !== "running") {
    return (
      <button className="banner narrator stopped btn-like" onClick={unlockNarration}>
        {t("⚠ Ses motoru durdu — açmak için dokun")}
      </button>
    );
  }
  if (narrationFailed()) {
    return (
      <button className="banner narrator stopped btn-like" onClick={unlockNarration}>
        {t("⚠ Anons okunamadı — sesi açmak için dokun")}
      </button>
    );
  }
  return (
    <div className="banner narrator">
      {t("🔊 Anlatıcı sensin — telefonunun sesini aç, ekranı kapatma.")}
      {audio.failures > 0 && <span className="muted"> · {t("{n} ses yüklenemedi", { n: audio.failures })}</span>}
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
  const name = (id: PlayerId) => (id === SKIP_VOTE ? t("Kimse ölmesin") : (view.players.find((p) => p.id === id)?.name ?? "?"));
  const votes = phase.votes;
  const heatOf = (id: PlayerId) => ghostHeat(ghosts.heat[id] ?? 0, Date.now() - ghosts.at);
  const amGhost = view.players.find((p) => p.id === me)?.alive === false;
  const votersFor = (id: PlayerId) => (votes ? Object.entries(votes).filter(([, t]) => t === id).map(([v]) => name(v)) : []);

  return (
    <>
      {view.game!.me.cultMates.length > 0 && <p className="center-text cult-name">{t("🕯️ Tarikattasın. 🕯️ işaretliler tarikat üyeleri; lideri kimse bilmez.")}</p>}
      {phase.drunk && <div className="banner warn">{t("Sarhoşsun! Bugün oy kullanamazsın.")}</div>}
      {phase.silenced.includes(me) && <div className="banner warn">{t("Kaynana seni susturdu! Bugün konuşamazsın ama oy verebilirsin.")}</div>}
      {phase.silenced.some((id) => id !== me) && (
        <p className="center-text day-mark">{t("🤫 {names} bugün konuşamaz.", { names: phase.silenced.filter((id) => id !== me).map(name).join(", ") })}</p>
      )}
      {phase.gossiped.length > 0 && <p className="center-text day-mark">{t("🗣️ {names} hakkında dedikodu var: fazladan oyla başlıyor.", { names: phase.gossiped.map(name).join(", ") })}</p>}
      {phase.singers.includes(me) && <div className="banner warn">{t("🎤 Türkücü seni seçti! Bugün yalnızca şarkı söyleyerek konuşabilirsin.")}</div>}
      {phase.singers.some((id) => id !== me) && (
        <p className="center-text day-mark">{t("🎤 {names} bugün yalnızca şarkı söyleyerek konuşabilir.", { names: phase.singers.filter((id) => id !== me).map(name).join(", ") })}</p>
      )}
      {phase.cuffs.map(([a, b]) =>
        a === me || b === me ? (
          <div key={a + b} className="banner warn">{t("🔗 {name} ile kelepçelisin! İlk oy vereniniz ikinizin de oyunu belirler.", { name: name(a === me ? b : a) })}</div>
        ) : (
          <p key={a + b} className="center-text day-mark">{t("🔗 {a} ile {b} kelepçeli: aynı kişiye oy verirler.", { a: name(a), b: name(b) })}</p>
        ),
      )}
      <TenseCountdown ms={phase.endsAt - now} />

      {phase.canFire && !confirmFire && (
        <button className="btn fire" onClick={() => setConfirmFire(true)}>
          {t("🔫 Ateş et (tek mermi)")}
        </button>
      )}
      {phase.canFire && confirmFire && (
        <div className="fire-confirm" role="alertdialog" aria-label={t("Ateş onayı")}>
          <p>{t("Emin misin? Onaylarsan herkese Avcı olduğun açıklanır; vazgeçemezsin.")}</p>
          <div>
            <button className="btn" onClick={() => setConfirmFire(false)}>
              {t("İptal")}
            </button>
            <button
              className="btn primary"
              onClick={() => {
                setConfirmFire(false);
                act({ type: "HUNTER_FIRE" });
              }}
            >
              {t("Ateş et")}
            </button>
          </div>
        </div>
      )}

      {phase.defended && <p className="center-text day-mark">{t("⚖️ {name} Avukat'ın müvekkili: bu gündüz ona oy verilemez.", { name: name(phase.defended) })}</p>}
      {phase.canDefend && !defending && (
        <button className="btn" onClick={() => setDefending(true)}>
          {t("⚖️ Müvekkil seç (tek hakkın)")}
        </button>
      )}
      {phase.canDefend && defending && (
        <div className="defend-box" role="dialog" aria-label={t("Müvekkil seç")}>
          <p>{t("Kimi savunuyorsun? Dokunduğun kişiye bugün oy verilemez ve bütün oylar geri verilir. Adın söylenmez.")}</p>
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
            {t("Vazgeç")}
          </button>
        </div>
      )}

      <p className="muted center-text">
        {phase.myVote ? t("Oyun: {name}", { name: name(phase.myVote) }) : phase.canVote ? t("Tartışma başlasın! Oy vermek için bir isme dokun; oy geri alınamaz.") : t("Tartışma başlasın!")}{" "}
        <b>{t("({voted}/{all} oy)", { voted: phase.votedCount, all: phase.eligibleCount })}</b>
      </p>
      {phase.decided && phase.votedCount < phase.eligibleCount && <p className="center-text day-mark">{t("Sonuç kesinleşti: kalan oylar değiştiremez, oylama bitiyor.")}</p>}

      {amGhost && (
        <div className="ghost-help">
          <b>{t("👻 Hayaletsin: yaşayanlara ipucu ver")}</b>
          <span>{t("Kimin ne olduğunu düşünüyorsan ismini boya. Ne kadar sık dokunursan renk o kadar canlanır. Kimin boyadığı görünmez.")}</span>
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
                  {p.id === me && <span className="muted"> {t("(sen)")}</span>} <BotTag level={p.bot} />
                  {!dead && phase.silenced.includes(p.id) && " 🤫"}
                  {!dead && phase.singers.includes(p.id) && " 🎤"}
                  {!dead && phase.cuffs.some((c) => c.includes(p.id)) && " 🔗"}
                  {!dead && phase.gossiped.includes(p.id) && " 🗣️"}
                  {p.id === phase.defended && " ⚖️"}
                  {heat !== 0 && <small className="ghost-word">{revealLabel(heat > 0 ? "KOYLU" : "VAMPIR")}</small>}
                  {voters.length > 0 && <small className="voters">← {voters.join(", ")}</small>}
                </span>
                {!dead && <VoteCount n={phase.tally[p.id] ?? 0} voters={phase.eligibleCount} />}
                {p.revealed && <span className={`tagx ${isEvil(p.revealed) ? "bad" : ""}`}>{revealLabel(p.revealed)}</span>}
                {!p.connected && !dead && <span className={`status${off >= GRACE_MS ? " late" : ""}`}>{t("koptu")}</span>}
              </button>
              {amGhost && !dead && (
                <span className="ghost-taps">
                  <button className="good" aria-label={t("{name} köylü", { name: p.name })} onClick={() => onGhost(p.id, "KOYLU")} />
                  <button className="bad" aria-label={t("{name} vampir", { name: p.name })} onClick={() => onGhost(p.id, "VAMPIR")} />
                </span>
              )}
              {view.me.isHost && !p.connected && !dead && off >= GRACE_MS && (
                <button className="btn small-btn" onClick={() => onKick(p.id)}>
                  {t("Oyundan çıkar")}
                </button>
              )}
            </li>
          );
        })}
        <li className={`skip-row${phase.myVote === SKIP_VOTE ? " voted" : ""}`}>
          <button className="row-btn" disabled={!phase.canVote} onClick={() => act({ type: "DAY_VOTE", target: SKIP_VOTE })}>
            <span className="skip-icon" aria-hidden="true" />
            <span className="pname">
              {t("Gündüz kimse ölmesin")}
              {votersFor(SKIP_VOTE).length > 0 && <small className="voters">← {votersFor(SKIP_VOTE).join(", ")}</small>}
            </span>
            <VoteCount n={phase.tally[SKIP_VOTE] ?? 0} voters={phase.eligibleCount} />
          </button>
        </li>
      </ul>

      {view.players.some((p) => p.bot) && <BotChat messages={view.botChat} name={name} />}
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
        <Mystery name={name(phase.hunterId)} src={avatarOf(phase.hunterId)} label={t("DİKKAT!")}>
          <div className="role-reveal role-pop">
            <RoleArt role="AVCI" size={200} />
            <div className="big-banner">
              {rich("{name} AVCIYDI{br}VE SİLAHINI DOĞRULTUYOR", { name: up(name(phase.hunterId)) })}
            </div>
          </div>
        </Mystery>
      </Center>
    );
  }
  if (!phase.amHunter) {
    return (
      <Center>
        <div className="big-banner bad">{t("AVCI NİŞAN ALIYOR")}</div>
        <Avatar name={name(phase.hunterId)} src={avatarOf(phase.hunterId)} size={110} />
        <h1 className="title">{name(phase.hunterId)}</h1>
        <p className="muted">{t("Tartışma durdu.")}</p>
        <Countdown ms={left} big />
        <TenseCountdown ms={left} />
      </Center>
    );
  }
  if (phase.target) return <Chosen title={t("ATEŞ EDİYORSUN")} id={phase.target} left={left} name={name} avatarOf={avatarOf} />;
  const targets = view.players.filter((p) => p.alive !== false && p.id !== view.me.id);
  return (
    <>
      <header className="phase-head">
        <span className="label">{t("NİŞAN AL")}</span>
        <Countdown ms={left} big />
      </header>
      <p className="muted center-text">{t("Vampiri vurursan yaşarsın; köylüyü vurursan ikiniz de ölürsünüz. Süre biterse mermin boşa gider.")}</p>
      <p className="muted center-text">{t("Dokunduğun kişiye 3 saniye sonra ateş edilir; geri dönüş yok.")}</p>
      <TenseCountdown ms={left} />
      <PickGrid ids={targets.map((p) => p.id)} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "HUNTER_TARGET", target: id })} />
    </>
  );
}

/** Anlatıcı telefonda, sunucunun istediği müziği çalar (yeniden bağlanınca aynı parçaya döner). */
function useNarratorMusic(view: PlayerView, clockOffset: number, conn: string) {
  const m = view.me.isNarrator ? view.music : null;
  const narrator = view.me.isNarrator;
  const lang = getLang();
  useEffect(() => {
    if (narrator) {
      music.preload(MUSIC_CUES);
      preloadNarration();
    }
  }, [narrator, lang]);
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

/** "BERABERLİK VAR — X ve Y" / "BERABERLİK YOK — Muhtar beraberliği bozdu". */
function VoteVerdictText({ verdict, name, small }: { verdict: VoteVerdict; name: (id: PlayerId) => string; small?: boolean }) {
  const tie = verdict.tied.length > 0;
  return (
    <div className={`verdict${small ? " small" : ""}`}>
      <p className="verdict-line">{tie ? t("BERABERLİK VAR") : t("BERABERLİK YOK")}</p>
      {verdict.muhtar && <p className="verdict-muhtar">{t(MUHTAR_TEXT[verdict.muhtar])}</p>}
      {tie && <p className="verdict-names">{listOf(verdict.tied.map((id) => (id === SKIP_VOTE ? t("Kimse ölmesin") : name(id))))}</p>}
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
const ROLE_WAS = {
  VAMPIR: "VAMPİRDİ",
  KOYLU: "KÖYLÜYDÜ",
  SEVGILI: "SEVGİLİYDİ",
  KUCUK_ENISTE: "KÜÇÜK ENİŞTEYDİ",
  AVCI: "AVCIYDI",
  BERBER: "BERBERDİ",
} as const satisfies Record<RevealCategory, TextKey>;


/** Veda listesinde "Köylü = Ad" biçimindeki rol adı. */
const FAREWELL_LABEL = {
  VAMPIR: "Vampir",
  KOYLU: "Köylü",
  SEVGILI: "Sevgili",
  KUCUK_ENISTE: "Küçük Enişte",
  AVCI: "Avcı",
  BERBER: "Berber",
} as const satisfies Record<RevealCategory, TextKey>;

/** Ölüm açıklamasının bir sahnesi (herkesin ekranında aynı). */
function RevealFrameView({ frame, name, avatarOf }: { frame: RevealFrame | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined }) {
  if (!frame) return <Center><p className="muted pulse">…</p></Center>;
  switch (frame.kind) {
    case "ROLE": {
      // Rol yazısının arkasında o rolün resmi belirir.
      const banner = (
        <div className="role-reveal role-pop">
          <RoleArt role={frame.category} size={200} />
          <div className={`big-banner ${isEvil(frame.category) ? "bad" : ""}`}>{t(ROLE_WAS[frame.category])}</div>
        </div>
      );
      if (frame.intro) {
        // Bulanık yüz, ad harf harf yazılır, yüz açılır, ardından rol.
        return (
          <Center>
            <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label={t("BİR OYUNCU ÖLDÜ…")}>
              {banner}
            </Mystery>
          </Center>
        );
      }
      return (
        <Center>
          <p className="label-lg">{t("BU OYUNCU ÖLDÜ")}</p>
          <BigFace name={name(frame.playerId)} src={avatarOf(frame.playerId)} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          {banner}
        </Center>
      );
    }
    case "SHEPHERD":
      return (
        <Center>
          <p className="label-lg">{t("{name} ÇOBANDI", { name: up(name(frame.playerId)) })}</p>
          <p className="lead">{t("Afişe ettiği kişi:")}</p>
          <Avatar name={name(frame.target)} src={avatarOf(frame.target)} size={110} />
          <h1 className="title big-title">{name(frame.target)}</h1>
          <RoleArt role={frame.role} size={110} />
          <div className={`big-banner role-pop ${isEvil(frame.role) ? "bad" : "good"}`}>{up(roleName(frame.role))}</div>
        </Center>
      );
    case "LOVER":
      return (
        <Center>
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label={t("SEVGİLİSİ DE…")}>
            <div className="big-banner bad">{rich("{name} DE{br}SEVGİLİYDİ{br}AŞKINDAN ÖLDÜ", { name: up(name(frame.playerId)) })}</div>
          </Mystery>
        </Center>
      );
    case "REMORSE":
      return (
        <Center>
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label={t("AVCI…")}>
            <div className="big-banner bad">{rich("VİCDAN AZABINA YENİLDİ{br}VE O DA ÖLDÜ")}</div>
          </Mystery>
        </Center>
      );
    case "SACRIFICE":
      return (
        <Center>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={130} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          <div className="big-banner role-pop">{rich("{name} İÇİN{br}KENDİNİ FEDA ETTİ", { name: up(name(frame.saved)) })}</div>
        </Center>
      );
    case "LAST_SHAVE":
      return (
        <Center>
          <RoleArt role="BERBER" size={120} />
          <div className="big-banner bad">{t("BERBER SON TIRAŞINI YAPTI")}</div>
          <Avatar name={name(frame.playerId)} src={avatarOf(frame.playerId)} size={110} />
          <h1 className="title big-title">{name(frame.playerId)}</h1>
          {frame.both && <p className="lead">{t("Vampirler de Berber'i seçti.")}</p>}
        </Center>
      );
    case "SHEPHERD_PICK":
      return null; // ayrı çizilir (geri sayım + seçim)
    case "REVENGE":
      return null; // REVENGE ayrı çizilir (geri sayım + seçim)
    case "NO_REVENGE":
      return (
        <Center>
          <h1 className="title">{t("Küçük Enişte")}</h1>
          <p className="lead">{t("kimseyi yanında götürmedi.")}</p>
        </Center>
      );
    case "ENISTE_TAKES":
      return (
        <Center>
          <div className="big-banner bad">{t("KÜÇÜK ENİŞTE YANINDA")}</div>
        </Center>
      );
    case "TOOK":
      return (
        <Center>
          <Mystery name={name(frame.playerId)} src={avatarOf(frame.playerId)} label={t("YANINDA GÖTÜRDÜ…")}>
            <div className="big-banner bad">{t("BU OYUNCU DA ÖLDÜ")}</div>
          </Mystery>
        </Center>
      );
    case "FAREWELL":
      return (
        <Center>
          <p className="label-lg">{frame.playerIds.length > 1 ? t("OYUNA VEDA ETTİLER") : t("OYUNA VEDA ETTİ")}</p>
          <ul className="people-row farewell">
            {frame.playerIds.map((id) => (
              <li key={id}>
                <Avatar name={name(id)} src={avatarOf(id)} size={frame.playerIds.length <= 2 ? 120 : frame.playerIds.length <= 4 ? 96 : 76} />
                <span className="farewell-line">
                  <b>{t(FAREWELL_LABEL[frame.labels[id] ?? "KOYLU"])}</b> = {name(id)}
                </span>
              </li>
            ))}
          </ul>
          <p className="label-lg">{t("YAŞAYAN VAMPİR SAYISI")}</p>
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
  const head = t("Gece {n}: ", { n: n.round });
  switch (n.kind) {
    case "KILL":
      return head + t("{name} adlı oyuncuyu hedef aldın", { name: name(n.target) });
    case "SAVE":
      return head + t("{name} adlı oyuncuyu kurtardın", { name: name(n.target) });
    case "SEER":
      return head + t(n.result === "VAMPIR" ? "{name} vampir takımından göründü" : "{name} köylü takımından göründü", { name: name(n.target) });
    case "WATCH":
      return n.seen
        ? head + t("{name} adlı oyuncuya {seen} uğradı", { name: name(n.target), seen: name(n.seen) })
        : head + t("{name} adlı oyuncuya kimse uğramadı", { name: name(n.target) });
    case "SACRIFICE":
      return head + t("{name} yerine kendini feda ettin", { name: name(n.target) });
    case "FORTUNE":
      return head + t(n.same ? "{a} ile {b} aynı takımda" : "{a} ile {b} farklı takımlarda", { a: name(n.targets[0]), b: name(n.targets[1]) });
    case "SPIRIT":
      return head + t("{name} aslında {role} rolündeydi", { name: name(n.target), role: roleName(n.role) });
    case "SCOUT":
      return `${head}${name(n.target)}: ${roleName(n.role)}`;
    case "CURSE":
      return head + t("{name} adlı oyuncuyu büyüledin", { name: name(n.target) });
    case "SHAVE":
      return n.role === "VAMPIR_TAKIMI" ? head + t("{name} vampir takımından çıktı", { name: name(n.target) }) : `${head}${name(n.target)}: ${roleName(n.role)}`;
    case "CAFE":
      return head + t("Kahveci seni kahveye kapattı");
    case "MISSED":
      return head + t("{name} kahvedeydi, hamlen boşa gitti", { name: name(n.target) });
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
        {rich("Sevgilin: {name}", { name: <b>{name}</b> })}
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
    <span className="vote-count" style={{ background: `hsl(${Math.round(120 * (1 - heat))} 70% 38%)` }} aria-label={t("{n} oy", { n })}>
      {n}
    </span>
  );
}

/** Sabah kumarı: canlı herkes aynı ekranı görür ki Kumarbaz belli olmasın. */
function BetTable({ bet, left, name, avatarOf, act }: { bet: DayPhase["bet"]; left: number | null; name: (id: PlayerId) => string; avatarOf: (id: PlayerId) => string | null | undefined; act: (a: GameAction) => void }) {
  if (!bet || bet.night) {
    return (
      <Center>
        <h1 className="title big-title">{t("KUMAR ZAMANI")}</h1>
        {bet?.lynch && bet.night && (
          <p className="lead">
            {rich("Asılacak: {name}", { name: <b>{name(bet.lynch)}</b> })}
            <br />
            {rich("Gece ölecek: {name}", { name: <b>{name(bet.night)}</b> })}
          </p>
        )}
        <p className="muted pulse">{bet ? t("Diğerleri bekleniyor…") : t("Yaşayanlar tahmin yapıyor…")}</p>
        <Countdown ms={left} />
      </Center>
    );
  }
  return (
    <>
      <header className="phase-head">
        <span className="label">{t("KUMAR ZAMANI")} · {bet.lynch ? "2" : "1"}/2</span>
        <Countdown ms={left} big />
      </header>
      <TenseCountdown ms={left} />
      <h1 className="title">{bet.lynch ? t("Bu gece kim öldürülecek?") : t("Bugün kim asılacak?")}</h1>
      <p className="muted center-text">{t("Herkes tahmin eder ama yalnızca Kumarbaz'ın tahmini sayılır.")}</p>
      <PickGrid key={bet.lynch ? "night" : "lynch"} ids={bet.options} name={name} avatarOf={avatarOf} onPick={(id) => act({ type: "BET", target: id })} />
    </>
  );
}

type Doubts = NonNullable<PlayerView["game"]>["doubts"];
type NightTurnView = NonNullable<Extract<PhaseView, { kind: "NIGHT" | "NIGHT_CHAOS" }>["myTurn"]>;

/** Gece seçimi (sıralı gece ve kaos): dokunulan kişi hemen seçilir. Sonuç, liste kaydırılmış olsa da üstte görünür. */
function NightPicker({
  mt,
  cafeGuests = [],
  title,
  left,
  name,
  avatarOf,
  act,
  turn,
  doubts,
}: {
  mt: NightTurnView;
  /** Listede soluk görünen, seçilemeyen kahvedekiler. */
  cafeGuests?: PlayerId[];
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
          {rich("🦇 Yarasa dün gece öğrendi: {name} {role}", { name: name(s.target), role: <b>{up(roleName(s.role))}</b> })}
        </div>
      ))}
      {mt.done ? (
        <div className="pick-done" role="status">
          {mt.result ? (
            <ResultCard result={mt.result} name={name} doubts={doubts} />
          ) : (
            <div className="result">
              {rich("Seçimin: {name}", { name: <b>{mt.myPick ? name(mt.myPick) : "—"}</b> })}
            </div>
          )}
        </div>
      ) : mt.options.length === 0 ? (
        <p className="muted center-text">{turn === "MEDYUM" ? t("Henüz ölen yok; bu gece konuşacak kimse yok.") : t("Bu gece seçebileceğin kimse yok.")}</p>
      ) : turn === "POSTACI" && mt.firstPick ? (
        <LetterForm to={name(mt.firstPick)} onSend={(text) => act({ type: "LETTER", text })} />
      ) : mt.firstPick ? (
        <div className="pick-done" role="status">
          <div className="result">
            {rich(turn === "VAMPIR" ? "Kurban oyun: {name}. Şimdi rolünü öğreneceğin kişiyi seç." : "İlk kişi: {name}. Şimdi ikinci kişiyi seç.", { name: <b>{name(mt.firstPick)}</b> })}
          </div>
        </div>
      ) : turn === "FALCI" || turn === "KELEPCECI" ? (
        <p className="muted center-text">{t("Sırayla iki kişiye dokun; seçimlerini değiştiremezsin.")}</p>
      ) : turn === "POSTACI" ? (
        <p className="muted center-text">{t("Önce mektubun sahibine dokun, sonra yaz. Mektup gündüz herkese okunur, adın söylenmez.")}</p>
      ) : (
        <p className="muted center-text">{t("Dokunduğun kişi hemen seçilir; değiştiremezsin.")}</p>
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
                {turn === "VAMPIR" && mt.myPick === id && <small className="ally mine">{t("Sen")}</small>}
              </button>
            </li>
          );
        })}
        {/* Medyum ölüleri seçer: kahvedeki zaten onun listesinde olmaz. */}
        {turn !== "MEDYUM" &&
          cafeGuests.map((id) => (
            <li key={id}>
              <button className="pick" disabled>
                <Avatar name={name(id)} src={avatarOf(id)} size={60} />
                <PName id={id}>{name(id)}</PName>
                <small>{t("☕ Kahvede")}</small>
              </button>
            </li>
          ))}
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
            {name(result.target)}: <b>{result.result === "VAMPIR" ? t("VAMPİR TAKIMINDAN") : t("KÖYLÜ TAKIMINDAN")}</b>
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
            {t("{a} ile {b}:", { a: name(result.targets[0]), b: name(result.targets[1]) })} <b>{result.same ? t("AYNI TAKIM") : t("FARKLI TAKIM")}</b>
          </span>
        </div>
      );
    case "SPIRIT":
    case "SCOUT":
      return (
        <div className={`result seer ${isEvil(result.role) ? "bad" : "good"}`}>
          <RoleArt role={result.role} size={96} />
          <span>
            {name(result.target)}: <b>{up(roleName(result.role))}</b>
          </span>
        </div>
      );
    case "SHAVE":
      return result.role === "VAMPIR_TAKIMI" ? (
        <div className="result bad">
          {rich("✂️ {name} vampir takımından! Duktur ya da Fedai seni kurtarmazsa sabah öleceksin.", { name: <b>{name(result.target)}</b> })}
        </div>
      ) : (
        <div className="result seer good">
          <RoleArt role={result.role} size={96} />
          <span>
            {name(result.target)}: <b>{up(roleName(result.role))}</b>
          </span>
        </div>
      );
    case "CURSE":
      return (
        <div className="result">
          {rich("Büyülediğin: {name}. Polis bu gece ona bakarsa tersini görür.", { name: <b>{name(result.target)}</b> })}
        </div>
      );
    case "CAFE":
      return <div className="result">{t("☕ Kahveci seni bu gece kahveye kapattı. Hamlen sayılmadı ama kimse de sana dokunamadı.")}</div>;
    case "MISSED":
      return (
        <div className="result">
          {rich("☕ {name} bu gece kahvedeydi; hamlen boşa gitti.", { name: <b>{name(result.target)}</b> })}
        </div>
      );
  }
}

/** Tek dokunuşla yazılan hazır cümleler (süre kısa). */
const LETTER_IDEAS = ["Senden şüpheleniyorum.", "Sana güveniyorum.", "Dün gece seni gördüm.", "Bugün dikkatli ol."] as const;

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
        {rich("Mektup kime: {name}", { name: <b>{to}</b> })}
        <textarea value={text} rows={3} maxLength={MAX_LETTER_LENGTH} placeholder={t("Mektubunu yaz…")} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="letter-ideas">
        {LETTER_IDEAS.map((idea) => (
          <button key={idea} type="button" className="btn small-btn" onClick={() => setText(t(idea))}>
            {t(idea)}
          </button>
        ))}
      </div>
      <button className="btn primary" disabled={!text.trim()}>
        {t("Mektubu gönder")}
      </button>
    </form>
  );
}

function WatchResult({ target, seen, name }: { target: PlayerId; seen: PlayerId | null; name: (id: PlayerId) => string }) {
  return (
    <div className="result">
      {seen ? rich("Bu gece {name} kişisine {seen} geldi.", { name: name(target), seen: <b>{name(seen)}</b> }) : t("Bu gece {name} kişisine kimse gelmedi.", { name: name(target) })}
    </div>
  );
}
