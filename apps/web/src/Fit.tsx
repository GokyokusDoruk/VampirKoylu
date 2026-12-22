// Ortalanmış sahne: içerik ekrana sığmıyorsa sığana kadar küçülür (küçük telefon, uzun ad, yatay ekran, büyük yazı).
import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Bundan fazla küçültülmez; yine sığmazsa ekran kaydırılır. Düğme varsa parmakla basılabilir boyda kalır. */
const MIN_SCALE = 0.5;
const MIN_SCALE_WITH_BUTTON = 0.76;

export function Center({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = outer.current;
    const el = inner.current;
    if (!box || !el) return;
    const fit = () => {
      const screen = box.closest(".screen");
      const bottom = screen ? parseFloat(getComputedStyle(screen).paddingBottom) : 0;
      const room = window.innerHeight - (box.getBoundingClientRect().top + window.scrollY) - bottom;
      el.style.setProperty("zoom", "1");
      // Küçülünce genişlik de açılır ve satırlar kısalır; birkaç adımda en büyük sığan ölçü bulunur.
      const min = el.querySelector("button") ? MIN_SCALE_WITH_BUTTON : MIN_SCALE;
      let scale = 1;
      for (let i = 0; i < 4 && scale > min; i++) {
        const height = el.getBoundingClientRect().height;
        if (height <= room + 0.5) break;
        scale = Math.max(min, scale * Math.min(0.98, room / height));
        el.style.setProperty("zoom", String(scale));
      }
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    for (const child of el.children) watch.observe(child);
    window.addEventListener("resize", fit);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", fit);
    };
  });
  return (
    <div className="center-fit" ref={outer}>
      <div className="center-col" ref={inner}>
        {children}
      </div>
    </div>
  );
}
