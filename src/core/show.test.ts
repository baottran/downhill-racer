import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RACE_SHOW, SHOW, SHOW_FROM, ShowClock, type Burst } from './show.ts';

test('fireworks start in the last stretch, and picture and sound get the same ones in the same order', () => {
  const seen: Burst[] = [], heard: Burst[] = [], a = new ShowClock(5000, false), b = new ShowClock(5000, false), ride = { s: 5000 - SHOW_FROM - 100, mode: 'riding' };
  assert.equal(a.step(ride, 1, 1, () => assert.fail('too early')), false);
  for (let i = 0; i < 1500; i++) { ride.s = Math.min(5000, ride.s + 35 / 60); if (ride.s >= 5000) ride.mode = 'finished'; a.step(ride, 1 / 60, 1, (q) => seen.push(q)); b.step(ride, 1 / 60, -0.3, (q) => heard.push(q)); }
  assert.ok(seen.length > 15 && heard.length > 15); assert.deepEqual(heard, RACE_SHOW.slice(0, heard.length)); assert.deepEqual(seen.slice(0, heard.length), heard);
  ride.s = 10; ride.mode = 'riding'; assert.equal(a.step(ride, 1 / 60, 1, () => assert.fail('not after a restart')), false);
});
test('the bridge switches to its own show at the line', () => {
  const c = new ShowClock(5000, true), out: [Burst, boolean][] = [], ride = { s: 4500, mode: 'riding' };
  for (let i = 0; i < 300; i++) c.step(ride, 1 / 60, 1, (q, e) => out.push([q, e])); ride.s = 5000; ride.mode = 'finished'; const n = out.length;
  for (let i = 0; i < 120; i++) c.step(ride, 1 / 60, 1, (q, e) => out.push([q, e]));
  assert.ok(n > 3 && out.slice(0, n).every(([, e]) => !e)); assert.deepEqual(out[n], [SHOW[0], true]);
});
