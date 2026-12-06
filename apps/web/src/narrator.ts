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
/** Anonslar sırayla okunur: kayıtlı ses de robot ses de aynı zincirde bekler. */
let tail: Promise<void> = Promise.resolve();

/** Tüm anonslar bitince son anonsun kimliğiyle çağrılır (sunucu sayacı ve şarkıyı o an başlatır). */
export function onNarrationIdle(fn: (clip: ClipId) => void): () => void {
  idleListener = fn;
  return () => {
    if (idleListener === fn) idleListener = null;
  };
}

/** Kuyruğa bir anons girdi: müziği kıs. Bitince kuyrukta başkası yoksa müzik açılır, sunucuya haber gider. */
function enqueue(clip: ClipId, run: () => Promise<void>): void {
  speaking++;
  music.setDucked(true);
  tail = tail
    .then(run)
    .catch(() => undefined)
    .then(() => {
      speaking = Math.max(0, speaking - 1);
      if (speaking > 0) return;
      music.setDucked(false);
      const last = lastClip;
      lastClip = null;
      if (last) idleListener?.(last);
    });
  void clip;
}

/** Anonsu kuyruğa ekler. Önce senin kaydın (public/audio/narration/<ANONS>.mp3 ya da .wav), yoksa robot ses. */
export function narrate(clip: ClipId): void {
  if (!unlocked) return;
  lastClip = clip;
  enqueue(clip, async () => {
    if (await music.playVoice(clip)) return;
    if (ttsSupported()) await speak(NARRATION_TEXT[clip]);
  });
}

/** Robot ses: bitince (ya da takılırsa zaman aşımında) çözülür. */
function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(watchdog);
      resolve();
    };
    // Bazı tarayıcılar "bitti" olayını hiç göndermez.
    const watchdog = setTimeout(done, text.length * 150 + 6_000);
    if (native) {
      TextToSpeech.speak({ text, lang: "tr-TR", rate: 1.1, queueStrategy: QueueStrategy.Flush }).then(done, done);
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "tr-TR";
    const voice = turkishVoice();
    if (voice) u.voice = voice;
    u.rate = 1.1;
    u.onend = done;
    u.onerror = done;
    speechSynthesis.speak(u);
  });
}
