// The road: single source of truth for physics, meshes, terrain and camera.
import type { Corner, Edge, EdgeType, RoadQuery, RoadSample, Section, Vec3 } from './types.ts';
import { clamp, lerp, smoothstep } from './noise.ts';
import { track, type TrackId } from './track.ts';

type Piece = ({ straight: number } | { turn: number; radius: number }) & { grade?: number; bridge?: boolean }; // turn in degrees, positive right
const S = (straight: number): Piece => ({ straight });
const T = (turn: number, radius: number): Piece => ({ turn, radius });

interface SectionDef { id: Section['id']; name: string; kmh: number; grade: number; pieces: Piece[] }

const FJORD: SectionDef[] = [
  { id: 'summit', name: 'Summit', kmh: 85, grade: 0.085, pieces: [
    S(90), T(25, 120), S(60), T(-45, 110), S(50), T(50, 90), S(40), T(-40, 100), S(90), T(20, 150), S(131)] },
  { id: 'sweepers', name: 'Open sweepers', kmh: 105, grade: 0.09, pieces: [
    T(-60, 140), S(110), T(70, 120), S(120), T(-50, 180), S(160), T(55, 130), S(90), T(-45, 110), S(258)] },
  { id: 'cliff', name: 'Cliff traverse', kmh: 112, grade: 0.095, pieces: [
    T(30, 160), S(90), T(-25, 120), S(70), T(40, 90), S(60), T(-35, 100), S(110), T(30, 140), S(80), T(-30, 85), S(90), T(25, 110), S(60), T(-25, 150), S(249)] },
  { id: 'hairpins', name: 'Hairpins', kmh: 88, grade: 0.09, pieces: [
    S(70), T(160, 24), S(190), T(-160, 24), S(200), T(160, 24), S(180), T(-155, 25), S(130), T(20, 120), S(119)] },
  { id: 'fjord', name: 'Fjord run', kmh: 135, grade: 0.095, pieces: [
    S(140), T(-35, 200), S(180), T(30, 180), S(160), T(-20, 250), S(120), T(25, 130), S(340)] },
];

/** Hawk Hill to San Francisco. Heading 0 is due south, so right is west, towards the ocean and the sunset. */
const BRIDGE = 1500;
const BAY: SectionDef[] = [
  { id: 'redwoods', name: 'Redwoods', kmh: 88, grade: 0.085, pieces: [
    S(80), T(20, 150), S(60), T(-45, 110), S(70), T(55, 95), S(50), T(-50, 105), S(80), T(40, 120), S(60), T(-55, 110), S(60), T(35, 130), S(100)] },
  { id: 'hawkhill', name: 'Hawk Hill', kmh: 108, grade: 0.08, pieces: [
    T(-60, 150), S(150), T(35, 140), S(90), T(-50, 120), S(120), T(40, 150), S(180)] },
  { id: 'headlands', name: 'Headlands', kmh: 108, grade: 0.085, pieces: [
    T(-45, 110), S(100), T(40, 95), S(70), T(-50, 90), S(110), T(45, 100), S(80), T(-40, 120), S(90), T(25, 110), S(120), T(-25, 140), S(90)] },
  { id: 'switchbacks', name: 'Switchbacks', kmh: 88, grade: 0.085, pieces: [
    S(80), T(165, 26), S(230), T(-165, 26), S(250), T(20, 110), S(60)] },
  { id: 'bridge', name: 'Golden Gate', kmh: 128, grade: 0.07, pieces: [
    S(60), T(65, 75), S(90), { straight: BRIDGE, grade: 0.035, bridge: true }, { straight: 40, grade: 0.04 }, { turn: -15, radius: 220, grade: 0.05 }, { straight: 250, grade: 0.05 }] },
];
/** Same piece, on its own slope. */
const at = (grade: number, p: Piece): Piece => ({ ...p, grade });
/** Bends stacked down a face: right and left in turn, easing for each bend and dropping away after it. */
const zigzag = (n: number, turn: number, legs: number[], easy: number, steep: number): Piece[] =>
  Array.from({ length: n }, (_, i) => [at(easy, T(i % 2 ? -turn : turn, 24)), at(steep, S(legs[i % legs.length]))]).flat();
/** A mountain pass above Tokyo, laid out like Irohazaka: a run in, one zigzag, a tall stack, four quick ones, an open traverse, a last zigzag and a fast way out.
 *  The city lies to the right (+x). The slope keeps changing: a crest, then a pitch that falls away, so it always feels downhill. */
const PASS: SectionDef[] = [
  { id: 'shrine', name: 'Lantern Shrine', kmh: 98, grade: 0.11, pieces: [
    S(90), T(-20, 150), S(60), T(45, 110), at(0.085, S(70)), at(0.14, T(-55, 95)), at(0.14, S(60)), T(50, 105), at(0.085, S(80)), at(0.145, T(-40, 120)), at(0.145, S(60)), at(0.09, T(-18, 130)), S(100)] },
  { id: 'blossom', name: 'Blossom Road', kmh: 96, grade: 0.11, pieces: [
    at(0.14, S(30)), at(0.14, T(-32, 130)), at(0.09, S(60)), ...zigzag(2, 165, [140, 100], 0.08, 0.145), at(0.09, T(62, 110)), at(0.14, S(110)), at(0.11, T(-62, 110)), at(0.09, S(40))] },
  { id: 'stack', name: 'Stacked Hairpins', kmh: 84, grade: 0.12, pieces: [
    ...zigzag(6, 165, [150, 140], 0.08, 0.145), ...zigzag(4, 150, [62, 62], 0.085, 0.13)] },
  { id: 'overlook', name: 'Tokyo Overlook', kmh: 112, grade: 0.11, pieces: [
    at(0.08, T(108, 60)), at(0.075, S(90)), at(0.15, S(190)), at(0.10, S(120)), at(0.14, T(-75, 80)), at(0.14, S(80)), at(0.09, T(-30, 110)), at(0.10, S(70))] },
  { id: 'valley', name: 'Bamboo Valley', kmh: 118, grade: 0.10, pieces: [
    ...zigzag(4, 160, [105, 95], 0.08, 0.14), at(0.10, T(95, 90)), at(0.14, S(140)), at(0.10, T(-35, 160)), at(0.13, S(130)), T(35, 160), at(0.12, S(110)), at(0.07, T(-20, 200)), at(0.06, S(290))] },
];
/** end: height of the road at the finish, above the water. from: where the road starts. tight: metres left out of the hairpin section at either end. */
const DESIGNS: Record<TrackId, { sections: SectionDef[]; end: number; from: [number, number]; hair: Section['id']; tight: [number, number] }> = {
  fjord: { sections: FJORD, end: 7, from: [0, 0], hair: 'hairpins', tight: [30, 260] },
  bay: { sections: BAY, end: 24, from: [3200, 200], hair: 'switchbacks', tight: [30, 90] },
  pass: { sections: PASS, end: 26, from: [0, 300], hair: 'stack', tight: [30, 0] },
};

/** The names of each track's areas, in order, without building the road. */
export const areaNames = (id: TrackId): string[] => DESIGNS[id].sections.map((q) => q.name);

export const HALF_WIDTH = 3.6;
/** From the centre line to the barrier on the bridge: wider than the road, for arriving fast. */
const BRIDGE_EDGE = 6.4;
/** The drop-in: every track starts steep, then ease into the first section's own grade. Metres (the change is spread over 60 m either side) and grade. */
const DROP_IN = { until: 180, grade: 0.2 };
const FLAT_FINISH = 150;
/** Road left after the finish line, for rolling to a stop. */
const ROLL_OUT = 70;
const RUNOUT = 60;
const MAX_EXTENT = 36;

/** Box blur over a table with 1 m spacing. Applied twice it gives smooth corner entries. */
function blur(src: Float64Array, radius: (i: number) => number): Float64Array {
  const sum = new Float64Array(src.length + 1);
  for (let i = 0; i < src.length; i++) sum[i + 1] = sum[i] + src[i];
  return src.map((_, i) => {
    const r = Math.min(radius(i), i, src.length - 1 - i);
    return (sum[i + r + 1] - sum[i - r]) / (2 * r + 1);
  });
}

export function createRoad(id: TrackId = track.id): RoadQuery {
  const design = DESIGNS[id];
  let span: [number, number] | null = null;
  const kappa: number[] = [], grades: number[] = [];
  const sections: Section[] = [];
  let carry = 0;
  for (const def of design.sections) {
    const start = kappa.length;
    for (const p of def.pieces) {
      const len = 'straight' in p ? p.straight : Math.abs(p.turn) * Math.PI / 180 * p.radius;
      const n = Math.round(len + carry); carry += len - n;
      // Keep the exact angle even though the length is rounded.
      const k = 'straight' in p ? 0 : p.turn * Math.PI / 180 / n;
      if (p.bridge) span = [kappa.length, kappa.length + n];
      for (let i = 0; i < n; i++) { kappa.push(k); grades.push(p.grade ?? def.grade); }
    }
    sections.push({ id: def.id, name: def.name, start, end: kappa.length, targetSpeed: def.kmh / 3.6 });
  }
  const length = kappa.length - 1;
  sections[sections.length - 1].end = length;
  const N = kappa.length;
  const usual = grades[0];
  for (let i = 0; i < DROP_IN.until; i++) grades[i] = DROP_IN.grade;
  for (let i = N - FLAT_FINISH; i < N; i++) grades[i] = 0.004;

  const rawK = Float64Array.from(kappa);
  // Tight bends get short entries, fast bends long ones.
  const hair = sections.find((q) => q.id === design.hair)!;
  const sharp = new Uint8Array(N); // the pass has tight bends all over
  if (id === 'pass') for (let i = 0; i < N; i++) if (Math.abs(rawK[i]) > 1 / 40) sharp.fill(1, Math.max(0, i - 14), i + 15);
  const ease = (i: number) => (id === 'pass' ? (sharp[i] ? 5 : 11) : i > hair.start + design.tight[0] && i < hair.end - design.tight[1] ? 5 : 11);
  const K = blur(blur(rawK, ease), ease);
  const G = blur(blur(Float64Array.from(grades), () => 30), () => 30);

  const X = new Float64Array(N), Y = new Float64Array(N), Z = new Float64Array(N), HD = new Float64Array(N);
  [X[0], Z[0]] = design.from;
  // A steeper start covers less ground. Begin that much further on, so the rest of the road stays exactly where it was.
  for (let i = 1, h = 0; i <= DROP_IN.until + 60; i++) {
    const g = (G[i - 1] + G[i]) / 2, lost = 1 / Math.hypot(1, usual) - 1 / Math.hypot(1, g), next = h + (K[i - 1] + K[i]) / 2;
    X[0] += Math.sin((h + next) / 2) * lost; Z[0] -= Math.cos((h + next) / 2) * lost; h = next;
  }
  for (let i = 1; i < N; i++) {
    HD[i] = HD[i - 1] + (K[i - 1] + K[i]) / 2;
    const h = (HD[i - 1] + HD[i]) / 2, g = (G[i - 1] + G[i]) / 2, flat = 1 / Math.hypot(1, g);
    X[i] = X[i - 1] + Math.sin(h) * flat; Z[i] = Z[i - 1] - Math.cos(h) * flat; Y[i] = Y[i - 1] - g * flat;
  }
  const lift = design.end - Y[N - 1];
  for (let i = 0; i < N; i++) Y[i] += lift;
  const B = blur(Float64Array.from(K, (k) => clamp(k * 5, -0.07, 0.07)), () => 8);

  const at = (a: Float64Array, s: number) => {
    const c = clamp(s, 0, length), i = Math.min(Math.floor(c), N - 2);
    return lerp(a[i], a[i + 1], c - i);
  };

  const blank = (): RoadSample => ({ s: 0, x: 0, y: 0, z: 0, heading: 0, curvature: 0, grade: 0, bank: 0, halfWidth: HALF_WIDTH,
    forward: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 0 } });

  function sample(s: number, out: RoadSample = blank()): RoadSample {
    const h = at(HD, s), g = at(G, s), b = at(B, s);
    out.s = s; out.x = at(X, s); out.y = at(Y, s); out.z = at(Z, s);
    out.heading = h; out.curvature = at(K, s); out.grade = g; out.bank = b;
    const f = 1 / Math.hypot(1, g), r = 1 / Math.hypot(1, b);
    const F = out.forward, R = out.right, U = out.up;
    F.x = Math.sin(h) * f; F.y = -g * f; F.z = -Math.cos(h) * f;
    R.x = Math.cos(h) * r; R.y = -b * r; R.z = Math.sin(h) * r;
    U.x = R.y * F.z - R.z * F.y; U.y = R.z * F.x - R.x * F.z; U.z = R.x * F.y - R.y * F.x;
    // Runs straight on past both ends, so cameras and meshes have somewhere to be.
    const over = s < 0 ? s : s > length ? s - length : 0;
    if (over) { out.x += F.x * over; out.y += F.y * over; out.z += F.z * over; out.curvature = 0; }
    return out;
  }

  const tmp = blank();
  function toWorld(s: number, d: number, height = 0, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
    const p = sample(s, tmp);
    out.x = p.x + p.right.x * d + p.up.x * height;
    out.y = p.y + p.right.y * d + p.up.y * height;
    out.z = p.z + p.right.z * d + p.up.z * height;
    return out;
  }

  // Corners, found from the finished curve.
  const corners: Corner[] = [];
  for (let i = 0; i < N;) {
    if (Math.abs(K[i]) < 1 / 400) { i++; continue; }
    const dir = Math.sign(K[i]) as 1 | -1, start = i; let apex = i;
    while (i < N && K[i] * dir >= 1 / 400) { if (Math.abs(K[i]) > Math.abs(K[apex])) apex = i; i++; }
    corners.push({ start, apex: apex, end: i, radius: 1 / Math.abs(K[apex]), dir });
  }
  for (const c of corners) c.apex = Math.round((c.start + c.end) / 2);

  const sectionAt = (s: number) => sections.find((q) => s < q.end) ?? sections[sections.length - 1];

  // What stands beside the road. The valley and fjord are always on the +x side.
  const OFFSET: Record<EdgeType, number> = { snow: 4.5, verge: 5.6, rail: 4.4, rock: 5.0, blocks: 4.5, drop: 4.7 };
  const within = (v: number, a: number, b: number) => v >= a && v < b;
  function edgeType(s: number, side: -1 | 1): EdgeType {
    const sec = sectionAt(s), t = s - sec.start, len = sec.end - sec.start;
    // The bay: the hillside climbs to the north and falls to the sea in the south.
    if (sec.id === 'redwoods') return 'verge';
    if (sec.id === 'hawkhill') return side < 0 ? 'verge' : t < 60 ? 'verge' : within(t, 110, 330) || within(t, 700, 860) ? 'blocks' : 'rail';
    if (sec.id === 'headlands') return side < 0 ? (within(t, 80, 420) || within(t, 640, 960) ? 'rock' : 'verge') : within(t, 300, 400) || within(t, 800, 920) ? 'blocks' : 'rail';
    if (sec.id === 'switchbacks') {
      const bend = corners.find((c) => c.radius < 40 && s > c.start - 12 && s < c.end + 12);
      if (bend) return side === -bend.dir ? 'rail' : 'verge';
      return side === (Math.sin(at(HD, s)) > 0 ? -1 : 1) ? 'rail' : 'rock';
    }
    if (sec.id === 'bridge') return s < span![1] + 24 && (side > 0 || s > span![0] - 60) ? 'rail' : 'verge';
    // The pass: mountain on the left, the city on the right. In the zigzags the downhill side is whichever faces down the valley (-z).
    if (id === 'pass') {
      const bend = corners.find((c) => c.radius < 40 && s > c.start - 12 && s < c.end + 12);
      if (bend) return side === -bend.dir ? 'rail' : 'verge';
      if (sec.id === 'stack' || corners.some((c) => c.radius < 40 && s > c.start - 90 && s < c.end + 90)) return side === (Math.sin(at(HD, s)) > 0 ? -1 : 1) ? 'rail' : sec.id === 'blossom' ? 'verge' : 'rock';
      if (sec.id === 'shrine') return 'verge';
      if (sec.id === 'blossom') return 'verge';
      if (sec.id === 'overlook') return side < 0 ? (t < 420 ? 'verge' : 'rock') : within(t, 120, 520) ? 'blocks' : 'rail';
      return side < 0 ? 'verge' : len - t > 620 ? 'rail' : 'verge';
    }
    if (sec.id === 'summit') return side > 0 && within(t, 560, 700) ? 'blocks' : 'snow';
    if (sec.id === 'sweepers') {
      if (side < 0) return within(t, 420, 760) ? 'rock' : t < 60 ? 'snow' : 'verge';
      return within(t, 160, 300) || within(t, 900, 1040) ? 'blocks' : within(t, 620, 700) ? 'drop' : 'rail';
    }
    if (sec.id === 'cliff') {
      if (side < 0) return 'rock';
      return within(t, 300, 390) || within(t, 1010, 1100) ? 'blocks' : within(t, 700, 760) ? 'drop' : 'rail';
    }
    if (sec.id === 'hairpins') {
      if (t > len - 300) return side < 0 ? 'verge' : 'rail';
      // Rail along the downhill side of every leg and round the outside of every bend.
      const h = at(HD, s);
      const facing = Math.cos(h) >= 0 ? 1 : -1; // legs going -z have the valley on the right
      const bend = corners.find((c) => c.radius < 40 && s > c.start - 12 && s < c.end + 12);
      if (bend) return side === -bend.dir ? 'rail' : 'verge';
      return side === facing ? 'rail' : 'rock';
    }
    if (side < 0) return within(t, 200, 620) ? 'rock' : 'verge';
    return within(t, 420, 540) ? 'blocks' : 'rail';
  }
  // Offsets are blended where the type changes, so nothing juts into the road.
  const types: Record<string, EdgeType[]> = {}, offsets: Record<string, Float64Array> = {};
  for (const side of [-1, 1] as const) {
    types[side] = Array.from({ length: N }, (_, i) => edgeType(i, side));
    offsets[side] = blur(Float64Array.from(types[side], (t, i) => (span && i > span[0] - 20 && i < span[1] + 20 ? BRIDGE_EDGE : OFFSET[t])), () => 6);
  }
  const edge = (s: number, side: -1 | 1): Edge => ({ type: types[side][Math.round(clamp(s, 0, length))], offset: at(offsets[side], s) });

  // Corridor reach: 36 m, less where another leg of the road or the inside of a bend is close.
  const STEP = 4, CN = Math.floor(length / STEP) + 1;
  const ext: Record<string, Float64Array> = {};
  for (const side of [-1, 1] as const) {
    const raw = new Float64Array(CN);
    for (let i = 0; i < CN; i++) {
      const s = i * STEP, k = at(K, s) * side;
      let e = k > 1e-4 ? Math.min(MAX_EXTENT, 0.8 / k) : MAX_EXTENT;
      const px = at(X, s), pz = at(Z, s), h = at(HD, s), rx = Math.cos(h) * side, rz = Math.sin(h) * side;
      for (let j = 0; j < CN; j++) {
        const sj = j * STEP;
        const vx = at(X, sj) - px, vz = at(Z, sj) - pz, dist2 = vx * vx + vz * vz;
        if (Math.abs(sj - s) < 45 || dist2 > 5600) continue;
        // Largest e where the point (s, e) is still closer to s than to sj.
        const along = vx * rx + vz * rz;
        if (along > 0) e = Math.min(e, dist2 / (2 * along) - 1);
      }
      raw[i] = Math.max(e, 8);
    }
    const low = raw.map((_, i) => { let m = Infinity; for (let j = Math.max(0, i - 3); j <= Math.min(CN - 1, i + 3); j++) m = Math.min(m, raw[j]); return m; });
    ext[side] = blur(low, () => 2);
  }
  const extent = (s: number, side: -1 | 1) => {
    const c = clamp(s, 0, length) / STEP, i = Math.min(Math.floor(c), CN - 2);
    return lerp(ext[side][i], ext[side][i + 1], Math.min(1, c - i));
  };

  // How tall a rock cutting is, 0-1: off the fjord it grows and dies away over 80 m instead of standing up all at once.
  const tall = { [-1]: new Float32Array(N).fill(1), [1]: new Float32Array(N).fill(1) } as Record<number, Float32Array>;
  if (id !== 'fjord') for (const side of [-1, 1]) {
    const t = tall[side]; let run = 0;
    for (let i = 0; i < N; i++) t[i] = run = types[side][i] === 'rock' ? run + 1 : 0;
    run = 0; for (let i = N - 1; i >= 0; i--) { run = types[side][i] === 'rock' ? run + 1 : 0; t[i] = smoothstep(0, 80, Math.min(t[i], run)); }
  }

  // Ground shape beside the road, relative to the road plane, averaged over 9 m so it never steps.
  function shape(type: EdgeType, out: number, k = 1): number { // out = metres beyond the edge offset
    if (out <= 0) return type === 'snow' ? 0 : -0.05;
    switch (type) {
      case 'snow': return 1.5 * smoothstep(0, 1.3, out) + 0.12 * Math.max(0, out - 1.3);
      case 'verge': return -0.15 * smoothstep(0, 2, out) + 0.05 * out;
      case 'rock': return Math.min(out * 4, lerp(1.6, 9, k) + (out - 2.25) * lerp(0.1, 1.1, k));
      default: return -0.1 - 1.1 * Math.max(0, out - 0.7); // rail, blocks, drop: the hillside falls away
    }
  }
  function shoulderHeight(s: number, d: number): number {
    const side = d < 0 ? -1 : 1, a = Math.abs(d), p = sample(s, tmp), base = p.y - p.bank * clamp(d, -8, 8);
    if (a <= HALF_WIDTH) return base;
    let sum = 0;
    for (let i = -3; i <= 3; i++) {
      const q = clamp(s + i * 1.5, 0, length);
      sum += shape(types[side][Math.round(q)], a - at(offsets[side], q), tall[side][Math.round(q)]);
    }
    return base + sum / 7;
  }

  function nearest(x: number, z: number): { s: number; d: number; dist: number } {
    let best = 0, bd = Infinity;
    for (let i = 0; i < N; i += 8) { const dx = X[i] - x, dz = Z[i] - z, q = dx * dx + dz * dz; if (q < bd) { bd = q; best = i; } }
    for (let i = Math.max(0, best - 8), e = Math.min(N - 1, best + 8); i <= e; i++) { const dx = X[i] - x, dz = Z[i] - z, q = dx * dx + dz * dz; if (q < bd) { bd = q; best = i; } }
    const h = HD[best], along = (x - X[best]) * Math.sin(h) - (z - Z[best]) * Math.cos(h);
    const s = clamp(best + clamp(along, -1, 1), 0, length);
    const dx = x - at(X, s), dz = z - at(Z, s), h2 = at(HD, s);
    const side = dx * Math.cos(h2) + dz * Math.sin(h2);
    const dist = Math.hypot(dx, dz);
    return { s, d: side < 0 ? -dist : dist, dist };
  }

  // A bridge finishes the ride half way over, with the rest of it ahead.
  const over = span as [number, number] | null, finish = over ? Math.round((over[0] + over[1]) / 2) : length - ROLL_OUT;
  return { length, finish, sections, corners, span, sample, toWorld, edge, sectionAt, extent, shoulderHeight, nearest };
}

export const ROAD_RUNOUT = RUNOUT;
