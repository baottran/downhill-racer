// The way out of the pass: a grove of tall bamboo leaning in over the road, stone lanterns in even steps, then open sky and the great peak.
import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { lerp, rng } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { scatter } from '../bay/kit.ts';
import { card, leaves } from '../bay/redwoods.ts';
import { dyed, dyedMaterial, footing, planted } from './kit.ts';

/** The grove, metres along the road. Beyond it the view opens for the finish. */
export const GROVE_END: readonly [number, number] = [5585, 5985];

/** A clump of canes, all leaning towards +x at the top. far: fewer, for the back rows. */
function clump(seed: number, far: boolean): { canes: THREE.BufferGeometry; leaf: THREE.BufferGeometry } {
  const r = rng(seed), canes: THREE.BufferGeometry[] = [], cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < (far ? 4 : 5); i++) {
    const H = 12 + r() * 5, R = 0.065 + r() * 0.03, x0 = (r() - 0.5) * 2.2, z0 = (r() - 0.5) * 2.8, lean = 1.2 + r() * 1.8, sway = (r() - 0.5) * 1.6, young = r(), at = (t: number): [number, number, number] => [x0 + lean * t ** 2.4, H * t, z0 + sway * t ** 2];
    const g = new THREE.CylinderGeometry(1, 1, 1, far ? 4 : 6, far ? 4 : 7, true), p = g.attributes.position; for (let j = 0; j < p.count; j++) { const t = p.getY(j) + 0.5, c = at(t), k = R * (1 - 0.75 * t); p.setXYZ(j, c[0] + p.getX(j) * k, c[1] - 0.3, c[2] + p.getZ(j) * k); } g.computeVertexNormals();
    canes.push(dyed(g, [lerp(0.085, 0.17, young), lerp(0.17, 0.21, young), lerp(0.055, 0.045, young)]));
    if (!far) for (let y = 0.9; y < 6; y += 0.62 + r() * 0.1) { const c = at(y / H); canes.push(dyed(new THREE.CylinderGeometry(R * 1.12, R * 1.12, 0.035, 6, 1, true).translate(c[0], c[1] - 0.3, c[2]), [0.24, 0.27, 0.15])); } // pale rings where it has grown
    const n = far ? 6 : 10; for (let k = 0; k < n; k++) { const t = lerp(0.42, 1, (k + r() * 0.6) / n), c = at(t), len = lerp(2.5, 1.5, t) * (0.8 + r() * 0.4) * (far ? 1.4 : 1); cards.push(card(len, len * 0.62, 0.35 + r() * 0.35, lerp(0.55, 1, t)).rotateZ((r() - 0.5) * 0.9).rotateY(k * 2.399 + r()).translate(c[0], c[1] - 0.3, c[2])); }
  }
  return { canes: mergeGeometries(canes)!, leaf: mergeGeometries(cards)! };
}

export function buildBamboo(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const r = rng(1702), stand = footing(road, terrain), near = [71, 72, 73].map((s) => clump(s, false)), back = [74, 75].map((s) => clump(s, true)), front: THREE.Matrix4[][] = near.map(() => []), rest: THREE.Matrix4[][] = back.map(() => []);
  for (const side of [-1, 1] as const) for (const [out, step] of [[8.6, 2.7], [11.2, 3.0], [14.4, 3.4], [18.4, 3.9], [23.5, 4.6]]) for (let s = GROVE_END[0]; s < GROVE_END[1]; s += step * (0.75 + r() * 0.5)) {
    // It thins out at both ends, so you ride in and out of it gently.
    const edge = Math.min(s - GROVE_END[0], GROVE_END[1] - s) / 45; if (r() > edge + 0.15 || (side > 0 && s < 5640 && out < 12)) continue;
    const d = side * (out + r() * 1.6), p = road.toWorld(s, d); if (road.nearest(p.x, p.z).dist < 8) continue;
    const l = out < 14 ? front : rest; l[Math.floor(r() * l.length)].push(planted(road, stand(s, d), s, d, (side < 0 ? 0 : Math.PI) + (r() - 0.5) * 0.9, 0.85 + r() * 0.35));
  }
  const cane = dyedMaterial(0.16), leaf = leaves('needles', vec3(0.016, 0.046, 0.018), vec3(0.105, 0.190, 0.058));
  near.forEach((t, i) => { scatter(view, t.canes, cane, front[i], 60); scatter(view, t.leaf, leaf, front[i], 60); }); back.forEach((t, i) => { scatter(view, t.canes, cane, rest[i], 90); scatter(view, t.leaf, leaf, rest[i], 90); });
}
