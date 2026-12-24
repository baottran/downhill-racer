// Dusk, from last glow at the summit to blue twilight at the fjord. Colours are linear RGB.
import { lerp } from './noise.ts';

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
export const GLOW_DIR = normal(0.62, 0.05, -0.78);
function normal(x: number, y: number, z: number): RGB { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; }

const KEYS: [number, AtmosphereValues][] = [
  [0, { zenith: [0.13, 0.25, 0.52], horizon: [0.50, 0.60, 0.80], glow: [1.45, 0.66, 0.30], sunColor: [1, 0.60, 0.36], sunIntensity: 1.5,
    skyLight: [0.38, 0.58, 1], groundLight: [0.357, 0.462, 0.693], ambient: 2.0, hazeDensity: 0.000085, exposure: 1.0, lamps: 0.25 }],
  [0.4, { zenith: [0.085, 0.18, 0.42], horizon: [0.36, 0.47, 0.70], glow: [1.15, 0.50, 0.27], sunColor: [1, 0.55, 0.38], sunIntensity: 0.75,
    skyLight: [0.32, 0.53, 1], groundLight: [0.231, 0.336, 0.567], ambient: 1.75, hazeDensity: 0.000100, exposure: 1.12, lamps: 0.55 }],
  [0.75, { zenith: [0.040, 0.095, 0.26], horizon: [0.17, 0.27, 0.48], glow: [0.62, 0.27, 0.20], sunColor: [0.9, 0.55, 0.5], sunIntensity: 0.3,
    skyLight: [0.27, 0.47, 1], groundLight: [0.147, 0.231, 0.441], ambient: 1.25, hazeDensity: 0.000125, exposure: 1.35, lamps: 0.85 }],
  [1, { zenith: [0.020, 0.052, 0.165], horizon: [0.090, 0.165, 0.34], glow: [0.34, 0.16, 0.17], sunColor: [0.7, 0.55, 0.65], sunIntensity: 0.12,
    skyLight: [0.24, 0.43, 1], groundLight: [0.105, 0.168, 0.357], ambient: 0.95, hazeDensity: 0.000145, exposure: 1.6, lamps: 1 }],
];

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
