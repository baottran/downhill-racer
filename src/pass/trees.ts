// Cedars over the shrine road and on the slopes, cherry trees arching over the blossom road, and their petals coming down.
import { detail, GRAIN } from '../render/detail.ts';
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, Fn, fract, instanceIndex, mix, mrt, mx_noise_float, normalWorldGeometry, positionGeometry, positionLocal, smoothstep, texture, time, uniform, uv, varying, vec3, vec4 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FrameInfo, RoadQuery, TerrainQuery } from '../core/types.ts';
import { grove, GROVE } from '../core/grove.ts';
import { PLAIN } from '../core/plain.ts';
import { fbm, lerp, noise3, rng, smoothstep as ss } from '../core/noise.ts';
import { headlight } from '../corridor/contact.ts';
import { mountainShadow } from '../landscape/ground.ts';
import type { View } from '../render/pipeline.ts';
import { worldPos } from '../render/sky.ts';
import { noInk, scatter, type N } from '../bay/kit.ts';
import { card, leaves, redwood } from '../bay/redwoods.ts';
import { footing, planted } from './kit.ts';
import { MISTY } from './mist.ts';
import { hallClearing } from './shrine.ts';

/** The cherry-lined stretch, metres along the road. */
export const BLOSSOM: readonly [number, number] = [985, 1880];

/** Sprays of five-petalled flowers. */
function flowers(): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d')!, r = rng(310);
  for (let i = 0; i < 62; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 104, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, k = 12 + r() * 9, t = 150 + r() * 105, turn = r() * 6.283; g.fillStyle = `rgb(${t},${t},${t})`;
    for (let q = 0; q < 5; q++) { const b = turn + q * 1.2566; g.beginPath(); g.ellipse(x + Math.cos(b) * k * 0.62, y + Math.sin(b) * k * 0.62, k * 0.56, k * 0.40, b, 0, 6.283); g.fill(); }
    g.fillStyle = 'rgb(70,70,70)'; g.beginPath(); g.arc(x, y, k * 0.2, 0, 6.283); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}
/** A dark trunk that forks low and spreads wide, with clouds of blossom along the limbs. About 8 m tall and 11 m across. */
function cherry(seed: number, far: boolean, round = false): { wood: THREE.BufferGeometry; cloud: THREE.BufferGeometry; sprays: THREE.BufferGeometry | null } {
  const r = rng(seed), wood: THREE.BufferGeometry[] = [], clouds: THREE.BufferGeometry[] = [], cards: THREE.BufferGeometry[] = [], V = THREE.Vector3;
  const limb = (path: (t: number) => THREE.Vector3, r0: number, r1: number, n: number) => { const g = new THREE.CylinderGeometry(1, 1, 1, far ? 4 : 7, n, true), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getY(i) + 0.5, c = path(t), k = lerp(r0, r1, t); p.setXYZ(i, c.x + p.getX(i) * k, c.y, c.z + p.getZ(i) * k); } g.computeVertexNormals(); wood.push(g); };
  const fork = 2.1 + r() * 0.5, bend = (r() - 0.5) * 0.8; limb((t) => new V(Math.sin(t * 2.4) * bend, fork * t, Math.sin(t * 1.9 + 1) * 0.2 - 0.17), 0.40, 0.27, 3);
  const cloud = (at: THREE.Vector3, wide: number, i: number) => {
    const g = mergeVertices(new THREE.IcosahedronGeometry(1, far ? 1 : 2).deleteAttribute('uv').deleteAttribute('normal')), p = g.attributes.position, shade = new Float32Array(p.count);
    for (let j = 0; j < p.count; j++) { const x = p.getX(j), y = p.getY(j), z = p.getZ(j), k = 0.78 + noise3(x * 2.1 + i * 7, y * 2.1 + seed, z * 2.1) * 0.5; p.setXYZ(j, at.x + x * k * wide, at.y + y * k * wide * (round ? 0.85 : y > 0 ? 0.62 : 0.42), at.z + z * k * wide); shade[j] = lerp(0.55, 1, ss(-0.7, 0.6, y)); }
    g.computeVertexNormals(); g.setAttribute('shade', new THREE.BufferAttribute(shade, 1)); clouds.push(g);
    if (!far) for (let c = 0; c < 7; c++) { const b = c * 0.898 + r(), l = wide * (0.75 + r() * 0.35), q = card(l, l, -0.1 + r() * 0.35, 1).rotateZ((r() - 0.5) * 1.2).rotateY(Math.PI / 2 - b).translate(at.x + Math.cos(b) * wide * 0.52, at.y + (r() - 0.45) * wide * 0.55, at.z + Math.sin(b) * wide * 0.52); cards.push(q); }
  };
  const limbs = far ? 5 : 6;
  for (let i = 0; i < limbs; i++) {
    const a = i / limbs * 6.283 + r() * 0.6, out = round ? 1.7 + r() * 1.0 : 3.3 + r() * 1.3, up = round ? 1.0 + i * 0.95 : 3.0 + r() * 2.0, path = (t: number) => new V(Math.cos(a) * out * t ** 0.85 + Math.sin(2.4) * bend, fork - 0.1 + up * t ** 1.25, Math.sin(a) * out * t ** 0.85);
    limb(path, 0.21, 0.05, far ? 2 : 4); cloud(path(1).add(new V(0, 0.2, 0)), 1.9 + r() * 0.5, i); if (!far) { cloud(path(0.62).add(new V((r() - 0.5) * 1.4, 0.8, (r() - 0.5) * 1.4)), 1.35 + r() * 0.4, i + 9); }
  }
  cloud(new V(0, fork + (round ? 5.4 : 4.4), 0), round ? 2.1 : 2.6, 20); if (round) cloud(new V(0, fork + 2.9, 0), 2.6, 21); return { wood: mergeGeometries(wood)!, cloud: mergeGeometries(clouds)!, sprays: cards.length ? mergeGeometries(cards)! : null };
}
/** Blossom or leaves: moonlit on top, glowing pink where lanterns and lamps light it from below. */
function blossom(map?: N, dark: N = vec3(0.34, 0.085, 0.155), light: N = vec3(0.90, 0.56, 0.66), glow = 1): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: map ? THREE.DoubleSide : THREE.FrontSide, alphaTest: map ? 0.35 : 0 }), p: N = worldPos, shade: N = attribute('shade', 'float');
  const clump: N = mx_noise_float(p.mul(0.9)).mul(0.5).add(0.5), bits: N = map ? map.r : mx_noise_float(p.mul(6.5)).mul(0.6).add(mx_noise_float(p.mul(15)).mul(0.4)).mul(0.6).add(0.5).clamp();
  const c: N = mix(dark, light, bits.mul(0.7).add(clump.mul(0.45)).sub(0.1).clamp()).mul(shade);
  m.colorNode = map ? vec4(c, map.a) : c; const below: N = (normalWorldGeometry as N).y.mul(-0.35).add(0.62);
  m.emissiveNode = c.mul(vec3(1.0, 0.60, 0.50).mul(map ? float(0.36 * glow) : below.mul(0.42 * glow)).add((headlight as N).mul(0.8)));
  if (map) { m.normalNode = (cameraViewMatrix as N).mul(vec4((normalWorldGeometry as N).mul(0.4).add(vec3(0, 0.7, 0)), 0)).xyz.normalize(); const w: N = (time as N).add(float(instanceIndex as N).mul(1.7)); m.positionNode = (positionLocal as N).add(vec3(w.sin(), 0, w.mul(0.8).cos()).mul(0.05).mul((uv() as N).y)); }
  m.mrtNode = noInk; (m as N).receivedShadowNode = (dark: N) => mountainShadow(dark.mul(0.55).add(0.45)); return m; // petals let light through
}

export function buildTrees(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const r = rng(1192), stand = footing(road, terrain), clear = hallClearing(road), p: N = worldPos;
  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 1 }), ridge = mx_noise_float(vec3(p.x.mul(3.4), p.y.mul(0.16), p.z.mul(3.4))).mul(0.5).add(0.5), c: N = mix(vec3(0.030, 0.017, 0.013), vec3(0.17, 0.085, 0.055), smoothstep(0.25, 0.8, ridge));
  bark.colorNode = c; bark.emissiveNode = c.mul((headlight as N).add(vec3(1, 0.5, 0.2).mul(0.10))); (bark as N).receivedShadowNode = mountainShadow; detail(bark, GRAIN.bark);
  const green = leaves('needles', vec3(0.006, 0.018, 0.014), vec3(0.040, 0.085, 0.050)), fernMat = leaves('fern', vec3(0.014, 0.040, 0.016), vec3(0.085, 0.165, 0.055));
  const kinds = [21, 22, 23].map((s) => redwood(s, false)), backs = [25, 26].map((s) => redwood(s, true)), near: THREE.Matrix4[][] = kinds.map(() => []), far: THREE.Matrix4[][] = backs.map(() => []), slopes: THREE.Matrix4[][] = backs.map(() => []);
  const E = new THREE.Euler(), Q = new THREE.Quaternion(), tree = (x: number, y: number, z: number, k: number, lean = 0.03) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), Q.setFromEuler(E.set((r() - 0.5) * lean, r() * 6.283, (r() - 0.5) * lean)), new THREE.Vector3(k, k, k));
  const G = GROVE, CELL = 8.6;
  for (let x = G.x - G.wide; x < G.x + G.wide; x += CELL) for (let z = G.z0 - 40; z < G.z1; z += CELL) {
    const X = x + r() * CELL * 0.9, Z = z + r() * CELL * 0.9, pick = r(), n = road.nearest(X, Z), a = n.dist; if (a < 8.8 || (Z > 330 && Math.abs(X) < 10) || r() > grove(X, Z) * (a < 24 ? 0.66 : a < 70 ? 0.46 : 0.28) || clear(X, Z)) continue;
    const m = tree(X, terrain.height(X, Z) - 0.7, Z, 0.55 + r() * 0.35); if (a < 55) near[Math.floor(pick * kinds.length)].push(m); else far[Math.floor(pick * backs.length)].push(m);
  }
  const bends = road.corners.filter((c) => c.radius < 40); // no trees between stacked legs: the next bend must show
  // On the open mountain: cedars in the folds, never between the road and the view.
  for (let i = 0, put = 0; i < 40000 && put < 2300; i++) {
    const x = -1000 + r() * 2100, z = 500 - r() * 4600, n = road.nearest(x, z); if (n.dist < 15 || grove(x, z) > 0.02 || fbm(x / 170, 31, z / 170, 3) < -0.02) continue;
    const y = terrain.height(x, z), k = 0.28 + r() * 0.24; if (y < PLAIN.y + 6 || ((n.d > 0 || y < road.sample(n.s).y) && n.dist < 420 && y + k * 58 > road.sample(n.s).y - n.dist * 0.06) || (n.s > BLOSSOM[0] - 10 && n.s < BLOSSOM[1] + 10 && n.dist < 42) || (n.dist < 40 && bends.some((c) => n.s > c.start - 90 && n.s < c.end + 90)) || clear(x, z)) continue;
    slopes[put++ % backs.length].push(tree(x, y - 0.6, z, k));
  }
  kinds.forEach((t, i) => { scatter(view, t.trunk, bark, near[i], 90); scatter(view, t.crown, green, near[i], 90); }); backs.forEach((t, i) => { scatter(view, t.trunk, bark, far[i], 160); scatter(view, t.crown, green, far[i], 160); scatter(view, t.crown, green, slopes[i], 420); });
  // Ferns along the shrine road.
  const parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 9; i++) parts.push(card(1.15, 0.42, 0.55 + (i % 3) * 0.15, 1).rotateX(-0.55 - (i % 2) * 0.25).rotateY(i * 0.698 + (i % 2) * 0.3));
  const ferns: THREE.Matrix4[] = []; for (let s = 0; s < 1000; s += 0.5) for (const side of [-1, 1]) { const d = side * (6.9 + r() ** 1.7 * 15), w = road.toWorld(s, d); if (r() < (noise3(w.x * 0.07, 4, w.z * 0.07) * 0.5 + 0.5) * 1.1 * grove(w.x, w.z) && !clear(w.x, w.z)) ferns.push(tree(w.x, road.shoulderHeight(s, d) - 0.05, w.z, 0.6 + r() * 0.8, 0.3)); }
  for (const o of scatter(view, mergeGeometries(parts)!, fernMat, ferns, 60)) o.userData.reach = 170;

  // Cherry trees: a close row on each side whose crowns meet over the road, a looser one behind, and more scattered over the hillside.
  const cherries = [41, 42, 43].map((s) => cherry(s, false)), hazy = [44, 45].map((s) => cherry(s, true)), row: THREE.Matrix4[][] = cherries.map(() => []), back: THREE.Matrix4[][] = hazy.map(() => []); let n = 0;
  const put = (s: number, d: number, k: number, close: boolean) => { const w = road.toWorld(s, d); if (clear(w.x, w.z) || road.nearest(w.x, w.z).dist < 7) return; const m = planted(road, stand(s, d) - 0.15, s, d, r() * 6.283, k); (close ? row[n++ % cherries.length] : back[n++ % hazy.length]).push(m); };
  for (const side of [-1, 1] as const) for (let s = BLOSSOM[0] + (side > 0 ? 4 : 0); s < BLOSSOM[1]; s += 8.2) if (road.edge(s, side).type === 'verge' && !(s > 1655 && s < 1850 && side > 0)) { put(s + r() * 2, side * (7.7 + r() * 0.7), 0.98 + r() * 0.24, true); if (r() < 0.72) put(s + 4 + r() * 3, side * (15 + r() * 5), 0.95 + r() * 0.3, false); if (r() < 0.45) put(s + r() * 8, side * (24 + r() * 8), 0.9 + r() * 0.3, false); }
  for (let i = 0; i < 380; i++) { const s = BLOSSOM[0] - 40 + r() * (BLOSSOM[1] - BLOSSOM[0] + 60), d = -(38 + r() ** 1.5 * 210); const w = road.toWorld(s, d); if (road.nearest(w.x, w.z).dist > 34 && grove(w.x, w.z) < 0.02) put(s, d, 0.9 + r() * 0.5, false); }
  for (const [a, b, side, out] of [[3860, 4090, -1, 7.8], [5190, 5560, -1, 9], [5190, 5560, 1, 9.5], [6000, 6240, -1, 9], [6008, 6240, 1, 9.5]] as const) for (let s = a; s < b; s += 21 + r() * 16) if (road.edge(s, side).type === 'verge') put(s, side * (out + r() * 2.5), 0.9 + r() * 0.3, true); // a few more further down
  // Leafy trees in the misty bends: outside the rail and up on the cuttings, sparse enough to see the road below.
  const oaks = [61, 62].map((s) => cherry(s, false, true)), wild: THREE.Matrix4[][] = oaks.map(() => []), stackBends = bends.filter((c) => c.start > MISTY[0] - 30 && c.end < MISTY[1]);
  for (let s = MISTY[0]; s < MISTY[1]; s += 7 + r() * 9) for (const side of [-1, 1] as const) {
    const e = road.edge(s, side).type, turn = stackBends.some((c) => s > c.start && s < c.end); if (e === 'verge' || r() < (e === 'rock' ? 0.45 : turn ? 0.35 : 0.7)) continue; const d = side * (e === 'rock' ? 10.5 + r() * 5 : 8.5 + r() * 7), w = road.toWorld(s, d); if (road.nearest(w.x, w.z).dist < 8) continue;
    const y = stand(s, d); wild[Math.floor(r() * 2)].push(planted(road, y - 0.3, s, d, r() * 6.283, e === 'rock' ? 0.55 + r() * 0.35 : 0.7 + r() * 0.3));
  }
  const leafDark = vec3(0.012, 0.034, 0.026), leafLight = vec3(0.075, 0.150, 0.080), leafCloud = blossom(undefined, leafDark, leafLight, 0.12), leafSpray = blossom(texture(flowers()), leafDark, leafLight, 0.12);
  const cloudMat = blossom(), sprayMat = blossom(texture(flowers())), dark = new THREE.MeshStandardNodeMaterial({ roughness: 1 }), wood: N = mix(vec3(0.020, 0.013, 0.014), vec3(0.085, 0.055, 0.050), mx_noise_float(p.mul(vec3(2, 9, 2))).mul(0.5).add(0.5));
  dark.colorNode = wood; dark.emissiveNode = wood.mul((headlight as N).add(vec3(1, 0.62, 0.42).mul(0.30))); (dark as N).receivedShadowNode = mountainShadow; detail(dark, GRAIN.wood);
  oaks.forEach((t, i) => { scatter(view, t.wood, dark, wild[i], 90); scatter(view, t.cloud, leafCloud, wild[i], 90); for (const o of scatter(view, t.sprays!, leafSpray, wild[i], 90)) o.userData.reach = 170; });
  cherries.forEach((t, i) => { scatter(view, t.wood, dark, row[i], 80); scatter(view, t.cloud, cloudMat, row[i], 80); for (const o of scatter(view, t.sprays!, sprayMat, row[i], 80)) o.userData.reach = 170; }); hazy.forEach((t, i) => { scatter(view, t.wood, dark, back[i], 160); scatter(view, t.cloud, cloudMat, back[i], 160); });
}

/** Petals drifting down round the camera, thickest under the trees. */
export function createPetals(view: View) {
  const COUNT = 1500, BOX = new THREE.Vector3(36, 10, 36), r = rng(12), g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 0, 0.75, 0.25, 1, 0, 0, 0, -0.75, 0.25], 3)); g.setIndex([0, 2, 1, 0, 3, 2]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, () => r()), 4)); g.instanceCount = COUNT;
  const shift = uniform(new THREE.Vector3()), amount = uniform(0), m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), seed: N = attribute('seed', 'vec4' as 'vec3'), t: N = (time as N).mul(seed.w.mul(2).add(1.6)).add(seed.x.mul(40));
  const rel: N = (fract as N)(seed.xyz.sub(shift)).sub(0.5).mul(vec3(BOX.x, BOX.y, BOX.z)), away: N = rel.length(), show: N = smoothstep(1.6, 3.0, away).mul(smoothstep(18, 13, away)).mul(smoothstep(seed.w, seed.w.add(0.1), amount));
  m.vertexNode = (Fn as N)(() => {
    const q: N = (positionGeometry as N).mul(float(0.045).add(seed.y.mul(0.03)).max(away.mul(0.0028))).mul(show), a: N = t, b: N = t.mul(0.73).add(seed.z.mul(6)); // tumbling
    const u: N = vec3(q.x.mul(a.cos()).sub(q.z.mul(a.sin())), q.y, q.x.mul(a.sin()).add(q.z.mul(a.cos()))), v: N = vec3(u.x, u.y.mul(b.cos()).sub(u.z.mul(b.sin())), u.y.mul(b.sin()).add(u.z.mul(b.cos())));
    return (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul((vec4 as N)((cameraPosition as N).add(rel).add(vec3(t.mul(0.6).sin(), 0, t.mul(0.5).cos()).mul(0.35)).add(v), 1)));
  })();
  m.colorNode = mix(vec3(0.42, 0.17, 0.24), vec3(0.80, 0.46, 0.55), varying(seed.y) as N) as N; m.mrtNode = mrt({ velocity: vec4(0, 0, 1, float(0)) }) as N;
  const mesh = new THREE.Mesh(g, m), part = (v: number) => v - Math.floor(v); mesh.frustumCulled = false; mesh.name = 'petals'; view.scene.add(mesh);
  return { update({ ride, time: now, paused }: FrameInfo) {
    const k = ss(BLOSSOM[0] - 70, BLOSSOM[0] + 40, ride.s) * (1 - ss(BLOSSOM[1], BLOSSOM[1] + 160, ride.s)) + 0.12 * ss(3780, 3860, ride.s); amount.value = k * 1.1; mesh.visible = k > 0.01; if (paused || !mesh.visible) return;
    const o = view.world.position, c = view.camera.position; shift.value.set(part((c.x - o.x + now * 0.9) / BOX.x), part((c.y + now * 0.85) / BOX.y), part((c.z - o.z - now * 0.5) / BOX.z));
  } };
}
