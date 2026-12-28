import { useRef, useState } from "react";
import { fileToAvatar } from "../avatar.ts";
import { Avatar } from "../Avatar.tsx";
import type { Profile } from "../storage.ts";
import { getLang, serverText, t } from "../i18n/index.tsx";

const MAX_NAME = 16;

export function ProfileScreen({ initial, onDone }: { initial: Profile | null; onDone: (p: Profile) => void }) {
  const [name, setName] = useState(initial?.name ?? "");
  const [avatar, setAvatar] = useState<string | null>(initial?.avatar ?? null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const trimmed = name.replace(/\s+/g, " ").trim();

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      setAvatar(await fileToAvatar(file));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <main className="screen center">
      <h1 className="logo">{getLang() === "en" ? <>Vampire<br />Village</> : <>{t("Vampir")}<br />{t("Köylü")}</>}</h1>
      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onDone({ name: trimmed, avatar });
        }}
      >
        <button type="button" className="avatar-pick" onClick={() => fileRef.current?.click()}>
          <Avatar name={trimmed || "?"} src={avatar} size={96} />
          <span>{avatar ? t("Fotoğrafı değiştir") : t("Profil fotoğrafı ekle")}</span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pick(e.target.files?.[0])} />
        <label className="field">
          <span>{t("Kullanıcı adı")}</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MAX_NAME}
            autoComplete="nickname"
            enterKeyHint="done"
            placeholder={t("Adın")}
            autoFocus={!initial}
          />
        </label>
        {error && <p className="error">{serverText(error)}</p>}
        <button className="btn primary" disabled={!trimmed}>{t("Devam")}</button>
      </form>
    </main>
  );
}
