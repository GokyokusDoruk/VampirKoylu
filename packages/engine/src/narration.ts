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
