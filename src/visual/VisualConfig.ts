/** Shared art-direction tokens. Keep scene, VFX and UI palettes aligned. */
export const VISUAL_COLORS = {
  background: 0x0a111d,
  fog: 0x718196,
  distantFog: 0x394a61,
  stone: 0x3b4b60,
  stoneDark: 0x222e40,
  stoneLight: 0x52657b,
  shadow: 0x070c15,
  teal: 0x2dd4bf,
  tealDark: 0x1c6f73,
  gold: 0xfbbf24,
  goldCore: 0xfff1b8,
  goldDeep: 0xc98118,
  red: 0xb92f49,
  redDeep: 0x4a1024,
  redMist: 0x7e1d35,
} as const;

export const VISUAL_TUNING = {
  arenaRadius: 19,
  fogHeight: 1.8,
  baseRevealRadius: 4.2,
  revealPerFragment: 0.11,
  maxRevealRadius: 9,
  lanternBaseIntensity: 2.4,
  lanternIntensityPerFragment: 0.06,
  lanternMaxIntensity: 4,
  lanternBaseRadius: 14,
  lanternRadiusPerFragment: 0.08,
  lanternMaxRadius: 16,
  maxParticles: 300,
} as const;

export const FRONTIER_GRASS_LIMIT = 48;
export const TREE_GRASS_LIMIT = 90;
export const FRAGMENT_GLOW_LIMIT = 25;
export const FINALE_PARTICLES = { feathers: 80, embers: 72, gathering: 84 } as const;

export const CSS_VISUAL_TOKENS = {
  background: "#0a111d",
  panel: "rgba(10, 17, 29, 0.82)",
  panelBorder: "rgba(251, 191, 36, 0.2)",
  text: "#eef5ff",
  muted: "#a6b6cd",
  teal: "#2dd4bf",
  gold: "#fbbf24",
  red: "#f87171",
} as const;
