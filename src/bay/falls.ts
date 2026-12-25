// A waterfall in the redwoods: a mossy outcrop on the outside of a bend, so it stands straight ahead as you come down to it.
import * as THREE from 'three/webgpu';
import { attribute, float, instancedBufferAttribute, mix, mx_noise_float, normalWorldGeometry, smoothstep, time, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { RoadQuery } from '../core/types.ts';
import { clamp, fbm, lerp, noise3, rng, smoothstep as ss } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { lightOnly, noInk, type N } from './kit.ts';

/** The pool, and where you first see it from. */
const POOL = { s: 418, d: -19 }, SEEN = 325;
type P2 = readonly [number, number];
/** The rock from the pool up, over the top and down behind: forward, up. */
const FACE: readonly P2[] = [[-3.0, -1.2], [-3.5, 1.2], [-4.2, 4.4], [-4.9, 6.5], [-7.2, 7.0], [-7.7, 8.8], [-8.3, 12.6], [-9.4, 14.3], [-13, 14.8], [-18, 11], [-23, -1.5]];
/** The water, clear of the rock, and how wide it is. */
const WATER: readonly (readonly [number, number, number])[] = [[-13, 14.75, 0.8], [-9.6, 14.6, 1.0], [-8.2, 13.9, 1.15], [-7.3, 10.6, 1.3], [-6.7, 7.5, 1.5], [-5.2, 7.35, 1.9], [-4.1, 6.6, 1.8], [-3.1, 3.8, 2.0], [-2.3, 0.0, 2.3]];
const along = <T extends readonly number[]>(list: readonly T[], t: number): number[] => { const x = clamp(t, 0, 1) * (list.length - 1), i = Math.min(Math.floor(x), list.length - 2), f = x - i; return list[i].map((v, k) => lerp(v, list[i + 1][k], f)); };

function frame(road: RoadQuery) { const p = road.toWorld(POOL.s, POOL.d), v = road.toWorld(SEEN + 45, -3), turn = Math.atan2(v.x - p.x, v.z - p.z); return { x: p.x, y: road.shoulderHeight(POOL.s, POOL.d), z: p.z, turn }; }

/** True where a tree would stand in the water, on the rock face, or in front of the view. */
export function fallsClearing(road: RoadQuery): (x: number, z: number, low?: boolean) => boolean {
  const f = frame(road), a = road.toWorld(SEEN, 0), dx = f.x - a.x, dz = f.z - a.z, l2 = dx * dx + dz * dz, c = Math.cos(f.turn), s = Math.sin(f.turn);
  return (x, z, low = false) => {
    const px = x - f.x, pz = z - f.z, across = px * c - pz * s, front = px * s + pz * c;
    if (Math.abs(across) < (low ? 7 : 14) && front > -19 && front < (low ? 6 : 9)) return true;
    const t = ((x - a.x) * dx + (z - a.z) * dz) / l2; return !low && t > 0 && t < 1 && Math.abs((x - a.x) * dz - (z - a.z) * dx) / Math.sqrt(l2) < 4 + 7 * t;
  };
}

export function buildFalls(view: View, road: RoadQuery): THREE.Object3D {
  const f = frame(road), root = new THREE.Group(), r = rng(66); root.position.set(f.x, f.y, f.z); root.rotation.y = f.turn;
  // Rock: the profile above, lower towards the sides, broken into ledges.
  const NX = 84, NT = 66, pos: number[] = [], ix: number[] = [];
  for (let j = 0; j <= NT; j++) for (let i = 0; i <= NX; i++) {
    const x = (i / NX * 2 - 1) * 16, [z, y] = along(FACE, j / NT), side = Math.abs(x) / 16, tall = 1 - ss(0.28, 1.02, side + fbm(x * 0.16, 3, 1, 2) * 0.35), calm = ss(1.0, 3.2, Math.abs(x)), h = y > 0 ? y * (0.12 + 0.88 * tall) - 1.6 * (1 - tall) : y;
    const crag = fbm(x * 0.34, h * 0.42, z * 0.3, 4) * 2.6 + Math.abs(noise3(x * 0.9, h * 1.6, 7)) * 0.7, wall = z - 0.012 * -x * x;
    pos.push(x + noise3(h * 0.5, x * 0.4, 2) * 0.7 * calm, h + (noise3(x * 0.5, z * 0.5, 9) * 0.9) * calm * (y > 0 ? 1 : 0), wall + crag * calm - 0.55 * (1 - calm));
    if (i < NX && j < NT) { const a = j * (NX + 1) + i, b = a + NX + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
  const p: N = worldPos, stone = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), rough = mx_noise_float(p.mul(vec3(1.1, 2.6, 1.1))).mul(0.5).add(0.5), fine = mx_noise_float(p.mul(5)).mul(0.5).add(0.5), big = mx_noise_float(p.mul(0.45)).mul(0.5).add(0.5);
  const moss = smoothstep(0.30, 0.72, (normalWorldGeometry as N).y.add(big.sub(0.5).mul(1.1)).add(fine.mul(0.2)));
  stone.colorNode = mix(mix(vec3(0.030, 0.028, 0.030), vec3(0.135, 0.118, 0.105), rough.mul(0.65).add(fine.mul(0.35))), mix(vec3(0.022, 0.050, 0.010), vec3(0.085, 0.150, 0.026), fine), moss);
  stone.emissiveNode = (stone.colorNode as N).mul((atmo.horizon as N).mul(0.35).add((atmo.glow as N).mul((normalWorldGeometry as N).dot(atmo.glowDir as N).max(0)).mul(0.35)));
  const rock = new THREE.Mesh(g, stone); rock.receiveShadow = true; root.add(rock);
  // Boulders round the pool.
  const lump = new THREE.IcosahedronGeometry(1, 3), q = lump.attributes.position; for (let i = 0; i < q.count; i++) { const k = 0.85 + noise3(q.getX(i) * 1.7, q.getY(i) * 1.7, q.getZ(i) * 1.7 + 4) * 0.35; q.setXYZ(i, q.getX(i) * k, q.getY(i) * k * 0.7, q.getZ(i) * k); } lump.computeVertexNormals();
  const RIM = 26, stones = new THREE.InstancedMesh(lump, stone, RIM), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  for (let i = 0; i < RIM; i++) { const a = -0.35 + i / (RIM - 1) * (Math.PI + 0.7), k = 0.45 + r() * 0.65, w = 1 + (r() - 0.3) * 0.12; stones.setMatrixAt(i, M.compose(new THREE.Vector3(Math.cos(a) * 6.3 * w, -0.05, 0.6 + Math.sin(a) * 4.4 * w), Q.setFromEuler(E.set(r() * 0.5, r() * 6.3, 0)), new THREE.Vector3(k * 1.2, k * 0.8, k))); }
  stones.receiveShadow = true; root.add(stones);

  // Falling water: a sheet of streaks that breaks up towards its edges.
  const rows = 48, wp: number[] = [], wu: number[] = [], wi: number[] = []; let run = 0, last: number[] | null = null;
  for (let j = 0; j <= rows; j++) { const at = along(WATER, j / rows); if (last) run += Math.hypot(at[0] - last[0], at[1] - last[1]); last = at; for (let i = 0; i <= 6; i++) { const u = i / 3 - 1; wp.push(u * at[2] * 1.35, at[1], at[0] + (1 - u * u) * 0.28); wu.push(u, run); if (i < 6 && j < rows) { const a = j * 7 + i; wi.push(a, a + 7, a + 1, a + 1, a + 7, a + 8); } } }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute('flow', new THREE.Float32BufferAttribute(wu, 2)); wg.setIndex(wi); wg.computeVertexNormals();
  const light: N = (atmo.horizon as N).mul(0.62).add((atmo.zenith as N).mul(0.55)).add((atmo.glow as N).mul(0.05)), t: N = time, w: N = attribute('flow', 'vec2');
  const strands = mx_noise_float(vec3(w.x.mul(4.2), w.y.mul(0.34).sub(t.mul(2.3)), 1)).mul(0.6).add(mx_noise_float(vec3(w.x.mul(11), w.y.mul(0.75).sub(t.mul(4.6)), 5)).mul(0.4)).mul(0.5).add(0.5);
  const fall = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide }); fall.colorNode = light.mul(mix(vec3(0.34, 0.50, 0.56), vec3(1.25, 1.28, 1.28), smoothstep(0.30, 0.66, strands)));
  fall.opacityNode = smoothstep(1.0, 0.55, w.x.abs().add(strands.oneMinus().mul(0.55))).mul(0.96); fall.mrtNode = noInk;
  const sheet = new THREE.Mesh(wg, fall); sheet.renderOrder = 1; root.add(sheet);

  // Pool: dark and clear, with rings and foam spreading from where the water lands.
  const disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2).scale(6.6, 1, 5.2).translate(0, 0.16, 0.2), pm = new THREE.MeshBasicNodeMaterial(), o: N = attribute('position', 'vec3'), far = vec2(o.x, o.z.add(2.3)).length();
  const ring = far.mul(3.4).sub(t.mul(4.2)).add(mx_noise_float(p.mul(0.9)).mul(2.2)).sin().mul(0.5).add(0.5), froth = smoothstep(0.42, 0.72, mx_noise_float(vec3(o.x.mul(1.7), o.z.mul(1.7).sub(t.mul(0.5)), t.mul(0.5))).mul(0.5).add(0.5).add(smoothstep(4.6, 0.8, far).mul(0.55)).sub(0.12));
  pm.colorNode = light.mul(mix(mix(vec3(0.10, 0.20, 0.20), vec3(0.26, 0.42, 0.42), smoothstep(0.55, 0.95, ring).mul(smoothstep(8, 2, far))), vec3(1.1), froth)); pm.mrtNode = noInk; root.add(new THREE.Mesh(disc, pm));

  // Spray hanging over the pool.
  const PUFFS = 9, spot = new Float32Array(PUFFS * 4); for (let i = 0; i < PUFFS; i++) spot.set([(r() - 0.5) * 5.5, 0.5 + r() * 1.8, -1.8 + r() * 3, r() * 9], i * 4);
  const mist = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false }), a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(spot, 4) as N, 'vec4'), life: N = t.mul(0.22).add(a.w).fract(), u: N = (uv() as N).sub(0.5).mul(2);
  mist.positionNode = a.xyz.add(vec3(0, life.mul(2.6), life.mul(1.6))); mist.scaleNode = life.mul(3.2).add(2.2); mist.colorNode = light.mul(1.15);
  mist.opacityNode = smoothstep(1, 0.05, u.length().add(mx_noise_float(vec3(u.mul(1.6), a.w.add(t.mul(0.3)))).mul(0.4))).mul(life.mul(Math.PI).sin()).mul(float(0.34)); mist.mrtNode = lightOnly;
  const spray = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mist, PUFFS); for (let i = 0; i < PUFFS; i++) spray.setMatrixAt(i, new THREE.Matrix4()); spray.frustumCulled = false; spray.renderOrder = 3; root.add(spray);
  root.name = 'waterfall'; view.world.add(root); return root;
}
