// The ghost: a recording of your best run, played back beside you. No drawing here, so Node can test it.
import { Recorder, Replay, type ReplayData } from './replay.ts';
import type { RideState, RoadQuery } from './types.ts';

export const GHOST_HZ = 15;

/** Records a run while it happens. Call after every physics step. */
export class GhostRecorder {
  private rec = new Recorder(GHOST_HZ);
  get data(): ReplayData { return this.rec.data; }
  clear(): void { this.rec = new Recorder(GHOST_HZ); }
  step(st: RideState): void { if (st.time * GHOST_HZ >= this.rec.data.frames.length - 1e-6) this.rec.add(st); }
}

export class Ghost {
  private replay: Replay;
  private reach: Float64Array;
  private hz: number;
  /** Seconds into the recording when the player's clock reads zero. */
  private from = 0;
  constructor(data: ReplayData, road: RoadQuery, startS = 0, lead = 0) {
    this.replay = new Replay(data, road); this.hz = data.hz;
    // Furthest point reached so far: a crash puts the rider back a little, and that must not confuse the gap.
    this.reach = new Float64Array(data.frames.length); let far = -Infinity;
    for (let i = 0; i < this.reach.length; i++) this.reach[i] = far = Math.max(far, data.frames[i][1]);
    if (startS > 0 || lead) this.from = (this.when(startS) ?? 0) + lead;
  }
  /** Where the ghost is at this point of the player's run, or null once its run is over. The object is reused. */
  at(time: number): RideState | null { const t = time + this.from; return t >= 0 && t < this.replay.duration ? this.replay.at(t) : null; }
  /** Seconds until the recording ends. */
  left(time: number): number { return this.replay.duration - this.from - time; }
  /** How far behind the ghost the player is, in seconds. Negative: ahead. */
  gap(time: number, s: number): number | null { const t = this.when(s); return t === null ? null : time + this.from - t; }
  private when(s: number): number | null {
    const r = this.reach; if (!r.length || s > r[r.length - 1]) return null;
    let lo = 0, hi = r.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (r[mid] < s) lo = mid + 1; else hi = mid; }
    if (!lo) return 0;
    const a = r[lo - 1], b = r[lo]; return (lo - 1 + (b > a ? (s - a) / (b - a) : 1)) / this.hz;
  }
}
