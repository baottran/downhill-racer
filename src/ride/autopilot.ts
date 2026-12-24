// A scripted driver, for screenshots, replays and tests. It only sees what a player sees and keeps no memory.
import type { InputState, RideState, RoadQuery, RoadSample } from '../core/types.ts';
import { clamp, lerp } from '../core/noise.ts';
import { G, TUNING as T } from './tuning.ts';
import { gripLimit } from './sim.ts';

/** Share of the carve limit it plans to use, and the slowing (g) at which it reaches for each tool. */
const MARGIN = 0.88, SLIDE_AT = 0.5, BRAKE_AT = 0.16, TIGHT = 1 / 60;
let scratch: RoadSample | undefined;

export function autopilot(st: RideState, road: RoadQuery, out: InputState): InputState {
  const v = Math.max(st.speed, 3), look = (q: number) => (scratch = road.sample(st.s + q, scratch)).curvature;
  let slide = false, brake = 0, tuck = true;
  for (let q = 0; q < 130; q += 3) {
    const k = Math.abs(look(q)); if (k < 1e-3) continue;
    const safe = Math.sqrt((MARGIN * G) / k), need = (v * v - safe * safe) / (2 * G * Math.max(q - 3, 2));
    // Tight bends: slide late, but take the edge off a very fast entry first, or the slide lasts too long.
    if (k > TIGHT) {
      if (st.slideDir ? need > 0 : need > SLIDE_AT && v > safe * 1.12) slide = true;
      else if (need > 0.03 && (v < safe * 1.12 || (v > 26 && need > 0.3))) brake = 1;
    } else if (need > (st.brake > 0.5 ? 0.03 : BRAKE_AT)) brake = 1;
    if (q < v * 0.45 && v * v * k > 0.36 * G) tuck = false;
  }
  // Ride the tuck until the wobble gets serious, then stay out of it until the board is calm.
  if (st.wobble > 0.68 || (st.tuck < 0.5 && st.wobble > 0.15)) tuck = false;
  if (slide) brake = 0;
  tuck &&= !brake && !slide;

  // Steer for the centre line, allowing for the help the board already gives.
  const now = look(0), ahead = look(v * 0.12), sliding = slide || st.slide > 0.5;
  const cap = sliding ? T.grip.slide * G : gripLimit(st);
  const want = ahead * v * v - st.yaw * v * 2.6 - st.d * 1.6;
  out.steer = clamp((want - now * v * v * T.steer.follow + st.yaw * v * lerp(T.steer.alignFree, T.steer.alignSteering, Math.abs(st.lean))) / cap, -1, 1);
  out.slide = slide; out.brake = brake; out.tuck = tuck ? 1 : 0;
  return out;
}
