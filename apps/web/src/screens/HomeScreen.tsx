import { useState } from "react";
import { createRoom, joinRoom } from "../api.ts";
import { Avatar } from "../Avatar.tsx";
import type { Profile, Session } from "../storage.ts";
import { serverText, t } from "../i18n/index.tsx";

interface Props {
  profile: Profile;
  initialCode: string;
  notice: string | null;
  onSession: (s: Session) => void;
  onEditProfile: () => void;
}

export function HomeScreen({ profile, initialCode, notice, onSession, onEditProfile }: Props) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: "create" | "join") => {
    setBusy(kind);
    setError(null);
    try {
      const res = kind === "create" ? await createRoom(profile) : await joinRoom(code, profile);
      onSession({ code: res.code, token: res.token, playerId: res.playerId });
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <main className="screen center">
      <h1 className="logo small">{t("Vampir Köylü")}</h1>
      <button className="me" onClick={onEditProfile}>
        <Avatar name={profile.name} src={profile.avatar} size={44} />
        <span>{profile.name}</span>
        <span className="muted">{t("düzenle")}</span>
      </button>
      {notice && <p className="notice">{serverText(notice)}</p>}
      <section className="card stack">
        <button className="btn primary big" disabled={busy !== null} onClick={() => void run("create")}>
          {busy === "create" ? t("Oda kuruluyor…") : t("Oyun Kur")}
        </button>
        <div className="divider"><span>{t("veya")}</span></div>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 4) void run("join");
          }}
        >
          <label className="field">
            <span>{t("Oda kodu")}</span>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              pattern="\d{4}"
              placeholder="0000"
              autoComplete="off"
            />
          </label>
          <button className="btn" disabled={code.length !== 4 || busy !== null}>
            {busy === "join" ? t("Bağlanılıyor…") : t("Oyuna Bağlan")}
          </button>
        </form>
        {error && <p className="error">{serverText(error)}</p>}
      </section>
    </main>
  );
}
