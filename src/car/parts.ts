// Building blocks for the cars: coloured panels, boxes, bars and wheels.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { KIND } from './paint.ts';

export type P3 = [number, number, number];
export const WHITE = [0.80, 0.81, 0.80], BLACK = [0.020, 0.020, 0.024], TRIM = [0.010, 0.010, 0.012], GLASS = [0.022, 0.028, 0.040], CABIN = [0.05, 0.022, 0.022], AMBER = [0.85, 0.27, 0.02], RED = [0.50, 0.012, 0.015], CLEAR = [0.72, 0.72, 0.70], PLATE = [0.70, 0.71, 0.69], FOG = [0.95, 0.72, 0.03];
export const RUBBER = [0.016, 0.016, 0.018], RIM = [0.115, 0.118, 0.128], DISC = [0.062, 0.060, 0.062], STEEL = [0.45, 0.46, 0.48];

/** Colour, roughness and kind, as `carPaint` expects them. */
export function dress(g: THREE.BufferGeometry, c: number[], rough: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.position.count, fill = (v: number[]) => new THREE.Float32BufferAttribute(Array.from({ length: n * v.length }, (_, i) => v[i % v.length]), v.length);
  flat.deleteAttribute('uv'); flat.setAttribute('paint', fill(c)); flat.setAttribute('toon', fill(c[2] > 0.6 ? c.map((x) => x * 0.72) : c)); /* white paint stays below the glow */ flat.setAttribute('rough', fill([rough]));
  flat.setAttribute('kind', fill([c === GLASS ? KIND.glass : c === AMBER || c === RED || c === CLEAR || c === FOG ? KIND.lens : KIND.paint])); return flat;
}
/** A curved panel: `at(u, v)` for u and v from 0 to 1. Smooth inside, crisp where it meets the next one. Faces along `out`. */
export function panel(nu: number, nv: number, at: (u: number, v: number) => P3, out: P3, c: number[], rough: number): THREE.BufferGeometry {
  const pos: number[] = [], ix: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pos.push(...at(i / nu, j / nv));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
  let facing = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) facing += n.getX(i) * out[0] + n.getY(i) * out[1] + n.getZ(i) * out[2];
  if (facing < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]]; g.setIndex(ix); g.computeVertexNormals(); }
  return dress(g, c, rough);
}
export const quad = (a: P3, b: P3, c: P3, d: P3, out: P3, col: number[], rough = 0.35) => panel(1, 1, (u, v) => [0, 1, 2].map((k) => lerp(lerp(a[k], b[k], u), lerp(d[k], c[k], u), v)) as P3, out, col, rough);
export const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: number[], rough = 0.4) => dress(new THREE.BoxGeometry(w, h, l).translate(x, y, z), c, rough);
/** Rounds off the edges of a box centred on zero by `r`. */
export function soften(g: THREE.BoxGeometry, r: number): THREE.BufferGeometry {
  const { width, height, depth } = g.parameters, q = g.attributes.position, n = g.attributes.normal, half = [width / 2 - r, height / 2 - r, depth / 2 - r];
  for (let i = 0; i < q.count; i++) { const p = [q.getX(i), q.getY(i), q.getZ(i)], c = p.map((v, k) => clamp(v, -half[k], half[k])), d = new THREE.Vector3(p[0] - c[0], p[1] - c[1], p[2] - c[2]); if (d.lengthSq() < 1e-12) continue; d.normalize(); q.setXYZ(i, c[0] + d.x * r, c[1] + d.y * r, c[2] + d.z * r); n.setXYZ(i, d.x, d.y, d.z); }
  return g;
}
/** Straight lines through [z, value] points. */
export const line = (pts: [number, number][]) => (z: number) => { let i = 1; while (i < pts.length - 1 && z > pts[i][0]) i++; const [a, b] = [pts[i - 1], pts[i]]; return lerp(a[1], b[1], clamp((z - a[0]) / (b[0] - a[0]), 0, 1)); };

/** A thin round bar between two points. */
export const rod = (a: P3, b: P3, r: number, c: number[], rough = 0.5) => { const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(); return dress(new THREE.CylinderGeometry(r, r, l, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(...A.addScaledVector(d, l / 2).toArray()), c, rough); };

/** One wheel, 0.30 m in radius, axle along x. */
export function wheelGeometry(spokes = 8, metal = RIM, lip = STEEL): THREE.BufferGeometry {
  // Wheels: a round-shouldered tyre with grooves, a deep dish with a polished lip, eight broad spokes, four nuts, and the brake disc behind.
  const R = 0.30, ring = (pts: number[][], c: number[], rough: number, n = 40) => dress(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).rotateZ(-Math.PI / 2), c, rough), rim: THREE.BufferGeometry[] = [];
  const shoulder = [[0.206, 0.080], [0.216, 0.095], [0.244, 0.102], [0.250, 0.0995], [0.256, 0.102], [0.274, 0.098], [0.289, 0.087], [R - 0.003, 0.072], [R, 0.056], [R, 0.030], [R - 0.006, 0.0285], [R - 0.006, 0.0215], [R, 0.020]]; // out to in
  rim.push(ring([...shoulder.map(([x, y]) => [x, -y]), ...shoulder.slice().reverse()], RUBBER, 0.92));
  for (const s of [-1, 1]) {
    const face = (pts: number[][], c: number[], rough: number) => rim.push(ring(pts.map(([x, y]) => [x, y * s]), c, rough));
    face([[0.209, 0.082], [0.208, 0.091], [0.201, 0.093], [0.195, 0.089], [0.189, 0.074], [0.187, 0.058]], lip, 0.16); face([[0.187, 0.058], [0.182, 0.020], [0.176, 0.002], [0.13, 0.0]], metal, 0.45); face([[0.150, 0.012], [0.150, 0.022], [0.062, 0.022]], DISC, 0.38); face([[0.13, 0.001], [0, 0.001]], TRIM, 1);
    for (let i = 0; i < spokes; i++) {
      const spoke = new THREE.BoxGeometry(1, 1, 1, 2, 8, 4), q = spoke.attributes.position;
      for (let k = 0; k < q.count; k++) { const t = q.getY(k) + 0.5, w = q.getZ(k) * 2, wide = lerp(0.019, 0.0145, Math.sin(t * Math.PI)) + 0.012 * smoothstep(0.72, 1, t), front = lerp(0.060, 0.071, t * t) - 0.008 * w * w, back = front - 0.026; q.setXYZ(k, s * (q.getX(k) * s > 0.2 ? front : q.getX(k) * s < -0.2 ? back : (front + back) / 2), lerp(0.036, 0.189, t), w * wide * 8 / spokes); }
      spoke.computeVertexNormals(); rim.push(dress(spoke.rotateX(i * Math.PI * 2 / spokes), metal, 0.30));
    }
    face([[0.052, 0.040], [0.052, 0.058], [0.046, 0.064], [0.026, 0.064], [0.025, 0.074], [0.020, 0.078], [0, 0.079]], metal, 0.30);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.39; rim.push(dress(new THREE.CylinderGeometry(0.0075, 0.0075, 0.016, 6).rotateZ(Math.PI / 2).translate(s * 0.070, Math.cos(a) * 0.037, Math.sin(a) * 0.037), STEEL, 0.25)); }
  }
  return mergeGeometries(rim)!;
}
