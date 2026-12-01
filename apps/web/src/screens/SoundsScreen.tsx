import { useEffect, useRef, useState } from "react";
import { MUSIC_CUES, type MusicCue } from "@vk/engine";
import { deleteTrack, getTrack, listTracks, loadMusicVolume, saveMusicVolume, saveTrack, type StoredTrack } from "../audioStore.ts";
import { defaultEndSec, defaultStartSec, hasBundled } from "../sounds.ts";
import { music } from "../music.ts";

const SLOTS: Record<MusicCue, { title: string; when: string }> = {
  NIGHT_AMBIENCE: { title: "Gece arka fonu", when: "Gece boyunca döngüde; anonsta kısılır" },
  DOCTOR_THEME: { title: "Duktur teması", when: "Duktur turunda 0:56–1:12 döngüde; linçten önce gerilim" },
  POLICE_THEME: { title: "Polis teması", when: "Polis hamle yaparken; arka fon kısılır" },
  DAY_INTRO: { title: "Gündüz başlangıcı", when: "GÜNDÜZ BAŞLADI ile, 1 tekrar" },
  DAY_LOOP: { title: "Gündüz müziği", when: "Gündüz sayacı boyunca döngüde, %50 ses" },
  NIGHT_KILL: { title: "Köylü gece ölünce", when: "Vampirler gece öldürdüyse sabah, 1 tekrar" },
  VILLAGER_DEATH: { title: "Köylü gündüz ölünce", when: "KÖYLÜYDÜ yazısıyla, 1 tekrar" },
  VAMPIRE_DEATH: { title: "Vampir ölünce", when: "VAMPİRDİ yazısıyla, 15 sn" },
  ENISTE_DEATH: { title: "Küçük Enişte ölünce", when: "KÜÇÜK ENİŞTEYDİ yazısıyla, 1 tekrar" },
  APPLAUSE: { title: "Alkış (Duktur kurtardı)", when: "Sabah, yüksek ses, 1 tekrar" },
};

/** En fazla 15 MB'lık dosya kabul edilir (telefon deposu). */
const MAX_BYTES = 15 * 1024 * 1024;

export function SoundsScreen({ onClose }: { onClose: () => void }) {
  const [tracks, setTracks] = useState<Partial<Record<MusicCue, StoredTrack>>>({});
  const names: Partial<Record<MusicCue, string>> = Object.fromEntries(Object.entries(tracks).map(([k, t]) => [k, t.name]));
  const [volume, setVolume] = useState(loadMusicVolume);
  const [error, setError] = useState<string | null>(null);
  const inputs = useRef<Partial<Record<MusicCue, HTMLInputElement | null>>>({});

  const refresh = async () => {
    try {
      const list = await listTracks();
      setTracks(Object.fromEntries(list.map((t) => [t.cue, t])));
    } catch {
      setError("Bu tarayıcı dosya saklamaya izin vermiyor (gizli sekme olabilir).");
    }
  };
  useEffect(() => {
    void refresh();
    return () => music.stop();
  }, []);

  const setRange = async (cue: MusicCue, patch: { startSec?: number; endSec?: number | null }) => {
    const t = await getTrack(cue);
    if (!t) return;
    const next: StoredTrack = { ...t, ...(patch.startSec !== undefined ? { startSec: patch.startSec } : {}) };
    if (patch.endSec === null) delete next.endSec;
    else if (patch.endSec !== undefined) next.endSec = patch.endSec;
    await saveTrack(next);
    music.invalidate(cue);
    await refresh();
  };

  const pick = async (cue: MusicCue, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("Dosya çok büyük (en fazla 15 MB).");
    setError(null);
    await saveTrack({ cue, name: file.name, blob: file });
    music.invalidate(cue);
    await refresh();
  };

  return (
    <main className="screen">
      <header className="phase-head">
        <h1 className="title">Sesler</h1>
        <button className="btn ghost" onClick={onClose}>
          Bitti
        </button>
      </header>
      <p className="muted">
        Sesler yalnızca anlatıcı telefonda (bu telefonda) çalar. Hazır sesler oyunla birlikte gelir; istersen yerine kendi dosyanı seçebilirsin.
        Seçtiğin dosyalar sadece bu telefonda saklanır, hiçbir yere yüklenmez.
      </p>

      <label className="setting">
        <span>Müzik seviyesi</span>
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            saveMusicVolume(v);
            music.setVolume(v);
          }}
        />
      </label>

      <ul className="slots">
        {MUSIC_CUES.map((cue) => (
          <li key={cue} className="card">
            <div className="slot-head">
              <b>{SLOTS[cue].title}</b>
              <span className="muted">{SLOTS[cue].when}</span>
            </div>
            <div className="slot-file">{names[cue] ?? <span className="muted">{hasBundled(cue) ? "Hazır ses" : "Dosya seçilmedi"}</span>}</div>
            {tracks[cue] && (
              <div className="slot-range">
                <SecondsInput label="Başlangıç sn" value={tracks[cue]!.startSec ?? defaultStartSec(cue)} onSave={(v) => setRange(cue, { startSec: v ?? 0 })} />
                <SecondsInput label="Bitiş sn" value={tracks[cue]!.endSec ?? defaultEndSec(cue)} onSave={(v) => setRange(cue, { endSec: v })} />
              </div>
            )}
            <div className="slot-actions">
              <button className="btn small-btn" onClick={() => inputs.current[cue]?.click()}>
                {names[cue] ? "Değiştir" : "Dosya seç"}
              </button>
              {(names[cue] || hasBundled(cue)) && (
                <button
                  className="btn small-btn"
                  onClick={() => {
                    music.unlock();
                    music.preview(cue);
                  }}
                >
                  ▶ Dinle
                </button>
              )}
              {names[cue] && (
                  <button
                    className="btn small-btn ghost"
                    onClick={async () => {
                      await deleteTrack(cue);
                      music.invalidate(cue);
                      await refresh();
                    }}
                  >
                    Kaldır
                  </button>
              )}
            </div>
            <input
              ref={(el) => {
                inputs.current[cue] = el;
              }}
              type="file"
              accept="audio/*"
              hidden
              onChange={(e) => {
                void pick(cue, e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </li>
        ))}
      </ul>
      {error && <p className="error">{error}</p>}
    </main>
  );
}

function SecondsInput({ label, value, onSave }: { label: string; value: number | null; onSave: (v: number | null) => void }) {
  return (
    <label className="slot-start">
      <span className="muted">{label}</span>
      <input
        key={String(value)}
        type="number"
        inputMode="decimal"
        min={0}
        step={0.5}
        defaultValue={value ?? ""}
        placeholder="son"
        onBlur={(e) => {
          const raw = e.target.value.trim();
          const v = raw === "" ? null : Math.max(0, Number(raw) || 0);
          if (v !== value) onSave(v);
        }}
      />
    </label>
  );
}
