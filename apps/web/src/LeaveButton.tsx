// "Odadan ayrıl": önce sorar. Kurucu ayrılırsa oda herkes için kapanır.
import { useRef } from "react";
import type { PlayerView } from "@vk/engine";
import { t } from "./i18n/index.tsx";

export function LeaveButton({ view, onLeave, className = "btn ghost" }: { view: PlayerView; onLeave: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const playing = view.status === "IN_GAME";
  const text = view.me.isHost
    ? playing
      ? t("Odayı sen kurdun: ayrılırsan oyun sonlanır ve herkes ana sayfaya döner.")
      : t("Odayı sen kurdun: ayrılırsan oda kapanır ve herkes ana sayfaya döner.")
    : playing && view.game?.me.alive
      ? t("Ayrılırsan bu oyunda ölmüş sayılırsın; oyun sensiz sürer.")
      : t("Ana sayfaya döneceksin.");
  return (
    <>
      <button className={className} onClick={() => ref.current?.showModal()}>
        {t("Odadan ayrıl")}
      </button>
      {/* Basılı tutunca rolü gösteren alan, pencereye dokunmayı almasın. */}
      <dialog ref={ref} className="role-dialog" aria-label={t("Odadan ayrıl")} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="role-dialog-body">
          <h3>{t("Odadan ayrıl")}</h3>
          <p className="center-text">{text}</p>
          <button className="btn primary" onClick={onLeave}>
            {t("Evet, ayrıl")}
          </button>
          <button className="btn" onClick={() => ref.current?.close()}>
            {t("Vazgeç")}
          </button>
        </div>
      </dialog>
    </>
  );
}
