// The Tokyo Pass. Every other test runs on the fjord, so this file picks its track before loading anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
process.env.TRACK = 'pass';
const { createRoad, HALF_WIDTH } = await import('../core/road.ts'), { track, TRACK_IDS } = await import('../core/track.ts'), { FIGHT } = await import('../core/plain.ts');
const { ride } = await import('../ride/bots.ts'), { styles } = await import('../ride/styles.ts'), { autopilot } = await import('../ride/autopilot.ts'), { createCarSim, carPilot } = await import('../ride/car.ts');
const { parseTerrain } = await import('../landscape/terrain.ts');
const road = createRoad();

test('five areas, about 6.2 km, sixteen hairpins, always downhill, and saved choices keep their numbers', () => {
  assert.equal(track.id, 'pass'); assert.deepEqual(TRACK_IDS, ['fjord', 'bay', 'pass']); assert.ok(road.length > 6000 && road.length < 6500);
  assert.deepEqual(road.sections.map((q) => q.id), ['shrine', 'blossom', 'stack', 'overlook', 'valley']); assert.equal(road.corners.filter((c) => c.radius < 40).length, 16);
  for (let s = 0; s < road.finish - 220; s += 5) assert.ok(road.sample(s).grade > 0.055, `nearly flat at ${s}`); assert.ok(road.sample(0).y - road.sample(road.finish).y > 650);
});
test('the road never comes close to itself', () => {
  const p = []; for (let s = 0; s < road.length; s += 6) p.push(road.sample(s));
  for (let i = 0; i < p.length; i++) for (let j = i + 25; j < p.length; j++) assert.ok(Math.hypot(p[i].x - p[j].x, p[i].z - p[j].z) > 40, `${i * 6} and ${j * 6}`);
});
test('the longboard gets down clean with either driver', () => {
  for (const bot of [autopilot, styles.keyboard()]) { const r = ride(road, bot); assert.ok(r.finished && !r.counts.crash, JSON.stringify(r.counts)); assert.ok(r.time > 140 && r.time < 240, `${r.time}`); }
});
test('the 86 gets down clean, drifting', () => {
  const sim = createCarSim(road), st = sim.state, o = { steer: 0, tuck: 0, brake: 0, slide: false }, n: Record<string, number> = {}; sim.reset(0, 0, 'start');
  while (st.mode !== 'finished' && st.time < 300) sim.step(1 / 120, carPilot(st, road, o), (e) => { n[e.type] = (n[e.type] ?? 0) + 1; });
  assert.equal(st.mode, 'finished'); assert.equal(n.crash ?? 0, 0); assert.ok(n.slideEnd > 6 && st.time < 215, `${st.time}`);
});
test('the ground stays below the road, and nothing hides the fight from the overlook', () => {
  const file = readFileSync('public/' + track.terrain), t = parseTerrain(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  for (let s = 0; s < road.length; s += 2) for (const d of [-HALF_WIDTH, 0, HALF_WIDTH]) { const p = road.toWorld(s, d); assert.ok(t.height(p.x, p.z) < p.y, `ground above the road at ${s}`); }
  const foot = t.height(FIGHT.x, FIGHT.z); assert.ok(foot > 3 && foot < 30);
  for (let s = 3780; s < 4180; s += 20) { const e = road.toWorld(s, 0, 2); for (let k = 0.03; k < 1; k += 0.01) assert.ok(t.height(e.x + (FIGHT.x - e.x) * k, e.z + (FIGHT.z - e.z) * k) < e.y + (foot + 170 - e.y) * k, `hidden from ${s}`); }
});
