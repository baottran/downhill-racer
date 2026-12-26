// The Golden Gate track. Every other test runs on the fjord, so this file picks its track before loading anything.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
process.env.TRACK = 'bay';
const { createRoad, HALF_WIDTH } = await import('../core/road.ts'), { track } = await import('../core/track.ts'), { listPassing, COLUMN } = await import('../audio/roadside.ts');
const { ride } = await import('../ride/bots.ts'), { styles } = await import('../ride/styles.ts'), { autopilot } = await import('../ride/autopilot.ts'), { createCarSim, carPilot } = await import('../ride/car.ts');
const { parseTerrain } = await import('../landscape/terrain.ts');
const { createRider } = await import('../rider/index.ts'), THREE = await import('three/webgpu');
const road = createRoad(), span = road.span!;

test('redwoods to San Francisco: about 6 km, five sections, a straight bridge high over the water', () => {
  assert.equal(track.id, 'bay'); assert.ok(road.length > 5800 && road.length < 6600);
  assert.deepEqual(road.sections.map((q) => q.id), ['redwoods', 'hawkhill', 'headlands', 'switchbacks', 'bridge']);
  for (let s = span[0]; s <= span[1]; s += 10) { const p = road.sample(s); assert.ok(p.y > 30 && Math.abs(p.curvature) < 1e-3 && Math.abs(p.bank) < 0.02, `at ${s}`); assert.ok(road.edge(s, 1).offset > 6 || s < span[0] + 10 || s > span[1] - 10); }
  assert.ok(Math.abs(road.sample(span[0]).heading) < 0.02, 'the bridge runs due south');
});
test('the finish line is half way over the bridge', () => { assert.ok(Math.abs(road.finish - (span[0] + span[1]) / 2) <= 1); });
test('the road never comes close to itself', () => {
  const p = []; for (let s = 0; s < road.length; s += 6) p.push(road.sample(s));
  for (let i = 0; i < p.length; i++) for (let j = i + 25; j < p.length; j++) assert.ok(Math.hypot(p[i].x - p[j].x, p[i].z - p[j].z) > 40, `${i * 6} and ${j * 6}`);
});
test('the longboard gets down clean with either driver and keeps its speed over the bridge', () => {
  for (const bot of [autopilot, styles.keyboard()]) { const r = ride(road, bot); assert.ok(r.finished && !r.counts.crash, JSON.stringify(r.counts)); assert.ok(r.time > 125 && r.time < 200, `${r.time}`); assert.ok(r.top * 3.6 > 150); }
});
test('the 86 gets down clean, drifting', () => {
  const sim = createCarSim(road), st = sim.state, o = { steer: 0, tuck: 0, brake: 0, slide: false }, n: Record<string, number> = {}; sim.reset(0, 0, 'start');
  while (st.mode !== 'finished' && st.time < 300) sim.step(1 / 120, carPilot(st, road, o), (e) => { n[e.type] = (n[e.type] ?? 0) + 1; });
  assert.equal(st.mode, 'finished'); assert.equal(n.crash ?? 0, 0); assert.ok(n.slideEnd > 8 && st.time < 190, `${st.time}`);
});
test('the ground stays below the road, and the strait lies open under the bridge', () => {
  const file = readFileSync('public/' + track.terrain), t = parseTerrain(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
  for (let s = 0; s < road.length; s += 2) for (const d of [-HALF_WIDTH, 0, HALF_WIDTH]) { const p = road.toWorld(s, d); assert.ok(t.height(p.x, p.z) < p.y, `ground above the road at ${s}`); }
  for (let s = span[0] + 200; s < span[1] - 120; s += 20) { const p = road.sample(s); assert.ok(t.height(p.x, p.z) < 0, `land under the bridge at ${s}`); }
});
test('the ropes of the bridge whoosh past on both sides', () => {
  const p = listPassing(road); let n = 0; p.kind.forEach((k, i) => { if (k === COLUMN) { n++; assert.ok(p.at[i] > span[0] && p.at[i] < span[1]); } }); assert.ok(n > 180);
});
test('the summer rider is within the same budget, with sound weights', () => {
  const rider = createRider({ world: new THREE.Group() }), g = rider.figure, w = g.attributes.skinWeight; assert.ok(rider.triangles < 60000, `${rider.triangles} triangles`);
  for (let i = 0; i < w.count; i++) assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-4); assert.ok((g.attributes.position.array as Float32Array).every(Number.isFinite));
});
