import { useCallback, useState } from "react";
import { Intro } from "./Intro.tsx";
import { HomeScreen } from "./screens/HomeScreen.tsx";
import { GameScreen } from "./screens/GameScreen.tsx";
import { LobbyScreen } from "./screens/LobbyScreen.tsx";
import { ProfileScreen } from "./screens/ProfileScreen.tsx";
import { loadProfile, loadSession, saveProfile, saveSession, type Profile, type Session } from "./storage.ts";
import { useRoom } from "./useRoom.ts";
import { LangToggle, t, useLang } from "./i18n/index.tsx";

const codeFromUrl = () => new URLSearchParams(location.search).get("kod")?.replace(/\D/g, "").slice(0, 4) ?? "";

export function App() {
  useLang(); // dil değişince bütün ekran yeniden çizilir
  return (
    <>
      <LangToggle />
      <Screens />
    </>
  );
}

function Screens() {
  const [profile, setProfile] = useState<Profile | null>(loadProfile);
  const [editing, setEditing] = useState(false);
  const [session, setSession] = useState<Session | null>(loadSession);
  const [notice, setNotice] = useState<string | null>(null);
  const [intro, setIntro] = useState(true);
  const endIntro = useCallback(() => setIntro(false), []);

  const startSession = (s: Session) => {
    saveSession(s);
    setNotice(null);
    setSession(s);
  };
  const endSession = useCallback((reason: string | null) => {
    saveSession(null);
    setSession(null);
    setNotice(reason);
    if (location.search) history.replaceState(null, "", "/");
  }, []);

  if (intro) return <Intro onDone={endIntro} withSound={!session} />;
  if (!profile || editing) {
    return (
      <ProfileScreen
        initial={profile}
        onDone={(p) => {
          saveProfile(p);
          setProfile(p);
          setEditing(false);
        }}
      />
    );
  }
  if (session) return <Room key={`${session.code}:${session.token}`} session={session} onEnd={endSession} />;
  return (
    <HomeScreen
      profile={profile}
      initialCode={codeFromUrl()}
      notice={notice}
      onSession={startSession}
      onEditProfile={() => setEditing(true)}
    />
  );
}

function Room({ session, onEnd }: { session: Session; onEnd: (reason: string | null) => void }) {
  const room = useRoom(session, onEnd);
  if (room.conn === "replaced") {
    return (
      <main className="screen center">
        <section className="card stack">
          <p>{t("Oyun başka bir sekmede açık.")}</p>
          <button className="btn primary" onClick={room.reclaim}>
            {t("Burada devam et")}
          </button>
        </section>
      </main>
    );
  }
  if (room.view?.game && room.view.status !== "LOBBY") return <GameScreen room={room} view={room.view} onLeave={() => onEnd(null)} />;
  return <LobbyScreen room={room} onLeave={() => onEnd(null)} />;
}
