import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, driftFeel, keepSetup, opponent, QUALITY, quality, setup } from './settings.ts';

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

test('each track has its own vehicle and style, and remembers changes to it alone', () => {
  const box = new Map<string, string>(), was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v) } });
  try {
    assert.deepEqual([setup('fjord'), setup('bay'), setup('pass')], [{ vehicle: 0, cartoon: 0 }, { vehicle: 0, cartoon: 1 }, { vehicle: 1, cartoon: 2 }]);
    keepSetup('pass', { cartoon: 3 }); assert.deepEqual([setup('pass'), setup('bay')], [{ vehicle: 1, cartoon: 3 }, { vehicle: 0, cartoon: 1 }]);
    keepSetup('pass', { cartoon: 2 }); assert.equal(box.get('downhill.setups'), '{}');
    box.set('downhill.setups', '{"bay":{"vehicle":7,"cartoon":"x"}}'); assert.deepEqual(setup('bay'), { vehicle: 0, cartoon: 1 });
  } finally { if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete (globalThis as { localStorage?: unknown }).localStorage; }
});
