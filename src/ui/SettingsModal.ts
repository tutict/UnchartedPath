import type { GameSettings } from "../core/GameSettings";

export class SettingsModal {
  private readonly root: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly settings: GameSettings;
  private readonly onTestSound: () => void;
  private readonly eventController = new AbortController();
  private readonly closeButton: HTMLButtonElement;
  private readonly volumeInput: HTMLInputElement;
  private readonly volumeOutput: HTMLOutputElement;
  private unsubscribe: (() => void) | null = null;
  private open = false;

  constructor(
    container: HTMLElement,
    settings: GameSettings,
    onTestSound: () => void,
  ) {
    this.settings = settings;
    this.onTestSound = onTestSound;
    this.root = document.createElement("div");
    this.root.className = "settings-overlay is-hidden";
    this.root.dataset.settingsModal = "";
    this.root.innerHTML = `
      <section class="settings-panel" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header class="settings-header">
          <div>
            <p class="eyebrow">PREFERENCES</p>
            <h2 id="settings-title">系统设置</h2>
          </div>
          <button class="icon-button" type="button" data-settings-close aria-label="关闭设置">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
          </button>
        </header>

        <div class="settings-body">
          <fieldset class="setting-group">
            <legend>虚拟手柄</legend>
            <div class="segmented-control">
              <label><input type="radio" name="gamepad-mode" value="auto" /><span>自动 Auto</span></label>
              <label><input type="radio" name="gamepad-mode" value="always" /><span>始终 On</span></label>
              <label><input type="radio" name="gamepad-mode" value="off" /><span>隐藏 Off</span></label>
            </div>
          </fieldset>

          <fieldset class="setting-group">
            <legend>PC 移动</legend>
            <div class="segmented-control">
              <label><input type="radio" name="control-mode" value="direction" /><span>WASD / 方向键</span></label>
              <label><input type="radio" name="control-mode" value="mouse" /><span>鼠标跟随</span></label>
            </div>
          </fieldset>

          <div class="setting-group volume-setting">
            <div class="setting-label-row">
              <label for="sfx-volume">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z" /><path d="M16 9c1.5 1.7 1.5 4.3 0 6M19 6c3.2 3.3 3.2 8.7 0 12" /></svg>
                音效音量
              </label>
              <output for="sfx-volume" data-volume-output>70%</output>
            </div>
            <input id="sfx-volume" data-sfx-volume type="range" min="0" max="100" step="1" value="70" />
            <button class="secondary-button settings-test-sound" type="button" data-test-sound>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 9 6-9 6Z" /></svg>
              <span>试听</span>
            </button>
          </div>

          <fieldset class="setting-group">
            <legend>画面特效</legend>
            <div class="segmented-control">
              <label><input type="radio" name="effects-quality" value="high" /><span>高 High</span></label>
              <label><input type="radio" name="effects-quality" value="low" /><span>流畅 Low</span></label>
            </div>
          </fieldset>
        </div>
      </section>
    `;
    container.appendChild(this.root);

    this.overlay = this.root;
    this.closeButton = this.requireElement<HTMLButtonElement>("[data-settings-close]");
    this.volumeInput = this.requireElement<HTMLInputElement>("[data-sfx-volume]");
    this.volumeOutput = this.requireElement<HTMLOutputElement>("[data-volume-output]");

    this.bindEvents();
    this.unsubscribe = this.settings.subscribe(() => this.syncControls());
  }

  show(): void {
    this.open = true;
    this.syncControls();
    this.overlay.classList.remove("is-hidden");
    this.closeButton.focus();
  }

  hide(): void {
    this.open = false;
    this.overlay.classList.add("is-hidden");
  }

  dispose(): void {
    this.eventController.abort();
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.root.remove();
  }

  private bindEvents(): void {
    const options = { signal: this.eventController.signal };
    this.closeButton.addEventListener("click", () => this.hide(), options);
    this.overlay.addEventListener(
      "click",
      (event) => {
        if (event.target === this.overlay) {
          this.hide();
        }
      },
      options,
    );
    this.requireElement<HTMLButtonElement>("[data-test-sound]").addEventListener(
      "click",
      this.onTestSound,
      options,
    );

    for (const input of this.root.querySelectorAll<HTMLInputElement>(
      'input[name="gamepad-mode"]',
    )) {
      input.addEventListener(
        "change",
        () => {
          if (input.checked) {
            this.settings.update({
              virtualGamepad: input.value as "auto" | "always" | "off",
            });
          }
        },
        options,
      );
    }

    for (const input of this.root.querySelectorAll<HTMLInputElement>(
      'input[name="control-mode"]',
    )) {
      input.addEventListener(
        "change",
        () => {
          if (input.checked) {
            this.settings.update({ controlMode: input.value as "direction" | "mouse" });
          }
        },
        options,
      );
    }

    for (const input of this.root.querySelectorAll<HTMLInputElement>(
      'input[name="effects-quality"]',
    )) {
      input.addEventListener(
        "change",
        () => {
          if (input.checked) {
            this.settings.update({ effectsQuality: input.value as "high" | "low" });
          }
        },
        options,
      );
    }

    this.volumeInput.addEventListener(
      "input",
      () => {
        const volume = Number(this.volumeInput.value) / 100;
        this.volumeOutput.textContent = `${this.volumeInput.value}%`;
        this.settings.update({ sfxVolume: volume });
      },
      options,
    );

    window.addEventListener(
      "keydown",
      (event) => {
        if (!this.open || event.code !== "Escape") {
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        this.hide();
      },
      { capture: true, signal: this.eventController.signal },
    );
  }

  private syncControls(): void {
    const settings = this.settings.value;
    const gamepadInput = this.root.querySelector<HTMLInputElement>(
      `input[name="gamepad-mode"][value="${settings.virtualGamepad}"]`,
    );
    const controlInput = this.root.querySelector<HTMLInputElement>(
      `input[name="control-mode"][value="${settings.controlMode}"]`,
    );
    const qualityInput = this.root.querySelector<HTMLInputElement>(
      `input[name="effects-quality"][value="${settings.effectsQuality}"]`,
    );
    if (gamepadInput) gamepadInput.checked = true;
    if (controlInput) controlInput.checked = true;
    if (qualityInput) qualityInput.checked = true;
    this.volumeInput.value = String(Math.round(settings.sfxVolume * 100));
    this.volumeOutput.textContent = `${Math.round(settings.sfxVolume * 100)}%`;
    this.overlay.dataset.controlMode = settings.controlMode;
    this.overlay.dataset.effectsQuality = settings.effectsQuality;
  }

  private requireElement<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) {
      throw new Error(`SettingsModal element not found: ${selector}`);
    }
    return element;
  }
}
