import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoad } from '../core/road.ts';
import type { GameEvent, InputState, RideState } from '../core/types.ts';
import { rng } from '../core/noise.ts';
import { createRideSim, respawnPoint } from './sim.ts';
import { autopilot } from './autopilot.ts';
import { ride, type Bot, type Run } from './bots.ts';
import { styles } from './styles.ts';
import { G, TUNING as T } from './tuning.ts';
import { driftFeel, type DriftFeel } from '../core/settings.ts';

const road = createRoad(), DT = 1 / 120;
const clean = ride(road, autopilot);
const hairpin = road.corners.find((c) => c.radius < 30)!;
/** The end of the sweepers: 250 m with no bend. */
const STRAIGHT = 1950;
const none = (): InputState => ({ steer: 0, tuck: 0, brake: 0, slide: false });

/** Runs from s at a speed, with an input function, until it returns null or the ride stops. */
function play(s: number, kmh: number, drive: (st: RideState, t: number) => Partial<InputState> | null, set: Partial<RideState> = {}) {
  const sim = createRideSim(road), log: (GameEvent & { t: number })[] = [];
  sim.reset(s, kmh / 3.6, 'start'); Object.assign(sim.state, set);
  let t = 0;
  for (; t < 60 && sim.state.mode === 'riding'; t += DT) {
    const i = drive(sim.state, t); if (!i) break;
    sim.step(DT, { ...none(), ...i }, (e) => log.push({ ...e, t }));
  }
  const has = (type: GameEvent['type']) => log.some((e) => e.type === type);
  return { st: sim.state, log, t, has, cause: log.find((e) => e.type === 'crash')?.cause };
}
/** Wobble is switched off in the game for now. These tests keep it working in case it comes back. */
function withWobble(check: () => void) { T.wobble.enabled = true; try { check(); } finally { T.wobble.enabled = false; } }
const steerWell = (st: RideState) => autopilot(st, road, none()).steer;

test('the scripted driver finishes cleanly, in time and fast', () => {
  assert.ok(clean.finished);
  assert.equal(clean.counts.crash ?? 0, 0);
  assert.equal(clean.counts.scrape ?? 0, 0);
  assert.ok(clean.time > 165 && clean.time < 285, `time ${clean.time}`);
  assert.ok(clean.top * 3.6 >= 115, `top ${clean.top * 3.6}`);
  for (const sec of clean.sections.slice(1)) assert.ok(sec.min * 3.6 >= 45, `min ${sec.min * 3.6}`);
  assert.equal(clean.counts.section, 4);
  assert.equal(clean.counts.finish, 1);
});

test('on/off keys with 0.2 s delay can also finish without a crash', () => {
  const r = ride(road, styles.keyboard());
  assert.ok(r.finished && !r.counts.crash, JSON.stringify(r.counts));
  assert.ok(r.time < 285, `time ${r.time}`);
});

test('same inputs give an identical run', () => {
  const b = ride(road, autopilot);
  assert.equal(b.trace, clean.trace); assert.equal(b.time, clean.time); assert.equal(b.score, clean.score);
  const c = ride(road, styles.random(), { maxTime: 90 }), d = ride(road, styles.random(), { maxTime: 90 });
  assert.equal(c.trace, d.trace);
});

test('a standing start takes two or three pushes to about 38 km/h on the steep drop-in', () => {
  let at = 0;
  const r = play(0, 0, (st, t) => { if (st.push > 0) at = t; return t < 6 ? { steer: steerWell(st) } : null; });
  const pushes = r.log.filter((e) => e.type === 'push').length;
  assert.ok(pushes === 2 || pushes === 3, `${pushes} pushes`);
  const after = play(0, 0, (st, t) => (t <= at ? { steer: steerWell(st) } : null)).st.speed * 3.6;
  assert.ok(after > 32 && after < 45, `${after} km/h after pushing`);
});

test('holding tuck forever ends in a crash', () => {
  const steered = ride(road, styles.alwaysTuck(), { stopOnCrash: true });
  assert.equal(steered.counts.crash, 1);
});

test('no wobble at all while it is switched off', () => {
  let most = 0;
  const r = play(4750, 110, (st, t) => { most = Math.max(most, st.wobble); return t < 12 ? { tuck: 1, steer: Math.floor(t * 5) % 2 ? 0.3 : -0.3 } : null; });
  assert.equal(most, 0); assert.notEqual(r.cause, 'wobble'); assert.ok(!r.has('wobbleWarning'));
});

test('(off) tuck wobble: about 6 s to fill, about 1 s from warning to crash, and it can be saved', () => withWobble(() => {
  const held = play(STRAIGHT, 95, (st) => ({ tuck: 1, steer: steerWell(st) }));
  assert.ok(held.t > 5 && held.t < 7.5, `filled in ${held.t}`);
  const warn = held.log.find((e) => e.type === 'wobbleWarning')!, crash = held.log.find((e) => e.type === 'crash')!;
  assert.ok(crash.t - warn.t > 0.9 && crash.t - warn.t < 1.3, `${crash.t - warn.t} s to react`);
  let let_go = 0;
  const saved = play(STRAIGHT, 95, (st, t) => { if (!let_go && st.wobble >= T.wobble.warn) let_go = t; return t > 8.5 ? null : { tuck: let_go && t > let_go + 0.5 ? 0 : 1, steer: steerWell(st) }; });
  assert.equal(saved.cause, undefined);
  assert.ok(saved.st.wobble < 0.8);
}));

test('(off) jerky steering fills wobble faster', () => withWobble(() => {
  const fill = (jerky: boolean) => play(STRAIGHT, 95, (st, t) => ({ tuck: 1, steer: jerky ? (Math.floor(t * 6) % 2 ? 0.7 : -0.7) : steerWell(st) }));
  const calm = fill(false), rough = fill(true);
  assert.equal(rough.cause, 'wobble');
  assert.ok(rough.t < calm.t * 0.75, `${rough.t} against ${calm.t}`);
}));

test('(off) wobble settles fastest in a slide, then a carve, then the air-brake, then standing still', () => withWobble(() => {
  // The long 70 degree sweeper gives a steady carve.
  const c = road.corners[6];
  const clear = (s: number, how: (st: RideState) => Partial<InputState>) => play(s, 95, (st) => (st.wobble > 0.02 ? how(st) : null), { wobble: 0.7 }).t / 0.7;
  const slide = clear(STRAIGHT, () => ({ slide: true })), carve = clear(c.start + 25, (st) => ({ steer: steerWell(st) }));
  const brake = clear(STRAIGHT, (st) => ({ brake: 1, steer: steerWell(st) })), coast = clear(STRAIGHT, (st) => ({ steer: steerWell(st) }));
  assert.ok(slide < carve && carve < brake && brake < coast, `${slide} ${carve} ${brake} ${coast}`);
  assert.ok(carve > 1.2 && carve < 2, `carve ${carve}`);
}));

test('each move slows, holds and speeds up as designed', () => {
  const rate = (i: Partial<InputState>) => { const r = play(STRAIGHT, 125, (_, t) => (t < 1 ? i : null)); return (r.st.speed * 3.6 - 125) / r.t; };
  const tuck = rate({ tuck: 1 }), coast = rate({}), brake = rate({ brake: 1 }), slide = rate({ slide: true });
  assert.ok(tuck > 0 && coast < 0 && brake < coast - 5 && slide < coast - 5, `${tuck} ${coast} ${brake} ${slide}`);
});

test('no move has to be avoided or can replace the others', () => {
  const time = (name: string) => ride(road, styles[name]());
  const noTuck = time('noTuck'), noSlide = time('noSlide'), carveOnly = time('carveOnly');
  assert.ok(noTuck.time > clean.time + 10 && noTuck.score < clean.score);
  assert.ok(noSlide.time > clean.time + 5 && noSlide.score < clean.score * 0.9);
  assert.ok(carveOnly.score < clean.score * 0.75);
  // Holding the tuck right up to the warning pays, for those who dare.
  const brave = time('tuckToWarning');
  assert.ok(!brave.counts.crash && brave.time < clean.time - 3 && brave.score > clean.score);
});

/** Tries many plans through the first hairpin and returns the quickest that touches nothing. */
function bestHairpin(kmh: number, plans: { brakeAt: number; slideAt: number; until: number }[]) {
  let best = Infinity, spins = 0;
  for (const p of plans) {
    let done = false;
    const r = play(3500, kmh, (st) => {
      const o = autopilot(st, road, none());
      if (st.s > p.slideAt && st.speed * 3.6 <= p.until) done = true;
      if (st.s < hairpin.start + 10 || (st.s > p.slideAt && !done)) {
        o.slide = st.s > p.slideAt && !done; o.brake = st.s > p.brakeAt && !o.slide ? 1 : 0; o.tuck = st.s < Math.min(p.brakeAt, p.slideAt) ? 1 : 0;
        if (o.slide && st.s > hairpin.start - 15) o.steer = hairpin.dir;
      } else o.slide = false;
      return st.s < hairpin.end ? o : null;
    });
    if (r.cause === 'spin') spins++;
    if (!r.cause && !r.has('scrape')) best = Math.min(best, r.t);
  }
  return { best, spins };
}
const steps = (a: number, b: number, d: number) => Array.from({ length: Math.floor((b - a) / d) + 1 }, (_, i) => a + i * d);

test('a slide at the right moment beats air-braking through a hairpin', () => {
  for (const kmh of [85, 95]) {
    const slide = bestHairpin(kmh, steps(3520, 3560, 4).flatMap((slideAt) => [54, 60, 66].map((until) => ({ brakeAt: 9e9, slideAt, until }))));
    const brake = bestHairpin(kmh, steps(3500, 3560, 3).map((brakeAt) => ({ brakeAt, slideAt: 9e9, until: 0 })));
    assert.ok(slide.best < Infinity);
    assert.ok(slide.best < brake.best - 0.3, `${kmh}: slide ${slide.best}, brake ${brake.best}`);
  }
});

/** Holds keys through a bend from `late` metres after its start. */
const through = (c: typeof hairpin, kmh: number, late: number, keys: Partial<InputState>) => {
  let wide = 0;
  const r = play(c.start - 30, kmh, (st) => { wide = Math.max(wide, -st.d * c.dir); return st.s < c.end - 6 ? (st.s > c.start + late ? { ...keys, slide: true } : {}) : null; });
  return { ...r, wide, out: r.st.speed * 3.6 };
};
test('a held drift never crashes in a hairpin, even flat out or started late', () => {
  for (const c of road.corners.filter((q) => q.radius < 30)) for (const kmh of [80, 100, 120, 140]) for (const late of [-20, -5, 8, 15]) for (const steer of [0, c.dir]) for (const brake of [0, 1]) {
    const r = through(c, kmh, late, { steer, brake });
    assert.equal(r.cause, undefined, `${kmh} km/h, ${late} m, steer ${steer}, brake ${brake}`);
    assert.ok(r.out > 55, `${kmh} km/h came out at ${r.out}`);
  }
});
test('the brake during a drift tightens the line and costs speed', () => {
  const free = through(hairpin, 195, 0, { steer: hairpin.dir }), hand = through(hairpin, 195, 0, { steer: hairpin.dir, brake: 1 });
  assert.ok(hand.wide < free.wide - 0.3 && hand.out < free.out - 8, `${hand.wide} ${free.wide} ${hand.out} ${free.out}`);
});

test('the drift settings change the drift: tighter, further sideways, faster out', () => {
  const go = (feel: Partial<DriftFeel>) => {
    const sim = createRideSim(road, driftFeel({ tight: 1, angle: 1, keep: 1, ...feel })), st = sim.state; let wide = -9, angle = 0, slowest = 99;
    sim.reset(hairpin.start - 25, 50, 'start');
    while (st.s < hairpin.end && st.mode === 'riding') { sim.step(1 / 120, { steer: hairpin.dir, tuck: 1, brake: 0, slide: st.s > hairpin.start }, () => {}); wide = Math.max(wide, -st.d * hairpin.dir); angle = Math.max(angle, Math.abs(st.slideAngle)); slowest = Math.min(slowest, st.speed); }
    return { wide, angle, slowest };
  };
  assert.ok(go({ tight: 1.5 }).wide < go({ tight: 0.5 }).wide - 0.4); assert.ok(go({ angle: 1.3 }).angle > go({ angle: 0.6 }).angle + 0.3); { const more = go({ keep: 1.5 }), less = go({ keep: 0.5 }); assert.ok(more.slowest > less.slowest + 1, JSON.stringify([more, less])); }
});
test('a slide started too late runs wide', () => {
  const late = through(hairpin, 115, 14, { steer: hairpin.dir }).wide, early = through(hairpin, 115, -14, { steer: hairpin.dir }).wide;
  assert.ok(late > early + 1.5, `${late} ${early}`);
});

test('every crash cause can happen', () => {
  const drop = steps(0, road.length, 5).find((s) => road.edge(s, 1).type === 'drop' && road.edge(s + 60, 1).type === 'drop')!;
  assert.equal(play(drop, 60, () => ({ steer: 1 })).cause, 'drop');
  assert.equal(play(2720, 90, () => ({ steer: -1 })).cause, 'edge');
});

test('glancing contact scrapes and slows; hard contact is worse; snow is softer than rock', () => {
  // Aim at the left edge at a set angle from 1 m away.
  const touch = (s: number, yaw: number) => {
    const edge = road.edge(s, -1);
    const r = play(s, 80, (_, t) => (t < 0.8 ? {} : null), { yaw: -yaw, d: -(edge.offset - 1) });
    return { ...r, lost: 80 - r.st.speed * 3.6 };
  };
  const rock = 2695, snow = 170;
  assert.equal(road.edge(rock, -1).type, 'rock'); assert.equal(road.edge(snow, -1).type, 'snow');
  const free = play(rock, 80, (_, t) => (t < 0.8 ? {} : null)).st.speed * 3.6;
  const glance = touch(rock, 0.07), hard = touch(rock, 0.14);
  assert.ok(glance.has('scrape') && !glance.has('impact') && !glance.cause);
  assert.ok(80 - glance.lost < free - 1);
  assert.ok(hard.has('impact') && !hard.cause && hard.lost > glance.lost);
  assert.equal(touch(rock, 0.25).cause, 'edge');
  const soft = touch(snow, 0.14);
  assert.ok(soft.has('scrape') && !soft.has('impact') && soft.lost < hard.lost);
  assert.equal(touch(snow, 0.25).cause, undefined);
});

test('gravel drags', () => {
  const s = STRAIGHT; assert.equal(road.edge(s, -1).type, 'verge');
  const at = (d: number) => play(s, 80, (_, t) => (t < 1 ? {} : null), { d }).st.speed;
  assert.ok(at(-4.8) < at(0) - 1.5);
});

test('a rail is no way round a corner', () => {
  // Lean on the outside of the first hairpin instead of turning.
  for (const kmh of [50, 65, 95]) {
    const r = play(hairpin.start - 5, kmh, (st) => (st.s < hairpin.end ? {} : null));
    const good = play(hairpin.start - 5, Math.min(kmh, 52), (st) => { const o = autopilot(st, road, none()); return st.s < hairpin.end ? o : null; });
    assert.ok(r.cause || r.t > good.t * 1.3, `${kmh}: ${r.t} against ${good.t}`);
  }
});

test('a crash takes at most 1.2 s and stops the rider', () => {
  const sim = createRideSim(road); sim.reset(STRAIGHT, 30, 'start');
  let t = 0; while (sim.state.mode === 'riding') sim.step(DT, { ...none(), steer: 1 }, () => {});
  let last = sim.state.speed; assert.equal(sim.state.multiplier, 1);
  while (sim.state.speed > 0) { sim.step(DT, none(), () => {}); t += DT; assert.ok(sim.state.speed <= last); last = sim.state.speed; }
  assert.ok(t <= 1.2, `${t}`);
  while (sim.state.crashTime <= 1.2) sim.step(DT, none(), () => {}); // main.ts waits for this
});

test('respawn: right speed, never further on, clear of bends, quickly back to pace', () => {
  for (let s = 0; s < road.length - 250; s += 25) {
    const at = respawnPoint(road, s), sec = road.sectionAt(at.s);
    assert.ok(at.s <= s && at.s > s - 230, `${s} -> ${at.s}`);
    assert.ok(Math.abs(at.speed - Math.max(12.5, sec.targetSpeed * 0.6)) < 1e-9);
    assert.ok(!road.corners.some((c) => at.s > c.start && at.s < c.end), `${at.s} is in a bend`);
    const sim = createRideSim(road); sim.reset(at.s, at.speed, 'respawn');
    let t = 0;
    while (sim.state.speed < 0.7 * road.sectionAt(sim.state.s).targetSpeed) {
      sim.step(DT, autopilot(sim.state, road, none()), (e) => assert.notEqual(e.type, 'crash'));
      t += DT; assert.ok(t < 5, `from ${s}: ${sim.state.speed * 3.6} km/h after 5 s`);
    }
  }
});

test('respawn keeps time and score; a new run clears them', () => {
  const crashed = () => { const sim = createRideSim(road); sim.reset(1900, 28, 'start'); while (sim.state.mode === 'riding') sim.step(DT, { ...none(), tuck: 1, steer: sim.state.s > 1960 ? 1 : 0 }, () => {}); return sim; };
  const a = crashed(), { time, score } = a.state; assert.ok(time > 1 && score > 10);
  a.reset(1800, 15, 'respawn'); assert.equal(a.state.time, time); assert.equal(a.state.score, score);
  // Ground already covered pays nothing the second time.
  while (a.state.s < 1890) a.step(DT, autopilot(a.state, road, none()), () => {});
  assert.equal(a.state.score, score);
  const b = crashed(); b.reset(0, 0, 'restart'); assert.equal(b.state.time, 0); assert.equal(b.state.score, 0);
  const c = crashed(); c.reset(1800, 15); assert.equal(c.state.score, score, 'the current main.ts call still works');
});

test('slides score once per bend and only near bends', () => {
  const slides = (r: Run) => r.events.filter((e) => e.type === 'slideEnd');
  assert.equal(slides(clean).length, 4);
  for (const e of slides(clean)) assert.ok(e.type === 'slideEnd' && e.quality > 0.6);
  const off = play(STRAIGHT + 60, 95, (_, t) => (t < 1.2 ? { slide: t < 0.8 } : null));
  assert.equal(off.log.find((e) => e.type === 'slideEnd')?.quality, 0);
  const twice = play(3530, 90, (st, t) => { const o = autopilot(st, road, none()); o.slide = t < 1.6 || (t > 2.1 && t < 2.7); return st.s < hairpin.end - 20 ? o : null; });
  const q = twice.log.flatMap((e) => (e.type === 'slideEnd' ? [e.quality] : []));
  assert.ok(q.length === 2 && q[0] > 0.1 && q[1] === 0, `${q}`);
});

test('drifting or tapping Space on a straight gains nothing', () => {
  const after = (i: (t: number) => Partial<InputState>) => play(STRAIGHT, 116, (_, t) => (t < 4 ? i(t) : null));
  const tapped = after((t) => ({ slide: Math.floor(t * 60) % 2 === 0 })), held = after(() => ({ slide: true })), coast = after(() => ({})), brake = after(() => ({ brake: 1 }));
  assert.ok(tapped.log.filter((e) => e.type === 'slideStart').length < 14);
  for (const r of [tapped, held]) assert.ok(r.st.speed < coast.st.speed - 1 && r.st.score < coast.st.score, `${r.st.speed} against ${coast.st.speed}`);
  assert.ok(tapped.st.speed > brake.st.speed, 'the air-brake stays the better brake');
});

test('near misses: once per 50 m, only when fast, close and not touching', () => {
  const s = 2720, off = road.edge(s, -1).offset, close = off - 0.35 - 0.4;
  assert.equal(road.edge(s, -1).type, 'rock');
  const pass = (kmh: number, d: number) => play(s, kmh, (st) => (st.s < s + 40 ? {} : null), { d: -d }).log.filter((e) => e.type === 'nearMiss').length;
  assert.equal(pass(90, close), 1); assert.equal(pass(55, close), 0); assert.equal(pass(90, 2), 0);
});

test('lazy and spamming styles score under half of a clean run', () => {
  for (const name of ['railRight', 'railLeft', 'railCorners', 'railCareful', 'handsOff', 'slideSpammer', 'slideTapper', 'slowRoller', 'slowRoller75', 'alwaysTuck']) {
    const r = ride(road, styles[name](), { maxTime: 600 });
    assert.ok(r.score < clean.score * 0.5, `${name}: ${r.score.toFixed(0)} of ${clean.score.toFixed(0)}`);
  }
});

test('stays finite and in bounds under random and broken inputs', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed), i = none(); let n = 0, last = 0;
    const wild: Bot = (st) => {
      for (const [k, v] of Object.entries(st)) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${k} at ${st.s}`);
      const lim = Math.max(road.edge(st.s, -1).offset, road.edge(st.s, 1).offset) + 1;
      assert.ok(Math.abs(st.d) <= lim && st.s >= 0 && st.s <= road.length && st.speed >= 0 && st.speed < 60, `s ${st.s} d ${st.d} v ${st.speed}`);
      assert.ok(st.wobble >= 0 && st.wobble <= 1 && Math.abs(st.lean) <= 1 && st.multiplier >= 1 && st.multiplier <= 5 && st.score >= last);
      last = st.score;
      if (n++ % (2 + seed * 3) === 0) { i.steer = r() < 0.02 ? NaN : r() * 3 - 1.5; i.tuck = r() < 0.7 ? 1 : 0; i.brake = r() < 0.1 ? 1 : 0; i.slide = r() < 0.08; }
      return i;
    };
    ride(road, wild, { s: (seed * 479) % 5500, speed: 30, maxTime: 60 });
  }
});

test('after the finish the clock stops and the rider rolls to rest on the road', () => {
  const sim = createRideSim(road); sim.reset(5900, 30, 'start');
  while (sim.state.mode === 'riding') sim.step(DT, none(), () => {});
  const t = sim.state.time;
  for (let i = 0; i < 1200; i++) sim.step(DT, none(), () => assert.fail('no events after the finish'));
  assert.equal(sim.state.time, t); assert.equal(sim.state.speed, 0); assert.ok(sim.state.s < road.length);
});

test('cornering limits match the plan', () => {
  assert.deepEqual([T.grip.tuck, T.grip.carve, T.grip.slide], [0.6, 1.25, 3.3]);
  // Full steer on a straight, measured as sideways acceleration.
  const r = play(STRAIGHT, 60, (_, t) => (t < 0.5 ? { steer: 1 } : null));
  assert.ok(r.st.speed * Math.sin(r.st.yaw) / (0.4 * G) > 0.6);
});

/** A person in the first hairpin: Space and the steering key held, easing off or steering out when the line drifts in. */
const drifter = (lead: number) => (st: RideState) => {
  const on = st.s > hairpin.start - lead && st.s < hairpin.end - 8, out = -st.d * hairpin.dir;
  return st.s < hairpin.end + 5 ? { slide: on, steer: on ? (out > -0.3 ? hairpin.dir : out < -1.2 ? -hairpin.dir : 0) : 0 } : null;
};
test('a drift carries speed round a hairpin that carving cannot make', () => {
  for (const kmh of [75, 82, 90]) {
    const r = play(hairpin.start - 25, kmh, drifter(10));
    assert.ok(!r.cause && !r.has('scrape'), `${kmh}: touched something`);
    assert.ok(r.st.speed * 3.6 > kmh * 0.88, `${kmh} in, ${r.st.speed * 3.6} out`);
  }
  const carve = play(hairpin.start - 25, 82, (st) => (st.s < hairpin.end + 5 ? { steer: steerWell(st) } : null));
  assert.ok(carve.cause || carve.has('scrape'));
});
test('holding a drift never spins out, and coming in far too fast scrubs instead of crashing', () => {
  assert.equal(play(STRAIGHT, 100, (_, t) => (t < 4 ? { slide: true } : null)).cause, undefined);
  assert.equal(play(hairpin.start - 25, 110, drifter(10)).cause, undefined);
});
test('a drift flicks from one side to the other without letting go of Space', () => {
  const r = play(STRAIGHT, 80, (_, t) => (t < 1.6 ? { slide: true, steer: t < 0.7 ? 1 : -1 } : null));
  assert.ok(r.st.slideDir === -1 && r.st.slideAngle < -0.5 && r.log.filter((e) => e.type === 'slideStart').length === 1);
});
test('just holding Space and the steering key right round a hairpin stays on the road and keeps speed', () => {
  for (const c of road.corners.filter((c) => c.radius < 30)) for (const kmh of [70, 80, 90]) for (const lead of [0, 8, 16]) {
    let most = 0;
    const r = play(c.start - 20, kmh, (st) => {
      most = Math.max(most, Math.abs(st.d)); const on = st.s > c.start - lead;
      return st.s < c.end - 8 ? { slide: on, steer: on ? c.dir : 0 } : null;
    });
    assert.ok(!r.cause && !r.has('scrape') && most < T.edge.gravelFrom + 0.1, `${kmh}, ${lead} m early: ${most} m from the centre`);
    assert.ok(r.st.speed * 3.6 > kmh * 0.85, `${kmh} in, ${r.st.speed * 3.6} out`);
  }
});
test('leaving a drift fires a burst; a longer drift fires a longer one; a straight-line drift fires none', () => {
  const exit = (held: number) => { let on = 0; return play(hairpin.start - 10, 80, (st) => { if (st.s > hairpin.start) on += DT; return on < held + 1 ? { slide: on > 0 && on < held, steer: on > 0 && on < held ? hairpin.dir * 0.4 : steerWell(st) } : null; }); };
  const power = (r: ReturnType<typeof play>) => r.log.flatMap((e) => (e.type === 'boost' && e.phase === 1 ? [e.power] : []))[0] ?? 0;
  assert.ok(power(exit(3.2)) > 0.9 && power(exit(2.4)) < power(exit(3.2)) + 0.01, `${power(exit(2.4))} ${power(exit(3.2))}`);
  assert.equal(power(play(STRAIGHT, 90, (_, t) => (t < 2 ? { slide: t < 1.4 } : null))), 0);
});
test('a held tuck reaches full flight, is faster for it, and loses it on leaving the tuck', () => {
  const r = play(STRAIGHT, 100, (st, t) => (t < 3 ? { tuck: 1, steer: steerWell(st) } : null));
  assert.ok(r.log.some((e) => e.type === 'boost' && e.phase === 2) && r.st.boost > 0.6);
  const out = play(STRAIGHT, 100, (st, t) => (t < 4 ? { tuck: t < 2.4 ? 1 : 0, steer: steerWell(st) } : null));
  assert.ok(out.st.boost < 0.05, `${out.st.boost}`);
});
test('touching a wall ends the boost, so scraping never pays', () => {
  const edge = road.edge(2695, -1), go = (yaw: number, d: number) => play(2695, 80, (_, t) => (t < 0.8 ? {} : null), { yaw, d });
  const r = go(-0.07, -(edge.offset - 1)); assert.ok(r.has('scrape')); assert.equal(r.st.boost, 0);
  assert.ok(r.st.speed < go(0, 0).st.speed);
});
test('letting go of a drift mid-bend does not fire the burst until the road opens', () => {
  const r = play(hairpin.start - 10, 80, (st) => { const on = st.s > hairpin.start - 4 && st.s < hairpin.start + 40; return st.s < hairpin.end ? { slide: on, steer: on ? hairpin.dir * 0.4 : steerWell(st) } : null; });
  const end = r.log.find((e) => e.type === 'slideEnd')!, fired = r.log.find((e) => e.type === 'boost');
  assert.ok(!fired || fired.t > end.t + 0.5, `${fired?.t} after ${end.t}`);
});
test('holding a drift well past the end of a hairpin stays on the asphalt', () => {
  for (const c of road.corners.filter((q) => q.radius < 30)) for (const kmh of [80, 100, 120]) {
    const r = play(c.start - 20, kmh, (st) => (st.s < c.end + 25 ? { slide: st.s > c.start - 5, steer: st.s > c.start - 5 ? c.dir : 0 } : null));
    assert.ok(!r.cause && r.st.d * c.dir < T.edge.gravelFrom, `${kmh}: ${r.st.d * c.dir} m inside`);
  }
});
test('momentum: fast clean riding opens the top level, which is faster; braking or a wall closes it', () => {
  const fly = (rush: boolean) => play(4650, 135, (st, t) => { if (!rush) st.momentum = 0; return t < 4 ? autopilot(st, road, none()) : null; }, { momentum: 0.97 });
  const on = fly(true), off = fly(false);
  assert.ok(on.log.some((e) => e.type === 'boost' && e.phase === 3) && on.st.rush > 0.9);
  assert.ok(on.st.speed > off.st.speed + 2 && off.st.rush === 0, `${on.st.speed} ${off.st.speed}`);
  const braked = play(4650, 135, (st, t) => (t < 3.5 ? { steer: steerWell(st), brake: t > 0.5 ? 1 : 0 } : null), { momentum: 0.999 });
  assert.ok(braked.st.rush < 0.1, `${braked.st.rush}`);
  const crash = play(2720, 110, () => ({ steer: -1 }), { momentum: 0.9 }); assert.ok(crash.cause && crash.st.momentum === 0);
});
test('there is no speed cap, only air drag', () => {
  // No cap: well above the old 205 km/h, speed only ever eases off through drag.
  const over = play(4700, 260, (st, t) => (t < 0.5 ? { tuck: 1, steer: steerWell(st) } : null), { momentum: 1 }).st.speed * 3.6; assert.ok(over > 235 && over < 265, `${over}`);
});
