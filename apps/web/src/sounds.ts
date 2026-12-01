// Uygulamayla gelen sesler (apps/web/public/audio; repoya girmez) ve yuva başına çalma aralığı.
// Telefonda daha önce seçilmiş bir dosya varsa o, dahili sesin yerine geçer.
import type { MusicCue } from "@vk/engine";
import type { StoredTrack } from "./audioStore.ts";

const BUNDLED: Partial<Record<MusicCue, string>> = {
  NIGHT_AMBIENCE: "night_ambience.mp3",
  DAY_INTRO: "day_intro.mp3",
  POLICE_THEME: "police_theme.mp3",
  NIGHT_KILL: "night_kill.mp3",
  VAMPIRE_DEATH: "vampire_death.mp3",
  ENISTE_DEATH: "eniste_death.mp3",
  APPLAUSE: "applause.mp3",
  DRUNK_TURN: "drunk_turn.mp3",
  WATCHMAN_THEME: "watchman.mp3",
  DRUNK_DAY: "drunk_day.mp3",
  SURPRISE: "surprise.mp3",
  LOVERS_DEATH: "lovers.mp3",
  // Yalnızca yerel APK'de bulunur (private-audio); sitede bu dosya yoktur.
  DOCTOR_THEME: "doctor.mp3",
};

/** Hazır seslerden yalnızca bir bölümü çalınacak olanlar (saniye). */
const BUNDLED_RANGE: Partial<Record<MusicCue, { start: number; end: number }>> = {
  WATCHMAN_THEME: { start: 12, end: 28 },
  DRUNK_DAY: { start: 0, end: 11.3 },
  DOCTOR_THEME: { start: 56, end: 72 },
};

export const bundledUrl = (cue: MusicCue): string | null => (BUNDLED[cue] ? `/audio/${BUNDLED[cue]}` : null);

/** Kendi seçilen dosyalar için varsayılan aralık (Duktur: 0:56 – 1:12 döngüsü). */
const DEFAULT_RANGE: Partial<Record<MusicCue, { start: number; end: number }>> = {
  DOCTOR_THEME: { start: 56, end: 72 },
};

const defaultStartSec = (cue: MusicCue) => DEFAULT_RANGE[cue]?.start ?? 0;
const defaultEndSec = (cue: MusicCue): number | null => DEFAULT_RANGE[cue]?.end ?? null;

/**
 * Çalınacak aralık (saniye). Dahili sesler hazır kesilmiş olduğu için baştan sona çalar.
 * Seçilen dosya aralıktan kısaysa (ör. yalnızca döngü bölümü kesilmiş) dosyanın tamamı kullanılır.
 */
export function trackSettings(cue: MusicCue, track: StoredTrack | undefined, duration: number): { startSec: number; endSec: number } {
  if (!track) {
    const r = BUNDLED_RANGE[cue];
    return r && duration > r.start + 0.5 ? { startSec: r.start, endSec: Math.min(r.end, duration) } : { startSec: 0, endSec: duration };
  }
  let start = track.startSec ?? defaultStartSec(cue);
  let end = track.endSec ?? defaultEndSec(cue) ?? duration;
  if (start >= duration - 0.5) start = 0;
  end = Math.min(end, duration);
  if (end <= start + 0.5) end = duration;
  return { startSec: start, endSec: end };
}
