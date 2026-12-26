import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { createRoad } from '../core/road.ts';
import { Replay } from '../core/replay.ts';
import { createRideState } from '../core/ride-state.ts';
import type { RideState } from '../core/types.ts';
import { applyPose, POSE_NAMES } from '../../bench/rider-poses.ts';
import { ALL, BONE_MAPS, BODY, adoptModel, createRig, type BoneName, type Rig } from './skeleton.ts';
import { createMotion, keepOff, type Motion } from './motion.ts';
import { createRider } from './index.ts';

const DT = 1 / 60, v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion();
const finite = (rig: Rig) => ALL.every((n) => [...rig.pos[n].toArray(), ...rig.rot[n].toArray(), ...rig.bones[n].matrixWorld.elements].every(Number.isFinite));
/** Bend measured in the upper bone's own frame: negative z for a knee, positive z for an elbow. */
const bend = (rig: Rig, up: BoneName, mid: BoneName, end: BoneName) => v.copy(rig.pos[end]).sub(rig.pos[mid]).normalize().applyQuaternion(q.copy(rig.rot[up]).invert()).z;
function check(rig: Rig, m: Motion, where: string) {
  assert.ok(finite(rig), `${where}: not a number`);
  assert.ok(m.error.front < 0.02 && m.error.back < 0.02, `${where}: feet off the deck ${JSON.stringify(m.error)}`);
  if (m.planted > 0.98) assert.ok(Math.abs(m.error.glove) < 0.02, `${where}: glove ${m.error.glove} m from the road`);
  for (const S of ['Left', 'Right'] as const) {
    assert.ok(bend(rig, `${S}UpLeg`, `${S}Leg`, `${S}Foot`) < 0.06, `${where}: ${S} knee bends backwards`);
    assert.ok(bend(rig, `${S}Arm`, `${S}ForeArm`, `${S}Hand`) > -0.06, `${where}: ${S} elbow bends backwards`);
    // The knee must point roughly where the toes do, and the thigh cannot swing far behind the pelvis.
    v.copy(rig.pos[`${S}UpLeg`]).lerp(rig.pos[`${S}Foot`], 0.5); w.copy(rig.pos[`${S}Leg`]).sub(v); const out = w.length(); w.normalize();
    const toes = v.set(0, 0, 1).applyQuaternion(rig.rot[`${S}ToeBase`]).dot(w), thigh = v.copy(rig.pos[`${S}Leg`]).sub(rig.pos[`${S}UpLeg`]).normalize().applyQuaternion(q.copy(rig.rot.Hips).invert()).z;
    assert.ok(thigh > -0.6, `${where}: ${S} thigh behind the pelvis (${thigh.toFixed(2)})`);
    if (out > 0.05) assert.ok(toes > -0.2, `${where}: ${S} knee points away from toes (${toes.toFixed(2)})`);
    const straight = v.copy(rig.joints[`${S}HandMiddle1`]).sub(rig.joints[`${S}Hand`]).normalize().applyQuaternion(rig.rot[`${S}Hand`]).dot(w.copy(rig.pos[`${S}Hand`]).sub(rig.pos[`${S}ForeArm`]).normalize());
    assert.ok(straight > -0.17, `${where}: ${S} wrist folded past square (${straight.toFixed(2)})`);
    for (const [a, b] of [['UpLeg', 'Leg'], ['Leg', 'Foot'], ['Arm', 'ForeArm'], ['ForeArm', 'Hand']] as const)
      assert.ok(Math.abs(rig.pos[`${S}${a}`].distanceTo(rig.pos[`${S}${b}`]) - rig.joints[`${S}${a}`].distanceTo(rig.joints[`${S}${b}`])) < 1e-3, `${where}: ${S}${a} stretched`);
  }
  const neck = 2 * Math.acos(Math.min(1, Math.abs(rig.rot.Head.dot(rig.rot.Spine2)))) * 180 / Math.PI; assert.ok(neck < 100, `${where}: head turned ${neck.toFixed(0)} degrees`);
}

test('every pose keeps feet on the deck, glove on the road, joints the right way round', () => {
  for (const name of POSE_NAMES.filter((n) => n !== 'crash')) {
    const rig = createRig(), m = createMotion(rig), ride = createRideState();
    for (let i = 1; i <= 240; i++) { m.update(applyPose(ride, name, i * DT), DT, i * DT); check(rig, m, `${name} frame ${i}`); }
    if (name.startsWith('slide')) assert.ok(m.planted > 0.98, `${name}: glove never planted`);
  }
});

const road = createRoad(), replay = new Replay(JSON.parse(readFileSync(new URL('../../public/data/replay.json', import.meta.url), 'utf8')), road);
test('the whole recorded run is clean, and playing it twice gives the same body', () => {
  let slides = 0; const ends: string[] = [];
  for (let run = 0; run < 2; run++) {
    const rig = createRig(), m = createMotion(rig);
    for (let t = DT; t < replay.duration; t += DT) { const r = replay.at(t); m.update(r, DT, t); if (!run) { check(rig, m, `replay ${t.toFixed(2)} s`); if (m.planted > 0.98) slides++; } }
    ends.push(JSON.stringify(rig.pos));
  }
  assert.ok(slides > 60, `only ${slides} frames with the glove down`); assert.equal(ends[0], ends[1]);
});

test('uneven frame times and sudden changes stay finite', () => {
  const rig = createRig(), m = createMotion(rig), ride = createRideState(); let t = 0;
  for (let i = 0; i < 1500; i++) { const dt = [1 / 144, 1 / 60, 0.05, 1e-4][i % 4]; t += dt; const n = POSE_NAMES[Math.floor(i / 25) % (POSE_NAMES.length - 1)]; m.update(applyPose(ride, n, t, (i % 25) / 25), dt, t); check(rig, m, `${n} after a jump, step ${i}`); }
});

test('the tumble stays above the road, lies down by 1.2 s, and resets cleanly', () => {
  const rig = createRig(), m = createMotion(rig), ride: RideState = createRideState(); let t = 0;
  for (; t < 2.2; t += DT) {
    m.update(applyPose(ride, 'crash', t), DT, t); assert.ok(finite(rig));
    if (ride.crashTime > 0) for (const n of BODY) assert.ok(rig.pos[n].y > 0.02, `${n} at ${rig.pos[n].y.toFixed(3)} m, ${ride.crashTime.toFixed(2)} s in`);
  }
  assert.ok(rig.pos.Head.y < 0.45 && rig.pos.Hips.y < 0.3, 'not lying down');
  m.update(applyPose(ride, 'stand', t), DT, t); check(rig, m, 'after the crash');
  const fresh = createRig(); createMotion(fresh).update(ride, DT, t); for (const n of BODY) assert.ok(fresh.pos[n].distanceTo(rig.pos[n]) < 1e-9, `${n} still remembers the crash`);
});

test('an outside model with its own names and bone axes follows the rig', () => {
  const source = createRig(), root = new THREE.Group(), made: Record<string, THREE.Bone> = {}, turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -1.1, 2)), inv = turn.clone().invert();
  // Mixamo names without the colon (as the loaders give them), every bone twisted, and 5% shorter.
  for (const n of BODY) { const b = new THREE.Bone(), p = source.bones[n].parent; b.name = BONE_MAPS.mixamo[n]!.replace(':', ''); made[n] = b; b.position.copy(source.bones[n].position).multiplyScalar(0.95); if (p) { made[p.name].add(b); b.position.applyQuaternion(inv); } else { root.add(b); b.quaternion.copy(turn); } }
  root.position.set(5, 2, -3); root.rotation.y = 0.7;
  const model = adoptModel(root, BONE_MAPS.mixamo); assert.deepEqual(model.missing, []);
  const rig = createRig(model.joints), m = createMotion(rig), ride = createRideState(); for (let i = 1; i < 120; i++) m.update(applyPose(ride, 'slideL', i * DT), DT, i * DT);
  check(rig, m, 'shorter model'); assert.ok(m.planted > 0.98); model.apply(rig); root.updateMatrixWorld(true);
  for (const n of BODY) assert.ok(root.worldToLocal(made[n].getWorldPosition(v)).distanceTo(rig.pos[n]) < 0.02, `${n} is ${v.distanceTo(rig.pos[n]).toFixed(3)} m off`);
});

test('mesh is within budget and weights are sound', () => {
  const world = new THREE.Group(), rider = createRider({ world }); assert.ok(rider.triangles < 60000, `${rider.triangles} triangles`);
  let draws = 0; world.traverse((o) => { if ((o as THREE.Mesh).isMesh) draws += o.castShadow ? 2 : 1; }); assert.ok(draws <= 12, `${draws} draws`);
  world.traverse((o) => { const g = (o as THREE.SkinnedMesh).isSkinnedMesh ? (o as THREE.SkinnedMesh).geometry : null; if (!g) return; const a = g.attributes.skinWeight; for (let i = 0; i < a.count; i++) assert.ok(Math.abs(a.getX(i) + a.getY(i) + a.getZ(i) + a.getW(i) - 1) < 1e-4); assert.ok((g.attributes.position.array as Float32Array).every(Number.isFinite)); });
});

test('drifting towards a guardrail, no part of the body or board goes through the steel', () => {
  // Slides that start with room and close in on the rail, and ones that start right beside it.
  const EDGE = 4.4, FACE = 0.19, RAIL_TOP = 0.75, tip = new THREE.Vector3(); let worst = -9, what = '';
  for (const side of [-1, 1]) for (const start of [1.6, 0.35]) for (const angle of [0.6, 1.0, 1.35]) {
    const rig = createRig(), m = createMotion(rig), ride = createRideState();
    for (let i = 0; i < 180; i++) {
      const t = i / 60, gap = Math.max(0.35, start - Math.max(0, t - 0.2) * 1.5), k = Math.min(1, t * 5);
      Object.assign(ride, { mode: 'riding', speed: 22, slide: k, slideDir: side, slideAngle: side * angle * k, lean: side * k, yaw: gap > 0.35 ? side * 1.5 / 22 : 0, clearLeft: side < 0 ? gap : 2 * EDGE - gap, clearRight: side > 0 ? gap : 2 * EDGE - gap });
      m.update(ride, 1 / 60, t); check(rig, m, `beside a rail ${side} ${start} ${angle} frame ${i}`); const at = keepOff(ride);
      const past = (x: number, y: number, name: string) => { const over = (x + at) * side - (gap - FACE); if (y > 0.35 && y < RAIL_TOP && over > worst) { worst = over; what = `${name} side ${side} start ${start} angle ${angle} t ${t.toFixed(2)} y ${y.toFixed(2)}`; } if (y >= RAIL_TOP) assert.ok(over < 0.55, `${name} hangs ${over.toFixed(2)} m over the rail`); };
      for (const n of ALL) past(rig.pos[n].x, rig.pos[n].y, n);
      for (const z of [-0.495, 0.495]) { tip.set(0, 0.1, z).applyMatrix4(m.deck); assert.ok((tip.x + at) * side < gap + 0.02, `board ${((tip.x + at) * side - gap).toFixed(2)} m past the rail`); }
    }
  }
  assert.ok(worst < 0.05, `${what}: ${worst.toFixed(2)} m into the rail`);
});
