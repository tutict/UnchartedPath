export enum GamePhase {
  MENU = "MENU",
  PLAYING = "PLAYING",
  PAUSED = "PAUSED",
  WIN = "WIN",
  LOSE = "LOSE",
}

export type GameStateListener = (state: GamePhase) => void;

export class GameState {
  private current: GamePhase = GamePhase.MENU;
  private readonly listeners = new Set<GameStateListener>();

  get value(): GamePhase {
    return this.current;
  }

  set(next: GamePhase): void {
    if (next === this.current) {
      return;
    }

    this.current = next;
    for (const listener of [...this.listeners]) {
      listener(next);
    }
  }

  subscribe(listener: GameStateListener): () => void {
    this.listeners.add(listener);
    listener(this.current);

    return () => {
      this.listeners.delete(listener);
    };
  }
}
