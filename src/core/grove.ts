// The forest at the top of the track: redwoods at the Golden Gate, cedars on the pass. One shape for the trees, the ground under them and the shade.
import { smoothstep as ss } from './noise.ts';
import { track } from './track.ts';

export const GROVE = track.id === 'pass' ? { x: -20, wide: 230, z0: -690, z1: 520, soft: 60 } : { x: 3190, wide: 215, z0: -880, z1: 420, soft: 60 }; // cedars on the pass
/** 1 among the trees, 0 outside. */
export function grove(x: number, z: number): number {
  const g = GROVE; return ss(g.wide, g.wide - g.soft, Math.abs(x - g.x)) * ss(g.z0 - g.soft / 2, g.z0 + g.soft / 2, z) * ss(g.z1, g.z1 - g.soft, z);
}
