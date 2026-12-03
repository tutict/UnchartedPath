import { Plane, Raycaster, Vector2, Vector3, type PerspectiveCamera } from "three";
import type { ControlMode } from "./GameSettings";

const GAMEPLAY_KEYS = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "KeyJ",
  "KeyK",
  "KeyB",
]);

const JOYSTICK_DEADZONE = 0.15;
const MOUSE_FOLLOW_DEADZONE = 0.4;

export interface MoveVector {
  x: number;
  y: number;
}

export class InputManager {
  readonly keys = new Set<string>();
  readonly pointerNdc = new Vector2();
  readonly groundPoint = new Vector3();
  readonly moveAxis: MoveVector = { x: 0, y: 0 };

  onEscape: (() => void) | null = null;
  onPrimaryAction: (() => void) | null = null;
  onSecondaryAction: (() => void) | null = null;

  private readonly raycaster = new Raycaster();
  private readonly groundPlane = new Plane(new Vector3(0, 1, 0), 0);
  private readonly intersection = new Vector3();
  private readonly virtualMoveAxis: MoveVector = { x: 0, y: 0 };
  private active = false;
  private controlMode: ControlMode = "direction";
  private mousePrimary = false;
  private mouseSecondary = false;
  private virtualPrimary = false;
  private virtualSecondary = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: PerspectiveCamera,
    private readonly getPlayerPosition: () => Vector3,
  ) {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("pointerup", this.handlePointerUp);
    window.addEventListener("pointercancel", this.handlePointerUp);
    window.addEventListener("blur", this.handleBlur);
    canvas.addEventListener("pointermove", this.handlePointerMove);
    canvas.addEventListener("pointerdown", this.handlePointerDown);
    canvas.addEventListener("contextmenu", this.handleContextMenu);
    canvas.addEventListener("touchstart", this.handleTouch, { passive: false });
    canvas.addEventListener("touchmove", this.handleTouch, { passive: false });
    canvas.addEventListener("touchend", this.handleTouch, { passive: false });
    canvas.addEventListener("touchcancel", this.handleTouch, { passive: false });
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.resetHeldState();
    }
  }

  setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    this.updateMoveAxis();
  }

  setVirtualMoveAxis(x: number, y: number): void {
    const length = Math.hypot(x, y);
    if (length <= JOYSTICK_DEADZONE) {
      this.virtualMoveAxis.x = 0;
      this.virtualMoveAxis.y = 0;
    } else {
      const scale = Math.min(length, 1) / length;
      this.virtualMoveAxis.x = x * scale;
      this.virtualMoveAxis.y = y * scale;
    }
    this.updateMoveAxis();
  }

  setVirtualPrimaryPressed(pressed: boolean): void {
    if (pressed && !this.virtualPrimary && this.active) {
      this.onPrimaryAction?.();
    }
    this.virtualPrimary = pressed;
  }

  setVirtualSecondaryPressed(pressed: boolean): void {
    if (pressed && !this.virtualSecondary && this.active) {
      this.onSecondaryAction?.();
    }
    this.virtualSecondary = pressed;
  }

  getMoveVector(): MoveVector {
    this.updateMoveAxis();
    return { x: this.moveAxis.x, y: this.moveAxis.y };
  }

  isActionPrimaryPressed(): boolean {
    return this.active && (this.keys.has("KeyJ") || this.mousePrimary || this.virtualPrimary);
  }

  isActionSecondaryPressed(): boolean {
    return this.active && (
      this.keys.has("Space") ||
      this.keys.has("KeyK") || this.keys.has("KeyB") ||
      this.mouseSecondary ||
      this.virtualSecondary
    );
  }

  update(): void {
    this.updateMoveAxis();
  }

  dispose(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("pointerup", this.handlePointerUp);
    window.removeEventListener("pointercancel", this.handlePointerUp);
    window.removeEventListener("blur", this.handleBlur);
    this.canvas.removeEventListener("pointermove", this.handlePointerMove);
    this.canvas.removeEventListener("pointerdown", this.handlePointerDown);
    this.canvas.removeEventListener("contextmenu", this.handleContextMenu);
    this.canvas.removeEventListener("touchstart", this.handleTouch);
    this.canvas.removeEventListener("touchmove", this.handleTouch);
    this.canvas.removeEventListener("touchend", this.handleTouch);
    this.canvas.removeEventListener("touchcancel", this.handleTouch);
    this.resetHeldState();
    this.onEscape = null;
    this.onPrimaryAction = null;
    this.onSecondaryAction = null;
  }

  private updateMoveAxis(): void {
    if (this.controlMode === "mouse") {
      const origin = this.getPlayerPosition();
      const x = this.groundPoint.x - origin.x;
      const y = this.groundPoint.z - origin.z;
      const distance = Math.hypot(x, y);
      if (distance <= MOUSE_FOLLOW_DEADZONE) {
        this.moveAxis.x = 0;
        this.moveAxis.y = 0;
      } else {
        this.moveAxis.x = x / distance;
        this.moveAxis.y = y / distance;
      }
      return;
    }

    const keyboardX =
      (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) -
      (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
    const keyboardY =
      (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0) -
      (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0);
    const x = keyboardX + this.virtualMoveAxis.x;
    const y = keyboardY + this.virtualMoveAxis.y;
    const length = Math.hypot(x, y);

    if (length > 1) {
      this.moveAxis.x = x / length;
      this.moveAxis.y = y / length;
    } else {
      this.moveAxis.x = x;
      this.moveAxis.y = y;
    }
  }

  private resetHeldState(): void {
    this.keys.clear();
    this.mousePrimary = false;
    this.mouseSecondary = false;
    this.virtualPrimary = false;
    this.virtualSecondary = false;
    this.virtualMoveAxis.x = 0;
    this.virtualMoveAxis.y = 0;
    this.moveAxis.x = 0;
    this.moveAxis.y = 0;
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.code === "Escape") {
      event.preventDefault();
      if (!event.repeat) {
        this.onEscape?.();
      }
      return;
    }

    if (!this.active || !GAMEPLAY_KEYS.has(event.code)) {
      return;
    }

    event.preventDefault();
    if (event.repeat) {
      return;
    }
    if (event.code === "Space" || event.code === "KeyK" || event.code === "KeyB") {
      this.onSecondaryAction?.();
    } else if (event.code === "KeyJ") {
      this.onPrimaryAction?.();
    }
    this.keys.add(event.code);
    this.updateMoveAxis();
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
    this.updateMoveAxis();
  };

  private readonly handleBlur = (): void => {
    this.resetHeldState();
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    this.updatePointer(event.clientX, event.clientY);
    if (event.pointerType === "mouse") {
      if (this.active && (event.button === 0 || event.button === 2)) event.preventDefault();
      this.syncMouseButtons(event.buttons, true);
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.updatePointer(event.clientX, event.clientY);
    if (event.pointerType !== "mouse") {
      return;
    }
    if (this.active && (event.button === 0 || event.button === 2)) event.preventDefault();
    this.syncMouseButtons(event.buttons, true);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") {
      return;
    }
    this.syncMouseButtons(event.type === "pointercancel" ? 0 : event.buttons, false);
  };

  private syncMouseButtons(buttons: number, trigger: boolean): void {
    const primary = this.active && (buttons & 1) !== 0;
    const secondary = this.active && (buttons & 2) !== 0;
    const newPrimary = primary && !this.mousePrimary;
    const newSecondary = secondary && !this.mouseSecondary;
    this.mousePrimary = primary;
    this.mouseSecondary = secondary;
    if (trigger && newPrimary) this.onPrimaryAction?.();
    if (trigger && newSecondary && this.active) this.onSecondaryAction?.();
  }

  private readonly handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private readonly handleTouch = (event: TouchEvent): void => {
    event.preventDefault();
    const touch = event.touches[0];
    if (touch) {
      this.updatePointer(touch.clientX, touch.clientY);
    }
  };

  private updatePointer(clientX: number, clientY: number): void {
    const bounds = this.canvas.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) {
      return;
    }

    this.pointerNdc.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.groundPlane, this.intersection)) {
      this.groundPoint.copy(this.intersection);
    }
    this.updateMoveAxis();
  }
}
