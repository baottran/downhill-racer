// The soft dark patch under anything close to the ground. Real light at dusk comes from the whole sky, which a sharp sun shadow misses.
import * as THREE from 'three/webgpu';
import { float, mix, uniform } from 'three/tsl';
import { worldPos } from '../render/sky.ts';
import type { RideState } from '../core/types.ts';
type N = any;

const board = uniform(new THREE.Vector3()), along = uniform(new THREE.Vector3(0, 0, 1)), wide = uniform(0.5), car = uniform(0);
const v: N = (worldPos as N).sub(board), f: N = v.dot(along), side2: N = v.dot(v).sub(f.mul(f)).max(0);
// A tight core under the wheels and a wide faint one under the body.
const feet: N = float(1).sub(side2.div(0.035).add(f.mul(f).div(0.22)).negate().exp().mul(0.55)).mul(float(1).sub(side2.div((wide as N).mul(wide)).add(f.mul(f).div(0.55)).negate().exp().mul(0.38)));
// A car shades the whole patch it stands over, darkest in the middle, gone a hand's width outside the sills.
const past: N = side2.sqrt().sub(0.62).max(0).pow(2).add(f.abs().sub(1.85).max(0).pow(2)).sqrt(), belly: N = float(1).sub(past.div(0.42).pow(2).negate().exp().mul(0.72));
export const contactShade: N = mix(feet, belly, car);

export function setContact(r: RideState, vehicle?: string): void {
  car.value = +(vehicle === '86');
  board.value.set(r.position.x, r.position.y, r.position.z);
  // The board turns under the rider in a drift.
  const c = Math.cos(r.slideAngle), s = Math.sin(r.slideAngle); along.value.set(r.forward.x * c + r.right.x * s, r.forward.y * c + r.right.y * s, r.forward.z * c + r.right.z * s);
  wide.value = 0.42 + 0.45 * r.slide;
}
