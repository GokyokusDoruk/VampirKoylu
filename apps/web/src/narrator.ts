// Anlatıcı telefon: anonsları sırayla Türkçe TTS ile okur (ses dosyaları gelene kadar).
import { NARRATION_TEXT, type ClipId } from "@vk/engine";

let unlocked = false;
const listeners = new Set<(on: boolean) => void>();

function turkishVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => v.lang.toLowerCase().startsWith("tr")) ?? null;
}

export const ttsSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

/** Tarayıcılar sesi ancak bir dokunuştan sonra açar: "Oyunu Başlat" ya da "Sesi aç" bunu çağırır. */
export function unlockNarration(): void {
  if (!ttsSupported()) return;
  const u = new SpeechSynthesisUtterance(" ");
  u.volume = 0;
  speechSynthesis.speak(u);
  unlocked = true;
  listeners.forEach((l) => l(true));
}

export const isNarrationUnlocked = () => unlocked;

export function onNarrationUnlock(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Anonsu kuyruğa ekler (tarayıcı sırayla okur). */
export function narrate(clip: ClipId): void {
  if (!ttsSupported() || !unlocked) return;
  const u = new SpeechSynthesisUtterance(NARRATION_TEXT[clip]);
  u.lang = "tr-TR";
  const voice = turkishVoice();
  if (voice) u.voice = voice;
  u.rate = 1;
  speechSynthesis.speak(u);
}
