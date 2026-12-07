// Anlatıcı telefonun ses çaları (docs/02 §8). İki kanal:
//   bed (arka fon) → parça kazancı → bedDuck (anons veya fx sırasında kısılır) ┐
//   fx  (efekt)    → parça kazancı → fxDuck  (anons sırasında kısılır)         ┴→ ana seviye → hoparlör
// iOS Safari'de <audio>.volume salt okunur olduğu için her şey Web Audio ile çalar.
import type { MusicCue, MusicPlan, MusicState } from "@vk/engine";
import { getTrack } from "./audioStore.ts";
import { bundledUrl, trackSettings } from "./sounds.ts";

const FADE_S = 0.6;
/** Her parça son bu kadar saniyede kısılarak biter (kısa parçalarda süresinin %70'i). */
const TAIL_S = 5;
/** Anons okunurken arka fon / efekt seviyesi. */
const SPEECH_BED = 0.25;
const SPEECH_FX = 0.4;
/** Efekt çalarken arka fon seviyesi. */
const UNDER_FX = 0.3;

type Channel = "bed" | "fx";

interface Loaded {
  buf: AudioBuffer;
  startSec: number;
  endSec: number;
}

interface Playing {
  key: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** Kendiliğinden bitti (arka fonu artık kısmaz). */
  ended: boolean;
  volume: number;
  /** Ses bağlamı zamanı: başladığı an ve kendi doğal sonu (döngüde sonsuz). */
  startAt: number;
  naturalEnd: number;
  /** Uygulanmış kısılma planının dayandığı adım sonu. */
  until: number | null;
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("zaman aşımı")), ms))]);
}

let voiceCount = 0;

const keyOf = (s: MusicState) => `${s.cue}|${s.since}`;

class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ducks: Partial<Record<Channel, GainNode>> = {};
  private buffers = new Map<MusicCue, Promise<Loaded | null>>();
  private playing: Record<Channel, Playing | null> = { bed: null, fx: null };
  private wanted: Record<Channel, MusicState | null> = { bed: null, fx: null };
  private clockOffset = 0;
  private queues: Record<Channel, Promise<void>> = { bed: Promise.resolve(), fx: Promise.resolve() };
  private speaking = false;

  /** Dokunuşla çağrılmalı (tarayıcı ses kilidi). */
  unlock(): void {
    const ctx = this.context();
    if (ctx.state !== "running") void ctx.resume().then(() => this.replay()).catch(() => undefined);
    if (!this.watching) {
      this.watching = true;
      // Telefon uyuyup uyanınca, anons (TTS) ya da başka bir uygulama sesi kesince motor durabilir: geri aç.
      const wake = () => this.resumeIfNeeded();
      document.addEventListener("visibilitychange", wake);
      window.addEventListener("focus", wake);
      window.addEventListener("pointerdown", wake, { passive: true });
      // Motor durup yeniden çalışınca (telefon kilidi, anons, başka uygulama) çalan sesler kendi
      // zaman çizelgesinde geride kalır: o anki duruma göre baştan kur.
      let last = ctx.state;
      ctx.addEventListener("statechange", () => {
        const was = last;
        last = ctx.state;
        if (last === "running" && was !== "running") this.replay();
        else wake();
      });
      setInterval(wake, 2000);
    }
  }

  private watching = false;
  private loadFailures = 0;

  private resumeIfNeeded(): void {
    const ctx = this.ctx;
    if (ctx && ctx.state !== "running" && document.visibilityState === "visible") void ctx.resume().catch(() => undefined);
  }

  /** Narrator çubuğunda göstermek için: ses motoru çalışıyor mu, yüklenemeyen ses var mı. */
  status(): { state: AudioContextState | "yok"; failures: number } {
    return { state: this.ctx?.state ?? "yok", failures: this.loadFailures };
  }

  private voices = new Map<string, Promise<AudioBuffer | null>>();

  /** Kendi kaydın varsa anonsun ses dosyasını çalar; çalındıysa true (bitince çözülür), dosya yoksa false. */
  async playVoice(clip: string): Promise<boolean> {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || !this.master) return false;
    const buf = await this.loadVoice(clip);
    if (!buf) return false;
    return new Promise<boolean>((resolve) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.master!);
      const finish = () => resolve(true);
      src.onended = finish;
      setTimeout(finish, buf.duration * 1000 + 1500); // "bitti" olayı gelmezse
      src.start();
      voiceCount++;
    });
  }

  private loadVoice(clip: string): Promise<AudioBuffer | null> {
    let p = this.voices.get(clip);
    if (!p) {
      p = (async () => {
        for (const ext of ["mp3", "wav"]) {
          try {
            const res = await withTimeout(fetch(`/audio/narration/${clip}.${ext}`), 15_000);
            // Dosya yoksa site ana sayfayı döndürür; onu ses sanma.
            if (!res.ok || res.headers.get("content-type")?.includes("text/html")) continue;
            return await withTimeout(this.context().decodeAudioData(await res.arrayBuffer()), 15_000);
          } catch {
            /* sıradaki uzantı */
          }
        }
        return null;
      })();
      this.voices.set(clip, p);
    }
    return p;
  }

  /** Oyun başında kayıtlı anonsları önceden indir (ilk anonsta gecikme olmasın). */
  preloadVoices(clips: readonly string[]): void {
    for (const c of clips) void this.loadVoice(c);
  }

  /** Anons okunurken sesleri kıs. */
  setDucked(on: boolean): void {
    this.speaking = on;
    this.updateDucking();
  }

  /** Oyunda lazım olacak sesleri önceden indirip çöz (ilk çalışta gecikme olmasın). */
  preload(cues: readonly MusicCue[]): void {
    for (const cue of cues) void this.load(cue);
  }

  /** Sunucunun istediği ses planını uygula; zaten çalan parçaya dokunma. */
  apply(plan: MusicPlan | null, serverNow: number, force = false): void {
    this.clockOffset = serverNow - Date.now();
    this.resumeIfNeeded();
    if (force) {
      // Yeniden bağlanma: çalanı bırak, sunucunun şimdiki planını geçen süreye göre baştan kur.
      this.stopChannel("bed", true);
      this.stopChannel("fx", true);
    }
    for (const ch of ["bed", "fx"] as const) {
      this.wanted[ch] = plan?.[ch] ?? null;
      // Takılan bir adım (indirme / çözme) sonraki tüm sesleri bekletmesin.
      this.queues[ch] = this.queues[ch]
        .then(() => Promise.race([this.sync(ch), new Promise<void>((r) => setTimeout(r, 20_000))]))
        .catch(() => undefined);
    }
  }

  /** Bilinen son plana göre, geçen süreyi hesaba katarak çalmayı baştan kur. */
  replay(): void {
    this.stopChannel("bed", true);
    this.stopChannel("fx", true);
    for (const ch of ["bed", "fx"] as const) {
      this.queues[ch] = this.queues[ch]
        .then(() => Promise.race([this.sync(ch), new Promise<void>((r) => setTimeout(r, 20_000))]))
        .catch(() => undefined);
    }
  }

  /** Şu an çalanlar (bed, fx) — tanılama için. */
  currentKeys(): { bed: string | null; fx: string | null } {
    return { bed: this.playing.bed?.key ?? null, fx: this.playing.fx?.key ?? null };
  }

  stop(): void {
    this.wanted = { bed: null, fx: null };
    this.stopChannel("bed");
    this.stopChannel("fx");
  }

  private stopChannel(ch: Channel, hard = false): void {
    const p = this.playing[ch];
    this.playing[ch] = null;
    this.updateDucking();
    if (!p || !this.ctx) return;
    if (hard) {
      try {
        p.source.stop();
      } catch {
        /* zaten durmuş */
      }
      p.gain.disconnect();
      return;
    }
    const t = this.ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + FADE_S);
    try {
      p.source.stop(t + FADE_S + 0.05);
    } catch {
      /* zaten durmuş */
    }
  }

  private updateDucking(): void {
    if (!this.ctx) return;
    const bed = this.speaking ? SPEECH_BED : this.playing.fx && !this.playing.fx.ended ? UNDER_FX : 1;
    const fx = this.speaking ? SPEECH_FX : 1;
    this.ducks.bed?.gain.setTargetAtTime(bed, this.ctx.currentTime, 0.15);
    this.ducks.fx?.gain.setTargetAtTime(fx, this.ctx.currentTime, 0.15);
  }

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      // Yükseltilen sesler (alkış) patlamasın diye yumuşak sınırlayıcı.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 3;
      limiter.ratio.value = 12;
      this.master.connect(limiter).connect(this.ctx.destination);
      for (const ch of ["bed", "fx"] as const) {
        const g = this.ctx.createGain();
        g.connect(this.master);
        this.ducks[ch] = g;
      }
    }
    return this.ctx;
  }

  private load(cue: MusicCue): Promise<Loaded | null> {
    let entry = this.buffers.get(cue);
    if (!entry) {
      entry = this.decode(cue);
      this.buffers.set(cue, entry);
      // Başarısız yüklemeyi hatırlama; sonraki sefer yeniden denensin.
      void entry.then((v) => {
        if (!v) this.buffers.delete(cue);
      });
    }
    return entry;
  }

  /** Önce bu telefonda daha önce seçilmiş dosya (varsa), yoksa uygulamayla gelen ses. */
  private async decode(cue: MusicCue): Promise<Loaded | null> {
    const fail = (why: unknown): null => {
      this.loadFailures++;
      console.warn("ses yüklenemedi:", cue, why);
      return null;
    };
    try {
      const track = await getTrack(cue).catch(() => undefined);
      let data: ArrayBuffer;
      if (track) data = await track.blob.arrayBuffer();
      else {
        const url = bundledUrl(cue);
        if (!url) return null;
        const res = await withTimeout(fetch(url), 20_000);
        // Dosya yoksa site ana sayfayı döndürür; onu ses sanma (özel ses: sitede bu dosya yoktur).
        if (!res.ok || res.headers.get("content-type")?.includes("text/html")) return null;
        data = await withTimeout(res.arrayBuffer(), 30_000);
      }
      const buf = await withTimeout(this.context().decodeAudioData(data), 30_000);
      const { startSec, endSec } = trackSettings(cue, track, buf.duration);
      return { buf, startSec, endSec };
    } catch (e) {
      return fail(e); // indirilemeyen / çözülemeyen / zaman aşımına uğrayan ses: sessiz geç, yeniden denenir
    }
  }

  /** Parçanın bitişini planlar: doğal sonu ya da adımın sonu (hangisi önceyse) kısılarak. */
  private planEnding(p: Playing, until: number | null, replan: boolean): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    p.until = until;
    const stepEnd = until === null ? Infinity : t + Math.max(0.2, (until - (Date.now() + this.clockOffset)) / 1000);
    const end = Math.min(p.naturalEnd, stepEnd);
    const g = p.gain.gain;
    if (replan) {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(p.volume, t + 0.05);
    }
    if (end === Infinity) return;
    const tail = Math.min(TAIL_S, Math.max(0.2, (end - p.startAt) * 0.7));
    const from = Math.max(t + FADE_S, end - tail);
    if (from < end) {
      g.setValueAtTime(p.volume, from);
      g.linearRampToValueAtTime(0, end);
    }
    if (end === p.naturalEnd) p.source.stop(end + 0.05);
  }

  private async sync(ch: Channel): Promise<void> {
    const state = this.wanted[ch];
    const key = state ? keyOf(state) : null;
    if (!state) return this.stopChannel(ch);
    const current = this.playing[ch];
    if (key === (current?.key ?? null)) {
      // Aynı parça; adımın biteceği an değiştiyse (ör. hamle onaylandı) kısılmayı yeniden planla.
      if (current && (state.until ?? null) !== current.until) this.planEnding(current, state.until ?? null, true);
      return;
    }

    const loaded = await this.load(state.cue);
    // Beklerken başka bir parçaya geçildiyse vazgeç.
    const latest = this.wanted[ch];
    if (!latest || keyOf(latest) !== key) return;
    if (!loaded) {
      // Arka fonun sesi yoksa (ör. Duktur dosyası seçilmemiş) çalan fon sürsün:
      // yalnızca o turda sessizlik olması masaya turu belli eder.
      if (ch !== "bed") this.stopChannel(ch);
      return;
    }
    this.stopChannel(ch);

    const { buf, startSec, endSec } = loaded;
    const ctx = this.context();
    // Motor uykudaysa (henüz dokunulmadı / telefon kilitli) şimdi başlatma: zaman çizelgesi donuk kalır.
    // Motor çalışınca replay() şimdiki süreye göre kurar.
    if (ctx.state !== "running") return;
    const raw = (Date.now() + this.clockOffset - state.since) / 1000;
    const elapsed = Math.max(0, raw);
    const delay = Math.max(0, -raw); // başlangıç anı gelecekteyse (rol yazısı birazdan çıkacak) o ana kadar bekle
    const segment = Math.max(0.1, endSec - startSec);
    const plays = Math.max(1, state.plays ?? 1);
    const limit = state.loop ? Infinity : Math.min(segment * plays, (state.maxMs ?? Infinity) / 1000);
    if (!state.loop && elapsed >= limit - 0.2) return; // tek seferlik parçanın süresi geçmiş

    const source = ctx.createBufferSource();
    source.buffer = buf;
    // Döngü ve tekrarlar seçilen başlangıç–bitiş aralığında döner.
    source.loop = state.loop || plays > 1;
    source.loopStart = startSec;
    source.loopEnd = endSec;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    // Efektler hemen girer; arka fon yumuşak açılır.
    const fadeIn = ch === "bed" ? FADE_S : 0.05;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(state.volume, t + fadeIn);
    source.connect(gain).connect(this.ducks[ch]!);

    const offset = startSec + (elapsed % segment);
    if (source.loop) source.start(t + delay, offset);
    else source.start(t + delay, offset, Math.max(0.1, limit - elapsed));

    const playing: Playing = {
      key: key!,
      source,
      gain,
      ended: false,
      volume: state.volume,
      startAt: t + delay - elapsed,
      naturalEnd: state.loop ? Infinity : t + delay + (limit - elapsed),
      until: null,
    };
    this.planEnding(playing, latest.until ?? null, false);
    this.playing[ch] = playing;
    source.onended = () => {
      // Bitince arka fon eski seviyesine dönsün; anahtar kalır ki parça yeniden başlamasın.
      playing.ended = true;
      this.updateDucking();
    };
    this.updateDucking();
  }
}

export const music = new MusicPlayer();

// Yerel denemede çalan parçaları tarayıcı konsolundan görmek için (yayında yok).
if (typeof location !== "undefined" && location.hostname === "localhost") {
  (globalThis as { __vkMusic?: () => unknown; __vkVoices?: () => number }).__vkMusic = () => music.currentKeys();
  (globalThis as { __vkVoices?: () => number }).__vkVoices = () => voiceCount;
}
