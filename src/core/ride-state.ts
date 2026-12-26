import type { RideState, RoadQuery, RoadSample } from './types.ts';
import { clamp, lerp } from './noise.ts';

export function createRideState(): RideState {
  const v = () => ({ x: 0, y: 0, z: 0 });
  return { time: 0, mode: 'ready', s: 0, d: 0, speed: 0, yaw: 0, lean: 0, tuck: 0, brake: 0, slide: 0, slideDir: 0, slideAngle: 0, boost: 0, momentum: 0, rush: 0, push: 0,
    wobble: 0, grip: 0, crashTime: 0, score: 0, multiplier: 1, clearLeft: 4, clearRight: 4, section: 0,
    position: v(), forward: v(), right: v(), up: { x: 0, y: 1, z: 0 } };
}

let scratch: RoadSample | undefined;
/** Fills in everything that follows from s, d and yaw: world position, direction, clearances, section. */
export function deriveWorld(st: RideState, road: RoadQuery): void {
  const p = (scratch = road.sample(st.s, scratch)), c = Math.cos(st.yaw), n = Math.sin(st.yaw);
  for (const k of ['x', 'y', 'z'] as const) {
    st.position[k] = p[k] + p.right[k] * st.d;
    st.forward[k] = p.forward[k] * c + p.right[k] * n;
    st.right[k] = p.right[k] * c - p.forward[k] * n;
    st.up[k] = p.up[k];
  }
  st.clearLeft = road.edge(st.s, -1).offset + st.d;
  st.clearRight = road.edge(st.s, 1).offset - st.d;
  st.section = road.sections.indexOf(road.sectionAt(st.s));
}

const SMOOTH = ['time', 's', 'd', 'speed', 'yaw', 'lean', 'tuck', 'brake', 'slide', 'slideAngle', 'boost', 'momentum', 'rush', 'push', 'wobble', 'grip', 'crashTime', 'score'] as const;
export function copyState(from: RideState, to: RideState): void {
  const { position, forward, right, up, ...flat } = from;
  Object.assign(to, flat);
  Object.assign(to.position, position); Object.assign(to.forward, forward); Object.assign(to.right, right); Object.assign(to.up, up);
}
/** Blend two physics steps for drawing. */
export function blendState(a: RideState, b: RideState, t: number, out: RideState, road: RoadQuery): void {
  copyState(b, out);
  if (Math.abs(b.s - a.s) > 5) return; // jumped: do not smear between places
  for (const k of SMOOTH) out[k] = lerp(a[k], b[k], clamp(t, 0, 1));
  deriveWorld(out, road);
}
