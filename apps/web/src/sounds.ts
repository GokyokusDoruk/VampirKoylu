// Uygulamayla gelen sesler (apps/web/public/audio; repoya girmez). Dosyası olmayan ses sessiz geçer.
import type { MusicCue } from "@vk/engine";

const FILES: Record<MusicCue, string> = {
  DAY_MUSIC: "day_music.mp3",
  BET_MUSIC: "bet_music.mp3",
  VAMPIRE_TURN: "vampire_turn.mp3",
  // Yalnızca yerel APK'de bulunur (private-audio); sitede bu dosya yoktur.
  DOCTOR_THEME: "doctor.mp3",
  GUARD_TURN: "guard_turn.mp3",
  POLICE_TURN: "police_turn.mp3",
  FORTUNE_TURN: "fortune_turn.mp3",
  MEDIUM_TURN: "medium_turn.mp3",
  DRUNK_TURN: "drunk_turn.mp3",
  GOSSIP_TURN: "gossip_turn.mp3",
  SILENCE_TURN: "silence_turn.mp3",
  SINGER_TURN: "singer_turn.mp3",
  CUFF_TURN: "cuff_turn.mp3",
  WATCH_TURN: "watch_turn.mp3",
  HUNTER_DRAW: "hunter_draw.mp3",
  HUNTER_SHOT: "hunter_shot.mp3",
  HUNTER_TWIST: "hunter_twist.mp3",
  TIE_DRAW: "tie_draw.mp3",
  ENISTE_DEATH: "eniste_death.mp3",
  APPLAUSE: "applause.mp3",
  SURPRISE: "surprise.mp3",
};

export const soundUrl = (cue: MusicCue): string => `/audio/${FILES[cue]}`;
