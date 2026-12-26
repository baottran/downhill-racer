// The foot of the pass: a few thatched farmhouses with lit windows.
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
export function buildVillage(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const stand = footing(road, terrain), r = rng(1603), mat = dyedMaterial(0.24), houses: THREE.Matrix4[][] = [[], []];
  for (const side of [-1, 1] as const) for (let s = 5190; s < 5550; s += 30 + r() * 34) for (const out of [17, 42]) {
    if (out > 20 && r() < 0.45) continue; const d = side * (out + r() * 9), p = road.toWorld(s, d), y = [-7, 7].map((a) => stand(s + a, d)).concat([-4, 4].map((b) => stand(s, d + b))); if (road.edge(s, side).type !== 'verge' || Math.max(...y) - Math.min(...y) > 3.2 || road.nearest(p.x, p.z).dist < 14) continue;
    houses[r() < 0.5 ? 0 : 1].push(planted(road, Math.min(...y) + 0.75, s, d, side * -Math.PI / 2 + (r() - 0.5) * 0.4, 0.9 + r() * 0.2));
  }
  houses.forEach((l, i) => { if (l.length) scatter(view, farmhouse(i ? 11 : 8.5, i ? 6.6 : 6), mat, l, 260); });
}
