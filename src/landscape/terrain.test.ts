import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRoad, HALF_WIDTH } from '../core/road.ts';
import { decodeTree, DOMAIN, H_BASE, H_STEP, parseTerrain, terrainMismatch } from './terrain.ts';

const road = createRoad(), file = readFileSync('public/data/terrain.bin');
const terrain = parseTerrain(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer), [near] = terrain.levels;
const hair = road.sections.find((q) => q.id === 'hairpins')!;

test('terrain never rises above the road, at any metre and across the lane', () => {
  for (let s = 0; s <= road.length; s++) for (let d = -HALF_WIDTH; d <= HALF_WIDTH; d += 0.9) {
    const p = road.toWorld(s, d), over = terrain.height(p.x, p.z) - p.y;
    assert.ok(over < 0, `${over.toFixed(2)} m above the road at s ${s}, d ${d.toFixed(1)}`);
  }
  assert.ok(terrainMismatch(road, terrain) < 1);
});

test('ground is locked to the roadside shape inside the corridor', () => {
  // Checked on baked points. The outer part between stacked hairpin legs is left out on purpose: the two legs disagree there.
  let seen = 0;
  for (let k = 0; k < near.h.length; k += 7) {
    const x = near.x + (k % near.nx) * near.cell, z = near.z + Math.floor(k / near.nx) * near.cell;
    if (Math.abs(x) > 340 || z > 0 || z < -4840) continue;
    const n = road.nearest(x, z), a = Math.abs(n.d), side = n.d < 0 ? -1 : 1;
    if (n.s < 5 || n.s > road.length - 5 || a < 10 || a > road.extent(n.s, side)) continue;
    if (n.s > hair.start + 40 && n.s < hair.end - 260 && a > Math.max(road.edge(n.s, side).offset + 3.5, road.extent(n.s, side) * 0.3)) continue;
    const off = Math.abs(H_BASE + near.h[k] * H_STEP - road.shoulderHeight(n.s, n.d));
    assert.ok(off < 0.05, `${off.toFixed(2)} m off at s ${n.s.toFixed(0)}, d ${n.d.toFixed(1)}`); seen++;
  }
  assert.ok(seen > 2000, `only ${seen} points`);
});

test('no sudden cliffs just outside the corridor', () => {
  for (let s = 20; s < road.length - 20; s += 3) for (const side of [-1, 1] as const) {
    const e = road.extent(s, side);
    if (Math.abs(road.shoulderHeight(s + 12, side * e) - road.shoulderHeight(s - 12, side * e)) > 8) continue; // the roadside shape itself changes here
    const a = road.toWorld(s, side * e), b = road.toWorld(s, side * (e + 8));
    const jump = Math.abs(terrain.height(a.x, a.z) - terrain.height(b.x, b.z));
    assert.ok(jump < 24, `${jump.toFixed(1)} m within 8 m at s ${s}, side ${side}`);
  }
});

test('the fjord lies on +x beside the final section', () => {
  const fjord = road.sections.at(-1)!;
  for (let s = fjord.start; s <= fjord.end; s += 25) { const p = road.sample(s); let wet = 0; for (let e = 100; e <= 900; e += 100) if (terrain.height(p.x + e, p.z) < -2) wet++; assert.ok(wet >= 5, `only ${wet} of 9 points are water at s ${s}`); }
});

test('height() returns the baked data, and levels agree where they meet', () => {
  for (const [n, l] of terrain.levels.entries()) for (let k = 11; k < l.h.length; k += 9973) {
    const x = l.x + (k % l.nx) * l.cell, z = l.z + Math.floor(k / l.nx) * l.cell;
    if (terrain.levels.slice(0, n).some((f) => x >= f.x && z >= f.z && x <= f.x + (f.nx - 1) * f.cell && z <= f.z + (f.nz - 1) * f.cell)) continue;
    assert.ok(Math.abs(terrain.height(x, z) - (H_BASE + l.h[k] * H_STEP)) < 1e-6);
  }
  for (const l of terrain.levels.slice(0, 2)) for (let i = 3; i < l.nz - 3; i += 5) {
    const x = l.x + (l.nx - 1) * l.cell, z = l.z + i * l.cell, gap = Math.abs(terrain.height(x - 0.01, z) - terrain.height(x + 0.01, z));
    assert.ok(gap < 0.2, `${gap.toFixed(2)} m step at ${x}, ${z}`);
  }
});

test('mesh has no cracks: every edge inside the area is shared by two triangles', () => {
  const N = DOMAIN.size / DOMAIN.unit, edges = new Map<number, number>(); let tris = 0;
  decodeTree(terrain.tree, (ax, az, bx, bz, cx, cz) => {
    tris++; const v = [az * 8192 + ax, bz * 8192 + bx, cz * 8192 + cx];
    for (let i = 0; i < 3; i++) { const a = v[i], b = v[(i + 1) % 3], k = Math.min(a, b) * 2 ** 26 + Math.max(a, b); edges.set(k, (edges.get(k) ?? 0) + 1); }
  });
  assert.ok(tris < 700_000, `${tris} triangles`);
  for (const [k, n] of edges) if (n !== 2) {
    const b = k % 2 ** 26, a = (k - b) / 2 ** 26, rim = [0, N].some((e) => (a % 8192 === e && b % 8192 === e) || (Math.floor(a / 8192) === e && Math.floor(b / 8192) === e));
    assert.ok(n === 1 && rim, 'open edge inside the terrain');
  }
});
