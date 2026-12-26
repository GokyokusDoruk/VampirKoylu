// Uygulamayla gelen sesler (apps/web/public/audio; repoya girmez). Dosyası olmayan ses sessiz geçer.
import type { MusicCue } from "@vk/engine";

const FILES: Record<MusicCue, string> = {
  ROLE_LOOK: "role_look.mp3",
  DAY_MUSIC: "day_music.mp3",
  NO_VOTES: "no_votes.mp3",
  BET_MUSIC: "bet_music.mp3",
  VAMPIRE_TURN: "vampire_turn.mp3",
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
  CAFE_TURN: "cafe_turn.mp3",
  WIZARD_TURN: "wizard_turn.mp3",
  BARBER_TURN: "barber_turn.mp3",
  CULT_TURN: "cult_turn.mp3",
  POSTMAN_TURN: "postman_turn.mp3",
  ENISTE_CHOOSE: "eniste_choose.mp3",
  SHEPHERD_SONG: "shepherd.mp3",
  LAWYER_1: "lawyer_1.mp3",
  LAWYER_2: "lawyer_2.mp3",
  LETTER_SONG: "letter.mp3",
  HUNTER_DRAW: "hunter_draw.mp3",
  HUNTER_SHOT: "hunter_shot.mp3",
  NIGHT_DEATH: "night_death.mp3",
  LOVER_DEATH: "lover_death.mp3",
  LOVER_TAKEN: "lover_taken.mp3",
  VILLAGER_TAKEN: "villager_taken.mp3",
  ENISTE_VAMPIRE: "eniste_vampire.mp3",
  VAMPIRE_HANGED: "vampire_hanged.mp3",
  TIE_DRAW: "tie_draw.mp3",
  APPLAUSE: "applause.mp3",
};

/** Uygulama açılırken, açılış ekranına ilk dokunuşta çalan efekt. */
export const INTRO_SOUND = "/audio/intro.mp3";

export const soundUrl = (cue: MusicCue): string => `/audio/${FILES[cue]}`;
