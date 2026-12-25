// Cows, hikers and locals beside the road: things to spot on the way down.
import * as THREE from 'three/webgpu';
import type { FrameInfo, RoadQuery, System, TerrainQuery } from '../core/types.ts';
import { rng } from '../core/noise.ts';
import { track } from '../core/track.ts';
import type { View } from '../render/pipeline.ts';
import { cowMaker, person, shovel, snowman, type Outfit, type Person } from './models.ts';
import { lifeMaterial } from './shape.ts';
import { HERDS, PARTIES, WATCHERS } from './places.ts';

/** Something at s metres down the road. Only drawn, and only moves, while the rider is near. */
interface Being { s: number; root: THREE.Object3D; move?(t: number, near: number): void }

const SHIRTS: Outfit[] = [
  { top: [0.62, 0.12, 0.05], legs: [0.15, 0.12, 0.075], hat: [0.50, 0.42, 0.27], brim: true, pack: [0.05, 0.16, 0.22], poles: true },
  { top: [0.05, 0.27, 0.32], legs: [0.055, 0.06, 0.075], hat: [0.70, 0.22, 0.04], pack: [0.55, 0.30, 0.03], shorts: true, skin: [0.30, 0.15, 0.085] },
  { top: [0.60, 0.42, 0.06], legs: [0.10, 0.11, 0.13], hat: [0.08, 0.12, 0.18], brim: true, pack: [0.40, 0.05, 0.05], poles: true, skin: [0.62, 0.36, 0.24] },
];
const LOCAL: Outfit = { top: [0.055, 0.085, 0.20], band: [0.72, 0.68, 0.60], legs: [0.055, 0.05, 0.055], hat: [0.60, 0.04, 0.035], bobble: [0.74, 0.70, 0.62], beard: [0.62, 0.58, 0.54], skin: [0.62, 0.33, 0.23] };

const NIGHT: Outfit[] = [
  { top: [0.30, 0.035, 0.055], legs: [0.045, 0.05, 0.08], hat: [0.020, 0.018, 0.022], band: [0.62, 0.56, 0.48] }, { top: [0.05, 0.11, 0.26], legs: [0.05, 0.11, 0.26], hat: [0.022, 0.018, 0.020] },
  { top: [0.58, 0.54, 0.47], legs: [0.035, 0.035, 0.05], hat: [0.55, 0.10, 0.05], brim: true }, { top: [0.09, 0.27, 0.16], legs: [0.12, 0.10, 0.08], hat: [0.025, 0.020, 0.022], pack: [0.34, 0.24, 0.05] }, { top: [0.52, 0.27, 0.05], legs: [0.04, 0.04, 0.06], hat: [0.03, 0.022, 0.02] },
];

const wave = (p: Person, side: number, t: number) => { const { upper, fore } = p.arms[side], x = side ? 1 : -1; upper.rotation.set(0, 0, x * (2.15 + 0.10 * Math.sin(t * 7))); fore.rotation.set(0, 0, x * (0.45 + 0.50 * Math.sin(t * 7 - 0.6))); };
const rest = (p: Person, side: number, bend: number) => { const x = side ? 1 : -1; p.arms[side].upper.rotation.set(-0.1 - bend * 0.3, 0, x * 0.12); p.arms[side].fore.rotation.set(-bend, 0, 0); };

export function createLife(view: View, road: RoadQuery, terrain: TerrainQuery): System {
  const beings: Being[] = [], r = rng(1849);
  let clock = 0;
  const ground = (s: number, d: number) => { const p = road.toWorld(s, d); return Math.abs(d) < road.extent(s, d < 0 ? -1 : 1) ? road.shoulderHeight(s, d) : terrain.height(p.x, p.z); };
  /** turn: 0 looks up the road at whoever is coming, positive towards their left. */
  const stand = (o: THREE.Object3D, s: number, d: number, turn: number, sink = 0.03) => { const p = road.toWorld(s, d); o.position.set(p.x, ground(s, d) - sink, p.z); o.rotation.y = turn - road.sample(s).heading; };
  const add = (b: Being) => { b.root.visible = false; view.world.add(b.root); beings.push(b); };

  function cows(mat: THREE.Material) {
    const make = cowMaker(mat);
    for (const [at, count] of HERDS) {
      const put: [number, number][] = [];
      for (let i = 0, tries = 0; i < count && tries < 200; tries++) {
        const s = at + (r() - 0.5) * 46, d = -(9 + r() ** 1.3 * 24); if (put.some(([a, b]) => Math.hypot(a - s, b - d) < 3.4)) continue; put.push([s, d]); i++;
        const c = make(Math.floor(r() * 4)), k = 0.92 + r() * 0.2, grazing = r() < 0.6, off = r() * 40, pace = 0.7 + r() * 0.5; c.root.scale.setScalar(k);
        stand(c.root, s, d, grazing ? r() * 6.283 : -Math.PI / 2 + (r() - 0.5) * 2, 0.05);
        // Grazers tear at the grass and look up now and then; the rest watch, chewing.
        add({ s, root: c.root, move(t) {
          const q = t * pace + off, up = grazing ? Math.max(0, Math.sin(q * 0.35)) ** 6 : 1;
          c.head.rotation.set(1.18 * (1 - up) + 0.05 * Math.sin(q * 3.1), (grazing ? 0.35 : 0.5) * Math.sin(q * 0.43), 0); c.tail.rotation.z = 0.45 * Math.sin(q * 2.3) * Math.max(0.15, Math.sin(q * 0.5));
        } });
      }
    }
  }
  function hikers(mat: THREE.Material) {
    for (const party of PARTIES) for (let i = 0; i < party.count; i++) {
      const p = person(SHIRTS[(i + party.look) % SHIRTS.length], mat), s = party.s + i * 2.3, d = party.d + (party.still ? i * 0.5 : (i % 2) * 0.35), k = 0.94 + r() * 0.1, off = r() * 6; p.root.scale.setScalar(k); let from = -1;
      if (party.still) { stand(p.root, s, d, party.turn ?? 0); add({ s, root: p.root, move(t) { rest(p, 0, 0.3); if (i === 0) { p.arms[1].upper.rotation.set(-1.75 + 0.04 * Math.sin(t), 0, 0.1); p.arms[1].fore.rotation.set(-0.1, 0, 0); } else rest(p, 1, 1.5); } }); continue; } // one points at the view
      stand(p.root, s, d, 0);
      add({ s, root: p.root, move(t, near) {
        // Walking up to meet the rider; one of them waves as they go by.
        if (from < 0 || t < from) from = t; const go = (t - from) * 1.15, q = go * 4.3 + off, swing = Math.sin(q); stand(p.root, s - Math.min(go, 30), d, 0); p.root.position.y += 0.025 * Math.abs(Math.cos(q));
        p.legs[0].rotation.x = -0.48 * swing; p.legs[1].rotation.x = 0.48 * swing;
        for (const a of [0, 1]) { const x = (a ? -1 : 1) * swing; p.arms[a].upper.rotation.set(-0.35 + 0.3 * x, 0, (a ? 1 : -1) * 0.13); p.arms[a].fore.rotation.set(-0.75 + 0.15 * x, 0, 0); }
        if (i === 0 && near < 110) wave(p, 0, t);
      } });
    }
  }
  function locals(mat: THREE.Material) {
    for (const [s, d] of [[60, 6.3], [5475, -7.4]]) {
      const x = Math.sign(d), man = person(LOCAL, mat), pal = snowman(mat), tool = shovel(mat), out = x > 0 ? 0 : 1;
      stand(pal, s + 0.5, d + x * 1.75, x * 0.25, 0.08); pal.scale.setScalar(1.08); stand(man.root, s, d, x * 0.2); stand(tool, s - 0.15, d + x * 0.62, x * 0.2, 0.06); tool.rotation.z = 0.1;
      add({ s, root: pal }); add({ s, root: tool }); add({ s, root: man.root, move(t) { wave(man, out, t); rest(man, 1 - out, 0.35); man.root.rotation.z = 0.035 * Math.sin(t * 3.5); man.root.children[0].rotation.y = 0.06 * Math.sin(t * 1.7); } });
    }
  }
  /** People who have stopped on the pass to watch the fight, and some by the lanterns at the finish. */
  function onlookers(mat: THREE.Material) {
    for (const q of WATCHERS) for (let i = 0; i < q.count; i++) {
      const p = person(NIGHT[(i * 2 + q.look) % NIGHT.length], mat), s = q.s + i * 1.25, d = q.d + (i % 2) * 0.7 * Math.sign(q.d), k = 0.90 + r() * 0.12, off = r() * 9, act = q.turn === undefined ? 3 : (i + q.look) % 3; p.root.scale.setScalar(k); stand(p.root, s, d, (q.turn ?? 0) + (r() - 0.5) * 0.35);
      add({ s, root: p.root, move(t) {
        const u = t + off; if (act === 0) { p.arms[1].upper.rotation.set(-1.6 + 0.05 * Math.sin(u * 2), 0, 0.12); p.arms[1].fore.rotation.set(-0.08, 0, 0); rest(p, 0, 0.2); } // points
        else if (act === 1) for (const a of [0, 1]) { p.arms[a].upper.rotation.set(-1.15, 0, (a ? -1 : 1) * 0.22); p.arms[a].fore.rotation.set(-0.75, 0, (a ? -1 : 1) * 0.25); } // films it
        else if (act === 2) for (const a of [0, 1]) { p.arms[a].upper.rotation.set(-0.3, 0, (a ? 1 : -1) * (2.35 + 0.12 * Math.sin(u * 6))); p.arms[a].fore.rotation.set(-0.9, 0, (a ? -1 : 1) * 0.8); } // hands on head
        else { wave(p, i % 2, u); rest(p, 1 - (i % 2), 0.3); } p.root.children[0].rotation.y = 0.07 * Math.sin(u * 0.9);
      } });
    }
  }
  return {
    init() { const mat = lifeMaterial(); if (track.id === 'bay') { cows(mat); hikers(mat); } else if (track.id === 'pass') onlookers(mat); else locals(mat); },
    update({ dt, ride, paused }: FrameInfo) {
      if (!paused) clock += dt;
      for (const b of beings) { const near = b.s - ride.s, on = near > -25 && near < 330; if (on) b.move?.(clock, near); b.root.visible = on; }
    },
  };
}
