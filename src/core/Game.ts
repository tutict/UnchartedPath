import { Vector3 } from "three";
import { GamePhase, GameState } from "./GameState";
import { EquipmentSystem } from "./EquipmentSystem";
import { CHAPTER1_FRAGMENT_TARGET, CHAPTER_ACTION_LABELS } from "./ChapterConfig";
import { getScreenEdgeMarker, type ScreenEdge, type ScreenEdgeMarker } from "./WaypointMath";
import { GameLoop } from "./GameLoop";
import { GameSettings, type GameSettingsData } from "./GameSettings";
import { InputManager } from "./InputManager";
import { PlayerGrowth } from "./PlayerGrowth";
import { SoundManager } from "./SoundManager";
import { GameScene } from "../scene/GameScene";
import { Chapter1System, type Chapter1Callbacks } from "../systems/Chapter1System";
import { Chapter2System, TREE_SOUL_TARGET } from "../systems/Chapter2System";
import { Chapter3System, WALL_ENERGY_TARGET } from "../systems/Chapter3System";
import { Chapter4System, type Chapter4Callbacks } from "../systems/Chapter4System";
import { FinaleSystem } from "../systems/FinaleSystem";
import { RecoverySystem } from "../systems/RecoverySystem";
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
  private equipment: EquipmentSystem | null = null;
  private recovery: RecoverySystem | null = null;
  private sound: SoundManager | null = null;
  private chapter: ActiveChapter | null = null;
  private loop: GameLoop | null = null;
  private unsubscribeState: (() => void) | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private initialized = false;
  private disposed = false;
  private interludeActive = false;
  private graphicsLost = false;
  private elapsedTime = 0;
  private hitStopRemaining = 0;
  private transitionToken = 0;
  private rescuedAllies = 0;
  private journeyStartedAt = 0;
  private pausedAt = 0;
  private pausedDuration = 0;
  private threatIndicatorCooldown = 0;
  private readonly projectedThreat = new Vector3();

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
    scene.canvas.addEventListener("webglcontextlost", this.handleGraphicsLost);
    scene.canvas.addEventListener("webglcontextrestored", this.handleGraphicsRestored);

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
    this.recovery = new RecoverySystem(scene, this.growth, this.sound, (health, energy, tree) => {
      const restored = [
        health > 0 && `生命 +${Math.round(health)}`,
        energy > 0 && `能量 +${Math.round(energy)}`,
        tree > 0 && `愿望树 +${Math.round(tree)}`,
      ].filter(Boolean);
      if (restored.length > 0) ui.showSubtitle(restored.join(" · "), 1800);
    });
    this.equipment = new EquipmentSystem(scene);
    this.createChapter(1);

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
    if (this.disposed || this.isPlaying()) return;

    this.reset();
    this.journeyStartedAt = performance.now();
    this.state.set(GamePhase.PLAYING);
    this.interludeActive = true;
    this.input?.setActive(false);
    this.gamepad?.setActive(false);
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
    this.syncGameplayActivity();
    this.ui?.showSubtitle("提灯照亮的地方，才是你真正拥有的视野。", 4600);
  }

  pause(): void {
    if (this.chapter instanceof FinaleSystem) return;
    if (this.state.value === GamePhase.PLAYING && !this.interludeActive) {
      this.state.set(GamePhase.PAUSED);
    }
  }

  resume(): void {
    if (!this.graphicsLost && this.state.value === GamePhase.PAUSED) this.state.set(GamePhase.PLAYING);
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
    this.ui?.setHitStop(0);
    this.rescuedAllies = 0;
    this.pausedDuration = 0;
    this.pausedAt = 0;
    this.reportedProgress.clear();
    this.ui?.setThreatIndicators([]);
    this.growth.reset();
    this.equipment?.reset();
    this.ui?.resetRelics();
    this.ui?.hideTreeHud();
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
    this.ui?.setHud(0, CHAPTER1_FRAGMENT_TARGET);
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
    this.equipment?.dispose();
    this.recovery?.dispose();
    this.sound?.dispose();
    this.scene?.canvas.removeEventListener("webglcontextlost", this.handleGraphicsLost);
    this.scene?.canvas.removeEventListener("webglcontextrestored", this.handleGraphicsRestored);
    this.scene?.dispose();
    this.ui?.dispose();
    this.loop = null;
    this.chapter = null;
    this.input = null;
    this.gamepad = null;
    this.equipment = null;
    this.recovery = null;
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

    if (this.chapter && !this.chapter.isComplete) this.recovery?.update(deltaTime);
    this.chapter?.update(deltaTime);
    this.trackCollection();
    this.scene?.player.update(deltaTime, this.elapsedTime);
    this.scene?.update(deltaTime);
    if (this.chapter instanceof Chapter2System && !this.interludeActive) this.updateThreatIndicators(deltaTime, this.chapter);
  }

  private createChapter(chapterNumber: number): void {
    const scene = this.scene;
    const input = this.input;
    const sound = this.sound;
    const ui = this.ui;
    const equipment = this.equipment;
    if (!scene || !input || !sound || !ui || !equipment) return;
    this.recovery?.reset();
    const common: Chapter1Callbacks = {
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
      onRecoveryDrop: position => this.recovery?.tryDrop(position),
    };
    if (chapterNumber === 1) {
      this.chapter = new Chapter1System(scene, this.growth, sound, input, common);
      this.chapter.reset();
      return;
    }
    if (chapterNumber === 2) {
      const chapter = new Chapter2System(scene, this.growth, sound, input, {
        ...common,
        onTree: (progress, health, wave) => ui.setTreeHud(progress, health, wave),
      }, equipment);
      this.chapter = chapter;
      chapter.reset();
      this.recovery?.reset({ health: () => chapter.treeHealth, restore: amount => chapter.restoreTreeHealth(amount) });
      return;
    }
    if (chapterNumber === 3) {
      this.chapter = new Chapter3System(scene, this.growth, sound, input, {
        ...common,
        onHitStop: (seconds) => { this.hitStopRemaining = seconds; ui.setHitStop(seconds); },
        onWall: hits => ui.setWallHits(hits),
      }, equipment);
      this.chapter.reset();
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
      onAllyRescued: count => { this.rescuedAllies = count; },
    };
    this.chapter = new Chapter4System(scene, this.growth, sound, input, chapter4Callbacks, equipment);
    ui.showBossHud();
  }

  private async advanceChapter(chapterNumber: number): Promise<void> {
    if (chapterNumber < 2 || chapterNumber > 4 || !this.isPlaying() || this.interludeActive) return;
    const token = ++this.transitionToken;
    this.interludeActive = true;
    this.ui?.setThreatIndicators([]);
    this.input?.setActive(false);
    this.gamepad?.setActive(false);
    this.trackCollection();

    const reward = this.equipment?.unlock(chapterNumber - 2);
    if (reward) {
      this.ui?.unlockRelic(reward);
      this.sound?.playStageUp();
      await new Promise<void>(resolve => window.setTimeout(resolve, 1500));
    }
    if (this.disposed || token !== this.transitionToken || !this.isPlaying()) return;
    this.loop?.setLogicPaused(true);
    this.chapter?.dispose();
    this.chapter = null;
    this.hitStopRemaining = 0;
    this.equipment?.clearTransient();
    this.recovery?.reset();
    const size = chapterNumber === 2 ? 1.2 : chapterNumber === 3 ? 1.45 : 1.7;
    this.growth.setChapter(chapterNumber, size);
    this.growth.setSize(size);
    this.scene?.player.reset(size);
    this.scene?.setChapterTheme(chapterNumber as 2 | 3 | 4);
    this.updateActionLabels(chapterNumber as 2 | 3 | 4);
    this.ui?.hideBossHud();
    this.ui?.hideTreeHud();
    const chapters = [
      { title: "荒野护树", form: "红巾护林者", skill: "疾行冲刺", metric: "生机光球", target: TREE_SOUL_TARGET,
        subtitle: "第二幕 · 守住愿望", quote: "“哪怕在无人问津的沙漠里种四百年树，也别让杂念毁掉它。”",
        hint: "拦截四方来敌。A 挥拳，B 冲刺，提灯会灼烧靠近的敌人。" },
      { title: "破壁拓荒", form: "披甲拓荒者", skill: "迎风冲刺", metric: "破壁能量", target: WALL_ENERGY_TARGET,
        subtitle: "第三幕 · 击碎现实高墙", quote: "“独孤九剑的数值再高，也高不过十级野球拳砸开高墙的一记平推。”",
        hint: `击败 ${WALL_ENERGY_TARGET} 名守门兵蓄满能量，沿金色箭头走向北侧破壁点；右键/B 冲刺，左键/A 重击三层高墙。` },
      { title: "战地庸医", form: "战地庸医", skill: "战术烟雾", metric: "救援队友", target: 4,
        subtitle: "第四幕 · 能救，也能送走", quote: "“关掉代码编辑器，打开 WPS——别怕，庸医来了，能救也能送走。”",
        hint: "面向队友按 A 电击救援。队友自主清怪并协同破盾，贴近眩晕巨兽按 A 注射毒奶；B 烟雾避险。" },
    ] as const;
    const chapter = chapters[chapterNumber - 2]!;
    this.ui?.setChapter(chapterNumber, chapter.title, chapter.form, chapter.skill, chapter.metric);
    this.ui?.setHud(0, chapter.target);
    await this.ui?.showChapterInterlude(chapterNumber, chapter.title, chapter.subtitle, chapter.quote, 2800);
    if (this.disposed || token !== this.transitionToken || !this.isPlaying()) return;
    if (chapterNumber === 4) {
      const kit = this.equipment?.unlock(3);
      if (kit) { this.ui?.unlockRelic(kit); this.sound?.playStageUp(); }
    }
    this.createChapter(chapterNumber);
    this.interludeActive = false;
    this.syncGameplayActivity();
    this.ui?.showSubtitle(chapter.hint, 6200);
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
    ui.setThreatIndicators([]);
    const allyPositions = this.chapter instanceof Chapter4System ? this.chapter.getAllyPositions() : [];
    this.chapter?.dispose();
    this.chapter = null;
    this.equipment?.clearTransient();
    this.recovery?.reset();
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
    this.syncGameplayActivity();
  }

  private triggerPrimaryAction(): void {
    if (this.state.value !== GamePhase.PLAYING || this.interludeActive || this.hitStopRemaining > 0) return;
    if (this.chapter instanceof FinaleSystem) return;
    this.chapter?.primaryAction();
  }

  private triggerSecondaryAction(): void {
    if (this.state.value !== GamePhase.PLAYING || this.interludeActive || this.hitStopRemaining > 0) return;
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

  private updateThreatIndicators(deltaTime: number, chapter: Chapter2System): void {
    this.threatIndicatorCooldown = Math.max(0, this.threatIndicatorCooldown - deltaTime);
    if (this.threatIndicatorCooldown > 0) return;
    this.threatIndicatorCooldown = 0.1;
    const scene = this.scene;
    const ui = this.ui;
    if (!scene || !ui) return;

    scene.camera.updateMatrixWorld();
    const nearestByEdge = new Map<ScreenEdge, { marker: ScreenEdgeMarker; distance: number }>();
    for (const target of chapter.getThreatPositions()) {
      const projected = this.projectedThreat.copy(target).setY(0.9).project(scene.camera);
      const marker = getScreenEdgeMarker(projected.x, projected.y, projected.z);
      if (!marker) continue;
      const distance = target.lengthSq();
      const current = nearestByEdge.get(marker.edge);
      if (!current || distance < current.distance) nearestByEdge.set(marker.edge, { marker, distance });
    }
    ui.setThreatIndicators([...nearestByEdge.values()].map(entry => entry.marker));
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
    this.syncGameplayActivity();
    this.ui?.showState(next);
    if (playing && this.chapter instanceof Chapter4System) this.ui?.showBossHud();
  }

  private isPlaying(): boolean {
    return this.state.value === GamePhase.PLAYING;
  }

  private syncGameplayActivity(): void {
    const logicActive = this.isPlaying() && !this.interludeActive && !this.graphicsLost;
    const inputActive = logicActive && !(this.chapter instanceof FinaleSystem);
    this.input?.setActive(inputActive);
    this.gamepad?.setActive(inputActive);
    this.loop?.setLogicPaused(!logicActive);
  }

  private readonly handleGraphicsLost = (): void => {
    this.graphicsLost = true;
    this.pause();
    this.syncGameplayActivity();
  };

  private readonly handleGraphicsRestored = (): void => {
    this.graphicsLost = false;
    this.syncGameplayActivity();
  };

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
