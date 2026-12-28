import { useEffect, useRef } from "react";
import { INTRO_SOUND } from "./sounds.ts";
import { t } from "./i18n/index.tsx";

/** Toplam süre (sn): ~10 sn açılış + son yazı 2.8 sn kalır, sonra uygulama açılır. */
const TOTAL_MS = 12800;

const STARS = Array.from({ length: 46 }, (_, i) => ({
  x: (i * 53.7 + (i % 5) * 11) % 100,
  y: (i * 31.3 + (i % 7) * 9) % 62,
  s: 1 + (i % 3),
  d: (i % 9) * 0.45,
}));

function Bat({ cls }: { cls: string }) {
  return (
    <svg className={`intro-bat ${cls}`} viewBox="0 0 64 28" aria-hidden="true">
      <path
        className="wing"
        d="M32 14 C28 4 18 0 2 3 C10 6 12 11 11 16 C16 12 21 13 25 20 C27 17 29 16 32 22 C35 16 37 17 39 20 C43 13 48 12 53 16 C52 11 54 6 62 3 C46 0 36 4 32 14Z"
      />
    </svg>
  );
}

/** withSound: oyunun ortasında yeniden açan oyuncunun telefonundan (ör. gece) ses çıkmasın diye kapatılır. */
export function Intro({ onDone, withSound }: { onDone: () => void; withSound: boolean }) {
  const sound = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    if (!withSound) return;
    sound.current = new Audio(INTRO_SOUND);
    sound.current.preload = "auto";
  }, [withSound]);
  // Tarayıcı sesi ancak dokunuşla açar: ilk dokunuş hem efekti çalar hem açılışı geçer.
  const tap = () => {
    void sound.current?.play().catch(() => undefined); // dosyası yoksa sessiz geçer
    onDone();
  };
  useEffect(() => {
    const id = setTimeout(onDone, TOTAL_MS);
    return () => clearTimeout(id);
  }, [onDone]);

  return (
    <div className="intro" role="presentation" onClick={tap}>
      <div className="intro-stars">
        {STARS.map((s, i) => (
          <i key={i} style={{ left: `${s.x}%`, top: `${s.y}%`, width: s.s, height: s.s, animationDelay: `${s.d}s` }} />
        ))}
      </div>

      <div className="intro-moon">
        <div className="moon-pale" />
        <div className="moon-red" />
      </div>

      <div className="intro-mist m1" />
      <div className="intro-mist m2" />

      <svg className="intro-village" viewBox="0 0 400 120" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path
          d="M0 120V92l22-8 18 10 10-26 14-12 14 12 8 24 26-14 20 8V58l12-12 12 12v34l30-10 16-22 10-36 12 36 10 22 28 10 14-16 22-4 16 14 24-2 18 22 20 6v32Z"
          fill="#07040a"
        />
        <path d="M118 62h12v8h-12zM262 74h10v8h-10z" fill="#e6a23c" opacity=".55" />
      </svg>

      <Bat cls="b1" />
      <Bat cls="b2" />
      <Bat cls="b3" />
      <Bat cls="b4" />

      <div className="intro-flash" />

      <div className="intro-stage">
        <p className="intro-line l1">
          <span className="intro-brand">DorukPlays</span>
          <span className="intro-sub">{t("gururla sunar")}</span>
        </p>
        <p className="intro-line l2">
          {t("Hepiniz iyi ki varsınız,")}
          <br />
          <strong>{t("hoş geldiniz")}</strong>
        </p>
        <div className="intro-line l3">
          <h1 className="intro-title">{t("Vampir Köylü")}</h1>
          <p className="intro-tag">{t("Köy uyur… vampirler uyanır.")}</p>
        </div>
      </div>

      <div className="intro-vignette" />
      <button
        className="intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          tap();
        }}
      >
        {t("Geç")}
      </button>
    </div>
  );
}
