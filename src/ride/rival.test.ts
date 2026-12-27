import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from '../core/road.ts';
import type { InputState, Vehicle } from '../core/types.ts';
import { autopilot } from './autopilot.ts';
import { carPilot, createCarSim } from './car.ts';
import { createRival, GRID } from './rival.ts';
import { createRideSim, respawnPoint } from './sim.ts';

const road = createRoad(), STEP = 1 / 120;
/** A whole race against the scripted driver, in the other lane. `slow`: how much of the time the player coasts. */
function race(v: Vehicle, level: number, slow = 0, lane = GRID.player) {
  const sim = (v === '86' ? createCarSim : createRideSim)(road), me = sim.state, rival = createRival(road), o: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  sim.reset(0, 0, 'start'); me.d = GRID.player; rival.reset(v, level, 0, 0); let t = 0, bumps = 0, crashes = 0, own = 0, far = 0, near = 0, swaps = 0, ahead = 0;
  while (me.mode !== 'finished' && t < 420) {
    t += STEP; (v === '86' ? carPilot : autopilot)(me, road, o, lane); if (slow && (t % 4) < 4 * slow) o.tuck = 0;
    sim.step(STEP, o, (e) => { if (e.type === 'crash') crashes++; }); rival.step(STEP, me, (e) => { if (e.type === 'bump') bumps++; }, (e) => { if (e.type === 'crash') own++; }); rival.blend(1);
    if (me.mode === 'crashed' && me.speed === 0 && me.crashTime > 1.2) { const at = respawnPoint(road, me.s); sim.reset(at.s, at.speed, 'respawn'); }
    assert.ok(Number.isFinite(rival.state.s + rival.state.d + rival.state.speed + me.d + me.speed));
    const lead = rival.state.s - me.s; far = Math.max(far, Math.abs(lead)); if (Math.abs(lead) < 60) near += STEP; const now = Math.abs(lead) > 3 ? Math.sign(lead) : ahead; if (now !== ahead) { swaps++; ahead = now; }
  }
  return { mine: me.time, theirs: rival.outcome(), bumps, crashes, own, far, near: near / t, swaps };
}
for (const v of ['board', '86'] as const) {
  test(`${v}: easy can be beaten, hard is quicker, and it stays a race`, () => {
    const [easy, mid, hard] = [1, 2, 3].map((l) => race(v, l)), note = JSON.stringify([easy, mid, hard]);
    if (process.env.SHOW) console.log(v, [easy, mid, hard, race(v, 2, 0.4), race(v, 2, 0, GRID.rival)]);
    assert.ok(easy.mine < easy.theirs, note); assert.ok(hard.theirs < hard.mine, note); assert.ok(Math.abs(mid.mine - mid.theirs) < 6, note);
    for (const r of [easy, mid, hard]) { assert.ok(r.own <= 1 && r.crashes <= 1, note); if (r !== hard) assert.ok(r.near > 0.4, note); } // hard may get away
    assert.ok(hard.far < 250, note);
  });
  test(`${v}: the same race twice is the same race`, () => { assert.deepEqual(race(v, 2, 0.2), race(v, 2, 0.2)); });
}
for (const v of ['board', '86'] as const) test(`${v}: far behind, the rival closes in; far ahead, it lets the player come back`, () => {
  const run = (level: number, mine: number, theirs: number, seconds: number) => {
    const sim = (v === '86' ? createCarSim : createRideSim)(road), me = sim.state, rival = createRival(road), o: InputState = { steer: 0, tuck: 0, brake: 0, slide: false }; let crashes = 0;
    sim.reset(mine, 18, 'start'); rival.reset(v, level, theirs, 18);
    for (let i = 0; i < 120 * seconds; i++) { (v === '86' ? carPilot : autopilot)(me, road, o, 0); sim.step(STEP, o, () => {}); rival.step(STEP, me, () => {}, (e) => { if (e.type === 'crash') crashes++; }); }
    rival.blend(1); return { lead: me.s - rival.state.s, crashes };
  };
  for (const level of [1, 2, 3]) { const r = run(level, 400, 100, 60); assert.ok(r.lead < 90 && r.lead > -110 && !r.crashes, JSON.stringify([level, r])); }
  for (const level of [1, 2, 3]) { const r = run(level, 100, 400, 60); assert.ok(r.lead > -170 && r.lead < 60 && !r.crashes, JSON.stringify([level, r])); }
});
test('running into the back of the rival costs speed', () => {
  const chase = (there: boolean) => {
    const sim = createRideSim(road), rival = createRival(road), o: InputState = { steer: 0, tuck: 1, brake: 0, slide: false }, none = () => {}; let hit = 0;
    rival.reset('board', 2, 200, 14); sim.reset(196, 24, 'start'); sim.state.d = GRID.rival;
    for (let i = 0; i < 60; i++) { sim.step(STEP, o, none); if (there) rival.step(STEP, sim.state, (e) => { if (e.type === 'bump') hit++; }, none); }
    return { hit, speed: sim.state.speed };
  };
  const alone = chase(false), blocked = chase(true); assert.ok(blocked.hit > 0); assert.ok(blocked.speed < alone.speed - 0.25, JSON.stringify([alone, blocked]));
});
