// The way down through the shrine: red gates over the road, stone lanterns along it, halls and a pagoda among the trees, and strings of paper lanterns.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, smoothstep, time, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { STREET_EVERY } from '../core/galleries.ts';
import { rng } from '../core/noise.ts';
import { track } from '../core/track.ts';
import type { View } from '../render/pipeline.ts';
import { noInk, scatter, type N, type P3 } from '../bay/kit.ts';
import { dyed, dyedMaterial, footing, planted } from './kit.ts';

const RED = [0.62, 0.055, 0.018], BLACK = [0.018, 0.016, 0.022], STONE = [0.20, 0.205, 0.215], WOOD = [0.085, 0.045, 0.026], TILE = [0.045, 0.055, 0.075], PAPER = [1.0, 0.60, 0.26], WHITE = [0.55, 0.52, 0.46], GOLD = [0.62, 0.38, 0.08];
const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);
const post = (r0: number, r1: number, h: number, x: number, y: number, z: number, n = 10) => new THREE.CylinderGeometry(r1, r0, h, n).translate(x, y + h / 2, z);

/** The runs of gates, metres along the road: from, to, spacing. The last stands by itself. */
export const GATES: readonly (readonly [number, number, number])[] = [[118, 118, 1], [300, 462, 5.4], [690, 822, 5.4], [976, 976, 1]];
/** Two great ones: one frames the city, one stands just past the finish. */
export const GRAND_GATE = [3812, 6212];
/** Halls beside the road: place, side, how far out, width, and storeys (more than one: a pagoda). */
export const HALLS: readonly (readonly [number, number, number, number])[] = [[566, -25, 13, 1]];

/** A gate `wide` between its pillars and `tall` to the top beam, which curves up at the ends. */
function gate(wide: number, tall: number, thick: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], half = wide / 2;
  for (const x of [-1, 1]) parts.push(dyed(post(thick, thick * 0.86, tall, 0, -0.6, 0).rotateZ(x * 0.022).translate(x * half, 0, 0), RED), dyed(post(thick * 1.25, thick * 1.2, 1.5, x * half, -0.7, 0), BLACK));
  parts.push(dyed(box(wide + thick * 4, thick * 1.1, thick * 0.8, 0, tall - 1.45, 0), RED), dyed(box(thick * 1.6, 0.95, thick * 0.5, 0, tall - 0.85, 0), BLACK), dyed(box(thick * 1.2, 0.72, 0.06, 0, tall - 0.85, thick * 0.29), GOLD));
  for (const [y, h, d, out, c] of [[tall - 0.42, thick * 1.0, thick * 1.0, 3.6, RED], [tall - 0.42 + thick * 0.95, thick * 0.8, thick * 1.5, 4.6, BLACK]] as [number, number, number, number, number[]][]) {
    const g = new THREE.BoxGeometry(wide + thick * out, h, d, 14, 1, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getX(i) / half; p.setY(i, p.getY(i) + 0.55 * thick * 2 * Math.abs(t) ** 3 + y); } g.computeVertexNormals(); parts.push(dyed(g, c));
  }
  return mergeGeometries(parts)!;
}
/** Stone lantern: foot, stem, fire box with four lit windows, and a wide cap. */
function lantern(): THREE.BufferGeometry {
  const lathe = (pts: number[][], n: number) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n);
  const parts = [dyed(lathe([[0.42, -0.3], [0.42, 0.14], [0.30, 0.22], [0.15, 0.30], [0.13, 1.10], [0.30, 1.22], [0.33, 1.32], [0.0, 1.32]], 6), STONE), dyed(lathe([[0.0, 1.74], [0.52, 1.72], [0.50, 1.80], [0.16, 2.02], [0.08, 2.06], [0.12, 2.16], [0.0, 2.30]], 6), STONE), dyed(box(0.34, 0.40, 0.34, 0, 1.53, 0), PAPER, 1)];
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(dyed(box(0.07, 0.42, 0.07, x * 0.17, 1.53, z * 0.17), STONE)); return mergeGeometries(parts)!;
}
/** A tiled roof, w by l at the eaves: slopes sag, corners lift. */
function roof(w: number, l: number, h: number, y: number): THREE.BufferGeometry[] {
  const g = new THREE.PlaneGeometry(2, 2, 12, 12).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), t = Math.max(Math.abs(x) * (w / l > 1 ? 1 + 0 : 1), Math.abs(z)), up = (1 - t) ** 1.45, lift = (Math.abs(x) * Math.abs(z)) ** 4 * h * 0.28; p.setXYZ(i, x * w / 2, y + h * up + lift, z * l / 2); }
  g.computeVertexNormals(); const under = g.clone(); under.scale(1, 1, 1); under.index!.array.reverse(); under.translate(0, -0.16, 0); under.computeVertexNormals(); return [dyed(g, TILE), dyed(under, WOOD)];
}
/** One storey: posts, rails and lit paper windows on all four sides. */
function storey(w: number, l: number, y: number, h: number): THREE.BufferGeometry[] {
  const out = [dyed(box(w * 0.94, h, l * 0.94, 0, y + h / 2, 0), PAPER.map((v) => v * 0.62), 1), dyed(box(w + 0.9, 0.2, l + 0.9, 0, y + 0.1, 0), WOOD), dyed(box(w + 0.1, h * 0.22, l + 0.1, 0, y + h * 0.89, 0), RED), dyed(box(w, h * 0.24, l, 0, y + h * 0.2, 0), WHITE)], n = Math.max(3, Math.round(w / 1.5));
  for (let i = 0; i <= n; i++) for (const q of [-1, 1]) { const a = (i / n - 0.5); out.push(dyed(box(0.2, h, 0.2, a * w, y + h / 2, q * l / 2), RED), dyed(box(0.2, h, 0.2, q * w / 2, y + h / 2, a * l), RED)); }
  for (const f of [0.45, 0.62]) out.push(dyed(box(w + 0.02, 0.05, l + 0.02, 0, y + h * f, 0), WOOD)); return out;
}
function hall(w: number, floors: number): THREE.BufferGeometry {
  const parts = [dyed(box(w + 3, 4, w * 0.8 + 3, 0, -1.2, 0), STONE)]; let y = 0.8, k = 1; const deep = floors > 1 ? 1 : 0.75;
  for (let i = 0; i < floors; i++) { const h = floors > 1 ? 2.7 : 3.6, a = w * k * (floors > 1 ? 0.62 : 0.86); parts.push(...storey(a, a * deep, y, h), ...roof(a + w * 0.42 * (floors > 1 ? 1 : 0.6), a * deep + w * 0.42 * (floors > 1 ? 1 : 0.6), floors > 1 ? (i === floors - 1 ? 2.6 : 1.5) : 4.4, y + h)); y += h + (floors > 1 ? 1.0 : 0); k *= 0.88; }
  if (floors > 1) { parts.push(dyed(post(0.12, 0.05, 7, 0, y, 0), GOLD)); for (let i = 0; i < 6; i++) parts.push(dyed(new THREE.CylinderGeometry(0.5 - i * 0.05, 0.5 - i * 0.05, 0.12, 10).translate(0, y + 2.3 + i * 0.55, 0), GOLD)); }
  return mergeGeometries(parts)!;
}
/** The red pagoda: where the road looks straight at the great peak and then bends away, so it stands against the snow. */
export const PAGODA = { s: 1800, d: 21, k: 1.3 };
/** Five storeys, white walls between red posts, each with a railed balcony and a wide green-grey roof, on a stone terrace with a dark fence. */
function pagoda(): THREE.BufferGeometry {
  const GREEN = [0.085, 0.135, 0.125], WALL = [0.66, 0.60, 0.54], RAIL = [0.03, 0.026, 0.028], parts = [dyed(box(15, 9, 15, 0, -4.1, 0), STONE), dyed(box(8.6, 0.7, 8.6, 0, 0.7, 0), STONE)]; let y = 1.05;
  for (let i = 0; i < 5; i++) {
    const w = 5.9 - i * 0.62, h = i ? 2.0 : 2.9, eave = w + 4.7 - i * 0.30; parts.push(dyed(box(w, h, w, 0, y + h / 2, 0), WALL, 0.05), dyed(box(w + 0.12, 0.3, w + 0.12, 0, y + h - 0.12, 0), RED), dyed(box(w + 0.12, 0.22, w + 0.12, 0, y + 0.12, 0), RED));
    for (const q of [-1, 1]) for (let k = 0; k <= 3; k++) { const a = (k / 3 - 0.5) * w; parts.push(dyed(box(0.24, h, 0.24, a, y + h / 2, q * w / 2), RED), dyed(box(0.24, h, 0.24, q * w / 2, y + h / 2, a), RED)); }
    for (const q of [-1, 1]) parts.push(dyed(box(w / 3 - 0.2, h * 0.74, 0.08, 0, y + h * 0.42, q * (w / 2 + 0.03)), i ? PAPER : RED, i ? 0.16 : 0), dyed(box(0.08, h * 0.74, w / 3 - 0.2, q * (w / 2 + 0.03), y + h * 0.42, 0), i ? PAPER : RED, i ? 0.16 : 0));
    if (i) for (const e of [0.34, 0.72]) for (const q of [-1, 1]) parts.push(dyed(box(w + 1.5, 0.1, 0.1, 0, y + e, q * (w + 1.4) / 2), RED), dyed(box(0.1, 0.1, w + 1.5, q * (w + 1.4) / 2, y + e, 0), RED));
    parts.push(dyed(box(w + 1.5, 0.16, w + 1.5, 0, y - 0.02, 0), RED), dyed(box(w + 1.9, 0.34, w + 1.9, 0, y + h + 0.05, 0), RED), dyed(box(eave * 0.86, 0.14, eave * 0.86, 0, y + h + 0.22, 0), RED));
    const g = roof(eave, eave, i === 4 ? 2.5 : 1.45, y + h + 0.24); parts.push(...g.map((q, k) => dyed(q, k ? RED : GREEN))); y += h + (i === 4 ? 2.6 : 1.25);
  }
  parts.push(dyed(post(0.13, 0.05, 7.4, 0, y, 0), GOLD)); for (let i = 0; i < 9; i++) parts.push(dyed(new THREE.CylinderGeometry(0.62 - i * 0.045, 0.62 - i * 0.045, 0.13, 12).translate(0, y + 1.5 + i * 0.5, 0), GOLD));
  for (const q of [-1, 1]) for (const e of [0.55, 1.05]) parts.push(dyed(box(15, 0.07, 0.07, 0, 0.4 + e, q * 7.4), RAIL), dyed(box(0.07, 0.07, 15, q * 7.4, 0.4 + e, 0), RAIL)); for (let k = -7; k <= 7; k++) for (const q of [-1, 1]) parts.push(dyed(box(0.08, 1.1, 0.08, k * 1.05, 0.95, q * 7.4), RAIL), dyed(box(0.08, 1.1, 0.08, q * 7.4, 0.95, k * 1.05), RAIL));
  return mergeGeometries(parts)!;
}
/** True where a hall needs room among the trees. */
export const hallClearing = (road: RoadQuery) => { const at = HALLS.map(([s, d, w]) => ({ ...road.toWorld(s, d), r: w * 0.95 + 3 })); at.push({ ...road.toWorld(PAGODA.s, PAGODA.d), r: 15 }); return (x: number, z: number) => at.some((q) => Math.hypot(x - q.x, z - q.z) < q.r); };

export function buildShrine(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const stand = footing(road, terrain), lit = dyedMaterial(0.32), dim = dyedMaterial(0.16), gates: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
  for (const [a, b, every] of GATES) for (let s = a; s <= b; s += every) gates.push(planted(road, road.sample(s).y, s, 0));
  scatter(view, gate(12.4, 7.0, 0.36), lit, gates, 70);
  scatter(view, gate(14.6, 12.4, 0.62), dyedMaterial(0.5), GRAND_GATE.map((s) => planted(road, road.sample(s).y, s, 0)), 900);
  for (const [a, b] of track.lanterns ?? []) for (let s = Math.ceil(a / STREET_EVERY) * STREET_EVERY; s <= b; s += STREET_EVERY / 2) for (const side of [-1, 1]) { const d = side * (road.edge(s, side as 1).offset + 0.55); lamps.push(planted(road, stand(s, d), s, d, 0, 1.08)); }
  scatter(view, lantern(), dim, lamps, 90);
  scatter(view, pagoda(), dyedMaterial(0.30), [planted(road, stand(PAGODA.s, PAGODA.d - 7) + 0.2, PAGODA.s, PAGODA.d, 0, PAGODA.k)], 900);
  for (const [s, d, w, floors] of HALLS) { const g = hall(w, floors), low = Math.min(...[-1, 1].flatMap((a) => [-1, 1].map((b) => stand(s + a * w * 0.4, d + b * w * 0.4)))); scatter(view, g, dyedMaterial(0.22), [planted(road, low + 0.7, s, d, Math.sign(d) * -Math.PI / 2 * 0.8)], 900); }
}

/** Paper lanterns on sagging lines from side to side of the road. Each: from, to, spacing. */
export const STRINGS: readonly (readonly [number, number, number])[] = [[1000, 1660, 23]];
export function buildStrings(view: View, road: RoadQuery): void {
  const paper = new THREE.LatheGeometry([[0.05, -0.34], [0.13, -0.33], [0.23, -0.20], [0.27, 0], [0.23, 0.20], [0.13, 0.33], [0.05, 0.34]].map(([x, y]) => new THREE.Vector2(x, y)), 10).scale(1.15, 1.15, 1.15), r = rng(77), hang: THREE.Matrix4[] = [], tints: THREE.Color[] = [], poles: THREE.Matrix4[] = [], line: number[] = [];
  for (const [a, b, every] of STRINGS) for (let s = a; s <= b; s += every) {
    const l = road.edge(s, -1).offset + 0.5, q = road.edge(s, 1).offset + 0.5, n = 9, at = (t: number): P3 => { const w = road.toWorld(s + Math.sin(t * 3 + s) * 0.05, -l + (l + q) * t); return [w.x, w.y + 6.7 - 1.15 * 4 * t * (1 - t), w.z]; };
    for (const d of [-l, q]) poles.push(planted(road, road.toWorld(s, d).y - 0.5, s, d));
    for (let i = 0; i < 24; i++) line.push(...at(i / 24), ...at((i + 1) / 24));
    for (let i = 0; i < n; i++) { const p = at((i + 0.5) / n), red = (i + Math.round(s / every)) % 3 === 0; hang.push(new THREE.Matrix4().makeTranslation(p[0], p[1] - 0.42, p[2])); tints.push(red ? new THREE.Color(1.0, 0.10, 0.035) : new THREE.Color(1.0, 0.56, 0.25).multiplyScalar(0.85 + r() * 0.3)); }
  }
  const glow = new THREE.MeshBasicNodeMaterial(), y: N = attribute('position', 'vec3').y; glow.colorNode = vec3(1).mul(mix(float(2.1), float(3.0), smoothstep(0.36, 0, y.abs()))).mul(smoothstep(0.375, 0.365, y.abs()).mul(0.95).add(0.05)).mul((time as N).mul(2.1).sin().mul(0.03).add(1)); glow.mrtNode = noInk;
  scatter(view, paper, glow, hang, 90, tints);
  const wood = new THREE.CylinderGeometry(0.05, 0.075, 7.3, 6).translate(0, 3.6, 0); scatter(view, dyed(wood, WOOD), dyedMaterial(0.35), poles, 120);
  const g = new THREE.BufferGeometry(), c = road.sample(1500); for (let i = 0; i < line.length; i += 3) { line[i] -= c.x; line[i + 1] -= c.y; line[i + 2] -= c.z; } g.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  const dark = new THREE.LineBasicNodeMaterial(); dark.colorNode = vec3(0.015, 0.012, 0.02); dark.mrtNode = noInk; const wires = new THREE.LineSegments(g, dark); wires.position.set(c.x, c.y, c.z); view.world.add(wires);
}
