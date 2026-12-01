import type { NightTurnKind } from "./types.ts";

/**
 * Anlatıcı telefonun çaldığı anonslar. Her kimliğin bir ses dosyası ve süresi
 * (apps/web/public/audio/manifest.json) olur; sunucu aynı süreleri GameConfig.clipDurationsMs ile bilir.
 */
export type ClipId =
  // Tanışma gecesi
  | "SETUP_LOOK_ROLE" //        "Herkes rolüne baksın"
  | "SETUP_EYES_CLOSE" //       "Herkes gözlerini kapatsın"
  | "VAMPIRES_WAKE" //          "Vampirler gözlerini açsın, telefonlarına baksın"
  | "VAMPIRES_SLEEP"
  | "LOVERS_WAKE"
  | "LOVERS_SLEEP"
  | "SETUP_WAKE_DISCUSS" //     "Herkes gözlerini açsın, tartışma başlıyor"
  // Gündüz
  | "DAY_START"
  | "DAY_LAST_CALL" //          "Son 10 saniye"
  | "VOTE_ELIMINATED"
  | "VOTE_NO_DEATH" //          eşitlik / oy yok
  | "HUNTER_AIMING"
  | "HUNTER_SHOT"
  // Ölüm zinciri
  | "DEATH_REVEAL"
  | "LOVER_HEARTBREAK"
  | "ENISTE_ANGRY"
  // Gece
  | "NIGHT_FALLS" //            "Geceye geçiliyor, herkes gözlerini kapatsın"
  | `TURN_WAKE_${NightTurnKind}`
  | `TURN_SLEEP_${NightTurnKind}`
  | "DAWN_WAKE"
  | "DOCTOR_SAVED"
  | "NOBODY_DIED"
  // Son
  | "WIN_KOYLU"
  | "WIN_VAMPIR"
  | "WIN_SEVGILILER"
  | "WIN_BERABERE";

// ── Müzik (docs/02 §8) ──────────────────────────────────────────────────

/** Anlatıcı telefonda oda kurucusunun seçtiği dosyalarla doldurulan müzik yuvaları. */
export type MusicCue =
  | "NIGHT_AMBIENCE"
  | "DAY_INTRO"
  | "DAY_LOOP"
  | "DOCTOR_THEME"
  | "POLICE_THEME"
  | "VILLAGER_DEATH" //   köylü gündüz (linç / Avcı / intikam) öldü
  | "ENISTE_DEATH"
  | "NIGHT_KILL" //       vampirler gece birini öldürmeyi başardı (sabah)
  | "VAMPIRE_DEATH" //    vampir öldü ("VAMPİRDİ" yazısıyla, 15 sn)
  | "APPLAUSE" //         Duktur hayat kurtardı (sabah, yüksek ses)
  | "DRUNK_TURN" //       Sarhoş'un gece turu (1 kez)
  | "WATCHMAN_THEME" //   Bekçi'nin gece turu (1 kez)
  | "DRUNK_DAY"; //       gündüz sarhoş duyurulurken

export const MUSIC_CUES: readonly MusicCue[] = [
  "NIGHT_AMBIENCE",
  "DAY_INTRO",
  "DAY_LOOP",
  "DOCTOR_THEME",
  "POLICE_THEME",
  "NIGHT_KILL",
  "VILLAGER_DEATH",
  "VAMPIRE_DEATH",
  "ENISTE_DEATH",
  "APPLAUSE",
  "DRUNK_TURN",
  "WATCHMAN_THEME",
  "DRUNK_DAY",
];

/**
 * Anlatıcı telefonun ses planı: iki kanal.
 * - bed: arka fon (gece ambiyansı, gündüz müziği, Duktur turu); anons sırasında kısılır.
 * - fx: öne çıkan ses (Polis teması, gündüz girişi, ölüm / alkış sesleri); çalarken arka fon kısılır.
 */
export interface MusicPlan {
  bed: MusicState | null;
  fx: MusicState | null;
}

export interface MusicState {
  cue: MusicCue;
  loop: boolean;
  /** Kazanç (Web Audio GainNode); 1 = dosyanın kendi seviyesi, üstü yükseltir. */
  volume: number;
  /** Tek seferlik parçalar için üst süre; sonunda kısılarak susar. */
  maxMs: number | null;
  /** Tek seferlik parça kaç kez çalsın (ör. ölüm sesi: 2 = bir kez tekrar). */
  plays?: number;
  /** Bu parçanın başladığı an — yeniden bağlanan anlatıcı aynı parçayı yeniden başlatmaz. */
  since: number;
}

// ── Anons metinleri (ses dosyaları gelene kadar anlatıcı telefon bunları Türkçe TTS ile okur) ──

const TURN_LABEL: Record<NightTurnKind, string> = {
  VAMPIR: "Vampirler",
  DUKTUR: "Duktuuuuur!",
  POLIS: "Polis",
  SARHOS: "Sarhoş",
  BEKCI: "Bekçi",
};

const TURN_ACTION: Record<NightTurnKind, string> = {
  VAMPIR: "gözlerini açsın ve bu gecenin kurbanını seçsin.",
  DUKTUR: "gözünü açsın ve bu gece kimi koruyacağını seçsin.",
  POLIS: "gözlerini açsın ve kimi sorgulayacağını seçsin.",
  SARHOS: "gözlerini açsın ve kimi sarhoş edeceğini seçsin.",
  BEKCI: "gözlerini açsın ve kimi izleyeceğini seçsin.",
};

export const NARRATION_TEXT: Record<ClipId, string> = {
  SETUP_LOOK_ROLE: "Herkes telefonundan rolüne baksın.",
  SETUP_EYES_CLOSE: "Herkes gözlerini kapatsın.",
  VAMPIRES_WAKE: "Vampirler gözlerini açsın ve telefonlarına baksın.",
  VAMPIRES_SLEEP: "Vampirler gözlerini kapatsın.",
  LOVERS_WAKE: "Sevgililer gözlerini açsın ve telefonlarına baksın.",
  LOVERS_SLEEP: "Sevgililer gözlerini kapatsın.",
  SETUP_WAKE_DISCUSS: "Herkes gözlerini açsın.",
  DAY_START: "Gündüz başladı. Tartışma başlasın.",
  DAY_LAST_CALL: "Son on saniye.",
  VOTE_ELIMINATED: "Köy kararını verdi.",
  VOTE_NO_DEATH: "Bugün kimse ölmedi.",
  HUNTER_AIMING: "Avcı nişan alıyor!",
  HUNTER_SHOT: "Avcı ateş etti!",
  DEATH_REVEAL: "Öldürülen oyuncu.",
  LOVER_HEARTBREAK: "Sevgilisi bu acıya dayanamadı.",
  ENISTE_ANGRY: "Küçük Enişte sinirlendi!",
  NIGHT_FALLS: "Geceye geçiliyor. Herkes gözlerini kapatsın.",
  TURN_WAKE_VAMPIR: `${TURN_LABEL.VAMPIR} ${TURN_ACTION.VAMPIR}`,
  TURN_WAKE_DUKTUR: `${TURN_LABEL.DUKTUR} ${TURN_ACTION.DUKTUR}`,
  TURN_WAKE_POLIS: `${TURN_LABEL.POLIS} ${TURN_ACTION.POLIS}`,
  TURN_WAKE_SARHOS: `${TURN_LABEL.SARHOS} ${TURN_ACTION.SARHOS}`,
  TURN_WAKE_BEKCI: `${TURN_LABEL.BEKCI} ${TURN_ACTION.BEKCI}`,
  TURN_SLEEP_VAMPIR: "Vampirler gözlerini kapatsın.",
  TURN_SLEEP_DUKTUR: "Duktur gözlerini kapatsın.",
  TURN_SLEEP_POLIS: "Polis gözlerini kapatsın.",
  TURN_SLEEP_SARHOS: "Sarhoş gözlerini kapatsın.",
  TURN_SLEEP_BEKCI: "Bekçi gözlerini kapatsın.",
  DAWN_WAKE: "Sabah oldu. Herkes gözlerini açsın.",
  DOCTOR_SAVED: "Duktur bu gece birini kurtardı!",
  NOBODY_DIED: "Bu gece kimse ölmedi.",
  WIN_KOYLU: "Oyun bitti. Köylüler kazandı!",
  WIN_VAMPIR: "Oyun bitti. Vampirler kazandı!",
  WIN_SEVGILILER: "Oyun bitti. Sevgililer kazandı!",
  WIN_BERABERE: "Oyun bitti. Kimse hayatta kalmadı.",
};

/** Ses dosyası yokken TTS süresi tahmini (Türkçe ~13 karakter/sn + nefes payı). */
export const DEFAULT_CLIP_MS = Object.fromEntries(
  Object.entries(NARRATION_TEXT).map(([id, text]) => [id, Math.max(2500, Math.round(text.length * 80) + 900)]),
) as Record<ClipId, number>;
