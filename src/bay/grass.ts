// Tall summer grass and poppies along the open road. Only the stretch around the rider is drawn, thinner with distance.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, instanceIndex, mix, mx_noise_float, positionLocal, positionWorld, smoothstep, time, uniform, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, RoadQuery } from '../core/types.ts';
import { quality, type Settings } from '../core/settings.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { mountainShadow } from '../landscape/ground.ts';
import { fbm, rng } from '../core/noise.ts';
import { noInkAtAll, type N } from './kit.ts';

const LOT = 20, AHEAD = 190, BEHIND = 14;

/** A tuft of curved, tapering blades, some with a seed head. kind: 0 stem to 1 head, and 2 for a flower's petals. */
function tuft(seed: number, blades: number, flower = false): THREE.BufferGeometry {
  const r = rng(seed), pos: number[] = [], kind: number[] = [], idx: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.283, off = r() * 0.17, x = Math.cos(a) * off, z = Math.sin(a) * off, face = r() * 6.283, h = flower ? 0.24 + r() * 0.16 : 0.42 + r() * 0.5, lean = (0.12 + r() * 0.34) * h, w = 0.011 + r() * 0.008, cx = Math.cos(face), cz = Math.sin(face), n = pos.length / 3;
    for (const [t, k] of [[0, 1], [0.45, 0.9], [0.78, r() < 0.45 ? 1.5 : 0.6]]) for (const s of [-1, 1]) { const o = lean * t * t; pos.push(x + Math.cos(a) * o + cz * w * k * s, h * t, z + Math.sin(a) * o - cx * w * k * s); kind.push(t); }
    pos.push(x + Math.cos(a) * lean, h, z + Math.sin(a) * lean); kind.push(1);
    idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2, n + 2, n + 3, n + 4, n + 3, n + 5, n + 4, n + 4, n + 5, n + 6);
    if (flower && b % 2 === 0) { // an open cup of four petals
      const m = pos.length / 3, X = x + Math.cos(a) * lean, Z = z + Math.sin(a) * lean; pos.push(X, h - 0.015, Z); kind.push(2);
      for (let i = 0; i < 6; i++) { const q = i * 1.047 + face; pos.push(X + Math.cos(q) * 0.052, h + 0.024, Z + Math.sin(q) * 0.052); kind.push(2); } for (let i = 0; i < 6; i++) idx.push(m, m + 1 + i, m + 1 + (i + 1) % 6);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => +(i % 3 === 1)), 3)); g.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1)); g.setIndex(idx); return g;
}

export function createGrass(view: View, road: RoadQuery, settings: Settings) {
  const rider = uniform(new THREE.Vector3()), gale = uniform(0), m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.8 });
  const kind: N = attribute('kind', 'float'), high: N = (attribute('position', 'vec3') as N).y, w: N = worldPos, patch = mx_noise_float(w.div(9)).mul(0.5).add(0.5), one = float(instanceIndex as N).mul(0.618).fract();
  // Straw, with greener and redder drifts; dark at the root, pale at the tip.
  const straw = mix(mix(vec3(0.34, 0.22, 0.065), vec3(0.44, 0.31, 0.12), one), mix(vec3(0.15, 0.17, 0.045), vec3(0.33, 0.15, 0.06), smoothstep(0.55, 0.8, one)), smoothstep(0.48, 0.72, patch).mul(0.75));
  const blade = straw.mul(smoothstep(-0.05, 0.5, high).mul(0.95).add(0.24)), petal = mix(vec3(0.85, 0.20, 0.012), vec3(1.0, 0.36, 0.02), one), isPetal = smoothstep(1.4, 1.6, kind);
  m.colorNode = mix(blade, petal, isPetal);
  // The low sun shines through it.
  const look = (positionWorld as N).sub(cameraPosition).normalize().dot(atmo.glowDir as N).max(0).pow(2);
  m.emissiveNode = (m.colorNode as N).mul(atmo.glow as N).mul(look.mul(0.9).add(0.10)).mul(smoothstep(0.1, 0.6, high));
  m.normalNode = (cameraViewMatrix as N).mul(vec4(0, 1, 0, 0)).xyz.normalize(); m.mrtNode = noInkAtAll; (m as N).receivedShadowNode = mountainShadow;
  // Gusts roll over it, and it lies down outwards as you tear past.
  const base: N = (positionLocal as N).add(vec3(0)), root: N = uniform(new THREE.Vector3()).onObjectUpdate(({ object }: N) => object.position), at = base.add(root), soft = high.mul(high).mul(0.9).add(high.mul(0.15));
  const wave = mx_noise_float(vec3(at.x.div(7).add((time as N).mul(1.1)), at.z.div(7), 3)), quick = (time as N).mul(4.1).add(one.mul(40)).sin().mul(0.07), away: N = at.sub(rider), near = smoothstep(6.5, 1.5, away.xz.length()).mul(gale);
  m.positionNode = base.add(vec3(wave.mul(0.4).sub(0.28).add(quick), 0, quick.mul(0.6)).mul(soft)).add(vec3(away.x, 0, away.z).div(away.xz.length().max(0.5)).mul(near).mul(soft).mul(0.9)).sub(vec3(0, high.mul(near).mul(0.28), 0));

  const r = rng(515), shapes = [tuft(1, 13), tuft(2, 11), tuft(3, 9, true)], lots: { mesh: THREE.InstancedMesh; s: number; full: number }[] = [];
  const Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), V = new THREE.Vector3();
  for (let from = 1090; from < road.span![0] - 6; from += LOT) {
    const lists: THREE.Matrix4[][] = shapes.map(() => []), mid = road.toWorld(from + LOT / 2, 0);
    for (let s = from; s < from + LOT; s += 0.05) for (const side of [-1, 1] as const) {
      const e = road.edge(s, side), wall = e.type === 'rock', a = e.offset + (wall ? -0.35 + r() * 0.5 : 0.35 + r() ** 1.6 * 13), d = side * a, p = road.toWorld(s, d), lush = fbm(p.x * 0.05, 17, p.z * 0.05, 2) * 0.5 + 0.5;
      const grow = Math.min(1, Math.max(0, (from - 1080) / 80)); if (r() > (wall ? 0.10 : Math.max(0.10, Math.min(1, lush * 2.6 - 0.75))) * grow) continue;
      const poppy = !wall && fbm(p.x * 0.028 + 40, 3, p.z * 0.028, 2) > 0.2 && r() < 0.24, k = (wall ? 0.55 : 0.75) + r() * 0.55 + lush * 0.25;
      lists[poppy ? 2 : r() < 0.5 ? 0 : 1].push(new THREE.Matrix4().compose(P.set(p.x - mid.x, road.shoulderHeight(s, d) - 0.03 - mid.y, p.z - mid.z), Q.setFromAxisAngle(Y, r() * 6.283), V.set(k, k * (0.8 + r() * 0.4), k)));
    }
    lists.forEach((list, i) => {
      if (!list.length) return; for (let j = list.length - 1; j > 0; j--) { const h = Math.floor(r() * (j + 1)); [list[j], list[h]] = [list[h], list[j]]; } // so drawing fewer thins evenly
      const im = new THREE.InstancedMesh(shapes[i], m, list.length); list.forEach((x, j) => im.setMatrixAt(j, x)); im.userData.flat = true; im.position.set(mid.x, mid.y, mid.z); im.receiveShadow = true; im.computeBoundingSphere(); im.name = 'grass'; im.visible = false; view.world.add(im); lots.push({ mesh: im, s: from + LOT / 2, full: list.length });
    });
  }
  let share = 1; settings.watch((v) => { share = quality(v).plants; });
  return {
    update({ ride }: FrameInfo) {
      rider.value.set(ride.position.x, ride.position.y, ride.position.z); gale.value = Math.min(1, ride.speed / 26);
      for (const l of lots) { const d = l.s - ride.s, on = d > -BEHIND - LOT / 2 && d < AHEAD; l.mesh.visible = on; if (on) l.mesh.count = Math.max(1, Math.round(l.full * share * Math.min(1, Math.max(0.03, 1.15 - Math.max(0, d) / 165)))); }
    },
  };
}
