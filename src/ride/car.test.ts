import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from '../core/road.ts';
import { rng } from '../core/noise.ts';
import type { GameEvent, InputState, RideState } from '../core/types.ts';
import { CAR, carPilot, createCarSim } from './car.ts';
import { respawnPoint } from './sim.ts';
import { TUNING } from './tuning.ts';

const road = createRoad(), STEP = 1 / 120, hairpin = road.corners.find((c) => c.radius < 40)!;
type Drive = (st: RideState, o: InputState) => void;
function run(drive: Drive, s = 0, speed = 0, seconds = 400) {
  const sim = createCarSim(road), st = sim.state, o: InputState = { steer: 0, tuck: 0, brake: 0, slide: false }, seen: Record<string, number> = {}; let angle = 0, trace = 0;
  sim.reset(s, speed, 'start');
  for (let t = 0; t < seconds && st.mode !== 'finished'; t += STEP) {
    drive(st, o); sim.step(STEP, o, (e: GameEvent) => { seen[e.type] = (seen[e.type] ?? 0) + 1; }); if (st.mode === 'riding') angle = Math.max(angle, Math.abs(st.slideAngle));
    assert.ok(Number.isFinite(st.s + st.d + st.speed + st.yaw + st.slideAngle + st.score)); trace = (trace * 31 + st.s + st.d * 7 + st.slideAngle) % 1e9;
    if (st.mode === 'crashed' && st.speed === 0 && st.crashTime > 1.2) { const at = respawnPoint(road, st.s); sim.reset(at.s, at.speed, 'respawn'); }
  }
  return { st, seen, angle, trace };
}
const pilot: Drive = (st, o) => { carPilot(st, road, o); };

test('the scripted driver finishes clean, drifting, and twice the same', () => {
  const a = run(pilot), b = run(pilot);
  assert.equal(a.st.mode, 'finished'); assert.ok(!a.seen.crash && a.seen.slideStart > 8); assert.ok(a.st.time > 120 && a.st.time < 200, `${a.st.time}`); assert.equal(a.trace, b.trace);
});
/** Throws it into the hairpin with a tap, then does as told. */
const thrown = (then: Drive, seconds: number) => { let t = 0; return run((st, o) => { t += STEP; o.brake = 0; o.slide = t < 0.2; o.steer = t < 0.3 ? hairpin.dir : 0; o.tuck = 1; if (t > 0.3) then(st, o); }, hairpin.start + 6, 19, seconds); };
test('a tap of the handbrake starts a drift that the throttle keeps going and lifting off ends', () => {
  assert.ok(thrown(() => {}, 1.4).st.slideDir !== 0);
  assert.equal(thrown((st, o) => { o.tuck = 0; o.steer = -hairpin.dir * 0.5; }, 1.4).st.slideDir, 0);
});
test('steering away straightens it; steering in for ever never spins it', () => {
  assert.equal(thrown((st, o) => { o.steer = -hairpin.dir; }, 1.2).st.slideDir, 0);
  assert.ok(thrown((st, o) => { o.steer = hairpin.dir; }, 3).angle <= CAR.drift.max + TUNING.hard.angle + 1e-6);
});
test('holding the handbrake and steering in gets round a hairpin at speed without touching the rail', () => {
  const dir = hairpin.dir, hold: Drive = (st, o) => { const x = st.d * dir; o.tuck = 1; o.slide = st.s > hairpin.start - 14; o.steer = o.slide ? (x > 2 ? -dir : x > 1 ? 0 : dir) : 0; };
  const { st, seen } = run(hold, hairpin.start - 40, 42, 3.2); assert.ok(st.s > hairpin.end - 15 && !seen.scrape && !seen.crash, JSON.stringify([st.s, hairpin.end, seen]));
});
test('wild inputs stay on the road and in range', () => {
  for (const seed of [1, 2, 3]) {
    const r = rng(seed); let n = 0;
    const out = run((st, o) => { if (n++ % 30 === 0) Object.assign(o, { steer: Math.round(r() * 2 - 1), tuck: +(r() > 0.3), brake: +(r() > 0.8), slide: r() > 0.7 }); assert.ok(Math.abs(st.d) < 6 && st.speed < 120 && st.multiplier >= 1 && st.multiplier <= 5); }, 0, 0, 120);
    assert.ok(out.st.s > 300);
  }
});
test('a long drift on the throttle keeps its pace, even with the handbrake held', () => {
  for (const s of [900, 1700, 2600]) for (const hand of [false, true]) {
    let t = 0; const dir = Math.sign(road.sample(s + 25).curvature) || 1;
    const { st } = run((q, o) => { t += STEP; const k = road.sample(q.s + q.speed * 0.4).curvature; o.steer = Math.abs(k) > 0.002 ? Math.sign(k) : dir; o.tuck = 1; o.brake = 0; o.slide = hand || t < 0.2; }, s, 30, 6);
    assert.ok(st.slideDir !== 0 && st.speed * 3.6 > 70, `${s} ${hand}: ${(st.speed * 3.6).toFixed(0)} km/h`);
  }
});
