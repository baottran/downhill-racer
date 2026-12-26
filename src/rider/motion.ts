// Turns a RideState into a posed skeleton: blend key poses, let each part follow on its own spring, then solve
// arms and legs so the shoes stay on the deck and the glove stays on the road. Draws nothing, so it runs in Node.
import * as THREE from 'three/webgpu';
import type { RideState } from '../core/types.ts';
import { clamp, lerp, noise3, smoothstep } from '../core/noise.ts';
import { DECK } from './board.ts';
import { PUCK_ALONG, PUCK_FACE } from './figure.ts';
import { CHANNELS, POSES, SIZE, TURNS, at, facing, handTurn, type PoseName } from './poses.ts';
import type { BoneName, Rig } from './skeleton.ts';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
export const CRASH_TIME = 1.2;

/** Room beside the rider for lying down in a slide or reaching out in a carve, 0-1, a moment ahead. A rail or wall takes it away. side: 1 right. */
export const roomBeside = (r: RideState, side: number): number => side ? smoothstep(0.75, 1.5, (side > 0 ? r.clearRight : r.clearLeft) - 0.25 * Math.max(0, r.speed * Math.sin(r.yaw) * side)) : 1;
/** Metres to draw the rider to the right of where the ride has them, so a board turned across the road does not stick out through the rail. */
export function keepOff(r: RideState): number {
  // The rail's face stands about 0.2 inside the edge. A tumble needs more room than a board.
  const out = smoothstep(0, 0.3, Math.abs(r.slideAngle)), need = Math.max((0.36 + 0.44 * Math.abs(Math.sin(r.slideAngle))) * out, 0.95 * smoothstep(0, 0.3, r.crashTime));
  return Math.max(0, need - r.clearLeft) - Math.max(0, need - r.clearRight);
}
/** Shoe positions along the deck, and which way the toes point (regular: left foot forward, angled towards the nose). */
const STANCE = { front: { z: -0.235, toes: [0.72, 0, -0.70] }, back: { z: 0.215, toes: [0.97, 0, -0.24] } } as const;
const ROLL_HEIGHT = 0.06;

export interface Motion {
  /** Deck and wheel-base transforms in root space. */
  deck: THREE.Matrix4; base: THREE.Matrix4; steer: number; spin: number;
  /** Underside of the left glove in root space, and how firmly it is on the road (0-1). */
  glove: THREE.Vector3; planted: number;
  /** Distances from targets in metres, for tests: front foot, back foot, glove above or below the road. */
  error: { front: number; back: number; glove: number };
  weights: Record<PoseName, number>;
  update(ride: RideState, dt: number, time: number, bend?: number): void;
  reset(): void;
}

export function createMotion(rig: Rig): Motion {
  const J = rig.joints, pos = rig.pos, rot = rig.rot;
  const target = new Float64Array(SIZE), cur = new Float64Array(SIZE), vel = new Float64Array(SIZE);
  const w = Object.fromEntries(Object.keys(POSES).map((k) => [k, 0])) as Record<PoseName, number>;
  const off = (child: BoneName, parent: BoneName) => J[child].clone().sub(J[parent]);
  const O = { spine: off('Spine', 'Hips'), spine1: off('Spine1', 'Spine'), spine2: off('Spine2', 'Spine1'), neck: off('Neck', 'Spine2'), head: off('Head', 'Neck') };
  const SIDES = (['Left', 'Right'] as const).map((S) => {
    const m = S === 'Left' ? 1 : -1, len = (a: BoneName, b: BoneName) => J[a].distanceTo(J[b]);
    const fingers = off(`${S}HandMiddle1`, `${S}Hand`).normalize(), palm = new THREE.Vector3(m * fingers.y, -Math.abs(fingers.x), 0).normalize();
    return { S, m, clav: off(`${S}Shoulder`, 'Spine2'), arm: off(`${S}Arm`, `${S}Shoulder`), thigh: off(`${S}UpLeg`, 'Hips'), finger: off(`${S}HandMiddle1`, `${S}Hand`),
      ankle: off(`${S}Foot`, `${S}ToeBase`), toe: J[`${S}ToeBase`].clone().setX(0),
      a: len(`${S}Arm`, `${S}ForeArm`), b: len(`${S}ForeArm`, `${S}Hand`), c: len(`${S}UpLeg`, `${S}Leg`), d: len(`${S}Leg`, `${S}Foot`),
      restUpper: frame(off(`${S}ForeArm`, `${S}Arm`), Z.clone().negate()).invert(), restFore: frame(off(`${S}Hand`, `${S}ForeArm`), Z.clone().negate()).invert(),
      restThigh: frame(off(`${S}Leg`, `${S}UpLeg`), Z).invert(), restShin: frame(off(`${S}Foot`, `${S}Leg`), Z).invert(),
      puck: fingers.clone().multiplyScalar(PUCK_ALONG).addScaledVector(palm, PUCK_FACE), fingers, palm };
  });
  const [LEFT, RIGHT] = SIDES;
  /** Orientation with y along `dir` and z towards `side`. */
  function frame(dir: THREE.Vector3, side: THREE.Vector3): THREE.Quaternion {
    const y = dir.clone().normalize(), z = side.clone().addScaledVector(y, -side.dot(y)).normalize();
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
  }

  const hips = V(), qH = Q(), qC = Q(), qN = Q(), t1 = V(), t2 = V(), t3 = V(), side = V(), q1 = Q(), q2 = Q(), m1 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), pole = V();
  const deckQ = Q(), feet = [{ toe: V(), q: Q(), lift: 0, ankle: V(), spot: V(), free: 0 }, { toe: V(), q: Q(), lift: 0, ankle: V(), spot: V(), free: 0 }];
  const wrist = [V(), V()], handQ = [Q(), Q()], qa = [Q(), Q(), Q()];
  let fresh = true, dir = 0, spin = 0, wasCrashed = false;

  const read = (c: Parameters<typeof at>[0], out: THREE.Vector3) => out.fromArray(cur, at(c));
  const readQ = (c: Parameters<typeof at>[0], out: THREE.Quaternion) => out.fromArray(cur as unknown as number[], at(c)).normalize();

  /** Bend a two-part limb to reach `goal`, joint towards `towards`. Lengths are never stretched. */
  function reach(from: THREE.Vector3, goal: THREE.Vector3, la: number, lb: number, towards: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3) {
    t1.copy(goal).sub(from); const full = t1.length(), d = clamp(full, Math.abs(la - lb) + 0.05, (la + lb) * 0.9995); t1.divideScalar(full || 1);
    side.copy(towards).addScaledVector(t1, -towards.dot(t1)); if (side.lengthSq() < 1e-8) side.set(t1.y, -t1.x, 0.01); side.normalize();
    const c = (la * la + d * d - lb * lb) / (2 * la * d), s = Math.sqrt(Math.max(0, 1 - c * c));
    mid.copy(from).addScaledVector(t1, la * c).addScaledVector(side, la * s); end.copy(from).addScaledVector(t1, d);
  }
  /** Aim both parts of a limb, keeping the hinge side consistent so elbows and knees never flip. */
  function aim(upper: BoneName, lower: BoneName, end: THREE.Vector3, restU: THREE.Quaternion, restL: THREE.Quaternion) {
    const a = pos[upper], k = pos[lower];
    // `side` still points the way the joint bends. For an elbow, that is the back of the arm.
    t2.copy(k).sub(a); rot[upper].copy(frame(t2, side)).multiply(restU);
    t2.copy(end).sub(k); rot[lower].copy(frame(t2, side)).multiply(restL);
  }
  const half = (n: BoneName, parent: BoneName, child: BoneName) => { pos[n].copy(pos[child]); rot[n].copy(rot[parent]).slerp(rot[child], 0.5); };

  function blend(ride: RideState, time: number, bend: number) {
    const lean = clamp(ride.lean, -1, 1), carve = Math.pow(Math.abs(lean), 0.8);
    if (ride.slideDir) dir = Math.sign(ride.slideDir); else if (Math.abs(ride.slideAngle) > 0.05) dir = Math.sign(ride.slideAngle);
    for (const k in w) w[k as PoseName] = 0;
    let left = 1; const take = (k: PoseName, share: number) => { const v = left * clamp(share, 0, 1); w[k] += v; left -= v; };
    // Next to a rail there is no road to lie down on: slide standing, in a crouch.
    const sliding = dir ? smoothstep(0, 0.85, ride.slide) : 0, low = sliding * roomBeside(ride, dir), upright = sliding - low, room = lerp(roomBeside(ride, Math.sign(lean)), 1, low);
    take(dir < 0 ? 'slideL' : 'slideR', low); take('wobble', upright / Math.max(1 - low, 1e-6));
    take('push', ride.push > 0 ? smoothstep(0, 0.1, ride.push) * (1 - smoothstep(0.88, 1, ride.push)) : 0);
    take('wobble', smoothstep(0.3, 0.9, ride.wobble));
    take('brake', ride.brake);
    take('tuck', ride.tuck * (1 - 0.22 * carve));
    take(lean > 0 ? 'carveR' : 'carveL', carve * room);
    take('stand', 1);
    target.fill(0);
    for (const k in w) { const s = w[k as PoseName]; if (s > 0) { const p = POSES[k as PoseName]; for (let i = 0; i < SIZE; i++) target[i] += p[i] * s; } }
    // Whole-body lean over the board for poses that are not already leaning, and slides turn with the board.
    const slide = w.slideL + w.slideR, roll = -lean * (0.40 * w.tuck + 0.34 * w.stand + 0.3 * w.brake + 0.3 * w.wobble) * lerp(0.3, 1, room);
    const yaw = slide > 0 ? -0.5 * slide * (ride.slideAngle - dir) * smoothstep(0.3, 1, ride.slide) : 0, turned = yaw - 0.6 * upright * ride.slideAngle;
    q1.setFromAxisAngle(Z, roll); q2.setFromAxisAngle(Y, turned).multiply(q1);
    for (const c of ['hips', 'handL', 'handR'] as const) { t1.fromArray(target, at(c)); const y0 = c === 'handL' ? ROLL_HEIGHT * (1 - slide) : ROLL_HEIGHT; t1.y -= y0; t1.applyQuaternion(q2); t1.y += y0; t1.toArray(target, at(c)); }
    for (const c of ['elbowL', 'elbowR', 'kneeF', 'kneeB'] as const) t1.fromArray(target, at(c)).applyQuaternion(q2).toArray(target, at(c));
    for (const i of TURNS) { q1.fromArray(target as unknown as number[], i).normalize().premultiply(q2); q1.toArray(target as unknown as number[], i); }
    if (upright > 0) q1.setFromAxisAngle(Y, 0.6 * upright * ride.slideAngle).multiply(q2.fromArray(target as unknown as number[], at('headQ'))).toArray(target as unknown as number[], at('headQ')); // eyes stay on the road
    // The head goes first: into the lean, and towards the bend that is coming.
    const look = clamp(lean * 0.22 * (1 - slide) + bend * (1 - 0.5 * slide), -0.6, 0.6);
    q1.fromArray(target as unknown as number[], at('headQ')).premultiply(q2.setFromAxisAngle(Y, -look)).toArray(target as unknown as number[], at('headQ'));
    // Fighting a wobble: arms saw up and down, out of step.
    const shake = smoothstep(0.15, 0.9, ride.wobble) * (1 - slide);
    if (shake > 0) {
      const a = Math.sin(time * 14.1), b = Math.sin(time * 11.3 + 1);
      target[at('handL') + 1] += 0.20 * shake * a; target[at('handR') + 1] -= 0.22 * shake * b; target[at('handL') + 2] += 0.1 * shake * b; target[at('hips')] += 0.035 * shake * Math.sin(time * 9.7);
    }
  }

  function follow(dt: number) {
    for (const i of TURNS) { let d = 0; for (let k = 0; k < 4; k++) d += target[i + k] * cur[i + k]; if (d < 0) for (let k = 0; k < 4; k++) target[i + k] *= -1; }
    if (fresh) { cur.set(target); vel.fill(0); fresh = false; return; }
    const n = Math.max(1, Math.ceil(dt / (1 / 120) - 1e-6)), h = dt / n;
    for (let s = 0; s < n; s++) for (const [, [start, size, hz, damp]] of CHANNELS) {
      const o = hz * Math.PI * 2;
      for (let i = start; i < start + size; i++) { vel[i] += (o * o * (target[i] - cur[i]) - 2 * damp * o * vel[i]) * h; cur[i] += vel[i] * h; }
    }
  }

  /** Where the board is and where the shoes must be. */
  function placeBoard(ride: RideState, time: number, out: Motion) {
    const slide = w.slideL + w.slideR, shake = smoothstep(0.12, 1, ride.wobble);
    const yaw = -ride.slideAngle - shake * 0.19 * Math.sin(time * 36), tilt = -clamp(ride.lean, -1, 1) * 0.20 * (1 - 0.5 * slide) - shake * 0.20 * Math.sin(time * 36 + 0.9);
    out.steer = -tilt * 0.75;
    out.base.makeRotationY(yaw);
    out.deck.makeTranslation(0, ROLL_HEIGHT, 0).premultiply(out.base).multiply(m1.makeRotationZ(tilt)).multiply(m1.makeTranslation(0, -ROLL_HEIGHT, 0));
    const c = ride.crashTime;
    if (c > 0) { // the board shoots out and flips
      const k = Math.min(c, 1.6), s = Math.sign(ride.lean || ride.yaw || 1), hop = Math.abs(Math.sin(k * 5.2)) * 0.42 * Math.exp(-k * 1.5);
      m1.makeRotationFromEuler(new THREE.Euler(0, s * 3.2 * k, s * 11.4 * Math.min(k, 0.827))); // ends wheels-up
      const upside = smoothstep(0.15, 0.827, k);
      out.deck.makeTranslation(-s * 1.7 * k, hop + 0.075 + 0.045 * upside, -1.3 * k).multiply(m1).multiply(m1.makeTranslation(0, -0.075, 0)); out.base.copy(out.deck);
    }
    deckQ.setFromRotationMatrix(out.deck);
    for (let i = 0; i < 2; i++) {
      const f = feet[i], st = i ? STANCE.back : STANCE.front, sd = SIDES[i];
      f.spot.set(0, DECK.top, st.z).applyMatrix4(out.deck);
      t1.fromArray(st.toes); t1.z -= w.push * (i ? 0 : 1.1); f.q.copy(deckQ).multiply(q1.copy(facing([0, 1, 0], [t1.x, 0, t1.z])));
      f.lift = i ? Math.max(0, cur[at('heel')]) : 0; f.free = 0;
      // The middle of the shoe stands on the spot.
      f.toe.set(0, sd.toe.y, sd.toe.z - MID).applyQuaternion(f.q).add(f.spot);
    }
    if (ride.push > 0 && ride.crashTime <= 0) kick(ride.push);
    for (let i = 0; i < 2; i++) { const f = feet[i]; q1.copy(f.q).multiply(q2.setFromAxisAngle(X, f.lift)); f.ankle.copy(SIDES[i].ankle).applyQuaternion(q1).add(f.toe); }
  }
  /** Back foot leaves the deck, pushes the road back, and returns. */
  function kick(p: number) {
    const f = feet[1], down = smoothstep(0, 0.2, p), up = smoothstep(0.58, 0.96, p), sweep = clamp((p - 0.2) / 0.38, 0, 1);
    f.free = down * (1 - up); t2.set(0.245, 0, lerp(-0.26, 0.36, sweep));
    q2.copy(facing([0, 1, 0], [0.12, 0, -1])); f.q.slerp(q2, f.free); f.lift = lerp(f.lift, 0.75 * smoothstep(0.55, 1, sweep), f.free);
    const lift = 0.10 * Math.sin(Math.PI * down) * (p < 0.2 ? 1 : 0) + 0.15 * Math.sin(Math.PI * up);
    f.spot.lerp(t2, f.free); f.spot.y += lift; f.toe.set(0, RIGHT.toe.y, RIGHT.toe.z - MID).applyQuaternion(f.q).add(f.spot);
  }

  const shoulderAt = (i: number, out: THREE.Vector3) => out.copy(pos.Spine2).add(t3.copy(SIDES[i].clav).add(SIDES[i].arm).applyQuaternion(qC));
  function spine() {
    qa[0].copy(qH).slerp(qC, 0.3); qa[1].copy(qH).slerp(qC, 0.68);
    pos.Hips.copy(hips); rot.Hips.copy(qH); rot.Spine.copy(qa[0]); rot.Spine1.copy(qa[1]); rot.Spine2.copy(qC);
    pos.Spine.copy(O.spine).applyQuaternion(qH).add(hips); pos.Spine1.copy(O.spine1).applyQuaternion(qa[0]).add(pos.Spine); pos.Spine2.copy(O.spine2).applyQuaternion(qa[1]).add(pos.Spine1);
    pos.Neck.copy(O.neck).applyQuaternion(qC).add(pos.Spine2); rot.Neck.copy(qC).slerp(qN, 0.45); pos.Head.copy(O.head).applyQuaternion(rot.Neck).add(pos.Neck); rot.Head.copy(qN);
  }

  /** Free fall onto a shoulder, one and a quarter turns, then a face-down slide. Limbs move relative to the body. */
  function tumble(ride: RideState) {
    const t = ride.crashTime, k = clamp(t / CRASH_TIME, 0, 1), s = Math.sign(ride.lean || ride.yaw || 1), into = smoothstep(0, 0.16, t);
    const turn = -(Math.PI * 2.5) * (1 - Math.pow(1 - clamp(k / 0.86, 0, 1), 1.55)), curlUp = smoothstep(0.02, 0.3, k) * (1 - smoothstep(0.6, 0.92, k));
    q1.setFromAxisAngle(t1.set(1, 0, 0.32 * s * (1 - k)).normalize(), turn); q2.copy(facing([0, 1, 0], [0.35 * (1 - k), 0, -1])).premultiply(q1);
    const bend = q1.setFromAxisAngle(X, 0.75 * curlUp + 0.05).clone(), body = q2.clone();
    qH.slerp(body, into); qC.slerp(body.clone().multiply(bend), into); qN.slerp(body.clone().multiply(bend).multiply(q1.setFromAxisAngle(X, 0.5 * curlUp - 0.55 * smoothstep(0.7, 1, k))), into);
    hips.x = lerp(hips.x, 0.25 * s * k, into); hips.z = lerp(hips.z, -0.2 - 1.15 * k, into); hips.y = lerp(hips.y, lerp(0.75, 0.0, smoothstep(0, 0.45, k)) + 0.32 * Math.sin(Math.PI * clamp((k - 0.38) / 0.3, 0, 1)), into);
    spine();
    const flail = (1 - k) * 0.12;
    for (let i = 0; i < 2; i++) {
      const m = SIDES[i].m, open = 1 - curlUp, wave = Math.sin(t * 17 + i * 2.1) * flail;
      shoulderAt(i, t2); t1.set(m * lerp(0.05, 0.34, open), lerp(-0.10, 0.36, open) + wave, lerp(0.36, 0.10, open)).applyQuaternion(qC).add(t2); wrist[i].lerp(t1, into);
      handQ[i].slerp(q1.copy(qC).multiply(handTurn(i as 0 | 1, [m * 0.35, 1, 0.1], [0, 0, 1])), into);
      const f = feet[i]; t1.set(m * lerp(0.13, 0.26, open), lerp(-0.42, -0.80, open) - wave, lerp(0.30, -0.10, open)).applyQuaternion(qH).add(hips); f.ankle.lerp(t1, into);
      f.q.slerp(q1.copy(qH).multiply(q2.setFromAxisAngle(X, lerp(0.2, 1.1, open * k))), into); f.lift = 0; f.free = 1;
    }
    return into;
  }

  function limbs(crash: number, plant: number) {
    for (let i = 0; i < 2; i++) {
      const sd = SIDES[i], S = sd.S, f = feet[i];
      // Collarbone follows the arm a little.
      pos[`${S}Shoulder`].copy(sd.clav).applyQuaternion(qC).add(pos.Spine2);
      t1.copy(wrist[i]).sub(pos[`${S}Shoulder`]).normalize(); t2.copy(sd.arm).applyQuaternion(qC).normalize(); q1.setFromUnitVectors(t2, t1);
      const ang = 2 * Math.acos(clamp(Math.abs(q1.w), 0, 1)); q2.identity().slerp(q1, ang > 1e-4 ? Math.min(0.28, 0.4 / ang) : 0); rot[`${S}Shoulder`].copy(q2).multiply(qC);
      pos[`${S}Arm`].copy(sd.arm).applyQuaternion(rot[`${S}Shoulder`]).add(pos[`${S}Shoulder`]);
      read(i ? 'elbowR' : 'elbowL', pole); if (crash > 0) pole.lerp(t3.set(sd.m * 0.5, -0.4, -0.8).applyQuaternion(qC), crash);
      reach(pos[`${S}Arm`], wrist[i], sd.a, sd.b, pole, pos[`${S}ForeArm`], pos[`${S}Hand`]);
      aim(`${S}Arm`, `${S}ForeArm`, pos[`${S}Hand`], sd.restUpper, sd.restFore);
      // A wrist only folds so far. The planted hand is left alone: the road decides its angle.
      t1.copy(sd.fingers).applyQuaternion(handQ[i]); t2.copy(pos[`${S}Hand`]).sub(pos[`${S}ForeArm`]).normalize(); const fold = t1.angleTo(t2) - 1.25;
      if (fold > 0) handQ[i].premultiply(q1.setFromAxisAngle(t3.copy(t1).cross(t2).normalize(), fold * (i ? 1 : 1 - plant)));
      rot[`${S}Hand`].copy(handQ[i]);
      const curl = clamp(cur[at('curl') + i], 0, 1) * 1.15; // fingers close towards the palm
      pos[`${S}HandMiddle1`].copy(sd.finger).applyQuaternion(handQ[i]).add(pos[`${S}Hand`]); rot[`${S}HandMiddle1`].copy(handQ[i]).multiply(q1.setFromAxisAngle(t1.copy(sd.fingers).cross(sd.palm).normalize(), curl));
      half(`${S}ArmHalf`, `${S}Shoulder`, `${S}Arm`); half(`${S}ForeArmHalf`, `${S}Arm`, `${S}ForeArm`);

      pos[`${S}UpLeg`].copy(sd.thigh).applyQuaternion(qH).add(hips);
      read(i ? 'kneeB' : 'kneeF', pole).normalize().addScaledVector(t3.copy(Z).applyQuaternion(f.q), 0.45); if (crash > 0) pole.lerp(t3.set(sd.m * 0.35, 0.1, 1).applyQuaternion(qH), crash);
      reach(pos[`${S}UpLeg`], f.ankle, sd.c, sd.d, pole, pos[`${S}Leg`], pos[`${S}Foot`]);
      aim(`${S}UpLeg`, `${S}Leg`, pos[`${S}Foot`], sd.restThigh, sd.restShin);
      rot[`${S}Foot`].copy(f.q).multiply(q1.setFromAxisAngle(X, f.lift)); pos[`${S}ToeBase`].copy(sd.ankle).negate().applyQuaternion(rot[`${S}Foot`]).add(pos[`${S}Foot`]); rot[`${S}ToeBase`].copy(f.q);
      half(`${S}UpLegHalf`, 'Hips', `${S}UpLeg`); half(`${S}LegHalf`, `${S}UpLeg`, `${S}Leg`);
    }
  }

  /** Cloth moved by bones, never in the shader, so motion vectors stay right. */
  function cloth(ride: RideState, time: number) {
    const air = smoothstep(4, 32, ride.speed) * (1 - 0.35 * ride.tuck) + 0.15 * ride.brake, n = (a: number, s: number) => noise3(time * a, s, 0.5);
    const hang = (name: BoneName, parent: BoneName, x: number, y: number, z: number, ax: THREE.Vector3, ang: number) => {
      rot[name].copy(rot[parent]).multiply(q1.setFromAxisAngle(ax, ang)); pos[name].copy(J[name]).sub(J[parent]).add(t1.set(x, y, z)).applyQuaternion(rot[parent]).add(pos[parent]);
    };
    hang('HemBack', 'Hips', 0, 0.006 * air, -0.012 * air - 0.010 * air * n(9, 1), X, air * (0.16 + 0.22 * n(8, 2)));
    hang('HemLeft', 'Hips', 0.010 * air * (1 + n(10, 3)), 0, 0, Z, air * (0.08 + 0.16 * n(9.3, 4)));
    hang('HemRight', 'Hips', -0.010 * air * (1 + n(10.4, 5)), 0, 0, Z, -air * (0.08 + 0.16 * n(8.7, 6)));
    hang('JacketBack', 'Spine2', 0, 0.004 * air * n(7, 7), -air * (0.016 + 0.010 * n(7.5, 8)), X, air * 0.05 * n(8, 9));
    for (const { S } of SIDES) { const k = S === 'Left' ? 10 : 13; hang(`${S}Sleeve`, `${S}Arm`, 0.007 * air * n(9, k), -0.005 * air * n(8, k + 1), -0.007 * air * n(10, k + 2), X, 0); }
  }

  const LOW: [BoneName, number][] = [['Head', 0.13], ['Hips', 0.14], ['Spine2', 0.14], ['LeftHand', 0.04], ['RightHand', 0.04], ['LeftHandMiddle1', 0.06], ['RightHandMiddle1', 0.06], ['LeftForeArm', 0.06], ['RightForeArm', 0.06], ['LeftLeg', 0.075], ['RightLeg', 0.075], ['LeftFoot', 0.08], ['RightFoot', 0.08], ['LeftToeBase', 0.045], ['RightToeBase', 0.045]];

  const out: Motion = {
    deck: new THREE.Matrix4(), base: new THREE.Matrix4(), steer: 0, spin: 0, glove: V(), planted: 0, error: { front: 0, back: 0, glove: 0 }, weights: w,
    reset() { fresh = true; dir = 0; },
    update(ride, dt, time, bend = 0) {
      if (wasCrashed && ride.crashTime <= 0) fresh = true; // back on the board: no unwinding from the tumble
      wasCrashed = ride.crashTime > 0;
      if (ride.crashTime <= 0 || fresh) { blend(ride, time, bend); follow(dt); }
      placeBoard(ride, time, out);
      spin = (spin + ride.speed * Math.abs(Math.cos(ride.slideAngle)) * dt / DECK.wheel) % (Math.PI * 2); out.spin = spin;

      read('hips', hips); readQ('hipsQ', qH); readQ('chestQ', qC); readQ('headQ', qN); readQ('handLQ', handQ[0]); readQ('handRQ', handQ[1]);
      // Knees soak up road buzz; chest breathes; nobody stands perfectly still.
      const rough = clamp(ride.speed / 30, 0, 1.2);
      hips.y += 0.0035 * rough * noise3(time * 13, 1, 0) + 0.010 * rough * noise3(time * 2.6, 2, 0); hips.x += 0.012 * noise3(time * 0.8, 3, 0);
      qC.multiply(q1.setFromAxisAngle(X, 0.014 * Math.sin(time * 1.9) + 0.018 * rough * noise3(time * 3.1, 4, 0))); qN.multiply(q1.setFromAxisAngle(X, 0.012 * rough * noise3(time * 5, 5, 0)));

      const plant = smoothstep(0.55, 0.92, cur[at('plant')]);
      read('handL', wrist[0]); read('handR', wrist[1]);
      wrist[0].y = lerp(wrist[0].y, 0, smoothstep(0.5, 0.9, cur[at('plant')]));
      const puck = t2.copy(LEFT.puck).applyQuaternion(handQ[0]).clone(); wrist[0].addScaledVector(puck, -cur[at('plant')]);
      if (plant > 0) { const low = wrist[0].y + puck.y; wrist[0].y -= low * plant; } // exactly on the road

      let crash = 0; spine();
      if (ride.crashTime > 0) crash = tumble(ride);
      else {
        // Shift the pelvis until every fixed point is within reach, instead of stretching a limb.
        for (let it = 0; it < 14; it++) {
          let moved = 0;
          for (let i = 0; i < 2; i++) {
            const sd = SIDES[i], L = (sd.c + sd.d) * 0.985; t1.copy(sd.thigh).applyQuaternion(qH).add(hips); t2.copy(feet[i].ankle).sub(t1); const d = t2.length();
            const fix = d > L ? d - L : d < 0.30 ? d - 0.30 : 0; if (fix) { hips.addScaledVector(t2, fix / d); moved += Math.abs(fix); }
          }
          spine();
          if (plant > 0) { shoulderAt(0, t1); t2.copy(wrist[0]).sub(t1); const d = t2.length(), L = (LEFT.a + LEFT.b) * 0.97; if (d > L) { hips.addScaledVector(t2, plant * (d - L) / d); moved += d - L; spine(); } }
          if (moved < 1e-4) break;
        }
      }
      limbs(crash, plant);
      if (crash > 0) { // nothing goes through the road, and by the end the body rests on it
        let low = 1e9; for (const [n, r] of LOW) low = Math.min(low, pos[n].y - r);
        const settle = smoothstep(0.5, 0.85, ride.crashTime / CRASH_TIME), shift = low < 0 ? -low : -low * settle * crash; for (const n in pos) pos[n as BoneName].y += shift;
      }
      cloth(ride, time);
      out.glove.copy(LEFT.puck).applyQuaternion(rot.LeftHand).add(pos.LeftHand); out.planted = crash > 0 ? 0 : plant;
      for (let i = 0; i < 2; i++) { const sd = SIDES[i], f = feet[i]; t1.set(0, -sd.toe.y, MID - sd.toe.z).applyQuaternion(rot[`${sd.S}ToeBase`]).add(pos[`${sd.S}ToeBase`]); out.error[i ? 'back' : 'front'] = f.free > 0 ? 0 : t1.distanceTo(f.spot); }
      out.error.glove = out.glove.y;
      rig.commit();
    },
  };
  return out;
}
/** Middle of the shoe, ahead of the ankle. */
const MID = 0.045;
