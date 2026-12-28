// Anlatıcı telefon: anonsları sırayla bu telefonun dilinde okur; okurken müziği kısar.
// Tarayıcıda Web Speech API, mobil uygulamada (Capacitor) yerel TTS eklentisi kullanılır:
// Android WebView'da Web Speech API yoktur.
import { Capacitor } from "@capacitor/core";
import { QueueStrategy, TextToSpeech } from "@capacitor-community/text-to-speech";
import { DEFAULT_CLIP_MS, NARRATION_TEXT, NARRATION_TEXT_EN, type ClipId } from "@vk/engine";
import { getLang } from "./i18n/index.tsx";
import { music } from "./music.ts";
import type { Lang } from "./storage.ts";

const native = Capacitor.isNativePlatform();
let unlocked = false;
let speaking = 0;
const listeners = new Set<(on: boolean) => void>();

const TEXT: Record<Lang, Record<ClipId, string>> = { tr: NARRATION_TEXT, en: NARRATION_TEXT_EN };
const LOCALE: Record<Lang, string> = { tr: "tr-TR", en: "en-US" };
/** Kayıtlı anonsların klasörü (public/audio/ altında); null: kayıt yok, telefonun kendi sesi okur. */
const CLIP_DIR: Record<Lang, string | null> = { tr: "narration", en: null };

/** Bu dilin kayıtlı anonslarını önceden indir (ilk anonsta gecikme olmasın). */
export function preloadNarration(): void {
  const dir = CLIP_DIR[getLang()];
  if (dir) music.preloadVoices(Object.keys(NARRATION_TEXT).map((id) => `${dir}/${id}`));
}

function voiceFor(lang: Lang): SpeechSynthesisVoice | null {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
  return voices.find((v) => v.lang.replace("_", "-") === LOCALE[lang]) ?? voices[0] ?? null;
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

/** Son anons hiç okunamadı mı (ne kayıt ne robot ses çaldı); anlatıcı çubuğunda uyarı için. */
let silent = false;
export const narrationFailed = () => silent;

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
/** `text`: kaydın ardından telefonun kendi sesiyle okunur (Postacı'nın mektubu; önceden kaydedilemez). */
export function narrate(clip: ClipId, texts: Record<Lang, string | undefined>): void {
  if (!unlocked) return;
  lastClip = clip;
  enqueue(clip, async () => {
    const lang = getLang();
    const dir = CLIP_DIR[lang];
    const text = texts[lang];
    if (dir && (await music.playVoice(`${dir}/${clip}`))) silent = false;
    else silent = !(await speakOrWait(TEXT[lang][clip], lang, DEFAULT_CLIP_MS[clip]));
    if (text && !(await speakOrWait(text, lang, text.length * 90 + 1_000))) silent = true;
  });
}

/** Telefonun sesiyle okur. Okunamayanı "okundu" sayıp adımı hızla geçmez: okunmuş kadar bekler. */
async function speakOrWait(text: string, lang: Lang, waitMs: number): Promise<boolean> {
  const startedAt = Date.now();
  if (ttsSupported() && (await speak(text, lang))) return true;
  await new Promise((r) => setTimeout(r, Math.max(0, waitMs - (Date.now() - startedAt))));
  return false;
}

/** Bundan kısa sürede "bitti" diyen robot ses aslında hiç konuşmamıştır. */
const MIN_SPOKEN_MS = 300;

/** Robot ses: bitince (ya da takılırsa zaman aşımında) çözülür; gerçekten okuduysa true. */
function speak(text: string, lang: Lang): Promise<boolean> {
  return new Promise((resolve) => {
    let finished = false;
    const startedAt = Date.now();
    const done = (ok: boolean) => {
      if (finished) return;
      finished = true;
      clearTimeout(watchdog);
      resolve(ok && Date.now() - startedAt >= MIN_SPOKEN_MS);
    };
    let started = native;
    // Bazı tarayıcılar "bitti" olayını hiç göndermez.
    const watchdog = setTimeout(() => done(started), text.length * 150 + 6_000);
    if (native) {
      TextToSpeech.speak({ text, lang: LOCALE[lang], rate: 1.1, queueStrategy: QueueStrategy.Flush }).then(() => done(true), () => done(false));
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[lang];
    const voice = voiceFor(lang);
    if (voice) u.voice = voice;
    u.rate = 1.1;
    u.onstart = () => {
      started = true;
    };
    u.onend = () => done(true);
    u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
}
