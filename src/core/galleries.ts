// Avalanche galleries: roofed stretches with open columns on the fjord side. Shared by the meshes, the light and the sound.
import { smoothstep } from './noise.ts';
import { track } from './track.ts';

export const GALLERIES = track.galleries;
export const COLUMN_EVERY = 5, LAMP_EVERY = 12.5;
/** Street lamps along the last stretch. */
export const STREET = track.street;
export const STREET_EVERY = 25;
/** What lights the road here: 1 street lamps, -1 lanterns on both sides, 0 neither. */
export const roadLight = (s: number): number => (s > STREET[0] - 12 && s < STREET[1] + 12 ? 1 : (track.lanterns ?? []).some(([a, b]) => s > a - 12 && s < b + 12) ? -1 : 0);

/** How roofed-over the road is here, 0-1. */
export function cover(s: number): number {
  let c = 0;
  for (const [a, b] of GALLERIES) c = Math.max(c, smoothstep(a - 3, a + 5, s) * (1 - smoothstep(b - 5, b + 3, s)));
  return c;
}
/** Metres between the hanging ropes of the bridge. */
export const HANGER_EVERY = 15.2;
