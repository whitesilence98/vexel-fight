// src/app/uiAudio.ts
// Zero-asset Web Audio API UI synthesizer for arcade menu feedback.

class UiAudioSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private volume = 0.6;

  unlock(): void {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.value = this.volume;
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    peak: number,
    delay = 0
  ): void {
    if (!this.ctx || !this.master || this.volume <= 0.001) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Crisp 12ms metallic focus tick. */
  playHover(): void {
    this.tone("triangle", 1180, 1520, 0.018, 0.16);
  }

  /** Sharp blade confirm chime. */
  playConfirm(): void {
    this.tone("triangle", 660, 1320, 0.065, 0.25);
    this.tone("sine", 1320, 1760, 0.09, 0.18, 0.025);
  }

  /** Low mechanical cancel thud. */
  playCancel(): void {
    this.tone("sawtooth", 340, 150, 0.075, 0.16);
  }

  /** Heavy metallic character lock-in slam. */
  playLockIn(): void {
    this.tone("square", 220, 88, 0.14, 0.28);
    this.tone("triangle", 880, 1760, 0.16, 0.24, 0.02);
  }

  /** Dramatic VS Splash clash boom. */
  playVsClash(): void {
    this.tone("sawtooth", 140, 38, 0.36, 0.42);
    this.tone("triangle", 920, 440, 0.24, 0.22, 0.03);
  }
}

export const uiAudio = new UiAudioSynth();
