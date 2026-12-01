// Anlatıcı telefonun ses çaları (docs/02 §8). İki kanal:
//   bed (arka fon) → parça kazancı → bedDuck (anons veya fx sırasında kısılır) ┐
//   fx  (efekt)    → parça kazancı → fxDuck  (anons sırasında kısılır)         ┴→ kullanıcı seviyesi → hoparlör
// iOS Safari'de <audio>.volume salt okunur olduğu için her şey Web Audio ile çalar.
import type { MusicCue, MusicPlan, MusicState } from "@vk/engine";
import { getTrack, loadMusicVolume } from "./audioStore.ts";
import { bundledUrl, trackSettings } from "./sounds.ts";

const FADE_S = 0.6;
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
}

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
    if (ctx.state === "suspended") void ctx.resume();
  }

  setVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** Anons okunurken sesleri kıs. */
  setDucked(on: boolean): void {
    this.speaking = on;
    this.updateDucking();
  }

  /** Dosya veya ayar değişince önbelleği boşalt. */
  invalidate(cue: MusicCue): void {
    this.buffers.delete(cue);
    for (const ch of ["bed", "fx"] as const) {
      if (this.playing[ch]?.key.startsWith(`${cue}|`)) this.stopChannel(ch);
    }
  }

  /** Oyunda lazım olacak sesleri önceden indirip çöz (ilk çalışta gecikme olmasın). */
  preload(cues: readonly MusicCue[]): void {
    for (const cue of cues) void this.load(cue);
  }

  /** Sunucunun istediği ses planını uygula; zaten çalan parçaya dokunma. */
  apply(plan: MusicPlan | null, serverNow: number): void {
    this.clockOffset = serverNow - Date.now();
    for (const ch of ["bed", "fx"] as const) {
      this.wanted[ch] = plan?.[ch] ?? null;
      this.queues[ch] = this.queues[ch].then(() => this.sync(ch)).catch(() => undefined);
    }
  }

  /** Sesler ekranında kısa dinleme. */
  preview(cue: MusicCue, seconds = 8): void {
    this.apply({ bed: null, fx: { cue, loop: false, volume: 1, maxMs: seconds * 1000, since: Date.now() } }, Date.now());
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

  private stopChannel(ch: Channel): void {
    const p = this.playing[ch];
    this.playing[ch] = null;
    this.updateDucking();
    if (!p || !this.ctx) return;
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
      this.master.gain.value = loadMusicVolume();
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

  /** Önce kurucunun bu telefonda seçtiği dosya, yoksa uygulamayla gelen ses. */
  private async decode(cue: MusicCue): Promise<Loaded | null> {
    try {
      const track = await getTrack(cue).catch(() => undefined);
      let data: ArrayBuffer;
      if (track) data = await track.blob.arrayBuffer();
      else {
        const url = bundledUrl(cue);
        if (!url) return null;
        const res = await fetch(url);
        // Dosya yoksa site ana sayfayı döndürür; onu ses sanma.
        if (!res.ok || res.headers.get("content-type")?.includes("text/html")) return null;
        data = await res.arrayBuffer();
      }
      const buf = await this.context().decodeAudioData(data);
      const { startSec, endSec } = trackSettings(cue, track, buf.duration);
      return { buf, startSec, endSec };
    } catch {
      return null; // indirilemeyen / çözülemeyen ses: sessiz geç
    }
  }

  private async sync(ch: Channel): Promise<void> {
    const state = this.wanted[ch];
    const key = state ? keyOf(state) : null;
    if (key === (this.playing[ch]?.key ?? null)) return;
    if (!state) return this.stopChannel(ch);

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
    const elapsed = Math.max(0, (Date.now() + this.clockOffset - state.since) / 1000);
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
    if (source.loop) source.start(t, offset);
    else source.start(t, offset, Math.max(0.1, limit - elapsed));

    if (!state.loop) {
      const remaining = limit - elapsed;
      // Süre sınırında kısa bir kısılmayla sus.
      const fadeOut = Math.min(1, remaining / 4);
      gain.gain.setValueAtTime(state.volume, t + Math.max(fadeIn, remaining - fadeOut));
      gain.gain.linearRampToValueAtTime(0, t + remaining);
      source.stop(t + remaining + 0.05);
    }

    const playing: Playing = { key: key!, source, gain, ended: false };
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
  (globalThis as { __vkMusic?: () => unknown }).__vkMusic = () => music.currentKeys();
}
