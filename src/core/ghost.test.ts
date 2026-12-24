import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from './road.ts';
import { createRideState } from './ride-state.ts';
import { Ghost, GhostRecorder } from './ghost.ts';
import { Records, RunLog } from './run-log.ts';
import type { InputState } from './types.ts';
import { createRideSim } from '../ride/sim.ts';
import { autopilot } from '../ride/autopilot.ts';

const road = createRoad();
function ride(seconds: number, spoil = false) {
  const sim = createRideSim(road), rec = new GhostRecorder(), track: [number, number, number][] = [], input: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  sim.reset(0, 0, 'start'); rec.step(sim.state);
  for (let i = 0; i < seconds * 120; i++) { autopilot(sim.state, road, input); if (spoil) input.tuck = 0; sim.step(1 / 120, input, () => {}); rec.step(sim.state); track.push([sim.state.time, sim.state.s, sim.state.d]); }
  return { rec, track };
}
const { rec, track } = ride(40), ghost = new Ghost(rec.data, road);

test('the ghost rides where the run went', () => {
  for (let i = 0; i < track.length - 20; i += 7) { const [t, s, d] = track[i], g = ghost.at(t)!; assert.ok(Math.abs(g.s - s) < 0.15 && Math.abs(g.d - d) < 0.05, `off by ${(g.s - s).toFixed(2)} m along, ${(g.d - d).toFixed(2)} across at ${t.toFixed(1)} s`); }
  assert.equal(ghost.at(60), null);
});
test('the gap is zero against yourself and grows when you are slower', () => {
  for (const i of [600, 2400, 4000]) assert.ok(Math.abs(ghost.gap(track[i][0], track[i][1])!) < 0.02);
  const slow = ride(40, true).track.at(-1)!; assert.ok(ghost.gap(slow[0], slow[1])! > 1);
  assert.ok(ghost.gap(track[2400][0] - 2, track[2400][1])! < -1.9); assert.equal(ghost.gap(1, 5990), null);
});
test('a ghost can join part-way down', () => {
  const g = new Ghost(rec.data, road, 400, 1); assert.ok(g.at(0)!.s > 410 && Math.abs(g.gap(0, 400)! - 1) < 0.02);
});
test('going back after a crash does not confuse the gap', () => {
  const r = new GhostRecorder(), st = createRideState(); st.mode = 'riding';
  [0, 10, 20, 12, 18, 30].forEach((s, i) => { st.time = i / 15; st.s = s; r.step(st); });
  const g = new Ghost(r.data, road); assert.ok(Math.abs(g.gap(0, 25)! + (4 + 5 / 12 - 0) / 15) < 0.03, String(g.gap(0, 25)));
});
test('the ghost is kept with the best time, and a slower run does not replace it', () => {
  const data: Record<string, string> = {}, at = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
  const run = (time: number) => ({ ...RunLog.blank(), time, score: 1, splits: [time] }), other = ride(3).rec.data, a = new Records('g', at);
  a.offer(run(100), rec.data); a.offer(run(120), other);
  const back = new Records('g', at); assert.equal(back.ghost!.frames.length, rec.data.frames.length); assert.ok(new Ghost(back.ghost!, road).at(10)!.s > 10);
  data['downhill.ghost.g'] = '{"fields":"old","run":{}}'; assert.equal(new Records('g', at).ghost, null);
  // A whole run must fit comfortably in browser storage, which holds about 5 million characters.
  assert.ok(JSON.stringify(rec.data).length / 40 * 300 < 1_500_000);
});
test('the ghost is always the fastest run: across tabs, failed saves and lost ghosts', () => {
  const run = (time: number) => ({ ...RunLog.blank(), time, score: 1, splits: [time] }), tape = (n: number) => ({ ...rec.data, frames: rec.data.frames.slice(0, n), modes: rec.data.modes.slice(0, n) });
  const data: Record<string, string> = {}; let full = false;
  const at = { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { if (full && k.includes('ghost')) throw new Error('full'); data[k] = v; } };
  const a = new Records('t', at), b = new Records('t', at), len = (r: Records) => r.ghost?.frames.length;
  a.offer(run(100), tape(10)); b.offer(run(110), tape(11)); assert.equal(len(b), 10); // the other tab's faster run stands
  b.offer(run(90), tape(9)); a.refresh(); assert.equal(len(a), 9);
  full = true; a.offer(run(80), tape(8)); a.refresh(); assert.equal(len(a), 8); // could not be saved, still raced
  full = false; const c = new Records('t', at); assert.equal(len(c), 9); c.offer(run(85), tape(7)); assert.equal(len(c), 7); // better than the old ghost that is left
  data['downhill.ghost.t'] = 'broken'; const d = new Records('t', at); assert.equal(d.ghost, null); d.offer(run(120), tape(12)); assert.equal(len(d), 12);
  assert.equal(d.best!.time, 80);
  const old = JSON.parse(data['downhill.ghost.t']); delete old.time; data['downhill.ghost.t'] = JSON.stringify(old); assert.equal(len(new Records('t', at)), 12); // saved before times were kept
});
