// Placeholder physics: enough to ride the whole road. The Ride agent replaces this.
import type { GameEvent, InputState, RideSim, RideState, RoadQuery } from '../core/types.ts';
import { createRideState, deriveWorld } from '../core/ride-state.ts';
import { clamp, lerp } from '../core/noise.ts';

const G = 9.81, PULL = 2.5, MASS = 80;
export function createRideSim(road: RoadQuery): RideSim {
  const st: RideState = createRideState();
  const toward = (v: number, target: number, rate: number, dt: number) => v + clamp(target - v, -rate * dt, rate * dt);
  return {
    state: st,
    reset(s, speed) {
      const time = st.time; Object.assign(st, createRideState()); st.time = s === 0 ? 0 : time;
      st.s = s; st.speed = speed; st.mode = 'riding'; deriveWorld(st, road);
    },
    step(dt: number, input: InputState, emit: (e: GameEvent) => void) {
      if (st.mode !== 'riding') return;
      st.time += dt;
      const p = road.sample(st.s), prevSection = st.section;
      if (input.slide && !st.slideDir && st.speed > 5) { st.slideDir = Math.sign(input.steer || p.curvature || 1); emit({ type: 'slideStart', dir: st.slideDir }); }
      if (!input.slide && st.slideDir) { st.slideDir = 0; emit({ type: 'slideEnd', duration: 0, quality: 0.5 }); }
      st.slide = toward(st.slide, st.slideDir ? 1 : 0, 5, dt); st.slideAngle = st.slide * st.slideDir * 1.0;
      st.tuck = toward(st.tuck, st.slideDir ? 0 : input.tuck, 4, dt); st.brake = toward(st.brake, input.brake, 4, dt);
      st.lean = toward(st.lean, clamp(input.steer, -1, 1), 5, dt);
      const cap = lerp(lerp(1.0, 0.45, st.tuck), 1.2, st.slide) * G;
      const lat = st.lean * cap; st.grip = Math.abs(st.lean);
      const v = st.speed, area = lerp(lerp(0.38, 0.2, st.tuck), 0.5, st.brake);
      let a = G * PULL * p.grade / Math.hypot(1, p.grade) - 0.012 * G * PULL - 0.6 * area * v * v / MASS - st.slide * 0.7 * G - st.brake * 0.2 * G;
      if (st.s < 40 && v < 8.5) a += 2.5; // push-off
      if (st.s > road.length - 60) a -= 8;
      st.speed = Math.max(st.s > road.length - 60 ? 0 : 2, v + a * dt);
      const ds = v * Math.cos(st.yaw) / (1 - p.curvature * st.d);
      st.yaw = clamp(st.yaw + (lat / Math.max(v, 6) - p.curvature * ds) * dt, -0.7, 0.7);
      st.s += ds * dt; st.d += v * Math.sin(st.yaw) * dt;
      for (const side of [-1, 1] as const) {
        const e = road.edge(st.s, side), lim = e.offset - 0.35;
        if (st.d * side > lim) {
          st.d = lim * side; if (st.yaw * side > 0) st.yaw *= 0.5;
          st.speed *= 1 - 0.8 * dt; emit({ type: 'scrape', side, edge: e.type, force: 0.5 });
        }
      }
      deriveWorld(st, road);
      if (st.section !== prevSection) emit({ type: 'section', index: st.section });
      if (st.s >= road.length - 5 || (st.s > road.length - 60 && st.speed < 0.5)) { st.mode = 'finished'; emit({ type: 'finish', time: st.time, score: st.score }); }
    },
  };
}
