// The Golden Gate Bridge: deck, stepped towers, main cables, hangers, stiffening truss. A little shorter than the real one, and it runs downhill.
import { detail, GRAIN } from '../render/detail.ts';
import * as THREE from 'three/webgpu';
import { attribute, mix, mx_noise_float, smoothstep, vec3 } from 'three/tsl';
import type { RoadQuery } from '../core/types.ts';
import { HANGER_EVERY } from '../core/galleries.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { Bars, noInk, scatter, type N, type P3 } from './kit.ts';

const WIDE = 10.6, CABLE = 11.6, TOP = 216, SAG = 4.2, PANEL = HANGER_EVERY / 2, DEEP = 7.4;

export function buildBridge(view: View, road: RoadQuery): void {
  const [s0, s1] = road.span!, tn = s0 + 262, ts = s1 - 262, at = (s: number, d: number, h: number): P3 => { const w = road.toWorld(s, d, 0); return [w.x, w.y + h, w.z]; };
  const paint = (wire: boolean) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.05 }), wear = mx_noise_float((worldPos as N).mul(vec3(0.5, 0.12, 0.5))).mul(0.5).add(0.5);
    m.colorNode = mix(vec3(0.40, 0.050, 0.022), vec3(0.62, 0.095, 0.042), wear); if (wire) m.mrtNode = noInk;
    // Lit from below by the roadway lamps as it gets dark.
    m.emissiveNode = (m.colorNode as N).mul(vec3(1, 0.62, 0.34)).mul(atmo.lamps as N).mul(smoothstep(190, 40, (worldPos as N).y)).mul(0.35); if (!wire) detail(m, GRAIN.paint); return m;
  };
  const steel = new Bars(), wires = new Bars(), stone = new Bars();

  // Deck: the lanes either side of the road, kerbs, walkways. The road itself is drawn by the corridor.
  {
    const rows = Math.ceil((s1 - s0) / 4) + 1, prof: [number, number][] = [[3.58, -0.012], [6.62, -0.05], [6.62, 0.16], [WIDE, 0.16], [WIDE, -0.55]], pos: number[] = [], lane: number[] = [], ix: number[] = [], c = road.sample((s0 + s1) / 2);
    for (const side of [-1, 1]) { const from = pos.length / 3; for (let i = 0; i < rows; i++) { const s = s0 + (s1 - s0) * i / (rows - 1); for (const [d, h] of prof) { const p = at(s, side * d, h); pos.push(p[0] - c.x, p[1] - c.y, p[2] - c.z); lane.push(d, s - s0); } }
      const n = prof.length; for (let i = 0; i < rows - 1; i++) for (let k = 0; k < n - 1; k++) { const a = from + i * n + k, b = a + n; if (side > 0) ix.push(a, a + 1, b, a + 1, b + 1, b); else ix.push(a, b, a + 1, a + 1, b, b + 1); } }
    { const from = pos.length / 3; for (const s of [s0, s1]) for (const d of [-WIDE, WIDE]) { const p = at(s, d, -0.5); pos.push(p[0] - c.x, p[1] - c.y, p[2] - c.z); lane.push(WIDE, s - s0); } ix.push(from, from + 1, from + 2, from + 1, from + 3, from + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 2)); g.setIndex(ix);
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide }), l: N = attribute('lane', 'vec2'), grit = mx_noise_float((worldPos as N).mul(vec3(3, 3, 3))).mul(0.5).add(0.5), joint = smoothstep(0.10, 0.04, l.y.div(15).fract().mul(15).sub(0.1).abs());
    const walk = smoothstep(6.55, 6.65, l.x), stripe = smoothstep(0.07, 0.05, l.x.sub(6.38).abs()); m.colorNode = mix(mix(vec3(0.045, 0.049, 0.058).mul(grit.mul(0.6).add(0.7)), vec3(0.62), stripe.mul(0.8)), vec3(0.17, 0.16, 0.155).mul(grit.mul(0.3).add(0.85)), walk).mul(joint.mul(-0.55).add(1));
    const deck = new THREE.Mesh(flat, m); deck.position.set(c.x, c.y, c.z); deck.receiveShadow = true; view.world.add(deck);
  }

  const step = PANEL * 2;
  for (let s = s0; s < s1 - 1; s += PANEL) {
    const e = Math.min(s + PANEL, s1), up = Math.round((s - s0) / PANEL) % 2 === 0;
    for (const d of [-WIDE - 0.5, WIDE + 0.5]) {
      steel.add(at(s, d, -0.6), at(e, d, -0.6), 0.7, 0.9); steel.add(at(s, d, -DEEP), at(e, d, -DEEP), 0.7, 0.8); steel.add(at(s, d, -DEEP), at(s, d, -0.6), 0.35); steel.add(at(s, d, up ? -DEEP : -0.6), at(e, d, up ? -0.6 : -DEEP), 0.42);
      wires.add(at(s, d, 1.35), at(e, d, 1.35), 0.16, 0.12); wires.add(at(s, d, 0.85), at(e, d, 0.85), 0.07); wires.add(at(s, d, 0.45), at(e, d, 0.45), 0.07); wires.add(at(s, d, 0.1), at(s, d, 1.4), 0.16);
      if (e - s > 4) wires.add(at(s + PANEL / 2, d, 0.1), at(s + PANEL / 2, d, 1.4), 0.1);
    }
    steel.add(at(s, -WIDE, -1.2), at(s, WIDE, -1.2), 0.5, 1.1); if (up) steel.add(at(s, -WIDE, -DEEP), at(s, WIDE, -DEEP), 0.4);
    // The barrier you can touch: a low steel rail at the edge of the lanes.
    for (const d of [-6.52, 6.52]) { steel.add(at(s, d, 0.68), at(e, d, 0.68), 0.12, 0.26); steel.add(at(s, d, 0.38), at(e, d, 0.38), 0.10, 0.12); steel.add(at(s, d, 0), at(s, d, 0.8), 0.14); steel.add(at(s + PANEL / 2, d, 0), at(s + PANEL / 2, d, 0.8), 0.14); }
  }

  // Towers: each leg steps in as it climbs, tied by deep portal struts with a fluted face.
  const right = road.sample(s0).right, r: P3 = [right.x, 0, right.z], f = road.sample(s0).forward;
  const put = (s: number, d: number, y0: number, y1: number, across: number, deep: number, to = steel) => {
    const w = road.toWorld(s, d), l = Math.hypot(f.x, f.z), m = new THREE.Matrix4().makeBasis(new THREE.Vector3(r[0], 0, r[2]).normalize().multiplyScalar(across), new THREE.Vector3(0, y1 - y0, 0), new THREE.Vector3(-f.x / l, 0, -f.z / l).multiplyScalar(deep)); m.setPosition(w.x, (y0 + y1) / 2, w.z); to.list.push(m);
  };
  for (const s of [tn, ts]) {
    const y = road.sample(s).y, rise = TOP - y, steps: [number, number, number][] = [[-y + 9, 6.4, 10.5], [rise * 0.27, 5.6, 9.2], [rise * 0.52, 4.9, 8.0], [rise * 0.76, 4.2, 6.9], [rise, 0, 0]];
    for (const side of [-1, 1]) {
      const d = side * (CABLE + 2.0);
      for (let i = 0; i < 4; i++) { const [h, a, b] = steps[i]; put(s, d, y + h, y + steps[i + 1][0], a, b); for (const q of [-1, 0, 1]) put(s + q * b * 0.3, d, y + h, y + steps[i + 1][0] - 1.6, a + 0.55, b * 0.13); }
      put(s, d, TOP, TOP + 2.4, 3.4, 5.6); put(s, d, TOP + 2.4, TOP + 4.4, 0.5, 0.5);
    }
    put(s, 0, -12, 9, 46, 22, stone); put(s, 0, 9, 12, 40, 17, stone);
    for (const [k, deep] of [[0.27, 9], [0.52, 7.6], [0.76, 6.4], [0.985, 5.6]]) {
      const top = y + rise * k + 2, thick = 6.2 + (1 - k) * 4.5; put(s, 0, top - thick, top, CABLE * 2, deep * 0.55); put(s, 0, top - 1.1, top + 0.5, CABLE * 2 + 1, deep * 0.72); put(s, 0, top - thick - 0.5, top - thick + 0.9, CABLE * 2, deep * 0.66);
      for (let i = -5; i <= 5; i++) put(s, i * 1.75, top - thick + 1.2, top - 1.4, 0.62, deep * 0.66);
    }
    // Cross bracing below the roadway.
    for (const q of [-3, 3]) for (const [a, b] of [[14, (y - DEEP) * 0.55], [(y - DEEP) * 0.55, y - DEEP - 2]]) if (b > a + 6) for (const k of [-1, 1]) { const p = road.toWorld(s + q, -k * CABLE), w = road.toWorld(s + q, k * CABLE); steel.add([p.x, a, p.z], [w.x, b, w.z], 1.2, 1.6); }
    put(s, 0, y - DEEP - 3, y - DEEP, CABLE * 2, 6);
    const lamp = new THREE.MeshBasicNodeMaterial(); lamp.colorNode = vec3(4.5, 0.25, 0.12).mul((atmo.lamps as N).mul(0.9).add(0.1)); // red warning light on each leg
    for (const side of [-1, 1]) { const w = road.toWorld(s, side * (CABLE + 2)), b = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), lamp); b.position.set(w.x, TOP + 5, w.z); view.world.add(b); }
  }

  // Main cables. Between the towers they hang nearly to the deck; outside they run down to the anchorages.
  const cableY = (s: number) => {
    if (s >= tn && s <= ts) { const t = (s - tn) / (ts - tn) * 2 - 1, low = road.sample((tn + ts) / 2).y + SAG; return low + (TOP - low) * t * t; }
    const [a, b] = s < tn ? [s0 + 3, tn] : [s1 - 3, ts], t = (s - a) / (b - a), y = road.sample(a).y + 2; return y + (TOP - y) * t - 24 * t * (1 - t);
  };
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = []; for (let s = s0 + 3; s <= s1 - 2.99; s += (s1 - s0 - 6) / 124) { const w = road.toWorld(s, side * CABLE); pts.push(new THREE.Vector3(w.x, cableY(s), w.z)); }
    const c = pts[pts.length >> 1].clone(), tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => p.clone().sub(c))), 260, 0.52, 7), paint(false)); tube.position.copy(c); view.world.add(tube);
    for (let s = s0 + step / 2; s < s1; s += step) if (Math.abs(s - tn) > 7 && Math.abs(s - ts) > 7 && cableY(s) > road.sample(s).y + 2) { const w = road.toWorld(s, side * CABLE), y = road.sample(s).y; for (const q of [-0.28, 0.28]) wires.add([w.x + f.x * q, y - 0.6, w.z + f.z * q], [w.x + f.x * q, cableY(s), w.z + f.z * q], 0.13); }
  }
  // Concrete pylons where the roadway leaves the land.
  for (const s of [s0 + 3, s1 - 3]) for (const side of [-1, 1]) { const y = road.sample(s).y; put(s, side * (CABLE + 1.8), y - 60, y + 8, 5.4, 9, stone); put(s, side * (CABLE + 1.8), y + 8, y + 10, 4.2, 7, stone); }
  // Trestles under the side spans.
  for (const s of [s0 + 70, s0 + 140, s0 + 205, s1 - 205, s1 - 140, s1 - 70]) for (const d of [-9, 9]) { const y = road.sample(s).y - DEEP; put(s, d, -10, y, 2.2, 3.2); }

  const cube = new THREE.BoxGeometry(1, 1, 1), concrete = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }), stain = mx_noise_float((worldPos as N).mul(vec3(0.3, 0.08, 0.3))).mul(0.5).add(0.5);
  concrete.colorNode = mix(vec3(0.20, 0.185, 0.165), vec3(0.36, 0.335, 0.30), stain).mul(smoothstep(-1, 6, (worldPos as N).y).mul(0.6).add(0.4));
  detail(concrete, GRAIN.concrete); const thin = paint(true);
  scatter(view, cube, paint(false), steel.list, 260); scatter(view, cube, thin, wires.list, 260); scatter(view, cube, concrete, stone.list, 4000);
}
