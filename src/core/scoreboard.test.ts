import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scoreboard, when } from './scoreboard.ts';
const memory = (start: Record<string, string> = {}) => ({ data: start, getItem(k: string) { return this.data[k] ?? null; }, setItem(k: string, v: string) { this.data[k] = v; } });

test('keeps the ten fastest runs, fastest first, with their dates', () => {
  const at = memory(), b = new Scoreboard('x', at);
  for (let i = 0; i < 12; i++) b.run(200 - i, i, 1000 + i);
  assert.equal(b.run(300, 9, 5000), false);
  const { runs } = new Scoreboard('x', at).data; assert.equal(runs.length, 10); assert.deepEqual(runs[0], { time: 189, score: 11, at: 1011 }); assert.equal(runs[9].time, 198);
});
test('keeps the fastest time through each area on its own', () => {
  const at = memory(), b = new Scoreboard('x', at);
  assert.ok(b.area(2, 30, 1)); assert.ok(!b.area(2, 31, 2)); assert.ok(b.area(2, 29, 3)); assert.ok(b.area(0, 20, 4)); assert.ok(!b.area(1, 0, 5)); assert.ok(!b.area(1, NaN, 5));
  assert.deepEqual(new Scoreboard('x', at).data.areas, [{ time: 20, at: 4 }, null, { time: 29, at: 3 }]);
});
test('two tabs do not lose each other\'s times', () => {
  const at = memory(), a = new Scoreboard('x', at), b = new Scoreboard('x', at); a.run(100, 1, 1); b.run(90, 1, 2); a.area(0, 9, 3); b.area(1, 8, 4);
  const { runs, areas } = new Scoreboard('x', at).data; assert.deepEqual(runs.map((r) => r.time), [90, 100]); assert.deepEqual(areas.map((q) => q?.time), [9, 8]);
});
test('starts from the best run saved before, without a date, and survives damage', () => {
  const b = new Scoreboard('x', memory({ 'downhill.best.x': '{"time":60,"score":5,"splits":[20,45,60]}' }));
  assert.deepEqual(b.data, { runs: [{ time: 60, score: 5, at: 0 }], areas: [{ time: 20, at: 0 }, { time: 25, at: 0 }, { time: 15, at: 0 }] });
  assert.deepEqual(new Scoreboard('x', memory({ 'downhill.board.x': '{oops', 'downhill.best.x': '7' })).data, { runs: [], areas: [] });
  assert.deepEqual(new Scoreboard('x', memory({ 'downhill.board.x': '{"runs":[{"time":"a"},null],"areas":[{"time":-1,"at":0}]}' })).data, { runs: [], areas: [] });
  assert.ok(new Scoreboard('x', { getItem: () => null, setItem: () => { throw new Error('full'); } }).run(1, 1, 1));
});
test('dates read plainly', () => {
  const now = new Date(2026, 11, 24, 18, 0).getTime(); assert.equal(when(new Date(2026, 11, 24, 9, 5).getTime(), now), 'Today, 09:05'); assert.equal(when(new Date(2026, 11, 23, 23, 59).getTime(), now), 'Yesterday, 23:59'); assert.equal(when(new Date(2026, 2, 3).getTime(), now), '3 Mar 2026'); assert.equal(when(0, now), 'Date not recorded');
});
