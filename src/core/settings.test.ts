import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, driftFeel, opponent, QUALITY, quality } from './settings.ts';

test('graphics quality always gives a usable level', () => {
  assert.equal(quality(DEFAULTS).name, 'Medium'); assert.equal(quality(DEFAULTS).resolution, DEFAULTS.resolution);
  for (const [q, name] of [[0, 'Low'], [2, 'High'], [9, 'High'], [-3, 'Low'], [NaN, 'Medium']] as const) assert.equal(quality({ ...DEFAULTS, quality: q }).name, name);
  for (const l of QUALITY) assert.ok(l.resolution >= 0.5 && l.resolution <= 1); // the sharpness slider's range
});

test('you race the rival or your ghost, never both', () => {
  assert.equal(opponent({ ghost: 1, rival: 2 }), 'rival'); assert.equal(opponent({ ghost: 1, rival: 0 }), 'ghost'); assert.equal(opponent({ ghost: 0, rival: 0 }), null); assert.equal(opponent(DEFAULTS), 'rival');
});

test('drift settings stay in range, whatever was saved', () => {
  assert.deepEqual(driftFeel({ tight: 9, angle: -1, keep: NaN }), { tight: 1.5, angle: 0.5, keep: 1 });
  assert.deepEqual(driftFeel({} as never), { tight: 1, angle: 1, keep: 1 }); assert.deepEqual(driftFeel(DEFAULTS), { tight: 1, angle: 1, keep: 1 });
});
