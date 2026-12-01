import { useEffect, useRef, useState } from "react";
import { MUSIC_CUES, type MusicCue } from "@vk/engine";
import { deleteTrack, getTrack, listTracks, loadMusicVolume, saveMusicVolume, saveTrack, startSecOf, type StoredTrack } from "../audioStore.ts";
import { music } from "../music.ts";

const SLOTS: Record<MusicCue, { title: string; when: string }> = {
  NIGHT_AMBIENCE: { title: "Gece ambiyansı", when: "Gece boyunca döngüde, %50 ses" },
  DOCTOR_THEME: { title: "Duktur teması", when: "Duktur'un sırasında döngüde; ayrıca linçten önce gerilim" },
  POLICE_THEME: { title: "Polis teması", when: "Polis'in sırasında döngüde" },
  DAY_INTRO: { title: "Gündüz girişi", when: "Gündüz başlarken bir kez, en fazla 10 sn" },
  DAY_LOOP: { title: "Gündüz müziği", when: "Gündüz sayacı boyunca döngüde, %50 ses" },
  VILLAGER_DEATH: { title: "Köylü öldü sesi", when: "Ölen köylü açıklanınca; başlangıç saniyesinden sona kadar 2 kez" },
  ENISTE_DEATH: { title: "Küçük Enişte öldü sesi", when: "Küçük Enişte açıklanınca; başlangıç saniyesinden sona kadar 2 kez" },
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
        Müzikler yalnızca anlatıcı telefonda (bu telefonda) çalar. Seçtiğin dosyalar sadece bu telefonda saklanır, hiçbir yere yüklenmez ve
        sonraki oyunlarda da hazır olur. Boş bırakılan yuva sessiz geçer.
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
            <div className="slot-file">{names[cue] ?? <span className="muted">Dosya seçilmedi</span>}</div>
            {tracks[cue] && (
              <label className="slot-start">
                <span className="muted">Başlangıç saniyesi</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={0.5}
                  value={startSecOf(tracks[cue]!)}
                  onChange={async (e) => {
                    const v = Math.max(0, Number(e.target.value) || 0);
                    const t = await getTrack(cue);
                    if (!t) return;
                    await saveTrack({ ...t, startSec: v });
                    music.invalidate(cue);
                    await refresh();
                  }}
                />
              </label>
            )}
            <div className="slot-actions">
              <button className="btn small-btn" onClick={() => inputs.current[cue]?.click()}>
                {names[cue] ? "Değiştir" : "Dosya seç"}
              </button>
              {names[cue] && (
                <>
                  <button
                    className="btn small-btn"
                    onClick={() => {
                      music.unlock();
                      void music.preview(cue);
                    }}
                  >
                    ▶ Dinle
                  </button>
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
                </>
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
