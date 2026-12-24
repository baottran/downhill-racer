// Humanoid skeleton with Mixamo-style names, and the mapping that lets an outside rigged model take its place.
// Character space: y up, facing +z, the character's left is +x. Every bone's rest orientation is identity.
import * as THREE from 'three/webgpu';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const BODY = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftHandMiddle1', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'RightHandMiddle1',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase'] as const;
/** Half-turn joints that keep bent knees and elbows round, and cloth bones that flutter. Only the generated figure uses them. */
export const EXTRA = ['LeftArmHalf', 'LeftForeArmHalf', 'RightArmHalf', 'RightForeArmHalf', 'LeftUpLegHalf', 'LeftLegHalf', 'RightUpLegHalf', 'RightLegHalf',
  'HemBack', 'HemLeft', 'HemRight', 'JacketBack', 'LeftSleeve', 'RightSleeve'] as const;
export type BodyBone = (typeof BODY)[number];
export type BoneName = BodyBone | (typeof EXTRA)[number];
export const ALL: readonly BoneName[] = [...BODY, ...EXTRA];

const PARENT: Partial<Record<BoneName, BoneName>> = {
  Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck',
  LeftShoulder: 'Spine2', LeftArm: 'LeftShoulder', LeftForeArm: 'LeftArm', LeftHand: 'LeftForeArm', LeftHandMiddle1: 'LeftHand',
  RightShoulder: 'Spine2', RightArm: 'RightShoulder', RightForeArm: 'RightArm', RightHand: 'RightForeArm', RightHandMiddle1: 'RightHand',
  LeftUpLeg: 'Hips', LeftLeg: 'LeftUpLeg', LeftFoot: 'LeftLeg', LeftToeBase: 'LeftFoot', RightUpLeg: 'Hips', RightLeg: 'RightUpLeg', RightFoot: 'RightLeg', RightToeBase: 'RightFoot',
  LeftArmHalf: 'LeftShoulder', LeftForeArmHalf: 'LeftArm', RightArmHalf: 'RightShoulder', RightForeArmHalf: 'RightArm',
  LeftUpLegHalf: 'Hips', LeftLegHalf: 'LeftUpLeg', RightUpLegHalf: 'Hips', RightLegHalf: 'RightUpLeg',
  HemBack: 'Hips', HemLeft: 'Hips', HemRight: 'Hips', JacketBack: 'Spine2', LeftSleeve: 'LeftArm', RightSleeve: 'RightArm',
};

export type Joints = Record<BoneName, THREE.Vector3>;
/** Down from horizontal: arms hang at this angle in the rest pose. */
const ARM = 0.72;
/** Rest joint positions of the generated figure: an adult 1.80 m tall. */
export function defaultJoints(): Joints {
  const j = {
    Hips: V(0, 0.965, 0), Spine: V(0, 1.075, -0.012), Spine1: V(0, 1.2, -0.016), Spine2: V(0, 1.325, -0.02), Neck: V(0, 1.485, -0.02), Head: V(0, 1.575, 0),
    HemBack: V(0, 1.02, -0.11), HemLeft: V(0.16, 1.02, 0), HemRight: V(-0.16, 1.02, 0), JacketBack: V(0, 1.3, -0.1),
  } as Joints;
  const c = Math.cos(ARM), s = Math.sin(ARM);
  for (const [side, m] of [['Left', 1], ['Right', -1]] as const) {
    const arm = V(0.182 * m, 1.435, -0.02), along = (d: number) => V(arm.x + c * d * m, arm.y - s * d, arm.z);
    j[`${side}Shoulder`] = V(0.03 * m, 1.42, -0.015); j[`${side}Arm`] = arm; j[`${side}ForeArm`] = along(0.292); j[`${side}Hand`] = along(0.555); j[`${side}HandMiddle1`] = along(0.645);
    j[`${side}Sleeve`] = along(0.2);
    j[`${side}UpLeg`] = V(0.093 * m, 0.925, 0); j[`${side}Leg`] = V(0.118 * m, 0.505, 0.008); j[`${side}Foot`] = V(0.135 * m, 0.09, -0.022); j[`${side}ToeBase`] = V(0.135 * m, 0.03, 0.098);
    j[`${side}ArmHalf`] = arm.clone(); j[`${side}ForeArmHalf`] = j[`${side}ForeArm`].clone(); j[`${side}UpLegHalf`] = j[`${side}UpLeg`].clone(); j[`${side}LegHalf`] = j[`${side}Leg`].clone();
  }
  return j;
}

export interface Rig {
  joints: Joints;
  bones: Record<BoneName, THREE.Bone>;
  /** Solved transforms relative to the rider's root. Written by the pose solver. */
  pos: Joints; rot: Record<BoneName, THREE.Quaternion>;
  skeleton: THREE.Skeleton;
  /** Push pos and rot into the bones. */
  commit(): void;
}
export function createRig(joints: Joints = defaultJoints()): Rig {
  const bones = {} as Rig['bones'], pos = {} as Joints, rot = {} as Rig['rot'], inv = new THREE.Quaternion(), one = V(1, 1, 1);
  for (const n of ALL) { const b = new THREE.Bone(); b.name = n; bones[n] = b; pos[n] = joints[n].clone(); rot[n] = new THREE.Quaternion(); }
  for (const n of ALL) { const p = PARENT[n]; if (p) { bones[p].add(bones[n]); bones[n].position.copy(joints[n]).sub(joints[p]); } else bones[n].position.copy(joints[n]); }
  const skeleton = new THREE.Skeleton(ALL.map((n) => bones[n]), ALL.map((n) => new THREE.Matrix4().makeTranslation(-joints[n].x, -joints[n].y, -joints[n].z)));
  return {
    joints, bones, pos, rot, skeleton,
    commit() {
      // The bones live outside the scene, near zero, so nothing is lost to rounding far down the road.
      for (const n of ALL) {
        const b = bones[n], p = PARENT[n];
        if (p) { inv.copy(rot[p]).invert(); b.position.copy(pos[n]).sub(pos[p]).applyQuaternion(inv); b.quaternion.copy(inv).multiply(rot[n]); }
        else { b.position.copy(pos[n]); b.quaternion.copy(rot[n]); }
        b.matrixWorld.compose(pos[n], rot[n], one);
      }
    },
  };
}

// ---- Outside models ----
const sides = (f: (long: 'Left' | 'Right', short: 'L' | 'R', low: 'left' | 'right') => [BodyBone, string][]) => [...f('Left', 'L', 'left'), ...f('Right', 'R', 'right')];
/** Bone names used by common sources. Anything else: pass your own map. */
export const BONE_MAPS: Record<'mixamo' | 'rocketbox' | 'unreal', Partial<Record<BodyBone, string>>> = {
  mixamo: Object.fromEntries(BODY.map((n) => [n, `mixamorig:${n}`])),
  rocketbox: Object.fromEntries([['Hips', 'Bip01 Pelvis'], ['Spine', 'Bip01 Spine'], ['Spine1', 'Bip01 Spine1'], ['Spine2', 'Bip01 Spine2'], ['Neck', 'Bip01 Neck'], ['Head', 'Bip01 Head'],
    ...sides((l, s) => [[`${l}Shoulder`, `Bip01 ${s} Clavicle`], [`${l}Arm`, `Bip01 ${s} UpperArm`], [`${l}ForeArm`, `Bip01 ${s} Forearm`], [`${l}Hand`, `Bip01 ${s} Hand`], [`${l}HandMiddle1`, `Bip01 ${s} Finger2`],
      [`${l}UpLeg`, `Bip01 ${s} Thigh`], [`${l}Leg`, `Bip01 ${s} Calf`], [`${l}Foot`, `Bip01 ${s} Foot`], [`${l}ToeBase`, `Bip01 ${s} Toe0`]])]),
  unreal: Object.fromEntries([['Hips', 'pelvis'], ['Spine', 'spine_01'], ['Spine1', 'spine_02'], ['Spine2', 'spine_03'], ['Neck', 'neck_01'], ['Head', 'head'],
    ...sides((l, s) => { const e = s.toLowerCase(); return [[`${l}Shoulder`, `clavicle_${e}`], [`${l}Arm`, `upperarm_${e}`], [`${l}ForeArm`, `lowerarm_${e}`], [`${l}Hand`, `hand_${e}`], [`${l}HandMiddle1`, `middle_01_${e}`],
      [`${l}UpLeg`, `thigh_${e}`], [`${l}Leg`, `calf_${e}`], [`${l}Foot`, `foot_${e}`], [`${l}ToeBase`, `ball_${e}`]]; })]),
};
/** Loaders drop some characters from names, so compare without them. */
const plain = (s: string) => s.replace(/[\s:._\-[\]]/g, '').toLowerCase();

/**
 * Take over an outside model. It must stand in its rest pose, facing +z, feet at y = 0, in metres.
 * Returns the joints to build a Rig from (so feet and gloves land exactly for its limb lengths) and
 * `apply`, which copies a solved Rig onto its bones each frame. The model root sits where the rider root sits.
 */
export function adoptModel(root: THREE.Object3D, map: Partial<Record<BodyBone, string>>): { joints: Joints; missing: BodyBone[]; apply(rig: Rig): void } {
  root.updateMatrixWorld(true);
  const byName = new Map<string, THREE.Object3D>(); root.traverse((o) => { if (!byName.has(plain(o.name))) byName.set(plain(o.name), o); });
  const toRoot = root.matrixWorld.clone().invert(), joints = defaultJoints(), missing: BodyBone[] = [];
  const links: { name: BodyBone; bone: THREE.Object3D; rest: THREE.Quaternion }[] = [], m = new THREE.Matrix4(), s = V(1, 1, 1);
  for (const n of BODY) {
    const bone = byName.get(plain(map[n] ?? n)); if (!bone) { missing.push(n); continue; }
    const rest = new THREE.Quaternion(); m.multiplyMatrices(toRoot, bone.matrixWorld).decompose(joints[n], rest, s); links.push({ name: n, bone, rest });
  }
  for (const l of ['Left', 'Right'] as const) for (const b of ['Arm', 'ForeArm', 'UpLeg', 'Leg'] as const) joints[`${l}${b}Half`].copy(joints[`${l}${b}`]);
  const q = new THREE.Quaternion(), p = V(0, 0, 0), pq = new THREE.Quaternion(), pm = new THREE.Matrix4(), junk = V(1, 1, 1);
  return {
    joints, missing,
    apply(rig) {
      root.updateMatrixWorld(true); toRoot.copy(root.matrixWorld).invert();
      for (const { name, bone, rest } of links) { // parents come before children in BODY
        bone.parent!.updateWorldMatrix(false, false);
        pm.multiplyMatrices(toRoot, bone.parent!.matrixWorld).decompose(p, pq, junk);
        bone.quaternion.copy(pq.invert()).multiply(q.copy(rig.rot[name]).multiply(rest));
        if (name === 'Hips') bone.position.copy(rig.pos.Hips).applyMatrix4(pm.invert());
        bone.updateMatrixWorld(true);
      }
    },
  };
}
