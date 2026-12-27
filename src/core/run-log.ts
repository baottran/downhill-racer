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

/** A ghost this version can play. */
const sound = (g: any): boolean => g?.fields === LAYOUT && g.run?.frames?.length > 1 && g.run.modes?.length === g.run.frames.length && g.run.hz > 0;

export class Records {
  best: Best | null = null;
  /** The fastest recorded run, to race against. */
  ghost: ReplayData | null = null;
  private ghostTime = Infinity;
  /** The game's own ghost, for players who have not finished a run yet. Never saved. */
  private lent: { run: ReplayData; time: number } | null = null;
  private key: string;
  private at: Store | null;
  constructor(road: string, at: Store | null = store()) { this.key = `downhill.best.${road}`; this.at = at; this.refresh(); }
  /** The ghost to race: your best run, or else the game's own. */
  get rival(): { run: ReplayData; time: number; own: boolean } | null { return this.ghost ? { run: this.ghost, time: this.ghostTime, own: true } : this.lent && { ...this.lent, own: false }; }
  /** Takes the game's own ghost, as stored in public/data. */
  lend(g: any): void { if (sound(g) && g.time > 0) this.lent = { run: g.run, time: g.time }; }
  private get ghostKey(): string { return this.key.replace('.best.', '.ghost.'); }
  private read(key: string): any { try { return JSON.parse(this.at?.getItem(key) ?? 'null'); } catch { return null; } } // damaged or blocked: as if empty
  private write(key: string, v: unknown): void { try { this.at?.setItem(key, JSON.stringify(v)); } catch { /* kept until the page closes */ } }

  /** Takes in anything better from storage: another tab may have saved a faster run. Never swaps a better one for a worse one. */
  refresh(): void {
    const v = this.read(this.key);
    if (v && Number.isFinite(v.time) && Number.isFinite(v.score) && Array.isArray(v.splits)) this.merge(v);
    const g = this.read(this.ghostKey), time = g?.time ?? this.best?.time; // the first ghosts were saved without their time
    if (sound(g) && time < this.ghostTime) { this.ghost = g.run; this.ghostTime = time; }
  }
  /** Best time and best score are kept apart; splits belong to the best time. */
  private merge(r: Best): void {
    const b = this.best, faster = !b || r.time < b.time;
    this.best = { time: faster ? r.time : b.time, score: b ? Math.max(b.score, r.score) : r.score, splits: faster ? [...r.splits] : b.splits };
  }
  offer(r: RunResult, run: ReplayData | null = null): Verdict {
    this.refresh();
    const before = this.best, newTime = !before || r.time < before.time, newScore = !before || r.score > before.score;
    this.merge(r); this.write(this.key, this.best);
    // Compared with the ghost's own time, so a lost or unreadable ghost is replaced by the next run you finish.
    if (run && r.time < this.ghostTime) { this.ghost = run; this.ghostTime = r.time; this.write(this.ghostKey, { fields: LAYOUT, time: r.time, run }); }
    return { newTime, newScore, before };
  }
}

export const clock = (t: number) => `${Math.floor(t / 60)}:${(Math.floor(t * 100) / 100 % 60).toFixed(2).padStart(5, '0')}`;
export const gap = (d: number) => `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`;
