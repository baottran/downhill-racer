// Avalanche galleries: roofed stretches with open columns on the fjord side. Shared by the meshes, the light and the sound.
import { smoothstep } from './noise.ts';

export const GALLERIES: readonly (readonly [number, number])[] = [[1240, 1410], [2290, 2480], [3000, 3200], [4910, 5110]];
export const COLUMN_EVERY = 5, LAMP_EVERY = 12.5;
/** Street lamps along the last stretch into the village. */
export const STREET: readonly [number, number] = [5350, 5975];
export const STREET_EVERY = 25;

/** How roofed-over the road is here, 0-1. */
export function cover(s: number): number {
  let c = 0;
  for (const [a, b] of GALLERIES) c = Math.max(c, smoothstep(a - 3, a + 5, s) * (1 - smoothstep(b - 5, b + 3, s)));
  return c;
}
