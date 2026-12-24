import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from '../core/road.ts';
import { COLUMN, Cursor, listCracks, listPassing } from './roadside.ts';

const road = createRoad();
test('every passing object is met once, in order, whatever the frame length', () => {
  const p = listPassing(road);
  for (const step of [0.05, 0.9, 7]) {
    const c = new Cursor(p.at); c.seek(0); let n = 0, last = -1;
    for (let s = 0; s < road.length + 10; s += step) for (let i; (i = c.next(s)) >= 0;) { assert.equal(i, last + 1); last = i; n++; }
    assert.equal(n, p.at.length);
  }
});
test('a cursor carries on from where it is put', () => {
  const at = listCracks(road.length), c = new Cursor(at); c.seek(3000);
  const i = c.next(3100); assert.ok(at[i] >= 3000 && at[i - 1] < 3000);
});
test('cracks sit 3 to 11 m apart along the whole road', () => {
  const at = listCracks(road.length);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] > 2.9 && at[i] - at[i - 1] < 11.1);
  assert.ok(at[at.length - 1] > road.length);
});
test('posts, markers and blocks are never beside bare rock', () => {
  const p = listPassing(road);
  for (let i = 0; i < p.at.length; i++) if (p.kind[i] !== COLUMN) assert.notEqual(road.edge(p.at[i], p.side[i] as -1 | 1).type, 'rock');
});
