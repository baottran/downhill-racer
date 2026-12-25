// The redwood grove at the top of the Golden Gate track. One shape for the trees, the ground under them and the shade.
import { smoothstep as ss } from './noise.ts';
export const GROVE = { x: 3190, wide: 215, z0: -880, z1: 420, soft: 60 };
/** 1 among the trees, 0 outside. */
export function grove(x: number, z: number): number {
  const g = GROVE; return ss(g.wide, g.wide - g.soft, Math.abs(x - g.x)) * ss(g.z0 - g.soft / 2, g.z0 + g.soft / 2, z) * ss(g.z1, g.z1 - g.soft, z);
}
