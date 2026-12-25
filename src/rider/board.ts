// The longboard: deck, trucks and wheels in one skinned mesh, so it is a single draw.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { track } from '../core/track.ts';
import { flatPaint } from '../render/cartoon.ts';
import type { Vec3 } from '../core/types.ts';

/** Metres. Nose is towards -z. `top` is where the shoes stand. */
export const DECK = { length: 0.99, half: 0.122, top: 0.118, wheel: 0.037, axle: 0.335, track: 0.098 };
const PARTS = ['deck', 'truckFront', 'truckBack', 'wheelFL', 'wheelFR', 'wheelBL', 'wheelBR'] as const;
const GRIP = [0.018, 0.018, 0.02], WOOD = [0.42, 0.22, 0.085], UNDER = [0.46, 0.13, 0.03], METAL = [0.36, 0.37, 0.39], URETHANE = track.snow ? [0.70, 0.62, 0.42] : [0.80, 0.115, 0.022], CORE = [0.05, 0.05, 0.06];

function deck(): THREE.BufferGeometry {
  const L = DECK.length / 2, nz = 44, nx = 10, pos: number[] = [], col: number[] = [], rough: number[] = [], index: number[] = [];
  // Pointed-round nose, slight wheel-bite cutaway, softer tail.
  const half = (t: number) => { const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), t < 0 ? 5 : 7)), 0.5); return DECK.half * e * (1 - 0.12 * Math.exp(-(((Math.abs(t) - 0.7) / 0.13) ** 2))); };
  const height = (u: number, t: number) => DECK.top - 0.006 + 0.011 * u * u * (1 - 0.6 * t * t) + 0.03 * Math.max(0, Math.abs(t) - 0.8) ** 1.4 * 4;
  const face = (up: boolean) => {
    const base = pos.length / 3;
    for (let i = 0; i <= nz; i++) for (let k = 0; k <= nx; k++) {
      const t = -Math.cos((i / nz) * Math.PI), u = (k / nx) * 2 - 1; pos.push(u * half(t), height(u, t) - (up ? 0 : 0.0125), t * L);
      const stripe = !up && Math.abs(u - t * 0.5) < 0.22; const c = up ? GRIP : stripe ? [0.75, 0.55, 0.2] : UNDER; col.push(...c); rough.push(up ? 0.97 : 0.4);
    }
    for (let i = 0; i < nz; i++) for (let k = 0; k < nx; k++) { const a = base + i * (nx + 1) + k, b = a + nx + 1; if (up) index.push(a, b, a + 1, a + 1, b, b + 1); else index.push(a, a + 1, b, a + 1, b + 1, b); }
  };
  face(true); face(false);
  for (const s of [-1, 1]) { // edge of the wood
    const base = pos.length / 3;
    for (let i = 0; i <= nz; i++) { const t = -Math.cos((i / nz) * Math.PI); for (const d of [0, 0.0125]) { pos.push(s * half(t), height(1, t) - d, t * L); col.push(...WOOD); rough.push(0.55); } }
    for (let i = 0; i < nz; i++) { const a = base + i * 2; if (s > 0) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); else index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  g.setAttribute('toon', new THREE.Float32BufferAttribute(col.flatMap((_, i) => (i % 3 ? [] : col[i] === GRIP[0] ? flatPaint('grip', GRIP) : col.slice(i, i + 3))), 3));
  g.setAttribute('paint', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('rough', new THREE.Float32BufferAttribute(rough, 1));
  return g;
}
/** Give a plain shape a colour, a roughness and a bone. */
function dress(g: THREE.BufferGeometry, c: number[], r: number, bone: number): THREE.BufferGeometry {
  const n = g.attributes.position.count; g.deleteAttribute('uv');
  if (!g.attributes.paint) { g.setAttribute('paint', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => c[i % 3]), 3)); const f = c === URETHANE ? flatPaint('wheel', c) : c; g.setAttribute('toon', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => f[i % 3]), 3)); g.setAttribute('rough', new THREE.Float32BufferAttribute(new Array(n).fill(r), 1)); }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : bone)), 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i)); return g;
}

const rest: Vec3[] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: DECK.wheel, z: -DECK.axle }, { x: 0, y: DECK.wheel, z: DECK.axle },
  ...[-1, 1].flatMap((z) => [-1, 1].map((x) => ({ x: x * DECK.track, y: DECK.wheel, z: z * DECK.axle })))];

export function buildBoard(material: THREE.Material) {
  const list = [dress(deck(), WOOD, 0.5, 0)];
  for (const [i, dir] of [[1, 1], [2, -1]] as const) { // front truck's pivot points back, rear truck's points forward
    const z = rest[i].z, y = DECK.wheel, add = (g: THREE.BufferGeometry, r = 0.35) => list.push(dress(g, METAL, r, i));
    list.push(dress(new THREE.BoxGeometry(0.058, 0.009, 0.092).translate(0, DECK.top - 0.024, z), METAL, 0.4, 0));
    add(new THREE.CylinderGeometry(0.0045, 0.0045, 0.232, 8).rotateZ(Math.PI / 2).translate(0, y, z));
    add(new THREE.CylinderGeometry(0.0125, 0.0125, 0.128, 10).rotateZ(Math.PI / 2).translate(0, y + 0.002, z));
    add(new THREE.CylinderGeometry(0.011, 0.024, 0.05, 10).rotateX(dir * 0.75).translate(0, y + 0.025, z + dir * 0.014));
    list.push(dress(new THREE.CylinderGeometry(0.018, 0.018, 0.028, 12).rotateX(dir * 0.5).translate(0, y + 0.036, z + dir * 0.003), [0.55, 0.2, 0.02], 0.6, i));
  }
  const R = DECK.wheel, profile = [[0.011, -0.018], [0.02, -0.0175], [0.0245, -0.0245], [0.031, -0.0255], [R - 0.0012, -0.02], [R, -0.015], [R, 0.015], [R - 0.0012, 0.02], [0.031, 0.0255], [0.0245, 0.0245], [0.02, 0.0175], [0.011, 0.018]].map(([r, h]) => new THREE.Vector2(r, h));
  for (let i = 3; i < 7; i++) {
    const p = rest[i], out = Math.sign(p.x);
    list.push(dress(new THREE.LatheGeometry(profile, 24).rotateZ(-Math.PI / 2).translate(p.x, p.y, p.z), URETHANE, 0.45, i));
    list.push(dress(new THREE.CylinderGeometry(0.02, 0.02, 0.034, 6).rotateZ(Math.PI / 2).translate(p.x, p.y, p.z), CORE, 0.5, i)); // six-sided, so the spin shows
    list.push(dress(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 6).rotateZ(Math.PI / 2).translate(p.x + out * 0.021, p.y, p.z), METAL, 0.3, i));
  }
  const geometry = mergeGeometries(list)!, bones = PARTS.map((n) => { const b = new THREE.Bone(); b.name = `board_${n}`; return b; });
  const skeleton = new THREE.Skeleton(bones, rest.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)));
  const mesh = new THREE.SkinnedMesh(geometry, material); mesh.bindMode = THREE.DetachedBindMode; mesh.bind(skeleton, new THREE.Matrix4());
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;

  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), axles = new THREE.Matrix4(), local = new THREE.Matrix4();
  return {
    mesh,
    /** `deckM` places the leaning deck, `base` the same board without the lean, which the wheels follow. */
    update(deckM: THREE.Matrix4, base: THREE.Matrix4, steer: number, spin: number) {
      bones[0].matrixWorld.copy(deckM);
      for (let t = 0; t < 2; t++) {
        const a = t ? steer : -steer; q.setFromEuler(e.set(0, a, 0)); axles.compose(p.copy(rest[t + 1] as THREE.Vector3), q, one).premultiply(base);
        bones[t + 1].matrixWorld.copy(axles);
        for (let k = 0; k < 2; k++) { q.setFromEuler(e.set(-spin - k * 0.4 - t, 0, 0)); bones[3 + t * 2 + k].matrixWorld.copy(local.compose(p.set((k ? 1 : -1) * DECK.track, 0, 0), q, one).premultiply(axles)); }
      }
    },
  };
}
