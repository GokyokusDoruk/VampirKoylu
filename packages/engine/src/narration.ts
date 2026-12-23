import { GENERATED_CLIP_MS } from "./clipDurations.generated.ts";
import type { NightTurnKind } from "./types.ts";

/**
 * Anlatıcı telefonun sesli okuduğu anonslar. Bunların dışındaki her şey yalnızca ekran yazısıdır.
 * Her gece rolü için "gözünü açsın" ve "gözünü kapatsın" anonsu vardır.
 */
export type SpokenTurn = NightTurnKind;

export type ClipId =
  | "DAY_START" //          "Gündüz tartışmalar başladı"
  | "VOTE_CLOSED" //        "Gündüz oylama bitti"
  | "NIGHT_START" //        "Gece başlıyor. Gözleri kapatalım."
  | "VAMPIRES_WAKE" //      tanışma gecesi
  | "LOVERS_WAKE" //        tanışma gecesi (Sevgili varsa)
  | "EYES_CLOSE" //         "Herkes gözünü kapatsın" (tanışma gecesi)
  | "SETUP_WAKE" //         "Herkes gözünü açsın" (tanışma gecesi sonu)
  | "NIGHT_END" //          "Herkes gözünü açsın. Gece bitti."
  | "GAMBLE_START" //       sabah kumarı (Kumarbaz oyundaysa)
  | "CHAOS_START" //        kaos modu: gece herkes aynı anda seçer
  | "CHAOS_END" //          kaos modu: gece bitti
  | `TURN_WAKE_${SpokenTurn}` // ilk tur ("Gece başlıyor…" ardından)
  | `TURN_NEXT_${SpokenTurn}` // sonraki turlar: "Herkes gözünü kapatsın. X gözünü açsın."
  | `TURN_SLEEP_${NightTurnKind}`;

// ── Müzik (docs/02 §8) ──────────────────────────────────────────────────

/** Anlatıcı telefonda çalan sesler; dosyaları apps/web/src/sounds.ts eşler. */
export const MUSIC_CUES = [
  "DAY_MUSIC", //       gündüz tartışması boyunca kısık sesle döner
  "BET_MUSIC", //       sabah kumarı
  // Gece turları: rolün turu boyunca döner
  "VAMPIRE_TURN",
  "DOCTOR_THEME", //    ayrıca linç öncesi gerilim
  "GUARD_TURN",
  "POLICE_TURN",
  "FORTUNE_TURN",
  "MEDIUM_TURN",
  "DRUNK_TURN",
  "GOSSIP_TURN",
  "SILENCE_TURN",
  "SINGER_TURN",
  "CUFF_TURN",
  "WATCH_TURN",
  // Avcı
  "HUNTER_DRAW", //     silahını çekti, nişan alıyor
  "HUNTER_SHOT", //     hedefini seçti (patlama 3. saniyede, son sayım biterken)
  "HUNTER_TWIST", //    Sevgili'yi vurdu ya da süreyi kaçırdı
  "TIE_DRAW", //        oylar eşit, kura çekiliyor
  "ENISTE_DEATH", //    Küçük Enişte birini yanında götürüyor
  "APPLAUSE", //        Duktur hayat kurtardı (sabah, yüksek ses)
  "SURPRISE", //        Avcı / Küçük Enişte köylü götürdü ya da köy bir köylüyü astı
] as const;

export type MusicCue = (typeof MUSIC_CUES)[number];

/**
 * Anlatıcı telefonun ses planı: iki kanal.
 * - bed: arka fon (gece tur müzikleri, gündüz ve kumar müziği); anons sırasında kısılır.
 * - fx: öne çıkan ses (Avcı, kura, ölüm / alkış sesleri); çalarken arka fon kısılır.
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
  /** Parçanın bağlı olduğu adım bu anda bitiyorsa, son saniyelerde kısılarak susar. */
  until?: number | null;
  /** Tek seferlik parçalar için üst süre; sonunda kısılarak susar. */
  maxMs: number | null;
  /** Tek seferlik parça kaç kez çalsın (ör. ölüm sesi: 2 = bir kez tekrar). */
  plays?: number;
  /** Bu parçanın başladığı an — yeniden bağlanan anlatıcı aynı parçayı yeniden başlatmaz. */
  since: number;
}

// ── Anons metinleri (anlatıcı telefon Türkçe TTS ile okur) ──

const CLOSE_EYES = "Herkes gözünü kapatsın.";

export const NARRATION_TEXT: Record<ClipId, string> = {
  DAY_START: "Gündüz tartışmalar başladı.",
  VOTE_CLOSED: "Gündüz oylama bitti.",
  NIGHT_START: "Gece başlıyor. Gözleri kapatalım.",
  VAMPIRES_WAKE: "Vampirler gözünü açsın.",
  LOVERS_WAKE: "Sevgililer gözünü açsın.",
  EYES_CLOSE: CLOSE_EYES,
  SETUP_WAKE: "Herkes gözünü açsın.",
  NIGHT_END: "Herkes gözünü açsın. Gece bitti.",
  GAMBLE_START: "Kumar zamanı. Herkes tahminini yapsın.",
  CHAOS_START: "Kaos gecesi başlıyor. Herkes telefonundan seçimini yapsın.",
  CHAOS_END: "Gece bitti.",
  TURN_WAKE_VAMPIR: "Vampirler gözünü açsın.",
  TURN_WAKE_DUKTUR: "Duktuuuuur gözünü açsın.",
  TURN_WAKE_FEDAI: "Fedai gözünü açsın.",
  TURN_WAKE_POLIS: "Polis veya Yedek Polis gözünü açsın.",
  TURN_WAKE_SARHOS: "Sarhoş gözünü açsın.",
  TURN_WAKE_BEKCI: "Bekçi gözünü açsın.",
  TURN_WAKE_FALCI: "Falcı gözünü açsın.",
  TURN_WAKE_MEDYUM: "Medyum gözünü açsın.",
  TURN_WAKE_DEDIKODUCU: "Dedikoducu gözünü açsın.",
  TURN_WAKE_KAYNANA: "Kaynana gözünü açsın.",
  TURN_WAKE_TURKUCU: "Türkücü gözünü açsın.",
  TURN_WAKE_KELEPCECI: "Kelepçeci gözünü açsın.",
  TURN_NEXT_VAMPIR: `${CLOSE_EYES} Vampirler gözünü açsın.`,
  TURN_NEXT_DUKTUR: `${CLOSE_EYES} Duktuuuuur gözünü açsın.`,
  TURN_NEXT_FEDAI: `${CLOSE_EYES} Fedai gözünü açsın.`,
  TURN_NEXT_POLIS: `${CLOSE_EYES} Polis veya Yedek Polis gözünü açsın.`,
  TURN_NEXT_SARHOS: `${CLOSE_EYES} Sarhoş gözünü açsın.`,
  TURN_NEXT_BEKCI: `${CLOSE_EYES} Bekçi gözünü açsın.`,
  TURN_NEXT_FALCI: `${CLOSE_EYES} Falcı gözünü açsın.`,
  TURN_NEXT_MEDYUM: `${CLOSE_EYES} Medyum gözünü açsın.`,
  TURN_NEXT_DEDIKODUCU: `${CLOSE_EYES} Dedikoducu gözünü açsın.`,
  TURN_NEXT_KAYNANA: `${CLOSE_EYES} Kaynana gözünü açsın.`,
  TURN_NEXT_TURKUCU: `${CLOSE_EYES} Türkücü gözünü açsın.`,
  TURN_NEXT_KELEPCECI: `${CLOSE_EYES} Kelepçeci gözünü açsın.`,
  TURN_SLEEP_VAMPIR: CLOSE_EYES,
  TURN_SLEEP_DUKTUR: CLOSE_EYES,
  TURN_SLEEP_FEDAI: CLOSE_EYES,
  TURN_SLEEP_POLIS: CLOSE_EYES,
  TURN_SLEEP_SARHOS: CLOSE_EYES,
  TURN_SLEEP_BEKCI: CLOSE_EYES,
  TURN_SLEEP_FALCI: CLOSE_EYES,
  TURN_SLEEP_MEDYUM: CLOSE_EYES,
  TURN_SLEEP_DEDIKODUCU: CLOSE_EYES,
  TURN_SLEEP_KAYNANA: CLOSE_EYES,
  TURN_SLEEP_TURKUCU: CLOSE_EYES,
  TURN_SLEEP_KELEPCECI: CLOSE_EYES,
};

/** TTS süresi tahmini (anlatıcıdan "bitti" haberi gelmezse kullanılır). */
export const DEFAULT_CLIP_MS = {
  ...Object.fromEntries(Object.entries(NARRATION_TEXT).map(([id, text]) => [id, Math.max(2500, Math.round(text.length * 80) + 900)])),
  ...GENERATED_CLIP_MS, // kendi kayıtların varsa onların gerçek süresi
} as Record<ClipId, number>;
