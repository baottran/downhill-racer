// Terrain heights. The real one is baked by tools/bake-terrain.ts into public/data/terrain.bin; no three.js here, so Node can test it.
import { asset } from '../core/asset.ts';
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { clamp, fbm, lerp, smoothstep } from '../core/noise.ts';
import { track } from '../core/track.ts';

export const TERRAIN_MAGIC = 0x314e5254; // "TRN1"
/** Heights are stored as 16-bit steps from this base. */
export const H_BASE = -100, H_STEP = 1 / 32;
/** The whole square the mesh covers, in metres. Mesh vertices lie on a 4 m lattice inside it. */
export const DOMAIN = { x: -6144, z: -14336, size: 16384, unit: 4 };

/** One grid of baked data. Rows run along +z, columns along +x. */
export interface TerrainLevel {
  x: number; z: number; cell: number; nx: number; nz: number;
  h: Uint16Array;
  /** 0-255 each: sky visibility; share of the low sun not blocked by other mountains; hollows and gullies (128 = flat, more = hollow). */
  ao: Uint8Array; sun: Uint8Array; hollow: Uint8Array;
}
export interface BakedTerrain extends TerrainQuery {
  /** Finest first. */
  levels: TerrainLevel[];
  /** Depth-first split flags of the triangle tree. */
  tree: Uint8Array;
}

export function sampleLevel(l: TerrainLevel, x: number, z: number): number {
  const u = clamp((x - l.x) / l.cell, 0, l.nx - 1), v = clamp((z - l.z) / l.cell, 0, l.nz - 1);
  const i = Math.min(u | 0, l.nx - 2), j = Math.min(v | 0, l.nz - 2), a = u - i, b = v - j, k = j * l.nx + i, h = l.h;
  return H_BASE + H_STEP * ((h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + l.nx] * (1 - a) + h[k + l.nx + 1] * a) * b);
}

export function parseTerrain(buf: ArrayBuffer): BakedTerrain {
  const head = new DataView(buf);
  if (head.getUint32(0, true) !== TERRAIN_MAGIC) throw new Error('terrain.bin is missing or from another version: run node tools/bake-terrain.ts');
  const count = head.getUint32(4, true), treeBytes = head.getUint32(8, true), levels: TerrainLevel[] = [];
  let at = 12 + count * 20;
  for (let i = 0; i < count; i++) {
    const o = 12 + i * 20, g = (k: number) => head.getInt32(o + k * 4, true), nx = g(3), nz = g(4), n = nx * nz;
    at = (at + 1) & ~1;
    const h = new Uint16Array(buf, at, n); at += n * 2;
    const bytes = () => { const a = new Uint8Array(buf, at, n); at += n; return a; };
    levels.push({ x: g(0), z: g(1), cell: g(2), nx, nz, h, ao: bytes(), sun: bytes(), hollow: bytes() });
  }
  const tree = new Uint8Array(buf, at, treeBytes);
  return {
    levels, tree,
    height(x, z) {
      for (const l of levels) if (x >= l.x && z >= l.z && x <= l.x + (l.nx - 1) * l.cell && z <= l.z + (l.nz - 1) * l.cell) return sampleLevel(l, x, z);
      return sampleLevel(levels[levels.length - 1], x, z);
    },
  };
}

/** Reads a file and tells how far it is. All three bakes are close to this many bytes; the server only says the packed size. */
const BYTES = 5.65e6;
async function read(res: Response, progress?: (share: number) => void): Promise<ArrayBuffer> {
  if (!res.body || !progress) return res.arrayBuffer();
  const parts: Uint8Array[] = [], from = res.body.getReader(); let size = 0;
  for (;;) { const { done, value } = await from.read(); if (done) break; parts.push(value); size += value.length; progress(Math.min(1, size / BYTES)); }
  const all = new Uint8Array(size); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  progress(1); return all.buffer;
}

/** The road is not needed to read the bake, but the bake is only valid for the road it was made with, so check that. */
export async function loadTerrain(road: RoadQuery, progress?: (share: number) => void): Promise<BakedTerrain> {
  const res = await fetch(asset(track.terrain));
  if (!res.ok) throw new Error(`Could not load the terrain (${res.status})`);
  const t = parseTerrain(await read(res, progress)), bad = terrainMismatch(road, t);
  if (bad > 1) console.warn(`Terrain does not fit the road (off by ${bad.toFixed(1)} m). Run: TRACK=${track.id} node tools/bake-terrain.ts`);
  return t;
}

/** Largest amount the ground rises above the lane, sampled every 50 m. Should be negative. */
export function terrainMismatch(road: RoadQuery, t: TerrainQuery): number {
  let worst = -Infinity;
  for (let s = 0; s <= road.length; s += 50) { if (road.span && s > road.span[0] - 5 && s < road.span[1] + 5) continue; const p = road.sample(s); worst = Math.max(worst, Math.abs(t.height(p.x, p.z) - p.y) - 0.5); }
  return worst;
}

/** Decodes the triangle tree: three lattice coordinate pairs per triangle, shared edges always split together, so no cracks. */
export function decodeTree(tree: Uint8Array, emit: (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => void): void {
  let bit = 0;
  const walk = (lx: number, lz: number, rx: number, rz: number, ax: number, az: number) => {
    const split = tree[bit >> 3] >> (bit & 7) & 1; bit++;
    if (!split) { emit(lx, lz, rx, rz, ax, az); return; }
    const mx = (lx + rx) / 2, mz = (lz + rz) / 2;
    walk(ax, az, lx, lz, mx, mz); walk(rx, rz, ax, az, mx, mz);
  };
  const n = DOMAIN.size / DOMAIN.unit;
  walk(0, n, n, 0, 0, 0); walk(n, 0, 0, n, n, n);
}

export function placeholderTerrain(road: RoadQuery): TerrainQuery {
  return {
    height(x, z) {
      const n = road.nearest(x, z), p = road.sample(n.s), east = x - p.x, a = Math.abs(east);
      const rough = fbm(x * 0.0035, 0, z * 0.0035, 5) * Math.min(1, n.dist / 250);
      let h: number;
      if (east > 0) {
        h = p.y - east * 0.62 + rough * 150;
        h = Math.max(h, -40);
        if (x > 1500) h = Math.max(h, -40 + (x - 1500) * 0.95 + fbm(x * 0.0016, 5, z * 0.0016, 6) * 700 * smoothstep(1500, 2300, x));
      } else h = p.y + Math.min(a, 1400) * 0.5 + rough * 330;
      const ext = road.extent(n.s, n.d < 0 ? -1 : 1);
      if (n.dist < ext + 40) h = lerp(road.shoulderHeight(n.s, n.d), h, smoothstep(ext * 0.7, ext + 40, n.dist));
      return h;
    },
  };
}
