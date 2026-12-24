// Ways of playing, good and bad. Used by tests and tools to check that no single habit wins.
import type { InputState, RideState } from '../core/types.ts';
import type { Bot } from './bots.ts';
import { autopilot } from './autopilot.ts';
import { rng } from '../core/noise.ts';

/** The scripted driver with one thing changed. */
const but = (change: (o: InputState, st: RideState) => void): (() => Bot) => () => (st, road, out) => { autopilot(st, road, out); change(out, st); return out; };

export const styles: Record<string, () => Bot> = {
  clean: () => autopilot,
  /** On/off keys, decisions ten times a second, acted on 0.2 s late. The nearest thing here to a person. */
  keyboard: () => {
    const queue: InputState[] = [], now: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
    let n = 0, held = 0;
    return (st, road, out) => {
      if (n++ % 12 === 0) {
        const plan = autopilot(st, road, { ...now });
        // Press at 0.45, let go below 0.2.
        held = Math.abs(plan.steer) > 0.45 ? Math.sign(plan.steer) : Math.abs(plan.steer) < 0.2 || plan.steer * held < 0 ? 0 : held;
        queue.push({ ...plan, steer: held });
        if (queue.length > 2) Object.assign(now, queue.shift());
      }
      return Object.assign(out, now);
    };
  },
  alwaysTuck: but((o) => { o.tuck = 1; o.brake = 0; o.slide = false; }),
  noTuck: but((o) => { o.tuck = 0; }),
  noSlide: but((o) => { if (o.slide) { o.slide = false; o.brake = 1; } }),
  noBrake: but((o) => { o.brake = 0; }),
  carveOnly: but((o) => { o.tuck = 0; o.brake = 0; o.slide = false; }),
  tuckToWarning: () => { let calm = false; return (st, road, out) => {
    autopilot(st, road, out);
    if (st.wobble > 0.82) calm = true; if (st.wobble < 0.3) calm = false;
    if (calm) out.tuck = 0; else if (!out.brake && !out.slide && Math.abs(out.steer) < 0.9) out.tuck = 1;
    return out;
  }; },
  /** Never steers: leans on whatever is beside the road. */
  railRight: but((o, st) => { o.steer = st.d < 3.9 ? 0.5 : 0.1; }),
  railLeft: but((o, st) => { o.steer = st.d > -3.9 ? -0.5 : -0.1; }),
  handsOff: () => (_st, _road, o) => { o.steer = 0; o.tuck = 0; o.brake = 0; o.slide = false; return o; },
  slideSpammer: () => { let t = 0; return (st, road, out) => { autopilot(st, road, out); t++; out.slide = t % 90 < 54; out.brake = 0; return out; }; },
  /** Drives properly but throws in a short slide every three seconds, or at every bend. */
  slideTapper: () => { let t = 0; return (st, road, out) => { autopilot(st, road, out); if (t++ % 360 < 54) { out.slide = true; out.brake = 0; out.tuck = 0; } return out; }; },
  slideEveryBend: () => (st, road, out) => { autopilot(st, road, out); if (road.corners.some((c) => st.s > c.start - 15 && st.s < c.start)) { out.slide = true; out.brake = 0; out.tuck = 0; } return out; },
  /** Rides the straights well, then lets the edge steer it round every bend. */
  railCorners: () => (st, road, out) => { autopilot(st, road, out); if (Math.abs(road.sample(st.s).curvature) > 1 / 400) { out.steer = 0; out.slide = false; out.brake = 0; } return out; },
  /** The same, but slowing for tight bends first so the edge does not crash it. */
  railCareful: () => (st, road, out) => { autopilot(st, road, out); const k = Math.max(Math.abs(road.sample(st.s).curvature), Math.abs(road.sample(st.s + 40).curvature)); if (k > 1 / 400) { out.steer = 0; out.slide = false; if (k > 1 / 40) out.brake = 1; } return out; },
  slowRoller: but((o) => { o.brake = 1; o.tuck = 0; o.slide = false; }),
  /** Sits just above the speed where points start. */
  slowRoller75: () => (st, road, out) => { autopilot(st, road, out); const v = road.sectionAt(st.s).targetSpeed * 0.75; out.tuck = 0; if (st.speed > v) out.brake = 1; return out; },
  random: () => { const r = rng(7); let n = 0; const o: InputState = { steer: 0, tuck: 0, brake: 0, slide: false }; return () => {
    if (n++ % 20 === 0) { o.steer = r() * 2 - 1; o.tuck = r() < 0.4 ? 1 : 0; o.brake = r() < 0.2 ? 1 : 0; o.slide = r() < 0.2; } return o; }; },
};
