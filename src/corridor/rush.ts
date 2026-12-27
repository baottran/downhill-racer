// Things that exist to rush past: galleries with lamps overhead, snow poles, road studs, street lamps.
import { detail, GRAIN } from '../render/detail.ts';
import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, smoothstep, vec3 } from 'three/tsl';
import type { RoadQuery } from '../core/types.ts';
import { cover, COLUMN_EVERY, GALLERIES, LAMP_EVERY, STREET, STREET_EVERY } from '../core/galleries.ts';
import { rng } from '../core/noise.ts';
import { track } from '../core/track.ts';
import { atmo, worldPos } from '../render/sky.ts';

type N = any;
type Place = (s: number, d: number, h: number, scale?: THREE.Vector3) => THREE.Matrix4;
type Instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => void;
const ROOF = 5.1;

export function buildRush(group: THREE.Group, road: RoadQuery, place: Place, instanced: Instanced): void {
  const concrete = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, side: THREE.DoubleSide });
  const mould = mx_noise_float(worldPos.mul(vec3(0.9, 0.35, 0.9))).mul(0.5).add(0.5), pits = mx_noise_float(worldPos.mul(5)).mul(0.5).add(0.5);
  concrete.colorNode = mix(vec3(0.075, 0.078, 0.085), vec3(0.20, 0.20, 0.205), mould.mul(0.7).add(pits.mul(0.3)));
  // Lamplight from below on roof and columns, only inside the galleries.
  concrete.emissiveNode = concrete.colorNode!.mul(vec3(1.0, 0.56, 0.24)).mul(0.55) as N;
  detail(concrete, GRAIN.concrete); concrete.side = THREE.FrontSide;
  const lamp = new THREE.MeshStandardNodeMaterial({ roughness: 1 }); lamp.colorNode = vec3(0.1); lamp.emissiveNode = vec3(1.0, 0.60, 0.26).mul(9);

  const columns: THREE.Matrix4[] = [], beams: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [], w = { x: 0, y: 0, z: 0 };
  for (const [a, b] of GALLERIES) {
    for (let s = a; s <= b; s += COLUMN_EVERY) {
      const l = road.edge(s, -1).offset, r = road.edge(s, 1).offset;
      columns.push(place(s, r + 0.55, ROOF / 2 - 0.3), place(s, -(l + 0.25), ROOF / 2 - 0.3));
      beams.push(place(s, (r - l) / 2, ROOF - 0.2, new THREE.Vector3(l + r + 1.6, 1, 1)));
    }
    for (let s = Math.ceil(a / LAMP_EVERY) * LAMP_EVERY; s <= b; s += LAMP_EVERY) lamps.push(place(s, -1.9, ROOF - 0.42), place(s, 1.9, ROOF - 0.42));
    // Roof: one closed strip, in pieces short enough to be skipped when out of sight.
    for (let s0 = a - 1; s0 < b + 1; s0 += 40) {
      const s1 = Math.min(b + 1, s0 + 40), rows = Math.ceil((s1 - s0) / 2) + 1, c = road.sample((s0 + s1) / 2), pos: number[] = [], idx: number[] = [];
      for (let i = 0; i < rows; i++) {
        const s = s0 + (s1 - s0) * i / (rows - 1), l = road.edge(s, -1).offset, r = road.edge(s, 1).offset;
        for (const [d, h] of [[-(l + 5), ROOF + 1.1], [-(l + 0.6), ROOF], [r + 1.1, ROOF], [r + 1.1, ROOF + 0.7], [-(l + 5), ROOF + 2.2]]) { road.toWorld(s, d, h, w); pos.push(w.x - c.x, w.y - c.y, w.z - c.z); }
      }
      for (let i = 0; i < rows - 1; i++) for (let k = 0; k < 5; k++) { const p = i * 5 + k, q = i * 5 + (k + 1) % 5; idx.push(p, q, p + 5, q, q + 5, p + 5); }
      const last = (rows - 1) * 5; for (const e of [0, last]) idx.push(e, e + 1, e + 2, e, e + 2, e + 3, e, e + 3, e + 4);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const flat = g.toNonIndexed(); flat.computeVertexNormals();
      const m = new THREE.Mesh(flat, concrete); m.position.set(c.x, c.y, c.z); m.castShadow = true; m.receiveShadow = true; group.add(m);
    }
  }
  instanced(new THREE.BoxGeometry(0.42, ROOF + 0.6, 0.62), concrete, columns);
  instanced(new THREE.BoxGeometry(1, 0.42, 0.5), concrete, beams);
  instanced(new THREE.BoxGeometry(0.22, 0.07, 1.7), lamp, lamps);

  // Snow poles: tall, thin and close, the way Norwegian mountain roads are marked in winter.
  const rnd = rng(23), poles: THREE.Matrix4[] = [], tilt = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  for (let s = 8; track.snow && s < STREET[0]; s += 9) {
    if ((s > 3500 && s < 4430) || cover(s) > 0) continue; // the hairpins have their own boards
    for (const side of [-1, 1] as const) {
      const e = road.edge(s, side); if (s > 2200 && e.type === 'blocks') continue; // keep the big views open
      poles.push(place(s, side * (e.offset + (e.type === 'rock' ? 0.05 : 0.3)), 1.25, one).multiply(tilt.makeRotationZ((rnd() - 0.5) * 0.14)).multiply(tilt.makeRotationX((rnd() - 0.5) * 0.14)));
    }
  }
  const pole = new THREE.MeshStandardNodeMaterial({ roughness: 0.7 }), py: N = attribute('position', 'vec3').y;
  const band = smoothstep(0.88, 0.9, py).mul(smoothstep(1.18, 1.16, py));
  pole.colorNode = mix(vec3(0.62, 0.07, 0.03), vec3(0.8), band); pole.emissiveNode = vec3(1.0, 0.80, 0.55).mul(band).mul((atmo.lamps as N).mul(1.6).add(0.35)).add(vec3(0.05, 0.004, 0.002));
  instanced(new THREE.CylinderGeometry(0.045, 0.055, 2.7, 6), pole, poles);

  // Road studs. At speed the blur draws them out into lines of light.
  const amber: THREE.Matrix4[] = [], white: THREE.Matrix4[] = [];
  for (let s = 9.4; s < road.length; s += 6.25) { amber.push(place(s, 0, 0.04)); if (Math.round(s / 6.25) % 2) white.push(place(s, -3.52, 0.02), place(s, 3.52, 0.02)); }
  const glow = (r: number, g: number, b: number) => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5 }); m.colorNode = vec3(0.2); m.emissiveNode = vec3(r, g, b).mul((atmo.lamps as N).mul(3).add(1.6)); return m; };
  const stud = new THREE.BoxGeometry(0.11, 0.022, 0.09);
  instanced(stud, glow(1.0, 0.50, 0.12), amber); instanced(stud, glow(0.75, 0.88, 1.0), white);

  // Street lamps lean over the road on the way into the village.
  const masts: THREE.Matrix4[] = [], arms: THREE.Matrix4[] = [], heads: THREE.Matrix4[] = [];
  for (let s = STREET[0]; s <= STREET[1]; s += STREET_EVERY) { const d = -(road.edge(s, -1).offset + 0.7); masts.push(place(s, d, 3.1)); arms.push(place(s, d + 1.5, 6.25)); heads.push(place(s, d + 3, 6.18)); }
  const iron = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 }); iron.colorNode = vec3(0.05, 0.055, 0.06);
  instanced(new THREE.CylinderGeometry(0.06, 0.09, 6.6, 6), iron, masts); instanced(new THREE.BoxGeometry(3.1, 0.07, 0.07), iron, arms); instanced(new THREE.BoxGeometry(0.75, 0.09, 0.28), lamp, heads);
}
