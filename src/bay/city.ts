// San Francisco across the water: pale houses over the hills, towers downtown, windows lighting up as the sun goes. And Alcatraz, and sails.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, fract, instanceIndex, mix, normalWorldGeometry, positionWorld, smoothstep, step, time, vec2, vec3 } from 'three/tsl';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { fbm, rng } from '../core/noise.ts';
import { Bars, lightOnly, noInk, scatter, type N } from './kit.ts';

const DOWNTOWN = { x: -1980, z: -5480, r: 620 };

/** Walls with windows. `size` metres per window, `lit` share glowing at dusk. `near`: how far off single windows still show. */
export function walls(size: number, lit: number, tint: N, near = 1): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 }), p: N = worldPos, n: N = normalWorldGeometry, side = float(1).sub(smoothstep(0.4, 0.6, n.y.abs()));
  const u = vec2(p.x.mul(n.z.abs()).add(p.z.mul(n.x.abs())), p.y).div(size), cell = u.floor(), h = fract(cell.dot(vec2(12.9898, 78.233)).add(float(instanceIndex as N).mul(0.37)).sin().mul(43758.5453));
  const q = u.fract().sub(0.5).abs(), pane = step(q.x, 0.33).mul(step(q.y, 0.30)).mul(side), away = (positionWorld as N).sub(cameraPosition).length(), clear = smoothstep(size * 900 * near, size * 330 * near, away); // far off, windows melt into an even glow
  m.colorNode = tint.mul(mix(float(1), float(0.55), pane.mul(clear)));
  const on = step(float(1).sub((atmo.lamps as N).mul(lit)), h), glow = mix((atmo.lamps as N).mul(lit * 0.22), pane.mul(on), clear);
  // Glass throws the sunset back from the west faces.
  const flash = (n as N).dot(atmo.glowDir as N).max(0).pow(2).mul(side).mul(0.09);
  m.emissiveNode = mix(vec3(1.0, 0.62, 0.28), vec3(0.95, 0.86, 0.70), h).mul(glow).mul(1.5).mul(side).add((atmo.glow as N).mul(flash)); return m;
}

export function buildCity(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const r = rng(1906), cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), houses: THREE.Matrix4[] = [], tints: THREE.Color[] = [], towers: THREE.Matrix4[] = [], towerTints: THREE.Color[] = [], Y = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion();
  const box = (x: number, z: number, w: number, h: number, d: number, turn: number, drop = 6) => new THREE.Matrix4().compose(new THREE.Vector3(x, terrain.height(x, z) - drop, z), Q.setFromAxisAngle(Y, turn), new THREE.Vector3(w, h + drop, d));
  const PAINT = [0xe9e2d4, 0xf1ece2, 0xd9cbb8, 0xe6d3c4, 0xcfd4d6, 0xe8dcc0, 0xd8bfae, 0xf4f0ea];
  // Blocks of houses on the street grid, thinner on the steep hills and none in the parks.
  for (let x = -2900; x < 2400; x += 34) for (let z = -4180; z > -8600; z -= 40) {
    const X = x + (r() - 0.5) * 9, Z = z + (r() - 0.5) * 9, y = terrain.height(X, Z); if (y < 3.5 || road.nearest(X, Z).dist < 130) continue;
    const park = fbm(X / 620, 41, Z / 620, 2) + (X > 900 && Z > -5700 ? 0.5 : 0) + (y > 190 ? 0.5 : 0); if (park > 0.24 || r() < 0.10 + Math.max(0, (-Z - 6400) / 9000)) continue;
    const close = Math.exp(-((X - DOWNTOWN.x) ** 2 + (Z - DOWNTOWN.z) ** 2) / 1.1e6), h = 8 + r() * 7 + close * r() * 34;
    houses.push(box(X, Z, 17 + r() * 13, h, 20 + r() * 14, 0.14)); tints.push(new THREE.Color(PAINT[Math.floor(r() * PAINT.length)]).multiplyScalar(0.26 + r() * 0.2));
  }
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.283, d = r() ** 0.7 * DOWNTOWN.r, x = DOWNTOWN.x + Math.cos(a) * d * 0.9, z = DOWNTOWN.z + Math.sin(a) * d, k = 1 - d / DOWNTOWN.r; if (terrain.height(x, z) < 2) continue;
    const h = 45 + k * 130 * (0.4 + r()) + r() * 25, w = 24 + r() * 18; towers.push(box(x, z, w, h, w * (0.75 + r() * 0.5), 0.14)); const t = new THREE.Color().setHSL(0.06 + r() * 0.5, 0.08 + r() * 0.1, 0.28 + r() * 0.35); towerTints.push(t);
    if (r() < 0.45) { towers.push(box(x, z, w * 0.62, h * (1.1 + r() * 0.12), w * 0.55, 0.14)); towerTints.push(t); }
  }
  const houseMat = walls(5.5, 0.42, vec3(1)), towerMat = walls(7.5, 0.55, vec3(1));
  scatter(view, cube, houseMat, houses, 900, tints); scatter(view, cube, towerMat, towers, 2000, towerTints);

  // The two everyone knows: the pyramid, and the tall rounded tower.
  const lone = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, z: number, y = terrain.height(x, z)) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); view.world.add(m); return m; };
  const pale = walls(7, 0.4, vec3(0.58, 0.56, 0.52)), glass = walls(8, 0.5, vec3(0.30, 0.33, 0.37));
  lone(new THREE.ConeGeometry(38, 285, 4).rotateY(Math.PI / 4 + 0.14).translate(0, 142, 0), pale, -1840, -5230); for (const q of [-1, 1]) lone(new THREE.BoxGeometry(5, 78, 13).translate(q * 13, 180, 0).rotateY(0.14), pale, -1840, -5230);
  { const pts = [[31, -5], [31, 120], [30, 200], [27, 262], [22, 300], [15, 322], [0, 328]].map(([x, y]) => new THREE.Vector2(x, y)); lone(new THREE.LatheGeometry(pts, 20), glass, -2110, -5640); }
  lone(new THREE.CylinderGeometry(6.5, 7.5, 62, 12).translate(0, 31, 0), pale, -2230, -5060); // Coit Tower

  // The three-legged mast on the hill behind.
  const mast = new Bars(), mx = 420, mz = -7600, my = terrain.height(mx, mz); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.4, p = (k: number, h: number): [number, number, number] => [mx + Math.cos(a) * k, my + h, mz + Math.sin(a) * k], n = (k: number, h: number): [number, number, number] => [mx + Math.cos(a + 2.094) * k, my + h, mz + Math.sin(a + 2.094) * k]; mast.add(p(24, -5), p(11, 140), 5); mast.add(p(11, 140), p(17, 235), 4.5); mast.add(p(17, 235), p(17, 298), 2); for (const [k, h] of [[18, 60], [11, 140], [14, 190], [17, 235]]) mast.add(p(k, h), n(k, h), 3.2); }
  const rust = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 }); rust.colorNode = mix(vec3(0.55, 0.10, 0.06), vec3(0.6), step(0.5, (worldPos as N).y.div(46).fract())); scatter(view, new THREE.BoxGeometry(1, 1, 1), rust, mast.list, 4000);

  // Alcatraz.
  const cell = new Bars(), ay = terrain.height(-1250, -3150); cell.block(-1240, -3150, ay - 6, ay + 17, 120, 34); cell.block(-1300, -3140, ay - 10, ay + 11, 60, 26); cell.block(-1120, -3165, ay - 20, ay + 2, 60, 22); cell.block(-1330, -3170, ay - 22, ay - 2, 50, 18); cell.block(-1170, -3140, ay, ay + 30, 5, 5);
  scatter(view, new THREE.BoxGeometry(1, 1, 1), walls(5, 0.12, vec3(0.42, 0.38, 0.32)), cell.list, 4000);
  const beacon = new THREE.MeshBasicNodeMaterial(); beacon.colorNode = vec3(5, 4.4, 3).mul(smoothstep(0.75, 1, (time as N).mul(1.25).sin())); lone(new THREE.SphereGeometry(2.6, 8, 6), beacon, -1170, -3140, ay + 32);
}

/** Sailing boats heeling in the breeze, and a couple of ferries with wakes. */
export function buildBoats(view: View, terrain: TerrainQuery): void {
  const sail = new THREE.BufferGeometry(); sail.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.4, -0.3, 0, 13.5, -0.1, 0, 1.4, 4.6, 0, 1.2, -0.7, 0, 11.5, -0.4, 0, 1.0, -4.4], 3)); sail.setIndex([0, 1, 2, 3, 4, 5]); sail.computeVertexNormals();
  const hull = new THREE.ConeGeometry(1.3, 10.5, 6).rotateX(-Math.PI / 2).scale(1, 0.75, 1).translate(0, 0.5, 0), r = rng(27), list: THREE.Matrix4[] = [], Q = new THREE.Quaternion(), E = new THREE.Euler();
  for (let i = 0; i < 4000 && list.length < 46; i++) {
    const x = -2600 + r() * 5600, z = -4000 + r() * 2600; if (terrain.height(x, z) > -14 || Math.abs(x - 1140) < 60) continue;
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), Q.setFromEuler(E.set(0, 0.7 + (r() - 0.5) * 1.5 + (r() < 0.5 ? Math.PI : 0), 0.16 + r() * 0.14, 'YXZ')), new THREE.Vector3().setScalar(1.25 + r() * 0.9)));
  }
  const cloth = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.9 }); cloth.colorNode = vec3(0.78, 0.76, 0.72); cloth.emissiveNode = (atmo.glow as N).mul(0.16); cloth.mrtNode = noInk;
  const white = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 }); white.colorNode = vec3(0.5, 0.49, 0.47); white.mrtNode = noInk;
  scatter(view, sail, cloth, list, 1500); scatter(view, hull, white, list, 1500);
  const wake = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), p: N = attribute('position', 'vec3'); wake.colorNode = mix(atmo.horizon as N, vec3(1), 0.25); wake.opacityNode = smoothstep(46, 0, p.z).mul(smoothstep(0, 0.35, p.x.abs().div(p.z.mul(0.11).add(0.8)))).mul(smoothstep(1, 0.8, p.x.abs().div(p.z.mul(0.11).add(0.8)))).mul(0.5); wake.mrtNode = lightOnly;
  scatter(view, new THREE.PlaneGeometry(12, 46, 8, 8).rotateX(-Math.PI / 2).translate(0, 0.25, 23), wake, list.map((m) => { const o = new THREE.Matrix4(), v = new THREE.Vector3().setFromMatrixPosition(m), e = new THREE.Euler().setFromRotationMatrix(m, 'YXZ'); return o.makeRotationY(e.y).setPosition(v); }), 1500);
}
