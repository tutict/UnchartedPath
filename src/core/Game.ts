import { GamePhase, GameState } from "./GameState";
import { GameLoop } from "./GameLoop";
import { GameSettings, type GameSettingsData } from "./GameSettings";
import { InputManager } from "./InputManager";
import { SoundManager } from "./SoundManager";
import { GameScene } from "../scene/GameScene";
import { GameUI } from "../ui/GameUI";
import { VirtualGamepad } from "../ui/VirtualGamepad";

export class Game {
  private readonly state = new GameState();
  private readonly settings = new GameSettings();
  private ui: GameUI | null = null;
  private scene: GameScene | null = null;
  private input: InputManager | null = null;
  private gamepad: VirtualGamepad | null = null;
  private sound: SoundManager | null = null;
  private loop: GameLoop | null = null;
  private unsubscribeState: (() => void) | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private initialized = false;
  private disposed = false;
  private stage = 1;
  private volume = 1;
  private elapsedTime = 0;
  private debugElapsed = 0;

  constructor(private readonly container: HTMLElement) {}

  async init(): Promise<void> {
    if (this.initialized || this.disposed) {
      return;
    }

    const ui = new GameUI(
      this.container,
      {
        onStart: () => {
          void this.start();
        },
        onResume: () => this.resume(),
        onRestart: () => {
          void this.start();
        },
        onPause: () => this.togglePause(),
        onTestWin: () => this.finish(GamePhase.WIN),
        onTestSubtitle: () => {
          ui.showSubtitle("雾不是尽头，而是你尚未看清的路。", 5000);
        },
        onTestSound: () => {
          void this.playTestSound();
        },
      },
      this.settings,
    );
    this.ui = ui;

    const scene = new GameScene(ui.sceneHost);
    this.scene = scene;

    const input = new InputManager(scene.canvas, scene.camera, () =>
      scene.getPlayerPosition(),
    );
    input.onEscape = () => this.togglePause();
    input.onPrimaryAction = () => {
      if (this.state.value === GamePhase.PLAYING) {
        this.sound?.playPickup();
      }
    };
    input.onSecondaryAction = () => {
      if (this.state.value === GamePhase.PLAYING) {
        this.sound?.playHit();
      }
    };
    this.input = input;

    const gamepad = new VirtualGamepad(ui.gamepadHost, {
      onMoveAxisChange: (x, y) => input.setVirtualMoveAxis(x, y),
      onPrimaryChange: (pressed) => input.setVirtualPrimaryPressed(pressed),
      onSecondaryChange: (pressed) => input.setVirtualSecondaryPressed(pressed),
    });
    this.gamepad = gamepad;

    this.sound = new SoundManager(this.settings.value.sfxVolume);
    this.loop = new GameLoop(
      (deltaTime) => this.update(deltaTime),
      () => scene.render(),
    );

    this.unsubscribeState = this.state.subscribe((next) => this.handleStateChanged(next));
    this.unsubscribeSettings = this.settings.subscribe((settings) =>
      this.applySettings(settings),
    );
    this.loop.start();
    this.initialized = true;
  }

  async start(): Promise<void> {
    if (!this.initialized || this.disposed || this.state.value === GamePhase.PLAYING) {
      return;
    }

    await this.sound?.unlock();
    if (this.disposed) {
      return;
    }

    this.reset();
    this.state.set(GamePhase.PLAYING);
    this.ui?.showSubtitle("每一步，都让你离真正的自己更近一点。", 5000);
  }

  pause(): void {
    if (this.state.value === GamePhase.PLAYING) {
      this.state.set(GamePhase.PAUSED);
    }
  }

  resume(): void {
    if (this.state.value === GamePhase.PAUSED) {
      this.state.set(GamePhase.PLAYING);
    }
  }

  togglePause(): void {
    if (this.state.value === GamePhase.PLAYING) {
      this.pause();
    } else if (this.state.value === GamePhase.PAUSED) {
      this.resume();
    }
  }

  reset(): void {
    this.scene?.reset();
    this.stage = 1;
    this.volume = 1;
    this.elapsedTime = 0;
    this.state.set(GamePhase.MENU);
    this.ui?.setHud(this.stage, this.volume);
    this.ui?.hideSubtitle();
  }

  finish(result: GamePhase.WIN | GamePhase.LOSE): void {
    if (this.state.value !== GamePhase.PLAYING) {
      return;
    }

    if (result === GamePhase.WIN) {
      this.sound?.playStageUp();
    } else {
      this.sound?.playHit();
    }
    this.ui?.showResult(result, this.elapsedTime, this.stage);
    this.state.set(result);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;
    this.unsubscribeState?.();
    this.unsubscribeSettings?.();
    this.unsubscribeState = null;
    this.unsubscribeSettings = null;
    this.loop?.dispose();
    this.gamepad?.dispose();
    this.input?.dispose();
    this.sound?.dispose();
    this.scene?.dispose();
    this.ui?.dispose();
    this.loop = null;
    this.input = null;
    this.gamepad = null;
    this.sound = null;
    this.scene = null;
    this.ui = null;
  }

  private update(deltaTime: number): void {
    this.elapsedTime += deltaTime;
    this.input?.update();
    this.scene?.update(deltaTime);
    this.debugElapsed += deltaTime;
    if (this.input && this.debugElapsed >= 0.08) {
      this.debugElapsed = 0;
      const move = this.input.getMoveVector();
      this.ui?.setInputDebug(
        move.x,
        move.y,
        this.input.isActionPrimaryPressed(),
        this.input.isActionSecondaryPressed(),
      );
    }
  }

  private handleStateChanged(next: GamePhase): void {
    const playing = next === GamePhase.PLAYING;
    this.input?.setActive(playing);
    this.gamepad?.setActive(playing);
    this.loop?.setLogicPaused(!playing);
    this.ui?.showState(next);
    if (!playing && this.input) {
      this.ui?.setInputDebug(0, 0, false, false);
    }
  }

  private applySettings(settings: GameSettingsData): void {
    this.input?.setControlMode(settings.controlMode);
    this.gamepad?.setDisplayMode(settings.virtualGamepad);
    this.sound?.setMasterVolume(settings.sfxVolume);
    this.scene?.setEffectsQuality(settings.effectsQuality);
  }

  private async playTestSound(): Promise<void> {
    await this.sound?.unlock();
    this.sound?.playPickup();
  }
}
