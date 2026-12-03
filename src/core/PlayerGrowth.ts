import { CHAPTER1_FRAGMENT_TARGET } from "./ChapterConfig";

export interface LegacyState {
  lightFragments: number;
  breakthrough: boolean;
  alliesSaved: number;
}

export interface PlayerGrowthState {
  chapter: number;
  size: number;
  energy: number;
  maxEnergy: number;
  hp: number;
  maxHp: number;
  legacy: LegacyState;
}

export type PlayerGrowthListener = (state: PlayerGrowthState) => void;

export const INITIAL_PLAYER_GROWTH: PlayerGrowthState = {
  chapter: 1,
  size: 1,
  energy: 100,
  maxEnergy: 100,
  hp: 100,
  maxHp: 100,
  legacy: {
    lightFragments: 0,
    breakthrough: false,
    alliesSaved: 0,
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Cross-chapter progression. Chapter systems mutate through explicit actions. */
export class PlayerGrowth {
  private data: PlayerGrowthState = this.createInitialState();
  private readonly listeners = new Set<PlayerGrowthListener>();

  get value(): PlayerGrowthState {
    return {
      ...this.data,
      legacy: { ...this.data.legacy },
    };
  }

  reset(): void {
    this.data = this.createInitialState();
    this.emit();
  }

  collectFragment(): number {
    const lightFragments = this.data.legacy.lightFragments + 1;
    this.data = {
      ...this.data,
      size: 1 + Math.min(lightFragments, CHAPTER1_FRAGMENT_TARGET) * 0.025,
      energy: clamp(this.data.energy + 8, 0, this.data.maxEnergy),
      legacy: {
        ...this.data.legacy,
        lightFragments,
        breakthrough: this.data.legacy.breakthrough || lightFragments >= CHAPTER1_FRAGMENT_TARGET,
      },
    };
    this.emit();
    return lightFragments;
  }

  spendEnergy(amount: number): boolean {
    if (this.data.energy < amount) {
      return false;
    }
    this.data = { ...this.data, energy: clamp(this.data.energy - amount, 0, this.data.maxEnergy) };
    this.emit();
    return true;
  }

  restoreEnergy(amount: number): void {
    this.data = { ...this.data, energy: clamp(this.data.energy + amount, 0, this.data.maxEnergy) };
    this.emit();
  }

  heal(amount: number): void {
    if (amount <= 0 || this.data.hp <= 0) return;
    this.data = { ...this.data, hp: Math.min(this.data.maxHp, this.data.hp + amount) };
    this.emit();
  }

  damage(amount: number): boolean {
    if (amount <= 0 || this.data.hp <= 0) {
      return false;
    }
    this.data = { ...this.data, hp: clamp(this.data.hp - amount, 0, this.data.maxHp) };
    this.emit();
    return true;
  }

  setChapter(chapter: number, minimumSize = 1): void {
    this.data = { ...this.data, chapter, size: Math.max(this.data.size, minimumSize), hp: this.data.maxHp, energy: this.data.maxEnergy };
    this.emit();
  }

  setSize(size: number): void {
    this.data = { ...this.data, size: clamp(size, 1, 3) };
    this.emit();
  }

  recordAllySaved(count: number): void {
    this.data = {
      ...this.data,
      legacy: {
        ...this.data.legacy,
        alliesSaved: Math.max(this.data.legacy.alliesSaved, Math.min(4, Math.max(0, Math.floor(count)))),
      },
    };
    this.emit();
  }

  subscribe(listener: PlayerGrowthListener): () => void {
    this.listeners.add(listener);
    listener(this.value);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.value;
    for (const listener of [...this.listeners]) {
      listener(snapshot);
    }
  }

  private createInitialState(): PlayerGrowthState {
    return {
      ...INITIAL_PLAYER_GROWTH,
      legacy: { ...INITIAL_PLAYER_GROWTH.legacy },
    };
  }
}
