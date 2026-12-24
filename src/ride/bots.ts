// Drives a whole run with a scripted player, respawns included. Used by tests and tools, not by the game.
import type { GameEvent, InputState, RideState, RoadQuery } from '../core/types.ts';
import { createRideSim, respawnPoint } from './sim.ts';

export type Bot = (st: RideState, road: RoadQuery, out: InputState) => InputState;
export type Logged = GameEvent & { time: number; s: number; speed: number };
export interface SectionStat { time: number; dist: number; min: number; max: number }
export interface Run {
  finished: boolean; time: number; score: number; top: number;
  counts: Partial<Record<GameEvent['type'], number>>; events: Logged[]; sections: SectionStat[];
  /** Checksum of every step, to compare two runs exactly. */
  trace: number;
}
const STEP = 1 / 120;

export function ride(road: RoadQuery, bot: Bot, opt: { s?: number; speed?: number; maxTime?: number; until?: number; stopOnCrash?: boolean } = {}): Run {
  const sim = createRideSim(road), st = sim.state, input: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  const r: Run = { finished: false, time: 0, score: 0, top: 0, counts: {}, events: [], sections: [], trace: 0 };
  const emit = (e: GameEvent) => {
    r.counts[e.type] = (r.counts[e.type] ?? 0) + 1;
    if (e.type !== 'scrape') r.events.push({ ...e, time: st.time, s: st.s, speed: st.speed });
  };
  sim.reset(opt.s ?? 0, opt.speed ?? 0, 'start');
  while (st.mode !== 'finished' && st.time < (opt.maxTime ?? 900) && st.s < (opt.until ?? Infinity)) {
    const s0 = st.s;
    sim.step(STEP, bot(st, road, input), emit);
    const q = (r.sections[st.section] ??= { time: 0, dist: 0, min: Infinity, max: 0 });
    q.time += STEP; q.dist += st.s - s0; q.min = Math.min(q.min, st.speed); q.max = Math.max(q.max, st.speed);
    r.top = Math.max(r.top, st.speed);
    r.trace = (r.trace * 31 + st.s + st.d * 7 + st.yaw * 13 + st.wobble * 17 + st.score) % 1e9;
    if (st.mode === 'crashed' && opt.stopOnCrash) break;
    if (st.mode === 'crashed' && st.speed === 0 && st.crashTime > 1.2) { const at = respawnPoint(road, st.s); sim.reset(at.s, at.speed, 'respawn'); }
  }
  r.finished = st.mode === 'finished'; r.time = st.time; r.score = st.score;
  return r;
}
