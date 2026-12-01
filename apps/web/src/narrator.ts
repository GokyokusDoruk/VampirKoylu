// Anlatıcı telefon: anonsları sırayla Türkçe okur; okurken müziği kısar.
// Tarayıcıda Web Speech API, mobil uygulamada (Capacitor) yerel TTS eklentisi kullanılır:
// Android WebView'da Web Speech API yoktur.
import { Capacitor } from "@capacitor/core";
import { QueueStrategy, TextToSpeech } from "@capacitor-community/text-to-speech";
import { NARRATION_TEXT, type ClipId } from "@vk/engine";
import { music } from "./music.ts";

const native = Capacitor.isNativePlatform();
let unlocked = false;
let speaking = 0;
const listeners = new Set<(on: boolean) => void>();

function turkishVoice(): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices();
  return voices.find((v) => v.lang.toLowerCase().startsWith("tr")) ?? null;
}

export const ttsSupported = () => native || (typeof window !== "undefined" && "speechSynthesis" in window);

/** Tarayıcılar sesi ancak bir dokunuştan sonra açar: "Oyunu Başlat" ya da "Sesi aç" bunu çağırır. */
export function unlockNarration(): void {
  music.unlock();
  if (!native && ttsSupported()) {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  }
  unlocked = true;
  listeners.forEach((l) => l(true));
}

export const isNarrationUnlocked = () => unlocked;

export function onNarrationUnlock(fn: (on: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function begin(): () => void {
  speaking++;
  music.setDucked(true);
  return () => {
    speaking = Math.max(0, speaking - 1);
    if (speaking === 0) music.setDucked(false);
  };
}

/** Anonsu kuyruğa ekler (sırayla okunur). */
export function narrate(clip: ClipId): void {
  say(NARRATION_TEXT[clip]);
}

/** Serbest metni (ör. isimli ölüm açıklaması) kuyruğa ekler. */
export function say(text: string): void {
  if (!ttsSupported() || !unlocked) return;

  if (native) {
    const done = begin();
    TextToSpeech.speak({ text, lang: "tr-TR", rate: 1, queueStrategy: QueueStrategy.Add }).then(done, done);
    return;
  }

  const u = new SpeechSynthesisUtterance(text);
  u.lang = "tr-TR";
  const voice = turkishVoice();
  if (voice) u.voice = voice;
  u.rate = 1;
  let done: (() => void) | null = null;
  u.onstart = () => {
    done ??= begin();
  };
  const finish = () => {
    done?.();
    done = null;
  };
  u.onend = finish;
  u.onerror = finish;
  speechSynthesis.speak(u);
}
