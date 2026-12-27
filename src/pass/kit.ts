// Small helpers shared by the scenery of the pass.
import { detail, GRAIN } from '../render/detail.ts';
import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, normalWorldGeometry, vec3 } from 'three/tsl';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { headlight } from '../corridor/contact.ts';
import { mountainShadow } from '../landscape/ground.ts';
import { worldPos } from '../render/sky.ts';
import type { N } from '../bay/kit.ts';

/** Height of the ground beside the road, on the roadside strip or beyond it. */
export function footing(road: RoadQuery, terrain: TerrainQuery) {
  return (s: number, d: number): number => { const p = road.toWorld(s, d); return Math.abs(d) < road.extent(s, d < 0 ? -1 : 1) ? road.shoulderHeight(s, d) : terrain.height(p.x, p.z); };
}
/** Stands something at s, d. turn 0 looks back up the road (+z of the model towards whoever is coming). */
export function planted(road: RoadQuery, y: number, s: number, d: number, turn = 0, k = 1): THREE.Matrix4 {
  const p = road.toWorld(s, d); return new THREE.Matrix4().compose(new THREE.Vector3(p.x, y, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn - road.sample(s).heading), new THREE.Vector3(k, k, k));
}
/** Gives every point of a shape one colour, and one amount of light of its own (0 none, 1 a lit lamp). */
export function dyed(g: THREE.BufferGeometry, c: readonly number[], shine = 0): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, a = new Float32Array(n * 4); for (let i = 0; i < n; i++) a.set([c[0], c[1], c[2], shine], i * 4);
  for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k); q.setAttribute('dye', new THREE.BufferAttribute(a, 4)); return q;
}
/** For shapes made with `dyed`: a little worn, caught by the headlights, lit where they shine. warm: how much lamplight falls on it from the road. */
export function dyedMaterial(warm = 0.25): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 }), dye: N = attribute('dye', 'vec4'), wear: N = mx_noise_float((worldPos as N).mul(vec3(2.3, 0.7, 2.3))).mul(0.18).add(0.95), c: N = dye.xyz.mul(mix(wear, float(1), dye.w));
  m.colorNode = c.mul((dye.w as N).oneMinus()); m.emissiveNode = c.mul(dye.w).mul(3.2).add(c.mul((dye.w as N).oneMinus()).mul((headlight as N).add(vec3(1.0, 0.62, 0.32).mul(warm).mul((normalWorldGeometry as N).y.mul(-0.3).add(0.8)))));
  (m as N).receivedShadowNode = mountainShadow; detail(m, { ...GRAIN.paint, bump: 0.12, rough: [0.88, 0.42] }); return m;
}
