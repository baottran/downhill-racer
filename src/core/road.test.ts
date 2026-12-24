import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from './road.ts';
const road = createRoad();

test('length and drop match the plan', () => {
  assert.ok(Math.abs(road.length - 6000) < 40, `length ${road.length}`);
  const drop = road.sample(0).y - road.sample(road.length).y;
  assert.ok(drop > 500 && drop < 580, `drop ${drop}`);
});
test('minimum radius per section', () => {
  const min = { summit: 80, sweepers: 100, cliff: 80, hairpins: 21, fjord: 125 };
  for (const sec of road.sections) for (let s = sec.start + 25; s < sec.end - 25; s++) {
    const k = Math.abs(road.sample(s).curvature);
    if (k) assert.ok(1 / k >= min[sec.id], `${sec.id} at ${s}: ${1 / k}`);
  }
});
test('separate parts of the road never come close', () => {
  const pts = Array.from({ length: Math.floor(road.length / 5) }, (_, i) => road.sample(i * 5));
  let min = Infinity, where = '';
  for (let i = 0; i < pts.length; i++) for (let j = i + 20; j < pts.length; j++) {
    const q = Math.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
    if (q < min) { min = q; where = `${i * 5} and ${j * 5}`; }
  }
  assert.ok(min > 30, `${min.toFixed(1)} m between ${where}`);
});
test('frame vectors are unit length, square and the right way up', () => {
  for (let s = 0; s < road.length; s += 37) {
    const { forward: f, right: r, up: u } = road.sample(s);
    assert.ok(Math.abs(Math.hypot(u.x, u.y, u.z) - 1) < 0.01);
    assert.ok(u.y > 0.9);
    assert.ok(Math.abs(f.x * r.x + f.y * r.y + f.z * r.z) < 0.02);
  }
});
test('nearest undoes toWorld', () => {
  for (let s = 50; s < road.length; s += 113) for (const d of [-7, -2, 3, 7]) {
    const p = road.toWorld(s, d), n = road.nearest(p.x, p.z);
    assert.ok(Math.abs(n.s - s) < 1.2 && Math.abs(n.d - d) < 0.3, `s ${s} d ${d} got ${n.s} ${n.d}`);
  }
});
test('edges are always outside the lane and ground has no steps', () => {
  for (let s = 0; s < road.length; s++) for (const side of [-1, 1] as const) {
    assert.ok(road.edge(s, side).offset > 4.2);
    assert.ok(road.extent(s, side) >= 7.9);
    for (const d of [5, 7, 12]) {
      const jump = Math.abs(road.shoulderHeight(s, d * side) - road.shoulderHeight(Math.min(s + 1, road.length), d * side));
      assert.ok(jump < 6, `step ${jump.toFixed(1)} at ${s} d ${d * side}`);
    }
  }
});
