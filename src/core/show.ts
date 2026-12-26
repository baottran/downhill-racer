// The firework shows: when, where and what. Shared by the picture and the sound.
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

/** Metres before the finish that the fireworks start going up. */
export const SHOW_FROM = 950;
/** The show over the last stretch of every race. t: seconds after it begins. ahead and right are measured from the rider, along the road, when the rocket goes up. */
export const RACE_SHOW: readonly Burst[] = (() => {
  const r = rng(1733), out: Burst[] = [];
  for (let t = 1.1, i = 0; t < 90; i++) {
    out.push({ t, ahead: 400 + r() * 190, right: (i % 2 ? 1 : -1) * (18 + r() * 120), up: 110 + r() * 75, size: 62 + r() * 38, kind: (i % 5 === 4 ? 2 : r() < 0.2 ? 1 : 0) as 0 | 1 | 2, hue: (i * 2 + Math.floor(r() * 2)) % 5 });
    t += (i % 7 === 5 ? 0.22 : 0.62) + r() * 0.55; // now and then two almost together
  }
  return out;
})();
/** Keeps time for the shows. The picture and the sound each have one; fed the same rides, they agree. bridge: this track has its own show at the finish. */
export class ShowClock {
  since = 0; ending = false; private next = 0; private finish: number; private bridge: boolean;
  constructor(finish: number, bridge: boolean) { this.finish = finish; this.bridge = bridge; }
  /** Calls `go` for each burst due within `lead` seconds (negative: that long ago). Returns whether a show is on. */
  step(ride: { s: number; mode: string }, dt: number, lead: number, go: (b: Burst, ending: boolean) => void): boolean {
    const done = ride.mode === 'finished', ending = done && this.bridge;
    if (!done && ride.s < this.finish - SHOW_FROM) { this.since = this.next = 0; this.ending = false; return false; }
    if (ending !== this.ending) { this.ending = ending; this.since = this.next = 0; }
    this.since += dt; const list = ending ? SHOW : RACE_SHOW;
    for (; this.next < list.length && list[this.next].t - lead < this.since; this.next++) go(list[this.next], ending);
    return true;
  }
}

/** The fight over Tokyo, a loop of so many seconds. Blows land at `hits` (0 the claw on the shield, 1 the blade), and the breath burns from `beam[0]` to `beam[1]`. */
export const BOUT = { every: 14, hits: [3.2, 10.05], beam: [6.2, 8.8] } as const;
