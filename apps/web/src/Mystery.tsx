// Esrarengiz ölüm açıklaması: yüz bulanık/karanlık başlar, ad harf harf yazılır;
// ad tamamlanır tamamlanmaz yüz ortaya çıkar.
import { useEffect, useState, type ReactNode } from "react";
import { Avatar } from "./Avatar.tsx";

/** Ekrana sığan büyük avatar çapı (dikeyde genişliğe, yatayda yüksekliğe göre). */
export function useBigSize(): number {
  const calc = () => Math.max(120, Math.floor(Math.min(window.innerWidth * 0.8, window.innerHeight * 0.4, 320)));
  const [size, setSize] = useState(calc);
  useEffect(() => {
    const on = () => setSize(calc());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

const START_DELAY_MS = 500;
const TYPING_TOTAL_MS = 1600;

interface MysteryProps {
  name: string;
  src: string | null | undefined;
  /** Yüzün üstündeki küçük başlık. */
  label?: string;
  /** Ad tamamlanıp yüz açıldıktan sonra beliren içerik. */
  children?: ReactNode;
}

export function Mystery({ name, src, label, children }: MysteryProps) {
  const size = useBigSize();
  const chars = [...name];
  const [typed, setTyped] = useState(0);
  useEffect(() => {
    setTyped(0);
    const per = Math.min(140, TYPING_TOTAL_MS / Math.max(1, chars.length));
    let n = 0;
    let iv: ReturnType<typeof setInterval> | undefined;
    const t = setTimeout(() => {
      iv = setInterval(() => {
        n += 1;
        setTyped(n);
        if (n >= chars.length) clearInterval(iv);
      }, per);
    }, START_DELAY_MS);
    return () => {
      clearTimeout(t);
      if (iv) clearInterval(iv);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const revealed = typed >= chars.length;
  return (
    <>
      {label && <p className="label-lg">{label}</p>}
      <div className={`mystery-face ${revealed ? "shown" : "hidden"}`}>
        <Avatar name={name} src={src} size={size} />
      </div>
      <h1 className="title big-title mystery-name" aria-label={name}>
        <span>{chars.slice(0, typed).join("")}</span>
        <span className="ghost">{chars.slice(typed).join("")}</span>
      </h1>
      <div className={`mystery-after${revealed ? "" : " waiting"}`}>{children}</div>
    </>
  );
}

/** Yüzü baştan açık, büyük avatar (rol açıklaması sahnesi). */
export function BigFace({ name, src }: { name: string; src: string | null | undefined }) {
  return (
    <div className="mystery-face shown">
      <Avatar name={name} src={src} size={useBigSize()} />
    </div>
  );
}
