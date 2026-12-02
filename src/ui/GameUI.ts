import { GamePhase } from "../core/GameState";
import type { GameSettings } from "../core/GameSettings";
import { SettingsModal } from "./SettingsModal";
import { DMW_MEMORIES } from "./DmwMemory";
import { CHAPTER_ACTION_LABELS } from "../core/ChapterConfig";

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
  onTestSound: () => void;
}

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
  private readonly interludeOverlay: HTMLElement;
  private readonly choiceCards: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly bossHud: HTMLElement;
  private readonly bossHpBar: HTMLElement;
  private readonly bossShieldBar: HTMLElement;
  private readonly bossStateValue: HTMLElement;
  private readonly rescuedValue: HTMLElement;
  private readonly smokeValue: HTMLElement;
  private readonly finaleOverlay: HTMLElement;
  private readonly finaleProgress: HTMLElement;
  private readonly critLayer: HTMLElement;
  private readonly critTimers = new Set<number>();
  private readonly growthBar: HTMLElement;
  private readonly stageValue: HTMLElement;
  private readonly fragmentValue: HTMLElement;
  private readonly formValue: HTMLElement;
  private readonly dashLabel: HTMLElement;
  private chapterNumber = 1;
  private chapterTitle = "迷雾破局";
  private formName = "提灯旅人";
  private readonly energyBar: HTMLElement;
  private readonly energyValue: HTMLElement;
  private readonly healthBar: HTMLElement;
  private readonly healthValue: HTMLElement;
  private readonly dashBar: HTMLElement;
  private readonly dashValue: HTMLElement;
  private readonly damageFlash: HTMLElement;
  private readonly dashFlash: HTMLElement;
  private readonly pulseFlash: HTMLElement;
  private readonly subtitleBar: HTMLElement;
  private readonly subtitleText: HTMLElement;
  private readonly resultTitle: HTMLElement;
  private readonly resultCopy: HTMLElement;
  private readonly resultTime: HTMLElement;
  private readonly resultTrajectory: HTMLElement;
  private readonly settingsModal: SettingsModal;
  private subtitleTimer: number | null = null;
  private interludeTimer: number | null = null;
  private skipInterlude: (() => void) | null = null;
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
      <div class="damage-flash" data-damage-flash aria-hidden="true"></div>
      <div class="skill-flash dash-flash" data-dash-flash aria-hidden="true"></div>
      <div class="skill-flash pulse-flash" data-pulse-flash aria-hidden="true"></div>
      <div class="gamepad-host" data-gamepad-host></div>

      <header class="hud is-hidden" data-hud>
        <div class="growth-track" aria-label="自我碎片进度 0/15"><span data-growth-bar></span></div>
        <div class="hud-row">
          <div class="hud-chapter">
            <span class="hud-kicker">CHAPTER <span data-chapter-number>01</span></span>
            <strong data-stage>第一章 · 迷雾破局</strong>
            <span class="hud-form">提灯旅人</span>
            <span class="hud-count"><span data-fragments>0 / 24</span></span>
          </div>
          <button class="icon-button" type="button" data-pause aria-label="暂停游戏">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          </button>
        </div>
        <div class="hud-meters">
          <div class="hud-meter energy-meter"><span>心智稳定</span><div><i data-energy-bar></i></div><strong data-energy>100</strong></div>
          <div class="hud-meter health-meter"><span>生命</span><div><i data-health-bar></i></div><strong data-health>100</strong></div>
          <div class="hud-meter dash-meter"><span>脱困冲刺</span><div><i data-dash-bar></i></div><strong data-dash>就绪</strong></div>
        </div>
        <div class="hud-actions"><span data-primary-label>A · 净化</span><span data-secondary-label>B · 冲刺</span></div>
      </header>

      <section class="boss-hud is-hidden" data-boss-hud aria-label="Boss 状态">
        <div class="boss-heading"><span data-boss-state>压制巡航</span><strong>混沌教条巨兽</strong></div>
        <div class="boss-bar" aria-label="Boss 生命"><i data-boss-hp-bar></i></div>
        <div class="boss-bar boss-shield-bar" aria-label="Boss 护盾"><i data-boss-shield-bar></i></div>
        <div class="boss-meta"><span>救援队友 <b data-rescued-value>0 / 4</b></span><span>战术烟雾 <b data-smoke-value>就绪</b></span></div>
      </section>

      <div class="crit-layer" data-crit-layer aria-hidden="true"></div>

      <div class="finale-quote is-hidden" data-finale-overlay aria-hidden="true">
        <div class="finale-white-flash" data-finale-flash></div>
        <div class="dmw-memory" data-dmw-memory>
          <p class="eyebrow">DIGITAL MIND WAVE · MEMORY LINK</p>
          <div class="dmw-cards">${DMW_MEMORIES.map((memory, index) => `<div class="dmw-card" data-dmw-card="${index}"><span class="dmw-icon">${memory.icon}</span><strong>${memory.title}</strong><em>${memory.line}</em></div>`).join("")}</div>
        </div>
        <div class="finale-belief" data-finale-belief>
          <p class="eyebrow">THE PATH IS YOURS</p>
          <blockquote>“Embrace your dreams. Whatever happens, build your own path.”</blockquote>
          <p class="finale-translation">拥抱你的梦想——不必走别人预设的路，去开辟属于你自己的无名之径。</p>
        </div>
        <div class="finale-progress"><i data-finale-progress></i></div>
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
          <p class="menu-hint">WASD / 方向键移动 · J / 左键净化 · K / Space / 右键冲刺</p>
        </div>
      </div>

      <div class="overlay interlude-overlay is-hidden" data-interlude-overlay>
        <div class="interlude-shell">
          <p class="eyebrow" data-interlude-chapter>CHAPTER I</p>
          <h2 data-interlude-title>迷雾破局</h2>
          <div class="interlude-rule"></div>
          <p class="interlude-subtitle" data-interlude-subtitle>第一幕 · 找回自我</p>
          <blockquote data-interlude-quote></blockquote>
          <p class="interlude-hint">点击或按任意键继续</p>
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
          <p class="eyebrow" data-result-eyebrow>CHAPTER I COMPLETE</p>
          <h2 data-result-title>迷雾破局</h2>
          <p class="menu-copy" data-result-copy>你收集了 15 枚自我碎片。</p>
          <div class="result-summary">
            <div><span data-result-time-label>旅程时长</span><strong data-result-time>00:00</strong></div>
            <div><span>成长轨迹</span><strong data-result-trajectory>微光 → 初芒</strong></div>
            <div class="is-hidden" data-result-allies><span>救援队友</span><strong data-result-allies-count>0 / 4</strong></div>
          </div>
          <p class="next-chapter-hint">第二章 · 余烬 —— 即将展开</p>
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
    this.interludeOverlay = this.requireElement<HTMLElement>("[data-interlude-overlay]");
    this.choiceCards = this.requireElement<HTMLElement>("[data-choice-cards]");
    this.hud = this.requireElement<HTMLElement>("[data-hud]");
    this.bossHud = this.requireElement<HTMLElement>("[data-boss-hud]");
    this.bossHpBar = this.requireElement<HTMLElement>("[data-boss-hp-bar]");
    this.bossShieldBar = this.requireElement<HTMLElement>("[data-boss-shield-bar]");
    this.bossStateValue = this.requireElement<HTMLElement>("[data-boss-state]");
    this.rescuedValue = this.requireElement<HTMLElement>("[data-rescued-value]");
    this.smokeValue = this.requireElement<HTMLElement>("[data-smoke-value]");
    this.finaleOverlay = this.requireElement<HTMLElement>("[data-finale-overlay]");
    this.finaleProgress = this.requireElement<HTMLElement>("[data-finale-progress]");
    this.critLayer = this.requireElement<HTMLElement>("[data-crit-layer]");
    this.growthBar = this.requireElement<HTMLElement>("[data-growth-bar]");
    this.stageValue = this.requireElement<HTMLElement>("[data-stage]");
    this.fragmentValue = this.requireElement<HTMLElement>("[data-fragments]");
    this.formValue = this.requireElement<HTMLElement>(".hud-form");
    this.dashLabel = this.requireElement<HTMLElement>(".dash-meter > span");
    this.requireElement<HTMLElement>("[data-chapter-number]").textContent = "01";
    this.energyBar = this.requireElement<HTMLElement>("[data-energy-bar]");
    this.energyValue = this.requireElement<HTMLElement>("[data-energy]");
    this.healthBar = this.requireElement<HTMLElement>("[data-health-bar]");
    this.healthValue = this.requireElement<HTMLElement>("[data-health]");
    this.dashBar = this.requireElement<HTMLElement>("[data-dash-bar]");
    this.dashValue = this.requireElement<HTMLElement>("[data-dash]");
    this.damageFlash = this.requireElement<HTMLElement>("[data-damage-flash]");
    this.dashFlash = this.requireElement<HTMLElement>("[data-dash-flash]");
    this.pulseFlash = this.requireElement<HTMLElement>("[data-pulse-flash]");
    this.subtitleBar = this.requireElement<HTMLElement>("[data-subtitle]");
    this.subtitleText = this.requireElement<HTMLElement>("[data-subtitle-text]");
    this.resultTitle = this.requireElement<HTMLElement>("[data-result-title]");
    this.resultCopy = this.requireElement<HTMLElement>("[data-result-copy]");
    this.resultTime = this.requireElement<HTMLElement>("[data-result-time]");
    this.resultTrajectory = this.requireElement<HTMLElement>("[data-result-trajectory]");
    this.settingsModal = new SettingsModal(this.root, settings, callbacks.onTestSound);

    this.bindEvents();
  }

  showState(state: GamePhase): void {
    this.menuOverlay.classList.toggle("is-hidden", state !== GamePhase.MENU);
    this.pauseOverlay.classList.toggle("is-hidden", state !== GamePhase.PAUSED);
    this.resultOverlay.classList.toggle("is-hidden", state !== GamePhase.WIN && state !== GamePhase.LOSE);
    this.hud.classList.toggle("is-hidden", state !== GamePhase.PLAYING);
    if (state !== GamePhase.PLAYING) {
      this.hideSubtitle();
      this.hideChoiceCards();
      this.hideBossHud();
      this.hideFinaleQuote();
      this.skipChapterInterlude();
    }
  }

  setHudVisible(visible: boolean): void {
    this.hud.classList.toggle("is-hidden", !visible);
  }

  setHitStop(seconds: number): void {
    const clamped = Math.max(0, seconds);
    this.root.dataset.hitStop = clamped.toFixed(3);
    if (clamped > 0) {
      const previous = Number(this.root.dataset.hitStopPeak ?? 0) || 0;
      this.root.dataset.hitStopPeak = Math.max(previous, clamped).toFixed(3);
    }
  }

  setCollectedTotal(total: number): void {
    this.setData(this.root, "totalCollected", String(Math.max(0, Math.floor(total))));
  }

  resetTelemetry(): void {
    const keys = [
      "fragments", "nutrients", "route", "routeLocked", "repairCollected",
      "fistCharge", "charge", "size", "wallCracked", "wallBroken", "rooted",
      "dashActive", "dashCharged", "bossHp", "bossShield", "bossState",
      "bossX", "bossZ", "rescued", "smoke", "smokeCooldown", "critCooldown",
      "hidden", "crit", "hitStopPeak", "totalCollected", "nearestAllyX", "nearestAllyZ",
      "nearestPickupX", "nearestPickupZ", "nearestFragmentX", "nearestFragmentZ",
      "playerX", "playerZ", "dashCooldown", "hp", "energy",
    ];
    for (const key of keys) delete this.root.dataset[key];
    this.setHitStop(0);
    this.finaleOverlay.dataset.finaleSeconds = "0";
    this.finaleProgress.style.transform = "scaleX(0)";
    const resultPanel = this.requireElement<HTMLElement>(".result-panel");
    delete resultPanel.dataset.collected;
    delete resultPanel.dataset.rescued;
    delete resultPanel.dataset.duration;
    resultPanel.classList.remove("is-final");
    this.critLayer.replaceChildren();
    this.hideBossHud();
    this.hideFinaleQuote();
  }

  setChapter(chapter: number, title: string, formName: string, skillName: string, metric = "自我碎片"): void {
    this.chapterNumber = chapter;
    this.chapterTitle = title;
    this.formName = formName;
    this.dashLabel.textContent = skillName;
    this.stageValue.textContent = `第${["一", "二", "三", "四"][chapter - 1] ?? chapter}章 · ${title}`;
    this.requireElement<HTMLElement>("[data-chapter-number]").textContent = String(chapter).padStart(2, "0");
    this.requireElement<HTMLElement>(".growth-track").dataset.metric = metric;
    this.fragmentValue.textContent = `0 / ${chapter === 1 ? 24 : chapter === 2 ? 4 : chapter === 3 ? 20 : 4}`;
    this.setRouteState(false, 0);
    const [primary, secondary] = CHAPTER_ACTION_LABELS[chapter - 1]!;
    this.updateActionLabels(primary, secondary);
  }

  updateActionLabels(primaryLabel: string, secondaryLabel: string): void {
    this.requireElement<HTMLElement>("[data-primary-label]").textContent = `A · ${primaryLabel}`;
    this.requireElement<HTMLElement>("[data-secondary-label]").textContent = `B · ${secondaryLabel}`;
    this.dashLabel.textContent = secondaryLabel;
  }

  setRouteState(locked: boolean, seconds: number): void {
    this.hud.classList.toggle("is-locked", locked);
    this.setText(this.formValue, locked
      ? `${this.formName} · 路线锁定${seconds > 0 ? ` ${Math.ceil(seconds)}s` : " · 四角重修"}`
      : this.formName);
  }

  setObjective(text: string): void {
    this.hud.classList.toggle("is-locked", false);
    this.setText(this.formValue, text);
  }

  setHud(collected = 0, target = 24): void {
    this.stageValue.textContent = `第${["一", "二", "三", "四"][this.chapterNumber - 1] ?? this.chapterNumber}章 · ${this.chapterTitle}`;
    this.fragmentValue.textContent = `${collected} / ${target}`;
    const progress = Math.min(collected / target, 1);
    this.growthBar.style.transform = `scaleX(${progress})`;
    this.growthBar.parentElement?.animate(
      [{ filter: "brightness(1)" }, { filter: "brightness(1.9)" }, { filter: "brightness(1)" }],
      { duration: 360, easing: "ease-out" },
    );
    this.root.dataset.growth = progress.toFixed(3);
    const metric = this.requireElement<HTMLElement>(".growth-track").dataset.metric ?? "自我碎片";
    this.requireElement<HTMLElement>(".growth-track").setAttribute("aria-label", `${metric}进度 ${collected}/${target}`);
  }

  setEnergy(current: number, max: number): void {
    const ratio = max > 0 ? Math.min(Math.max(current / max, 0), 1) : 0;
    this.setMeterRatio(this.energyBar, ratio);
    this.setText(this.energyValue, String(Math.ceil(current)));
    this.energyBar.closest(".hud-meter")?.classList.toggle("is-low", ratio < 0.3);
    this.setData(this.root, "energy", String(Math.ceil(current)));
  }

  setHealth(current: number, max: number): void {
    const ratio = max > 0 ? Math.min(Math.max(current / max, 0), 1) : 0;
    this.setMeterRatio(this.healthBar, ratio);
    this.setText(this.healthValue, String(Math.ceil(current)));
    this.healthBar.closest(".hud-meter")?.classList.toggle("is-low", ratio < 0.3);
    this.setData(this.root, "hp", String(Math.ceil(current)));
  }

  setDashCooldown(remaining: number, duration: number): void {
    const ratio = duration > 0 ? 1 - Math.min(Math.max(remaining / duration, 0), 1) : 1;
    this.setMeterRatio(this.dashBar, ratio);
    this.setText(this.dashValue, remaining <= 0.001 ? "就绪" : `${remaining.toFixed(1)}s`);
    this.dashBar.closest(".hud-meter")?.classList.toggle("is-cooling", remaining > 0.001);
  }

  flashDamage(): void {
    this.damageFlash.classList.remove("is-active");
    void this.damageFlash.offsetWidth;
    this.damageFlash.classList.add("is-active");
    this.hud.classList.remove("is-warning");
    void this.hud.offsetWidth;
    this.hud.classList.add("is-warning");
  }

  flashDash(): void {
    this.dashFlash.classList.remove("is-active");
    void this.dashFlash.offsetWidth;
    this.dashFlash.classList.add("is-active");
  }

  flashPulse(): void {
    this.pulseFlash.classList.remove("is-active");
    void this.pulseFlash.offsetWidth;
    this.pulseFlash.classList.add("is-active");
  }

  showBossHud(): void {
    this.bossHud.classList.remove("is-hidden");
  }

  hideBossHud(): void {
    this.bossHud.classList.add("is-hidden");
  }

  setBossHealth(current: number, max: number): void {
    const ratio = max > 0 ? Math.min(Math.max(current / max, 0), 1) : 0;
    this.bossHpBar.style.transform = `scaleX(${ratio})`;
    this.bossHud.dataset.bossHp = String(Math.ceil(current));
  }

  setBossShield(current: number, max: number): void {
    const ratio = max > 0 ? Math.min(Math.max(current / max, 0), 1) : 0;
    this.bossShieldBar.style.transform = `scaleX(${ratio})`;
    this.bossHud.dataset.bossShield = String(Math.ceil(current));
    this.bossHud.classList.toggle("is-shield-broken", current <= 0);
  }

  setBossState(state: "patrol" | "charge" | "stunned"): void {
    const labels = {
      patrol: "压制巡航",
      charge: "蓄力狂暴",
      stunned: "破防虚弱",
    } as const;
    this.bossStateValue.textContent = labels[state];
    this.bossHud.dataset.bossState = state;
  }

  setAllies(rescued: number, total: number): void {
    this.rescuedValue.textContent = `${rescued} / ${total}`;
    this.bossHud.dataset.rescued = String(rescued);
  }

  setSmoke(remaining: number): void {
    this.setText(this.smokeValue, remaining > 0.05 ? `${remaining.toFixed(1)}s` : "就绪");
    this.bossHud.classList.toggle("is-hidden-smoke", remaining > 0.05);
    this.setData(this.bossHud, "smoke", remaining.toFixed(2));
  }

  showCrit(damage: number): void {
    const number = document.createElement("span");
    number.className = "crit-number";
    number.textContent = `-${damage} CRIT`;
    number.style.setProperty("--crit-offset", `${(Math.random() - 0.5) * 90}px`);
    this.critLayer.appendChild(number);
    const remove = (): void => { number.remove(); };
    number.addEventListener("animationend", remove, { once: true });
    const timer = window.setTimeout(() => {
      this.critTimers.delete(timer);
      remove();
    }, 1100);
    this.critTimers.add(timer);
  }

  showFinaleQuote(): void {
    this.finaleOverlay.classList.remove("is-hidden");
    this.finaleOverlay.setAttribute("aria-hidden", "false");
    this.setFinaleProgress(0);
  }

  hideFinaleQuote(): void {
    this.finaleOverlay.classList.add("is-hidden");
    this.finaleOverlay.setAttribute("aria-hidden", "true");
  }

  setFinaleProgress(seconds: number): void {
    this.finaleProgress.style.transform = `scaleX(${Math.min(Math.max(seconds / 5.8, 0), 1)})`;
    this.finaleOverlay.dataset.finaleSeconds = seconds.toFixed(2);
    this.requireElement<HTMLElement>("[data-finale-flash]").style.opacity = String(0.85 * Math.max(0, 1 - seconds / 0.4));
    const memory = this.requireElement<HTMLElement>("[data-dmw-memory]");
    memory.classList.toggle("is-visible", seconds >= 0.4);
    memory.classList.toggle("is-gathering", seconds >= 2.6);
    for (const [index, card] of [...this.root.querySelectorAll<HTMLElement>("[data-dmw-card]")].entries()) {
      const locked = seconds >= [1.2, 1.8, 2.4][index]!;
      card.classList.toggle("is-locked", locked);
      const memoryIndex = locked ? index : (Math.floor(seconds * 13) + index) % 3;
      if (card.dataset.memory !== String(memoryIndex)) {
        const entry = DMW_MEMORIES[memoryIndex]!;
        card.querySelector(".dmw-icon")!.innerHTML = entry.icon;
        card.querySelector("strong")!.textContent = entry.title;
        card.querySelector("em")!.textContent = entry.line;
        card.dataset.memory = String(memoryIndex);
      }
    }
    this.requireElement<HTMLElement>("[data-finale-belief]").classList.toggle("is-visible", seconds >= 4.6);
    this.finaleOverlay.style.opacity = String(seconds > 5.5 ? Math.max(0, (5.8 - seconds) / 0.3) : 1);
  }

  showSubtitle(text: string, duration = 4200): void {
    if (this.subtitleTimer !== null) window.clearTimeout(this.subtitleTimer);
    this.subtitleText.textContent = text;
    this.subtitleBar.setAttribute("aria-hidden", "false");
    this.subtitleBar.classList.add("is-visible");
    if (duration > 0 && Number.isFinite(duration)) {
      this.subtitleTimer = window.setTimeout(() => this.hideSubtitle(), duration);
    }
  }

  hideSubtitle(): void {
    if (this.subtitleTimer !== null) window.clearTimeout(this.subtitleTimer);
    this.subtitleTimer = null;
    this.subtitleBar.classList.remove("is-visible");
    this.subtitleBar.setAttribute("aria-hidden", "true");
  }

  showChapterInterlude(
    chapterNum: number,
    title: string,
    subtitle: string,
    netaQuote: string,
    duration = 3000,
  ): Promise<void> {
    this.skipChapterInterlude();
    this.requireElement<HTMLElement>("[data-interlude-chapter]").textContent = `CHAPTER ${this.toRoman(chapterNum)}`;
    this.requireElement<HTMLElement>("[data-interlude-title]").textContent = title;
    this.requireElement<HTMLElement>("[data-interlude-subtitle]").textContent = subtitle;
    this.requireElement<HTMLElement>("[data-interlude-quote]").textContent = netaQuote;
    this.interludeOverlay.classList.remove("is-hidden");
    this.interludeOverlay.setAttribute("aria-hidden", "false");

    return new Promise((resolve) => {
      let skipEvent: ((event: Event) => void) | null = null;
      const finish = (): void => {
        if (this.interludeTimer !== null) window.clearTimeout(this.interludeTimer);
        this.interludeTimer = null;
        this.interludeOverlay.classList.add("is-hidden");
        this.interludeOverlay.setAttribute("aria-hidden", "true");
        if (skipEvent) {
          window.removeEventListener("keydown", skipEvent, true);
          window.removeEventListener("pointerdown", skipEvent, true);
        }
        this.interludeOverlay.removeEventListener("click", finish);
        this.skipInterlude = null;
        resolve();
      };
      skipEvent = (event: Event): void => {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish();
      };
      this.skipInterlude = finish;
      this.interludeTimer = window.setTimeout(finish, duration);
      window.addEventListener("keydown", skipEvent, { capture: true, once: true });
      window.addEventListener("pointerdown", skipEvent, { capture: true, once: true });
      this.interludeOverlay.addEventListener("click", finish, { once: true });
    });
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

  showResult(
    result: GamePhase.WIN | GamePhase.LOSE,
    durationSeconds: number,
    collected = 0,
    rescued = 0,
  ): void {
    const won = result === GamePhase.WIN;
    const final = won && this.chapterNumber === 4;
    const resultPanel = this.requireElement<HTMLElement>(".result-panel");
    resultPanel.classList.toggle("is-final", final);
    resultPanel.dataset.collected = String(collected);
    resultPanel.dataset.rescued = String(rescued);
    resultPanel.dataset.duration = String(Math.floor(durationSeconds));
    this.resultTitle.textContent = final
      ? "无名之径"
      : won
        ? this.chapterTitle
        : ["迷失于雾", "拳意未成", "风沙止步", "战地未竟"][this.chapterNumber - 1] ?? "前路未竟";
    this.resultCopy.textContent = final
      ? `你收集了 ${collected} 枚成长碎片，救回 ${rescued} 名队友。迷雾散去后，路终于由你自己定义。`
      : won
        ? this.chapterNumber === 3
          ? `你收集了 ${collected} 份技术养分，撞碎了现实高墙。每一棵树，都是下一段旅程的底气。`
          : this.chapterNumber === 2
            ? `你收集了 ${collected} 颗拳意光点。笨功夫，也能打出破局的一拳。`
            : `你收集了 ${collected} 枚自我碎片。不必再活在别人的视线里。`
        : "前路还未走完。调整节奏，再走一次。";
    this.requireElement<HTMLElement>("[data-result-eyebrow]").textContent = final
      ? "JOURNEY COMPLETE"
      : won
        ? `CHAPTER ${this.toRoman(this.chapterNumber)} COMPLETE`
        : `CHAPTER ${this.toRoman(this.chapterNumber)} UNFINISHED`;
    this.resultOverlay.dataset.result = won ? "win" : "lose";
    this.requireElement<HTMLElement>("[data-result-time-label]").textContent = final ? "总旅程时长" : "旅程时长";
    this.resultTime.textContent = this.formatDuration(durationSeconds);
    this.resultTrajectory.textContent = final
      ? "旅人 → 侠客 → 树灵 → 庸医"
      : won
        ? "微光 → 初芒 → 破局 → 新生"
        : `${this.formName} · 再次觉醒`;
    const alliesSummary = this.requireElement<HTMLElement>("[data-result-allies]");
    alliesSummary.classList.toggle("is-hidden", !final);
    this.requireElement<HTMLElement>("[data-result-allies-count]").textContent = `${rescued} / 4`;
    const nextHint = this.requireElement<HTMLElement>(".next-chapter-hint");
    nextHint.textContent = this.chapterNumber === 3 ? "第四章 · 战地庸医 —— 即将展开" : this.chapterNumber === 2 ? "第三章 · 荒野种树 —— 即将展开" : "第二章 · 野球霸王 —— 即将展开";
    nextHint.classList.toggle("is-hidden", !won || final);
    this.hideBossHud();
  }

  dispose(): void {
    this.eventController.abort();
    this.settingsModal.dispose();
    for (const timer of this.critTimers) window.clearTimeout(timer);
    this.critTimers.clear();
    this.critLayer.replaceChildren();
    this.hideSubtitle();
    this.hideBossHud();
    this.hideFinaleQuote();
    this.skipChapterInterlude();
    this.root.remove();
  }

  private bindEvents(): void {
    const options = { signal: this.eventController.signal };
    this.bindClick("[data-start]", this.callbacks.onStart, options);
    this.bindClick("[data-resume]", this.callbacks.onResume, options);
    this.bindClick("[data-restart]", this.callbacks.onRestart, options);
    this.bindClick("[data-result-restart]", this.callbacks.onRestart, options);
    this.bindClick("[data-pause]", this.callbacks.onPause, options);
    this.choiceCards.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const card = target?.closest<HTMLButtonElement>(".choice-card");
      const choice = this.activeChoices.find((item) => item.id === card?.dataset.choiceId);
      if (!choice) return;
      this.hideChoiceCards();
      choice.onSelect?.();
    }, options);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>("[data-open-settings]")) {
      button.addEventListener("click", () => this.settingsModal.show(), options);
    }
  }

  private skipChapterInterlude(): void {
    this.skipInterlude?.();
  }

  private bindClick(selector: string, callback: () => void, options: AddEventListenerOptions): void {
    this.requireElement<HTMLButtonElement>(selector).addEventListener("click", callback, options);
  }

  private toRoman(chapter: number): string {
    const numerals = ["0", "I", "II", "III", "IV"];
    return numerals[chapter] ?? numerals[0] ?? "0";
  }

  private formatDuration(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const remainder = total % 60;
    return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }

  private requireElement<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) throw new Error(`GameUI element not found: ${selector}`);
    return element;
  }

  private setText(element: HTMLElement, text: string): void {
    if (element.textContent !== text) element.textContent = text;
  }

  private setMeterRatio(element: HTMLElement, ratio: number): void {
    const transform = `scaleX(${ratio})`;
    if (element.style.transform !== transform) element.style.transform = transform;
  }

  private setData(element: HTMLElement, key: string, value: string): void {
    if (element.dataset[key] !== value) element.dataset[key] = value;
  }
}
