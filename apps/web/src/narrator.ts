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

/** Kuyruktaki anons sayısı ve en son kuyruğa giren anonsun kimliği. */
let lastClip: ClipId | null = null;
let idleListener: ((clip: ClipId) => void) | null = null;

/** Tüm anonslar bitince son anonsun kimliğiyle çağrılır (sunucu sayacı ve şarkıyı o an başlatır). */
export function onNarrationIdle(fn: (clip: ClipId) => void): () => void {
  idleListener = fn;
  return () => {
    if (idleListener === fn) idleListener = null;
  };
}

/** Kuyruğa bir anons girdi; dönen fonksiyon bitince bir kez çağrılır. */
function begin(text: string): () => void {
  speaking++;
  music.setDucked(true);
  let finished = false;
  const done = () => {
    if (finished) return;
    finished = true;
    clearTimeout(watchdog);
    speaking = Math.max(0, speaking - 1);
    if (speaking > 0) return;
    music.setDucked(false);
    const clip = lastClip;
    lastClip = null;
    if (clip) idleListener?.(clip);
  };
  // Bazı tarayıcılar "bitti" olayını hiç göndermez; ses kısık kalmasın.
  const watchdog = setTimeout(done, (speaking * 4_000 + text.length * 150) + 6_000);
  return done;
}

/** Anonsu kuyruğa ekler (sırayla okunur). */
export function narrate(clip: ClipId): void {
  if (!ttsSupported() || !unlocked) return;
  lastClip = clip;
  say(NARRATION_TEXT[clip]);
}

function say(text: string): void {
  const done = begin(text);

  if (native) {
    TextToSpeech.speak({ text, lang: "tr-TR", rate: 1, queueStrategy: QueueStrategy.Add }).then(done, done);
    return;
  }

  const u = new SpeechSynthesisUtterance(text);
  u.lang = "tr-TR";
  const voice = turkishVoice();
  if (voice) u.voice = voice;
  u.rate = 1;
  u.onend = done;
  u.onerror = done;
  speechSynthesis.speak(u);
}
