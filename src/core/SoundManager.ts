export class SoundManager {
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterVolume: number;
  private fragmentStreak = 0;
  private lastFragmentTime = Number.NEGATIVE_INFINITY;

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

  playFragment(index: number): void {
    const notes = [659.25, 783.99, 880, 987.77, 1046.5];
    const now = this.context?.currentTime ?? performance.now() / 1000;
    this.fragmentStreak = now - this.lastFragmentTime <= 1.5
      ? Math.min(this.fragmentStreak + 1, 12)
      : 0;
    this.lastFragmentTime = now;
    const pitch = 1 + this.fragmentStreak * 0.03;
    const frequency = (notes[index % notes.length] ?? 880) * pitch;
    this.tone(frequency, 0.13, "sine", 0.075);
    this.tone(frequency * 1.5, 0.16, "sine", 0.04, 0.045);
  }

  playPulse(): void {
    this.tone(220, 0.4, "sine", 0.09, 0, 660);
    this.tone(440, 0.28, "triangle", 0.045, 0.03, 880);
  }

  playDash(): void {
    this.tone(320, 0.16, "sawtooth", 0.035, 0, 90);
    this.tone(640, 0.12, "sine", 0.04, 0.025, 180);
  }

  playDamage(): void {
    this.tone(96, 0.25, "sawtooth", 0.08, 0, 42);
    this.tone(180, 0.12, "square", 0.025, 0.02, 80);
  }

  playBreakthrough(): void {
    const notes = [392, 493.88, 587.33, 783.99, 987.77];
    for (const [index, frequency] of notes.entries()) {
      this.tone(frequency, 0.55, "triangle", 0.055, index * 0.11);
    }
  }

  playFinaleResonance(): void {
    for (const frequency of [55, 82.41, 110, 164.81]) this.tone(frequency, 1.1, "sine", 0.06);
  }

  playMemoryLock(index: number): void {
    const frequency = [880, 1108.73, 1318.51][index] ?? 880;
    this.tone(frequency, 0.22, "triangle", 0.065);
    this.tone(frequency * 2, 0.13, "sine", 0.03, 0.015);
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
