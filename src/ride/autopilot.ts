// A scripted driver, for screenshots, replays and tests. It only sees what a player sees and keeps no memory.
import type { InputState, RideState, RoadQuery, RoadSample } from '../core/types.ts';
import { clamp, lerp } from '../core/noise.ts';
import { G, TUNING as T } from './tuning.ts';
import { handling } from './sim.ts';

/** Share of each cornering limit it plans to use, and the slowing (g) at which it reaches for the brake. */
const MARGIN = 0.88, BRAKE_AT = 0.16, TIGHT = 1 / 60;
let scratch: RoadSample | undefined;

export function autopilot(st: RideState, road: RoadQuery, out: InputState, lane = 0): InputState {
  const v = Math.max(st.speed, 3), look = (q: number) => (scratch = road.sample(st.s + q, scratch)).curvature;
  let slide = false, brake = 0, tuck = true;
  for (let q = 0; q < 210; q += 3) {
    const k = Math.abs(look(q)); if (k < 1e-3) continue;
    const tight = k > TIGHT, safe = Math.sqrt((MARGIN * (tight ? T.grip.slide : T.grip.carve) * G) / k), need = (v * v - safe * safe) / (2 * G * Math.max(q - 3, 2));
    // Tight bends: brake only down to drifting speed, then drift all the way round.
    if (tight && q < v * 0.3 && v * v * k > 0.75 * G) slide = true;
    if (need > (st.brake > 0.5 ? 0.03 : BRAKE_AT)) brake = 1;
    if (q < v * 0.45 && v * v * k > 0.8 * T.grip.tuck * G) tuck = false;
  }
  if (st.wobble > 0.68 || (st.tuck < 0.5 && st.wobble > 0.15)) tuck = false; // only when wobble is switched on
  if (slide) brake = 0;
  tuck &&= !brake && !slide;

  // Steer for the centre line, or a lane beside it, allowing for the help the board already gives.
  const now = look(0), ahead = look(v * 0.12), h = handling(st);
  const want = ahead * v * v - st.yaw * v * 2.6 - (st.d - lane) * 1.6;
  out.steer = clamp((want - now * v * v * h.follow + st.yaw * v * lerp(T.steer.alignFree, T.steer.alignSteering, Math.abs(st.lean))) / h.authority, -1, 1);
  out.slide = slide; out.brake = brake; out.tuck = tuck ? 1 : 0;
  return out;
}
