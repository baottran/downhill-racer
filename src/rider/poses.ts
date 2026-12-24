// Key poses, in the rider's root space: x to the right of travel, y up from the road, -z the way we are going. Metres.
// Regular stance: left foot forward, chest towards +x. The feet are locked to the deck, so poses only place the rest.
import * as THREE from 'three/webgpu';
import { defaultJoints } from './skeleton.ts';

type P3 = [number, number, number];
/** Position in the flat list, size, and how quickly and loosely it follows (Hz, damping). */
const LAYOUT = {
  hips: [0, 3, 3.0, 0.9], hipsQ: [3, 4, 2.8, 0.9], chestQ: [7, 4, 2.3, 0.78], headQ: [11, 4, 3.4, 0.95],
  handL: [15, 3, 2.3, 0.72], handR: [18, 3, 1.8, 0.62], handLQ: [21, 4, 3.0, 0.9], handRQ: [25, 4, 2.4, 0.75],
  elbowL: [29, 3, 2.2, 0.85], elbowR: [32, 3, 2.0, 0.8], kneeF: [35, 3, 2.8, 0.95], kneeB: [38, 3, 2.8, 0.95],
  heel: [41, 1, 3.0, 1], plant: [42, 1, 3.2, 1], curl: [43, 2, 2.5, 1],
} as const;
export type Channel = keyof typeof LAYOUT;
export const SIZE = 45, CHANNELS = Object.entries(LAYOUT) as [Channel, readonly [number, number, number, number]][];
export const at = (c: Channel) => LAYOUT[c][0];
export const TURNS: readonly number[] = [at('hipsQ'), at('chestQ'), at('headQ'), at('handLQ'), at('handRQ')];

const v = (p: P3) => new THREE.Vector3(...p);
const basis = (z: THREE.Vector3, y: THREE.Vector3) => {
  const up = y.clone().normalize(), f = z.clone().addScaledVector(up, -z.dot(up)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up.clone().cross(f), up, f));
};
/** Turn a body part so its spine runs along `up` and its front looks towards `face`. */
export const facing = (up: P3, face: P3) => basis(v(face), v(up));
const J = defaultJoints();
const restHand = (['Left', 'Right'] as const).map((s) => { const f = J[`${s}HandMiddle1`].clone().sub(J[`${s}Hand`]).normalize(), m = s === 'Left' ? 1 : -1; return { fingers: f, palm: new THREE.Vector3(-m * Math.sqrt(1 - f.x * f.x), -Math.abs(f.x), 0), q: new THREE.Quaternion() }; });
for (const r of restHand) r.q = basis(r.palm, r.fingers).invert();
export const handTurn = (side: 0 | 1, fingers: P3, palm: P3) => basis(v(palm), v(fingers)).multiply(restHand[side].q);

interface Spec {
  hips: P3; hipsUp: P3; hipsFace: P3; chestUp: P3; chestFace: P3; headUp: P3; headFace: P3;
  /** Wrist position, or with `plant` the spot on the road under the glove. */
  handL: P3; handR: P3; fingersL: P3; palmL: P3; fingersR: P3; palmR: P3; elbowL: P3; elbowR: P3; kneeF: P3; kneeB: P3;
  heel?: number; plant?: number; curl?: [number, number];
}
function pack(s: Spec): Float64Array {
  const o = new Float64Array(SIZE), q = (c: Channel, r: THREE.Quaternion) => { if (reference) { const i = at(c); if (r.x * reference[i] + r.y * reference[i + 1] + r.z * reference[i + 2] + r.w * reference[i + 3] < 0) r.set(-r.x, -r.y, -r.z, -r.w); } r.toArray(o as unknown as number[], at(c)); };
  for (const c of ['hips', 'handL', 'handR', 'elbowL', 'elbowR', 'kneeF', 'kneeB'] as const) o.set(s[c], at(c));
  q('hipsQ', facing(s.hipsUp, s.hipsFace)); q('chestQ', facing(s.chestUp, s.chestFace)); q('headQ', facing(s.headUp, s.headFace));
  q('handLQ', handTurn(0, s.fingersL, s.palmL)); q('handRQ', handTurn(1, s.fingersR, s.palmR));
  o[at('heel')] = s.heel ?? 0; o[at('plant')] = s.plant ?? 0; o.set(s.curl ?? [0.5, 0.5], at('curl')); return o;
}
let reference: Float64Array | null = null;

const stand: Spec = {
  hips: [-0.03, 0.985, 0.0], hipsUp: [0.10, 1, -0.02], hipsFace: [1, 0, -0.55], chestUp: [0.16, 1, -0.10], chestFace: [1, -0.1, -0.95], headUp: [0.02, 1, -0.06], headFace: [0.12, -0.12, -1],
  handL: [-0.22, 0.99, -0.40], handR: [0.36, 1.0, 0.10], fingersL: [-0.1, -1, -0.35], palmL: [0.9, 0, 0.2], fingersR: [0.25, -1, -0.2], palmR: [-0.9, 0, -0.1],
  elbowL: [-0.9, -0.2, 0.35], elbowR: [0.5, -0.2, 0.9], kneeF: [0.75, 0, -0.65], kneeB: [0.9, 0, -0.2], curl: [0.6, 0.6],
};
reference = pack(stand);

export const POSES = {
  stand: pack(stand),
  tuck: pack({
    hips: [-0.03, 0.70, 0.17], hipsUp: [0.02, 0.34, -1], hipsFace: [0.22, -1, -0.36], chestUp: [0.03, 0.03, -1], chestFace: [0.08, -1, 0.02], headUp: [0, 1, -0.30], headFace: [0.02, -0.16, -1],
    handL: [-0.06, 0.885, 0.262], handR: [0.045, 0.915, 0.27], fingersL: [0.35, 0.10, 1], palmL: [0.1, 1, 0], fingersR: [-0.35, 0.06, 1], palmR: [0, 1, 0],
    elbowL: [-0.8, 0.6, 0.1], elbowR: [0.8, 0.6, 0.1], kneeF: [0.45, 0.25, -1], kneeB: [0.35, -0.1, -1], heel: 0.62, curl: [0.5, 0.5],
  }),
  carveR: pack({
    hips: [0.27, 0.66, 0.03], hipsUp: [0.34, 1, -0.30], hipsFace: [0.75, -0.25, -0.75], chestUp: [0.50, 1, -0.42], chestFace: [0.40, -0.3, -1], headUp: [0.18, 1, -0.1], headFace: [0.42, -0.1, -1],
    handL: [-0.20, 1.40, -0.36], handR: [0.99, 0.66, 0.00], fingersL: [-1, 0.35, -0.1], palmL: [0, -1, -0.3], fingersR: [1, -0.45, 0.05], palmR: [-0.4, -1, 0],
    elbowL: [-0.1, -0.7, 0.7], elbowR: [0.1, 0.2, 1], kneeF: [0.95, 0.1, -0.6], kneeB: [0.8, -0.2, -0.75], heel: 0.35, curl: [0.25, 0.25],
  }),
  carveL: pack({
    hips: [-0.32, 0.63, 0.05], hipsUp: [-0.16, 1, -0.32], hipsFace: [0.75, -0.2, -0.75], chestUp: [-0.38, 1, -0.44], chestFace: [0.05, -0.3, -1], headUp: [-0.15, 1, -0.1], headFace: [-0.40, -0.1, -1],
    handL: [-0.98, 0.62, -0.10], handR: [0.32, 1.33, -0.22], fingersL: [-1, -0.45, 0.05], palmL: [0.4, -1, 0], fingersR: [1, 0.35, -0.1], palmR: [0, -1, -0.3],
    elbowL: [-0.1, 0.2, 1], elbowR: [0.1, -0.7, 0.7], kneeF: [0.6, 0.3, -1], kneeB: [0.75, 0.2, -0.7], curl: [0.25, 0.25],
  }),
  // Heelside: sitting back over the heels, left glove planted inside the bend. Photo 1.
  slideL: pack({
    hips: [-0.30, 0.45, 0.13], hipsUp: [-0.72, 0.62, -0.25], hipsFace: [0.45, 0.35, -1], chestUp: [-0.90, 0.36, -0.30], chestFace: [-0.10, -0.42, -1], headUp: [-0.62, 0.85, -0.1], headFace: [-0.34, -0.12, -1],
    handL: [-1.06, 0, -0.08], handR: [-0.28, 1.13, -0.10], fingersL: [-1, -0.08, -0.45], palmL: [0, -1, 0], fingersR: [0.75, 0.75, 0.1], palmR: [0.2, -0.5, -1],
    elbowL: [-0.3, 0.75, 0.8], elbowR: [0.6, -0.3, 0.7], kneeF: [0.15, 0.85, -0.8], kneeB: [0.75, 0.75, -0.6], plant: 1, curl: [0, 0.3],
  }),
  // Toeside: knees driven towards the road, chest over it, left glove planted.
  slideR: pack({
    hips: [0.28, 0.50, 0.12], hipsUp: [0.80, 0.52, -0.12], hipsFace: [0.62, -0.75, 0.42], chestUp: [0.94, 0.22, -0.26], chestFace: [0.26, -1, -0.10], headUp: [0.66, 0.80, -0.2], headFace: [0.42, -0.18, -1],
    handL: [1.02, 0, -0.30], handR: [0.36, 0.98, 0.46], fingersL: [1, -0.08, -0.55], palmL: [0, -1, 0], fingersR: [-0.45, 0.75, 0.6], palmR: [0.3, -0.6, 0.7],
    elbowL: [-0.4, 0.6, -0.9], elbowR: [-0.5, -0.2, 0.8], kneeF: [0.8, 0.1, 0.35], kneeB: [0.7, -0.15, 0.75], heel: 0.35, plant: 1, curl: [0, 0.3],
  }),
  brake: pack({
    hips: [-0.03, 1.0, 0.05], hipsUp: [0.02, 1, 0.05], hipsFace: [0.9, 0, -0.9], chestUp: [0.0, 1, 0.07], chestFace: [0.22, 0.05, -1], headUp: [0, 1, 0], headFace: [0.02, -0.1, -1],
    handL: [-0.68, 1.46, 0.0], handR: [0.68, 1.46, 0.08], fingersL: [-1, 0.22, 0.05], palmL: [0, -0.35, -1], fingersR: [1, 0.22, 0.05], palmR: [0, -0.35, -1],
    elbowL: [0, -1, 0.35], elbowR: [0, -1, 0.35], kneeF: [0.75, 0, -0.65], kneeB: [0.9, 0, -0.3], curl: [0.05, 0.05],
  }),
  push: pack({
    hips: [0.05, 0.86, -0.17], hipsUp: [0.05, 1, -0.36], hipsFace: [0.10, -0.3, -1], chestUp: [0.04, 1, -0.62], chestFace: [0.05, -0.6, -1], headUp: [0, 1, -0.15], headFace: [0, -0.15, -1],
    handL: [-0.30, 0.94, -0.46], handR: [0.33, 0.92, -0.20], fingersL: [-0.2, -0.9, -0.6], palmL: [1, 0, 0], fingersR: [0.2, -0.9, 0.1], palmR: [-1, 0, 0],
    elbowL: [-0.6, -0.1, 1], elbowR: [0.6, -0.1, 1], kneeF: [0.25, 0, -1], kneeB: [0.15, 0, -1], curl: [0.8, 0.8],
  }),
  wobble: pack({
    hips: [-0.05, 0.78, 0.06], hipsUp: [0.06, 1, -0.24], hipsFace: [0.9, -0.1, -0.7], chestUp: [0.04, 1, -0.40], chestFace: [0.25, -0.4, -1], headUp: [0, 1, -0.12], headFace: [0, -0.22, -1],
    handL: [-0.64, 1.10, -0.32], handR: [0.62, 1.22, 0.02], fingersL: [-0.8, 0.45, -0.4], palmL: [0.3, -0.7, -0.7], fingersR: [0.8, 0.55, -0.2], palmR: [-0.3, -0.7, -0.7],
    elbowL: [0, -0.7, 0.8], elbowR: [0, -0.7, 0.8], kneeF: [0.6, 0, -0.9], kneeB: [0.75, 0, -0.7], curl: [0, 0],
  }),
} satisfies Record<string, Float64Array>;
export type PoseName = keyof typeof POSES;
