// src/audio/synthAudio.ts
// Zero-asset Web Audio API DSP fighting-game synthesizer. Initializes lazily
// on first user gesture; every sound is built purely from oscillators,
// filtered noise buffers, and envelopes - no decoded audio files.

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  /** Must be called from a user gesture handler (click/keydown) per browser autoplay policy. */
  init(): void {
    if (this.ctx) return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);
    this.noiseBuffer = this.buildNoiseBuffer(ctx);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.0;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  private get ready(): { ctx: AudioContext; master: GainNode; noise: AudioBuffer } | null {
    if (!this.ctx || !this.master || !this.noiseBuffer) return null;
    return { ctx: this.ctx, master: this.master, noise: this.noiseBuffer };
  }

  private noiseBurst(duration: number, filterType: BiquadFilterType, freq: number, q: number, gainPeak: number): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master, noise } = r;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter).connect(gain).connect(master);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private pitchEnvSine(freqStart: number, freqEnd: number, duration: number, gainPeak: number): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master } = r;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 1), now + duration);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Light hit: short sub-punch + small filtered noise burst. */
  playHitLight(): void {
    this.pitchEnvSine(220, 70, 0.09, 0.5);
    this.noiseBurst(0.07, "bandpass", 1800, 1.2, 0.3);
  }

  /** Heavy hit: deeper sub-punch + bigger noise burst. */
  playHitHeavy(): void {
    this.pitchEnvSine(140, 40, 0.16, 0.7);
    this.noiseBurst(0.14, "bandpass", 1200, 0.9, 0.5);
  }

  /** Counter-hit: heavy hit plus a bright high harmonic chime. */
  playHitCounter(): void {
    this.playHitHeavy();
    const r = this.ready;
    if (!r) return;
    const { ctx, master } = r;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(1800, now);
    osc.frequency.exponentialRampToValueAtTime(2600, now + 0.08);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.25, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    osc.connect(gain).connect(master);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  /** Block guard clang: short FM metallic ping. */
  playBlock(): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master } = r;
    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const modGain = ctx.createGain();
    carrier.type = "square";
    modulator.type = "sine";
    carrier.frequency.value = 520;
    modulator.frequency.value = 730;
    modGain.gain.value = 300;
    modulator.connect(modGain).connect(carrier.frequency);

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.35, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    carrier.connect(gain).connect(master);
    carrier.start(now);
    modulator.start(now);
    carrier.stop(now + 0.14);
    modulator.stop(now + 0.14);
  }

  /** Limb whoosh: bandpass noise sweep scaled by move weight (0..1). */
  playWhoosh(weight: number): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master, noise } = r;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 2.5;
    const now = ctx.currentTime;
    const freqStart = 400 + weight * 300;
    const freqEnd = 2200 + weight * 1500;
    filter.frequency.setValueAtTime(freqStart, now);
    filter.frequency.exponentialRampToValueAtTime(freqEnd, now + 0.18);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18 + weight * 0.15, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    src.connect(filter).connect(gain).connect(master);
    src.start(now);
    src.stop(now + 0.22);
  }

  /** Roman Cancel time-warp: reverse-feeling resonant lowpass sweep + sub drop. */
  playRomanCancel(): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master, noise } = r;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 12;
    filter.frequency.setValueAtTime(80, now);
    filter.frequency.exponentialRampToValueAtTime(4000, now + 0.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.4, now + 0.45);
    gain.gain.linearRampToValueAtTime(0, now + 0.55);
    src.connect(filter).connect(gain).connect(master);
    src.start(now);
    src.stop(now + 0.6);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    const subGain = ctx.createGain();
    sub.frequency.setValueAtTime(120, now);
    sub.frequency.exponentialRampToValueAtTime(30, now + 0.5);
    subGain.gain.setValueAtTime(0.5, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    sub.connect(subGain).connect(master);
    sub.start(now);
    sub.stop(now + 0.6);
  }

  /** KO explosion: layered sub-bass drop + white noise tail. */
  playKO(): void {
    const r = this.ready;
    if (!r) return;
    const { ctx, master, noise } = r;
    const now = ctx.currentTime;

    const sub = ctx.createOscillator();
    sub.type = "sine";
    const subGain = ctx.createGain();
    sub.frequency.setValueAtTime(180, now);
    sub.frequency.exponentialRampToValueAtTime(25, now + 0.6);
    subGain.gain.setValueAtTime(0.7, now);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    sub.connect(subGain).connect(master);
    sub.start(now);
    sub.stop(now + 1.0);

    const src = ctx.createBufferSource();
    src.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 3200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    src.connect(filter).connect(gain).connect(master);
    src.start(now);
    src.stop(now + 1.3);
  }
}

export const synthAudio = new SynthAudio();
