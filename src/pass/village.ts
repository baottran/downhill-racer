// The foot of the pass: farmhouses with lit windows, drinks machines glowing by the road, and a small night market at the finish.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { rng } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { scatter } from '../bay/kit.ts';
import { dyed, dyedMaterial, footing, planted } from './kit.ts';

const THATCH = [0.105, 0.080, 0.055], WOOD = [0.075, 0.042, 0.026], PLASTER = [0.42, 0.39, 0.34], PAPER = [1.0, 0.60, 0.26], STONE = [0.17, 0.175, 0.185];
const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, l).translate(x, y, z);

/** A steep thatched farmhouse, long side to the road. */
function farmhouse(w: number, l: number): THREE.BufferGeometry {
  const h = 2.7, top = l * 0.95, o = 0.9, parts = [dyed(box(w + 1, 2, l + 1, 0, -0.8, 0), STONE), dyed(box(w, h, l, 0, 0.2 + h / 2, 0), PLASTER), dyed(box(w * 1.01, 0.5, l * 1.01, 0, 0.6, 0), WOOD)];
  const n = Math.round(w / 2.2); for (let i = 0; i < n; i++) for (const q of [-1, 1]) { const x = (i + 0.5) / n * w - w / 2; parts.push(dyed(box(w / n * 0.72, 1.55, 0.08, x, 1.65, q * (l / 2 + 0.02)), PAPER, i % 3 === 2 ? 0 : 0.8), dyed(box(0.06, 1.55, 0.12, x, 1.65, q * (l / 2 + 0.03)), WOOD), dyed(box(w / n * 0.72, 0.05, 0.12, x, 1.65, q * (l / 2 + 0.03)), WOOD)); }
  const a = w / 2 + o, b = l / 2 + o, r = w / 2 - 0.4, y0 = h - 0.35, y1 = h + top, g = new THREE.BufferGeometry(), v = [[-a, y0, b], [a, y0, b], [a, y0, -b], [-a, y0, -b], [-r, y1, 0], [r, y1, 0]];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3)); g.setIndex([0, 1, 5, 0, 5, 4, 2, 3, 4, 2, 4, 5, 1, 2, 5, 3, 0, 4, 0, 3, 2, 0, 2, 1]); const flat = g.toNonIndexed(); flat.computeVertexNormals(); parts.push(dyed(flat, THATCH), dyed(box(r * 2 + 0.8, 0.45, 0.8, 0, y1 + 0.02, 0), WOOD)); return mergeGeometries(parts)!;
}
/** A drinks machine: three shelves of bottles behind a bright front. Faces +z. */
function machine(body: number[]): THREE.BufferGeometry {
  const parts = [dyed(box(1.05, 1.9, 0.72, 0, 0.95, 0), body), dyed(box(0.92, 1.0, 0.03, 0, 1.27, 0.365), [0.62, 0.74, 0.85], 0.55), dyed(box(0.95, 0.16, 0.05, 0, 1.83, 0.36), [0.9, 0.95, 1], 0.8), dyed(box(0.7, 0.2, 0.04, 0, 0.42, 0.36), [0.02, 0.02, 0.03])], cans = [[0.8, 0.05, 0.03], [0.05, 0.4, 0.12], [0.75, 0.42, 0.03], [0.04, 0.16, 0.6], [0.5, 0.05, 0.3]];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) parts.push(dyed(box(0.09, 0.22, 0.05, -0.375 + i * 0.15, 0.93 + j * 0.32, 0.40), cans[(i + j * 2) % 5], 0.35)); return mergeGeometries(parts)!;
}
/** A food stall: striped awning, a lit counter and lanterns. */
function stall(hue: number[]): THREE.BufferGeometry {
  const parts = [dyed(box(3.2, 0.95, 1.2, 0, 0.47, 0), WOOD), dyed(box(3.1, 1.2, 0.05, 0, 1.6, -0.75), PAPER, 0.45), dyed(box(3.4, 0.5, 0.05, 0, 2.45, 0.95), hue, 0.22)]; for (const x of [-1.6, 1.6]) for (const z of [-0.8, 0.9]) parts.push(dyed(box(0.08, 2.7, 0.08, x, 1.35, z), WOOD));
  for (let i = 0; i < 8; i++) parts.push(dyed(box(0.43, 0.06, 2.1, -1.5 + i * 0.43, 2.75, 0.05).rotateX(0.10), i % 2 ? [0.62, 0.58, 0.50] : hue)); for (const x of [-1.2, 0, 1.2]) parts.push(dyed(new THREE.SphereGeometry(0.19, 10, 8).scale(1, 1.2, 1).translate(x, 2.1, 1.05), [1, 0.36, 0.12], 0.8)); return mergeGeometries(parts)!;
}
export function buildVillage(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const stand = footing(road, terrain), r = rng(1603), mat = dyedMaterial(0.24), houses: THREE.Matrix4[][] = [[], []];
  for (const side of [-1, 1] as const) for (let s = side > 0 ? 4640 : 4560; s < 5420; s += 30 + r() * 34) for (const out of [17, 42]) {
    if (out > 20 && r() < 0.45) continue; const d = side * (out + r() * 9), p = road.toWorld(s, d), y = [-7, 7].map((a) => stand(s + a, d)).concat([-4, 4].map((b) => stand(s, d + b))); if (road.edge(s, side).type !== 'verge' || Math.max(...y) - Math.min(...y) > 3.2 || road.nearest(p.x, p.z).dist < 14) continue;
    houses[r() < 0.5 ? 0 : 1].push(planted(road, Math.min(...y) + 0.75, s, d, side * -Math.PI / 2 + (r() - 0.5) * 0.4, 0.9 + r() * 0.2));
  }
  houses.forEach((l, i) => { if (l.length) scatter(view, farmhouse(i ? 11 : 8.5, i ? 6.6 : 6), mat, l, 260); });
  // Drinks machines wherever there is room to stop, in twos.
  const red: THREE.Matrix4[] = [], pale: THREE.Matrix4[] = []; for (const [s, d] of [[1010, -6.6], [1954, -6.5], [2300, -6.6], [2905, -6.6], [4585, -6.7], [5060, -6.8], [5246, 6.7]]) { const t = Math.sign(d) * -1.05; red.push(planted(road, stand(s, d), s, d, t, 1.05)); pale.push(planted(road, stand(s + 0.62, d), s + 0.62 * 0.9, d + Math.sign(d) * 0.95, t, 1.05)); }
  scatter(view, machine([0.50, 0.03, 0.02]), mat, red, 200); scatter(view, machine([0.50, 0.52, 0.55]), mat, pale, 200);
  const stalls: THREE.Matrix4[][] = [[], [], []]; for (const side of [-1, 1]) for (let s = 5180, i = side + 1; s < 5400; s += 13.5, i++) { const d = side * (9.2 + (i % 2) * 0.4); stalls[i % 3].push(planted(road, stand(s, d), s, d, side * -Math.PI / 2 * 0.86)); }
  stalls.forEach((l, i) => scatter(view, stall([[0.70, 0.05, 0.03], [0.05, 0.16, 0.55], [0.72, 0.34, 0.03]][i]), dyedMaterial(0.5), l, 200));
}
