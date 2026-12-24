// A scripted driver, for screenshots, replays and tests.
import type { InputState, RideState, RoadQuery } from '../core/types.ts';
import { clamp } from '../core/noise.ts';

export function autopilot(st: RideState, road: RoadQuery, out: InputState): InputState {
  const G = 9.81, v = Math.max(st.speed, 3);
  let slide = false, tuck = true, brake = 0;
  for (let q = 0; q < 110; q += 4) {
    const k = Math.abs(road.sample(st.s + q).curvature); if (k < 1e-3) continue;
    const allowed = (a: number) => Math.sqrt(a * G / k);
    const reach = (dec: number) => Math.sqrt(v * v - Math.min(v * v, 2 * dec * G * Math.max(0, q - 4)));
    if (reach(0.55) > allowed(0.85)) slide = true;
    if (reach(0.15) > allowed(0.85)) brake = 1;
    if (q < v * 0.9 && v > allowed(0.33)) tuck = false;
  }
  const ahead = road.sample(st.s + v * 0.12).curvature;
  const want = ahead * v * v - st.yaw * v * 2.6 - st.d * 1.6;
  const cap = (slide || st.slide > 0.5 ? 1.2 : tuck && !brake ? 0.45 : 1.0) * G;
  out.steer = clamp(want / cap, -1, 1); out.slide = slide; out.brake = slide ? 0 : brake; out.tuck = tuck && !brake && !slide ? 1 : 0;
  return out;
}
