// The firework show at the end of the bridge: when, where and what. Shared by the picture and the sound.
import { rng } from './noise.ts';
/** t: seconds after the finish that it bursts. ahead, right, up: metres from the finish line. kind: 0 ball, 1 ring, 2 golden willow. */
export interface Burst { t: number; ahead: number; right: number; up: number; size: number; kind: 0 | 1 | 2; hue: number }
export const SHOW: readonly Burst[] = (() => {
  const r = rng(1937), out: Burst[] = [];
  for (let t = 0.5, i = 0; t < 75; i++) {
    // While the camera swings round to face back up the bridge (2 to 4.5 s), every other one goes off behind.
    const back = t > 1.2 && t < 4.6 && i % 2 === 0, side = i % 4 < 2 ? 1 : -1, big = t > 5.6 && t < 9;
    out.push({ t, ahead: back ? -(230 + r() * 160) : 300 + r() * 170, right: side * (45 + r() * 150) + (back ? 0 : 35), up: 85 + r() * 105, size: (big ? 52 : 38) + r() * 24, kind: (big && i % 3 === 0 ? 2 : r() < 0.22 ? 1 : r() < 0.25 ? 2 : 0) as 0 | 1 | 2, hue: Math.floor(r() * 5) });
    t += (t < 9 ? 0.26 : 0.75) + r() * (t < 9 ? 0.26 : 0.9);
  }
  return out;
})();

/** The fight over Tokyo, a loop of so many seconds. Blows land at `hits` (0 the claw on the shield, 1 the blade), and the breath burns from `beam[0]` to `beam[1]`. */
export const BOUT = { every: 14, hits: [3.2, 10.05], beam: [6.2, 8.8] } as const;
