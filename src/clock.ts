export const CLOCK_KEY = "com.example.dynamic-day-cycle/state";
export const MAP_CONFIG_KEY = "com.example.dynamic-day-cycle/map-config";

export type TintLayer = "DRAWING" | "ATTACHMENT";
export type Schedule = "always" | "night" | "day";
export type Biome = "urban" | "desert" | "forest" | "snow";
export type VisualPriority = "aura" | "day-cycle";

export type ClockState = {
  enabled: boolean;
  running: boolean;
  speed: number;
  anchorReal: number;
  anchorGame: number;
  sunrise: number;
  sunset: number;
  // Campos legados mantidos para compatibilidade com cenas e versões anteriores.
  tint: boolean;
  strength: number;
  tintLayer: TintLayer;
  stagger: number;
  biome: Biome;
  visualPriority: VisualPriority;
};

export type MapConfig = {
  enabled: boolean;
  biome: Biome;
  strength: number;
  tintLayer: TintLayer;
  transitionDuration: number;
  transitionSmoothness: number;
};

export const DEFAULT_CLOCK: ClockState = {
  enabled: false,
  running: false,
  speed: 60,
  anchorReal: 0,
  anchorGame: 12 * 3600,
  sunrise: 6,
  sunset: 18,
  tint: true,
  strength: 0.9,
  tintLayer: "DRAWING",
  stagger: 20,
  biome: "urban",
  visualPriority: "aura"
};

export const DEFAULT_MAP_CONFIG: MapConfig = {
  enabled: false,
  biome: "urban",
  strength: 0.9,
  tintLayer: "DRAWING",
  transitionDuration: 90,
  transitionSmoothness: 0.65
};

export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 4, 8, 16, 32, 60, 64, 120, 240, 720];

function num(value: unknown, fallback: number, min: number, max: number) {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, n));
}

function isBiome(value: unknown): value is Biome {
  return value === "urban" || value === "desert" || value === "forest" || value === "snow";
}

export function normalizeClock(raw: unknown): ClockState {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_CLOCK;
  return {
    enabled: r.enabled === true,
    running: r.running === true,
    speed: num(r.speed, d.speed, 0.01, 5000),
    anchorReal: num(r.anchorReal, d.anchorReal, 0, 8.64e15),
    anchorGame: num(r.anchorGame, d.anchorGame, -1e12, 1e12),
    sunrise: num(r.sunrise, d.sunrise, 0, 23.99),
    sunset: num(r.sunset, d.sunset, 0, 23.99),
    tint: r.tint !== false,
    strength: num(r.strength, d.strength, 0.2, 1),
    tintLayer: r.tintLayer === "ATTACHMENT" ? "ATTACHMENT" : "DRAWING",
    stagger: num(r.stagger, d.stagger, 0, 90),
    biome: isBiome(r.biome) ? r.biome : d.biome,
    visualPriority: r.visualPriority === "day-cycle" ? "day-cycle" : "aura"
  };
}

export function normalizeMapConfig(raw: unknown, fallbackClock: ClockState = DEFAULT_CLOCK): MapConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_MAP_CONFIG;
  return {
    // Mapas sem configuração permanecem sem filtro até o mestre ativá-los.
    enabled: r.enabled === true,
    biome: isBiome(r.biome) ? r.biome : (isBiome(fallbackClock.biome) ? fallbackClock.biome : d.biome),
    strength: num(r.strength, fallbackClock.strength || d.strength, 0.2, 1),
    tintLayer: r.tintLayer === "ATTACHMENT" ? "ATTACHMENT" : (r.tintLayer === "DRAWING" ? "DRAWING" : fallbackClock.tintLayer || d.tintLayer),
    transitionDuration: num(r.transitionDuration, d.transitionDuration, 0, 240),
    transitionSmoothness: num(r.transitionSmoothness, d.transitionSmoothness, 0, 1)
  };
}

export function readClock(meta: Record<string, unknown> | undefined | null): ClockState | null {
  const raw = meta?.[CLOCK_KEY];
  return raw && typeof raw === "object" ? normalizeClock(raw) : null;
}

export function gameSeconds(c: ClockState, now = Date.now()) {
  return c.running ? c.anchorGame + ((now - c.anchorReal) / 1000) * c.speed : c.anchorGame;
}

export function hourOfDay(c: ClockState, now = Date.now()) {
  const h = (gameSeconds(c, now) / 3600) % 24;
  return h < 0 ? h + 24 : h;
}

export function formatHour(h: number) {
  const total = Math.floor(h * 60);
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return String(hh).padStart(2, "0") + ":" + String(mm).padStart(2, "0");
}

export function parseHour(text: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h + min / 60 : null;
}

export type Phase = "dawn" | "day" | "dusk" | "night";
export const PHASE_LABELS: Record<Phase, string> = {
  dawn: "Amanhecer", day: "Dia", dusk: "Entardecer", night: "Noite"
};

export function phaseAt(h: number, c: ClockState): Phase {
  if (h >= c.sunrise - 1 && h < c.sunrise + 1) return "dawn";
  if (h >= c.sunrise + 1 && h < c.sunset - 1) return "day";
  if (h >= c.sunset - 1 && h < c.sunset + 1) return "dusk";
  return "night";
}

function hashId(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return h;
}

export function staggerHours(id: string, staggerMinutes: number) {
  const u = ((hashId(id) >>> 0) % 2001) / 1000 - 1;
  return (u * staggerMinutes) / 60;
}

export function isDayAt(h: number, c: ClockState) {
  return h >= c.sunrise && h < c.sunset;
}

export function lightIsOn(id: string, schedule: Schedule, c: ClockState | null, now = Date.now()) {
  if (!c || !c.enabled || schedule === "always") return true;
  let h = hourOfDay(c, now) - staggerHours(id, c.stagger);
  h = ((h % 24) + 24) % 24;
  const day = isDayAt(h, c);
  return schedule === "night" ? !day : day;
}

type Rgb = [number, number, number];
const PALETTES: Record<Biome, { night: Rgb; predawn: Rgb; dawn: Rgb; day: Rgb; dusk: Rgb; twilight: Rgb }> = {
  urban: { night: [35, 50, 80], predawn: [90, 105, 135], dawn: [220, 190, 160], day: [255, 255, 255], dusk: [210, 150, 110], twilight: [70, 80, 110] },
  desert: { night: [50, 65, 120], predawn: [110, 120, 170], dawn: [255, 170, 110], day: [255, 235, 200], dusk: [255, 130, 70], twilight: [100, 80, 140] },
  forest: { night: [30, 60, 100], predawn: [80, 120, 140], dawn: [160, 200, 130], day: [210, 240, 200], dusk: [190, 130, 90], twilight: [60, 90, 120] },
  snow: { night: [60, 90, 150], predawn: [130, 160, 200], dawn: [210, 190, 180], day: [230, 245, 255], dusk: [200, 140, 130], twilight: [90, 120, 170] }
};

function keyframes(c: ClockState, config: MapConfig): { h: number; rgb: Rgb }[] {
  const p = PALETTES[config.biome];
  const d = Math.max(0.05, config.transitionDuration / 60);
  const wrap = (h: number) => ((h % 24) + 24) % 24;
  return [
    { h: c.sunrise - d, rgb: p.night },
    { h: c.sunrise - d / 3, rgb: p.predawn },
    { h: c.sunrise, rgb: p.dawn },
    { h: c.sunrise + d, rgb: p.day },
    { h: c.sunset - d, rgb: p.day },
    { h: c.sunset, rgb: p.dusk },
    { h: c.sunset + d / 2, rgb: p.twilight },
    { h: c.sunset + d * 1.17, rgb: p.night }
  ].map(k => ({ h: wrap(k.h), rgb: k.rgb })).sort((a, b) => a.h - b.h);
}

export function tintHex(h: number, c: ClockState, config: MapConfig): string {
  const keys = keyframes(c, config);
  let a = keys[keys.length - 1], b = keys[0];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].h > h) {
      b = keys[i];
      a = keys[(i + keys.length - 1) % keys.length];
      break;
    }
    if (i === keys.length - 1) { a = keys[i]; b = keys[0]; }
  }
  const span = ((b.h - a.h) + 24) % 24 || 24;
  let t = Math.min(1, Math.max(0, (((h - a.h) + 24) % 24) / span));
  const smooth = t * t * (3 - 2 * t);
  t = t + (smooth - t) * config.transitionSmoothness;
  const strength = Math.min(1, Math.max(0, config.strength));

  return [0, 1, 2].map(i => {
    const v = a.rgb[i] + (b.rgb[i] - a.rgb[i]) * t;
    const adjusted = Math.round(255 - (255 - v) * strength);
    return Math.min(255, Math.max(20, adjusted)).toString(16).padStart(2, "0");
  }).join("");
}