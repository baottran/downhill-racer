// The car. Writes the same RideState as the board, so the road, camera, records and ghost need not know the difference:
// tuck is the throttle, slide how sideways the tyres are, slideAngle the body's angle off the direction of travel, multiplier the drift combo.
// Pure and deterministic, like sim.ts.
import type { GameEvent, InputState, ResetReason, RideState, RoadQuery, RoadSample } from '../core/types.ts';
import { createRideState, deriveWorld } from '../core/ride-state.ts';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { G, TUNING as T } from './tuning.ts';
import { driftFeel, type DriftFeel } from '../core/settings.ts';
import { digging, digIn, hardSlow, type TunedRideSim } from './sim.ts';

const kmh = (v: number) => v / 3.6;
/** Metres, seconds, radians, m/s; "g" is a share of 9.81 m/s2. */
export const CAR = {
  /** Half the body's width and length. `slack` lets the corners overlap a rail slightly: the road is narrow and this is a game. */
  half: { wide: 0.81, long: 2.05 }, slack: 0.85,
  pull: 1.3, rolling: 0.012, drag: 0.00135,
  /** Full pull up to `enginePower`, then the same power spread over more speed. Only air drag limits the car: there is no top speed. */
  engine: 0.62, enginePower: kmh(95), engineBrake: 0.10, brake: 1.15,
  throttleTime: 0.12, brakeTime: 0.1,
  /** Cornering limits, g. Steering on the grip has `authority` and follows this share of the bend by itself. */
  grip: 1.45, authority: 1.4, follow: 0.35, alignFree: 2.0, alignSteering: 0.6, minTurnSpeed: 7, maxYaw: 0.9,
  steerIn: 6, steerBack: 10, cornerScrub: 0.10,
  drift: {
    grip: 3.3, minStart: 8, minKeep: 6,
    /** The angle it likes to sit at, where it starts to scrub, and the most it will ever take: it never spins. */
    sweet: 0.62, deep: 0.88, max: 1.12,
    /** How fast the angle changes, rad/s: steering in or out, drifting back to `sweet`, lifting off, on a straight, handbrake, first kick. */
    steer: 1.9, settle: 1.2, lift: 0.8, straight: 1.1, hand: 2.8, kick: 2.6, kickTime: 0.35, quick: 10,
    /** Below this angle the tyres bite again. */
    end: 0.10, inTime: 0.18, outTime: 0.3,
    /** The line: share of the bend followed, g from steering, g per radian away from `sweet`. */
    follow: 0.9, authority: 0.9, angleTurn: 0.9,
    /** Help that keeps a drift between the edges, g, growing between these distances from the centre line. */
    hold: 2.0, holdFrom: 0.5, holdTo: 2.3, holdAhead: 0.4,
    /** Slowing in g: always, past `deep`, with no bend to drift round, on the handbrake, and when far too fast. */
    slow: 0.10, slowDeep: 0.8, slowStraight: 0.25, slowHand: 0.45, overspeed: 2.0, bendLoad: 0.6,
    /** Long drifts keep their pace: the car remembers the speed it came in with, and the scrubbing above fades out between these shares of it
     *  (not `overspeed`). Off the throttle `coast` of it stays. The memory fades in `forget` seconds of grip. */
    keepFrom: 0.68, keepTo: 0.95, coast: 0.14, forget: 1.5,
    /** Share of the engine left while sliding, and with the handbrake held on: it only bites for the first `handTime`. */
    engine: 0.85, engineHand: 0.8, handTime: 0.6,
  },
  /** Walls cost speed and the combo. Only a hit this many times harder than it takes to throw a rider off the board stops the car. */
  tough: 2.4, toughDrift: 2.2, rub: 0.5,
  boost: { perDrift: 0.95, minDrift: 0.6, maxTime: 2.8, push: 0.5 },
  /** Combo per second of drifting round a bend, seconds of grip before it drops, and how fast it then goes. */
  combo: { gain: 0.45, patience: 2.5, lose: 1.2, scrape: 2.5, impact: 1.5 }, points: 26,
};
const D = CAR.drift;

const toward = (v: number, target: number, step: number) => v + clamp(target - v, -step, step);
const num = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);
/** How far the body reaches to either side when it points `angle` away from the road. */
export const reach = (angle: number) => CAR.half.wide * Math.abs(Math.cos(angle)) + CAR.half.long * CAR.slack * Math.abs(Math.sin(angle));

const freshMemory = () => ({
  entry: 0, spin: 0, hard: 0, hand: false, foot: false, time: 0, bend: 0, angles: 0, earned: 0, clean: true, waiting: 0, burst: 0, rushing: false, gripped: 0,
  touching: 0, since: 9, near: [0, 0], nearLock: [-1, -1], nearWait: 0, crashSpeed: 0, crashSpin: 1, finishSpeed: 0, respawned: false,
});

export function createCarSim(road: RoadQuery, feel: DriftFeel = driftFeel({ tight: 1, angle: 1, keep: 1 })): TunedRideSim {
  const st: RideState = createRideState(), finishS = road.finish;
  let m = freshMemory(), run = { banked: 0, section: 0 }, p: RoadSample = road.sample(0);
  type Emit = (e: GameEvent) => void;
  const combo = (by: number) => { st.multiplier = clamp(st.multiplier + by, 1, T.score.max); };
  const curve = (s: number) => road.sample(clamp(s, 0, road.length)).curvature;

  function reset(s: number, speed: number, reason?: ResetReason) {
    const keep = reason ? reason === 'respawn' : st.mode === 'crashed' && speed > 0, { time, score } = st;
    Object.assign(st, createRideState()); m = freshMemory();
    st.s = clamp(s, 0, road.length); st.speed = Math.max(0, speed); st.mode = 'riding'; deriveWorld(st, road);
    if (keep) { st.time = time; st.score = score; m.respawned = true; } else run = { banked: st.s, section: st.section };
  }
  function crash(emit: Emit) {
    if (st.slideDir) { st.slideDir = 0; emit({ type: 'slideEnd', duration: m.time, quality: 0 }); }
    st.mode = 'crashed'; st.crashTime = 0; st.multiplier = 1; st.boost = st.momentum = 0; m.rushing = false; m.crashSpeed = st.speed; m.crashSpin = Math.sign(st.slideAngle || -st.d || 1);
    emit({ type: 'crash', cause: 'edge' });
  }
  /** Spinning to a stop after a crash, or rolling out after the finish. */
  function glide(dt: number) {
    if (st.mode === 'crashed') {
      st.crashTime += dt; st.time += dt; st.speed = Math.max(0, m.crashSpeed * (1 - st.crashTime / T.crash.slideTime));
      st.slideAngle += m.crashSpin * 3.2 * Math.max(0, 1 - st.crashTime / T.crash.slideTime) * dt;
      st.d = clamp(lerp(st.d, 0, Math.min(1, 1.5 * dt)), -2, 2);
    } else {
      st.speed = Math.max(0, st.speed - (m.finishSpeed ** 2 / (2 * T.rollout)) * dt); st.brake = toward(st.brake, st.speed > 0.5 ? 1 : 0, dt / CAR.brakeTime);
      st.d = lerp(st.d, 0, Math.min(1, dt)); st.slideAngle = toward(st.slideAngle, 0, 2 * dt);
    }
    st.yaw = lerp(st.yaw, 0, Math.min(1, 5 * dt)); st.lean = toward(st.lean, 0, 3 * dt); st.tuck = toward(st.tuck, 0, 3 * dt); st.slide = toward(st.slide, 0, 2 * dt); st.grip = toward(st.grip, 0, 4 * dt);
    st.boost = toward(st.boost, 0, dt); st.rush = toward(st.rush, 0, 2 * dt); st.momentum = toward(st.momentum, 0, dt);
    st.s = Math.min(road.length, st.s + st.speed * dt); deriveWorld(st, road);
  }

  function startDrift(dir: number, emit: Emit) {
    st.slideDir = dir; m.time = m.bend = m.angles = m.earned = 0; m.clean = true; emit({ type: 'slideStart', dir });
  }
  function endDrift(emit: Emit) {
    const deep = m.angles / Math.max(m.bend, 1e-3); // average angle while in the bend
    const quality = smoothstep(0.4, 2.2, m.bend) * (0.45 + 0.55 * smoothstep(0.3, 0.65, deep)) * (m.clean ? 1 : 0.5);
    if (m.bend >= CAR.boost.minDrift) m.waiting = Math.min(CAR.boost.maxTime, m.bend * CAR.boost.perDrift * (0.6 + 0.7 * deep));
    emit({ type: 'slideEnd', duration: m.time, quality, points: m.earned }); st.slideDir = 0;
  }
  /** Which way the road goes just ahead, in g at this speed. */
  const load = (sec: number) => curve(st.s + st.speed * sec) * st.speed ** 2 / G;

  function updateDrift(dt: number, input: InputState, steer: number, emit: Emit) {
    const hand = !!input.slide, foot = num(input.brake, 0, 1) > 0.5, v = st.speed;
    if (!st.slideDir && v > D.minStart) {
      const ahead = Math.abs(load(0.7)) > Math.abs(load(0.15)) ? load(0.7) : load(0.15);
      // Handbrake: the way you steer, else the way the road goes. Brake: only when tipped into a real bend.
      if (hand && !m.hand) startDrift((Math.abs(steer) > 0.35 ? Math.sign(steer) : 0) || (Math.abs(ahead) > 0.1 ? Math.sign(ahead) : 0) || Math.sign(st.lean) || 1, emit);
      else if (foot && !m.foot && Math.abs(steer) > 0.5 && steer * ahead > 0.3 && v > kmh(45)) startDrift(Math.sign(steer), emit);
      if (st.slideDir) m.spin = 0;
    }
    m.hand = hand; m.foot = foot;
    // Letting the steering go for a moment, to trim the line, only eases it.
    { const into = steer * st.slideDir; m.hard = digging(m.hard, digIn(road, st, hand, Math.max(into, into > -0.2 ? 0.35 : 0), st.slideDir), dt); }
    if (st.slideDir) {
      const dir = st.slideDir, a = st.slideAngle * dir, into = st.lean * dir, bend = smoothstep(0, D.bendLoad, Math.max(load(0), 0) * +(dir > 0) + Math.max(-load(0), 0) * +(dir < 0));
      const A = feel.angle, more = T.hard.angle * m.hard, sweet = D.sweet * A + more, deep = Math.min(1.35, D.deep * A + more), max = Math.min(1.5, D.max * A + more);
      m.time += dt;
      let rate = D.steer * into + D.settle * (sweet - a) * (1 - 0.8 * Math.abs(into)) * bend - D.lift * (1 - st.tuck) - D.straight * (1 - bend) * (hand ? 0.3 : 1);
      if (hand) rate += D.hand * Math.max(0, 1 - a / (0.95 * A + more));
      if (m.time < D.kickTime) rate += D.kick * Math.max(0, 1 - a / (0.6 * A));
      // The quiet help: near the limit the front wheels countersteer by themselves.
      if (a > deep) rate = Math.min(rate, (max - a) * 4);
      m.spin = lerp(m.spin, rate, 1 - Math.exp(-D.quick * dt));
      st.slideAngle = dir * clamp(a + m.spin * dt, -0.1, max);
      if (bend > 0.2) { m.bend += dt; m.angles += Math.abs(st.slideAngle) * dt; }
      if (m.time > D.kickTime && st.slideAngle * dir < D.end) {
        // Thrown right across into the next bend: the drift, and the combo, carry on the other way.
        if (into < -0.4 && st.tuck > 0.3 && Math.max(-load(0.5) * dir, -load(0.9) * dir) > 0.15) { endDrift(emit); m.waiting = 0; startDrift(-dir, emit); }
        else endDrift(emit);
      } else if (v < D.minKeep) endDrift(emit);
    } else st.slideAngle = lerp(st.slideAngle, 0, 1 - Math.exp(-7 * dt));
    st.slide = toward(st.slide, st.slideDir ? 1 : 0, dt / (st.slideDir ? D.inTime : D.outTime));
  }

  function updateBoost(dt: number, emit: Emit) {
    const B = T.boost, M = T.momentum, v = st.speed;
    if (st.brake > 0.3) m.burst = m.waiting = 0;
    if (m.waiting > 0 && !st.slideDir && Math.max(Math.abs(load(0)), Math.abs(load(0.25))) < B.openLoad * CAR.grip) { m.burst = Math.min(CAR.boost.maxTime, m.burst + m.waiting); m.waiting = 0; emit({ type: 'boost', phase: 1, power: m.burst / CAR.boost.maxTime }); }
    if (m.nearWait > 0 && (m.nearWait -= dt) <= 0) { m.burst = Math.min(CAR.boost.maxTime, m.burst + B.nearMiss); emit({ type: 'boost', phase: 1, power: m.burst / CAR.boost.maxTime }); }
    m.burst = Math.max(0, m.burst - dt);
    const want = st.slideDir ? 0 : m.burst > 0 ? 1 : 0; st.boost = toward(st.boost, want, dt / (want > st.boost ? B.inTime : B.outTime));
    let rate = st.slideDir ? (load(0) * st.slideDir > 0.2 ? 1 / M.fillDrift : 0) : clamp((v - M.from) / (M.fast - M.from), 0, 1.3) / M.fillFast;
    if (st.brake > 0.1 && !st.slideDir) rate = -M.loseBrake * st.brake;
    if (v < M.slow && !st.slideDir) rate = -M.loseSlow;
    if (m.touching > 0) rate = -M.loseScrape;
    st.momentum = clamp(st.momentum + rate * dt, 0, 1);
    if (!m.rushing && st.momentum >= 1) { m.rushing = true; emit({ type: 'boost', phase: 3, power: 1 }); }
    if (st.momentum < M.keep) m.rushing = false;
    st.rush = toward(st.rush, m.rushing ? 1 : 0, dt / (m.rushing ? M.inTime : M.outTime));
  }

  function updateEdges(dt: number, was: number, emit: Emit) {
    const E = T.edge, N = T.score, half = reach(st.yaw + st.slideAngle);
    m.touching = Math.max(0, m.touching - dt); m.since += dt;
    for (const side of [-1, 1] as const) {
      const e = road.edge(st.s, side), i = side < 0 ? 0 : 1, lim = Math.max(0.3, e.offset - half), gap = lim - st.d * side;
      if (gap < 0) {
        if (e.type === 'drop') { crash(emit); return; }
        // Only real sideways speed counts, not the tail swinging out into the rail.
        const c = E.contact[e.type], vn = Math.max(0, Math.min((st.d - was) * side / dt, st.speed)), soft = lerp(1, CAR.toughDrift, st.slide);
        st.d = lim * side;
        const fresh = m.since > 0.15;
        st.speed = Math.max(0, st.speed - CAR.rub * ((fresh ? c.friction * vn : 0) + c.drag * G * dt * smoothstep(0, 6, st.speed)));
        if (st.yaw * side > 0) st.yaw = -side * Math.asin(clamp((E.bounce * vn) / Math.max(st.speed, 4), 0, 0.2));
        m.touching = 0.05; m.since = 0; m.burst = m.waiting = m.nearWait = 0; m.clean = false; m.near[i] = 0; m.nearLock[i] = st.s + N.nearEvery;
        emit({ type: 'scrape', side, edge: e.type, force: clamp(0.25 + vn / 6, 0, 1) }); combo(-CAR.combo.scrape * dt);
        if (fresh && vn >= c.impact) { emit({ type: 'impact', side, edge: e.type, force: clamp(vn / (c.crash * CAR.tough), 0, 1) }); combo(-CAR.combo.impact); st.momentum = Math.max(0, st.momentum - T.momentum.loseImpact); }
        if (vn >= c.crash * CAR.tough * soft) { crash(emit); return; }
      } else if ((e.type === 'rail' || e.type === 'rock' || e.type === 'blocks') && gap < 0.45 && st.speed > N.nearSpeed && m.since > 0.5 && st.s > m.nearLock[i]) {
        if ((m.near[i] += dt) < 0.3) continue;
        m.near[i] = 0; m.nearLock[i] = st.s + N.nearEvery; const points = N.nearMiss * st.multiplier; st.score += points; m.nearWait = T.boost.nearWait; st.momentum = Math.min(1, st.momentum + T.momentum.nearMiss);
        emit({ type: 'nearMiss', side, edge: e.type, clearance: gap, points });
      } else m.near[i] = 0;
    }
  }

  function step(dt: number, input: InputState, emit: Emit) {
    if (st.mode === 'ready' || !(dt > 0)) return;
    if (m.respawned) { m.respawned = false; emit({ type: 'respawn' }); }
    if (st.mode !== 'riding') { glide(dt); return; }
    st.time += dt; p = road.sample(st.s, p);
    const steer = num(input.steer, -1, 1), v = st.speed, back = steer * st.lean < 0 || Math.abs(steer) < Math.abs(st.lean);
    st.lean = toward(st.lean, steer, dt * (back ? CAR.steerBack : CAR.steerIn));
    st.tuck = toward(st.tuck, num(input.tuck, 0, 1), dt / CAR.throttleTime); st.brake = toward(st.brake, num(input.brake, 0, 1), dt / CAR.brakeTime);
    updateDrift(dt, input, steer, emit); updateBoost(dt, emit);

    // Sideways force: gripping, or sliding round on the back tyres.
    const outside = st.d < 0 ? -1 : 1, edge = road.edge(st.s, outside), gravel = edge.type === 'verge' ? clamp((Math.abs(st.d) + CAR.half.wide - T.edge.gravelFrom) / (edge.offset - T.edge.gravelFrom), 0, 1) : 0;
    const cap = lerp(CAR.grip, D.grip * lerp(0.7, 1, feel.tight) + T.hard.grip * m.hard * feel.tight, st.slide) * G * (1 + T.boost.grip * st.boost + T.momentum.grip * st.rush) * lerp(1, 0.85, gravel), need = p.curvature * v * v, dir = Math.sign(st.slideAngle) || 1;
    const align = -Math.sin(st.yaw) * v * lerp(CAR.alignFree, CAR.alignSteering, Math.abs(steer)), into = need * dir / G, inBend = smoothstep(0, D.bendLoad, into);
    const gripping = st.lean * CAR.authority * G + need * CAR.follow + align;
    const x = st.d + Math.sin(st.yaw) * v * D.holdAhead, held = -Math.sign(x) * (D.hold + T.hard.hold * m.hard * feel.tight) * G * smoothstep(D.holdFrom, D.holdTo, Math.abs(x));
    const sliding = need * lerp(D.follow, 1, m.hard) + (st.lean * (D.authority + T.hard.steer * m.hard) * feel.tight + dir * (Math.abs(st.slideAngle) - D.sweet * feel.angle) * D.angleTurn * inBend) * G + align + held;
    const lat = clamp(lerp(gripping, sliding, st.slide), -cap, cap);
    st.grip = Math.max(Math.abs(lat), Math.abs(need)) / cap;

    const hand = st.slideDir && input.slide ? 1 : 0, a0 = Math.abs(st.slideAngle), bite = hand * (1 - smoothstep(D.handTime * 0.5, D.handTime, m.time)), over = clamp(Math.abs(need) / cap - 1, 0, 1);
    m.entry = v > m.entry ? v : st.slideDir ? m.entry : lerp(m.entry, v, 1 - Math.exp(-dt / D.forget));
    const pace = smoothstep(D.keepFrom, D.keepTo, v / Math.max(m.entry, 1)), scrub = lerp(lerp(D.coast, 1, pace), pace, st.tuck);
    let a = (CAR.pull * G * p.grade) / Math.hypot(1, p.grade) - CAR.rolling * G - CAR.drag * (1 - T.boost.lessDrag * st.boost) * (1 - T.momentum.lessDrag * st.rush) * v * v;
    a += G * CAR.engine * st.tuck * (1 - bite) * lerp(1, D.engineHand, hand) * Math.min(1, CAR.enginePower / Math.max(v, 1)) * lerp(1, D.engine, st.slide) - G * CAR.engineBrake * (1 - st.tuck) * (1 - st.slide) * smoothstep(0, 5, v);
    a += G * (CAR.boost.push * st.boost + T.momentum.push * st.rush * (1 - st.slide)) * (1 - st.brake);
    a -= CAR.brake * G * st.brake * lerp(1, 0.6, st.slide) * smoothstep(0, 3, v) + CAR.cornerScrub * G * (lat / G) ** 2 * (1 - st.slide);
    a -= G * st.slide * (scrub * (D.slow + D.slowDeep * smoothstep(D.deep * feel.angle, D.max * feel.angle, a0) * (1 - m.hard) + D.slowStraight * (1 - inBend) + D.slowHand * hand) + hardSlow(m.hard, into, feel) + D.overspeed * smoothstep(0, 0.4, over));
    a -= T.edge.gravelSlowing * G * gravel * smoothstep(0, 8, v);
    st.speed = Math.max(0, v + a * dt);

    const along = (st.speed * Math.cos(st.yaw)) / Math.max(0.5, 1 - p.curvature * st.d), was = st.d;
    st.yaw = clamp(st.yaw + (lat / Math.max(v, CAR.minTurnSpeed) * smoothstep(0, 3, v) - p.curvature * along) * dt, -CAR.maxYaw, CAR.maxYaw);
    st.s = Math.min(road.length, st.s + along * dt); st.d += st.speed * Math.sin(st.yaw) * dt;
    updateEdges(dt, was, emit); deriveWorld(st, road);
    if (st.mode !== 'riding') return;

    // Points: distance at a good pace, and above all drifting. The combo grows round bends and drops once you have gripped for a while.
    const share = st.speed / road.sections[st.section].targetSpeed, fresh = Math.max(0, st.s - run.banked); run.banked = Math.max(run.banked, st.s);
    st.score += fresh * clamp((share - T.score.from) / (1 - T.score.from), 0, 1) * 0.5 * st.multiplier;
    if (st.slideDir && inBend > 0.2) { m.gripped = 0; combo(CAR.combo.gain * dt); const pts = CAR.points * clamp(a0 / D.sweet, 0, 1.5) * st.speed / 20 * st.multiplier * dt * +(fresh > 0); st.score += pts; m.earned += pts; }
    else if ((m.gripped += dt) > CAR.combo.patience) combo(-CAR.combo.lose * dt);
    if (st.section > run.section) { run.section = st.section; emit({ type: 'section', index: st.section }); }
    if (st.s >= finishS) { if (st.slideDir) endDrift(emit); st.mode = 'finished'; m.finishSpeed = st.speed; emit({ type: 'finish', time: st.time, score: st.score }); }
  }
  return { state: st, reset, step };
}

/** A scripted driver for the car: brakes for bends, throws it sideways in the tight ones, balances it with taps like a player would. */
export function carPilot(st: RideState, road: RoadQuery, out: InputState, lane = 0): InputState {
  const v = Math.max(st.speed, 3), look = (q: number) => road.sample(Math.min(road.length, st.s + q)).curvature;
  let brake = 0, slide = false;
  for (let q = 0; q < 220; q += 3) {
    const k = Math.abs(look(q)); if (k < 1e-3) continue;
    const tight = k > 1 / 75, safe = Math.sqrt(((tight ? 0.72 * D.grip : 0.85 * CAR.grip) * G) / k), want = (v * v - safe * safe) / (2 * G * Math.max(q - 3, 2));
    if (tight && q < v * 0.35 && v * v * k > 0.7 * G) slide = true;
    if (want > (st.brake > 0.5 ? 0.06 : 0.4)) brake = 1;
  }
  const now = look(0), need = now * v * v, want = look(v * 0.12) * v * v - st.yaw * v * 2.8 - (st.d - lane) * 1.8;
  const free = lerp(CAR.follow, D.follow, st.slide) * need - st.yaw * v * 1.2;
  out.steer = clamp((want - free) / (lerp(CAR.authority, D.authority, st.slide) * G), -1, 1);
  if (st.slideDir) { // keep the angle near the sweet spot; straighten up when the bend is over
    const a = st.slideAngle * st.slideDir, ends = Math.max(need * st.slideDir, look(v * 0.4) * v * v * st.slideDir) < 0.35 * G;
    out.steer = clamp(out.steer * 0.5 + st.slideDir * (ends ? -1 : (D.sweet + 0.05 - a) * 1.6), -1, 1);
  }
  out.brake = slide || st.slideDir ? 0 : brake; out.tuck = brake && !st.slideDir ? 0 : 1; out.slide = slide && !st.slideDir && st.slide < 0.2;
  return out;
}
