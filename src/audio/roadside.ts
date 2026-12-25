// What the rider passes, as sorted distances along the road. No Web Audio here, so it runs in Node.
import type { EdgeType, RoadQuery } from '../core/types.ts';
import { rng } from '../core/noise.ts';
import { COLUMN_EVERY, GALLERIES, HANGER_EVERY } from '../core/galleries.ts';

export const POST = 0, MARKER = 1, BLOCK = 2, COLUMN = 3;
export interface Passing { at: Float32Array; side: Int8Array; kind: Uint8Array; offset: Float32Array }

/** Same spacing rules as the meshes in src/corridor, so a whoosh belongs to something you can see. */
export function listPassing(road: RoadQuery): Passing {
  const all: { s: number; side: number; kind: number; offset: number }[] = [], sides = [-1, 1] as const;
  const add = (s: number, side: -1 | 1, kind: number, type?: EdgeType) => {
    const e = road.edge(s, side);
    if (type ? e.type === type : e.type !== 'rock') all.push({ s, side, kind, offset: e.offset });
  };
  for (let s = 0; s < road.length; s += 4) for (const side of sides) add(s, side, POST, 'rail');
  for (let s = 0; s < road.length; s += 2.3) for (const side of sides) add(s, side, BLOCK, 'blocks');
  for (let s = 5; s < road.length; s += Math.abs(road.sample(s).curvature) > 1 / 400 ? 9 : 25) for (const side of sides) add(s, side, MARKER);
  for (const [a, b] of GALLERIES) for (let s = a; s <= b; s += COLUMN_EVERY) for (const side of sides) all.push({ s, side, kind: COLUMN, offset: road.edge(s, side).offset + 0.4 });
  if (road.span) for (let s = road.span[0] + HANGER_EVERY / 2; s < road.span[1]; s += HANGER_EVERY) for (const side of sides) all.push({ s, side, kind: COLUMN, offset: 11.6 }); // ropes of the bridge
  all.sort((a, b) => a.s - b.s);
  return { at: Float32Array.from(all, (o) => o.s), side: Int8Array.from(all, (o) => o.side), kind: Uint8Array.from(all, (o) => o.kind), offset: Float32Array.from(all, (o) => o.offset) };
}

/** Cracks in the asphalt, 3 to 11 m apart. */
export function listCracks(length: number): Float32Array {
  const r = rng(77), out: number[] = [];
  for (let s = 4; s < length + 60; s += 3 + 8 * r() ** 1.5) out.push(s);
  return Float32Array.from(out);
}

/** Steps through sorted distances once each, however uneven the frames are. */
export class Cursor {
  private at: Float32Array;
  private i = 0;
  constructor(at: Float32Array) { this.at = at; }
  seek(s: number): void {
    let lo = 0, hi = this.at.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.at[m] < s) lo = m + 1; else hi = m; }
    this.i = lo;
  }
  /** Index of the next item before `s`, or -1. */
  next(s: number): number { return this.i < this.at.length && this.at[this.i] < s ? this.i++ : -1; }
}

/** How much each side shelters the rider and throws sound back, per metre of road. */
export function wallTable(road: RoadQuery, side: -1 | 1): { shelter: Float32Array; echo: Float32Array } {
  const SHELTER: Record<EdgeType, number> = { rock: 1, snow: 0.45, blocks: 0.1, rail: 0.05, verge: 0, drop: 0 };
  const ECHO: Record<EdgeType, number> = { rock: 1, blocks: 0.35, rail: 0.25, snow: 0.08, verge: 0, drop: 0 };
  const n = Math.floor(road.length) + 1, shelter = new Float32Array(n), echo = new Float32Array(n);
  for (let i = 0; i < n; i++) { const { type } = road.edge(i, side); shelter[i] = SHELTER[type]; echo[i] = ECHO[type]; }
  return { shelter, echo };
}
