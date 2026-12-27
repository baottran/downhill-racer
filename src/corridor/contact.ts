// The soft dark patch under anything close to the ground. Real light at dusk comes from the whole sky, which a sharp sun shadow misses.
import * as THREE from 'three/webgpu';
import { float, mix, smoothstep, uniform, vec3 } from 'three/tsl';
import { worldPos } from '../render/sky.ts';
import { track } from '../core/track.ts';
import type { RideState } from '../core/types.ts';
type N = any;

/** Which way the board or car itself points, which in a drift is not the way it is going. */
function nose(r: RideState, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(r.slideAngle), s = Math.sin(r.slideAngle); return out.set(r.forward.x * c + r.right.x * s, r.forward.y * c + r.right.y * s, r.forward.z * c + r.right.z * s);
}
/** Which way the light points: headlights turn with the car, a head torch keeps looking down the road. */
export const lightAim = (r: RideState, car: boolean, out: THREE.Vector3): THREE.Vector3 => car ? nose(r, out) : out.set(r.forward.x, r.forward.y, r.forward.z);

/** The shade under one racer: board and feet, or a whole car. */
function patch() {
  const board = uniform(new THREE.Vector3(0, -1e5, 0)), along = uniform(new THREE.Vector3(0, 0, 1)), wide = uniform(0.5), car = uniform(0);
  const v: N = (worldPos as N).sub(board), f: N = v.dot(along), side2: N = v.dot(v).sub(f.mul(f)).max(0);
  // A tight core under the wheels and a wide faint one under the body.
  const feet: N = float(1).sub(side2.div(0.035).add(f.mul(f).div(0.22)).negate().exp().mul(0.55)).mul(float(1).sub(side2.div((wide as N).mul(wide)).add(f.mul(f).div(0.55)).negate().exp().mul(0.38)));
  // A car shades the whole patch it stands over, darkest in the middle, gone a hand's width outside the sills.
  const past: N = side2.sqrt().sub(0.62).max(0).pow(2).add(f.abs().sub(1.85).max(0).pow(2)).sqrt(), belly: N = float(1).sub(past.div(0.42).pow(2).negate().exp().mul(0.72));
  return { v, car, shade: mix(feet, belly, car) as N, set(r: RideState | null, vehicle?: string): void {
    if (!r) { board.value.y = -1e5; return; }
    car.value = +(vehicle === '86'); board.value.set(r.position.x, r.position.y, r.position.z);
    // The board turns under the rider in a drift.
    nose(r, along.value);
    wide.value = 0.42 + 0.45 * r.slide;
  } };
}
const mine = patch(), theirs = patch(), v: N = mine.v, car = mine.car;
export const contactShade: N = (mine.shade as N).mul(theirs.shade);
/** Where the rival stands, or null when there is none. */
export const setRivalContact = theirs.set;

/** What the headlights (or, on the longboard, a head torch) throw on whatever is ahead: multiply by its colour. Night tracks only. */
const beam = uniform(new THREE.Vector3(0, 0, -1));
export const headlight: N = track.night ? (() => {
  const w: N = v.sub(vec3(0, 0.7, 0)), ahead: N = w.dot(beam), off: N = w.dot(w).sub(ahead.mul(ahead)).max(0).sqrt(), wide2: N = ahead.max(0).mul(mix(float(0.24), float(0.30), car)).add(mix(float(0.7), float(1.3), car));
  const reach: N = mix(float(19), float(34), car), drop: N = ahead.div(reach);
  return vec3(1.0, 0.90, 0.72).mul(off.div(wide2).pow(2).negate().exp().mul(smoothstep(1.2, 7, ahead)).div(drop.mul(drop).add(1)).mul(mix(float(4.2), float(8.5), car)));
})().toVar() : vec3(0);

export function setContact(r: RideState, vehicle?: string): void { lightAim(r, vehicle === '86', beam.value); mine.set(r, vehicle); }
