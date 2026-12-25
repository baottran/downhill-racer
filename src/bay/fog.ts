// Banks of fog standing up out of the low layer that lies over the strait (the layer itself is in render/sky.ts).
import * as THREE from 'three/webgpu';
import { cameraPosition, float, instancedBufferAttribute, mix, mrt, mx_noise_float, positionWorld, smoothstep, time, uv, vec3, vec4 } from 'three/tsl';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, fogBase, worldPos } from '../render/sky.ts';
import { rng } from '../core/noise.ts';
import type { N } from './kit.ts';

export function buildFog(view: View, road: RoadQuery, terrain: TerrainQuery): THREE.Object3D {
  const r = rng(1937), at: number[] = [], wide: number[] = [], bridge = road.sample((road.span![0] + road.span![1]) / 2).x;
  const put = (x: number, y: number, z: number, w: number, h: number, thick: number) => { at.push(x, y, z, thick); wide.push(w, h, r() * 50); };
  // Over the water: thick on the ocean side, a few tongues through the gate. Never across the bridge itself.
  for (let i = 0, n = 0; i < 900 && n < 54; i++) {
    const sea = r() < 0.7, x = sea ? bridge + 130 + r() ** 1.3 * 2300 : bridge - 130 - r() ** 1.4 * 1000, z = -2350 - r() * 1900, w = (sea ? 260 : 190) * (0.7 + r() * 0.8);
    if (terrain.height(x, z) > 25 || Math.abs(x - bridge) < w * 0.5 + 25) continue;
    put(x, 34 + r() * 16, z, w, 46 + r() * 44, sea ? 0.75 : 0.5); n++;
  }
  // Spilling over the shoulders of the far shore.
  for (let i = 0, n = 0; i < 900 && n < 12; i++) { const x = bridge + 250 + r() * 1300, z = -3950 - r() * 700, y = terrain.height(x, z); if (y < 12 || y > 110) continue; put(x, y + 14, z, 330, 70, 0.6); n++; }

  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false }), a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(at), 4) as N, 'vec4'), size: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(wide), 3) as N, 'vec3');
  m.positionNode = a.xyz.add(vec3((time as N).mul(0.05).add(size.z).sin().mul(28), 0, 0)); m.scaleNode = size.xy;
  const u: N = (uv() as N).sub(0.5).mul(2), p: N = (worldPos as N).add(vec3((time as N).mul(2.2), (time as N).mul(-0.5), size.z.mul(40)));
  const puff = mx_noise_float(p.div(vec3(62, 34, 62))).mul(0.62).add(mx_noise_float(p.div(vec3(23, 15, 23))).mul(0.30));
  const body = smoothstep(1, 0.15, vec3(u.x, u.y.mul(1.05), 0).length().sub(puff.mul(0.75))), away = (positionWorld as N).sub(cameraPosition).length();
  // Lit along the top, dim underneath; faded out before you would fly through one.
  m.colorNode = (fogBase as N).mul(mix(float(0.80), float(1.16), smoothstep(-0.5, 0.6, u.y.add(puff.mul(0.7))))).add((atmo.glow as N).mul(smoothstep(0.1, 0.9, u.y.add(puff))).mul(0.05));
  m.opacityNode = body.mul(a.w).mul(smoothstep(60, 220, away)).mul(smoothstep(1, 0.72, u.x.abs())).mul(smoothstep(1, 0.72, u.y.abs()));
  m.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0) });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, at.length / 4), I = new THREE.Matrix4(); for (let i = 0; i < mesh.count; i++) mesh.setMatrixAt(i, I);
  mesh.frustumCulled = false; mesh.name = 'fog banks'; mesh.renderOrder = 2; view.world.add(mesh); return mesh;
}
