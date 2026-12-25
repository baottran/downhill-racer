// Tokyo by night, spread over the plain: lit blocks along the glowing streets, clusters of towers, neon, a lattice tower and a tall slender one.
import * as THREE from 'three/webgpu';
import { float, fract, instancedBufferAttribute, mix, smoothstep, step, time, uv, vec3 } from 'three/tsl';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { fbm, rng } from '../core/noise.ts';
import { FIGHT, PLAIN } from '../core/plain.ts';
import type { View } from '../render/pipeline.ts';
import { airAmount, worldPos } from '../render/sky.ts';
import { walls } from '../bay/city.ts';
import { Bars, lightOnly, noInk, scatter, type N, type P3 } from '../bay/kit.ts';

/** Clusters of towers: x, z, how wide, how tall. */
const CENTRES = [[2350, -1500, 330, 215], [2050, -3500, 380, 240], [1650, -900, 260, 130], [2500, -5200, 420, 190], [2700, -2750, 240, 150]];
/** The streets run at this angle: the same turn as streetGlow in ground.ts. */
const TURN = Math.atan2(0.24, 0.97);

export function buildTokyo(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const r = rng(1964), cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), blocks: THREE.Matrix4[] = [], tints: THREE.Color[] = [], towers: THREE.Matrix4[] = [], towerTints: THREE.Color[] = [], neon: THREE.Matrix4[] = [], neonTints: THREE.Color[] = [], tops: number[] = [];
  const Y = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion().setFromAxisAngle(Y, -TURN), c = Math.cos(TURN), s = Math.sin(TURN), NEON = [[1, 0.06, 0.38], [0.05, 0.62, 1], [1, 0.12, 0.05], [0.55, 0.12, 1], [0.08, 0.95, 0.55], [1, 0.55, 0.10]];
  const box = (x: number, y: number, z: number, w: number, h: number, l: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q, new THREE.Vector3(w, h, l));
  for (let i = -60; i < 190; i++) for (let j = -210; j < 60; j++) {
    const u = (i + 0.5) * 43, v = (j + 0.5) * 43, x = u * c - v * s, z = u * s + v * c; // centre of a block between the side streets
    if (x < PLAIN.foot + 150 || x > 4300 || z < -7600 || z > 1500) continue;
    const y = terrain.height(x, z); if (y < 3.2 || y > 40 || road.nearest(x, z).dist < 240) continue;
    const gap = Math.hypot(x - FIGHT.x, z - FIGHT.z); if (gap < 330 + r() * 90) continue;
    let near = 0, tall = 0; for (const [cx, cz, w, h] of CENTRES) { const k = Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (w * w)); near = Math.max(near, k); tall = Math.max(tall, k * h); }
    const back = Math.max(0, -z - 4200) / 5200, edge = Math.max(0, 1500 - x) / 900; if (r() < 0.10 + back + edge * 0.5 + (fbm(x / 500, 3, z / 500, 2) > 0.22 ? 0.6 : 0)) continue;
    if (r() < near * 0.85) {
      const h = 38 + tall * (0.35 + r() * 0.75), w = 20 + r() * 12, l = 20 + r() * 12, t = new THREE.Color().setHSL(0.55 + r() * 0.2, 0.2, 0.05 + r() * 0.07); towers.push(box(x, y - 6, z, w, h, l)); towerTints.push(t);
      if (r() < 0.5) { towers.push(box(x, y - 6, z, w * 0.6, h * (1.12 + r() * 0.1), l * 0.6)); towerTints.push(t); } if (h > 120) tops.push(x, y + h * 1.12, z, r());
      if (r() < 0.45) { const hue = NEON[Math.floor(r() * NEON.length)], k = r() < 0.5 ? 1 : -1; neon.push(box(x - (w / 2 + 0.6) * c, y + h * (0.25 + r() * 0.25), z - (w / 2 + 0.6) * s, 1.0, h * (0.2 + r() * 0.3), 5 + r() * 6)); neonTints.push(new THREE.Color(...hue as P3)); if (k > 0 && r() < 0.5) { neon.push(box(x, y + h - 9, z, w + 1.2, 2.4, l + 1.2)); neonTints.push(new THREE.Color(...hue as P3)); } }
    } else {
      const n = r() < 0.4 ? 2 : 1; for (let q = 0; q < n; q++) { const w = n > 1 ? 12 + r() * 4 : 19 + r() * 11, o = n > 1 ? (q - 0.5) * 17 : 0, h = 9 + r() * 15 + near * 45 * r(); blocks.push(box(x + o * c, y - 5, z + o * s, w, h, 20 + r() * 10)); tints.push(new THREE.Color().setHSL(0.6 + r() * 0.15, 0.15, 0.03 + r() * 0.05)); }
      if (r() < 0.05) { neon.push(box(x - 13 * c, y + 6, z - 13 * s, 1.0, 9 + r() * 9, 4)); neonTints.push(new THREE.Color(...NEON[Math.floor(r() * NEON.length)] as P3)); }
    }
  }
  scatter(view, cube, walls(6, 0.26, vec3(1), 0.34), blocks, 1000, tints); scatter(view, cube, walls(9, 0.36, vec3(1), 0.42), towers, 2200, towerTints);
  const sign = new THREE.MeshBasicNodeMaterial(), stripe: N = (worldPos as N).y.div(3.2).fract(); sign.colorNode = vec3(1.9).mul(mix(float(0.35), float(1), step(0.22, stripe))); sign.mrtNode = noInk; scatter(view, cube, sign, neon, 2200, neonTints);

  // The lattice tower, floodlit from its feet, and the tall slender one by the bay.
  const steel = new Bars(), tx = 1780, tz = -3560, ty = terrain.height(tx, tz), wide = (h: number) => 44 * Math.exp(-h / 88) + 3;
  const leg = (i: number, h: number): P3 => { const a = i * Math.PI / 2 + Math.PI / 4 - TURN; return [tx + Math.cos(a) * wide(h), ty + h, tz + Math.sin(a) * wide(h)]; }, levels = [0, 26, 50, 74, 98, 122, 148, 176, 206, 240, 275];
  for (let k = 0; k < levels.length - 1; k++) for (let i = 0; i < 4; i++) { const a = levels[k], b = levels[k + 1], w = 4.4 - k * 0.32; steel.add(leg(i, a), leg(i, b), w); if (k) steel.add(leg(i, a), leg(i + 1, a), w * 0.7); steel.add(leg(i, a), leg(i + 1, b), w * 0.55); steel.add(leg(i + 1, a), leg(i, b), w * 0.55); }
  steel.block(tx, tz, ty + 118, ty + 131, 27, 27); steel.block(tx, tz, ty + 206, ty + 214, 13, 13); steel.block(tx, tz, ty + 270, ty + 342, 2.4, 2.4);
  const flood = new THREE.MeshBasicNodeMaterial(), up: N = (worldPos as N).y.sub(ty).div(340); flood.colorNode = mix(mix(vec3(1.5, 0.44, 0.08), vec3(1.0, 0.22, 0.05), up.clamp()), vec3(1.5, 1.15, 0.75), step(0.5, up.mul(7.5).fract()).mul(0.55)); scatter(view, new THREE.BoxGeometry(1, 1, 1), flood, steel.list, 4000);
  const sx = 2620, sz = -1500, pts = [[24, -5], [17, 40], [13, 150], [11, 262], [22, 272], [22, 288], [10, 296], [9, 350], [15, 358], [14, 372], [4, 380], [2.4, 470], [0, 474]].map(([x, y]) => new THREE.Vector2(x, y)), sky = new THREE.MeshBasicNodeMaterial(), h: N = (worldPos as N).y.sub(terrain.height(sx, sz));
  sky.colorNode = mix(vec3(0.12, 0.25, 0.75), vec3(0.45, 0.85, 1.5), smoothstep(0.55, 0.9, h.div(12).fract()).max(smoothstep(268, 276, h).mul(smoothstep(376, 360, h)).mul(0.8))); const slim = new THREE.Mesh(new THREE.LatheGeometry(pts, 14), sky); slim.position.set(sx, terrain.height(sx, sz), sz); view.world.add(slim);

  // Red warning lights on the tallest roofs, slowly blinking.
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(tops), 4) as N, 'vec4');
  m.positionNode = a.xyz.add(vec3(0, 3, 0)); m.scaleNode = float(13); m.mrtNode = lightOnly; m.colorNode = vec3(2.6, 0.10, 0.05).mul(smoothstep(0.5, 0, (uv() as N).sub(0.5).length()).pow(3)).mul((time as N).mul(2.4).add(a.w.mul(6.3)).sin().mul(0.5).add(0.5).pow(2)).mul((airAmount as N).oneMinus());
  const lights = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, tops.length / 4), I = new THREE.Matrix4(); for (let i = 0; i < lights.count; i++) lights.setMatrixAt(i, I); lights.frustumCulled = false; view.world.add(lights);

  // Far shore: a string of lights across the water.
  const shore: number[] = []; for (let i = 0; i < 900; i++) { const z = 2500 - r() * 15000, x = 7750 + r() * 900 + fbm(z / 900, 9, 2, 3) * -900, y = terrain.height(x, z); if (y > 1 && y < 120) shore.push(x, y + 5, z, 0.3 + r() ** 3 * 1.6); }
  const f = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), b: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(shore), 4) as N, 'vec4');
  f.positionNode = b.xyz; f.scaleNode = float(34); f.mrtNode = lightOnly; f.colorNode = mix(vec3(1.0, 0.55, 0.25), vec3(0.8, 0.85, 1.0), fract(b.w.mul(37))).mul(smoothstep(0.5, 0, (uv() as N).sub(0.5).length()).pow(3)).mul(b.w).mul(1.6);
  const line = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), f, shore.length / 4); for (let i = 0; i < line.count; i++) line.setMatrixAt(i, I); line.frustumCulled = false; view.world.add(line);
}
