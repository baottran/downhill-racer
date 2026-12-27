import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRideState } from './ride-state.ts';
import { clock, gap, Records, RunLog } from './run-log.ts';

const memory = (start: Record<string, string> = {}) => ({ data: start, getItem(k: string) { return this.data[k] ?? null; }, setItem(k: string, v: string) { this.data[k] = v; } });
const run = (time: number, score: number) => ({ ...RunLog.blank(), time, score, splits: [time / 2, time] });

test('a run is counted from its events', () => {
  const log = new RunLog(), st = createRideState(); st.mode = 'riding'; st.speed = 40; st.rush = 1; st.time = 30;
  log.add(st, [{ type: 'slideEnd', duration: 2, quality: 0.8 }, { type: 'slideEnd', duration: 3, quality: 0 }, { type: 'crash', cause: 'edge' }, { type: 'section', index: 1 }], 0.5);
  st.speed = 20; log.add(st, [{ type: 'finish', time: 60, score: 900 }], 0.5);
  assert.deepEqual(log.result, { time: 60, score: 900, top: 40, drifts: 1, longest: 2, nearMisses: 0, crashes: 1, rush: 1, splits: [30, 60] });
});
test('best time and best score are kept apart and survive a reload', () => {
  const at = memory(), a = new Records('x', at);
  assert.deepEqual(a.offer(run(200, 500)), { newTime: true, newScore: true, before: null });
  const v = a.offer(run(190, 400)); assert.ok(v.newTime && !v.newScore);
  const w = new Records('x', at).offer(run(195, 600)); assert.ok(!w.newTime && w.newScore);
  assert.deepEqual(new Records('x', at).best, { time: 190, score: 600, splits: [95, 190] });
});
test('damaged or blocked storage is not fatal', () => {
  assert.equal(new Records('x', memory({ 'downhill.best.x': '{oops' })).best, null);
  assert.equal(new Records('x', memory({ 'downhill.best.x': '{"time":"a"}' })).best, null);
  const blocked = { getItem: () => null, setItem: () => { throw new Error('full'); } };
  assert.ok(new Records('x', blocked).offer(run(1, 1)).newTime);
});
test('times read as minutes, seconds and hundredths', () => {
  assert.equal(clock(182.349), '3:02.34'); assert.equal(clock(59.999), '0:59.99'); assert.equal(gap(-1.234), '−1.23'); assert.equal(gap(0.5), '+0.50');
});

test('the ghost that comes with the game is raced until you have your own', async () => {
  const { readFileSync } = await import('node:fs'), { TRACKS } = await import('./track.ts'), at = memory(), r = new Records('x', at);
  for (const t of Object.values(TRACKS)) for (const v of t.ghosts ?? []) { r.lend(JSON.parse(readFileSync(`public/data/ghost-${t.key}.${v}.json`, 'utf8'))); assert.ok(r.rival && !r.rival.own && r.rival.time > 60 && Math.abs(r.rival.run.frames.length / r.rival.run.hz - r.rival.time) < 1.5, t.id); }
  assert.equal(r.ghost, null); r.lend({ fields: 'other' }); assert.ok(r.rival);
  r.offer(run(200, 1), r.rival!.run); assert.ok(r.rival!.own && r.rival!.time === 200); // even a slower one
});
