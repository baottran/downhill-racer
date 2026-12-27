// The figure: clothes, helmet, gloves and shoes, generated in the rest pose and skinned to the rig.
// Winter jacket and visor on the fjord; T-shirt, bare arms and sunglasses on the coast; school shirt, dark trousers and bare head on the pass.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, normalGeometry, normalViewGeometry as normalView, positionGeometry, positionView, smoothstep as ramp, vec3, output, vec4 } from 'three/tsl';
import { track } from '../core/track.ts';
import { cartoon, celShade, flatPaint } from '../render/cartoon.ts';
import { scanAll } from '../render/surfaces.ts';
import { clamp, noise3, smoothstep } from '../core/noise.ts';
import { keepSharp } from '../render/pipeline.ts';
import { curve, ellipsoid, limb, roundBox, smax, smin, surface, type Box, type Sdf } from './sdf.ts';
import { ALL, defaultJoints, type BoneName, type Joints } from './skeleton.ts';

type N = any;
type Weights = [BoneName, number][];
interface Part { name: string; sdf: Sdf; box: Box; h: number; skin(x: number, y: number, z: number): Weights; paint(x: number, y: number, z: number, n: number[]): [number, number, number, number] }

const SUMMER = !track.snow, SCHOOL = track.id === 'pass';
/** Linear colours. */
const JACKET = SCHOOL ? [0.70, 0.71, 0.74] : SUMMER ? [0.020, 0.021, 0.025] : [0.60, 0.555, 0.44], JACKET_DARK = SCHOOL ? [0.42, 0.45, 0.56] : SUMMER ? [0.008, 0.008, 0.010] : [0.235, 0.215, 0.175], TROUSERS = SCHOOL ? [0.017, 0.017, 0.021] : SUMMER ? [0.36, 0.315, 0.245] : [0.022, 0.028, 0.045], TROUSERS_DARK = SCHOOL ? [0.006, 0.006, 0.009] : SUMMER ? [0.17, 0.145, 0.11] : [0.006, 0.008, 0.014], SHELL = SUMMER ? [0.66, 0.065, 0.050] : [0.86, 0.40, 0.028];
const SKIN = [0.50, 0.265, 0.165], HAIR = [0.022, 0.014, 0.010], LIME = [0.62, 0.72, 0.03], LENS = [0.03, 0.10, 0.13], PACK = [0.025, 0.085, 0.36], GREEN = [0.018, 0.17, 0.085], WHITE = [0.70, 0.69, 0.65];
const BELT = [0.050, 0.022, 0.014], NAVY = [0.018, 0.028, 0.075], BROWN = [0.040, 0.019, 0.013];
const BLACK = [0.012, 0.013, 0.016];
const LINING = [0.010, 0.012, 0.02];
const mix3 = (a: number[], b: number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Pinched creases between soft swells: 0 in the crease, up to 1 on the swell. */
const swell = (n: number) => Math.min(1, (Math.sqrt(n * n + 0.006) - 0.05) * 2.3);
/** Where a point sits along a limb, and how far round it. */
function along(j: Joints, a: BoneName, b: BoneName) {
  const p = j[a], d = j[b].clone().sub(p), L = d.length(); d.divideScalar(L);
  return (x: number, y: number, z: number) => (x - p.x) * d.x + (y - p.y) * d.y + (z - p.z) * d.z;
}

function parts(j: Joints): Part[] {
  const A = (n: BoneName) => j[n].toArray();
  // ---- Jacket: loose, blousing over a snug hem. In summer the same cut, slimmer and short-sleeved ----
  const SLIM = SCHOOL ? 0.985 : SUMMER ? 0.95 : 1;
  const halfW = curve([[0.78, 0.190], [0.84, 0.186], [0.878, 0.186], [0.918, 0.206], [1.03, 0.194], [1.16, 0.196], [1.3, 0.212], [1.39, 0.204], [1.45, 0.150], [1.5, 0.088], [1.6, 0.07]]);
  const halfD = curve([[0.78, 0.156], [0.84, 0.152], [0.878, 0.152], [0.918, 0.170], [1.03, 0.148], [1.16, 0.142], [1.3, 0.150], [1.39, 0.134], [1.45, 0.106], [1.5, 0.084], [1.6, 0.07]]);
  const midZ = curve([[0.80, -0.022], [0.93, -0.016], [1.03, -0.002], [1.25, 0.006], [1.4, -0.018], [1.6, -0.012]]);
  const trunk: Sdf = (x, y, z) => {
    const w = halfW(y) * SLIM, d = halfD(y) * SLIM, zz = z - midZ(y), a = Math.pow(Math.pow(Math.abs(x) / w, 2.35) + Math.pow(Math.abs(zz) / d, 2.35), 1 / 2.35);
    return (a - 1) * Math.min(w, d) * 0.92;
  };
  const torso: Sdf = (x, y, z) => smax(trunk(x, y, z), smax(0.842 - y, y - 1.475, 0.02), 0.018);
  const armPos = { L: along(j, 'LeftArm', 'LeftHand'), R: along(j, 'RightArm', 'RightHand') };
  const armLine = (m: number) => (m > 0 ? armPos.L : armPos.R), LA = 0.555, EL = 0.292, END = SCHOOL ? 0.245 : SUMMER ? 0.225 : LA;
  const sleeveR = SCHOOL ? curve([[-0.05, 0.081], [0.03, 0.083], [0.13, 0.081], [0.2, 0.084], [0.26, 0.089]]) : SUMMER ? curve([[-0.05, 0.080], [0.03, 0.081], [0.13, 0.074], [0.2, 0.072], [0.24, 0.074]]) : curve([[-0.05, 0.084], [0.03, 0.084], [0.13, 0.074], [0.26, 0.066], [0.33, 0.066], [0.45, 0.056], [0.505, 0.054], [0.53, 0.043], [0.56, 0.041]]);
  const c = [A('LeftArm'), A('LeftHand')], u = c[1].map((v, i) => (v - c[0][i]) / LA);
  // Work on the character's left and mirror, but fold each side differently.
  const sleeve = (x: number, y: number, z: number) => {
    const ax = Math.abs(x), t = (ax - c[0][0]) * u[0] + (y - c[0][1]) * u[1] + (z - c[0][2]) * u[2], q = clamp(t, -0.02, LA);
    return Math.max(Math.hypot(ax - c[0][0] - u[0] * q, y - c[0][1] - u[1] * q, z - c[0][2] - u[2] * q) - sleeveR(t), t - END + 0.002);
  };
  const sleeveFold = (x: number, y: number, z: number) => {
    const t = armLine(Math.sign(x) || 1)(x, y, z), side = x > 0 ? 3.1 : 8.7;
    const amp = 0.0035 + 0.0085 * Math.exp(-(((t - EL) / 0.07) ** 2)) + 0.0065 * Math.exp(-(((t - 0.475) / 0.045) ** 2)) + 0.005 * Math.exp(-(((t - 0.06) / 0.06) ** 2));
    const cuff = 1 - smoothstep(0.505, 0.525, t);
    return -amp * cuff * (1 - swell(noise3(t * 16 + z * 6, y * 3 - x * 3 + side, z * 6 + side)));
  };
  const torsoFold = (x: number, y: number, z: number) => {
    const waist = Math.exp(-(((y - 0.965) / 0.06) ** 2)), pit = Math.exp(-(((Math.abs(x) - 0.17) / 0.07) ** 2)) * smoothstep(1.08, 1.25, y) * (1 - smoothstep(1.38, 1.44, y));
    const band = smoothstep(0.882, 0.896, y);
    const n1 = noise3(x * 4 + 4, y * 14 + Math.abs(x) * 7, z * 4), n2 = noise3(x * 7 - y * 6 * Math.sign(x), y * 6 + Math.abs(x) * 9, z * 5 + 5), n3 = noise3(x * 11, y * 2.4, z * 11 + 2);
    return -band * ((0.0045 + 0.0085 * waist) * (1 - swell(n1)) + (0.003 + 0.007 * pit) * (1 - swell(n2)) + 0.007 * waist * (1 - swell(n3)));
  };
  const collar: Sdf = (x, y, z) => {
    const zz = z + 0.012 - (y - 1.5) * 0.18, r = Math.hypot(x / 1.0, zz / 0.98), wall = Math.abs(r - (0.083 - (y - 1.5) * 0.09)) - 0.0105;
    return smax(wall, Math.max(1.435 - y, y - (SCHOOL ? 1.515 - zz * 0.35 : SUMMER ? 1.496 - zz * 0.25 : 1.548 - zz * 0.16)), 0.012);
  };
  /** Hollow under the hem, filled by the trousers. */
  const dome: Sdf = (x, y, z) => ellipsoid(x, y - 0.80, z + 0.022, 0.178 * SLIM, 0.17, 0.144 * SLIM);
  const jacketBase: Sdf = (x, y, z) => smin(torso(x, y, z), sleeve(x, y, z), 0.055);
  const jacket: Sdf = (x, y, z) => {
    const b = jacketBase(x, y, z); if (b > 0.06) return b - 0.012;
    const s = sleeve(x, y, z), t = torso(x, y, z), w = clamp(0.5 + (t - s) / 0.05, 0, 1);
    let d = b - sleeveFold(x, y, z) * w - torsoFold(x, y, z) * (1 - w);
    if (y > 1.4 && !SCHOOL) d = smin(d, collar(x, y, z), 0.014);
    d = smax(d, -dome(x, y, z), 0.008);
    // Hem band and centre-back seam pressed in.
    d += 0.0035 * Math.exp(-(((y - 0.887) / 0.005) ** 2)) * (1 - w);
    d += 0.0030 * Math.exp(-((x / 0.0055) ** 2)) * ((z < 0) !== SCHOOL ? 1 : 0) * (1 - w) * smoothstep(0.9, 0.92, y) * (1 - smoothstep(1.32, 1.35, y)); // on a shirt, the front where it buttons
    d += 0.0035 * Math.exp(-(((y - 1.345 - Math.abs(x) * 0.12) / 0.0055) ** 2)) * (z < 0 ? 1 : 0) * (1 - w);
    return d;
  };
  const spine = (x: number, y: number, z: number): Weights => {
    const k: [BoneName, number][] = [['Hips', 0.95], ['Spine', 1.075], ['Spine1', 1.195], ['Spine2', 1.32]];
    const out: Weights = [];
    if (y <= k[0][1]) out.push(['Hips', 1]);
    else if (y >= k[3][1]) out.push(['Spine2', 1]);
    else for (let i = 0; i < 3; i++) if (y >= k[i][1] && y < k[i + 1][1]) { const t = smoothstep(k[i][1], k[i + 1][1], y); out.push([k[i][0], 1 - t], [k[i + 1][0], t]); }
    // Loose cloth: the hem and the small of the back can lift and flap.
    const low = (1 - smoothstep(0.9, 1.06, y)), back = smoothstep(0.02, -0.1, z), sideW = smoothstep(0.08, 0.17, Math.abs(x));
    const flap = low * (SCHOOL ? 0.7 * smoothstep(0.895, 0.95, y) : 0.75) * Math.max(back, sideW);
    if (flap > 0.02) { for (const e of out) e[1] *= 1 - flap; const tot = back + sideW + 1e-6; out.push(['HemBack', flap * back / tot], [x > 0 ? 'HemLeft' : 'HemRight', flap * sideW / tot]); }
    const mid = 0.6 * smoothstep(0.0, -0.1, z) * Math.exp(-(((y - 1.22) / 0.1) ** 2)) * (1 - smoothstep(0.1, 0.19, Math.abs(x)));
    if (mid > 0.02) { for (const e of out) e[1] *= 1 - mid; out.push(['JacketBack', mid]); }
    return out;
  };
  /** Upper bone, half-turn joint, lower bone. */
  const hinge = (t: number, width: number, up: BoneName, half: BoneName, low: BoneName): Weights => {
    const v = clamp(t / width, -1, 1), a = Math.abs(v) ** 1.25;
    return [[v < 0 ? up : low, a], [half, 1 - a]];
  };
  const jacketSkin = (x: number, y: number, z: number): Weights => {
    const S = x > 0 ? 'Left' : 'Right', t = armLine(x || 1)(x, y, z), s = sleeve(x, y, z), b = torso(x, y, z);
    const w = smoothstep(-0.055, 0.05, b - s) * smoothstep(-0.075, 0.02, t);
    if (y > 1.4 && Math.abs(x) < 0.115) { const n = smoothstep(1.47, 1.54, y) * 0.55; return [['Spine2', 1 - n], ['Neck', n]]; }
    const arm: Weights = t < 0.17 ? hinge(t - 0.035, 0.1, `${S}Shoulder`, `${S}ArmHalf`, `${S}Arm`) : hinge(t - EL, 0.085, `${S}Arm`, `${S}ForeArmHalf`, `${S}ForeArm`);
    if (t > 0.13 && t < 0.27) { const f = 0.35 * Math.sin(((t - 0.13) / 0.14) * Math.PI); for (const e of arm) e[1] *= 1 - f; arm.push([`${S}Sleeve`, f]); }
    return [...spine(x, y, z).map(([n, k]) => [n, k * (1 - w)] as [BoneName, number]), ...arm.map(([n, k]) => [n, k * w] as [BoneName, number])];
  };

  /** Turned-down shirt collar: a sloping band round the neck, longer at the points, open in front. */
  const lapel: Sdf = (x, y, z) => {
    const zz = z + 0.012, r = Math.hypot(x, zz), front = smoothstep(0.02, 0.09, zz), side = Math.abs(x) / (r + 1e-4), a = [0.070, 1.522 - 0.020 * front], b = [0.112 + 0.022 * front, 1.448 + 0.022 * side * (1 - front) - 0.026 * front];
    const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((r - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
    return smax(Math.hypot(r - a[0] - dx * t, y - a[1] - dy * t) - 0.0092, zz > 0 ? 0.022 + (1.5 - y) * 0.42 - Math.abs(x) : -1, 0.006);
  };

  // ---- Bare arms ----
  const armR = curve([[0.08, 0.044], [0.18, 0.047], [0.265, 0.039], [0.3, 0.0385], [0.35, 0.042], [0.44, 0.035], [0.52, 0.0275], [0.58, 0.029]]);
  const arm: Sdf = (x, y, z) => {
    const ax = Math.abs(x), t = (ax - c[0][0]) * u[0] + (y - c[0][1]) * u[1] + (z - c[0][2]) * u[2];
    return smax(Math.hypot(ax - c[0][0] - u[0] * t, y - c[0][1] - u[1] * t, (z - c[0][2] - u[2] * t) * (1 + 0.14 * smoothstep(0.42, 0.52, t) * -1)) - armR(t), Math.max(0.09 - t, t - 0.585), 0.01);
  };
  const watch: Sdf = (x, y, z) => { const t = armPos.L(x, y, z), out = arm(x, y, z); return smax(Math.max(smax(out - 0.0045, -out - 0.006, 0.002), 0), Math.abs(t - 0.497) - (z > 0.012 ? 0.016 : 0.010), 0.004); };
  const armSkin = (x: number, y: number, z: number): Weights => { const S = x > 0 ? 'Left' : 'Right', t = armLine(x || 1)(x, y, z); return t < 0.17 ? hinge(t - 0.035, 0.1, `${S}Shoulder`, `${S}ArmHalf`, `${S}Arm`) : hinge(t - EL, 0.085, `${S}Arm`, `${S}ForeArmHalf`, `${S}ForeArm`); };
  /** Hip pack on the small of the back, on a belt. Moves with the shirt. */
  const pack: Sdf = (x, y, z) => smin(smax(trunk(x, y, z) - 0.008, Math.abs(y - 0.945 - x * 0.06) - 0.013, 0.006), roundBox(x - 0.03, y - 0.945, z + 0.182, 0.098, 0.047, 0.036, 0.03), 0.01);

  // ---- Trousers ----
  const legR = curve([[-0.55, 0.062], [-0.415, 0.071], [-0.385, 0.069], [-0.3, 0.064], [-0.16, 0.071], [0, 0.074], [0.12, 0.081], [0.3, 0.094], [0.36, 0.09], [0.44, 0.07]]);
  const UL = A('LeftUpLeg'), KN = A('LeftLeg'), AN = [j.LeftFoot.x, 0.062, j.LeftFoot.z + 0.012];
  const leg = (x: number, y: number, z: number) => {
    const ax = Math.abs(x), k = y > KN[1] ? [KN, UL] : [AN, KN], t = clamp((y - k[0][1]) / (k[1][1] - k[0][1]), 0, 1.1);
    const cx = k[0][0] + (k[1][0] - k[0][0]) * t, cz = k[0][2] + (k[1][2] - k[0][2]) * t - 0.014 * Math.exp(-(((y - 0.33) / 0.09) ** 2)), r = legR(y - KN[1]) + (SUMMER ? 0.006 : 0);
    return smax(Math.hypot(ax - cx, (z - cz) * 0.96) - r, Math.max(0.058 - y, y - 0.98), 0.012);
  };
  const seat: Sdf = (x, y, z) => smin(ellipsoid(x, y - 0.905, z + 0.012, 0.172, 0.125, 0.134), ellipsoid(Math.abs(x) - 0.076, y - 0.856, z + 0.062, 0.092, 0.100, 0.092), 0.05);
  const trouserFold = (x: number, y: number, z: number) => {
    const s = x > 0 ? 1.3 : 6.4, stack = Math.exp(-(((y - 0.115) / 0.055) ** 2)), knee = Math.exp(-(((y - 0.5) / 0.085) ** 2)), top = Math.exp(-(((y - 0.8) / 0.09) ** 2));
    const ring = noise3(x * 5 + s, y * 19 + z * 7 * Math.sign(x), z * 5), diag = noise3(x * 7 + s, y * 9 - z * 8, z * 7), long = noise3(x * 12 + s, y * 2.5, z * 12);
    return -((0.002 + 0.012 * stack + 0.009 * knee) * (1 - swell(ring)) + (0.003 + 0.008 * top) * (1 - swell(diag)) + 0.0045 * (1 - swell(long)));
  };
  const trousers: Sdf = (x, y, z) => {
    let d = leg(x, y, z); if (y > 0.7) d = smin(d, seat(x, y, z), 0.045);
    d = smax(d, y - 0.985, 0.03);
    // Stays inside the jacket.
    if (y > 0.7) d = smax(d, trunk(x, y, z) + 0.013 - 0.6 * Math.max(0, 0.865 - y), 0.01); return d > 0.06 ? d - 0.012 : d - trouserFold(x, y, z);
  };
  const legSkin = (x: number, y: number, z: number): Weights => {
    const S = x > 0 ? 'Left' : 'Right';
    if (y < 0.68) return y < 0.13 ? [[`${S}Leg`, 0.75], [`${S}Foot`, 0.25]] : hinge(KN[1] - y, 0.1, `${S}UpLeg`, `${S}LegHalf`, `${S}Leg`);
    // The crease is high at the front of the hip; the seat stays with the pelvis.
    const h = hinge(0.89 - y + z * 0.6, 0.12, 'Hips', `${S}UpLegHalf`, `${S}UpLeg`), centre = (1 - smoothstep(0.0, 0.055, Math.abs(x))) * smoothstep(0.76, 0.84, y);
    return [...h.map(([n, k]) => [n, k * (1 - centre)] as [BoneName, number]), ['Hips', centre]];
  };

  // ---- Head ----
  const HC = [0, 1.688, 0.006];
  const shellOuter: Sdf = (x, y, z) => {
    const b = z < 0 ? 1 + 0.10 * smoothstep(0, -0.16, z) * smoothstep(-0.09, 0.04, y - HC[1]) : 1; // drawn out slightly at the back
    return ellipsoid(x, y - HC[1], (z - HC[2]) / b, 0.124, 0.139, 0.152);
  };
  const brim = (x: number, z: number) => 1.612 + 0.012 * smoothstep(0.0, -0.13, z) + 0.022 * smoothstep(0.0, 0.05, z);
  const slots: [number, number, number, number][] = [[0, 0.012, 0.075, 1], [0.047, 0.0115, 0.07, 1], [-0.047, 0.0115, 0.07, 1]];
  /** Round holes of a skate helmet: directions out from the middle of the head. */
  const holes = [[0.36, 0.86, 0.42], [0.42, 0.90, -0.10], [0.40, 0.72, -0.62], [0.36, 0.30, -0.90], [0.88, 0.55, 0.10], [0.80, 0.42, -0.48]].map((d) => new THREE.Vector3(...d).normalize().multiplyScalar(0.24));
  const shell: Sdf = (x, y, z) => {
    let d = shellOuter(x, y, z); if (d > 0.05) return d;
    d = smax(d, -(d + 0.017), 0.006);
    d = smax(d, brim(x, z) - y, 0.014);
    const px = Math.abs(x), front = smax(0.052 - z, y - (1.722 - px * 0.05), 0.03); // face opening
    d = smax(d, -front, 0.012);
    if (SUMMER) for (const q of holes) d = smax(d, -limb(Math.abs(x), y, z, [q.x * 0.35, HC[1] + q.y * 0.35, HC[2] + q.z * 0.35], [q.x, HC[1] + q.y, HC[2] + q.z], 0.0135, 0.0145), 0.006);
    else for (const [cx, w, l] of slots) {
      // Long slots over the crown, and shorter ones at the back where the camera sees them.
      d = smax(d, -Math.max(roundBox(x - cx * 1.05, 0, z - 0.025, w, 1, l, w * 0.9), 1.75 - y), 0.007);
      d = smax(d, -Math.max(roundBox(x - cx * (1.15 + (y - 1.69) * 7), y - 1.70 - (cx ? 0 : 0.01), 0, w * 0.86, cx ? 0.045 : 0.052, 1, w * 0.8), z + 0.055), 0.006);
    }
    d = smax(d, -Math.max(roundBox(x, y - 1.637, 0, 0.034, 0.006, 1, 0.006), z + 0.07), 0.005); // adjuster slot
    // A pressed line round the shell above the ears.
    return d + 0.0025 * Math.exp(-(((y - 1.648 - z * 0.12) / 0.004) ** 2));
  };
  const liner: Sdf = (x, y, z) => {
    let d = smax(ellipsoid(x, y - HC[1], z - HC[2], 0.108, 0.124, 0.134), 1.60 - y, 0.02);
    d = smin(d, ellipsoid(x, y - 1.615, z - 0.035, 0.072, 0.075, 0.084), 0.03);           // covered jaw
    if (SUMMER) d = smin(d, ellipsoid(x, y - 1.578, z - 0.082, 0.034, 0.026, 0.034), 0.03); // chin
    return smin(d, limb(x, y, z, [0, 1.45, -0.02], [0, 1.6, 0.0], SUMMER ? 0.058 : 0.068, SUMMER ? 0.056 : 0.062), 0.03);     // neck, or neck warmer
  };
  const visor: Sdf = (x, y, z) => {
    const o = ellipsoid(x, y - HC[1], z - HC[2] - 0.004, 0.1205, 0.137, 0.156);
    return smax(smax(o, 0.035 - z, 0.006), smax(1.607 + Math.abs(x) * 0.12 - y, y - 1.74, 0.01), 0.01);
  };
  const face: Sdf = (x, y, z) => {
    let d = smax(ellipsoid(x, y - HC[1], z - HC[2], 0.112, 0.137, 0.138), Math.max(0.02 - z, 1.58 - y, y - 1.745), 0.01);
    return smin(d, limb(x, y, z, [0, 1.672, 0.136], [0, 1.636, 0.152], 0.010, 0.0145), 0.014); // nose
  };
  /** Wrap-round sunglasses, arms running back under the helmet. */
  const shades: Sdf = (x, y, z) => { const o = ellipsoid(x, y - HC[1], z - HC[2] - 0.004, 0.1195, 0.15, 0.146), drop = 0.012 * Math.exp(-((x / 0.014) ** 2)); return smax(smax(o, -(o + 0.012), 0.003), Math.max(0.028 - z, Math.abs(y - 1.676) - (z > 0.075 ? 0.021 : 0.008) + drop), 0.005); };
  /** Eyes, brows and mouth, lying on the face. */
  const eyeAt = (x: number, y: number) => Math.hypot((Math.abs(x) - 0.038) / 0.0185, (y - 1.672) / 0.0145) - 1, browAt = (x: number, y: number) => Math.max(Math.abs(y - 1.7 + (Math.abs(x) - 0.04) ** 2 * 6 - (0.04 - Math.abs(x)) * -0.10) - 0.0032, Math.abs(Math.abs(x) - 0.039) - 0.021), mouthAt = (x: number, y: number) => Math.max(Math.abs(y - 1.607) - 0.0026, Math.abs(x) - 0.013);
  const features: Sdf = (x, y, z) => { const o = ellipsoid(x, y - HC[1], z - HC[2], 0.112, 0.137, 0.138), flatD = Math.min(eyeAt(x, y) * 0.0145, browAt(x, y), mouthAt(x, y)); return Math.max(Math.abs(o - 0.001) - 0.0026, flatD, 0.04 - z); };
  const ear: Sdf = (x, y, z) => ellipsoid(Math.abs(x) - 0.112, y - 1.668, z + 0.004, 0.013, 0.031, 0.021);

  // ---- Hair: short and layered, with a ragged fringe, tapering to the nape ----
  const locks: [number[], number[], number, number][] = [];
  { const ring = (n: number, from: number, to: number, y0: number, r0: number, y1: number, r1: number, fat: number, seed: number) => { for (let i = 0; i < n; i++) { const a = from + (to - from) * (i + 0.5) / n, k = noise3(i * 1.7, seed, 3), b = a + 0.16 * noise3(i * 2.3, seed, 9); locks.push([[Math.sin(a) * r0 * 0.80, y0, HC[2] - Math.cos(a) * r0], [Math.sin(b) * (r1 + 0.008 * k) * 0.84, y1 + 0.014 * k, HC[2] - Math.cos(b) * (r1 + 0.008 * k)], fat, 0.0035]); } }; // angle 0 is straight back
    ring(11, -1.75, 1.75, 1.770, 0.096, 1.672, 0.139, 0.029, 1); ring(10, -1.35, 1.35, 1.705, 0.110, 1.624, 0.124, 0.026, 5); ring(8, -1.0, 1.0, 1.655, 0.100, 1.562, 0.084, 0.022, 8); // three layers down the back
    for (const s of [-1, 1]) locks.push([[s * 0.108, 1.735, 0.045], [s * 0.113, 1.622, 0.050], 0.022, 0.003], [[s * 0.108, 1.75, 0.02], [s * 0.115, 1.650, 0.012], 0.024, 0.004], [[s * 0.096, 1.765, 0.066], [s * 0.107, 1.655, 0.080], 0.024, 0.003]); // in front of the ears
    [[-0.094, 1.676], [-0.070, 1.682], [-0.044, 1.688], [-0.018, 1.676], [0.010, 1.690], [0.036, 1.680], [0.062, 1.686], [0.088, 1.674]].forEach(([x, y], i) => locks.push([[x * 0.6 + 0.010, 1.790, 0.082], [x, y, 0.150 - x * x * 5.5], 0.026 + (i % 2) * 0.003, 0.003])); // fringe
    locks.push([[0.012, 1.81, -0.04], [0.045, 1.856, -0.062], 0.012, 0.002], [[-0.01, 1.81, -0.05], [-0.022, 1.850, -0.088], 0.012, 0.002]); } // a tuft that never lies flat
  const hair: Sdf = (x, y, z) => {
    let d = ellipsoid(x, y - HC[1] - 0.006, z - HC[2] + 0.006, 0.117, 0.139, 0.143); if (d > 0.07) return d - 0.02;
    d = smax(d, Math.max(z < 0.055 ? 1.632 - 0.042 * smoothstep(-0.03, -0.09, z) - y : -1, Math.min(z - 0.055, 1.738 - y)), 0.02);
    for (const [a, b, r0, r1] of locks) d = smin(d, limb(x, y, z, a as [number, number, number], b as [number, number, number], r0, r1), 0.009);
    const round = Math.atan2(x, -(z - HC[2])); return d + 0.0022 * Math.sin(round * 26 + noise3(x * 14, y * 14, z * 14) * 5) * smoothstep(1.83, 1.77, y);
  };
  const headSkin = (): Weights => [['Head', 1]];

  // ---- Gloves ----
  const hand = A('LeftHand'), U = new THREE.Vector3(...u), P = new THREE.Vector3(-Math.sin(0.72), -Math.cos(0.72), 0); // along the fingers, out of the palm
  const toHand = (x: number, y: number, z: number) => { const ax = Math.abs(x) - hand[0], by = y - hand[1], cz = z - hand[2]; return [ax * U.x + by * U.y, ax * P.x + by * P.y, cz] as const; };
  const fingers = [-0.033, -0.011, 0.012, 0.034].map((z, i) => [z, [0.083, 0.095, 0.1, 0.088][i]] as const);
  const glove: Sdf = (x, y, z) => {
    const [a, p, s] = toHand(x, y, z); // a: towards the fingertips, p: out of the palm, s: towards the thumb
    let d = roundBox(a - 0.045, p, s, 0.05, 0.021, 0.047, 0.019);
    d = smin(d, limb(a, p, s, [-0.045, 0, 0], [0.01, 0, 0], SCHOOL ? 0.028 : SUMMER ? 0.036 : 0.044, SCHOOL ? 0.029 : SUMMER ? 0.033 : 0.035), 0.02);              // gauntlet over the cuff
    d = Math.max(d, -0.04 - a);
    let f = 1; for (const [fz, l] of fingers) {
      f = Math.min(f, limb(a, p, s, [0.086, -0.001, fz], [0.086 + l * 0.48, 0.006, fz * 1.12], 0.0125, 0.012));
      f = Math.min(f, limb(a, p, s, [0.086 + l * 0.48, 0.006, fz * 1.12], [0.086 + l * 0.88, 0.026, fz * 1.12], 0.012, 0.0105));
    }
    d = smin(d, f, 0.01);
    d = smin(d, smin(limb(a, p, s, [0.012, 0.008, 0.034], [0.05, 0.018, 0.066], 0.017, 0.0145), limb(a, p, s, [0.05, 0.018, 0.066], [0.083, 0.024, 0.07], 0.0145, 0.0115), 0.006), 0.014);
    if (SCHOOL) return d; // a bare hand
    d += 0.003 * Math.exp(-(((a + 0.004) / 0.005) ** 2));                                     // wrist strap edges
    return d + 0.003 * Math.exp(-(((a - 0.018) / 0.005) ** 2));
  };
  const puck: Sdf = (x, y, z) => { const [a, p, s] = toHand(x, y, z); return smax(Math.hypot(a - PUCK_ALONG, s) - 0.036, Math.abs(p - 0.0265) - 0.0105, 0.006); };
  const gloveSkin = (x: number, y: number, z: number): Weights => {
    const S = x > 0 ? 'Left' : 'Right', [a, , s] = toHand(x, y, z), f = s > 0.05 ? 0 : smoothstep(0.07, 0.11, a);
    const w = smoothstep(-0.03, 0.0, a); return [[`${S}ForeArm`, (1 - w)], [`${S}Hand`, w * (1 - f)], [`${S}HandMiddle1`, w * f]];
  };

  // ---- Shoes ----
  const fx = j.LeftFoot.x;
  const outline = curve([[-0.09, 0.024], [-0.075, 0.034], [-0.03, 0.036], [0.03, 0.038], [0.1, 0.050], [0.155, 0.045], [0.19, 0.026]]);
  const lx = (x: number, z: number) => Math.abs(x) - fx - 0.006 * smoothstep(0, 0.12, z);
  const plan = (x: number, z: number, g: number) => smax(Math.abs(lx(x, z)) - outline(z) - g, Math.abs(z - 0.05) - 0.140 - g, 0.03);
  const sole: Sdf = (x, y, z) => smax(plan(x, z, 0.005), Math.abs(y - 0.0145) - 0.0145, 0.007);
  const upper: Sdf = (x, y, z) => {
    const top = curve([[-0.08, 0.108], [-0.03, 0.118], [0.03, 0.1], [0.08, 0.07], [0.14, 0.055], [0.19, 0.044]])(z);
    let d = smax(plan(x, z, -0.001 - Math.max(0, y - 0.04) * 0.18), smax(0.012 - y, y - top, 0.03), 0.03);
    const l = lx(x, z); d = smin(d, ellipsoid(l, y - 0.098, z - 0.028, 0.023, 0.02, 0.04), 0.012); // tongue
    for (let i = 0; i < 4; i++) d = smin(d, limb(l, y, z, [-0.022, 0.093 - i * 0.0085, 0.04 + i * 0.017], [0.022, 0.093 - i * 0.0085, 0.04 + i * 0.017], 0.0042, 0.0042), 0.004); // laces
    return d + 0.0025 * Math.exp(-(((z - 0.118 + l * l * 6) / 0.004) ** 2));                          // toe cap
  };
  const shoeSkin = (x: number, _y: number, z: number): Weights => { const S = x > 0 ? 'Left' : 'Right', t = smoothstep(0.08, 0.115, z); return [[`${S}Foot`, 1 - t], [`${S}ToeBase`, t]]; };

  const both = (b: Box): [Box, Box] => [b, { min: [-b.max[0], b.min[1], b.min[2]], max: [-b.min[0], b.max[1], b.max[2]] }];
  const pair = (name: string, sdf: Sdf, box: Box, h: number, skin: Part['skin'], paint: Part['paint']): Part[] => both(box).map((b, i) => ({ name: name + i, sdf, box: b, h, skin, paint }));
  const flat = (c: number[], rough: number) => (): [number, number, number, number] => [c[0], c[1], c[2], rough];
  const bare = (): Part[] => [
    ...pair('arm', arm, { min: [0.17, 0.98, -0.1], max: [0.66, 1.5, 0.1] }, 0.0165, armSkin, flat(SKIN, 0.6)),
    { name: 'watch', sdf: watch, box: { min: [0.42, 0.95, -0.08], max: [0.66, 1.18, 0.08] }, h: 0.0075, skin: armSkin, paint: (_x, _y, z) => (z > 0.018 ? [0.42, 0.45, 0.48, 0.3] : [NAVY[0], NAVY[1], NAVY[2], 0.6]) },
    { name: 'face', sdf: face, box: { min: [-0.13, 1.56, 0.0], max: [0.13, 1.76, 0.18] }, h: 0.0115, skin: headSkin, paint: flat(SKIN, 0.6) },
    ...pair('ear', ear, { min: [0.09, 1.62, -0.04], max: [0.14, 1.72, 0.035] }, 0.008, headSkin, flat(SKIN, 0.6)),
    { name: 'features', sdf: features, box: { min: [-0.075, 1.595, 0.08], max: [0.075, 1.715, 0.16] }, h: 0.0036, skin: headSkin, paint: (x, y) => { const ex = Math.abs(x) - 0.037, ey = y - 1.671; return eyeAt(x, y) > 0.25 ? (y < 1.63 ? [0.22, 0.07, 0.05, 0.7] : [BROWN[0] * 0.6, BROWN[1] * 0.6, BROWN[2] * 0.6, 0.7]) : ey > 0.0095 || eyeAt(x, y) > 0.05 ? [0.012, 0.010, 0.014, 0.6] : Math.hypot(ex + 0.004, ey - 0.0055) < 0.0036 ? [0.85, 0.87, 0.9, 0.4] : Math.hypot(ex, ey * 0.85) < 0.0095 ? [0.025, 0.045, 0.14, 0.4] : [0.78, 0.79, 0.82, 0.5]; } },
    { name: 'hair', sdf: hair, box: { min: [-0.165, 1.545, -0.185], max: [0.165, 1.88, 0.175] }, h: 0.0085, skin: (_x, y, z) => { const t = z < 0 ? smoothstep(1.55, 1.61, y) : 1; return [['Neck', (1 - t) * 0.5], ['Head', 0.5 + t * 0.5]]; }, paint: flat(BROWN, 0.5) },
    { name: 'lapel', sdf: lapel, box: { min: [-0.16, 1.39, -0.16], max: [0.16, 1.55, 0.16] }, h: 0.0072, skin: (_x, y) => { const n = smoothstep(1.46, 1.53, y) * 0.55; return [['Spine2', 1 - n], ['Neck', n]]; }, paint: flat(JACKET, 0.82) },
  ];
  const summer: Part[] = !SUMMER ? [] : SCHOOL ? bare() : [
    ...pair('arm', arm, { min: [0.17, 0.98, -0.1], max: [0.66, 1.5, 0.1] }, 0.0165, armSkin, flat(SKIN, 0.6)),
    { name: 'pack', sdf: pack, box: { min: [-0.22, 0.88, -0.25], max: [0.22, 1.01, 0.18] }, h: 0.0145, skin: spine, paint: (x, y, z) => (z > -0.165 ? [0.02, 0.02, 0.025, 0.8] : Math.abs(y - 0.962) < 0.005 && Math.abs(x - 0.03) < 0.075 ? [0.5, 0.5, 0.5, 0.5] : [PACK[0], PACK[1], PACK[2], 0.82]) },
    { name: 'face', sdf: face, box: { min: [-0.13, 1.56, 0.0], max: [0.13, 1.76, 0.18] }, h: 0.013, skin: headSkin, paint: flat(SKIN, 0.6) },
    { name: 'shades', sdf: shades, box: { min: [-0.13, 1.64, 0.02], max: [0.13, 1.71, 0.17] }, h: 0.0085, skin: headSkin, paint: (_x, y, z) => (z > 0.085 && Math.abs(y - 1.674) < 0.0135 ? [LENS[0], LENS[1], LENS[2], 0.12] : [LIME[0], LIME[1], LIME[2], 0.4]) },
  ];
  return [
    { name: 'jacket', sdf: jacket, box: { min: [-0.68, 0.805, -0.22], max: [0.68, 1.57, 0.2] }, h: 0.0147, skin: jacketSkin,
      paint: (x, y, z, n) => {
        const s = sleeve(x, y, z), t = torso(x, y, z), w = clamp(0.5 + (t - s) / 0.05, 0, 1), fold = Math.min(1, -(sleeveFold(x, y, z) * w + torsoFold(x, y, z) * (1 - w)) / 0.011);
        const at = armLine(x || 1)(x, y, z), band = (1 - w) * (1 - smoothstep(0.882, 0.888, y)) + w * (SUMMER ? 0 : smoothstep(0.516, 0.522, at));
        if (SCHOOL && w < 0.4 && y < 0.914) return y < 0.868 ? [...mix3(TROUSERS, TROUSERS, 0), 0.9] : z > 0.09 && Math.abs(x) < 0.024 ? [0.34, 0.33, 0.31, 0.35] : [BELT[0], BELT[1], BELT[2], 0.55];
        if (SCHOOL && z > 0.02 && y > 1.375 && Math.abs(x) < (y - 1.375) * 0.42) return y < 1.425 ? [NAVY[0], NAVY[1], NAVY[2], 0.85] : [SKIN[0], SKIN[1], SKIN[2], 0.6]; // open at the neck
        const yoke = 0.10 * (1 - w) * (z < 0 ? 1 : 0) * smoothstep(1.34, 1.352, y - Math.abs(x) * 0.12);
        const col = mix3(mix3(JACKET, JACKET_DARK, clamp(fold, 0, 1) * 0.5 + yoke), JACKET_DARK, clamp(band, 0, 1) * 0.85);
        if (SCHOOL && z < 0 && w < 0.5) { const seam = 0.75 * Math.exp(-(((y - 1.345 - Math.abs(x) * 0.12) / 0.008) ** 2)); for (let i = 0; i < 3; i++) col[i] += (JACKET_DARK[i] * 0.7 - col[i]) * seam; }
        return (SUMMER && at > END - 0.006 && s > t - 0.4 && Math.abs(x) > 0.2 && arm(x, y, z) < 0.022) || (dome(x, y, z) < 0.006 && y < 0.99) ? [LINING[0], LINING[1], LINING[2], 0.95] : [...col, 0.82];
      } },
    { name: 'trousers', sdf: trousers, box: { min: [-0.27, 0.04, -0.17], max: [0.27, 1.02, 0.16] }, h: 0.0158, skin: legSkin,
      paint: (x, y, z) => { const f = clamp(-trouserFold(x, y, z) / 0.012, 0, 1), side = Math.exp(-(((z - 0.004) / 0.006) ** 2)) * (Math.abs(x) > 0.12 ? 1 : 0); return [...mix3(TROUSERS, TROUSERS_DARK, f * 0.75 + side * 0.4), 0.9]; } },
    ...(SCHOOL ? [] : [{ name: 'shell', sdf: shell, box: { min: [-0.15, 1.58, -0.19], max: [0.15, 1.85, 0.19] }, h: 0.0092, skin: headSkin, paint: (x, y, z) => (shellOuter(x, y, z) < -0.0125 ? [...mix3(BLACK, BLACK, 0), 0.9] : [SHELL[0], SHELL[1], SHELL[2], 0.34]) } as Part]),
    { name: 'liner', sdf: liner, box: { min: [-0.13, 1.42, -0.15], max: [0.13, 1.83, 0.16] }, h: 0.018, skin: (_x, y) => { const t = smoothstep(1.5, 1.59, y); return [['Neck', 1 - t], ['Head', t]]; }, paint: SCHOOL ? flat(SKIN, 0.6) : SUMMER ? (_x, y, z) => (y < 1.632 - Math.max(0, -z) * 0.25 ? (y > 1.585 && z < -0.02 ? [HAIR[0], HAIR[1], HAIR[2], 0.7] : [SKIN[0], SKIN[1], SKIN[2], 0.6]) : [BLACK[0], BLACK[1], BLACK[2], 0.92]) : flat(BLACK, 0.92) },
    ...(SUMMER ? summer : [{ name: 'visor', sdf: visor, box: { min: [-0.14, 1.59, 0.02], max: [0.14, 1.75, 0.18] }, h: 0.0115, skin: headSkin, paint: flat([0.02, 0.021, 0.026], 0.12) } as Part]),
    ...pair('glove', glove, { min: [0.51, 0.87, -0.09], max: [0.76, 1.13, 0.08] }, 0.0102, gloveSkin, SCHOOL ? flat(SKIN, 0.6) : (x, y, z) => { const [a, p] = toHand(x, y, z); return a > 0.0 && a < 0.016 ? [...(SUMMER ? [0.03, 0.03, 0.033] : [0.55, 0.25, 0.02]), 0.7] as [number, number, number, number] : SUMMER && a > 0.146 ? [0.62, 0.42, 0.04, 0.7] : [...mix3([0.02, 0.02, 0.022], [0.075, 0.072, 0.07], p < -0.012 && a > 0.02 && a < 0.09 ? 1 : 0), 0.75]; }),
    ...(SCHOOL ? [] : pair('puck', puck, { min: [0.5, 0.87, -0.09], max: [0.72, 1.13, 0.06] }, 0.011, (x) => [[x > 0 ? 'LeftHand' : 'RightHand', 1]], flat([0.72, 0.70, 0.64], 0.55))),
    ...pair('sole', sole, { min: [0.06, -0.012, -0.12], max: [0.21, 0.045, 0.22] }, 0.0115, shoeSkin, (_x, y) => (y < 0.004 ? SCHOOL ? [0.45, 0.45, 0.46, 0.8] : [0.2, 0.11, 0.05, 0.8] : SCHOOL ? [0.70, 0.70, 0.71, 0.7] : [0.62, 0.59, 0.52, 0.7])),
    ...pair('upper', upper, { min: [0.06, 0, -0.12], max: [0.21, 0.15, 0.22] }, 0.0105, shoeSkin, (x, y, z) => { const l = lx(x, z); if (SCHOOL) return [...(Math.abs(l) < 0.024 && z > 0.03 && z < 0.105 && y > 0.07 ? [0.74, 0.74, 0.76] : z > 0.112 && z < 0.122 ? [0.40, 0.42, 0.48] : [0.66, 0.67, 0.70]), 0.7] as [number, number, number, number]; return (Math.abs(l) < 0.024 && z > 0.03 && z < 0.105 && y > 0.07 ? [...(SUMMER ? WHITE : [0.5, 0.47, 0.4]), 0.8] : SUMMER ? [...((z > 0.13 || (z > -0.02 && z < 0.03 && y > 0.03)) ? WHITE : GREEN), 0.8] : [0.42, 0.17, 0.03, 0.85]) as [number, number, number, number]; }),
  ];
}

/** Puck centre along the hand, and the height of its sliding face out of the palm. */
export const PUCK_ALONG = 0.047, PUCK_FACE = 0.037;

export function buildFigure(j: Joints = defaultJoints()): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], toon: number[] = [], rough: number[] = [], si: number[] = [], sw: number[] = [], index: number[] = [], runs: [string, number, number][] = [];
  const id = Object.fromEntries(ALL.map((n, i) => [n, i])) as Record<BoneName, number>;
  for (const part of parts(j)) {
    const s = surface(part.sdf, part.box, part.h), base = pos.length / 3;
    for (let i = 0; i < s.position.length; i += 3) {
      const [x, y, z] = [s.position[i], s.position[i + 1], s.position[i + 2]], n = [s.normal[i], s.normal[i + 1], s.normal[i + 2]];
      const c = part.paint(x, y, z, n); pos.push(x, y, z); nor.push(...n); col.push(c[0], c[1], c[2]); toon.push(...flatPaint(part.name, c).slice(0, 3)); rough.push(c[3]);
      const sum = new Map<number, number>(); for (const [b, w] of part.skin(x, y, z)) if (w > 1e-3) sum.set(id[b], (sum.get(id[b]) ?? 0) + w);
      const top = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4), t = top.reduce((a, b) => a + b[1], 0);
      for (let k = 0; k < 4; k++) { si.push(top[k]?.[0] ?? 0); sw.push((top[k]?.[1] ?? 0) / t); }
    }
    for (const i of s.index) index.push(i + base);
    runs.push([part.name, base, pos.length / 3]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('paint', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('rough', new THREE.Float32BufferAttribute(rough, 1));
  g.setAttribute('toon', new THREE.Float32BufferAttribute(toon, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.setIndex(index); g.userData.parts = runs; return g;
}

/** The other racer: the same body in other colours. [part, colours to look for (light, dark), what they become, in the drawn looks]. */
type Dye = [string, number[], number[], number[], number[], number[]];
const DYES: Dye[] = SCHOOL ? [['jacket', JACKET, JACKET_DARK, [0.040, 0.052, 0.105], [0.015, 0.020, 0.045], [0.055, 0.075, 0.170]], ['trousers', TROUSERS, TROUSERS_DARK, [0.165, 0.160, 0.155], [0.075, 0.073, 0.072], [0.30, 0.29, 0.29]]]
  : SUMMER ? [['jacket', JACKET, JACKET_DARK, [0.52, 0.29, 0.025], [0.26, 0.13, 0.010], [0.86, 0.50, 0.040]], ['shell', SHELL, SHELL, [0.035, 0.24, 0.29], [0.035, 0.24, 0.29], [0.03, 0.42, 0.50]], ['trousers', TROUSERS, TROUSERS_DARK, [0.040, 0.060, 0.105], [0.016, 0.024, 0.045], [0.09, 0.14, 0.26]]]
  : [['jacket', JACKET, JACKET_DARK, [0.050, 0.235, 0.255], [0.018, 0.088, 0.100], [0.05, 0.42, 0.46]], ['shell', SHELL, SHELL, [0.66, 0.68, 0.70], [0.66, 0.68, 0.70], [0.92, 0.93, 0.95]]];
export function rivalFigure(from: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(from.attributes)) g.setAttribute(k, k === 'paint' || k === 'toon' ? a.clone() : a); g.setIndex(from.index);
  const paint = g.attributes.paint, toon = g.attributes.toon;
  for (const [part, light, dark, to, toDark, flat] of DYES) for (const [name, a, b] of from.userData.parts as [string, number, number][]) if (name === part) for (let i = a; i < b; i++) {
    const c = [paint.getX(i), paint.getY(i), paint.getZ(i)], way = light.map((v, k) => v - dark[k]), long = way.reduce((s, v) => s + v * v, 0), t = long ? clamp(c.reduce((s, v, k) => s + (v - dark[k]) * way[k], 0) / long, 0, 1.2) : 1;
    if (Math.hypot(...c.map((v, k) => v - dark[k] - way[k] * t)) > 0.03) continue; // skin, lining, belt and seams stay
    paint.setXYZ(i, ...(to.map((v, k) => toDark[k] + (v - toDark[k]) * t) as [number, number, number])); toon.setXYZ(i, flat[0], flat[1], flat[2]);
  }
  return g;
}

/** View-space normal of a surface raised by `h` metres, worked out from neighbouring pixels. */
function raised(h: N): N {
  const n: N = normalView, x: N = (positionView as N).dFdx(), y: N = (positionView as N).dFdy(), a: N = y.cross(n), b: N = n.cross(x), det: N = x.dot(a);
  return det.abs().mul(n).sub(a.mul(h.dFdx()).add(b.mul(h.dFdy())).mul(det.sign())).normalize();
}

/** One material for everything painted per vertex: colour and roughness come with the mesh. */
/** `glow`: strength of the cartoon's rim light. Low for big flat panels, which would light up whole. */
export function paintedMaterial(glow?: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial(), paint: N = attribute('paint', 'vec3'), rough: N = attribute('rough', 'float');
  // Broad, soft wear so large areas are not one flat colour. Locked to the cloth, too coarse to shimmer.
  const wear: N = mx_noise_float((positionGeometry as N).mul(vec3(14, 9, 14)));
  // Cloth: a scanned weave, and folds that hang down the body. Hard parts (helmet, board, wheels) are smoother and get neither.
  const p: N = positionGeometry, cloth: N = ramp(0.72, 0.84, rough), weave = scanAll('cloth', (normalGeometry as N).normalize(), 0.16, p);
  const warp = mx_noise_float(p.mul(vec3(7, 5, 7))), fold: N = mx_noise_float(p.mul(vec3(9, 5.5, 9)).add(warp.mul(0.6))).abs().oneMinus(), crease: N = mx_noise_float(p.mul(vec3(19, 13, 19)).add(warp.mul(0.5))).abs().oneMinus();
  const depth: N = fold.mul(fold).mul(0.012).add(crease.mul(crease).mul(0.003)).mul(cloth);
  m.normalNode = raised(depth);
  const pit = fold.mul(0.16).add(0.87); // folds hold a little shadow
  m.colorNode = paint.mul((float(1) as N).add(wear.mul(0.09).mul(rough))).mul(mix(vec3(1), weave.tone.mul(0.7).add(0.3).mul(pit), cloth));
  m.outputNode = mix(output as N, vec4(celShade(ramp(0.86, 0.97, fold), cloth, glow), 1), cartoon) as N;
  m.roughnessNode = rough; m.mrtNode = keepSharp; return m;
}
