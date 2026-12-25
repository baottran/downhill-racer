// Redwoods over the first kilometre, ferns at their feet, shafts of low sun between them, and dark clumps of cypress on the open hills.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, instanceIndex, mix, mx_noise_float, normalWorldGeometry, positionLocal, positionWorld, smoothstep, texture, time, uv, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { mountainShadow } from '../landscape/ground.ts';
import { GROVE, grove } from '../core/grove.ts';
import { fbm, lerp, noise3, rng } from '../core/noise.ts';
import { lightOnly, noInk, scatter, type N } from './kit.ts';

/** One drooping spray of needles, or a fern frond, drawn once. */
function spray(kind: 'needles' | 'fern'): THREE.CanvasTexture {
  const W = 256, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!, r = rng(kind === 'fern' ? 7 : 3);
  g.lineCap = 'round';
  const leaf = (x: number, y: number, a: number, len: number, wide: number, tone: number) => { g.strokeStyle = `rgb(${tone},${tone},${tone})`; g.lineWidth = wide; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.5 - len * 0.06, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke(); };
  if (kind === 'fern') for (let i = 0; i < 44; i++) { const t = i / 44, y = H - 8 - t * (H - 26), l = 112 * Math.sin(Math.min(1, t * 2.4 + 0.25) * Math.PI / 2) * (1 - t) ** 0.7 + 5; for (const s of [-1, 1]) leaf(W / 2, y, -Math.PI / 2 + s * 1.12, l, 8 - t * 4, 130 + r() * 110); }
  else for (let i = 0; i < 26; i++) { // side twigs, each with its own needles
    const t = i / 26, y = H - 6 - t * (H - 40), l = (118 * (1 - t * 0.75)) * (0.65 + r() * 0.4);
    for (const s of [-1, 1]) { const a = -Math.PI / 2 + s * (0.95 + r() * 0.3); for (let k = 0; k < 11; k++) { const q = (k + 0.4) / 11, x = W / 2 + Math.cos(a) * l * q, yy = y + Math.sin(a) * l * q + q * q * 16, tone = 105 + r() * 130; for (const e of [-1, 1]) leaf(x, yy, a + e * (0.75 + r() * 0.3), 20 * (1 - q * 0.45), 5.5, tone); } }
  }
  g.strokeStyle = 'rgb(90,90,90)'; g.lineWidth = 5; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, 20); g.stroke();
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t;
}

/** Sunlight coming through leaves when you look towards it. */
const through: N = (positionWorld as N).sub(cameraPosition).normalize().dot(atmo.glowDir as N).max(0).pow(3);
function leaves(kind: 'needles' | 'fern', dark: N, light: N): THREE.Material {
  const t: N = texture(spray(kind)), m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.85, alphaTest: 0.3 }), depth: N = attribute('shade', 'float');
  const clump = mx_noise_float((worldPos as N).mul(0.16)).mul(0.5).add(0.5), c: N = mix(dark, light, t.r.mul(0.55).add(clump.mul(0.5)).sub(0.05).clamp()).mul(depth);
  m.colorNode = vec4(c, t.a.mul(1.25)); m.mrtNode = noInk;
  m.emissiveNode = c.mul(atmo.glow as N).mul((through as N).mul(smoothstep(0.35, 0.8, clump)).mul(1.5));
  m.normalNode = (cameraViewMatrix as N).mul(vec4((normalWorldGeometry as N).mul(0.45).add(vec3(0, 0.85, 0)), 0)).xyz.normalize();
  const sway: N = (time as N).mul(0.9).add(float(instanceIndex as N).mul(2.1)); m.positionNode = (positionLocal as N).add(vec3(sway.sin(), 0, sway.mul(0.7).cos()).mul(kind === 'fern' ? 0.02 : 0.10).mul((uv() as N).y));
  (m as N).receivedShadowNode = mountainShadow; return m;
}

/** A card bent along its length, growing from the origin along +z and sagging. shade: darker near the trunk and lower down. */
function card(len: number, wide: number, droop: number, shade: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(wide, len, 1, 2), p = g.attributes.position, s = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) { const t = p.getY(i) / len + 0.5; p.setXYZ(i, p.getX(i), -droop * len * t * t + 0.10 * len * t, t * len); s[i] = shade * (0.55 + 0.45 * t); }
  g.setAttribute('shade', new THREE.BufferAttribute(s, 1)); g.computeVertexNormals(); return g;
}

function redwood(seed: number, far: boolean): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; height: number } {
  const r = rng(seed), H = 50 + r() * 16, R = 0.95 + r() * 0.75, sides = far ? 7 : 14, rings = far ? 4 : 12, trunk = new THREE.CylinderGeometry(1, 1, H, sides, rings, true).translate(0, H / 2, 0), p = trunk.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = Math.max(0, p.getY(i)), t = Math.min(1, y / H), a = Math.atan2(p.getZ(i), p.getX(i)), flare = 1 + 0.75 * Math.exp(-y / 1.7), flute = far ? 1 : 1 + 0.10 * Math.sin(a * 5 + seed) * Math.exp(-y / 9) + 0.05 * Math.sin(a * 9 + 1.3 * seed);
    const k = R * flare * flute * (1 - 0.82 * t ** 1.15); p.setXYZ(i, Math.cos(a) * k + Math.sin(t * 3 + seed) * 0.25 * t, y, Math.sin(a) * k);
  }
  trunk.computeVertexNormals();
  const cards: THREE.BufferGeometry[] = [], count = far ? 20 : 54;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1), y = H * lerp(0.30, 0.985, t ** 0.9), len = lerp(7.4, 1.8, t) * (0.75 + r() * 0.45) * (far ? 1.35 : 1);
    cards.push(card(len, len * (far ? 0.95 : 0.66), 0.25 + r() * 0.3, lerp(0.5, 1.0, t)).rotateZ((r() - 0.5) * 0.7).rotateY(i * 2.399 + r() * 0.6).translate(0, y, 0));
  }
  return { trunk, crown: mergeGeometries(cards)!, height: H };
}
/** Wind-shaped cypress: broad, flat-topped, dense. */
function cypress(seed: number): THREE.BufferGeometry {
  const r = rng(seed), cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) { const t = i / 45, y = lerp(1.0, 8.6, t), len = lerp(3.6, 2.6, t) * (0.8 + r() * 0.5); cards.push(card(len, len * 0.95, -0.1 + r() * 0.3 - t * 0.35, lerp(0.45, 1, t)).rotateZ((r() - 0.5) * 1.2).rotateY(i * 2.399 + r()).translate((r() - 0.3) * 1.5 * t, y, (r() - 0.5) * t)); }
  return mergeGeometries(cards)!;
}

export function buildTrees(view: View, road: RoadQuery, terrain: TerrainQuery): void {
  const bark = new THREE.MeshStandardNodeMaterial({ roughness: 1 }), p: N = worldPos, ridge = mx_noise_float(vec3(p.x.mul(3.4), p.y.mul(0.16), p.z.mul(3.4))).mul(0.5).add(0.5), age = mx_noise_float(p.mul(0.35)).mul(0.5).add(0.5);
  bark.colorNode = mix(vec3(0.030, 0.014, 0.009), vec3(0.20, 0.090, 0.050), smoothstep(0.25, 0.8, ridge)).mul(age.mul(0.7).add(0.6)); (bark as N).receivedShadowNode = mountainShadow;
  bark.emissiveNode = (bark.colorNode as N).mul(atmo.glow as N).mul((normalWorldGeometry as N).dot(atmo.glowDir as N).max(0)).mul(smoothstep(0.42, 0.62, mx_noise_float(p.mul(vec3(0.11, 0.05, 0.11))).mul(0.5).add(0.5))).mul(0.9); // patches of low sun
  const green = leaves('needles', vec3(0.008, 0.017, 0.007), vec3(0.060, 0.095, 0.026)), fernMat = leaves('fern', vec3(0.018, 0.040, 0.010), vec3(0.120, 0.190, 0.040)), dark = leaves('needles', vec3(0.007, 0.015, 0.008), vec3(0.045, 0.066, 0.024));
  const kinds = [11, 12, 13, 14].map((s) => redwood(s, false)), backs = [15, 16].map((s) => redwood(s, true)), r = rng(404);
  const near: THREE.Matrix4[][] = kinds.map(() => []), far: THREE.Matrix4[][] = backs.map(() => []), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), V = new THREE.Vector3();
  const stand = (x: number, y: number, z: number, k: number, lean = 0.03, ky = k) => new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromEuler(E.set((r() - 0.5) * lean, r() * 6.283, (r() - 0.5) * lean)), V.set(k, ky, k));
  const G = GROVE, CELL = 8.2;
  for (let x = G.x - G.wide; x < G.x + G.wide; x += CELL) for (let z = G.z0 - 40; z < G.z1; z += CELL) {
    const X = x + r() * CELL * 0.9, Z = z + r() * CELL * 0.9, pick = r(), w = grove(X, Z), n = road.nearest(X, Z), a = n.dist, behind = Z > 230 && Math.abs(X - 3200) < 10;
    if (a < 8.4 || behind || r() > w * (a < 22 ? 0.72 : 0.5)) continue;
    const y = terrain.height(X, Z) - 0.7, k = 0.72 + r() * 0.55;
    if (a < 58) near[Math.floor(pick * kinds.length)].push(stand(X, y, Z, k)); else far[Math.floor(pick * backs.length)].push(stand(X, y, Z, k));
  }
  kinds.forEach((t, i) => { scatter(view, t.trunk, bark, near[i], 90); scatter(view, t.crown, green, near[i], 90); }); backs.forEach((t, i) => { scatter(view, t.trunk, bark, far[i], 160); scatter(view, t.crown, green, far[i], 160); });

  // Ferns and saplings crowd the verge.
  const parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 9; i++) parts.push(card(1.15, 0.42, 0.55 + (i % 3) * 0.15, 1).rotateX(-0.55 - (i % 2) * 0.25).rotateY(i * 0.698 + (i % 2) * 0.3));
  const fern = mergeGeometries(parts)!, ferns: THREE.Matrix4[] = [];
  for (let s = 0; s < 1175; s += 0.42) for (const side of [-1, 1]) {
    const d = side * (5.9 + r() ** 1.7 * 17), w = road.toWorld(s, d), lush = noise3(w.x * 0.07, 4, w.z * 0.07) * 0.5 + 0.5; if (r() > lush * 1.25 * grove(w.x, w.z)) continue;
    ferns.push(stand(w.x, road.shoulderHeight(s, d) - 0.05, w.z, 0.7 + r() * 0.9, 0.3));
  }
  scatter(view, fern, fernMat, ferns, 60);

  // Cypress in the folds of the headlands and along the city shore; coyote brush everywhere.
  const trees = [cypress(5), cypress(6)], lots: THREE.Matrix4[][] = [[], []], bushes: THREE.Matrix4[] = [];
  for (let i = 0; i < 26000 && lots[0].length + lots[1].length < 1500; i++) {
    const city = i % 3 === 0, x = city ? 700 + r() * 1100 : 700 + r() * 3100, z = city ? -3900 - r() * 1500 : -2450 + r() * 2300, y = terrain.height(x, z); if (y < 6) continue;
    const fold = fbm(x / 210, 31, z / 210, 3), n = road.nearest(x, z); if (n.dist < 13 || grove(x, z) > 0.02 || fold < (city ? -0.05 : 0.13)) continue;
    if (n.d > 0 && n.dist < 170 && !city && y > road.sample(n.s).y - 15) continue; // never in front of the view
    lots[i % 2].push(stand(x, y - 0.4, z, 0.8 + r() * 0.75, 0.12));
  }
  trees.forEach((g, i) => scatter(view, g, dark, lots[i], 400));
  const lump = new THREE.IcosahedronGeometry(1, 2), q = lump.attributes.position; for (let i = 0; i < q.count; i++) { const x = q.getX(i), y = q.getY(i), z = q.getZ(i), k = 0.82 + noise3(x * 2.3 + 5, y * 2.3, z * 2.3) * 0.42; q.setXYZ(i, x * k, Math.max(y * k * 0.75, -0.2), z * k); } lump.computeVertexNormals();
  for (let s = 1120; s < road.span![0] - 4; s += 0.8) for (const side of [-1, 1] as const) {
    const e = road.edge(s, side), wall = e.type === 'rock', a = e.offset + (wall ? 0.2 : 1.0) + r() ** 2 * 26, w = road.toWorld(s, side * a), lush = fbm(w.x * 0.03, 9, w.z * 0.03, 3); if (wall ? r() > 0.05 : lush < 0.02 || r() > 0.55 || a > road.extent(s, side) - 1) continue;
    const k = wall ? 0.3 + r() * 0.3 : 0.35 + r() ** 2 * 1.1; bushes.push(stand(w.x, road.shoulderHeight(s, side * (wall ? e.offset : a)) + 0.02, w.z, k, 0.3, k * (0.6 + r() * 0.35)));
  }
  const brush = new THREE.MeshStandardNodeMaterial({ roughness: 1 }), speck = mx_noise_float((worldPos as N).mul(9)).mul(0.5).add(0.5), tone = mx_noise_float((worldPos as N).mul(0.8)).mul(0.5).add(0.5);
  brush.colorNode = mix(vec3(0.016, 0.026, 0.009), mix(vec3(0.075, 0.095, 0.028), vec3(0.17, 0.12, 0.045), smoothstep(0.55, 0.75, tone)), speck.mul((normalWorldGeometry as N).y.mul(0.5).add(0.5))); (brush as N).receivedShadowNode = mountainShadow; brush.mrtNode = noInk;
  scatter(view, lump, brush, bushes, 120);
}

/** Beams of low sun slanting down between the trunks, brightest when you look towards the sun. */
export function buildShafts(view: View, road: RoadQuery): void {
  const [gx, , gz] = [0.62, 0, -0.78], r = rng(88), geo = new THREE.PlaneGeometry(1, 1, 1, 6), list: THREE.Matrix4[] = [], along = new THREE.Vector3(gx, 0.62, gz).normalize(), X = new THREE.Vector3(), Z = new THREE.Vector3();
  for (let s = 20; s < 1120; s += 7) {
    const w = road.toWorld(s, (r() - 0.5) * 34), long = 34 + r() * 16, wide = 3 + r() * 5;
    X.set(-gz, 0, gx).applyAxisAngle(along, (r() - 0.5) * 1.6).normalize(); Z.crossVectors(X, along);
    const m = new THREE.Matrix4().makeBasis(X.clone().multiplyScalar(wide), along.clone().multiplyScalar(long), Z.clone()); m.setPosition(w.x + along.x * long * 0.45, w.y + along.y * long * 0.45, w.z + along.z * long * 0.45); list.push(m);
  }
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }), u: N = uv(), away = (positionWorld as N).sub(cameraPosition).length();
  const soft = (u.x as N).mul(Math.PI).sin().pow(2.2).mul(smoothstep(0, 0.25, u.y)).mul(smoothstep(1, 0.55, u.y));
  const dust = mx_noise_float((worldPos as N).mul(0.35).add(vec3(0, (time as N).mul(0.12), 0))).mul(0.3).add(0.8);
  m.colorNode = (atmo.glow as N).mul(soft).mul(dust).mul((through as N).mul(0.17).add(0.020)).mul(smoothstep(11, 22, away)).mul(smoothstep(190, 90, away)); m.maskNode = away.greaterThan(11); // never in front of the rider: it would hide how they move
  m.mrtNode = lightOnly; scatter(view, geo, m, list, 120);
}
