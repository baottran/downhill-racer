// Scanned cliff pieces, boulders, loose stones, winter grass and dead stalks (public/scans/props.bin, made by tools/pack-props.ts).
import { asset } from '../core/asset.ts';
import * as THREE from 'three/webgpu';
import { attribute, cameraViewMatrix, float, instanceIndex, mix, mx_noise_float, normalWorldGeometry, positionLocal, smoothstep, time, vec3, vec4 } from 'three/tsl';
import type { RoadQuery } from '../core/types.ts';
import { cover } from '../core/galleries.ts';
import { noise3, rng } from '../core/noise.ts';
import { worldPos } from '../render/sky.ts';
import { groundSurface, mountainShadow, skyVisibility } from '../landscape/ground.ts';

type N = any;
export type Props = Map<string, THREE.BufferGeometry>;
/** The stretch dressed so far, in metres along the road. */
export const DRESSED: [number, number] = [2080, 2720];

export async function loadProps(): Promise<Props> {
  const out: Props = new Map();
  try {
    const r = await fetch(asset('scans/props.bin')); if (!r.ok) throw new Error(String(r.status));
    const buf = await r.arrayBuffer(), len = new DataView(buf).getUint32(0, true), at = 4 + len;
    for (const h of JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)))) {
      const g = new THREE.BufferGeometry(), pos = new Float32Array(h.v * 3), src = new Int16Array(buf, at + h.pos, h.v * 3), nor = new Float32Array(h.v * 3), sn = new Int8Array(buf, at + h.nor, h.v * 3);
      for (let i = 0; i < pos.length; i++) { pos[i] = src[i] / 32767 * h.size; nor[i] = sn[i] / 127; }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      if (h.col >= 0) { const c = new Uint8Array(buf, at + h.col, h.v * 3); g.setAttribute('tint', new THREE.BufferAttribute(Float32Array.from(c, (v) => (v / 255) ** 2), 3)); }
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at + h.idx, h.i), 1)); out.set(h.name, g);
    }
  } catch (e) { console.warn('Roadside pieces missing:', e); }
  return out;
}

function rockMaterial(snow: number): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }), s = groundSurface((normalWorldGeometry as N).normalize(), float(1), float(snow), float(0));
  m.colorNode = s.color.mul(s.cover.oneMinus().mul(0.9).add(1)); // loose rock is dustier than the wall it fell from
  m.normalNode = (cameraViewMatrix as N).mul(vec4(s.normal, 0)).xyz.normalize();
  (m as N).receivedShadowNode = mountainShadow; m.aoNode = mix(float(1), skyVisibility, 0.55); return m;
}
function plantMaterial(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide }), tint: N = attribute('tint', 'vec3'), p: N = positionLocal, high = (attribute('position', 'vec3') as N).y;
  // Bends and shivers in the wind, more towards the tips.
  const t: N = (time as N).mul(5.5).add(float(instanceIndex as N).mul(1.7)), bend = high.mul(high).mul(0.5).add(high.mul(0.12));
  m.positionNode = p.add(vec3(t.sin().mul(0.5).add(0.6), 0, t.mul(0.73).cos().mul(0.4)).mul(bend).mul(0.35));
  const grey = tint.dot(vec3(0.3, 0.6, 0.1)), dry = mix(vec3(grey).mul(vec3(1.25, 1.02, 0.72)), tint, 0.35), clump = mx_noise_float((worldPos as N).mul(0.7)).mul(0.5).add(0.5);
  // Dead for the winter, darker at the root, with frost on some tips.
  m.colorNode = mix(dry.mul(1.15).mul(clump.mul(0.8).add(0.6)).mul(smoothstep(-0.02, 0.16, high).mul(0.7).add(0.3)), vec3(0.50, 0.57, 0.66), smoothstep(0.08, 0.34, high).mul(smoothstep(0.52, 0.85, clump)).mul(0.6));
  m.normalNode = (cameraViewMatrix as N).mul(vec4((normalWorldGeometry as N).mul(0.35).add(vec3(0, 1, 0)), 0)).xyz.normalize(); // lit like the ground it stands on
  (m as N).receivedShadowNode = mountainShadow; m.aoNode = mix(float(1), skyVisibility, 0.55); return m;
}

export function buildProps(group: THREE.Group, road: RoadQuery, props: Props): (share: number) => void {
  const plants: { mesh: THREE.InstancedMesh; full: number }[] = [];
  if (!props.size) return () => {};
  const rnd = rng(41), rock = rockMaterial(-0.05), plant = plantMaterial(), [from, to] = DRESSED, CELL = 80;
  // Grouped by stretch of road and by piece, so what is off screen costs nothing.
  const lots = new Map<string, THREE.Matrix4[]>(), put = (name: string, s: number, m: THREE.Matrix4) => { const k = `${name}|${Math.floor(s / CELL)}`; const l = lots.get(k) ?? []; l.push(m); lots.set(k, l); };
  const Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
  /** turn: 0 faces along the road's right-hand side. */
  const stand = (s: number, d: number, y: number, turn: number, lean: number, sx: number, sy = sx, sz = sx) => { const w = road.toWorld(s, d), h = road.sample(s).heading; return new THREE.Matrix4().compose(P.set(w.x, y, w.z), Q.setFromEuler(E.set(lean, turn - h, 0, 'YXZ')), S.set(sx, sy, sz)); };
  const pick = (kind: string, n: number) => `${kind}${Math.floor(rnd() * n)}`;

  for (let s = from; s < to; s += 0.33) for (const side of [-1, 1] as const) {
    const e = road.edge(s, side), wall = e.type === 'rock', out = (a: number) => side * (e.offset + a), ground = (a: number) => road.shoulderHeight(s, out(a)), roofed = cover(s) > 0, at = road.toWorld(s, out(1)), lush = noise3(at.x * 0.045, 21, at.z * 0.045) * 0.5 + 0.5;
    if (wall && !roofed && rnd() < 0.33 / 5) { // cliff pieces, set into the wall so the face stands just behind the edge
      const k = 0.85 + rnd() * 0.75, n = pick('cliff', 2); put(n, s, stand(s, out(0.12 + rnd() * 0.4), road.sample(s).y - 0.35 - rnd() * 0.5, -side * Math.PI / 2 + (rnd() - 0.5) * 0.45, -0.10 - rnd() * 0.12, k * (rnd() < 0.5 ? 1 : 1.2), k * (1 + rnd() * 0.5), k));
    }
    if (roofed) continue;
    if (rnd() < (wall ? 0.05 : 0.02)) { const a = wall ? 0.5 + rnd() * 0.5 : 2 + rnd() * 9, k = wall ? 0.35 + rnd() * 0.35 : 0.6 + rnd() ** 2 * 1.5; put('boulder0', s, stand(s, out(a), ground(wall ? 0 : a) - 0.12 * k, rnd() * 6.3, (rnd() - 0.5) * 0.3, k)); }
    if (rnd() < (wall ? 0.30 : 0.20)) { const a = wall ? rnd() * 0.7 - 0.15 : 0.3 + rnd() * 9, k = (wall ? 0.12 : 0.16) + rnd() ** 3 * 0.55; put(pick('stone', 7), s, stand(s, out(a), ground(wall ? Math.min(a, 0) : a) - 0.05 * k, rnd() * 6.3, 0, k)); }
    // Winter grass grows in drifts of its own: thick here, gone there.
    const many = lush > 0.42 ? (wall ? 5 : 9) * (lush - 0.25) : 0.35;
    for (let i = rnd() + many; i > 1; i--) { const a = wall ? -0.5 + rnd() ** 0.6 * 0.65 : -0.6 + rnd() ** 1.8 * 6, k = (1.3 + rnd() * 1.3) * (0.75 + lush * 0.5); put(pick('grass', 5), s, stand(s, out(a), ground(wall ? Math.min(a, 0) : a) - 0.02, rnd() * 6.3, 0, k)); }
    if (!wall && rnd() < lush * 0.16) { const a = 0.5 + rnd() * 6, k = 0.45 + rnd() * 0.4; put(pick('stalk', 4), s, stand(s, out(a), ground(a) - 0.03, rnd() * 6.3, 0, k)); }
  }
  for (const [k, list] of lots) {
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } // so drawing fewer thins them evenly
    const name = k.split('|')[0], g = props.get(name); if (!g) continue;
    const solid = !g.getAttribute('tint'), im = new THREE.InstancedMesh(g, solid ? rock : plant, list.length), c = new THREE.Vector3().setFromMatrixPosition(list[list.length >> 1]), local = new THREE.Matrix4();
    list.forEach((m, i) => { local.copy(m); local.elements[12] -= c.x; local.elements[13] -= c.y; local.elements[14] -= c.z; im.setMatrixAt(i, local); });
    im.position.copy(c); im.castShadow = solid; im.receiveShadow = true; im.computeBoundingSphere(); im.name = name; if (!solid) im.userData.reach = 230; group.add(im);
    if (!solid) plants.push({ mesh: im, full: list.length });
  }
  return (share) => { for (const p of plants) p.mesh.count = Math.max(1, Math.round(p.full * share)); };
}
