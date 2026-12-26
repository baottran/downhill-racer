// The stacked hairpins at blue hour: banks of mist lying in the valley below and in the folds of the mountain.
import * as THREE from 'three/webgpu';
import { cameraPosition, float, instancedBufferAttribute, mix, mrt, mx_noise_float, positionWorld, smoothstep, time, uniform, uv, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, RoadQuery, TerrainQuery } from '../core/types.ts';
import { rng, smoothstep as ss } from '../core/noise.ts';
import { atmo, fogBase, worldPos } from '../render/sky.ts';
import type { View } from '../render/pipeline.ts';
import type { N } from '../bay/kit.ts';

/** The misty stretch, metres along the road. */
export const MISTY: readonly [number, number] = [1900, 3680];
export function buildMist(view: View, road: RoadQuery, terrain: TerrainQuery) {
  const r = rng(1961), at: number[] = [], size: number[] = [], put = (x: number, y: number, z: number, w: number, h: number, thick: number) => { at.push(x, y, z, thick); size.push(w, h, r() * 50); };
  for (let i = 0, n = 0; i < 2000 && n < 64; i++) { const x = -20 + r() ** 1.2 * 1050, z = -900 - r() * 1500, w = 240 + r() * 200, near = road.nearest(x, z); if (near.dist < w * 0.30 + 22) continue; const y = Math.max(terrain.height(x, z) + 16, 150 + r() * 70); if (y > road.sample(near.s).y - 22) continue; put(x, y, z, w, 60 + r() * 50, 0.75 + r() * 0.25); n++; }
  for (let i = 0, n = 0; i < 900 && n < 9; i++) { const x = -1150 + r() * 600, z = -900 - r() * 1700, near = road.nearest(x, z); if (near.dist < 260) continue; put(x, terrain.height(x, z) + 22, z, 380, 80, 0.5); n++; } // and in the folds of the mountain behind
  const show = uniform(0), m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false }), a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(at), 4) as N, 'vec4'), big: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(size), 3) as N, 'vec3');
  m.positionNode = a.xyz.add(vec3((time as N).mul(0.04).add(big.z).sin().mul(24), 0, 0)); m.scaleNode = big.xy;
  const u: N = (uv() as N).sub(0.5).mul(2), w: N = (worldPos as N).add(vec3((time as N).mul(1.6), 0, big.z.mul(40))), puff: N = mx_noise_float(w.div(vec3(70, 30, 70))).mul(0.62).add(mx_noise_float(w.div(vec3(25, 14, 25))).mul(0.28)), away: N = (positionWorld as N).sub(cameraPosition).length();
  m.colorNode = (fogBase as N).mul(mix(float(0.92), float(1.22), smoothstep(-0.5, 0.6, u.y.add(puff.mul(0.7))))).add((atmo.glow as N).mul(smoothstep(0, 0.9, u.y.add(puff))).mul(0.06));
  m.opacityNode = smoothstep(1, 0.10, vec3(u.x, u.y, 0).length().sub(puff.mul(0.7))).mul(a.w).mul(smoothstep(50, 200, away)).mul(smoothstep(1, 0.7, u.x.abs())).mul(smoothstep(1, 0.6, u.y.abs())).mul(show); m.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0) });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, at.length / 4), I = new THREE.Matrix4(); for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, I); mesh.frustumCulled = false; mesh.name = 'mist'; mesh.renderOrder = 2; view.world.add(mesh);
  // Gone by the overlook, where the view of the city must be clear.
  return { update({ ride }: FrameInfo) { show.value = ss(MISTY[0] - 320, MISTY[0] + 60, ride.s) * (1 - ss(MISTY[1] - 260, MISTY[1] + 60, ride.s)); mesh.visible = show.value > 0.01; } };
}
