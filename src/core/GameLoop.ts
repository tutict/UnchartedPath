export class GameLoop {
  private frameId: number | null = null;
  private lastTime = 0;
  private running = false;
  private logicPaused = true;

  constructor(
    private readonly update: (deltaTime: number) => void,
    private readonly render: (deltaTime: number) => void,
  ) {}

  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    this.lastTime = performance.now();
    this.frameId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.frameId !== null) {
      cancelAnimationFrame(this.frameId);
      this.frameId = null;
    }
  }

  setLogicPaused(paused: boolean): void {
    this.logicPaused = paused;
  }

  dispose(): void {
    this.stop();
  }

  private readonly tick = (now: number): void => {
    if (!this.running) {
      return;
    }

    const deltaTime = Math.min(Math.max((now - this.lastTime) / 1000, 0), 0.1);
    this.lastTime = now;

    if (!this.logicPaused) {
      this.update(deltaTime);
    }
    this.render(deltaTime);

    this.frameId = requestAnimationFrame(this.tick);
  };
}
