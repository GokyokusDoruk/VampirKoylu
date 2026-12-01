// Anlatıcı telefonun müzik çaları (docs/02 §8).
// iOS Safari'de <audio>.volume salt okunur olduğu için her şey Web Audio GainNode ile çalar:
//   kaynak → parça kazancı (%50 / %100) → ducking (anons sırasında kısma) → kullanıcı seviyesi → hoparlör
import type { MusicCue, MusicState } from "@vk/engine";
import { getTrack, loadMusicVolume, startSecOf } from "./audioStore.ts";

const FADE_S = 0.6;
const DUCK_LEVEL = 0.3;

interface Playing {
  key: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
}

class MusicPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private duck: GainNode | null = null;
  private buffers = new Map<MusicCue, { buf: AudioBuffer; startSec: number } | null>();
  private playing: Playing | null = null;
  private wanted: { state: MusicState | null; serverNow: number } = { state: null, serverNow: 0 };
  private applying = Promise.resolve();

  /** Dokunuşla çağrılmalı (tarayıcı ses kilidi). */
  unlock(): void {
    const ctx = this.context();
    if (ctx.state === "suspended") void ctx.resume();
  }

  setVolume(v: number): void {
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  /** Anons okunurken müziği kıs. */
  setDucked(on: boolean): void {
    if (!this.duck || !this.ctx) return;
    this.duck.gain.setTargetAtTime(on ? DUCK_LEVEL : 1, this.ctx.currentTime, 0.15);
  }

  /** Dosya değişince önbelleği boşalt. */
  invalidate(cue: MusicCue): void {
    this.buffers.delete(cue);
    if (this.playing?.key.startsWith(`${cue}|`)) this.stop();
  }

  /** Sunucunun istediği müzik durumunu uygula; aynı parça zaten çalıyorsa dokunma. */
  apply(state: MusicState | null, serverNow: number): Promise<void> {
    this.wanted = { state, serverNow };
    this.applying = this.applying.then(() => this.sync()).catch(() => undefined);
    return this.applying;
  }

  /** Sesler ekranında kısa dinleme. */
  async preview(cue: MusicCue, seconds = 6): Promise<void> {
    await this.apply({ cue, loop: false, volume: 1, maxMs: seconds * 1000, since: Date.now() }, Date.now());
  }

  /** Şu an çalan parça (cue|since) — tanılama için. */
  currentKey(): string | null {
    return this.playing?.key ?? null;
  }

  stop(): void {
    const p = this.playing;
    this.playing = null;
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

  private context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = loadMusicVolume();
      this.duck = this.ctx.createGain();
      this.duck.connect(this.master).connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private async buffer(cue: MusicCue): Promise<{ buf: AudioBuffer; startSec: number } | null> {
    if (this.buffers.has(cue)) return this.buffers.get(cue)!;
    const track = await getTrack(cue).catch(() => undefined);
    let entry: { buf: AudioBuffer; startSec: number } | null = null;
    if (track) {
      try {
        const buf = await this.context().decodeAudioData(await track.blob.arrayBuffer());
        entry = { buf, startSec: Math.min(Math.max(0, startSecOf(track)), Math.max(0, buf.duration - 0.5)) };
      } catch {
        entry = null; // çözülemeyen dosya: sessiz geç
      }
    }
    this.buffers.set(cue, entry);
    return entry;
  }

  private async sync(): Promise<void> {
    const { state, serverNow } = this.wanted;
    const key = state ? `${state.cue}|${state.since}` : null;
    if (key === (this.playing?.key ?? null)) return;
    this.stop();
    if (!state) return;

    const entry = await this.buffer(state.cue);
    // Beklerken başka bir duruma geçildiyse vazgeç.
    if (!entry || this.wanted.state !== state) return;
    const { buf, startSec } = entry;
    const ctx = this.context();
    const elapsed = Math.max(0, (serverNow - state.since) / 1000);
    const segment = Math.max(0.1, buf.duration - startSec); // başlangıç saniyesinden sona kadar
    const plays = Math.max(1, state.plays ?? 1);
    const limit = state.loop ? Infinity : Math.min(segment * plays, (state.maxMs ?? Infinity) / 1000);
    if (!state.loop && elapsed >= limit - 0.2) return; // tek seferlik parçanın süresi geçmiş

    const source = ctx.createBufferSource();
    source.buffer = buf;
    // Döngü ve tekrarlar seçilen başlangıç saniyesinden döner.
    source.loop = state.loop || plays > 1;
    source.loopStart = startSec;
    source.loopEnd = buf.duration;
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(state.volume, t + FADE_S);
    source.connect(gain).connect(this.duck!);
    const offset = startSec + (elapsed % segment);
    source.start(t, offset);
    if (!state.loop) {
      const remaining = limit - elapsed;
      // Süre sınırında kısılarak sus (ör. gündüz girişi en fazla 10 sn).
      gain.gain.setValueAtTime(state.volume, t + Math.max(FADE_S, remaining - 1));
      gain.gain.linearRampToValueAtTime(0, t + remaining);
      source.stop(t + remaining + 0.05);
    }
    this.playing = { key: key!, source, gain };
  }
}

export const music = new MusicPlayer();

// Yerel denemede çalan parçayı tarayıcı konsolundan görmek için (yayında yok).
if (typeof location !== "undefined" && location.hostname === "localhost") {
  (globalThis as { __vkMusic?: () => string | null }).__vkMusic = () => music.currentKey();
}
