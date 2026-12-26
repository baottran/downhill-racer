// Dusk, from last glow at the summit to blue twilight at the fjord. Colours are linear RGB.
import { lerp } from './noise.ts';
import { track } from './track.ts';

export type RGB = [number, number, number];
export interface AtmosphereValues {
  zenith: RGB; horizon: RGB; glow: RGB;   // sky overhead, all round the horizon, and the warm strip
  sunColor: RGB; sunIntensity: number;    // low directional light
  skyLight: RGB; groundLight: RGB; ambient: number;
  hazeDensity: number;                    // per metre
  exposure: number;
  lamps: number;                          // 0-1, how lit reflectors, lamps and windows are
}
/** Where the last light comes from: down the valley, low, ahead and to the right. */
export const GLOW_DIR = normal(...track.glow);
function normal(x: number, y: number, z: number): RGB { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; }

/** Sunset over the Pacific: gold among the redwoods, orange along the headlands, rose and violet over the city. */
const BAY: [number, AtmosphereValues][] = [
  [0, { zenith: [0.15, 0.30, 0.60], horizon: [0.62, 0.60, 0.62], glow: [2.3, 1.05, 0.34], sunColor: [1, 0.68, 0.36], sunIntensity: 3.4,
    skyLight: [0.62, 0.78, 1], groundLight: [0.46, 0.38, 0.24], ambient: 2.4, hazeDensity: 0.000042, exposure: 1.0, lamps: 0.1 }],
  [0.35, { zenith: [0.13, 0.26, 0.56], horizon: [0.66, 0.52, 0.50], glow: [2.5, 0.98, 0.27], sunColor: [1, 0.57, 0.27], sunIntensity: 3.2,
    skyLight: [0.60, 0.70, 1], groundLight: [0.45, 0.33, 0.22], ambient: 1.8, hazeDensity: 0.000045, exposure: 1.0, lamps: 0.25 }],
  [0.7, { zenith: [0.095, 0.17, 0.42], horizon: [0.54, 0.36, 0.42], glow: [2.2, 0.72, 0.22], sunColor: [1, 0.47, 0.23], sunIntensity: 2.3,
    skyLight: [0.58, 0.60, 1], groundLight: [0.38, 0.26, 0.26], ambient: 1.6, hazeDensity: 0.000052, exposure: 1.1, lamps: 0.7 }],
  [1, { zenith: [0.060, 0.10, 0.30], horizon: [0.38, 0.25, 0.36], glow: [1.7, 0.50, 0.23], sunColor: [1, 0.43, 0.28], sunIntensity: 1.4,
    skyLight: [0.52, 0.54, 1], groundLight: [0.28, 0.20, 0.27], ambient: 1.4, hazeDensity: 0.000060, exposure: 1.25, lamps: 1 }],
];
/** An evening in spring, from the last sun to night: gold through the cedars, pink over the blossoms, blue mist in the hairpins, then the lights of the city and the old town. */
const PASS: [number, AtmosphereValues][] = [
  [0, { zenith: [0.060, 0.115, 0.29], horizon: [0.34, 0.23, 0.30], glow: [1.45, 0.60, 0.30], sunColor: [1, 0.62, 0.40], sunIntensity: 1.6,
    skyLight: [0.50, 0.58, 1], groundLight: [0.34, 0.26, 0.28], ambient: 1.15, hazeDensity: 0.000075, exposure: 1.25, lamps: 0.7 }],
  [0.15, { zenith: [0.105, 0.185, 0.42], horizon: [0.60, 0.37, 0.46], glow: [1.70, 0.74, 0.52], sunColor: [1, 0.62, 0.52], sunIntensity: 1.8,
    skyLight: [0.62, 0.62, 1], groundLight: [0.46, 0.34, 0.40], ambient: 1.55, hazeDensity: 0.000028, exposure: 1.1, lamps: 0.6 }],
  [0.29, { zenith: [0.095, 0.170, 0.40], horizon: [0.56, 0.36, 0.48], glow: [1.55, 0.66, 0.52], sunColor: [1, 0.60, 0.55], sunIntensity: 1.5,
    skyLight: [0.58, 0.62, 1], groundLight: [0.42, 0.34, 0.44], ambient: 1.5, hazeDensity: 0.000032, exposure: 1.1, lamps: 0.6 }],
  [0.35, { zenith: [0.070, 0.140, 0.32], horizon: [0.36, 0.33, 0.47], glow: [1.15, 0.52, 0.46], sunColor: [0.95, 0.62, 0.66], sunIntensity: 0.9,
    skyLight: [0.48, 0.62, 1], groundLight: [0.30, 0.34, 0.48], ambient: 1.35, hazeDensity: 0.000800, exposure: 1.15, lamps: 0.7 }],
  [0.54, { zenith: [0.032, 0.066, 0.18], horizon: [0.165, 0.150, 0.27], glow: [0.70, 0.29, 0.27], sunColor: [0.75, 0.66, 0.90], sunIntensity: 0.6,
    skyLight: [0.42, 0.54, 1], groundLight: [0.24, 0.26, 0.42], ambient: 1.0, hazeDensity: 0.000700, exposure: 1.3, lamps: 0.9 }],
  [0.62, { zenith: [0.0065, 0.0135, 0.050], horizon: [0.032, 0.034, 0.098], glow: [0.44, 0.160, 0.120], sunColor: [0.58, 0.72, 1], sunIntensity: 0.9,
    skyLight: [0.36, 0.48, 1], groundLight: [0.24, 0.20, 0.38], ambient: 0.68, hazeDensity: 0.000046, exposure: 1.5, lamps: 1 }],
  [1, { zenith: [0.0050, 0.0105, 0.038], horizon: [0.025, 0.038, 0.088], glow: [0.30, 0.115, 0.090], sunColor: [0.58, 0.74, 1], sunIntensity: 0.95,
    skyLight: [0.36, 0.52, 1], groundLight: [0.20, 0.22, 0.38], ambient: 0.70, hazeDensity: 0.000046, exposure: 1.55, lamps: 1 }],
];
const FJORD: [number, AtmosphereValues][] = [
  [0, { zenith: [0.13, 0.25, 0.52], horizon: [0.50, 0.60, 0.80], glow: [1.45, 0.66, 0.30], sunColor: [1, 0.60, 0.36], sunIntensity: 1.5,
    skyLight: [0.38, 0.58, 1], groundLight: [0.357, 0.462, 0.693], ambient: 2.0, hazeDensity: 0.000085, exposure: 1.0, lamps: 0.25 }],
  [0.4, { zenith: [0.085, 0.18, 0.42], horizon: [0.36, 0.47, 0.70], glow: [1.15, 0.50, 0.27], sunColor: [1, 0.55, 0.38], sunIntensity: 0.75,
    skyLight: [0.32, 0.53, 1], groundLight: [0.231, 0.336, 0.567], ambient: 1.75, hazeDensity: 0.000100, exposure: 1.12, lamps: 0.55 }],
  [0.75, { zenith: [0.040, 0.095, 0.26], horizon: [0.17, 0.27, 0.48], glow: [0.62, 0.27, 0.20], sunColor: [0.9, 0.55, 0.5], sunIntensity: 0.3,
    skyLight: [0.27, 0.47, 1], groundLight: [0.147, 0.231, 0.441], ambient: 1.25, hazeDensity: 0.000125, exposure: 1.35, lamps: 0.85 }],
  [1, { zenith: [0.020, 0.052, 0.165], horizon: [0.090, 0.165, 0.34], glow: [0.34, 0.16, 0.17], sunColor: [0.7, 0.55, 0.65], sunIntensity: 0.12,
    skyLight: [0.24, 0.43, 1], groundLight: [0.105, 0.168, 0.357], ambient: 0.95, hazeDensity: 0.000145, exposure: 1.6, lamps: 1 }],
];

const KEYS = { fjord: FJORD, bay: BAY, pass: PASS }[track.id];

/** progress: 0 at the summit, 1 at the finish. */
export function atmosphere(progress: number): AtmosphereValues {
  let i = 0; while (i < KEYS.length - 2 && progress > KEYS[i + 1][0]) i++;
  const [p0, a] = KEYS[i], [p1, b] = KEYS[i + 1], t = Math.min(1, Math.max(0, (progress - p0) / (p1 - p0)));
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a) as (keyof AtmosphereValues)[]) {
    const u = a[k], v = b[k];
    out[k] = typeof u === 'number' ? lerp(u, v as number, t) : u.map((c, j) => lerp(c, (v as RGB)[j], t));
  }
  return out as unknown as AtmosphereValues;
}
