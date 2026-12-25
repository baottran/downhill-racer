// The 86: a three-door hatch, white over black, built from curved panels. Points towards -z, wheels on the road at y = 0. Metres.
import * as THREE from 'three/webgpu';
import { positionGeometry, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { keepSharp } from '../render/pipeline.ts';
import { KIND, ribs } from './paint.ts';

type N = any;
type P3 = [number, number, number];
export const CAR_SIZE = { wide: 0.81, long: 2.05, wheel: 0.30, axle: 1.2, track: 0.70 };
/** Door lettering, badges and number plate. Fine for playing at home; set to false before putting the game online. */
export const LETTERING = true;
const WHITE = [0.80, 0.81, 0.80], BLACK = [0.020, 0.020, 0.024], TRIM = [0.010, 0.010, 0.012], GLASS = [0.022, 0.028, 0.040], CABIN = [0.05, 0.022, 0.022], AMBER = [0.85, 0.27, 0.02], RED = [0.50, 0.012, 0.015], CLEAR = [0.72, 0.72, 0.70], PLATE = [0.70, 0.71, 0.69], FOG = [0.95, 0.72, 0.03];
const RUBBER = [0.016, 0.016, 0.018], RIM = [0.115, 0.118, 0.128], DISC = [0.062, 0.060, 0.062], STEEL = [0.45, 0.46, 0.48], SILL = 0.185, TWO_TONE = 0.475, ARCH = 0.365;

/** Colour, roughness and kind, as `carPaint` expects them. */
function dress(g: THREE.BufferGeometry, c: number[], rough: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.position.count, fill = (v: number[]) => new THREE.Float32BufferAttribute(Array.from({ length: n * v.length }, (_, i) => v[i % v.length]), v.length);
  flat.deleteAttribute('uv'); flat.setAttribute('paint', fill(c)); flat.setAttribute('toon', fill(c[2] > 0.6 ? c.map((x) => x * 0.72) : c)); /* white paint stays below the glow */ flat.setAttribute('rough', fill([rough]));
  flat.setAttribute('kind', fill([c === GLASS ? KIND.glass : c === AMBER || c === RED || c === CLEAR || c === FOG ? KIND.lens : KIND.paint])); return flat;
}
/** A curved panel: `at(u, v)` for u and v from 0 to 1. Smooth inside, crisp where it meets the next one. Faces along `out`. */
function panel(nu: number, nv: number, at: (u: number, v: number) => P3, out: P3, c: number[], rough: number): THREE.BufferGeometry {
  const pos: number[] = [], ix: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pos.push(...at(i / nu, j / nv));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
  let facing = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) facing += n.getX(i) * out[0] + n.getY(i) * out[1] + n.getZ(i) * out[2];
  if (facing < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; g.setIndex(ix); g.computeVertexNormals(); }
  return dress(g, c, rough);
}
const quad = (a: P3, b: P3, c: P3, d: P3, out: P3, col: number[], rough = 0.35) => panel(1, 1, (u, v) => [0, 1, 2].map((k) => lerp(lerp(a[k], b[k], u), lerp(d[k], c[k], u), v)) as P3, out, col, rough);
const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: number[], rough = 0.4) => dress(new THREE.BoxGeometry(w, h, l).translate(x, y, z), c, rough);
/** Rounds off the edges of a box centred on zero by `r`. */
function soften(g: THREE.BoxGeometry, r: number): THREE.BufferGeometry {
  const { width, height, depth } = g.parameters, q = g.attributes.position, n = g.attributes.normal, half = [width / 2 - r, height / 2 - r, depth / 2 - r];
  for (let i = 0; i < q.count; i++) { const p = [q.getX(i), q.getY(i), q.getZ(i)], c = p.map((v, k) => clamp(v, -half[k], half[k])), d = new THREE.Vector3(p[0] - c[0], p[1] - c[1], p[2] - c[2]); if (d.lengthSq() < 1e-12) continue; d.normalize(); q.setXYZ(i, c[0] + d.x * r, c[1] + d.y * r, c[2] + d.z * r); n.setXYZ(i, d.x, d.y, d.z); }
  return g;
}
/** Straight lines through [z, value] points. */
const line = (pts: [number, number][]) => (z: number) => { let i = 1; while (i < pts.length - 1 && z > pts[i][0]) i++; const [a, b] = [pts[i - 1], pts[i]]; return lerp(a[1], b[1], clamp((z - a[0]) / (b[0] - a[0]), 0, 1)); };

/** A thin round bar between two points. */
const rod = (a: P3, b: P3, r: number, c: number[], rough = 0.5) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(); return dress(new THREE.CylinderGeometry(r, r, l, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...A.addScaledVector(d, l / 2).toArray()), c, rough); };
const L = 2.05, W = 0.81, { axle, wheel } = CAR_SIZE;
/** Top edge of the body side: a low nose, rising to the windscreen, then nearly level to the tail. */
const belt = line([[-L, 0.655], [-1.92, 0.70], [-1.3, 0.785], [-0.72, 0.845], [0.6, 0.875], [1.7, 0.90], [1.95, 0.885], [L, 0.86]]);
/** Half the body's width: pinched at both ends, and leaning in towards the belt and the sill. */
const half = (z: number, y: number) => W - 0.115 * clamp((-1.25 - z) / 0.8, 0, 1) ** 2 - 0.075 * clamp((z - 1.35) / 0.7, 0, 1) ** 2 - 0.045 * smoothstep(0.56, 0.9, y) - 0.03 * smoothstep(0.42, 0.18, y) - 0.030 * (1 - Math.sqrt(1 - clamp((Math.abs(z) - L + 0.07) / 0.07, 0, 1) ** 2)); // and rounded off at the corners
const arch = (z: number) => { let y = 0; for (const a of [-axle, axle]) { const d = Math.abs(z - a); if (d < ARCH) y = Math.max(y, wheel + Math.sqrt(ARCH * ARCH - d * d)); } return y; };
/** Share of the way along, with steps closing up towards whichever end is the nose or tail. */
const towards = (z0: number, z1: number, u: number) => lerp(z0, z1, Math.abs(z0) === L && Math.abs(z1) === L ? lerp(u, 0.5 - 0.5 * Math.cos(Math.PI * u), 0.75) : Math.abs(z0) === L ? u ** 1.7 : Math.abs(z1) === L ? 1 - (1 - u) ** 1.7 : u);
/** Cabin outline along the middle, and half its width at the roof. */
const ROOF = { y: 1.275, front: -0.05, back: 0.78, half: 0.555 }, COWL = -0.74, HATCH = 1.74;
const roofY = (z: number) => ROOF.y + 0.02 * (1 - ((z - 0.35) / 0.45) ** 2);
/** The cabin side at height share v (0 belt, 1 roof): where the front and back pillars stand, and how far out. */
const cabin = (z: number, v: number): P3 => { const y = lerp(belt(z) - 0.005, ROOF.y - 0.012, v); return [lerp(half(z, 0.86) - 0.045, ROOF.half + 0.012, v ** 1.15), y, z]; };
const pillarF = (v: number) => lerp(COWL, ROOF.front, v), pillarB = (v: number) => lerp(HATCH, ROOF.back, v);

export function carGeometry(): { body: THREE.BufferGeometry; wheel: THREE.BufferGeometry; heads: THREE.BufferGeometry; tails: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [], tails: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const out: P3 = [s, 0, 0], side = (z: number, y: number, off = 0): P3 => [s * (half(z, y) + off), y, z];
    /** A strip of body side between two heights. */
    const strip = (z0: number, z1: number, lo: (z: number) => number, hi: (z: number) => number, c: number[], rough: number, off = 0, nv = 5, nu = 132) => parts.push(panel(nu, nv, (u, v) => { const z = towards(z0, z1, u), a = lo(z); return side(z, lerp(a, Math.max(a, hi(z)), v), off); }, out, c, rough));
    strip(-L, L, (z) => Math.max(SILL, arch(z)), () => TWO_TONE, BLACK, 0.5); strip(-L, L, (z) => Math.max(TWO_TONE, arch(z)), belt, WHITE, 0.28);
    // Twin pinstripes, the join, door outline, handle.
    for (const [y0, y1] of [[0.500, 0.512], [0.524, 0.531]]) strip(-0.82, 0.82, () => y0, () => y1, BLACK, 0.5, 0.003, 1, 24);
    for (const [a, b] of [[-L, -axle - ARCH], [-axle + ARCH, axle - ARCH], [axle + ARCH, L]]) strip(a, b, () => TWO_TONE - 0.012, () => TWO_TONE + 0.004, TRIM, 0.6, 0.006, 1, 20);
    for (const z of [-0.60, 0.50]) strip(z, z + 0.009, () => 0.24, (q) => belt(q) - 0.005, TRIM, 0.7, 0.003, 6, 1);
    parts.push(box(s * (half(0.4, 0.74) + 0.002), 0.755, 0.40, 0.012, 0.046, 0.15, TRIM, 0.8), box(s * (half(0.4, 0.74) + 0.012), 0.763, 0.40, 0.012, 0.018, 0.125, BLACK, 0.3), dress(new THREE.CylinderGeometry(0.011, 0.011, 0.012, 10).rotateZ(Math.PI / 2).translate(s * (half(0.4, 0.70) + 0.004), 0.705, 0.42), STEEL, 0.25));
    // Side skirt, a crease along the shoulder, and on the left the fuel flap.
    parts.push(panel(20, 5, (u, v) => { const z = lerp(-axle + ARCH + 0.05, axle - ARCH - 0.05, u); return side(z, lerp(0.165, 0.265, v), 0.004 + 0.016 * Math.sin(v * Math.PI) ** 0.6); }, out, BLACK, 0.45));
    strip(-1.72, 1.86, (z) => belt(z) - 0.052, (z) => belt(z) - 0.046, TRIM, 0.6, 0.0025, 1, 60);
    if (s < 0) { for (const y of [0.655, 0.785]) strip(1.47, 1.615, () => y, () => y + 0.005, TRIM, 0.7, 0.003, 1, 4); for (const z of [1.47, 1.61]) strip(z, z + 0.005, () => 0.655, () => 0.79, TRIM, 0.7, 0.003, 2, 1); }
    // Rain gutters: thin black rails up the screen pillar, along the roof and down the hatch.
    const gutter = [0.04, 0.35, 0.7, 1].map((v): P3 => { const p = cabin(pillarF(v), v); return [s * (p[0] + 0.004), p[1] + 0.006, pillarF(v)]; }).concat([1, 0.7, 0.4, 0.1].map((v): P3 => { const p = cabin(pillarB(v), v); return [s * (p[0] + 0.004), p[1] + 0.006, pillarB(v)]; }));
    for (let i = 1; i < gutter.length; i++) parts.push(rod(gutter[i - 1], gutter[i], 0.0075, TRIM, 0.5));
    // Arches: a black lip standing proud, and the dark well behind it.
    for (const a of [-axle, axle]) {
      const round = (u: number): [number, number] => { const t = lerp(-0.32, Math.PI + 0.32, u); return [a - Math.cos(t), Math.sin(t)]; };
      parts.push(panel(28, 3, (u, v) => { const [c, n] = round(u), r = lerp(ARCH + 0.045, ARCH - 0.012, v), z = a + (c - a) * r, y = Math.max(SILL - 0.01, wheel + n * r); return side(z, y, 0.004 + 0.030 * Math.sin(Math.min(1, v * 1.4) * Math.PI / 2)); }, out, BLACK, 0.55));
      parts.push(panel(28, 1, (u, v) => { const [c, n] = round(u), z = a + (c - a) * (ARCH - 0.012), y = Math.max(SILL - 0.01, wheel + n * (ARCH - 0.012)); return [s * lerp(half(z, y) + 0.034, 0.42, v), y, z]; }, [0, -1, 0], TRIM, 1));
      if (a > 0) parts.push(box(s * 0.685, 0.205, a + ARCH + 0.035, 0.17, 0.15, 0.010, BLACK, 0.8));
    }
    // Cabin side: white pillars, then dark glass lying just outside them.
    parts.push(panel(24, 6, (u, v) => { const z = lerp(pillarF(v), pillarB(v), u), p = cabin(z, v); return [s * p[0], p[1], z]; }, out, WHITE, 0.28));
    const pane = (corners: [number, number][], off: number, c: number[], rough: number) => { // corners: [z, v] round the edge, bottom front first
      parts.push(panel(10, 6, (u, v) => { const z = lerp(lerp(corners[0][0], corners[1][0], u), lerp(corners[3][0], corners[2][0], u), v), h = lerp(lerp(corners[0][1], corners[1][1], u), lerp(corners[3][1], corners[2][1], u), v), p = cabin(z, h); return [s * (p[0] + off), p[1] + off * 0.3, z]; }, out, c, rough));
    };
    pane([[-0.66, 0.02], [0.50, 0.02], [0.44, 0.96], [-0.045, 0.96]], 0.004, TRIM, 0.6); pane([[-0.59, 0.07], [0.46, 0.07], [0.405, 0.90], [-0.055, 0.90]], 0.009, GLASS, 0.08);
    pane([[0.55, 0.05], [1.50, 0.16], [0.86, 0.93], [0.50, 0.93]], 0.004, TRIM, 0.6); pane([[0.60, 0.11], [1.38, 0.20], [0.84, 0.86], [0.55, 0.86]], 0.009, GLASS, 0.08);
    // Door mirrors, on the doors.
    parts.push(dress(soften(new THREE.BoxGeometry(0.175, 0.112, 0.085, 6, 5, 5), 0.030).translate(s * 0.862, 0.945, -0.475), BLACK, 0.35), box(s * 0.775, 0.90, -0.47, 0.05, 0.04, 0.05, BLACK, 0.45), quad([s * 0.79, 0.90, -0.431], [s * 0.935, 0.90, -0.431], [s * 0.935, 0.99, -0.431], [s * 0.79, 0.99, -0.431], [0, 0, 1], STEEL, 0.1));

    // Nose: corner lights, indicators, yellow fog lights, and the lights standing up out of the bonnet.
    const front = (z: number, y: number) => half(z, y);
    parts.push(box(s * 0.545, 0.585, -L - 0.012, 0.22, 0.062, 0.03, AMBER, 0.25), box(s * (front(-1.93, 0.585) + 0.001), 0.585, -1.935, 0.012, 0.055, 0.17, AMBER, 0.25), box(s * 0.44, 0.335, -L - 0.047, 0.17, 0.085, 0.03, TRIM), box(s * 0.44, 0.335, -L - 0.064, 0.145, 0.063, 0.012, FOG, 0.2));
    const lx = s * 0.50, lz = -1.79, lamp = soften(new THREE.BoxGeometry(0.33, 0.135, 0.19, 10, 6, 6), 0.022), q = lamp.attributes.position;
    for (let i = 0; i < q.count; i++) if (q.getY(i) > 0) q.setY(i, lerp(q.getY(i), -0.05, smoothstep(-0.02, 0.095, q.getZ(i)))); // slopes down to the back
    lamp.computeVertexNormals(); parts.push(dress(lamp.translate(lx, 0.79, lz), BLACK, 0.4), box(lx, 0.787, lz - 0.094, 0.285, 0.098, 0.008, STEEL, 0.15), box(lx, 0.787, lz - 0.0965, 0.255, 0.088, 0.006, TRIM, 0.8)); heads.push(new THREE.BoxGeometry(0.235, 0.080, 0.01).translate(lx, 0.787, lz - 0.099));

    // Tail: amber outside, red inside with a clear reversing light, in a black band.
    const tz = L + 0.014, tail = (x0: number, x1: number, y0: number, y1: number, c: number[]) => box(s * (x0 + x1) / 2, (y0 + y1) / 2, tz, x1 - x0, y1 - y0, 0.022, c, 0.18);
    parts.push(tail(0.578, 0.690, 0.615, 0.745, AMBER), tail(0.315, 0.568, 0.615, 0.655, CLEAR), tail(0.315, 0.568, 0.66, 0.745, RED)); tails.push(new THREE.BoxGeometry(0.235, 0.066, 0.01).translate(s * 0.4415, 0.7025, tz + 0.012));
    parts.push(tail(0.308, 0.697, 0.746, 0.753, STEEL), tail(0.308, 0.697, 0.606, 0.613, STEEL), box(s * 0.50, 0.30, L + 0.056, 0.13, 0.034, 0.012, RED, 0.2));
  }
  const up: P3 = [0, 1, 0], fore: P3 = [0, 0, -1], aft: P3 = [0, 0, 1], NO = 14;
  /** A surface lying across the car between its two sides, crowned a little in the middle. */
  const across = (z0: number, z1: number, y: (z: number) => number, wide: (z: number) => number, crown: number, c: number[], rough: number, dir: P3 = up, nu = 28) =>
    parts.push(panel(nu, NO, (u, v) => { const z = towards(z0, z1, u), k = v * 2 - 1; return [k * wide(z), y(z) + crown * (1 - k * k), z]; }, dir, c, rough));
  const edge = (z: number) => half(z, belt(z));
  // Bonnet: a black panel with raised sides between white wings, and its shut lines.
  across(-L, COWL, belt, edge, 0.012, WHITE, 0.28); across(-L + 0.02, COWL - 0.02, (z) => belt(z) + 0.004, (z) => Math.min(edge(z) - 0.03, 0.70), 0.030, BLACK, 0.32);
  for (const x of [-0.28, 0.28]) parts.push(panel(10, 1, (u, v) => { const z = lerp(-1.62, COWL - 0.06, u); return [x + (v - 0.5) * 0.02, belt(z) + 0.034 + 0.004 * (1 - Math.abs(v * 2 - 1)), z]; }, up, TRIM, 0.6));
  // Windscreen, roof, hatch glass, tail deck.
  const slope = (z0: number, y0: number, z1: number, y1: number, w0: number, w1: number, crown: number, c: number[], rough: number, off = 0, dir: P3 = up, crown1 = crown) =>
    parts.push(panel(8, NO, (u, v) => { const k = v * 2 - 1; return [k * lerp(w0, w1, u), lerp(y0, y1, u) + lerp(crown, crown1, u * u) * (1 - k * k) + off, lerp(z0, z1, u)]; }, dir, c, rough));
  const cowl = belt(COWL) + 0.004, sill = belt(HATCH), wc = half(COWL, 0.86) - 0.045, wh = half(HATCH, 0.86) - 0.045, top = ROOF.y - 0.012;
  slope(COWL, cowl, ROOF.front, top, wc, ROOF.half + 0.012, 0.02, WHITE, 0.28); slope(COWL + 0.01, cowl, ROOF.front - 0.03, top - 0.012, wc - 0.035, ROOF.half - 0.02, 0.022, TRIM, 0.5, 0.004); slope(COWL + 0.06, cowl + 0.032, ROOF.front - 0.05, top - 0.026, wc - 0.075, ROOF.half - 0.045, 0.022, GLASS, 0.06, 0.010);
  across(ROOF.front, ROOF.back, () => top, () => ROOF.half + 0.012, 0.028, WHITE, 0.28);
  slope(ROOF.back, top, HATCH, sill, ROOF.half + 0.012, wh, 0.028, WHITE, 0.28, 0, up, 0.012); slope(ROOF.back + 0.05, top - 0.018, HATCH - 0.10, sill + 0.036, ROOF.half - 0.045, wh - 0.10, 0.028, TRIM, 0.5, 0.012); slope(ROOF.back + 0.075, top - 0.028, HATCH - 0.135, sill + 0.049, ROOF.half - 0.07, wh - 0.13, 0.028, GLASS, 0.06, 0.018);
  across(HATCH - 0.02, L, belt, edge, 0.014, WHITE, 0.28); parts.push(box(0, belt(L) + 0.004, L - 0.02, 1.30, 0.022, 0.05, WHITE, 0.3));
  // Front face: black grille band and a deep black bumper with white side strips.
  const face = (z: number, y0: number, y1: number, w: number, c: number[], rough: number, bow: number, dir: P3, lean = 0) => parts.push(panel(NO, 2, (u, v) => { const k = u * 2 - 1; return [k * w, lerp(y0, y1, v), z + (dir[2] > 0 ? -1 : 1) * (bow * k * k + lean * v)]; }, dir, c, rough));
  const nose = half(-L, 0.55);
  /** A bumper that wraps round both corners, a little swollen in the middle of its height. e: -1 front, 1 back. */
  const bumper = (e: number, y0: number, y1: number, off: number, c: number[], rough: number) => {
    const w = half(L * e, 0.5) + 0.014, R = 0.10, at = (k: number, deep: number, y: number): [number, number] => { // k: -1 to 1 round the outline; deep: how far inside it
      const s = Math.sign(k), a = Math.abs(k), bow = (x: number) => 0.028 * (x / w) ** 2; if (a < 0.55) { const x = a / 0.55 * (w - R); return [s * x, e * (L + off - deep - bow(x))]; }
      if (a < 0.8) { const t = (a - 0.55) / 0.25 * Math.PI / 2, x = w - R + Math.sin(t) * (R - deep); return [s * x, e * (L + off - R + Math.cos(t) * (R - deep) - bow(x))]; }
      const q = (a - 0.8) / 0.2, z = L + off - R - 0.028 - q * 0.27; return [s * (lerp(w, half(e * z, y) + 0.009, smoothstep(0, 0.5, q)) - deep * (1 - q)), e * z];
    };
    const dir: P3 = [0, 0, e], swell = (v: number) => -0.012 * Math.sin(clamp(v, 0, 1) * Math.PI) ** 0.55;
    parts.push(panel(56, 8, (u, v) => { const y = lerp(y0, y1, v), [x, z] = at(u * 2 - 1, swell(v), y); return [x, y, z]; }, dir, c, rough));
    for (const [y, up] of [[y1, 1], [y0, -1]]) parts.push(panel(56, 1, (u, v) => { const [x, z] = at(u * 2 - 1, v * 0.085, y); return [x, y, z]; }, [0, up, 0], c, rough));
  };
  face(-L, 0.18, 0.66, nose, BLACK, 0.5, 0.0, fore); parts.push(box(0, 0.655, -L + 0.005, nose * 2 - 0.04, 0.012, 0.03, TRIM));
  parts.push(box(0, 0.583, -L - 0.006, 0.84, 0.062, 0.02, TRIM, 0.8)); for (const y of [0.568, 0.598]) parts.push(box(0, y, -L - 0.018, 0.82, 0.006, 0.006, BLACK, 0.4));
  bumper(-1, 0.225, 0.525, 0.045, BLACK, 0.42); parts.push(box(0, 0.305, -L - 0.053, 0.66, 0.060, 0.012, TRIM, 0.9), box(0, 0.192, -L - 0.005, 1.26, 0.016, 0.13, BLACK, 0.5));
  for (const y of [0.292, 0.318]) parts.push(box(0, y, -L - 0.059, 0.64, 0.005, 0.006, BLACK, 0.4));
  parts.push(box(-0.27, 0.255, -L - 0.062, 0.045, 0.016, 0.04, RED, 0.4)); // tow hook
  // Back face: white under the glass, black light band, white bumper, black skirt, exhaust.
  const stern = half(L, 0.6);
  face(L, 0.46, 0.87, stern, WHITE, 0.3, 0, aft); face(L + 0.004, 0.592, 0.768, stern - 0.008, TRIM, 0.4, 0, aft);
  bumper(1, 0.478, 0.580, 0.048, WHITE, 0.28); bumper(1, 0.205, 0.474, 0.040, BLACK, 0.5); bumper(1, 0.505, 0.517, 0.060, TRIM, 0.6);
  face(L, 0.185, 0.46, stern, BLACK, 0.5, 0, aft); parts.push(box(0, 0.20, L - 0.05, 1.3, 0.05, 0.2, TRIM, 0.8));
  parts.push(box(0, 0.682, L + 0.020, 0.36, 0.165, 0.012, PLATE, 0.4), box(0, 0.405, -L - 0.062, 0.34, 0.150, 0.012, PLATE, 0.4));
  parts.push(dress(new THREE.CylinderGeometry(0.036, 0.036, 0.20, 16).rotateX(Math.PI / 2).translate(-0.46, 0.185, L + 0.05), STEEL, 0.2), dress(new THREE.CylinderGeometry(0.029, 0.029, 0.202, 16).rotateX(Math.PI / 2).translate(-0.46, 0.185, L + 0.051), TRIM, 1));
  parts.push(box(0, 0.24, 0, 1.36, 0.10, L * 2 - 0.1, TRIM, 1), box(0, 0.62, 0.4, 1.2, 0.3, 1.2, CABIN, 0.9));
  // Shut lines across bonnet and hatch, wipers, badge.
  across(COWL - 0.030, COWL - 0.022, (z) => belt(z) + 0.0075, (z) => edge(z) - 0.02, 0.030, TRIM, 0.7, up, 1); across(HATCH + 0.085, HATCH + 0.093, (z) => belt(z) + 0.002, (z) => edge(z) - 0.01, 0.014, TRIM, 0.7, up, 1);
  const screen = (k: number, u: number): P3 => [k * lerp(wc - 0.075, ROOF.half - 0.045, u), lerp(cowl + 0.032, top - 0.026, u) + 0.022 * (1 - k * k) + 0.022, lerp(COWL + 0.06, ROOF.front - 0.05, u)];
  for (const [a, b] of [[-0.82, -0.08], [-0.02, 0.72]]) parts.push(rod(screen(a, 0.03), screen(b, 0.075), 0.0065, TRIM), rod(screen(a - 0.02, -0.03), screen((a + b) / 2, 0.045), 0.005, TRIM));
  const glassB = (k: number, u: number): P3 => [k * 0.5, lerp(top - 0.028, sill + 0.049, u) + 0.028 * (1 - k * k) + 0.030, lerp(ROOF.back + 0.075, HATCH - 0.135, u)]; parts.push(rod(glassB(0, 1.03), glassB(-0.62, 0.86), 0.0065, TRIM));
  for (let i = 1; i < 9; i++) for (let j = 0; j < 8; j++) { const a = glassB(j / 4 - 1, i / 9), b = glassB((j + 1) / 4 - 1, i / 9); for (const p of [a, b]) p[1] -= 0.0105; parts.push(rod(a, b, 0.0016, CABIN, 0.7)); } // heated rear window
  parts.push(dress(new THREE.CylinderGeometry(0.030, 0.030, 0.008, 16).rotateX(Math.PI / 2).translate(0, 0.617, -L - 0.020), STEEL, 0.2));

  // Wheels: a round-shouldered tyre with grooves, a deep dish with a polished lip, eight broad spokes, four nuts, and the brake disc behind.
  const R = wheel, ring = (pts: number[][], c: number[], rough: number, n = 40) => dress(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).rotateZ(-Math.PI / 2), c, rough), rim: THREE.BufferGeometry[] = [];
  const shoulder = [[0.206, 0.080], [0.216, 0.095], [0.244, 0.102], [0.250, 0.0995], [0.256, 0.102], [0.274, 0.098], [0.289, 0.087], [R - 0.003, 0.072], [R, 0.056], [R, 0.030], [R - 0.006, 0.0285], [R - 0.006, 0.0215], [R, 0.020]]; // out to in
  rim.push(ring([...shoulder.map(([x, y]) => [x, -y]), ...shoulder.slice().reverse()], RUBBER, 0.92));
  for (const s of [-1, 1]) {
    const face = (pts: number[][], c: number[], rough: number) => rim.push(ring(pts.map(([x, y]) => [x, y * s]), c, rough));
    face([[0.209, 0.082], [0.208, 0.091], [0.201, 0.093], [0.195, 0.089], [0.189, 0.074], [0.187, 0.058]], STEEL, 0.16); face([[0.187, 0.058], [0.182, 0.020], [0.176, 0.002], [0.13, 0.0]], RIM, 0.45); face([[0.150, 0.012], [0.150, 0.022], [0.062, 0.022]], DISC, 0.38); face([[0.13, 0.001], [0, 0.001]], TRIM, 1);
    for (let i = 0; i < 8; i++) {
      const spoke = new THREE.BoxGeometry(1, 1, 1, 2, 8, 4), q = spoke.attributes.position;
      for (let k = 0; k < q.count; k++) { const t = q.getY(k) + 0.5, w = q.getZ(k) * 2, wide = lerp(0.019, 0.0145, Math.sin(t * Math.PI)) + 0.012 * smoothstep(0.72, 1, t), front = lerp(0.060, 0.071, t * t) - 0.008 * w * w, back = front - 0.026; q.setXYZ(k, s * (q.getX(k) * s > 0.2 ? front : q.getX(k) * s < -0.2 ? back : (front + back) / 2), lerp(0.036, 0.189, t), w * wide); }
      spoke.computeVertexNormals(); rim.push(dress(spoke.rotateX(i * Math.PI / 4), RIM, 0.30));
    }
    face([[0.052, 0.040], [0.052, 0.058], [0.046, 0.064], [0.026, 0.064], [0.025, 0.074], [0.020, 0.078], [0, 0.079]], RIM, 0.30);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.39; rim.push(dress(new THREE.CylinderGeometry(0.0075, 0.0075, 0.016, 6).rotateZ(Math.PI / 2).translate(s * 0.070, Math.cos(a) * 0.037, Math.sin(a) * 0.037), STEEL, 0.25)); }
  }
  return { body: mergeGeometries(parts)!, wheel: mergeGeometries(rim)!, heads: mergeGeometries(heads)!, tails: mergeGeometries(tails)! };
}

/** All the writing, drawn once onto one small sheet. Each piece lies just in front of the panel it belongs to. */
function lettering(): THREE.Mesh | null {
  if (!LETTERING || typeof document === 'undefined') return null;
  const sheet = document.createElement('canvas'), ROW = 128; sheet.width = 1024; sheet.height = ROW * 6; const x = sheet.getContext('2d')!, geo: THREE.BufferGeometry[] = [];
  x.textBaseline = 'middle'; x.textAlign = 'center';
  const gothic = '"Hiragino Sans","Yu Gothic","Noto Sans CJK JP",Meiryo,sans-serif';
  const kanji = '"Hiragino Mincho ProN","Yu Mincho","Noto Serif CJK JP","MS Mincho",serif', sans = '"Helvetica Neue",Arial,sans-serif';
  /** Writes `text` in a row and lays it on the quad: centre, width, height, and which way it reads and faces. */
  const put = (row: number, draw: () => void, w: number, h: number, place: (g: THREE.BufferGeometry) => void, used = 1024) => { x.save(); x.translate(used / 2, ROW * (row + 0.5)); draw(); x.restore(); const g = new THREE.PlaneGeometry(w, h), q = g.attributes.uv; for (let i = 0; i < q.count; i++) q.setXY(i, q.getX(i) * used / 1024, 1 - (row + 1 - q.getY(i)) / 6); place(g); geo.push(g); };
  const words = (font: string, colour: string, ...items: [string, number, number?][]) => () => { x.fillStyle = colour; for (const [t, at, size] of items) { x.font = font.replace('$', String(size ?? 100)); x.fillText(t, at, 4); } };
  for (const s of [-1, 1]) put(0, words(`900 $px ${gothic}`, '#050506', ['藤原とうふ店', -120, 112], ['(自家用)', 350, 62]), 0.92, 0.115, (g) => { g.rotateY(s * Math.PI / 2).translate(0, 0.655, -0.06); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, s * (half(p.getZ(i), p.getY(i)) + 0.005)); });
  put(1, words(`800 $px ${sans}`, '#e8e8e8', ['TRUENO', 0, 84]), 0.40, 0.05, (g) => g.rotateY(Math.PI).translate(0, 0.583, -L - 0.024));
  put(2, words(`700 $px ${sans}`, '#101418', ['13-954', 0, 126]), 0.33, 0.085, (g) => g.rotateY(Math.PI).translate(0, 0.385, -L - 0.0695), 512);
  geo.push(geo[geo.length - 1].clone().rotateY(Math.PI).translate(0, 0.282, -0.040)); // the same plate at the back
  put(3, words(`700 $px ${kanji}`, '#101418', ['群馬 55', 0, 84]), 0.20, 0.05, (g) => g.rotateY(Math.PI).translate(0, 0.452, -L - 0.0695), 512); geo.push(geo[geo.length - 1].clone().rotateY(Math.PI).translate(0, 0.282, -0.040));
  put(4, words(`800 $px ${sans}`, '#30343a', ['TRUENO', 0, 90]), 0.36, 0.05, (g) => g.translate(0.47, 0.812, L + 0.004)); put(5, words(`700 $px ${sans}`, '#30343a', ['APEX', -110, 84], ['TWIN CAM 16', 160, 46]), 0.42, 0.05, (g) => g.translate(-0.47, 0.812, L + 0.004));
  const map = new THREE.CanvasTexture(sheet); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.45, roughness: 0.6 }); m.mrtNode = keepSharp;
  return new THREE.Mesh(mergeGeometries(geo)!, m);
}

/** Body on its springs, four wheels, front pair steering. `ghost` leaves off the lights and lettering. */
export function createCarModel(material: THREE.Material, ghost = false) {
  const { body, wheel: rim, heads, tails } = carGeometry(), root = new THREE.Group(), shell = new THREE.Mesh(body, material), meshes = [shell], C = CAR_SIZE, brake = uniform(0);
  const wheels = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => { const w = new THREE.Mesh(rim, material); w.position.set(x * C.track, C.wheel, z * C.axle); w.rotation.order = 'YXZ'; meshes.push(w); return w; });
  for (const m of meshes) { m.castShadow = m.receiveShadow = true; root.add(m); }
  if (!ghost) {
    const lit = (g: THREE.BufferGeometry, c: N) => { const m = new THREE.MeshBasicNodeMaterial({ fog: false }); m.colorNode = c; m.mrtNode = keepSharp; shell.add(new THREE.Mesh(g, m)); };
    // Bright in the middle of each lamp, falling off through the ribbed glass.
    const g: N = positionGeometry, core = g.x.abs().sub(0.5).div(0.085).pow(2).add(g.y.sub(0.787).div(0.034).pow(2)).negate().exp(), bulb = g.x.abs().sub(0.4415).div(0.10).pow(2).negate().exp(), cut: N = (ribs as N).mul(0.45).add(0.62);
    lit(heads, vec3(1.5, 1.25, 0.85).mul(cut).add(vec3(9, 7.4, 4.6).mul(core))); lit(tails, vec3(0.42, 0.012, 0.014).mul(cut).add(vec3(5.5, 0.16, 0.10).mul(brake as N).mul(bulb.mul(0.8).add(0.35)).mul(cut)));
    const text = lettering(); if (text) shell.add(text);
  }
  root.traverse((o) => { o.frustumCulled = false; });
  return {
    root, meshes,
    /** Radians. roll: positive leans left. pitch: positive nose up. `braking` 0-1. */
    pose(steer: number, spin: number, roll: number, pitch: number, braking = 0) {
      shell.rotation.set(pitch, 0, roll); brake.value = braking;
      wheels.forEach((w, i) => { w.rotation.y = i < 2 ? -steer : 0; w.rotation.x = -spin; });
    },
    dispose() { root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); if (m.material !== material) { const x = m.material as THREE.MeshStandardMaterial; x.map?.dispose(); x.dispose(); } } }); },
  };
}
