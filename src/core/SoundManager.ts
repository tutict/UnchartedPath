export class SoundManager {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterVolume: number;

  constructor(initialVolume = 0.7) {
    this.masterVolume = this.clampVolume(initialVolume);
  }

  async unlock(): Promise<void> {
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.masterGain = this.context.createGain();
        this.masterGain.gain.value = this.masterVolume;
        this.masterGain.connect(this.context.destination);
      }

      if (this.context.state === "suspended") {
        await this.context.resume();
      }
    } catch {
      if (this.context) {
        void this.context.close().catch(() => undefined);
      }
      this.context = null;
      this.masterGain = null;
    }
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = this.clampVolume(volume);
    if (this.context && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.masterVolume,
        this.context.currentTime,
        0.015,
      );
    }
  }

  playPickup(): void {
    this.tone(880, 0.09, "sine", 0.08);
    this.tone(1320, 0.12, "sine", 0.06, 0.05);
  }

  playHit(): void {
    this.tone(120, 0.22, "sawtooth", 0.07, 0, 45);
  }

  playStageUp(): void {
    this.tone(392, 0.32, "triangle", 0.06);
    this.tone(493.88, 0.34, "triangle", 0.05, 0.08);
    this.tone(587.33, 0.4, "triangle", 0.05, 0.16);
  }

  dispose(): void {
    if (this.context) {
      void this.context.close().catch(() => undefined);
    }
    this.masterGain?.disconnect();
    this.context = null;
    this.masterGain = null;
  }

  private tone(
    frequency: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
    endFrequency?: number,
  ): void {
    if (!this.context || !this.masterGain || this.context.state !== "running") {
      return;
    }

    const start = this.context.currentTime + delay;
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    oscillator.connect(gain);
    gain.connect(this.masterGain);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
  }

  private clampVolume(volume: number): number {
    return Number.isFinite(volume) ? Math.min(Math.max(volume, 0), 1) : 0;
  }
}
