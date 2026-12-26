// Bakes the land around the road: node tools/bake-terrain.ts   (about 15 seconds; run again whenever the road changes)
//   TRACK=bay (or pass) node tools/bake-terrain.ts bakes another track: shape-bay.ts and shape-pass.ts place the land, the rest is shared.
//   PREVIEW=out.ppm also writes a shaded map of the whole area.
//
// 1. Compose: ridge lines and glacial valleys placed by hand for the views from the road.
// 2. Erode from coarse to fine: rivers cut ravines, steep ground slides, droplets carve gullies. The roadside strip is held fixed.
// 3. Measure: sky visibility, sun shadow, hollows. 4. Triangulate by how much each spot can matter from the road.
import { writeFileSync } from 'node:fs';
import { createRoad, HALF_WIDTH } from '../src/core/road.ts';
import { clamp, fbm, lerp, noise3, rng, smoothstep as ss } from '../src/core/noise.ts';
import { track } from '../src/core/track.ts';
import { grove } from '../src/core/grove.ts';
import { shapeBay } from './shape-bay.ts';
import { shapePass } from './shape-pass.ts';
import { DOMAIN, H_BASE, H_STEP, TERRAIN_MAGIC } from '../src/landscape/terrain.ts';

const t0 = performance.now(), say = (m: string) => console.log(`${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${m}`);
const road = createRoad(), made = track.id === 'bay' ? shapeBay(road) : track.id === 'pass' ? shapePass(road) : null;

interface Grid { x: number; z: number; cell: number; nx: number; nz: number; h: Float32Array }
const grid = (x: number, z: number, cell: number, w: number, d: number): Grid => ({ x, z, cell, nx: w / cell + 1, nz: d / cell + 1, h: new Float32Array((w / cell + 1) * (d / cell + 1)) });
function each(g: Grid, fn: (x: number, z: number, k: number, i: number, j: number) => void) {
  for (let j = 0, k = 0; j < g.nz; j++) for (let i = 0; i < g.nx; i++, k++) fn(g.x + i * g.cell, g.z + j * g.cell, k, i, j);
}
function bilinear(g: Grid, x: number, z: number, a = g.h): number {
  const u = clamp((x - g.x) / g.cell, 0, g.nx - 1), v = clamp((z - g.z) / g.cell, 0, g.nz - 1), i = Math.min(u | 0, g.nx - 2), j = Math.min(v | 0, g.nz - 2);
  const p = u - i, q = v - j, k = j * g.nx + i;
  return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + g.nx] * (1 - p) + a[k + g.nx + 1] * p) * q;
}
function cubic(g: Grid, x: number, z: number): number { // Catmull-Rom, so finer grids do not start with facets
  const u = (x - g.x) / g.cell, v = (z - g.z) / g.cell, i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j;
  const w = (t: number) => [((-t + 2) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((-3 * t + 4) * t + 1) * t / 2, (t - 1) * t * t / 2];
  const a = w(p), b = w(q); let s = 0;
  for (let n = 0; n < 4; n++) for (let m = 0; m < 4; m++) s += a[m] * b[n] * g.h[clamp(j + n - 1, 0, g.nz - 1) * g.nx + clamp(i + m - 1, 0, g.nx - 1)];
  return s;
}

// ---- 1. Composition ------------------------------------------------------------------------------------------------
type Line = number[][];
/** Closest point on a polyline [x, z, a, b]: distance and the two values there. */
function along(line: Line, x: number, z: number, out: number[]): void {
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const p = line[i], q = line[i + 1], dx = q[0] - p[0], dz = q[1] - p[1];
    const t = clamp(((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz), 0, 1), d = Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t);
    if (d < best) { best = d; out[0] = d; out[1] = lerp(p[2], q[2], t); out[2] = lerp(p[3], q[3], t); }
  }
}
// Fjord and valleys: x, z, half width, floor height.
const FJORD: Line = [[600, 3500, 140, 420], [720, 1200, 200, 210], [820, -300, 280, 70], [900, -1300, 360, -15], [930, -2100, 430, -70], [900, -3000, 500, -80], [850, -4000, 580, -85],
  [840, -4700, 610, -90], [960, -5500, 640, -90], [1400, -6800, 600, -90], [2300, -8300, 640, -90], [3700, -10000, 760, -90], [5600, -11900, 950, -90], [8200, -13600, 1300, -90], [12000, -16000, 2200, -90]];
const VALLEYS: Line[] = [
  [[3300, -1050, 170, 760], [2300, -1500, 180, 610], [1300, -1850, 170, 440]],             // hanging valley opposite the sweepers
  [[3500, -4500, 220, 800], [2500, -4250, 230, 620], [1400, -3950, 200, 430]],             // hanging valley opposite the hairpins
  [[1200, -6600, 330, -80], [200, -7000, 270, -60], [-900, -7150, 230, 30], [-2600, -7500, 220, 330]], // side fjord behind the first hero peak
  [[-1700, -1700, 190, 900], [-1150, -1350, 200, 760], [-620, -1150, 150, 590]],           // cirque above the sweepers
  [[-1900, -4050, 200, 820], [-1200, -4150, 190, 620], [-420, -4080, 130, 330]],           // side valley above the hairpins
  [[2900, -9000, 420, -80], [4200, -8000, 320, -60], [5600, -6300, 260, 250]],
  [[3100, -9400, 420, -80], [1900, -10700, 330, -50], [300, -11600, 260, 200]],
];
// Ridges: x, z, crest height, how steeply it falls away.
const RIDGES: Line[] = [
  [[-1300, 2600, 1100, 0.7], [-1150, 1000, 980, 0.7], [-1250, -300, 1180, 0.8], [-1750, -1100, 1420, 0.95]],
  [[-1750, -1100, 1420, 0.95], [-2100, -1800, 1300, 0.85], [-1500, -2350, 1360, 0.9], [-980, -2950, 1430, 1.15], [-1250, -3500, 1060, 0.9]],
  [[-1650, -4600, 1150, 0.8], [-1050, -4900, 1050, 0.9], [-560, -5650, 1370, 1.25], [-150, -6150, 850, 1.1]],   // first hero peak: a horn straight off the water
  [[-2500, -8300, 1200, 0.8], [-900, -8350, 1080, 0.85], [350, -8500, 1180, 1.0], [980, -8250, 1580, 1.3], [1500, -8900, 1000, 1.0]], // second: dead ahead at the finish
  [[2700, 2400, 1150, 0.7], [2350, 700, 1200, 0.8], [2150, -500, 1380, 0.95], [2600, -950, 1180, 0.85]],
  [[2900, -2100, 1200, 0.85], [2100, -2850, 1620, 1.2], [2300, -3450, 1150, 0.9]],         // the throne across the fjord
  [[3000, -5000, 1250, 0.8], [2150, -5300, 1520, 1.15], [2450, -6300, 1180, 0.95], [3300, -7300, 1450, 1.0], [3500, -7800, 1000, 0.9]],
  [[4300, -9400, 1050, 0.8], [5300, -9300, 1420, 0.95], [6900, -10300, 1300, 0.8], [9000, -11200, 1150, 0.7]],
  [[-1500, -10800, 1250, 0.8], [900, -10200, 1200, 0.85], [2300, -9950, 1050, 0.95]],
  [[600, -12900, 1300, 0.8], [2700, -11700, 1400, 1.0], [4300, -12600, 1200, 0.85], [6400, -14300, 1100, 0.7]],
  [[-4200, 1500, 1300, 0.7], [-3700, -2500, 1500, 0.8], [-3500, -5200, 1400, 0.8], [-4300, -9000, 1500, 0.7]],
  [[4800, 1500, 1400, 0.7], [4500, -2500, 1650, 0.85], [4900, -5200, 1500, 0.8], [7000, -7500, 1450, 0.75], [9500, -8800, 1300, 0.7]],
];
// Average road position for each z, for the hillside the road is cut into.
const roadX: number[] = [], roadY: number[] = [], Z_STEP = 20;
{
  const pts = Array.from({ length: 1201 }, (_, i) => road.sample(i * 5));
  const end = road.sample(road.length);
  for (let i = 0; i < 260; i++) {
    const z = -i * Z_STEP + 100; let w = 0, x = 0, y = 0;
    for (const p of pts) { const g = Math.exp(-(((p.z - z) / 130) ** 2)); w += g; x += g * p.x; y += g * p.y; }
    if (w > 1e-3) { roadX.push(x / w); roadY.push(y / w); } else { roadX.push(end.x + 0.27 * (end.z - z)); roadY.push(6); }
  }
}
// Deltas: x, z, radius, direction uphill.
const DELTAS = [[1640, -4950, 330, 1, 0], [1540, -3050, 220, 1, 0], [2380, -7150, 330, 0.9, 0.4], [430, -6150, 230, -1, 0], [-250, -6900, 260, -0.5, 0.8], [3700, -8650, 330, 0.5, 0.8]];
const tmp = [0, 0, 0];
const smax = (a: number, b: number, k: number) => { const d = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + d * d * k * 0.25; };
function compose(x0: number, z0: number): number {
  if (made) return made.compose(x0, z0);
  const wx = fbm(x0 / 1100, 1.5, z0 / 1100, 4) * 330 + fbm(x0 / 260, 7.5, z0 / 260, 3) * 70, wz = fbm(x0 / 1100, 21.5, z0 / 1100, 4) * 330 + fbm(x0 / 260, 33.5, z0 / 260, 3) * 70;
  // Near the road the plan is kept exact, further out it wanders.
  const zi = clamp((100 - z0) / Z_STEP, 0, roadX.length - 1.001), zf = zi | 0;
  const rx = lerp(roadX[zf], roadX[zf + 1], zi - zf), ry = lerp(roadY[zf], roadY[zf + 1], zi - zf);
    const e = x0 - rx;
  const near = (1 - ss(150, 650, Math.abs(x0 - rx))) * ss(-5500, -5000, z0) * (1 - ss(150, 700, z0));
  const loose = 1 - near * 0.8, x = x0 + wx * loose, z = z0 + wz * loose;
  let h = 520 + fbm(x / 1900, 3, z / 1900, 4) * 620;
  for (const r of RIDGES) { along(r, x, z, tmp); const d = tmp[0]; h = smax(h, tmp[1] + 18 - tmp[2] * d * (1 - 0.22 * Math.min(1, d / 1600)), 90); }
  // Hillside with the road on it: benches above, a steepening drop below.
  const side = e > 0 ? ry - 0.62 * e : ry - e * 0.5 + Math.max(0, -e - 130) * 0.42;
  h = lerp(h, side, near * (e > 0 ? 1 : 1 - ss(120, 560, -e)));
  // Glaciers: flat floor, steep wall, then a shoulder.
  const carve = (line: Line, wall: number) => {
    along(line, line === FJORD ? x0 + wx * 0.5 * loose : x, line === FJORD ? z0 + wz * 0.5 * loose : z, tmp);
    const o = tmp[0] - tmp[1]; if (o > 1100) return;
    const u = o < 0 ? tmp[2] + 14 * (tmp[0] / tmp[1]) ** 2 : tmp[2] + 14 + Math.min(o * wall, 60 + o * wall * 0.92) + Math.max(0, o - 420) * 1.2;
    h = -smax(-h, -u, 50);
  };
  for (const v of VALLEYS) carve(v, 1.35);
  carve(FJORD, 1.6);
  return h;
}

/** River deltas on the shore: the only flat ground, so that is where people live. */
function deltas(g: Grid, lock: Lock) {
  if (made) return;
  const end = road.sample(road.length);
  each(g, (x, z, k) => {
    // A low green headland past the finish, so the road does not run into the sea.
    const a = (x - end.x) * end.forward.x + (z - end.z) * end.forward.z, d = (x - end.x) * end.right.x + (z - end.z) * end.right.z;
    if (a > 40 && a < 430 && d > -170 && d < 60 && !lock.fixed[k]) {
      const w = (1 - ss(14, 58, d + a * 0.04)) * (1 - ss(230, 420, a)) * ss(-165, -60, d) * ss(40, 100, a);
      g.h[k] = lerp(g.h[k], 6.5 + Math.max(0, -d - 12) * 0.22 + fbm(x / 45, 6, z / 45, 3) * 4 * ss(110, 170, a), w);
    }
    for (const [cx, cz, r, nx, nz] of DELTAS) {
      const d = Math.hypot(x - cx, z - cz) / r * (1 + 0.5 * fbm(x / 190, 2, z / 190, 3)); if (d >= 1 || lock.fixed[k]) continue;
      g.h[k] = lerp(g.h[k], 7 + ((x - cx) * nx + (z - cz) * nz) * 0.09 + fbm(x / 60, 5, z / 60, 3) * 5, 1 - ss(0.5, 1, d));
    }
  });
}
/** Hollows below sea level that the sea cannot reach would show as stray ponds: fill them. */
function dryPits(g: Grid) {
  const { nx, h } = g, wet = new Uint8Array(h.length), todo: number[] = [];
  for (let k = 0; k < h.length; k++) if (h[k] < -45) { wet[k] = 1; todo.push(k); }
  while (todo.length) { const k = todo.pop()!, i = k % nx; for (const q of [i ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k - nx, k + nx]) if (q >= 0 && q < h.length && !wet[q] && h[q] < 0) { wet[q] = 1; todo.push(q); } }
  for (let k = 0; k < h.length; k++) if (!wet[k] && h[k] < 0) h[k] = 1;
}
/** Nothing between the road and the fjord may rise into the view: the ground stays under a line falling away from the road. */
function openView(g: Grid, lock: Lock) {
  if (made) { each(g, (x, z, k) => { if (lock.fixed[k]) return; const top = made.ceiling(x, z); if (g.h[k] > top - 20) g.h[k] = -smax(-g.h[k], -top, 20); }); return; }
  each(g, (x, z, k) => {
    if (lock.fixed[k] || z > 90 || z < -4830) return;
    const zi = clamp((100 - z) / Z_STEP, 0, roadX.length - 1.001), zf = zi | 0, e = x - lerp(roadX[zf], roadX[zf + 1], zi - zf);
    if (e < (z < -3180 && z > -3600 ? -140 : -45) && e > -700) { // and on the mountain side it never dips below the road
      const floor = lerp(roadY[zf], roadY[zf + 1], zi - zf) + 1 + 0.12 * -e; if (g.h[k] < floor + 20) g.h[k] = smax(g.h[k], floor, 20); return;
    }
    if (e < 60 || e > 1500) return;
    const top = lerp(roadY[zf], roadY[zf + 1], zi - zf) - 0.42 * e - 4 + Math.max(0, e - 560) * 1.5;
    if (g.h[k] > top - 40) g.h[k] = -smax(-g.h[k], -top, 80);
  });
}

// ---- The strip beside the road, held fixed --------------------------------------------------------------------------
const SQ = Math.SQRT2;
interface Lock { fixed: Uint8Array; height: Float32Array }
/** Position relative to the road, carrying straight on past both ends as the roadside mesh does. */
function locate(x: number, z: number) {
  const n = road.nearest(x, z); let over = 0, d = n.d; if (road.span && n.s > road.span[0] && n.s < road.span[1]) return { s: n.s, d, over: 1e4 }; // nothing on the ground under a bridge
  if (n.s <= 0.01 || n.s >= road.length - 0.01) {
    const p = road.sample(n.s), a = (x - p.x) * p.forward.x + (z - p.z) * p.forward.z, end = n.s > 1 ? 1 : -1;
    if (a * end > 0) { over = Math.min(Math.abs(a), 1e4) * end; d = (x - p.x) * p.right.x + (z - p.z) * p.right.z; }
  }
  return { s: n.s, d, over };
}
const nearMask = (() => { // quick reject: 32 m squares within reach of the road
  const m = new Set<number>();
  for (let s = -140; s <= road.length + 140; s += 10) { const p = road.sample(s), i = Math.floor(p.x / 32), j = Math.floor(p.z / 32); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) m.add((i + a) * 4096 + j + b); }
  return (x: number, z: number) => m.has(Math.floor(x / 32) * 4096 + Math.floor(z / 32));
})();
/** How far outside the roadside strip a point is (negative = inside), or Infinity. */
function outside(x: number, z: number): number {
  if (!nearMask(x, z)) return Infinity;
  const l = locate(x, z); if (Math.abs(l.over) > 112) return Infinity;
  return Math.abs(l.d) - road.extent(l.s, l.d < 0 ? -1 : 1);
}
const hair = road.sections.find((q) => q.id === 'switchbacks' || q.id === 'hairpins' || q.id === 'stack')!, TAIL = made ? 90 : 260; // the hairpin section runs on straight for its last TAIL metres
/** Among stacked bends: `inner` metres inside the ends of the stretch. The pass has several such stretches, so there it goes by the bends themselves. */
const tightBends = road.corners.filter((c) => c.radius < 40);
const stacked = (s: number, from: number, to: number) => (track.id === 'pass' ? tightBends.some((c) => s > c.start - 110 + from && s < c.end + 110 - to) : s > hair.start + 40 + from && s < hair.end - TAIL - to);
function lockTo(g: Grid): Lock {
  const fixed = new Uint8Array(g.h.length), height = new Float32Array(g.h.length), margin = g.cell * 0.8;
  each(g, (x, z, k) => {
    if (!nearMask(x, z)) return;
    const l = locate(x, z); if (Math.abs(l.over) > 112) return;
    const side = l.d < 0 ? -1 : 1, a = Math.abs(l.d), ext = road.extent(l.s, side);
    if (a > ext + margin) return;
    // Between stacked hairpin legs the two shoulder shapes contradict each other by up to 50 m: hold only the inner part, let the rest settle between them.
    if (stacked(l.s, 0, 0) && a > Math.max(road.edge(l.s, side).offset + 3.5, ext * 0.3)) return;
    const base = road.sample(l.s).y - road.sample(l.s).grade * l.over;
    let y = road.shoulderHeight(l.s, l.d) + (l.over ? base - road.sample(l.s).y : 0);
    // Cells next to the lane stay below it, or interpolation would lift rock walls into the road.
    const reach = HALF_WIDTH + g.cell * 1.5;
    if (a < reach) y = Math.min(y, base - Math.abs(road.sample(l.s).bank) * 8 - 0.35 - 0.12 * g.cell * 0.5);
    fixed[k] = 1; height[k] = y;
  });
  return { fixed, height };
}
/** Bend the ground to meet the fixed strip: spreads the mismatch outward smoothly and lets it die away. */
function meet(g: Grid, lock: Lock, rounds: number, reach: number) {
  const { nx, nz, h } = g, diff = new Float32Array(h.length), free: number[] = [];
  const dist = new Float32Array(h.length).fill(1e9);
  each(g, (_x, _z, k) => { if (lock.fixed[k]) { diff[k] = lock.height[k] - h[k]; dist[k] = 0; } });
  for (let k = 0; k < h.length; k++) { if (k % nx) dist[k] = Math.min(dist[k], dist[k - 1] + 1); if (k >= nx) dist[k] = Math.min(dist[k], dist[k - nx] + 1, k % nx ? dist[k - nx - 1] + 1.41 : 1e9, k % nx < nx - 1 ? dist[k - nx + 1] + 1.41 : 1e9); }
  for (let k = h.length - 1; k >= 0; k--) { if (k % nx < nx - 1) dist[k] = Math.min(dist[k], dist[k + 1] + 1); if (k < h.length - nx) dist[k] = Math.min(dist[k], dist[k + nx] + 1, k % nx < nx - 1 ? dist[k + nx + 1] + 1.41 : 1e9, k % nx ? dist[k + nx - 1] + 1.41 : 1e9); }
  each(g, (_x, _z, k, i, j) => { if (!lock.fixed[k] && dist[k] * g.cell < reach && i > 0 && j > 0 && i < nx - 1 && j < nz - 1) free.push(k); });
  for (let r = 0; r < rounds; r++) {
    const step = (k: number) => { const m = (diff[k - 1] + diff[k + 1] + diff[k - nx] + diff[k + nx]) / 4; diff[k] += 1.85 * (m - diff[k]); };
    if (r & 1) for (let i = free.length - 1; i >= 0; i--) step(free[i]); else for (const k of free) step(k);
  }
  for (let k = 0; k < h.length; k++) h[k] += diff[k];
}

/** Rivers undercut the fixed strip and cliffs pile up above it. Limit how fast the ground may fall or climb away from the strip; the limit varies, which leaves ribs and gullies. */
function shoulders(g: Grid, lock: Lock) {
  const { nx, nz, cell, h } = g, n = h.length, lo = new Float32Array(n).fill(-1e9), hi = new Float32Array(n).fill(1e9), down = new Float32Array(n), up = new Float32Array(n);
  each(g, (x, z, k) => {
    if (lock.fixed[k]) lo[k] = hi[k] = h[k];
    const r = 0.5 + fbm(x / 75, 12, z / 75, 3) * 1.1, b = 0.5 + 0.8 * fbm(x / 300, 14, z / 300, 2);
    down[k] = clamp(0.55 + 0.75 * r * b + 0.35 * b, 0.5, 1.5) * cell; up[k] = clamp(0.8 + 1.5 * r * b + 0.5 * b, 0.8, 2.4) * cell;
  });
  const pull = (k: number, q: number, len: number) => { const a = lo[q] - down[k] * len, b = hi[q] + up[k] * len; if (a > lo[k]) lo[k] = a; if (b < hi[k]) hi[k] = b; };
  for (let r = 0; r < 2; r++) {
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (lock.fixed[k]) continue; pull(k, k - 1, 1); pull(k, k - nx, 1); pull(k, k - nx - 1, SQ); pull(k, k - nx + 1, SQ); }
    for (let j = nz - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) { const k = j * nx + i; if (lock.fixed[k]) continue; pull(k, k + 1, 1); pull(k, k + nx, 1); pull(k, k + nx + 1, SQ); pull(k, k + nx - 1, SQ); }
  }
  // Soften the limits so they do not print their own pattern on the slope.
  for (let r = 0; r < 6; r++) for (const a of [lo, hi]) for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (!lock.fixed[k] && Math.abs(a[k]) < 1e5) { const m = (a[k - 1] + a[k + 1] + a[k - nx] + a[k + nx]) / 4; if (Math.abs(m) < 1e5) a[k] = m; } }
  // The blend lifts the ground by up to a quarter of its width, so it starts narrow at the strip. A full 10 m there left a ridge of 4 m teeth along the edge.
  const away = new Float32Array(n).fill(1e9), nearer = (k: number, q: number, len: number) => { away[k] = Math.min(away[k], away[q] + len * cell); };
  for (let k = 0; k < n; k++) if (lock.fixed[k]) away[k] = 0;
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; nearer(k, k - 1, 1); nearer(k, k - nx, 1); nearer(k, k - nx - 1, SQ); nearer(k, k - nx + 1, SQ); }
  for (let j = nz - 2; j > 0; j--) for (let i = nx - 2; i > 0; i--) { const k = j * nx + i; nearer(k, k + 1, 1); nearer(k, k + nx, 1); nearer(k, k + nx + 1, SQ); nearer(k, k + nx - 1, SQ); }
  for (let k = 0; k < n; k++) if (!lock.fixed[k]) { const soft = cell > 4 ? 10 : clamp(away[k] * 0.25, 0.5, 10); if (h[k] < lo[k] + soft) h[k] = smax(h[k], lo[k], soft); if (h[k] > hi[k]) h[k] = hi[k]; }
}
/** Low knolls only between the hairpin legs, so the rider sees the next bend below. */
function calmHairpins(g: Grid, lock: Lock) {
  const legs = (track.id === 'pass' ? Array.from({ length: Math.floor(road.length / 6) }, (_, i) => i * 6).filter((s) => stacked(s, 0, 0)) : Array.from({ length: Math.ceil((hair.end - hair.start) / 6) }, (_, i) => hair.start + i * 6)).map((s) => road.sample(s));
  each(g, (x, z, k) => {
    if (lock.fixed[k] || (!made && (z > -3180 || z < -3600)) || !nearMask(x, z)) return;
    const l = locate(x, z); if (Math.abs(l.d) > 60 || !stacked(l.s, 20, -30)) return;
    let w = 0, y = 0; for (const p of legs) { const q = 1 / (1 + ((p.x - x) ** 2 + (p.z - z) ** 2) ** 1.5); w += q; y += q * p.y; }
    const top = y / w + 7 + Math.max(0, Math.abs(l.d) - 32) * 1.5; if (g.h[k] > top - 5) g.h[k] = Math.min(g.h[k], -smax(-g.h[k], -top, 10));
  });
}

// ---- 2. Erosion -----------------------------------------------------------------------------------------------------
const HMIN = -120, BUCKET = 0.5, BUCKETS = 5000;
/** Visits every cell from the outlets upward. Fills hollows for routing, and finds where each cell drains to. */
let wander = 1;
function drain(g: Grid) {
  const jitter = rng(wander++);
  const { nx, nz, h } = g, n = h.length, order = new Int32Array(n), to = new Int32Array(n).fill(-1), full = new Float32Array(n), seen = new Uint8Array(n);
  const head = new Int32Array(BUCKETS).fill(-1), next = new Int32Array(n), N8 = [-1, 1, -nx, nx, -nx - 1, -nx + 1, nx - 1, nx + 1];
  const push = (k: number) => { const b = clamp(((full[k] - HMIN) / BUCKET) | 0, 0, BUCKETS - 1); next[k] = head[b]; head[b] = k; return b; };
  for (let k = 0; k < n; k++) { const i = k % nx, j = (k / nx) | 0; if (h[k] < 0 || !i || !j || i === nx - 1 || j === nz - 1) { seen[k] = 1; full[k] = h[k]; push(k); } }
  let c = 0;
  for (let b = 0; b < BUCKETS;) {
    const k = head[b]; if (k < 0) { b++; continue; }
    head[b] = next[k]; order[c++] = k;
    const i = k % nx, j = (k / nx) | 0; if (!i || !j || i === nx - 1 || j === nz - 1) { for (const o of N8) { const q = k + o; if (q < 0 || q >= n || seen[q] || Math.abs(q % nx - i) > 1) continue; seen[q] = 1; full[q] = Math.max(h[q], full[k] + 1e-3); to[q] = k; push(q); } continue; }
    let steep = 0;
    if (!(h[k] < 0)) for (let m = 0; m < 8; m++) { const q = k + N8[m]; if (!seen[q]) continue; const s = (full[k] - full[q]) / (m < 4 ? 1 : SQ) * (0.7 + 0.6 * jitter()); if (s > steep) { steep = s; to[k] = q; } }
    for (let m = 0; m < 8; m++) { const q = k + N8[m]; if (seen[q]) continue; seen[q] = 1; full[q] = Math.max(h[q], full[k] + 1e-3); to[q] = k; push(q); }
  }
  const area = new Float32Array(n).fill(g.cell * g.cell);
  for (let m = n - 1; m >= 0; m--) { const k = order[m]; if (to[k] >= 0) area[to[k]] += area[k]; }
  return { order, to, full, area };
}
/** River cutting (stream power law, solved implicitly) and landslides on ground steeper than its rock can hold. */
function rivers(g: Grid, fixed: Uint8Array, rounds: number, strength: number, steepest: Float32Array) {
  if (made) { rounds = Math.ceil(rounds * 0.4); strength *= 0.6; }
  const { h, nx } = g;
  for (let r = 0; r < rounds; r++) {
    const { order, to, full, area } = drain(g);
    for (let m = 0; m < order.length; m++) {
      const k = order[m], q = to[k]; if (q < 0 || fixed[k] || h[k] < 0) continue;
      if (full[k] > h[k] + 0.01) { h[k] += Math.min(full[k] - h[k], 6) * 0.35; continue; } // sediment settles in hollows
      const o = Math.abs(k - q), len = g.cell * (o === 1 || o === nx ? 1 : SQ);
      const f = strength * Math.sqrt(area[k]) / len, base = Math.min(h[q], h[k]);
      h[k] = Math.min((h[k] + f * base) / (1 + f), h[q] + steepest[k] * len);
    }
  }
}
/** Loose rock slides until it rests, building scree below cliffs. */
function scree(g: Grid, fixed: Uint8Array, rounds: number, rest: Float32Array) {
  const { nx, nz, h, cell } = g, N4 = [-1, 1, -nx, nx];
  for (let r = 0; r < rounds; r++) for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i; let best = 0, at = -1;
    for (const o of N4) { const s = h[k] - h[k + o]; if (s > best) { best = s; at = k + o; } }
    const extra = best - rest[k] * cell; if (extra <= 0 || at < 0) continue;
    const m = extra * 0.25; if (!fixed[k]) h[k] -= m; if (!fixed[at]) h[at] += m;
  }
}
/** Rain drops that pick up and drop soil on the way down: the small gullies and fans. */
function droplets(g: Grid, fixed: Uint8Array, count: number, seed: number, cut: number) {
  const { nx, nz, h } = g, rnd = rng(seed), R = 2, off: number[] = [], wt: number[] = []; let sum = 0;
  for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) { const w = Math.max(0, R + 0.3 - Math.hypot(a, b)); if (w) { off.push(b * nx + a); wt.push(w); sum += w; } }
  for (let i = 0; i < wt.length; i++) wt[i] /= sum;
  for (let n = 0; n < count; n++) {
    let x = R + 1 + rnd() * (nx - 2 * R - 3), z = R + 1 + rnd() * (nz - 2 * R - 3), dx = 0, dz = 0, v = 1, water = 1, load = 0;
    for (let life = 0; life < 48; life++) {
      const i = x | 0, j = z | 0, k = j * nx + i, p = x - i, q = z - j;
      const a = h[k], b = h[k + 1], c = h[k + nx], d = h[k + nx + 1], here = (a * (1 - p) + b * p) * (1 - q) + (c * (1 - p) + d * p) * q;
      if (here < 0) break;
      const gx = ((b - a) * (1 - q) + (d - c) * q) / g.cell, gz = ((c - a) * (1 - p) + (d - b) * p) / g.cell;
      dx = dx * 0.08 - gx * 0.92; dz = dz * 0.08 - gz * 0.92; const l = Math.hypot(dx, dz); if (l < 1e-4) break;
      dx /= l; dz /= l; x += dx; z += dz;
      if (x < R + 1 || z < R + 1 || x > nx - R - 2 || z > nz - R - 2) break;
      const i2 = x | 0, j2 = z | 0, k2 = j2 * nx + i2, p2 = x - i2, q2 = z - j2;
      const fall = here - ((h[k2] * (1 - p2) + h[k2 + 1] * p2) * (1 - q2) + (h[k2 + nx] * (1 - p2) + h[k2 + nx + 1] * p2) * q2);
      const room = Math.max(fall / g.cell, 0.02) * v * water * cut;
      if (fall < 0 || load > room) {
        const drop = fall < 0 ? Math.min(-fall, load) : (load - room) * 0.25; load -= drop;
        if (!fixed[k]) h[k] += drop * (1 - p) * (1 - q); if (!fixed[k + 1]) h[k + 1] += drop * p * (1 - q);
        if (!fixed[k + nx]) h[k + nx] += drop * (1 - p) * q; if (!fixed[k + nx + 1]) h[k + nx + 1] += drop * p * q;
      } else {
        const take = Math.min((room - load) * 0.35, fall * 0.8); load += take;
        for (let m = 0; m < off.length; m++) { const o = k + off[m]; if (!fixed[o]) h[o] -= take * wt[m]; }
      }
      v = Math.min(Math.sqrt(Math.max(0, v * v + fall * 0.6 / g.cell * 4)), 6); water *= 0.965;
    }
  }
}
/** Erosion lowers everything a little. Give back the broad loss, so summits and valley walls stay where they were placed. */
function restore(g: Grid, before: Float32Array, lock: Lock, metres: number, share = 1) {
  const loss: Grid = { ...g, h: before.map((v, k) => v - g.h[k]) }, soft = blur(loss, Math.max(1, Math.round(metres / g.cell)));
  for (let k = 0; k < g.h.length; k++) if (!lock.fixed[k] && before[k] > 0) g.h[k] = Math.max(g.h[k] + soft[k] * share, Math.min(before[k], 2));
}
/** Steepest slope the rock can hold: hard bands make cliffs, soft ones slopes. Beds dip gently, so cliffs step across a face. */
function hardness(g: Grid, lo: number, hi: number): Float32Array {
  const out = new Float32Array(g.h.length);
  each(g, (x, z, k) => {
    const bed = (g.h[k] + x * 0.10 - z * 0.05 + fbm(x / 420, 4, z / 420, 3) * 110) / 95, band = ss(0.35, 0.75, 0.5 + 0.5 * noise3(bed, 2.2, 0.1)) * 0.6 + 0.4 * ss(-0.3, 0.5, fbm(x / 700, 9, z / 700, 3));
    out[k] = lerp(lo, hi, band);
  });
  return out;
}
/** 0 at the edge of the roadside strip, 1 from `reach` metres out. */
const away = (x: number, z: number, reach: number) => ss(0, reach, outside(x, z));
/** Broken rock: sharp-crested noise, strongest on steep ground, squashed where it is flat. */
function roughen(g: Grid, fixed: Uint8Array, size: number, amount: number, seed: number) {
  if (made) amount *= 0.3; // old, rounded hills
  const src = g.h.slice(), { nx, cell } = g;
  each(g, (x, z, k, i, j) => {
    if (fixed[k] || !i || !j || i === nx - 1 || j === g.nz - 1) return;
    const slope = Math.hypot(src[k + 1] - src[k - 1], src[k + nx] - src[k - nx]) / (2 * cell);
    const r = 1 - 2 * Math.abs(fbm(x / size, seed, z / size, 4)) * 1.6, n = fbm(x / size * 0.6, seed + 9, z / size * 0.6, 3);
    const calm = ss(-2, 25, src[k]) * away(x, z, 45) * (1 + 0.9 * ss(800, 1300, src[k]));
    g.h[k] += amount * (r - 0.55 + n * 0.8) * (0.25 + ss(0.25, 1.1, slope)) * calm;
  });
}
/** Rock beds: turns even slopes into ledges and short cliffs, where snow catches. Strength comes and goes across the face. */
function ledges(g: Grid, fixed: Uint8Array, spacing: number, strength: number, seed: number) {
  if (made) return;
  const src = g.h.slice(), { nx, cell } = g;
  each(g, (x, z, k, i, j) => {
    if (fixed[k] || !i || !j || i === nx - 1 || j === g.nz - 1 || src[k] < 5) return;
    const slope = Math.hypot(src[k + 1] - src[k - 1], src[k + nx] - src[k - nx]) / (2 * cell);
    const bed = (src[k] + x * 0.12 - z * 0.07 + fbm(x / 210, seed, z / 210, 3) * 60) / spacing, t = bed - Math.floor(bed);
    const amount = strength * ss(-0.12, 0.30, fbm(x / 330, seed + 5, z / 330, 3) + 0.35 * noise3(Math.floor(bed), seed, 0.5)) * ss(0.35, 0.8, slope) * away(x, z, 40);
    g.h[k] += (ss(0.3, 0.72, t) - t) * spacing * amount;
  });
}
const refine = (coarse: Grid, fine: Grid) => each(fine, (x, z, k) => { fine.h[k] = cubic(coarse, x, z); });
/** Ease a finer grid into the coarser one around its rim, so both agree exactly along the border. */
function rim(fine: Grid, coarse: Grid, width: number) {
  each(fine, (x, z, k, i, j) => { const e = Math.min(i, j, fine.nx - 1 - i, fine.nz - 1 - j) * fine.cell; if (e < width) fine.h[k] = lerp(bilinear(coarse, x, z), fine.h[k], ss(0, width, e)); });
}
function copyDown(fine: Grid, coarse: Grid) {
  each(coarse, (x, z, k) => { const i = (x - fine.x) / fine.cell, j = (z - fine.z) / fine.cell; if (i >= 0 && j >= 0 && i < fine.nx && j < fine.nz) coarse.h[k] = fine.h[j * fine.nx + i]; });
}

type Box = [number, number, number, number, number];
const wide = grid(DOMAIN.x, DOMAIN.z, 16, DOMAIN.size, DOMAIN.size), far = grid(DOMAIN.x, DOMAIN.z, 32, DOMAIN.size, DOMAIN.size);
each(wide, (x, z, k) => { wide.h[k] = compose(x, z); });
let lock = lockTo(wide); openView(wide, lock); meet(wide, lock, 100, 500); calmHairpins(wide, lock);
say('composed');
roughen(wide, lock.fixed, 700, 90, 3); let before = wide.h.slice() as Float32Array;
rivers(wide, lock.fixed, 36, 0.045, hardness(wide, 0.8, 1.9));
restore(wide, before, lock, 500, 0.8);
say('large ravines');
roughen(wide, lock.fixed, 230, 38, 5); before = wide.h.slice() as Float32Array;
rivers(wide, lock.fixed, 12, 0.03, hardness(wide, 0.78, 2.3));
droplets(wide, lock.fixed, 500000, 70, 1.2);
restore(wide, before, lock, 160); openView(wide, lock); shoulders(wide, lock); deltas(wide, lock);
{ const soft = blur(wide, 1); each(far, (_x, _z, k, i, j) => { const m = j * 2 * wide.nx + i * 2; far.h[k] = lerp(wide.h[m], soft[m], 0.5); }); }
say('small ravines');

const mid = made ? grid(...made.mid as Box) : grid(-1536, -6656, 8, 4096, 7680);
refine(wide, mid); lock = lockTo(mid); openView(mid, lock); meet(mid, lock, 100, 160); calmHairpins(mid, lock);
shoulders(mid, lock); roughen(mid, lock.fixed, 100, 20, 7); ledges(mid, lock.fixed, 46, 0.85, 3); before = mid.h.slice() as Float32Array;
rivers(mid, lock.fixed, 6, 0.02, hardness(mid, 0.8, 2.8));
shoulders(mid, lock);
droplets(mid, lock.fixed, 420000, 71, 1.6);
scree(mid, lock.fixed, 14, hardness(mid, 0.8, 3));
restore(mid, before, lock, 70); openView(mid, lock); calmHairpins(mid, lock); deltas(mid, lock); rim(mid, far, 160);
say('middle gullies');

const near = made ? grid(...made.near as Box) : grid(-384, -5120, 4, 896, 5376);
refine(mid, near); lock = lockTo(near); openView(near, lock); meet(near, lock, 160, 110); calmHairpins(near, lock);
shoulders(near, lock); roughen(near, lock.fixed, 38, 7, 11); ledges(near, lock.fixed, 17, 0.8, 8); before = near.h.slice() as Float32Array;
droplets(near, lock.fixed, 300000, 72, 0.9);
scree(near, lock.fixed, 16, hardness(near, 0.85, 3));
restore(near, before, lock, 40); calmHairpins(near, lock); shoulders(near, lock); deltas(near, lock); rim(near, mid, 60);
for (const g of [near, mid, far]) dryPits(g);
copyDown(near, mid); copyDown(mid, far);
say('near gullies');

const grids = [near, mid, far];
for (const g of grids) for (let k = 0; k < g.h.length; k++) g.h[k] = H_BASE + H_STEP * Math.round((clamp(g.h[k], H_BASE, H_BASE + 65535 * H_STEP) - H_BASE) / H_STEP);
const levelAt = (x: number, z: number) => grids.find((g) => x >= g.x && z >= g.z && x <= g.x + (g.nx - 1) * g.cell && z <= g.z + (g.nz - 1) * g.cell) ?? far;
const height = (x: number, z: number) => bilinear(levelAt(x, z), x, z);

// ---- 3. Measured data -----------------------------------------------------------------------------------------------
function blur(g: Grid, r: number): Float32Array {
  let a = g.h.slice() as Float32Array; const { nx, nz } = g, line = (n: number, start: number, stride: number, src: Float32Array, dst: Float32Array) => {
    let s = 0; const at = (i: number) => src[start + clamp(i, 0, n - 1) * stride]; for (let i = -r; i <= r; i++) s += at(i);
    for (let i = 0; i < n; i++) { dst[start + i * stride] = s / (2 * r + 1); s += at(i + r + 1) - at(i - r); }
  };
  for (let p = 0; p < 2; p++) { const b = new Float32Array(a.length), c = new Float32Array(a.length); for (let j = 0; j < nz; j++) line(nx, j * nx, 1, a, b); for (let i = 0; i < nx; i++) line(nz, i, nx, b, c); a = c; }
  return a;
}
function measure(g: Grid) {
  const n = g.h.length, ao = new Uint8Array(n), sun = new Uint8Array(n), hollow = new Uint8Array(n);
  const small = blur(g, Math.max(1, Math.round(14 / g.cell))), large = blur(g, Math.max(2, Math.round(70 / g.cell))), { area } = drain(g);
  const S = Math.hypot(0.62, 0.78), sx = 0.62 / S, sz = -0.78 / S, rise = 0.42 / S; // same direction as the light in the renderer
  each(g, (x, z, k) => {
    const h0 = g.h[k];
    if (h0 < -30) { ao[k] = 255; sun[k] = 255; hollow[k] = 128; return; }
    let sky = 0;
    for (let a = 0; a < 8; a++) {
      const cx = Math.cos(a * Math.PI / 4 + 0.2), cz = Math.sin(a * Math.PI / 4 + 0.2); let up = 0;
      for (let r = g.cell * 1.5; r < 1500; r *= 1.9) up = Math.max(up, (height(x + cx * r, z + cz * r) - h0) / r);
      sky += 1 - up / Math.hypot(1, up);
    }
    ao[k] = 255 * sky / 8;
    let open = 1;
    for (let r = g.cell * 1.5; r < 7000 && open > 0; r *= 1.17) { const y = h0 + 1 + rise * r; if (y > 1700) break; open = Math.min(open, 0.5 + (y - height(x + sx * r, z + sz * r)) / (r * 0.05 + 2)); }
    sun[k] = 255 * clamp(open, 0, 1);
    // Under the redwoods: deep shade with pools of low sun.
    if (made) { const w = grove(x, z); if (w > 0) { ao[k] *= 1 - 0.42 * w; sun[k] *= lerp(1, 0.04 + 0.96 * ss(0.02, 0.22, noise3(x * 0.075, 2, z * 0.045) * 0.6 + noise3(x * 0.17, 5, z * 0.11) * 0.5), w); } }
    const c = clamp((small[k] - h0) / 2.6, -1, 1) * 0.42 + clamp((large[k] - h0) / 17, -1, 1) * 0.45 + clamp((Math.log2(area[k]) - 11.5) / 7, 0, 0.5);
    hollow[k] = clamp(128 + 110 * c, 0, 255);
  });
  return { ao, sun, hollow };
}
const data = grids.map(measure);
say('light and hollows');

// ---- 4. Triangles ---------------------------------------------------------------------------------------------------
// One square cut into ever smaller right triangles. A triangle is only cut together with the one across its longest side, so cracks cannot occur.
const TOLERANCE = +(process.env.TOLERANCE ?? 0.0021); // height error per metre of distance from the road
const roadPts = Array.from({ length: Math.floor(road.length / 40) + 1 }, (_, i) => road.sample(i * 40));
const roadDist = (x: number, z: number) => { let b = Infinity; for (const p of roadPts) b = Math.min(b, (p.x - x) ** 2 + (p.z - z) ** 2); return Math.sqrt(b); };
// Which 64 m squares can be seen from the road at all? The rest can stay coarse.
const VC = 64, VN = DOMAIN.size / VC, seenFrom = new Uint8Array(VN * VN);
for (let s = 0; s <= road.length; s += 120) {
  const p = road.sample(s), eye = p.y + 2;
  for (let e = 0; e < 1440; e++) {
    const a = e / 1440 * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a); let horizon = -Infinity;
    for (let r = 20; r < 13500; r += Math.max(12, r * 0.012)) {
      const x = p.x + cx * r, z = p.z + cz * r, i = ((x - DOMAIN.x) / VC) | 0, j = ((z - DOMAIN.z) / VC) | 0; if (i < 0 || j < 0 || i >= VN || j >= VN) break;
      const t = (height(x, z) - eye) / r; if (t > horizon - 0.012) { for (let b = -1; b <= 1; b++) for (let q = -1; q <= 1; q++) { const m = (j + b) * VN + i + q; if (m >= 0 && m < seenFrom.length) seenFrom[m] = 1; } } if (t > horizon) horizon = t;
    }
  }
}
say(`visible from the road: ${(100 * seenFrom.reduce((a, b) => a + b, 0) / seenFrom.length).toFixed(0)}%`);

const CAP = 3_000_000, L = 0, RI = 2, A = 4;
const vert = new Int16Array(CAP * 6), kid = new Int32Array(CAP).fill(-1), base = new Int32Array(CAP).fill(-1), left = new Int32Array(CAP).fill(-1), right = new Int32Array(CAP).fill(-1);
const N = DOMAIN.size / DOMAIN.unit; let tris = 2;
vert.set([0, N, N, 0, 0, 0], 0); vert.set([N, 0, 0, N, N, N], 6); base[0] = 1; base[1] = 0;
function split(t: number): void {
  if (kid[t] >= 0) return;
  if (base[t] >= 0 && base[base[t]] !== t) split(base[t]);
  const l = tris, r = tris + 1, o = t * 6; tris += 2; if (tris > CAP) throw new Error('too many triangles');
  const mx = (vert[o + L] + vert[o + RI]) / 2, mz = (vert[o + L + 1] + vert[o + RI + 1]) / 2;
  vert.set([vert[o + A], vert[o + A + 1], vert[o + L], vert[o + L + 1], mx, mz], l * 6);
  vert.set([vert[o + RI], vert[o + RI + 1], vert[o + A], vert[o + A + 1], mx, mz], r * 6);
  kid[t] = l;
  // Child sides: base = parent's short side; the shared cut is the left child's left... see swap() for the bookkeeping.
  base[l] = left[t]; base[r] = right[t]; left[l] = r; right[r] = l;
  const swap = (n: number, to: number) => { if (n < 0) return; if (base[n] === t) base[n] = to; else if (left[n] === t) left[n] = to; else if (right[n] === t) right[n] = to; };
  swap(left[t], l); swap(right[t], r);
  const b = base[t];
  if (b >= 0) { if (kid[b] >= 0) { const bl = kid[b], br = bl + 1; right[bl] = r; left[br] = l; right[l] = br; left[r] = bl; } else split(b); }
}
const sinkAt = new Map<number, number>();
const out = (i: number, j: number) => { const key = j * 8192 + i; let v = sinkAt.get(key); if (v === undefined) { v = outside(DOMAIN.x + i * 4, DOMAIN.z + j * 4); sinkAt.set(key, v); } return v; };
function wants(t: number): boolean {
  const o = t * 6, ax = vert[o], az = vert[o + 1], bx = vert[o + 2], bz = vert[o + 3], cx = vert[o + 4], cz = vert[o + 5];
  const leg = Math.max(Math.abs(cx - ax), Math.abs(cz - az), Math.abs(cx - bx), Math.abs(cz - bz)) , hyp = Math.hypot(ax - bx, az - bz);
  if (hyp < 1.5) return false; // 4 m legs are the finest
  const X = DOMAIN.x + 4 * (ax + bx + cx) / 3, Z = DOMAIN.z + 4 * (az + bz + cz) / 3, size = hyp * 4;
  const d = Math.max(0, roadDist(X, Z) - size * 0.6);
  if (d < 90) { // follow the edge of the roadside strip closely, so the two meshes overlap cleanly
    if (size > 24) return true;
    const e = Math.min(Math.abs(out(ax, az)), Math.abs(out(bx, bz)), Math.abs(out(cx, cz)));
    if (e < 13) return true;
  }
  const cell = levelAt(X, Z).cell; if (leg * 4 <= cell * (cell === 32 ? 1 : 1)) return false;
  const y0 = height(DOMAIN.x + ax * 4, DOMAIN.z + az * 4), y1 = height(DOMAIN.x + bx * 4, DOMAIN.z + bz * 4), y2 = height(DOMAIN.x + cx * 4, DOMAIN.z + cz * 4);
  const S = clamp(Math.ceil(leg * 4 / cell), 2, 14); let err = 0, top = Math.max(y0, y1, y2);
  for (let p = 0; p <= S; p++) for (let q = 0; q <= S - p; q++) {
    const u = p / S, v = q / S, w = 1 - u - v, h = height(DOMAIN.x + 4 * (ax * u + bx * v + cx * w), DOMAIN.z + 4 * (az * u + bz * v + cz * w));
    top = Math.max(top, h); err = Math.max(err, Math.abs(h - (y0 * u + y1 * v + y2 * w)));
  }
  if (top < -25) return false; // sea bed
  let seen = 0; const vi = (((X - DOMAIN.x) / VC) | 0), vj = (((Z - DOMAIN.z) / VC) | 0), vr = Math.ceil(size / VC / 2);
  for (let j = vj - vr; j <= vj + vr && !seen; j++) for (let i = vi - vr; i <= vi + vr; i++) if (i >= 0 && j >= 0 && i < VN && j < VN && seenFrom[j * VN + i]) { seen = 1; break; }
  return err > Math.max(d, 40) * TOLERANCE * (seen ? 1 : 12);
}
for (let t = 0; t < tris; t++) if (kid[t] < 0 && wants(t)) split(t);
const bits: number[] = []; let leaves = 0;
const walk = (t: number) => { if (kid[t] < 0) { bits.push(0); leaves++; } else { bits.push(1); walk(kid[t]); walk(kid[t] + 1); } };
walk(0); walk(1);
const tree = new Uint8Array(Math.ceil(bits.length / 8)); bits.forEach((b, i) => { tree[i >> 3] |= b << (i & 7); });
say(`${leaves} triangles`);

// ---- Write ----------------------------------------------------------------------------------------------------------
let size = 12 + grids.length * 20; for (const g of grids) size = ((size + 1) & ~1) + g.h.length * 5; size += tree.length;
const buf = new ArrayBuffer(size), dv = new DataView(buf); let at = 12 + grids.length * 20;
dv.setUint32(0, TERRAIN_MAGIC, true); dv.setUint32(4, grids.length, true); dv.setUint32(8, tree.length, true);
grids.forEach((g, i) => {
  [g.x, g.z, g.cell, g.nx, g.nz].forEach((v, k) => dv.setInt32(12 + i * 20 + k * 4, v, true));
  at = (at + 1) & ~1;
  new Uint16Array(buf, at, g.h.length).set(Array.from(g.h, (h) => Math.round((h - H_BASE) / H_STEP))); at += g.h.length * 2;
  for (const a of [data[i].ao, data[i].sun, data[i].hollow]) { new Uint8Array(buf, at, a.length).set(a); at += a.length; }
});
new Uint8Array(buf, at).set(tree);
writeFileSync('public/' + track.terrain, new Uint8Array(buf));
say(`public/${track.terrain} ${(size / 1e6).toFixed(2)} MB`);

if (process.env.PREVIEW) {
  const W = 1300, H = 1500, px = Buffer.alloc(W * H * 3), step = +(process.env.STEP ?? 9), X0 = +(process.env.X0 ?? -3500), Z0 = +(process.env.Z0 ?? -12000);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = X0 + i * step, z = Z0 + j * step, h = height(x, z), dx = (height(x + step, z) - h) / step, dz = (height(x, z + step) - h) / step, l = 1 / Math.hypot(1, dx, dz);
    const v = clamp((0.45 - dx * 0.6 + dz * 0.45) * l * 200 + 40, 0, 255), o = (j * W + i) * 3; const c = h < 0 ? [20, 40, 90] : [v, v, v * 0.95 + 8 + h * 0.01];
    px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = clamp(c[2], 0, 255);
  }
  for (let s = 0; s < road.length; s += 3) { const p = road.sample(s), i = Math.round((p.x - X0) / step), j = Math.round((p.z - Z0) / step); if (i >= 0 && j >= 0 && i < W && j < H) px.set([255, 80, 30], (j * W + i) * 3); }
  writeFileSync(process.env.PREVIEW, Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), px]));
}
