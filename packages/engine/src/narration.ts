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
  | "LETTER" //            Postacı'nın mektubu (ardından metni telefonun kendi sesi okur)
  | "LAWYER" //            Avukat müvekkilini seçti (ardından adını telefonun kendi sesi okur)
  | "SACRIFICE" //         Fedai başkasının yerine öldü (ardından adlar okunur)
  | "LAST_SHAVE" //        Berber vampir takımından birini tıraş etti ve öldü
  | "LAST_SHAVE_BOTH" //   aynı gece vampirler de onu seçmişti
  | "CHAOS_START" //        kaos modu: gece herkes aynı anda seçer
  | "CHAOS_END" //          kaos modu: gece bitti
  | `TURN_WAKE_${SpokenTurn}` // ilk tur ("Gece başlıyor…" ardından)
  | `TURN_NEXT_${SpokenTurn}` // sonraki turlar: "Herkes gözünü kapatsın. X gözünü açsın."
  | `TURN_SLEEP_${NightTurnKind}`;

// ── Müzik (docs/02 §8) ──────────────────────────────────────────────────

/** Anlatıcı telefonda çalan sesler; dosyaları apps/web/src/sounds.ts eşler. */
export const MUSIC_CUES = [
  "ROLE_LOOK", //       oyun başında herkes rolüne bakarken
  "DAY_MUSIC", //       gündüz tartışması; başa saran tek müzik
  "NO_VOTES", //        1 dakika geçti, hâlâ oy yok
  "BET_MUSIC", //       sabah kumarı
  // Gece turları: tur başlayınca baştan, bir kez
  "VAMPIRE_TURN",
  "DOCTOR_THEME",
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
  "CAFE_TURN",
  "WIZARD_TURN",
  "BARBER_TURN",
  "CULT_TURN",
  "POSTMAN_TURN",
  "ENISTE_CHOOSE", //   Küçük Enişte kimi götüreceğini seçerken
  "SHEPHERD_SONG", //   ölen Çoban seçerken
  "LAWYER_1", //        Avukat müvekkilini seçti; iki şarkı sırayla (oda hatırlar)
  "LAWYER_2",
  "LETTER_SONG", //     gündüz mektup okunmadan önce
  // Avcı
  "HUNTER_DRAW", //     silahını çekti, nişan alıyor
  "HUNTER_SHOT", //     hedefine dokunduğu an patlar
  // Rol yazısı çıkınca
  "NIGHT_DEATH", //     gece biri öldü (sabah yazısıyla)
  "LOVER_DEATH", //     Sevgili gece öldü ya da asıldı
  "LOVER_TAKEN", //     Avcı Sevgili'yi vurdu / Küçük Enişte götürdü
  "VILLAGER_TAKEN", //  vuran, götüren ya da asan köylüye denk geldi; Avcı süreyi kaçırdı
  "ENISTE_VAMPIRE", //  Küçük Enişte vampiri götürdü
  "VAMPIRE_HANGED", //  asılan vampir çıktı
  "TIE_DRAW", //        beraberlikte sonuç açıklanırken
  "APPLAUSE", //        Duktur hayat kurtardı (3 kez)
] as const;

export type MusicCue = (typeof MUSIC_CUES)[number];

/**
 * Anlatıcı telefonun ses planı: iki kanal.
 * - bed: arka fon (rol bakma, gece turları, gündüz ve kumar); anons sırasında kısılır.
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
  /** Parçanın bağlı olduğu adım bu anda bitiyorsa, ses o ana kısılarak susar. */
  until?: number | null;
  /** Bu efekt çalarken arka fon tamamen sussun (kısılmak yerine). */
  solo?: boolean;
  /** Tek seferlik parça kaç kez çalsın (alkış: 3). */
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
  LETTER: "Postacı bir mektup bıraktı.",
  LAWYER: "Avukat müvekkilini seçti.",
  SACRIFICE: "Bu gece bir fedakârlık oldu.",
  LAST_SHAVE: "Berber son tıraşını yaptı.",
  LAST_SHAVE_BOTH: "Berber son tıraşını yaptı. Vampirler de Berber'i seçti.",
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
  TURN_WAKE_KAHVECI: "Kahveci gözünü açsın.",
  TURN_WAKE_BUYUCU: "Büyücü gözünü açsın.",
  TURN_WAKE_TARIKATCI: "Tarikatçı gözünü açsın.",
  TURN_WAKE_BERBER: "Berber gözünü açsın.",
  TURN_WAKE_POSTACI: "Postacı gözünü açsın.",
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
  TURN_NEXT_KAHVECI: `${CLOSE_EYES} Kahveci gözünü açsın.`,
  TURN_NEXT_BUYUCU: `${CLOSE_EYES} Büyücü gözünü açsın.`,
  TURN_NEXT_TARIKATCI: `${CLOSE_EYES} Tarikatçı gözünü açsın.`,
  TURN_NEXT_BERBER: `${CLOSE_EYES} Berber gözünü açsın.`,
  TURN_NEXT_POSTACI: `${CLOSE_EYES} Postacı gözünü açsın.`,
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
  TURN_SLEEP_KAHVECI: CLOSE_EYES,
  TURN_SLEEP_BUYUCU: CLOSE_EYES,
  TURN_SLEEP_TARIKATCI: CLOSE_EYES,
  TURN_SLEEP_BERBER: CLOSE_EYES,
  TURN_SLEEP_POSTACI: CLOSE_EYES,
};

// ── Aynı anonsların İngilizcesi (kurucunun telefonu İngilizceyse) ──

const CLOSE_EYES_EN = "Everyone, close your eyes.";
const TURN_EN: Record<SpokenTurn, string> = {
  VAMPIR: "Vampires",
  DUKTUR: "Doctor",
  FEDAI: "Bodyguard",
  POLIS: "Police Officer or Backup Officer",
  SARHOS: "Drunkard",
  BEKCI: "Watchman",
  FALCI: "Fortune Teller",
  MEDYUM: "Medium",
  DEDIKODUCU: "Gossip",
  KAYNANA: "Mother-in-Law",
  TURKUCU: "Folk Singer",
  KELEPCECI: "Handcuffer",
  KAHVECI: "Café Owner",
  BUYUCU: "Wizard",
  TARIKATCI: "Cult Leader",
  BERBER: "Barber",
  POSTACI: "Postman",
};
const turnsEn = (kind: string, text: (who: string) => string) => Object.fromEntries(Object.entries(TURN_EN).map(([turn, who]) => [`TURN_${kind}_${turn}`, text(who)]));

export const NARRATION_TEXT_EN = {
  DAY_START: "The day begins. Let the discussion start.",
  VOTE_CLOSED: "Voting is over.",
  NIGHT_START: "Night is falling. Close your eyes.",
  VAMPIRES_WAKE: "Vampires, open your eyes.",
  LOVERS_WAKE: "Lovers, open your eyes.",
  EYES_CLOSE: CLOSE_EYES_EN,
  SETUP_WAKE: "Everyone, open your eyes.",
  NIGHT_END: "Everyone, open your eyes. The night is over.",
  GAMBLE_START: "Time to bet. Everyone, make your guess.",
  LETTER: "The Postman left a letter.",
  LAWYER: "The Lawyer chose a client.",
  SACRIFICE: "There was a sacrifice last night.",
  LAST_SHAVE: "The Barber gave a last shave.",
  LAST_SHAVE_BOTH: "The Barber gave a last shave. The vampires chose the Barber too.",
  CHAOS_START: "Chaos night begins. Everyone, choose on your phone.",
  CHAOS_END: "The night is over.",
  ...turnsEn("WAKE", (who) => `${who}, open your eyes.`),
  ...turnsEn("NEXT", (who) => `${CLOSE_EYES_EN} ${who}, open your eyes.`),
  ...turnsEn("SLEEP", () => CLOSE_EYES_EN),
} as Record<ClipId, string>;

/** TTS süresi tahmini (anlatıcıdan "bitti" haberi gelmezse kullanılır). */
export const DEFAULT_CLIP_MS = {
  ...Object.fromEntries(Object.entries(NARRATION_TEXT).map(([id, text]) => [id, Math.max(2500, Math.round(text.length * 80) + 900)])),
  ...GENERATED_CLIP_MS, // kendi kayıtların varsa onların gerçek süresi
} as Record<ClipId, number>;
