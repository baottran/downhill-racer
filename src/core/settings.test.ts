import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, QUALITY, quality } from './settings.ts';

test('graphics quality always gives a usable level', () => {
  assert.equal(quality(DEFAULTS).name, 'Medium'); assert.equal(quality(DEFAULTS).resolution, DEFAULTS.resolution);
  for (const [q, name] of [[0, 'Low'], [2, 'High'], [9, 'High'], [-3, 'Low'], [NaN, 'Medium']] as const) assert.equal(quality({ ...DEFAULTS, quality: q }).name, name);
  for (const l of QUALITY) assert.ok(l.resolution >= 0.5 && l.resolution <= 1); // the sharpness slider's range
});
