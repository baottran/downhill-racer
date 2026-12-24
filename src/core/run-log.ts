// What happened in one run, and the best runs so far. No drawing here, so Node can test it.
import type { GameEvent, RideState } from './types.ts';
import { LAYOUT, type ReplayData } from './replay.ts';

export interface RunResult { time: number; score: number; top: number; drifts: number; longest: number; nearMisses: number; crashes: number; rush: number; splits: number[] }
export interface Best { time: number; score: number; splits: number[] }
export interface Verdict { newTime: boolean; newScore: boolean; before: Best | null }

export class RunLog {
  result: RunResult = RunLog.blank();
  static blank(): RunResult { return { time: 0, score: 0, top: 0, drifts: 0, longest: 0, nearMisses: 0, crashes: 0, rush: 0, splits: [] }; }
  clear(): void { this.result = RunLog.blank(); }
  /** Once per drawn frame. */
  add(ride: RideState, events: readonly GameEvent[], dt: number): void {
    const r = this.result;
    if (ride.mode === 'riding') { r.top = Math.max(r.top, ride.speed); if (ride.rush > 0.5) r.rush += dt; }
    for (const e of events) switch (e.type) {
      case 'slideEnd': if (e.quality > 0.1) { r.drifts++; r.longest = Math.max(r.longest, e.duration); } break;
      case 'nearMiss': r.nearMisses++; break;
      case 'crash': r.crashes++; break;
      case 'section': r.splits[e.index - 1] = ride.time; break;
      case 'finish': r.time = e.time; r.score = e.score; r.splits.push(e.time); break;
    }
  }
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

export class Records {
  best: Best | null = null;
  /** The best run itself, to race against. */
  ghost: ReplayData | null = null;
  private key: string;
  private at: Store | null;
  constructor(road: string, at: Store | null = store()) {
    this.key = `downhill.best.${road}`; this.at = at;
    try {
      const v = JSON.parse(at?.getItem(this.key) ?? 'null');
      if (v && Number.isFinite(v.time) && Number.isFinite(v.score) && Array.isArray(v.splits)) this.best = v;
      const g = JSON.parse(at?.getItem(this.ghostKey) ?? 'null');
      if (this.best && g?.fields === LAYOUT && g.run?.frames?.length > 1 && g.run.modes?.length === g.run.frames.length && g.run.hz > 0) this.ghost = g.run;
    } catch { /* damaged or blocked: start afresh */ }
  }
  private get ghostKey(): string { return this.key.replace('.best.', '.ghost.'); }
  /** Best time and best score are kept apart; splits belong to the best time. */
  offer(r: RunResult, run: ReplayData | null = null): Verdict {
    const before = this.best, newTime = !before || r.time < before.time, newScore = !before || r.score > before.score;
    this.best = { time: newTime ? r.time : before!.time, score: newScore ? r.score : before!.score, splits: newTime ? [...r.splits] : before!.splits };
    if (newTime) { this.ghost = run; try { this.at?.setItem(this.ghostKey, run ? JSON.stringify({ fields: LAYOUT, run }) : 'null'); } catch { /* kept until the page closes */ } }
    try { this.at?.setItem(this.key, JSON.stringify(this.best)); } catch { /* not saved */ }
    return { newTime, newScore, before };
  }
}

export const clock = (t: number) => `${Math.floor(t / 60)}:${(Math.floor(t * 100) / 100 % 60).toFixed(2).padStart(5, '0')}`;
export const gap = (d: number) => `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
