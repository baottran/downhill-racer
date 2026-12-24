// The ride. Pure and deterministic: same start and inputs give the same run. All numbers live in tuning.ts.
import type { Corner, EdgeType, GameEvent, InputState, ResetReason, RideSim, RideState, RoadQuery, RoadSample } from '../core/types.ts';
import { createRideState, deriveWorld } from '../core/ride-state.ts';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { G, TUNING as T } from './tuning.ts';

export interface TunedRideSim extends RideSim {
  /** 'respawn' keeps time and score; anything else starts a new run.
   *  Without a reason, a rolling reset out of a crash counts as a respawn. */
  reset(s: number, speed: number, reason?: ResetReason): void;
}

/** Sideways force available, m/s2, for a posture. */
export function gripLimit(st: Pick<RideState, 'tuck' | 'brake' | 'slide'>): number {
  return lerp(lerp(lerp(T.grip.carve, T.grip.brake, st.brake), T.grip.tuck, st.tuck), T.grip.slide, st.slide) * G;
}

const toward = (v: number, target: number, step: number) => v + clamp(target - v, -step, step);
const num = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);

/** Where and how fast to carry on after a crash at s: before the bend, never further on than the crash. */
export function respawnPoint(road: RoadQuery, s: number): { s: number; speed: number } {
  const R = T.respawn;
  const speedAt = (q: number) => Math.max(R.minSpeed, R.share * road.sectionAt(q).targetSpeed);
  let at = clamp(s, 0, road.length - T.finishBeforeEnd - 1);
  const i = road.corners.findIndex((c) => c.end > at);
  if (i >= 0) {
    const before = i > 0 ? road.corners[i - 1].end : 0;
    at = Math.min(at, Math.max(before, road.corners[i].start - speedAt(at) * R.runwayTime));
  }
  return { s: at, speed: speedAt(at) };
}

/** Everything the simulation remembers that nobody else needs to see. */
const freshMemory = () => ({
  lastSteer: 0, jerk: 0, warned: false,
  pushTime: 0, pushGap: 0,
  slideHeld: false, slideLean: 0, slideHeat: 0, slideCreep: 0, slideTime: 0, slideClean: true, slideLate: 0, slideCorner: -1, tuckLock: 0,
  touching: 0, load: 0, near: [0, 0], nearLock: [-1, -1], sinceTouch: 9,
  crashSpeed: 0, finishSpeed: 0, respawned: false,
});
/** Kept through a respawn, so nothing is scored twice. */
const freshRun = () => ({ banked: 0, slid: new Set<number>(), section: 0 });

export function createRideSim(road: RoadQuery): TunedRideSim {
  const st: RideState = createRideState();
  const finishS = road.length - T.finishBeforeEnd;
  let m = freshMemory(), run = freshRun(), p: RoadSample = road.sample(0);

  const carveSpeed = (c: Corner) => Math.sqrt(T.grip.carve * G * c.radius);
  const loseFlow = (amount: number) => { st.multiplier = clamp(st.multiplier - amount, 1, T.score.max); };

  function reset(s: number, speed: number, reason?: ResetReason) {
    const keep = reason ? reason === 'respawn' : st.mode === 'crashed' && speed > 0;
    const { time, score } = st;
    Object.assign(st, createRideState());
    m = freshMemory();
    st.s = clamp(s, 0, road.length); st.speed = Math.max(0, speed); st.mode = 'riding';
    deriveWorld(st, road);
    if (keep) { st.time = time; st.score = score; m.respawned = true; }
    else { run = freshRun(); run.banked = st.s; run.section = st.section; }
  }

  function crash(cause: 'wobble' | 'edge' | 'drop' | 'spin', emit: (e: GameEvent) => void) {
    if (st.mode !== 'riding') return;
    if (st.slideDir) { st.slideDir = 0; emit({ type: 'slideEnd', duration: m.slideTime, quality: 0 }); }
    st.mode = 'crashed'; st.crashTime = 0; st.multiplier = 1; st.push = 0; m.crashSpeed = st.speed;
    emit({ type: 'crash', cause });
  }

  /** The tumble, and the roll to a stop after the finish line. */
  function glide(dt: number) {
    if (st.mode === 'crashed') {
      st.crashTime += dt; st.time += dt;
      st.speed = Math.max(0, m.crashSpeed * (1 - st.crashTime / T.crash.slideTime));
    } else {
      st.speed = Math.max(0, st.speed - (m.finishSpeed ** 2 / (2 * T.rollout)) * dt);
      st.brake = toward(st.brake, st.speed > 0.5 ? 1 : 0, dt / T.brakeTime);
      st.d = lerp(st.d, 0, Math.min(1, dt));
    }
    st.yaw = lerp(st.yaw, 0, Math.min(1, 5 * dt));
    st.lean = toward(st.lean, 0, 3 * dt); st.tuck = toward(st.tuck, 0, 3 * dt); st.slide = toward(st.slide, 0, 3 * dt);
    st.wobble = toward(st.wobble, 0, 2 * dt); st.grip = toward(st.grip, 0, 4 * dt);
    st.slideAngle = toward(st.slideAngle, 0, 4 * dt); st.push = 0;
    st.s = Math.min(road.length, st.s + st.speed * dt);
    deriveWorld(st, road);
  }

  function startSlide(steer: number, emit: (e: GameEvent) => void) {
    m.slideCorner = road.corners.findIndex((c) => c.end > st.s);
    const c = road.corners[m.slideCorner], near = !!c && st.s >= c.start - T.score.zoneBefore;
    // The way the player steers; if they are not steering, the way the road goes.
    st.slideDir = (Math.abs(steer) > 0.35 ? Math.sign(steer) : 0) || (near ? c.dir : 0) || Math.sign(st.lean) || 1;
    m.slideLean = st.slideDir; m.slideTime = 0; m.slideClean = true; m.slideCreep = 0;
    // How late was it? Compare with the slowing needed to make the bend.
    if (!near) m.slideCorner = -1;
    else {
      const vc = carveSpeed(c), room = Math.max(3, c.start + 8 - st.s);
      m.slideLate = clamp(((st.speed ** 2 - vc ** 2) / (2 * room * G) - 0.1) / 0.45, 0, 1);
    }
    emit({ type: 'slideStart', dir: st.slideDir });
  }

  function endSlide(emit: (e: GameEvent) => void) {
    const c = road.corners[m.slideCorner];
    let quality = 0;
    if (c && m.slideClean && m.slideTime >= T.score.minSlide && !run.slid.has(m.slideCorner)) {
      const exit = smoothstep(0.7, 0.98, st.speed / carveSpeed(c)), line = smoothstep(-3.2, 0.3, st.d * c.dir);
      const need = c.radius < T.score.tightRadius ? lerp(0.25, 1, m.slideLate) : m.slideLate;
      quality = need * (0.4 + 0.35 * exit + 0.25 * line);
    }
    if (quality > 0.1) {
      run.slid.add(m.slideCorner);
      st.score += T.score.slide * quality * st.multiplier;
      st.multiplier = Math.min(T.score.max, st.multiplier + T.score.slideFlow * quality);
    } else loseFlow(T.score.loseSlide);
    st.slideDir = 0; m.tuckLock = T.slide.tuckDelay;
    emit({ type: 'slideEnd', duration: m.slideTime, quality });
  }

  function updateSlide(dt: number, input: InputState, steer: number, emit: (e: GameEvent) => void) {
    const S = T.slide;
    if (input.slide && !m.slideHeld && !st.slideDir && st.slide <= S.rearm && st.speed > S.minStart) startSlide(steer, emit);
    // A press during the last slide's exit is remembered while held, and starts once the board is back in line.
    m.slideHeld = input.slide && (m.slideHeld || st.slideDir !== 0);
    // Space pressed a moment before the steering key: go the way the player then steers.
    if (st.slideDir && m.slideTime < 0.3 && steer * st.slideDir < -0.5) { st.slideDir = -st.slideDir; m.slideLean = st.slideDir; }
    if (st.slideDir && ((!input.slide && m.slideTime >= S.minTime) || st.speed < S.minKeep)) endSlide(emit);
    st.slide = toward(st.slide, st.slideDir ? 1 : 0, dt / (st.slideDir ? S.inTime : S.outTime));
    const into = steer * m.slideLean;
    if (st.slideDir) {
      m.slideTime += dt;
      m.slideHeat += dt * (1 + S.steerCost * into) * (1 + S.speedCost * smoothstep(S.fastFrom, S.fastTo, st.speed));
      if (m.slideHeat > S.safeTime) m.slideCreep += S.creep * dt;
    } else m.slideHeat = Math.max(0, m.slideHeat - S.recover * dt);
    const angle = S.angle + S.angleSteer * into + m.slideCreep;
    st.slideAngle = toward(st.slideAngle, st.slide * m.slideLean * angle, 6 * dt);
    if (st.slideDir && Math.abs(st.slideAngle) >= S.spinAngle) crash('spin', emit);
  }

  function updateWobble(dt: number, load: number, emit: (e: GameEvent) => void) {
    const W = T.wobble, v = st.speed, jerky = smoothstep(W.jerkLow, W.jerkHigh, m.jerk), fast = clamp((v - W.speed) / (W.fullSpeed - W.speed), 0, 1);
    const on = smoothstep(W.speed - 1, W.speed + 0.5, v), tuck = smoothstep(0.3, 0.8, st.tuck);
    const fill = on * (tuck * (1 + W.jerkBoost * jerky) / lerp(W.fillSlow, W.fillFast, fast) + (1 - tuck) * jerky * W.jerkUpright);
    const carve = smoothstep(0.08, W.carveLoad, load) * (1 - jerky);
    let settle = lerp(1 / W.settleCoast, 1 / W.settleCarve, carve);
    settle = Math.max(settle * (1 - jerky), st.brake / W.settleBrake);
    settle = lerp(settle, 1 / W.settleSlide, st.slide);
    // A held tuck does not settle at speed; below wobble speed everything calms down.
    settle *= 1 - tuck * on;
    if (m.touching > 0) { settle = 0; st.wobble += W.scrape * smoothstep(8, 25, v) * dt; }
    let rate = fill - settle;
    if (st.wobble >= W.warn) rate = Math.min(rate, (1 - W.warn) / W.saveTime);
    st.wobble = clamp(st.wobble + rate * dt, 0, 1);
    if (!m.warned && st.wobble >= W.warn) { m.warned = true; emit({ type: 'wobbleWarning' }); }
    if (st.wobble < W.rearm) m.warned = false;
    if (st.wobble >= 1) crash('wobble', emit);
  }

  /** Returns nothing; changes d, yaw, speed. `limits` are the contact offsets before this step moved. */
  function updateEdges(dt: number, before: [number, number], emit: (e: GameEvent) => void) {
    const E = T.edge;
    m.touching = Math.max(0, m.touching - dt); m.load = Math.max(0, m.load - E.loadFade * dt); m.sinceTouch += dt;
    for (const side of [-1, 1] as const) {
      const e = road.edge(st.s, side), i = side < 0 ? 0 : 1, c = E.contact[e.type];
      if (e.type === 'drop') { if (st.d * side > e.offset) { crash('drop', emit); return; } continue; }
      const lim = e.offset - E.body, over = st.d * side - lim;
      if (over > 0) {
        // Sideways speed into the edge, including an edge that is closing in.
        const vn = Math.max(0, st.speed * Math.sin(st.yaw) * side - clamp((lim - before[i]) / dt, -6, 0));
        st.d = lim * side;
        const hard = vn >= c.impact;
        m.load += vn / G;
        st.speed = Math.max(0, st.speed - c.friction * vn - c.drag * G * dt * smoothstep(0, 6, st.speed));
        st.yaw = -side * Math.asin(clamp((E.bounce * vn) / Math.max(st.speed, 4), 0, 0.3));
        m.touching = 0.05; m.sinceTouch = 0; m.slideClean = false; m.near[i] = 0; m.nearLock[i] = st.s + T.score.nearEvery;
        emit({ type: 'scrape', side, edge: e.type, force: clamp(0.25 + m.load, 0, 1) });
        loseFlow(T.score.loseScrape * dt);
        if (hard) {
          emit({ type: 'impact', side, edge: e.type, force: clamp(vn / c.crash, 0, 1) });
          loseFlow(T.score.loseImpact); st.wobble = Math.min(0.95, st.wobble + T.wobble.impact);
        }
        if (vn >= c.crash || m.load >= E.loadCrash) { crash('edge', emit); return; }
      } else updateNearMiss(dt, side, i, e.type, -over, emit);
    }
  }

  function updateNearMiss(dt: number, side: -1 | 1, i: number, edge: EdgeType, gap: number, emit: (e: GameEvent) => void) {
    const N = T.score, solid = edge === 'rail' || edge === 'rock' || edge === 'blocks';
    if (solid && gap < N.nearGap && st.speed > N.nearSpeed && m.sinceTouch > 0.5 && st.s > m.nearLock[i]) {
      m.near[i] += dt;
      if (m.near[i] < 0.3) return;
    } else if (!(m.near[i] > 0.05 && gap >= N.nearGap)) { m.near[i] = 0; return; }
    m.near[i] = 0; m.nearLock[i] = st.s + N.nearEvery;
    if (st.s > run.banked - 1) st.score += N.nearMiss * st.multiplier;
    emit({ type: 'nearMiss', side, edge, clearance: gap });
  }

  function updateScore(dt: number) {
    const N = T.score, share = st.speed / road.sections[st.section].targetSpeed;
    const worth = share < 1 ? clamp((share - N.from) / (1 - N.from), 0, 1) : lerp(1, N.bestValue, clamp((share - 1) / (N.best - 1), 0, 1));
    const fresh = Math.max(0, st.s - run.banked);
    run.banked = Math.max(run.banked, st.s);
    st.score += fresh * worth * st.multiplier;
    if (m.touching <= 0 && !st.slideDir) st.multiplier = Math.min(N.max, st.multiplier + fresh * worth / N.perStep);
    loseFlow((N.loseBrake * st.brake + (share < N.from ? N.loseSlow : 0)) * dt);
  }

  function step(dt: number, input: InputState, emit: (e: GameEvent) => void) {
    if (st.mode === 'ready' || !(dt > 0)) return;
    if (m.respawned) { m.respawned = false; emit({ type: 'respawn' }); }
    if (st.mode !== 'riding') { glide(dt); return; }
    st.time += dt;
    const steer = num(input.steer, -1, 1), v = st.speed;
    p = road.sample(st.s, p);

    // Jerkiness: how much the steering has changed lately.
    m.jerk += Math.abs(steer - m.lastSteer); m.lastSteer = steer;
    m.jerk *= Math.exp(-dt / T.wobble.jerkMemory);

    // Postures.
    updateSlide(dt, input, steer, emit);
    if (st.mode !== 'riding') { deriveWorld(st, road); return; }
    m.tuckLock = Math.max(0, m.tuckLock - dt);
    const wantBrake = st.slideDir ? 0 : num(input.brake, 0, 1);
    st.brake = toward(st.brake, wantBrake, dt / T.brakeTime);
    st.tuck = toward(st.tuck, st.slideDir || m.tuckLock > 0 || wantBrake > 0.1 || st.push > 0 ? 0 : num(input.tuck, 0, 1), dt / T.tuckTime);

    // Lean, then the sideways force it can hold.
    const Q = T.steer, quick = smoothstep(Q.slowSpeed, Q.fastSpeed, v);
    const back = steer * st.lean < 0 || Math.abs(steer) < Math.abs(st.lean);
    st.lean = toward(st.lean, steer, (dt / lerp(Q.leanTimeSlow, Q.leanTimeFast, quick)) * (back ? Q.returnBoost : 1));
    const outside = st.d < 0 ? -1 : 1, edge = road.edge(st.s, outside);
    const gravel = edge.type === 'verge' ? clamp((Math.abs(st.d) - T.edge.gravelFrom) / (edge.offset - T.edge.gravelFrom), 0, 1) : 0;
    const cap = gripLimit(st) * lerp(1, T.edge.gravelGrip, Math.min(1, gravel * 3));
    const need = p.curvature * v * v;
    const align = -Math.sin(st.yaw) * v * lerp(Q.alignFree, Q.alignSteering, Math.abs(steer));
    const lat = clamp(st.lean * cap + need * Q.follow + align, -cap, cap);
    st.grip = Math.max(Math.abs(lat), Math.abs(need)) / cap;

    // Push-off kicks from a standstill or a near stop.
    let kick = 0;
    if (st.push > 0 || (v < T.push.below && m.pushGap <= 0 && !st.slideDir && wantBrake < 0.1)) {
      if (st.push === 0) emit({ type: 'push' });
      m.pushTime += dt; st.push = Math.min(1, m.pushTime / T.push.duration);
      kick = (T.push.gain / T.push.duration) * (Math.PI / 2) * Math.sin(Math.PI * st.push);
      if (st.push >= 1) { st.push = 0; m.pushTime = 0; m.pushGap = T.push.gap; }
    } else m.pushGap = Math.max(0, m.pushGap - dt);

    // Speed.
    const A = T.area, area = lerp(lerp(lerp(A.upright, A.brake, st.brake), A.tuck, st.tuck), A.slide, st.slide);
    const spread = clamp((Math.abs(st.slideAngle) / Math.max(st.slide, 0.01) - 0.6) / 0.4, 0, 1);
    let a = (T.pull * G * p.grade) / Math.hypot(1, p.grade) - T.rolling * T.pull * G - T.airFactor * area * v * v + kick;
    a -= T.cornerScrub * G * (lat / G) ** 2;
    a -= T.brake.slowing * G * st.brake * smoothstep(0, T.brake.fadeSpeed, v);
    a -= G * st.slide * lerp(T.slide.slowMin, T.slide.slowMax, spread);
    a -= T.edge.gravelSlowing * G * gravel * smoothstep(0, 8, v);
    st.speed = Math.max(0, v + a * dt);

    // Move.
    const lims: [number, number] = [road.edge(st.s, -1).offset - T.edge.body, road.edge(st.s, 1).offset - T.edge.body];
    const along = (st.speed * Math.cos(st.yaw)) / Math.max(0.5, 1 - p.curvature * st.d);
    st.yaw = clamp(st.yaw + (lat / Math.max(v, Q.minTurnSpeed) - p.curvature * along) * dt, -Q.maxYaw, Q.maxYaw);
    st.s = Math.min(road.length, st.s + along * dt);
    st.d += st.speed * Math.sin(st.yaw) * dt;

    updateEdges(dt, lims, emit);
    if (st.mode === 'riding') updateWobble(dt, Math.abs(lat) / G, emit);
    deriveWorld(st, road);
    if (st.mode !== 'riding') return;
    updateScore(dt);
    if (st.section > run.section) { run.section = st.section; emit({ type: 'section', index: st.section }); }
    if (st.s >= finishS) {
      if (st.slideDir) endSlide(emit);
      st.mode = 'finished'; st.push = 0; m.finishSpeed = st.speed;
      emit({ type: 'finish', time: st.time, score: st.score });
    }
  }

  return { state: st, reset, step };
}
