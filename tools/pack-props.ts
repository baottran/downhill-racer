// Thins the scanned rocks and plants into public/scans/props.bin. Run tools/pack-scans.py first.
import { readFileSync, writeFileSync } from 'node:fs';
import { rng } from '../src/core/noise.ts';

interface Mesh { pos: number[]; idx: number[]; col?: number[] }
const SRC = 'assets-src/';

function readRock(file: string): { name: string; mesh: Mesh }[] {
  const g = JSON.parse(readFileSync(`${SRC}${file}/${file}.gltf`, 'utf8')), raw = readFileSync(`${SRC}${file}/${file}.bin`), bin = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const read = (i: number) => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], w = a.type === 'VEC3' ? 3 : 1, size = a.componentType === 5123 ? 2 : 4, step = v.byteStride ?? w * size, at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0), out: number[] = [];
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) { const o = at + k * step + c * size; out.push(a.componentType === 5126 ? bin.getFloat32(o, true) : size === 2 ? bin.getUint16(o, true) : bin.getUint32(o, true)); }
    return out;
  };
  return g.nodes.filter((n: any) => n.mesh !== undefined).map((n: any) => { const p = g.meshes[n.mesh].primitives[0]; return { name: n.name, mesh: { pos: read(p.attributes.POSITION), idx: read(p.indices) } }; });
}

/** Joins vertices that share a place (they were split for texture edges), then collapses the edges that matter least. */
function simplify(m: Mesh, target: number): Mesh {
  const id = new Map<string, number>(), P: number[][] = [], at = [] as number[];
  for (let i = 0; i < m.pos.length; i += 3) { const p = m.pos.slice(i, i + 3), k = p.map((v) => Math.round(v * 5000)).join(); let v = id.get(k); if (v === undefined) { v = P.length; id.set(k, v); P.push(p); } at.push(v); }
  const F: (number[] | null)[] = [], near: Set<number>[] = P.map(() => new Set());
  for (let i = 0; i < m.idx.length; i += 3) { const f = [at[m.idx[i]], at[m.idx[i + 1]], at[m.idx[i + 2]]]; if (f[0] === f[1] || f[1] === f[2] || f[0] === f[2]) continue; f.forEach((v) => near[v].add(F.length)); F.push(f); }
  const normal = (a: number[], b: number[], c: number[]) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
  const Q = P.map(() => new Float64Array(10));
  const plane = (q: Float64Array, n: number[], p: number[], w: number) => { const l = Math.hypot(...n) || 1, [a, b, c] = n.map((v) => v / l), d = -(a * p[0] + b * p[1] + c * p[2]); [a * a, a * b, a * c, a * d, b * b, b * c, b * d, c * c, c * d, d * d].forEach((v, i) => { q[i] += v * w; }); };
  const edges = new Map<number, number>(), N = P.length, key = (a: number, b: number) => Math.min(a, b) * N + Math.max(a, b);
  for (const f of F as number[][]) { const n = normal(P[f[0]], P[f[1]], P[f[2]]), w = Math.hypot(...n) / 2; for (const v of f) plane(Q[v], n, P[f[0]], w); for (let i = 0; i < 3; i++) { const k = key(f[i], f[(i + 1) % 3]); edges.set(k, (edges.get(k) ?? 0) + 1); } }
  for (const f of F as number[][]) for (let i = 0; i < 3; i++) { const a = f[i], b = f[(i + 1) % 3]; if (edges.get(key(a, b)) !== 1) continue; // open rim: hold it in place
    const n = normal(P[f[0]], P[f[1]], P[f[2]]), e = P[b].map((v, k) => v - P[a][k]), side = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]], w = e.reduce((s, v) => s + v * v, 0); plane(Q[a], side, P[a], w); plane(Q[b], side, P[a], w); }
  const err = (q: Float64Array, r: Float64Array, [x, y, z]: number[]) => { const s = (i: number) => q[i] + r[i]; return s(0) * x * x + 2 * s(1) * x * y + 2 * s(2) * x * z + 2 * s(3) * x + s(4) * y * y + 2 * s(5) * y * z + 2 * s(6) * y + s(7) * z * z + 2 * s(8) * z + s(9); };
  type Item = [number, number, number, number, number]; const heap: Item[] = [], stamp = new Int32Array(N);
  const push = (x: Item) => { let i = heap.push(x) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= x[0]) break; heap[i] = heap[p]; i = p; } heap[i] = x; };
  const pop = () => { const top = heap[0], x = heap.pop()!; if (heap.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= x[0]) break; heap[i] = heap[c]; i = c; } heap[i] = x; } return top; };
  const spots = (a: number, b: number) => [P[a], P[b], P[a].map((v, i) => (v + P[b][i]) / 2)];
  const offer = (a: number, b: number) => { const s = spots(a, b).map((p) => err(Q[a], Q[b], p)); push([Math.min(...s), a, b, stamp[a], stamp[b]]); };
  for (const k of edges.keys()) offer(Math.floor(k / N), k % N);
  let left = F.length;
  while (left > target && heap.length) {
    const [, a, b, sa, sb] = pop(); if (stamp[a] !== sa || stamp[b] !== sb) continue;
    const s = spots(a, b), cost = s.map((p) => err(Q[a], Q[b], p)), to = s[cost.indexOf(Math.min(...cost))];
    const flips = [a, b].some((v) => [...near[v]].some((i) => { const f = F[i]!; if (f.includes(a) && f.includes(b)) return false; const n0 = normal(P[f[0]], P[f[1]], P[f[2]]), q = f.map((u) => (u === v ? to : P[u])), n1 = normal(q[0], q[1], q[2]); return n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] < 0.15 * Math.hypot(...n0) * Math.hypot(...n1); }));
    if (flips) continue;
    P[a] = to; for (let i = 0; i < 10; i++) Q[a][i] += Q[b][i];
    for (const i of near[b]) { const f = F[i]!; if (f.includes(a)) { F[i] = null; left--; for (const v of f) if (v !== b) near[v].delete(i); } else { f[f.indexOf(b)] = a; near[a].add(i); } }
    near[b].clear(); stamp[a]++; stamp[b] = -1;
    const round = new Set<number>(); for (const i of near[a]) for (const v of F[i]!) if (v !== a) round.add(v); for (const v of round) offer(a, v);
  }
  const used = new Map<number, number>(), pos: number[] = [], idx: number[] = [];
  for (const f of F) if (f) for (const v of f) { let i = used.get(v); if (i === undefined) { i = used.size; used.set(v, i); pos.push(...P[v]); } idx.push(i); }
  return { pos, idx };
}

/** Smooth normals, weighted by face size. */
function normals(m: Mesh): number[] {
  const n = new Array(m.pos.length).fill(0), p = (i: number) => m.pos.slice(i * 3, i * 3 + 3);
  for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => m.idx[i + k]), [A, B, C] = [p(a), p(b), p(c)], u = B.map((v, k) => v - A[k]), v = C.map((q, k) => q - A[k]), f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; for (const q of [a, b, c]) for (let k = 0; k < 3; k++) n[q * 3 + k] += f[k]; }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; for (let k = 0; k < 3; k++) n[i + k] /= l; }
  return n;
}

/** Cliff pieces: turn the open side to +z, centre them, front at z = 0, foot at y = 0. */
function face(m: Mesh): Mesh {
  const n = normals(m); let x = 0, z = 0; for (let i = 0; i < n.length; i += 3) { x += n[i]; z += n[i + 2]; }
  const a = Math.atan2(x, z), c = Math.cos(a), s = Math.sin(a), pos = [...m.pos];
  for (let i = 0; i < pos.length; i += 3) { const [px, pz] = [pos[i], pos[i + 2]]; pos[i] = px * c - pz * s; pos[i + 2] = px * s + pz * c; }
  const col = (k: number) => pos.filter((_, i) => i % 3 === k).sort((p, q) => p - q), X = col(0), Y = col(1), Z = col(2), shift = [-(X[0] + X.at(-1)!) / 2, -Y[0], -Z[Math.floor(Z.length * 0.97)]];
  return { pos: pos.map((v, i) => v + shift[i % 3]), idx: m.idx };
}
/** Keeps whole blades, picked evenly, until the budget is used. */
function thin(m: { pos: number[][]; col: number[][]; idx: number[] }, budget: number, seed: number, fatter: number): Mesh {
  const up = m.pos.map((_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, seat = new Map<string, number>();
  m.pos.forEach((p, i) => { const k = p.map((v) => Math.round(v * 1e5)).join(); const o = seat.get(k); if (o === undefined) seat.set(k, i); else up[root(i)] = root(o); });
  for (let i = 0; i < m.idx.length; i += 3) { up[root(m.idx[i + 1])] = root(m.idx[i]); up[root(m.idx[i + 2])] = root(m.idx[i]); }
  const parts = new Map<number, number[]>(); for (let i = 0; i < m.idx.length; i += 3) { const r = root(m.idx[i]); const l = parts.get(r) ?? []; l.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]); parts.set(r, l); }
  const rnd = rng(seed), list = [...parts.values()].map((l) => [rnd() / Math.sqrt(l.length), l] as const).sort((a, b) => a[0] - b[0]), out: Mesh = { pos: [], idx: [], col: [] };
  for (const [, l] of list) {
    if (out.idx.length / 3 + l.length / 3 > budget) continue;
    const map = new Map<number, number>(), mid = [0, 0, 0]; for (const i of l) for (let k = 0; k < 3; k++) mid[k] += m.pos[i][k] / l.length;
    for (const i of l) { let v = map.get(i); if (v === undefined) { v = out.pos.length / 3; map.set(i, v); const p = m.pos[i]; out.pos.push(mid[0] + (p[0] - mid[0]) * fatter, p[1], mid[2] + (p[2] - mid[2]) * fatter); out.col!.push(...m.col[i]); } out.idx.push(v); }
  }
  return out;
}

const props: [string, Mesh][] = [];
for (const [f, n, cliff] of [['rock_face_01', 5200, true], ['rock_face_02', 4200, true], ['boulder_01', 2600, false], ['rock_moss_set_02', 420, false]] as const)
  readRock(f).forEach(({ mesh }, i) => { const s = simplify(mesh, n); props.push([`${{ rock_face_01: 'cliff', rock_face_02: 'cliff', boulder_01: 'boulder', rock_moss_set_02: 'stone' }[f]}${f.endsWith('face_02') ? 1 : i}`, cliff ? face(s) : s]); });
const plants = JSON.parse(readFileSync(`${SRC}plants.json`, 'utf8'));
Object.entries<any>(plants).forEach(([k, m], i) => props.push([k.startsWith('grass') ? `grass${i}` : `stalk${i - 5}`, k.startsWith('grass') ? thin(m, 170, i + 1, 1.35) : thin(m, 420, i + 1, 1.15)]));

// [header length][header JSON][int16 positions, int8 normals, uint8 colours, uint16 indices per prop]
const parts: Buffer[] = []; let at = 0; const head: object[] = [], add = (a: Int16Array | Int8Array | Uint8Array | Uint16Array) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - b.length % 4) % 4, o = at; parts.push(b, Buffer.alloc(pad)); at += b.length + pad; return o; };
for (const [name, m] of props) {
  const size = m.pos.reduce((a, v) => Math.max(a, Math.abs(v)), 0), n = normals(m), v = m.pos.length / 3;
  if (v > 65535) throw new Error(`${name} is too big`);
  head.push({ name, size, v, i: m.idx.length, pos: add(Int16Array.from(m.pos, (q) => Math.round(q / size * 32767))), nor: add(Int8Array.from(n, (q) => Math.round(q * 127))), col: m.col ? add(Uint8Array.from(m.col, (q) => Math.round(Math.sqrt(Math.min(1, q)) * 255))) : -1, idx: add(Uint16Array.from(m.idx)) });
}
let json = JSON.stringify(head); json += ' '.repeat((4 - (json.length + 4) % 4) % 4);
const len = Buffer.alloc(4); len.writeUInt32LE(json.length); const all = Buffer.concat([len, Buffer.from(json), ...parts]); writeFileSync('public/scans/props.bin', all);
console.log(`props: ${(all.length / 1e6).toFixed(2)} MB`, props.map(([n, m]) => `${n} ${m.idx.length / 3}`).join(', '));
