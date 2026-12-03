import { GamePhase } from "../core/GameState";
import type { GameSettings } from "../core/GameSettings";
import { SettingsModal } from "./SettingsModal";
import { RELICS, type Relic } from "../core/EquipmentSystem";
import { FINALE_DURATION, MEMORY_LOCK_TIMES } from "../core/ChapterConfig";
import type { ScreenEdgeMarker } from "../core/WaypointMath";
import { DMW_MEMORIES } from "./DmwMemory";
import { CHAPTER_ACTION_LABELS } from "../core/ChapterConfig";

function relicSlots(): string {
  return RELICS.map((relic, index) => {
    const pixels = relic.pixels.split("/").flatMap((row, y) => [...row].map((pixel, x) =>
      pixel === "." ? "" : `<i style="--x:${x};--y:${y};--pixel:${pixel === "+" ? "#fff4d2" : relic.color}"></i>`)).join("");
    return `<span class="relic-slot" data-relic="${relic.id}" role="listitem" aria-label="第 ${index + 1} 格未解锁">
      <button class="relic-button" type="button" aria-label="第 ${index + 1} 格未解锁" aria-expanded="false" disabled>
        <span class="relic-lock" aria-hidden="true"></span><span class="relic-icon" aria-hidden="true">${pixels}</span>
        <span class="relic-tooltip" role="tooltip" id="relic-tooltip-${relic.id}"></span>
      </button>
    </span>`;
  }).join("");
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
  private readonly interludeOverlay: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly relicBar: HTMLElement;
  private readonly relicNotice: HTMLElement;
  private readonly relicHighlightTimers = new Map<HTMLElement, number>();
  private readonly threatIndicatorLayer: HTMLElement;
  private readonly treeHud: HTMLElement;
  private readonly treeProgress: HTMLElement;
  private readonly treeBar: HTMLElement;
  private readonly treeStatus: HTMLElement;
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
  private readonly settingsModal: SettingsModal;
  private subtitleTimer: number | null = null;
  private interludeTimer: number | null = null;
  private skipInterlude: (() => void) | null = null;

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
        <div class="growth-track" aria-label="自我碎片进度 0/20"><span data-growth-bar></span></div>
        <div class="hud-row">
          <div class="hud-chapter">
            <span class="hud-kicker">CHAPTER <span data-chapter-number>01</span></span>
            <strong data-stage>第一章 · 迷雾破局</strong>
            <span class="hud-form">提灯旅人</span>
            <span class="hud-count"><span data-fragments>0 / 20</span></span>
          </div>
          <button class="icon-button" type="button" data-pause aria-label="暂停游戏">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg>
          </button>
        </div>
        <div class="hud-meters">
          <div class="hud-meter energy-meter"><span>心智稳定</span><div><i data-energy-bar></i></div><strong data-energy>100</strong></div>
          <div class="hud-meter health-meter"><span>生命</span><div><i data-health-bar></i></div><strong data-health>100</strong></div>
          <div class="hud-meter dash-meter"><span>觉醒冲刺</span><div><i data-dash-bar></i></div><strong data-dash>就绪</strong></div>
        </div>
        <div class="hud-actions"><span data-primary-label>A · 净化脉冲</span><span data-secondary-label>B · 冲刺</span></div>
      <p class="mouse-action-hint" data-mouse-action-hint>鼠标左键 = A · 鼠标右键 = B</p>
      </header>

      <section class="tree-hud is-hidden" data-tree-hud aria-label="愿望树状态">
        <div><strong>愿望树成长 <b data-tree-progress>0%</b></strong><span data-tree-status>树苗生命 100%</span></div>
        <div class="tree-meter" role="progressbar" aria-label="树木成长度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i data-tree-bar></i></div>
      </section>
      <div class="relic-bar is-hidden" data-relic-bar role="list" aria-label="传承装备">${relicSlots()}</div>
      <div class="relic-notice" data-relic-notice role="status" aria-live="polite"></div>
      <div class="threat-indicator-layer" data-threat-indicators aria-hidden="true">
        ${["top", "right", "bottom", "left"].map(edge => `<span class="threat-direction is-hidden" data-edge="${edge}"></span>`).join("")}
      </div>
      <section class="boss-hud is-hidden" data-boss-hud aria-label="Boss 状态">
        <div class="boss-heading"><span data-boss-state>压制巡航</span><strong>混沌教条巨兽</strong></div>
        <div class="boss-bar" aria-label="Boss 生命"><i data-boss-hp-bar></i></div>
        <div class="boss-bar boss-shield-bar" aria-label="Boss 护盾"><i data-boss-shield-bar></i></div>
        <div class="boss-meta"><span>救援队友 <b data-rescued-value>0 / 4</b></span><span>战术烟雾 <b data-smoke-value>就绪</b></span></div>
      </section>

      <div class="crit-layer" data-crit-layer aria-hidden="true"></div>
      <div class="subtitle-bar" data-subtitle role="status" aria-live="polite" aria-hidden="true">
        <p data-subtitle-text></p>
      </div>

      <div class="finale-quote is-hidden" data-finale-overlay aria-hidden="true">
        <div class="finale-white-flash" data-finale-flash></div>
        <div class="dmw-memory" data-dmw-memory>
          <p class="eyebrow">DIGITAL MIND WAVE · MEMORY LINK</p>
          <div class="dmw-cards">${DMW_MEMORIES.map((memory, index) => `<div class="dmw-card" data-dmw-card="${index}"><span class="dmw-icon">${memory.icon}</span><strong>${memory.title}</strong><em>${memory.line}</em></div>`).join("")}</div>
        </div>
        <div class="finale-belief" data-finale-belief>
          <blockquote>“Embrace your dreams. Whatever happens, build your own path.”</blockquote>
          <p class="finale-translation">拥抱你的梦想——不必走别人预设的路，去开辟属于你自己的无名之径。</p>
        </div>
        <div class="finale-progress"><i data-finale-progress></i></div>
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
          <p class="menu-hint">WASD / 方向键移动 · A 动作键 J / 左键 · B 动作键 K / B / 空格 / 右键</p>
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
          <p class="menu-copy" data-result-copy>在迷雾中继续探索。</p>
          <div class="result-summary">
            <div><span data-result-time-label>旅程时长</span><strong data-result-time>00:00</strong></div>
            <div class="is-hidden" data-result-allies><span>救援队友</span><strong data-result-allies-count>0 / 4</strong></div>
          </div>
          <div class="result-relics is-hidden" data-result-relics role="list" aria-label="已解锁装备"></div>
          <button class="primary-button" type="button" data-result-restart>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" /></svg>
            <span>再次启程</span>
          </button>
        </div>
      </div>

    `;
    container.appendChild(this.root);

    this.sceneHost = this.requireElement<HTMLElement>("[data-scene-host]");
    this.gamepadHost = this.requireElement<HTMLElement>("[data-gamepad-host]");
    this.menuOverlay = this.requireElement<HTMLElement>("[data-menu-overlay]");
    this.pauseOverlay = this.requireElement<HTMLElement>("[data-pause-overlay]");
    this.resultOverlay = this.requireElement<HTMLElement>("[data-result-overlay]");
    this.interludeOverlay = this.requireElement<HTMLElement>("[data-interlude-overlay]");
    this.hud = this.requireElement<HTMLElement>("[data-hud]");
    this.relicBar = this.requireElement("[data-relic-bar]");
    this.relicNotice = this.requireElement("[data-relic-notice]");
    this.threatIndicatorLayer = this.requireElement("[data-threat-indicators]");
    this.treeHud = this.requireElement("[data-tree-hud]");
    this.treeProgress = this.requireElement("[data-tree-progress]");
    this.treeStatus = this.requireElement("[data-tree-status]");
    this.treeBar = this.requireElement("[data-tree-bar]");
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
    this.settingsModal = new SettingsModal(this.root, settings, callbacks.onTestSound);

    this.bindEvents();
  }

  showState(state: GamePhase): void {
    this.menuOverlay.classList.toggle("is-hidden", state !== GamePhase.MENU);
    this.pauseOverlay.classList.toggle("is-hidden", state !== GamePhase.PAUSED);
    this.resultOverlay.classList.toggle("is-hidden", state !== GamePhase.WIN && state !== GamePhase.LOSE);
    this.setHudVisible(state === GamePhase.PLAYING);
    if (state !== GamePhase.PLAYING) this.setThreatIndicators([]);
    this.treeHud.classList.toggle("is-hidden", state !== GamePhase.PLAYING || this.chapterNumber !== 2);
    if (state !== GamePhase.PLAYING) {
      this.hideSubtitle();
      this.hideBossHud();
      this.hideFinaleQuote();
      this.skipChapterInterlude();
    }
  }

  setHudVisible(visible: boolean): void {
    this.hud.classList.toggle("is-hidden", !visible);
    this.relicBar.classList.toggle("is-hidden", !visible);
  }

  setThreatIndicators(markers: readonly ScreenEdgeMarker[]): void {
    for (const element of this.threatIndicatorLayer.querySelectorAll<HTMLElement>(".threat-direction")) {
      const marker = markers.find(entry => entry.edge === element.dataset.edge);
      element.classList.toggle("is-hidden", !marker);
      if (!marker) continue;
      element.style.left = `${(marker.x + 1) * 50}%`;
      element.style.top = `${(1 - marker.y) * 50}%`;
    }
  }

  resetRelics(): void {
    for (const [slot, timer] of this.relicHighlightTimers) {
      window.clearTimeout(timer);
      slot.classList.remove("is-unlocking");
    }
    this.relicHighlightTimers.clear();
    for (const [index, slot] of Array.from(this.relicBar.querySelectorAll<HTMLElement>(".relic-slot")).entries()) {
      slot.classList.remove("is-unlocked");
      slot.classList.remove("is-tooltip-pinned");
      slot.setAttribute("aria-label", `第 ${index + 1} 格未解锁`);
      const button = slot.querySelector<HTMLButtonElement>(".relic-button")!;
      button.disabled = true;
      button.setAttribute("aria-label", `第 ${index + 1} 格未解锁`);
      button.removeAttribute("aria-describedby");
      button.setAttribute("aria-expanded", "false");
      slot.querySelector<HTMLElement>(".relic-tooltip")!.textContent = "";
      for (const animation of slot.getAnimations({ subtree: true })) animation.cancel();
    }
    for (const animation of this.relicNotice.getAnimations()) animation.cancel();
    this.relicNotice.replaceChildren();
  }

  unlockRelic(relic: Relic): void {
    const slot = this.requireElement<HTMLElement>(`[data-relic="${relic.id}"]`);
    const description = `${relic.name} · ${relic.detail}`;
    slot.classList.add("is-unlocked");
    slot.setAttribute("aria-label", description);
    const button = slot.querySelector<HTMLButtonElement>(".relic-button")!;
    button.disabled = false;
    button.setAttribute("aria-label", relic.name);
    button.setAttribute("aria-describedby", `relic-tooltip-${relic.id}`);
    slot.querySelector<HTMLElement>(".relic-tooltip")!.textContent = `【${relic.name}】${relic.detail}`;
    this.pinRelicTooltip(null);
    const previousTimer = this.relicHighlightTimers.get(slot);
    if (previousTimer !== undefined) window.clearTimeout(previousTimer);
    slot.classList.add("is-unlocking");
    this.relicHighlightTimers.set(slot, window.setTimeout(() => {
      slot.classList.remove("is-unlocking");
      this.relicHighlightTimers.delete(slot);
    }, 3000));
    const icon = slot.querySelector<HTMLElement>(".relic-icon")!;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      icon.animate([
        { transform: "translateY(-105px) scale(2)", opacity: 0, filter: "brightness(4)" },
        { transform: "translateY(-20px) scale(1.7)", opacity: 1, filter: "brightness(3)" },
        { transform: "translateY(0) scale(1)", opacity: 1, filter: "brightness(1)" },
      ], { duration: 820, easing: "cubic-bezier(.16,1,.3,1)" });
    }
    const label = document.createElement("strong");
    label.textContent = `获得装备 · ${relic.name}`;
    const detail = document.createElement("span");
    detail.textContent = relic.detail;
    for (const animation of this.relicNotice.getAnimations()) animation.cancel();
    this.relicNotice.replaceChildren(label, detail);
    this.relicNotice.animate([{ opacity: 0 }, { opacity: 1, offset: 0.13 },
      { opacity: 1, offset: 0.82 }, { opacity: 0 }], { duration: 1500 });
  }

  setTreeHud(growth: number, health: number, wave: number): void {
    const percent = Math.round(growth * 100);
    this.treeHud.classList.remove("is-hidden");
    this.setText(this.treeProgress, `${percent}%`);
    this.setText(this.treeStatus, `树苗生命 ${Math.ceil(health)}% · 波次 ${wave}/3`);
    this.setMeterRatio(this.treeBar, growth);
    this.treeBar.parentElement?.setAttribute("aria-valuenow", String(percent));
    this.setData(this.root, "treeGrowth", String(percent));
    this.setData(this.root, "treeHealth", String(Math.ceil(health)));
    this.setData(this.root, "treeWave", String(wave));
  }

  hideTreeHud(): void {
    this.treeHud.classList.add("is-hidden");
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
    this.hideSubtitle();
    const keys = [
      "fragments", "nutrients", "route", "routeLocked", "repairCollected",
      "fistCharge", "charge", "size", "wallCracked", "wallBroken", "rooted",
      "dashActive", "dashCharged", "bossHp", "bossShield", "bossState",
      "bossX", "bossZ", "rescued", "smoke", "smokeCooldown", "critCooldown",
      "hidden", "crit", "hitStopPeak", "totalCollected", "nearestAllyX", "nearestAllyZ",
      "nearestPickupX", "nearestPickupZ", "nearestFragmentX", "nearestFragmentZ",
      "playerX", "playerZ", "dashCooldown", "hp", "energy",
      "nearestEnemyX", "nearestEnemyZ", "treeGrowth", "treeHealth", "treeWave", "wallEnergy", "wallHits", "wallZ",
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
    this.root.dataset.chapter = String(chapter);
    this.chapterTitle = title;
    this.formName = formName;
    this.dashLabel.textContent = skillName;
    this.stageValue.textContent = `第${["一", "二", "三", "四"][chapter - 1] ?? chapter}章 · ${title}`;
    this.requireElement<HTMLElement>("[data-chapter-number]").textContent = String(chapter).padStart(2, "0");
    this.requireElement<HTMLElement>(".growth-track").dataset.metric = metric;
    this.fragmentValue.textContent = "0";
    this.setText(this.formValue, formName);
    const [primary, secondary] = CHAPTER_ACTION_LABELS[chapter - 1]!;
    this.updateActionLabels(primary, secondary);
  }

  updateActionLabels(primaryLabel: string, secondaryLabel: string): void {
    this.requireElement<HTMLElement>("[data-primary-label]").textContent = `A · ${primaryLabel}`;
    this.requireElement<HTMLElement>("[data-secondary-label]").textContent = `B · ${secondaryLabel}`;
    this.root.querySelector<HTMLButtonElement>("[data-action-primary]")?.setAttribute("aria-label", `A，${primaryLabel}`);
    this.root.querySelector<HTMLButtonElement>("[data-action-secondary]")?.setAttribute("aria-label", `B，${secondaryLabel}`);
  }

  setWallHits(hits: number): void {
    this.setData(this.root, "wallHits", String(hits));
    if (hits > 0) this.setText(this.formValue, `${this.formName} · 石阵 ${hits}/3`);
  }

  setHud(collected: number, target: number): void {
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
    this.finaleProgress.style.transform = `scaleX(${Math.min(Math.max(seconds / FINALE_DURATION, 0), 1)})`;
    this.finaleOverlay.dataset.finaleSeconds = seconds.toFixed(2);
    this.requireElement<HTMLElement>("[data-finale-flash]").style.opacity = String((seconds < 0.15 ? 0.94 : 0));
    const memory = this.requireElement<HTMLElement>("[data-dmw-memory]");
    memory.classList.toggle("is-visible", seconds >= 0.4);
    memory.classList.toggle("is-gathering", seconds >= 2.6);
    for (const [index, card] of [...this.root.querySelectorAll<HTMLElement>("[data-dmw-card]")].entries()) {
      const locked = seconds >= MEMORY_LOCK_TIMES[index]!;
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
    this.requireElement<HTMLElement>("[data-finale-belief]").classList.toggle("is-visible", seconds >= 3.85);
    this.finaleOverlay.style.opacity = String(seconds >= FINALE_DURATION - 0.16 ? Math.max(0, (FINALE_DURATION - seconds) / 0.16) : 1);
  }

  showSubtitle(text: string, duration = 3000): void {
    this.hideSubtitle();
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
    this.requireElement<HTMLElement>("[data-interlude-chapter]").textContent = `CHAPTER ${String(chapterNum).padStart(2, "0")}`;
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
        : ["迷失于雾", "愿望树失守", "高墙未破", "战地未竟"][this.chapterNumber - 1] ?? "前路未竟";
    this.resultCopy.textContent = final
      ? "迷雾散去后，路终于由你自己定义。"
      : "前路还未走完。调整节奏，再走一次。";
    this.requireElement<HTMLElement>("[data-result-eyebrow]").textContent = final
      ? "JOURNEY COMPLETE"
      : won
        ? `CHAPTER ${this.toRoman(this.chapterNumber)} COMPLETE`
        : `CHAPTER ${this.toRoman(this.chapterNumber)} UNFINISHED`;
    this.resultOverlay.dataset.result = won ? "win" : "lose";
    this.requireElement<HTMLElement>("[data-result-time-label]").textContent = final ? "总旅程时长" : "旅程时长";
    this.resultTime.textContent = this.formatDuration(durationSeconds);
    const alliesSummary = this.requireElement<HTMLElement>("[data-result-allies]");
    alliesSummary.classList.toggle("is-hidden", !final);
    this.requireElement<HTMLElement>("[data-result-allies-count]").textContent = `${rescued} / 4`;
    const relics = this.requireElement<HTMLElement>("[data-result-relics]");
    relics.classList.toggle("is-hidden", !final);
    relics.replaceChildren(...Array.from(this.relicBar.querySelectorAll<HTMLElement>(".is-unlocked"), slot => {
      const resultSlot = slot.cloneNode(false) as HTMLElement;
      resultSlot.classList.remove("is-tooltip-pinned", "is-unlocking");
      resultSlot.append(slot.querySelector(".relic-icon")!.cloneNode(true));
      return resultSlot;
    }));
    this.hideBossHud();
  }

  dispose(): void {
    this.eventController.abort();
    this.settingsModal.dispose();
    for (const timer of this.critTimers) window.clearTimeout(timer);
    this.critTimers.clear();
    this.critLayer.replaceChildren();
    this.hideSubtitle();
    for (const timer of this.relicHighlightTimers.values()) window.clearTimeout(timer);
    this.relicHighlightTimers.clear();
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
    this.relicBar.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest<HTMLButtonElement>(".relic-button");
      const slot = button?.closest<HTMLElement>(".relic-slot");
      if (!button || button.disabled || !slot) return;
      this.pinRelicTooltip(slot.classList.contains("is-tooltip-pinned") ? null : slot);
    }, options);
    this.root.addEventListener("pointerdown", (event) => {
      if (!(event.target instanceof Node) || !this.relicBar.contains(event.target)) this.pinRelicTooltip(null);
    }, options);
    for (const button of this.root.querySelectorAll<HTMLButtonElement>("[data-open-settings]")) {
      button.addEventListener("click", () => this.settingsModal.show(), options);
    }
  }

  private pinRelicTooltip(activeSlot: HTMLElement | null): void {
    for (const slot of this.relicBar.querySelectorAll<HTMLElement>(".relic-slot")) {
      const pinned = slot === activeSlot;
      slot.classList.toggle("is-tooltip-pinned", pinned);
      slot.querySelector<HTMLButtonElement>(".relic-button")?.setAttribute("aria-expanded", String(pinned));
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
