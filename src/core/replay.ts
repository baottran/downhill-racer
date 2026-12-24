// A recorded run, so sound, rider and camera can be built without waiting for physics.
import type { RideMode, RideState, RoadQuery, TimedEvent } from './types.ts';
import { blendState, createRideState, deriveWorld } from './ride-state.ts';

const FIELDS = ['time', 's', 'd', 'speed', 'yaw', 'lean', 'tuck', 'brake', 'slide', 'slideDir', 'slideAngle', 'boost', 'momentum', 'rush', 'push', 'wobble', 'grip', 'crashTime', 'score', 'multiplier'] as const;
/** Saved ghosts carry this, so one from an older layout is dropped rather than misread. */
export const LAYOUT = FIELDS.join();
export interface ReplayData { hz: number; frames: number[][]; modes: RideMode[]; events: TimedEvent[] }

export class Recorder {
  readonly data: ReplayData;
  constructor(hz = 30) { this.data = { hz, frames: [], modes: [], events: [] }; }
  add(st: RideState): void { this.data.frames.push(FIELDS.map((f) => +st[f].toFixed(4))); this.data.modes.push(st.mode); }
}

export class Replay {
  private a = createRideState();
  private b = createRideState();
  private out = createRideState();
  readonly duration: number;
  private data: ReplayData;
  private road: RoadQuery;
  constructor(data: ReplayData, road: RoadQuery) { this.data = data; this.road = road; this.duration = (data.frames.length - 1) / data.hz; }
  private load(i: number, st: RideState): void {
    this.data.frames[i].forEach((v, j) => { st[FIELDS[j]] = v; });
    st.mode = this.data.modes[i]; deriveWorld(st, this.road);
  }
  /** State at time t (seconds). The returned object is reused. */
  at(t: number): RideState {
    const f = Math.max(0, Math.min(t, this.duration - 1e-6)) * this.data.hz, i = Math.floor(f);
    this.load(i, this.a); this.load(i + 1, this.b); blendState(this.a, this.b, f - i, this.out, this.road);
    return this.out;
  }
  eventsBetween(t0: number, t1: number): TimedEvent[] { return this.data.events.filter((e) => e.time > t0 && e.time <= t1); }
}
