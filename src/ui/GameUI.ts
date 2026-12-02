import { GamePhase } from "../core/GameState";
import type { GameSettings } from "../core/GameSettings";
import { SettingsModal } from "./SettingsModal";

export interface StoryChoice {
  id: string;
  title: string;
  description: string;
  onSelect?: () => void;
}

export interface GameUICallbacks {
  onStart: () => void;
  onResume: () => void;
  onRestart: () => void;
  onPause: () => void;
  onTestWin: () => void;
  onTestSubtitle: () => void;
  onTestSound: () => void;
}

const CHAPTERS = ["第一章 · 迷雾", "第二章 · 余烬", "第三章 · 战地"];
const FORMS = ["微光", "初芒", "行者"];

export class GameUI {
  readonly sceneHost: HTMLElement;
  readonly gamepadHost: HTMLElement;

  private readonly root: HTMLElement;
  private readonly callbacks: GameUICallbacks;
  private readonly eventController = new AbortController();
  private readonly menuOverlay: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly resultOverlay: HTMLElement;
  private readonly choiceOverlay: HTMLElement;
  private readonly choiceCards: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly growthBar: HTMLElement;
  private readonly stageValue: HTMLElement;
  private readonly formValue: HTMLElement;
  private readonly subtitleBar: HTMLElement;
  private readonly subtitleText: HTMLElement;
  private readonly resultTitle: HTMLElement;
  private readonly resultCopy: HTMLElement;
  private readonly resultTime: HTMLElement;
  private readonly resultTrajectory: HTMLElement;
  private readonly inputReadout: HTMLElement;
  private readonly settingsModal: SettingsModal;
  private subtitleTimer: number | null = null;
  private activeChoices: StoryChoice[] = [];

  constructor(
    container: HTMLElement,
    callbacks: GameUICallbacks,
    settings: GameSettings,
  ) {
    this.callbacks = callbacks;
    this.root = document.createElement("section");
    this.root.className = "game-shell";
    this.root.dataset.gameRoot = "";
    this.root.innerHTML = `
      <div class="scene-host" data-scene-host></div>
      <div class="scene-vignette" aria-hidden="true"></div>
      <div class="gamepad-host" data-gamepad-host></div>

      <header class="hud is-hidden" data-hud>
        <div class="growth-track" aria-label="成长进度"><span data-growth-bar></span></div>
        <div class="hud-row">
          <div class="hud-chapter">
            <span class="hud-kicker">CHAPTER <span data-chapter-number>01</span></span>
            <strong data-stage>第一章 · 迷雾</strong>
            <span class="hud-form">形态 · <span data-form>微光</span></span>
          </div>
          <button class="icon-button" type="button" data-pause aria-label="暂停游戏">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          </button>
        </div>
      </header>

      <div class="test-panel is-hidden" data-test-panel aria-label="阶段验收测试">
        <span class="test-panel-label">DEBUG</span>
        <span class="input-readout" data-input-readout>MOVE 0.00, 0.00 · A/B 0/0</span>
        <button type="button" data-test-subtitle>测试字幕</button>
        <button type="button" data-test-choice>测试抉择卡</button>
        <button type="button" data-test-win>测试胜利</button>
      </div>

      <div class="subtitle-bar" data-subtitle role="status" aria-live="polite" aria-hidden="true">
        <p data-subtitle-text></p>
      </div>

      <div class="overlay menu-overlay" data-menu-overlay>
        <div class="panel menu-panel">
          <svg class="menu-sigil" viewBox="0 0 120 72" aria-hidden="true">
            <path d="M8 58c18-2 24-16 38-14s16 12 29 5 18-22 37-23" />
            <path d="M24 64c14-1 20-9 31-8s18 7 29 1" />
            <circle cx="92" cy="18" r="4" />
          </svg>
          <p class="eyebrow">A SHORT NARRATIVE JOURNEY</p>
          <h1 class="game-title">UNCHARTED <span>PATH</span></h1>
          <p class="menu-subtitle">从迷雾到战地庸医</p>
          <p class="menu-copy">在迷雾散去之前，找到属于你的路。</p>
          <div class="menu-actions">
            <button class="primary-button" type="button" data-start>
              <span>开始旅程</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
            </button>
            <button class="secondary-button" type="button" data-open-settings>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></svg>
              <span>系统设置</span>
            </button>
          </div>
          <p class="menu-hint">WASD / 方向键 · 鼠标 · ESC 暂停</p>
        </div>
      </div>

      <div class="overlay is-hidden" data-pause-overlay>
        <div class="panel compact-panel">
          <p class="eyebrow">JOURNEY PAUSED</p>
          <h2>暂停</h2>
          <p class="menu-copy">雾还在原地，准备好再继续。</p>
          <div class="button-row">
            <button class="primary-button" type="button" data-resume>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 9 6-9 6Z" /></svg>
              <span>继续</span>
            </button>
            <button class="secondary-button" type="button" data-open-settings>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" /></svg>
              <span>设置</span>
            </button>
            <button class="secondary-button" type="button" data-restart>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" /></svg>
              <span>重新开始</span>
            </button>
          </div>
        </div>
      </div>

      <div class="overlay is-hidden" data-result-overlay>
        <div class="panel compact-panel result-panel">
          <p class="eyebrow" data-result-eyebrow>JOURNEY COMPLETE</p>
          <h2 data-result-title>抵达</h2>
          <p class="menu-copy" data-result-copy>你走完了这段路。</p>
          <div class="result-summary">
            <div><span>旅程时长</span><strong data-result-time>00:00</strong></div>
            <div><span>成长轨迹</span><strong data-result-trajectory>微光 → 初芒</strong></div>
          </div>
          <button class="primary-button" type="button" data-result-restart>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" /></svg>
            <span>再次启程</span>
          </button>
        </div>
      </div>

      <div class="overlay choice-overlay is-hidden" data-choice-overlay>
        <div class="choice-shell">
          <p class="eyebrow">A MOMENT OF CHOICE</p>
          <h2>雾中传来两种回声</h2>
          <div class="choice-cards" data-choice-cards></div>
        </div>
      </div>
    `;
    container.appendChild(this.root);

    this.sceneHost = this.requireElement<HTMLElement>("[data-scene-host]");
    this.gamepadHost = this.requireElement<HTMLElement>("[data-gamepad-host]");
    this.menuOverlay = this.requireElement<HTMLElement>("[data-menu-overlay]");
    this.pauseOverlay = this.requireElement<HTMLElement>("[data-pause-overlay]");
    this.resultOverlay = this.requireElement<HTMLElement>("[data-result-overlay]");
    this.choiceOverlay = this.requireElement<HTMLElement>("[data-choice-overlay]");
    this.choiceCards = this.requireElement<HTMLElement>("[data-choice-cards]");
    this.hud = this.requireElement<HTMLElement>("[data-hud]");
    this.growthBar = this.requireElement<HTMLElement>("[data-growth-bar]");
    this.stageValue = this.requireElement<HTMLElement>("[data-stage]");
    this.formValue = this.requireElement<HTMLElement>("[data-form]");
    this.subtitleBar = this.requireElement<HTMLElement>("[data-subtitle]");
    this.subtitleText = this.requireElement<HTMLElement>("[data-subtitle-text]");
    this.resultTitle = this.requireElement<HTMLElement>("[data-result-title]");
    this.resultCopy = this.requireElement<HTMLElement>("[data-result-copy]");
    this.resultTime = this.requireElement<HTMLElement>("[data-result-time]");
    this.resultTrajectory = this.requireElement<HTMLElement>("[data-result-trajectory]");
    this.inputReadout = this.requireElement<HTMLElement>("[data-input-readout]");
    this.settingsModal = new SettingsModal(this.root, settings, callbacks.onTestSound);

    this.bindEvents();
  }

  showState(state: GamePhase): void {
    this.menuOverlay.classList.toggle("is-hidden", state !== GamePhase.MENU);
    this.pauseOverlay.classList.toggle("is-hidden", state !== GamePhase.PAUSED);
    this.resultOverlay.classList.toggle("is-hidden", state !== GamePhase.WIN && state !== GamePhase.LOSE);
    this.hud.classList.toggle("is-hidden", state !== GamePhase.PLAYING);
    this.requireElement<HTMLElement>("[data-test-panel]").classList.toggle(
      "is-hidden",
      state !== GamePhase.PLAYING,
    );

    if (state !== GamePhase.PLAYING) {
      this.hideSubtitle();
      this.hideChoiceCards();
    }
  }

  setHud(stage: number, volume: number): void {
    const index = Math.min(Math.max(stage - 1, 0), CHAPTERS.length - 1);
    const chapter = CHAPTERS[index] ?? CHAPTERS[0];
    const form = FORMS[index] ?? FORMS[0];
    const progress = Math.min(1, 0.18 + (stage - 1) * 0.24 + (volume - 1) * 0.18);
    this.stageValue.textContent = chapter ?? "第一章 · 迷雾";
    this.formValue.textContent = form ?? "微光";
    this.requireElement<HTMLElement>("[data-chapter-number]").textContent = String(stage).padStart(2, "0");
    this.growthBar.style.transform = `scaleX(${progress})`;
    this.root.dataset.growth = progress.toFixed(3);
  }

  setInputDebug(x: number, y: number, primary: boolean, secondary: boolean): void {
    this.inputReadout.textContent = `MOVE ${x.toFixed(2)}, ${y.toFixed(2)} · A/B ${Number(primary)}/${Number(secondary)}`;
    this.root.dataset.moveX = x.toFixed(3);
    this.root.dataset.moveY = y.toFixed(3);
    this.root.dataset.primary = String(primary);
    this.root.dataset.secondary = String(secondary);
  }

  showSubtitle(text: string, duration = 4200): void {
    if (this.subtitleTimer !== null) {
      window.clearTimeout(this.subtitleTimer);
      this.subtitleTimer = null;
    }

    this.subtitleText.textContent = text;
    this.subtitleBar.setAttribute("aria-hidden", "false");
    this.subtitleBar.classList.add("is-visible");

    if (duration > 0 && Number.isFinite(duration)) {
      this.subtitleTimer = window.setTimeout(() => {
        this.hideSubtitle();
      }, duration);
    }
  }

  hideSubtitle(): void {
    if (this.subtitleTimer !== null) {
      window.clearTimeout(this.subtitleTimer);
      this.subtitleTimer = null;
    }
    this.subtitleBar.classList.remove("is-visible");
    this.subtitleBar.setAttribute("aria-hidden", "true");
  }

  showChoiceCards(choices: StoryChoice[]): void {
    this.hideSubtitle();
    this.activeChoices = choices;
    this.choiceCards.replaceChildren();
    for (const [index, choice] of choices.entries()) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "choice-card";
      card.dataset.choiceId = choice.id;
      card.innerHTML = `
        <span class="choice-index">0${index + 1}</span>
        <span class="choice-body"><strong></strong><span class="choice-description"></span></span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
      `;
      const title = card.querySelector<HTMLElement>(".choice-body strong");
      const description = card.querySelector<HTMLElement>(".choice-description");
      if (title) title.textContent = choice.title;
      if (description) description.textContent = choice.description;
      this.choiceCards.appendChild(card);
    }
    this.choiceOverlay.classList.remove("is-hidden");
  }

  hideChoiceCards(): void {
    this.activeChoices = [];
    this.choiceOverlay.classList.add("is-hidden");
  }

  showResult(result: GamePhase.WIN | GamePhase.LOSE, durationSeconds: number, stage: number): void {
    const won = result === GamePhase.WIN;
    this.resultTitle.textContent = won ? "抵达彼岸" : "迷失于雾";
    this.resultCopy.textContent = won
      ? "你走完了这段路，而新的路正在展开。"
      : "这一次没能走出去，但故事仍可以重新开始。";
    this.requireElement<HTMLElement>("[data-result-eyebrow]").textContent = won
      ? "JOURNEY COMPLETE"
      : "JOURNEY UNFINISHED";
    this.resultOverlay.dataset.result = won ? "win" : "lose";
    this.resultTime.textContent = this.formatDuration(durationSeconds);
    const currentForm = FORMS[Math.min(Math.max(stage - 1, 0), FORMS.length - 1)] ?? "微光";
    const nextForm = stage < FORMS.length ? FORMS[stage] ?? "初芒" : "战地庸医";
    this.resultTrajectory.textContent = `${currentForm} → ${nextForm}`;
  }

  dispose(): void {
    this.eventController.abort();
    this.settingsModal.dispose();
    this.hideSubtitle();
    this.root.remove();
  }

  private bindEvents(): void {
    const options = { signal: this.eventController.signal };
    this.bindClick("[data-start]", this.callbacks.onStart, options);
    this.bindClick("[data-resume]", this.callbacks.onResume, options);
    this.bindClick("[data-restart]", this.callbacks.onRestart, options);
    this.bindClick("[data-result-restart]", this.callbacks.onRestart, options);
    this.bindClick("[data-pause]", this.callbacks.onPause, options);
    this.bindClick("[data-test-win]", this.callbacks.onTestWin, options);
    this.bindClick("[data-test-subtitle]", this.callbacks.onTestSubtitle, options);
    this.choiceCards.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const card = target?.closest<HTMLButtonElement>(".choice-card");
        const choice = this.activeChoices.find((item) => item.id === card?.dataset.choiceId);
        if (!choice) {
          return;
        }
        this.hideChoiceCards();
        choice.onSelect?.();
      },
      options,
    );
    this.bindClick("[data-test-choice]", () => {
      this.showChoiceCards([
        {
          id: "follow-light",
          title: "追随微光",
          description: "沿着雾中的微光前行，寻找第一条线索。",
          onSelect: () => this.showSubtitle("你选择了追随微光。", 3600),
        },
        {
          id: "stay-listen",
          title: "驻足聆听",
          description: "留在原地，听清风带来远处的回声。",
          onSelect: () => this.showSubtitle("你选择了驻足聆听。", 3600),
        },
      ]);
    }, options);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>("[data-open-settings]")) {
      button.addEventListener("click", () => this.settingsModal.show(), options);
    }
  }

  private bindClick(
    selector: string,
    callback: () => void,
    options: AddEventListenerOptions,
  ): void {
    this.requireElement<HTMLButtonElement>(selector).addEventListener(
      "click",
      callback,
      options,
    );
  }

  private formatDuration(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const remainder = total % 60;
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }

  private requireElement<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) {
      throw new Error(`GameUI element not found: ${selector}`);
    }
    return element;
  }
}
