import { GamePhase, GameState } from "./GameState";
import { CHAPTER_ACTION_LABELS } from "./ChapterConfig";
import { GameLoop } from "./GameLoop";
import { GameSettings, type GameSettingsData } from "./GameSettings";
import { InputManager } from "./InputManager";
import { PlayerGrowth } from "./PlayerGrowth";
import { SoundManager } from "./SoundManager";
import { GameScene } from "../scene/GameScene";
import { Chapter1System } from "../systems/Chapter1System";
import { Chapter2System, type Chapter2Callbacks } from "../systems/Chapter2System";
import { Chapter3System, type Chapter3Callbacks } from "../systems/Chapter3System";
import { Chapter4System, type Chapter4Callbacks } from "../systems/Chapter4System";
import { FinaleSystem } from "../systems/FinaleSystem";
import { GameUI } from "../ui/GameUI";
import { VirtualGamepad } from "../ui/VirtualGamepad";

type ActiveChapter =
  | Chapter1System
  | Chapter2System
  | Chapter3System
  | Chapter4System
  | FinaleSystem;

export class Game {
  private readonly state = new GameState();
  private readonly settings = new GameSettings();
  private readonly growth = new PlayerGrowth();
  private readonly reportedProgress = new Map<number, number>();
  private ui: GameUI | null = null;
  private scene: GameScene | null = null;
  private input: InputManager | null = null;
  private gamepad: VirtualGamepad | null = null;
  private sound: SoundManager | null = null;
  private chapter: ActiveChapter | null = null;
  private loop: GameLoop | null = null;
  private unsubscribeState: (() => void) | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private initialized = false;
  private disposed = false;
  private interludeActive = false;
  private elapsedTime = 0;
  private hitStopRemaining = 0;
  private transitionToken = 0;
  private rescuedAllies = 0;
  private journeyStartedAt = 0;
  private pausedAt = 0;
  private pausedDuration = 0;

  constructor(private readonly container: HTMLElement) {}

  async init(): Promise<void> {
    if (this.initialized || this.disposed) return;

    const ui = new GameUI(this.container, {
      onStart: () => { void this.start(); },
      onResume: () => this.resume(),
      onRestart: () => { void this.start(); },
      onPause: () => this.togglePause(),
      onTestSound: () => { void this.playTestSound(); },
    }, this.settings);
    this.ui = ui;

    const scene = new GameScene(ui.sceneHost);
    this.scene = scene;

    const input = new InputManager(scene.canvas, scene.camera, () => scene.getPlayerPosition());
    input.onEscape = () => this.togglePause();
    input.onPrimaryAction = () => this.triggerPrimaryAction();
    input.onSecondaryAction = () => this.triggerSecondaryAction();
    this.input = input;

    const gamepad = new VirtualGamepad(ui.gamepadHost, {
      onMoveAxisChange: (x, y) => input.setVirtualMoveAxis(x, y),
      onPrimaryChange: (pressed) => input.setVirtualPrimaryPressed(pressed),
      onSecondaryChange: (pressed) => input.setVirtualSecondaryPressed(pressed),
    });
    this.gamepad = gamepad;

    this.sound = new SoundManager(this.settings.value.sfxVolume);
    this.chapter = new Chapter1System(scene, this.growth, this.sound, input, {
      onProgress: (collected, target) => ui.setHud(collected, target),
      onEnergy: (energy, maxEnergy) => ui.setEnergy(energy, maxEnergy),
      onHealth: (hp, maxHp) => ui.setHealth(hp, maxHp),
      onDashCooldown: (remaining, duration) => ui.setDashCooldown(remaining, duration),
      onDamage: () => ui.flashDamage(),
      onDash: () => ui.flashDash(),
      onPulse: () => ui.flashPulse(),
      onMessage: (message) => ui.showSubtitle(message, 5200),
      onComplete: () => { void this.advanceChapter(2); },
      onDefeat: () => this.finish(GamePhase.LOSE),
    });

    this.loop = new GameLoop(
      (deltaTime) => this.update(deltaTime),
      () => scene.render(!this.isPlaying() || this.interludeActive),
    );
    this.unsubscribeState = this.state.subscribe((next) => this.handleStateChanged(next));
    this.unsubscribeSettings = this.settings.subscribe((settings) => this.applySettings(settings));
    this.loop.start();
    this.initialized = true;
  }

  async start(): Promise<void> {
    if (!this.initialized || this.disposed || this.state.value === GamePhase.PLAYING) return;
    await this.sound?.unlock();
    if (this.disposed) return;

    this.reset();
    this.journeyStartedAt = performance.now();
    this.state.set(GamePhase.PLAYING);
    this.interludeActive = true;
    this.input?.setActive(false);
    this.loop?.setLogicPaused(true);
    await this.ui?.showChapterInterlude(
      1,
      "迷雾破局",
      "第一幕 · 找回自我",
      "“In my restless dreams, I see that town... 但这一次，我不为寻找他人而来。”",
      3000,
    );
    if (this.disposed || !this.isPlaying()) return;
    this.interludeActive = false;
    this.input?.setActive(true);
    this.loop?.setLogicPaused(false);
    this.ui?.showSubtitle("提灯照亮的地方，才是你真正拥有的视野。", 4600);
  }

  pause(): void {
    if (this.chapter instanceof FinaleSystem) return;
    if (this.state.value === GamePhase.PLAYING && !this.interludeActive) {
      if (this.chapter instanceof Chapter3System) this.chapter.cancelCharge();
      this.state.set(GamePhase.PAUSED);
    }
  }

  resume(): void {
    if (this.state.value === GamePhase.PAUSED) this.state.set(GamePhase.PLAYING);
  }

  togglePause(): void {
    if (this.interludeActive || this.chapter instanceof FinaleSystem) return;
    if (this.state.value === GamePhase.PLAYING) this.pause();
    else if (this.state.value === GamePhase.PAUSED) this.resume();
  }

  reset(): void {
    this.transitionToken += 1;
    this.interludeActive = false;
    this.hitStopRemaining = 0;
    this.rescuedAllies = 0;
    this.pausedDuration = 0;
    this.pausedAt = 0;
    this.reportedProgress.clear();
    this.growth.reset();
    this.chapter?.dispose();
    this.chapter = null;
    this.scene?.reset();
    this.scene?.setChapterTheme(1);
    this.ui?.hideBossHud();
    this.ui?.hideFinaleQuote();
    this.ui?.setHudVisible(true);
    this.ui?.resetTelemetry();
    this.createChapter(1);
    this.elapsedTime = 0;
    this.state.set(GamePhase.MENU);
    this.ui?.setChapter(1, "迷雾破局", "提灯旅人", "觉醒冲刺");
    this.updateActionLabels(1);
    this.ui?.setHud(0, 24);
    this.ui?.setEnergy(this.growth.value.energy, this.growth.value.maxEnergy);
    this.ui?.setHealth(this.growth.value.hp, this.growth.value.maxHp);
    this.ui?.hideSubtitle();
  }

  finish(result: GamePhase.WIN | GamePhase.LOSE): void {
    if (this.state.value !== GamePhase.PLAYING) return;
    const duration = (performance.now() - this.journeyStartedAt - this.pausedDuration) / 1000;
    this.ui?.showResult(result, duration, this.totalCollected, this.rescuedAllies);
    this.state.set(result);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeState?.();
    this.unsubscribeSettings?.();
    this.unsubscribeState = null;
    this.unsubscribeSettings = null;
    this.loop?.dispose();
    this.gamepad?.dispose();
    this.input?.dispose();
    this.chapter?.dispose();
    this.sound?.dispose();
    this.scene?.dispose();
    this.ui?.dispose();
    this.loop = null;
    this.chapter = null;
    this.input = null;
    this.gamepad = null;
    this.sound = null;
    this.scene = null;
    this.ui = null;
  }

  private update(deltaTime: number): void {
    if (this.interludeActive || this.state.value !== GamePhase.PLAYING) return;
    if (this.hitStopRemaining > 0) {
      this.hitStopRemaining = Math.max(0, this.hitStopRemaining - deltaTime);
      this.ui?.setHitStop(this.hitStopRemaining);
      if (this.chapter instanceof FinaleSystem) this.chapter.update(deltaTime);
      else this.scene?.updateCamera(deltaTime);
      return;
    }
    this.elapsedTime += deltaTime;
    this.input?.update();
    this.trackCollection();

    if (this.chapter instanceof FinaleSystem) {
      this.chapter.update(deltaTime);
      this.scene?.player.update(deltaTime, this.elapsedTime);
      this.scene?.update(deltaTime, false);
      return;
    }

    this.chapter?.update(deltaTime);
    this.trackCollection();
    this.scene?.player.update(deltaTime, this.elapsedTime);
    this.scene?.update(deltaTime);
    if (this.chapter instanceof Chapter2System) {
      const growth = this.growth.value;
      if (growth.routeLocked) this.ui?.setRouteState(true, growth.lockTimer);
      else this.ui?.setObjective(growth.route === "shortcut" ? `捷径加速 · ${Math.ceil(growth.lockTimer)} 秒后自废武功` : `蓄拳 ${growth.fistCharge}/4 · 成长 ${growth.size.toFixed(1)}/2.07`);
    }
  }

  private createChapter(chapterNumber: number): void {
    const scene = this.scene;
    const input = this.input;
    const sound = this.sound;
    const ui = this.ui;
    if (!scene || !input || !sound || !ui) return;
    const common: Chapter2Callbacks = {
      onProgress: (collected, target) => ui.setHud(collected, target),
      onEnergy: (energy, maxEnergy) => ui.setEnergy(energy, maxEnergy),
      onHealth: (hp, maxHp) => ui.setHealth(hp, maxHp),
      onDashCooldown: (remaining, duration) => ui.setDashCooldown(remaining, duration),
      onDamage: () => ui.flashDamage(),
      onDash: () => ui.flashDash(),
      onPulse: () => ui.flashPulse(),
      onMessage: (message) => ui.showSubtitle(message, 5200),
      onComplete: () => {
        if (chapterNumber >= 4) this.startFinale();
        else void this.advanceChapter(chapterNumber + 1);
      },
      onDefeat: () => this.finish(GamePhase.LOSE),
    };
    if (chapterNumber === 1) {
      this.chapter = new Chapter1System(scene, this.growth, sound, input, common);
      this.resetActiveChapter();
      return;
    }
    if (chapterNumber === 2) {
      this.chapter = new Chapter2System(scene, this.growth, sound, input, common);
      return;
    }
    const chapter3Callbacks: Chapter3Callbacks = {
      ...common,
      onHitStop: (seconds) => { this.hitStopRemaining = seconds; this.ui?.setHitStop(seconds); },
      onZoomOut: () => scene.zoomOutPulse(),
    };
    if (chapterNumber === 3) {
      this.chapter = new Chapter3System(scene, this.growth, sound, input, chapter3Callbacks);
      return;
    }
    const chapter4Callbacks: Chapter4Callbacks = {
      ...common,
      onBossHealth: (hp, max) => ui.setBossHealth(hp, max),
      onBossShield: (shield, max) => ui.setBossShield(shield, max),
      onBossState: (bossState) => ui.setBossState(bossState),
      onAllies: (rescued, total) => ui.setAllies(rescued, total),
      onSmoke: (remaining) => ui.setSmoke(remaining),
      onCrit: (damage) => ui.showCrit(damage),
      onHitStop: (seconds) => { this.hitStopRemaining = seconds; this.ui?.setHitStop(seconds); },
      onAllyRescued: (count) => {
        this.rescuedAllies = count;
        this.growth.recordAllySaved(count);
      },
    };
    this.chapter = new Chapter4System(scene, this.growth, sound, input, chapter4Callbacks);
    ui.showBossHud();
  }

  private async advanceChapter(chapterNumber: number): Promise<void> {
    if (chapterNumber < 2 || chapterNumber > 4 || this.state.value !== GamePhase.PLAYING || this.interludeActive) return;
    const token = ++this.transitionToken;
    this.interludeActive = true;
    this.input?.setActive(false);
    this.gamepad?.setActive(false);
    this.loop?.setLogicPaused(true);
    this.trackCollection();
    this.chapter?.dispose();
    this.chapter = null;
    this.hitStopRemaining = 0;
    this.growth.resetChapterResources();
    const size = chapterNumber === 2 ? 1.2 : chapterNumber === 3 ? 1.8 : 2.8;
    this.growth.setChapter(chapterNumber, size);
    this.growth.setSize(size);
    this.scene?.player.reset(size);
    this.scene?.player.setTargetScale(size);
    this.scene?.clearFog();
    this.scene?.setChapterTheme(chapterNumber as 1 | 2 | 3 | 4);
    this.updateActionLabels(chapterNumber as 1 | 2 | 3 | 4);
    this.ui?.hideBossHud();
    if (chapterNumber === 2) {
      this.scene?.setTheme("dojo");
      this.scene?.player.setForm("fighter");
      this.ui?.setChapter(2, "野球霸王", "像素侠客", "化劲闪避", "拳意光点");
      this.ui?.setHud(0, 4);
      await this.ui?.showChapterInterlude(2, "野球霸王", "第二幕 · 笨功夫与捷径", "“独孤九剑的数值再高，也高不过十级野球拳的一记平推。”", 2800);
    } else if (chapterNumber === 3) {
      this.scene?.setTheme("desert");
      this.scene?.player.setForm("tree");
      this.ui?.setChapter(3, "荒野种树", "像素树灵", "扎根突进", "技术养分");
      this.ui?.setHud(0, 20);
      await this.ui?.showChapterInterlude(3, "荒野种树", "第三幕 · 在无人问津处生长", "“哪怕在无人问津的沙漠里种四百年树，命运也终会眷顾勇敢之人。”", 2800);
    } else {
      this.scene?.setTheme("battle");
      this.scene?.player.setForm("medic");
      this.ui?.setChapter(4, "战地庸医", "战地庸医", "战术烟雾", "救援队友");
      this.ui?.setHud(0, 4);
      await this.ui?.showChapterInterlude(
        4,
        "战地庸医",
        "第四幕 · 能救，也能送走",
        "“关掉代码编辑器，打开 WPS——别怕，庸医来了，能救也能送走。”",
        2800,
      );
    }
    this.updateActionLabels(chapterNumber as 1 | 2 | 3 | 4);
    if (this.disposed || token !== this.transitionToken || this.state.value !== GamePhase.PLAYING) return;
    this.createChapter(chapterNumber);
    if (chapterNumber === 2) {
      const route = await new Promise<"shortcut" | "self-taught">((resolve) => {
        this.ui?.showChoiceCards([
          { id: "shortcut", title: "名门正派捷径", description: "体型立刻暴涨 50%、移速提升。15 秒后自废武功，集齐四角 4 颗金色心法球重修，再打出四记野球拳。", onSelect: () => resolve("shortcut") },
          { id: "self-taught", title: "野球拳 · 笨功夫", description: "每 4 颗拳意蓄满一次十级野球拳。共释放 4 次震碎门派干扰，以自己的拳意突破。", onSelect: () => resolve("self-taught") },
        ]);
      });
      if (this.disposed || token !== this.transitionToken) return;
      this.resetActiveChapter();
      this.growth.setSize(1.2);
      this.growth.chooseRoute(route);
      this.chooseActiveRoute(route);
      this.ui?.setRouteState(this.growth.value.routeLocked, this.growth.value.lockTimer);
      this.ui?.setObjective(route === "shortcut" ? "捷径已开启 · 15 秒后路线锁定" : "笨功夫 · 收集拳意光点");
    } else if (chapterNumber === 3) {
      this.resetActiveChapter();
      this.ui?.setObjective("在荒野留下生机 · 撞碎现实高墙");
    } else {
      this.resetActiveChapter();
      this.ui?.showBossHud();
      this.ui?.setObjective("A 电击救援 · B 烟雾隐匿 · 四人合击破盾");
    }
    this.scene?.player.setTargetScale(this.growth.value.size);
    this.interludeActive = false;
    this.input?.setActive(true);
    this.gamepad?.setActive(true);
    this.loop?.setLogicPaused(false);
    const hints = [
      "提灯照亮的地方，才是你真正拥有的视野。",
      "A · 每四颗拳意释放一拳，共四拳破局；B · 化劲侧滑。",
      "移动播撒草地光痕。A 长按蓄力突进；B 根系稳固。",
      "A · 靠近倒地队友电击救援；B · 战术烟雾隐匿并打断蓄力。",
    ];
    this.ui?.showSubtitle(hints[chapterNumber - 1] ?? hints[0] ?? "", 6000);
  }

  private startFinale(): void {
    const scene = this.scene;
    const ui = this.ui;
    if (!scene || !ui || this.state.value !== GamePhase.PLAYING || this.chapter instanceof FinaleSystem) return;
    const token = ++this.transitionToken;
    this.interludeActive = false;
    this.hitStopRemaining = 0;
    this.input?.setActive(false);
    this.gamepad?.setActive(false);
    this.trackCollection();
    const allyPositions = this.chapter instanceof Chapter4System ? this.chapter.getAllyPositions() : [];
    this.chapter?.dispose();
    this.chapter = null;
    scene.player.setTacticalActive(false);
    ui.hideBossHud();
    ui.hideSubtitle();
    ui.setHudVisible(false);
    ui.showFinaleQuote();
    this.chapter = new FinaleSystem(
      scene,
      () => {
        if (!this.disposed && token === this.transitionToken) this.finish(GamePhase.WIN);
      },
      (seconds) => ui.setFinaleProgress(seconds),
      this.sound!,
      allyPositions,
    );
    scene.player.stop();
    this.hitStopRemaining = 0.15;
    ui.setHitStop(0.15);
    this.loop?.setLogicPaused(false);
  }

  private resetActiveChapter(): void {
    if (!(this.chapter instanceof FinaleSystem)) this.chapter?.reset();
  }

  private chooseActiveRoute(route: "shortcut" | "self-taught"): void {
    if (this.chapter instanceof Chapter2System) this.chapter.chooseRoute(route);
  }

  private triggerPrimaryAction(): void {
    if (this.state.value !== GamePhase.PLAYING || this.interludeActive) return;
    if (this.chapter instanceof FinaleSystem) return;
    this.chapter?.primaryAction();
  }

  private triggerSecondaryAction(): void {
    if (this.state.value !== GamePhase.PLAYING || this.interludeActive) return;
    if (this.chapter instanceof FinaleSystem) return;
    this.chapter?.secondaryAction();
  }

  private trackCollection(): void {
    const chapter = this.chapter;
    if (chapter instanceof Chapter1System || chapter instanceof Chapter2System || chapter instanceof Chapter3System) {
      this.reportProgress(this.growth.value.chapter, chapter.fragmentCount);
    }
    this.ui?.setCollectedTotal(this.totalCollected);
  }

  private reportProgress(chapterNumber: number, collected: number): void {
    const previous = this.reportedProgress.get(chapterNumber) ?? 0;
    this.reportedProgress.set(chapterNumber, Math.max(previous, Math.max(0, Math.floor(collected))));
  }

  private get totalCollected(): number {
    let total = 0;
    for (const [chapterNumber, collected] of this.reportedProgress) {
      if (chapterNumber <= 3) total += collected;
    }
    return total;
  }

  private handleStateChanged(next: GamePhase): void {
    if (next === GamePhase.PAUSED) this.pausedAt = performance.now();
    else if (next === GamePhase.PLAYING && this.pausedAt > 0) {
      this.pausedDuration += performance.now() - this.pausedAt;
      this.pausedAt = 0;
    }
    const playing = next === GamePhase.PLAYING;
    const logicActive = playing && !this.interludeActive;
    this.input?.setActive(logicActive);
    this.gamepad?.setActive(logicActive);
    this.loop?.setLogicPaused(!logicActive);
    this.ui?.showState(next);
    if (playing && this.chapter instanceof Chapter4System) this.ui?.showBossHud();
  }

  private isPlaying(): boolean {
    return this.state.value === GamePhase.PLAYING;
  }

  private updateActionLabels(chapter: 1 | 2 | 3 | 4): void {
    const [primary, secondary] = CHAPTER_ACTION_LABELS[chapter - 1]!;
    this.ui?.updateActionLabels(primary, secondary);
    this.gamepad?.updateActionLabels(primary, secondary);
  }

  private applySettings(settings: GameSettingsData): void {
    this.input?.setControlMode(settings.controlMode);
    this.gamepad?.setDisplayMode(settings.virtualGamepad);
    this.sound?.setMasterVolume(settings.sfxVolume);
    this.scene?.setEffectsQuality(settings.effectsQuality);
  }

  private async playTestSound(): Promise<void> {
    await this.sound?.unlock();
    this.sound?.playFragment(0);
  }
}
