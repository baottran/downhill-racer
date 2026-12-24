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
  [0, { zenith: [0.10, 0.19, 0.42], horizon: [0.42, 0.50, 0.68], glow: [1.5, 0.62, 0.24], sunColor: [1, 0.55, 0.3], sunIntensity: 1.7,
    skyLight: [0.42, 0.58, 1], groundLight: [0.2, 0.22, 0.3], ambient: 1.9, hazeDensity: 0.00020, exposure: 1.0, lamps: 0.25 }],
  [0.4, { zenith: [0.055, 0.115, 0.30], horizon: [0.27, 0.35, 0.55], glow: [1.1, 0.42, 0.20], sunColor: [1, 0.48, 0.3], sunIntensity: 0.9,
    skyLight: [0.36, 0.52, 1], groundLight: [0.14, 0.17, 0.26], ambient: 1.5, hazeDensity: 0.00024, exposure: 1.15, lamps: 0.55 }],
  [0.75, { zenith: [0.028, 0.065, 0.19], horizon: [0.13, 0.20, 0.38], glow: [0.6, 0.22, 0.17], sunColor: [0.9, 0.5, 0.45], sunIntensity: 0.35,
    skyLight: [0.30, 0.47, 1], groundLight: [0.08, 0.11, 0.2], ambient: 1.05, hazeDensity: 0.00030, exposure: 1.4, lamps: 0.85 }],
  [1, { zenith: [0.016, 0.040, 0.13], horizon: [0.075, 0.13, 0.28], glow: [0.32, 0.13, 0.15], sunColor: [0.7, 0.5, 0.6], sunIntensity: 0.15,
    skyLight: [0.27, 0.43, 1], groundLight: [0.05, 0.08, 0.16], ambient: 0.8, hazeDensity: 0.00034, exposure: 1.6, lamps: 1 }],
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
