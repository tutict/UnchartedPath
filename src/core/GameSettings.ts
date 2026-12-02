export type VirtualGamepadMode = "auto" | "always" | "off";
export type ControlMode = "direction" | "mouse";
export type EffectsQuality = "high" | "low";

export interface GameSettingsData {
  virtualGamepad: VirtualGamepadMode;
  controlMode: ControlMode;
  sfxVolume: number;
  effectsQuality: EffectsQuality;
}

export type GameSettingsListener = (settings: GameSettingsData) => void;

const STORAGE_KEY = "uncharted-path.settings.v1";

export const DEFAULT_GAME_SETTINGS: GameSettingsData = {
  virtualGamepad: "auto",
  controlMode: "direction",
  sfxVolume: 0.7,
  effectsQuality: "high",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function sanitizeSettings(value: unknown): GameSettingsData {
  if (!isRecord(value)) {
    return { ...DEFAULT_GAME_SETTINGS };
  }

  const virtualGamepad = value.virtualGamepad;
  const controlMode = value.controlMode;
  const sfxVolume = value.sfxVolume;
  const effectsQuality = value.effectsQuality;

  return {
    virtualGamepad:
      virtualGamepad === "auto" || virtualGamepad === "always" || virtualGamepad === "off"
        ? virtualGamepad
        : DEFAULT_GAME_SETTINGS.virtualGamepad,
    controlMode:
      controlMode === "direction" || controlMode === "mouse"
        ? controlMode
        : DEFAULT_GAME_SETTINGS.controlMode,
    sfxVolume:
      typeof sfxVolume === "number" && Number.isFinite(sfxVolume)
        ? Math.min(Math.max(sfxVolume, 0), 1)
        : DEFAULT_GAME_SETTINGS.sfxVolume,
    effectsQuality:
      effectsQuality === "high" || effectsQuality === "low"
        ? effectsQuality
        : DEFAULT_GAME_SETTINGS.effectsQuality,
  };
}

function loadSettings(): GameSettingsData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeSettings(JSON.parse(raw) as unknown) : { ...DEFAULT_GAME_SETTINGS };
  } catch {
    return { ...DEFAULT_GAME_SETTINGS };
  }
}

export class GameSettings {
  private data = loadSettings();
  private readonly listeners = new Set<GameSettingsListener>();

  get value(): GameSettingsData {
    return { ...this.data };
  }

  update(patch: Partial<GameSettingsData>): void {
    this.data = sanitizeSettings({ ...this.data, ...patch });
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Storage can be unavailable in privacy modes; settings still apply for this session.
    }
    for (const listener of [...this.listeners]) {
      listener(this.value);
    }
  }

  subscribe(listener: GameSettingsListener): () => void {
    this.listeners.add(listener);
    listener(this.value);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
