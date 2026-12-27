// The other racer: the same physics as the player, driven by the scripted driver, on a road shared with the player.
// Pure and deterministic, like sim.ts. No drawing here.
import type { GameEvent, InputState, ResetReason, RideState, RoadQuery, Vehicle } from '../core/types.ts';
import { blendState, copyState, createRideState, deriveWorld } from '../core/ride-state.ts';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { autopilot } from './autopilot.ts';
import { carPilot, createCarSim, reach } from './car.ts';
import { createRideSim, respawnPoint } from './sim.ts';

/** How each level races. aim: metres ahead of the player it tries to be. push, wait: most it gains or gives away to get there, m/s2.
 * band: extra progress along the road, m/s, once the player is far in front (see BAND). Being far ahead itself is mostly left alone: only Easy really waits. */
export const LEVELS = [
  { name: 'Off', aim: 0, push: 0, wait: 0, band: 0 },
  { name: 'Easy', aim: -14, push: 0.3, wait: 2.6, band: 3.5 },
  { name: 'Medium', aim: 6, push: 0.9, wait: 0.8, band: 5.5 },
  { name: 'Hard', aim: 45, push: 1.5, wait: 0, band: 7 },
] as const;
/** Metres behind the player at which the extra pull starts, and at which it is full. */
const BAND = [35, 160] as const;
/** Where the two line up. */
export const GRID = { player: -1.3, rival: 1.3 };
/** Length and width of the space each takes up. */
const SIZE = { board: { long: 1.3, wide: 0.85 }, '86': { long: 4.0, wide: 1.7 } };
/** Metres before the finish over which it stops helping or waiting: the end is raced for real. */
const HONEST = 700;

type Emit = (e: GameEvent) => void;
export interface Rival {
  /** What to draw: between the last two steps. */
  readonly state: RideState;
  /** When it crossed the line, or null while still racing. */
  readonly finish: number | null;
  readonly level: number;
  reset(vehicle: Vehicle, level: number, s: number, speed: number): void;
  /** One physics step, after the player's own. Moves the player too when they touch. `emit` gets the player's side of a knock, `own` its own events. */
  step(dt: number, player: RideState, emit: Emit, own: Emit): void;
  blend(t: number): void;
  /** When it will finish if left alone, for the results: runs the rest of its race at once. */
  outcome(): number;
}

export function createRival(road: RoadQuery): Rival {
  const sims = { board: createRideSim(road), '86': createCarSim(road) }, prev = createRideState(), draw = createRideState(), input: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  let vehicle: Vehicle = 'board', level = 0, lane = 0, finish: number | null = null, knocked = 0;
  const curve = (s: number) => road.sample(clamp(s, 0, road.length)).curvature;

  /** Which side of the road to be on: a little inside the bend, but round the player, not through them. */
  function pickLane(me: RideState, player: RideState | null, dt: number) {
    const car = vehicle === '86', bend = curve(me.s + me.speed * 0.8);
    let want = clamp(bend * 45, -0.9, 0.9);
    if (player && player.mode !== 'finished') {
      const ahead = player.s - me.s, room = car ? 2.1 : 1.3;
      if (ahead > -SIZE[vehicle].long - 1 && ahead < 8 + 1.1 * Math.max(4, me.speed - player.speed + 4) && Math.abs(player.d - me.d) < room + 0.6) {
        const side = Math.abs(player.d) > 0.4 ? -Math.sign(player.d) : Math.sign(me.d - player.d) || 1; want = clamp(player.d + side * room, -(car ? 1.7 : 2.4), car ? 1.7 : 2.4);
      }
    }
    lane += clamp(want - lane, -2.2 * dt, 2.2 * dt);
  }

  function drive(dt: number, player: RideState | null, own: Emit) {
    const sim = sims[vehicle], me = sim.state, L = LEVELS[level], was = me.mode; pickLane(me, player, dt);
    (vehicle === '86' ? carPilot : autopilot)(me, road, input, lane);
    // Keeping it close: eases off when far ahead, finds a little more when behind. Never while braking or in a bend, where more speed would mean a crash.
    if (player && me.mode === 'riding' && player.mode === 'riding') {
      const need = L.aim - (me.s - player.s), race = smoothstep(0, HONEST, road.finish - me.s), k = Math.max(Math.abs(curve(me.s)), Math.abs(curve(me.s + me.speed)));
      const help = need > 0 ? L.push * clamp(need / 40, 0, 1) * smoothstep(1 / 90, 1 / 260, k) * (1 - input.brake) * +(me.slide < 0.1) : -L.wait * clamp(-need / 60, 0, 1) * smoothstep(9, 16, me.speed);
      me.speed += help * race * dt;
      me.s += L.band * smoothstep(BAND[0], BAND[1], player.s - me.s) * smoothstep(9, 16, me.speed) * race * dt; // moved along, not sped up: they are out of sight, and it cannot throw them off in a bend
    }
    sim.step(dt, input, (e) => { if (e.type === 'finish') finish = e.time; own(e); });
    if (was === 'crashed' && me.speed === 0 && me.crashTime > 1.2) { const at = respawnPoint(road, me.s); sim.reset(at.s, at.speed, 'respawn'); lane = 0; copyState(me, prev); }
  }

  /** Two solid bodies: they shove each other aside, and whoever runs into the back of the other loses speed to them. */
  function touch(dt: number, player: RideState, emit: Emit) {
    knocked = Math.max(0, knocked - dt);
    const me = sims[vehicle].state, S = SIZE[vehicle]; if (me.mode !== 'riding' || player.mode !== 'riding') return;
    const ds = me.s - player.s, dd = me.d - player.d, wide = vehicle === '86' ? (reach(me.yaw + me.slideAngle) + reach(player.yaw + player.slideAngle)) * 0.5 + 0.85 : S.wide;
    const deep = wide - Math.abs(dd); if (Math.abs(ds) >= S.long || deep <= 0) return;
    const side = (Math.sign(dd) || 1) as -1 | 1, closing = (Math.sin(player.yaw) * player.speed - Math.sin(me.yaw) * me.speed) * side, nose = Math.abs(ds) > S.long * 0.7, run = ds > 0 ? player.speed - me.speed : me.speed - player.speed;
    const push = Math.min(deep, 2.6 * dt), move = (r: RideState, by: number) => {
      const lim = road.edge(r.s, by < 0 ? -1 : 1).offset - S.wide * 0.6; // never off the road
      if (r.d * Math.sign(by) < lim) r.d = clamp(r.d + by, -Math.max(lim, Math.abs(r.d)), Math.max(lim, Math.abs(r.d)));
    };
    move(player, -side * push * 0.4); move(me, side * push * 0.6);
    // Sideways speed is swapped in part, so a lean on the other is felt but never throws anyone off.
    if (closing > 0) { player.yaw -= side * clamp(closing * 0.35 / Math.max(player.speed, 6), 0, 0.05); me.yaw += side * clamp(closing * 0.55 / Math.max(me.speed, 6), 0, 0.08); }
    if (nose && run > 0) { const [behind, front] = ds > 0 ? [player, me] : [me, player], give = Math.min(run * 0.5, 9 * dt); behind.speed -= give; front.speed += give * 0.8; }
    if (!knocked && (closing > 0.6 || (nose && run > 1))) emit({ type: 'bump', side, force: clamp((closing + (nose ? run : 0)) / 6, 0.15, 1) });
    knocked = 0.35; deriveWorld(me, road); deriveWorld(player, road);
  }

  return {
    state: draw, get finish() { return finish; }, get level() { return level; },
    reset(v, l, s, speed) {
      vehicle = v; level = clamp(Math.round(l) || 0, 0, LEVELS.length - 1); finish = null; knocked = 0; lane = GRID.rival; sims[v].reset(s, speed, 'start');
      const st = sims[v].state; st.d = GRID.rival; deriveWorld(st, road); copyState(st, prev); copyState(st, draw);
    },
    step(dt, player, emit, own) { copyState(sims[vehicle].state, prev); drive(dt, player, own); touch(dt, player, emit); },
    blend(t) { blendState(prev, sims[vehicle].state, t, draw, road); },
    outcome() { for (let i = 0; finish === null && i < 120 * 240; i++) drive(1 / 120, null, () => {}); return finish ?? Infinity; },
  };
}
/** Seconds the player is behind the rival (negative: ahead), from the distance between them. */
export const raceGap = (player: RideState, rival: RideState): number => (rival.s - player.s) / Math.max(4, lerp(player.speed, rival.speed, 0.5));
