import type { VirtualGamepadMode } from "../core/GameSettings";

export interface VirtualGamepadCallbacks {
  onMoveAxisChange: (x: number, y: number) => void;
  onPrimaryChange: (pressed: boolean) => void;
  onSecondaryChange: (pressed: boolean) => void;
}

const JOYSTICK_DEADZONE = 0.15;

export class VirtualGamepad {
  private readonly root: HTMLElement;
  private readonly joystick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly primaryButton: HTMLButtonElement;
  private readonly secondaryButton: HTMLButtonElement;
  private readonly callbacks: VirtualGamepadCallbacks;
  private readonly eventController = new AbortController();
  private readonly touchDevice =
    navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches;
  private displayMode: VirtualGamepadMode = "auto";
  private active = false;
  private joystickPointerId: number | null = null;

  constructor(container: HTMLElement, callbacks: VirtualGamepadCallbacks) {
    this.callbacks = callbacks;
    this.root = document.createElement("div");
    this.root.className = "virtual-gamepad is-hidden";
    this.root.dataset.virtualGamepad = "";
    this.root.innerHTML = `
      <div class="joystick-base" data-joystick role="application" aria-label="虚拟移动摇杆">
        <span class="joystick-ring" aria-hidden="true"></span>
        <span class="joystick-knob" data-joystick-knob aria-hidden="true"></span>
      </div>
      <div class="action-buttons">
        <button class="action-button action-secondary" type="button" data-action-secondary aria-label="副技能 B，冲刺或毒奶烟雾">
          <strong>B</strong><span>冲刺</span>
        </button>
        <button class="action-button action-primary" type="button" data-action-primary aria-label="主技能 A，冲击或急救电击">
          <strong>A</strong><span>净化</span>
        </button>
      </div>
    `;
    container.appendChild(this.root);

    this.joystick = this.requireElement<HTMLElement>("[data-joystick]");
    this.knob = this.requireElement<HTMLElement>("[data-joystick-knob]");
    this.primaryButton = this.requireElement<HTMLButtonElement>("[data-action-primary]");
    this.secondaryButton = this.requireElement<HTMLButtonElement>("[data-action-secondary]");

    this.bindEvents();
    this.updateVisibility();
  }

  setDisplayMode(mode: VirtualGamepadMode): void {
    this.displayMode = mode;
    this.updateVisibility();
  }

  updateActionLabels(primaryLabel: string, secondaryLabel: string): void {
    this.primaryButton.querySelector("span")!.textContent = primaryLabel;
    this.secondaryButton.querySelector("span")!.textContent = secondaryLabel;
    this.primaryButton.setAttribute("aria-label", `A，${primaryLabel}`);
    this.secondaryButton.setAttribute("aria-label", `B，${secondaryLabel}`);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.resetJoystick();
      this.setButtonState(this.primaryButton, false);
      this.setButtonState(this.secondaryButton, false);
      this.setActionDataset(true, false);
      this.setActionDataset(false, false);
    }
    this.updateVisibility();
  }

  dispose(): void {
    this.eventController.abort();
    this.resetJoystick();
    this.root.remove();
  }

  private bindEvents(): void {
    const options = { signal: this.eventController.signal };
    this.joystick.addEventListener("pointerdown", this.handleJoystickDown, options);
    this.joystick.addEventListener("pointermove", this.handleJoystickMove, options);
    this.joystick.addEventListener("pointerup", this.handleJoystickEnd, options);
    this.joystick.addEventListener("pointercancel", this.handleJoystickEnd, options);
    this.joystick.addEventListener("lostpointercapture", this.handleJoystickEnd, options);
    this.bindActionButton(this.primaryButton, true, options);
    this.bindActionButton(this.secondaryButton, false, options);
  }

  private bindActionButton(
    button: HTMLButtonElement,
    primary: boolean,
    options: AddEventListenerOptions,
  ): void {
    button.addEventListener(
      "pointerdown",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        button.setPointerCapture(event.pointerId);
        this.setButtonState(button, true);
        this.setActionDataset(primary, true);
        if (primary) {
          this.callbacks.onPrimaryChange(true);
        } else {
          this.callbacks.onSecondaryChange(true);
        }
      },
      options,
    );
    const release = (event: PointerEvent): void => {
      event.preventDefault();
      this.setButtonState(button, false);
      this.setActionDataset(primary, false);
      if (primary) {
        this.callbacks.onPrimaryChange(false);
      } else {
        this.callbacks.onSecondaryChange(false);
      }
    };
    button.addEventListener("pointerup", release, options);
    button.addEventListener("pointercancel", release, options);
    button.addEventListener("lostpointercapture", release, options);
  }

  private readonly handleJoystickDown = (event: PointerEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (this.joystickPointerId !== null) {
      return;
    }
    this.joystickPointerId = event.pointerId;
    this.joystick.setPointerCapture(event.pointerId);
    this.joystick.classList.add("is-engaged");
    this.updateJoystick(event.clientX, event.clientY);
  };

  private readonly handleJoystickMove = (event: PointerEvent): void => {
    if (event.pointerId !== this.joystickPointerId) {
      return;
    }
    event.preventDefault();
    this.updateJoystick(event.clientX, event.clientY);
  };

  private readonly handleJoystickEnd = (event: PointerEvent): void => {
    if (event.pointerId !== this.joystickPointerId) {
      return;
    }
    event.preventDefault();
    this.resetJoystick();
  };

  private updateJoystick(clientX: number, clientY: number): void {
    const bounds = this.joystick.getBoundingClientRect();
    const radius = Math.max(bounds.width * 0.32, 1);
    let x = (clientX - (bounds.left + bounds.width / 2)) / radius;
    let y = (clientY - (bounds.top + bounds.height / 2)) / radius;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }

    this.knob.style.transform = `translate(${x * radius}px, ${y * radius}px)`;
    this.root.dataset.axisX = x.toFixed(3);
    this.root.dataset.axisY = y.toFixed(3);

    if (length <= JOYSTICK_DEADZONE) {
      this.callbacks.onMoveAxisChange(0, 0);
      return;
    }

    const scale = (length - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
    this.callbacks.onMoveAxisChange(x * scale, y * scale);
  }

  private resetJoystick(): void {
    const pointerId = this.joystickPointerId;
    this.joystickPointerId = null;
    if (pointerId !== null && this.joystick.hasPointerCapture(pointerId)) {
      this.joystick.releasePointerCapture(pointerId);
    }
    this.joystick.classList.remove("is-engaged");
    this.knob.style.transform = "translate(0px, 0px)";
    this.root.dataset.axisX = "0.000";
    this.root.dataset.axisY = "0.000";
    this.callbacks.onMoveAxisChange(0, 0);
  }

  private setButtonState(button: HTMLButtonElement, pressed: boolean): void {
    button.classList.toggle("is-pressed", pressed);
  }

  private setActionDataset(primary: boolean, pressed: boolean): void {
    this.root.dataset[primary ? "primary" : "secondary"] = String(pressed);
  }

  private updateVisibility(): void {
    const enabled =
      this.active &&
      (this.displayMode === "always" || (this.displayMode === "auto" && this.touchDevice));
    this.root.classList.toggle("is-hidden", !enabled);
  }

  private requireElement<T extends Element>(selector: string): T {
    const element = this.root.querySelector<T>(selector);
    if (!element) {
      throw new Error(`VirtualGamepad element not found: ${selector}`);
    }
    return element;
  }
}
