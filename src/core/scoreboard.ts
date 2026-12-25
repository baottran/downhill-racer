// Best times for one racer on one track: the ten fastest runs, and the fastest time through each area, with when they happened.
import type { Best } from './run-log.ts';

/** at: when it happened, in milliseconds since 1970. 0 for times set before dates were kept. */
export interface RunEntry { time: number; score: number; at: number }
export interface AreaEntry { time: number; at: number }
export interface BoardData { runs: RunEntry[]; areas: (AreaEntry | null)[] }
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
const LENGTH = 10;
const good = (v: any): boolean => !!v && Number.isFinite(v.time) && v.time > 0 && Number.isFinite(v.at);

export class Scoreboard {
  data: BoardData = { runs: [], areas: [] };
  private key: string; private bestKey: string; private at: Store | null;
  constructor(key: string, at: Store | null = store()) { this.key = `downhill.board.${key}`; this.bestKey = `downhill.best.${key}`; this.at = at; this.refresh(); }
  private read(key: string): any { try { return JSON.parse(this.at?.getItem(key) ?? 'null'); } catch { return null; } } // damaged or blocked: as if empty

  /** Takes in what is stored: another tab may have added to it. */
  refresh(): BoardData {
    const v = this.read(this.key);
    if (Array.isArray(v?.runs)) for (const r of v.runs) if (good(r) && Number.isFinite(r.score)) this.addRun({ time: r.time, score: r.score, at: r.at });
    if (Array.isArray(v?.areas)) v.areas.forEach((a: any, i: number) => { if (good(a)) this.addArea(i, { time: a.time, at: a.at }); });
    // The best run from before there was a scoreboard. Its date was never kept, nor whether its best score came from the same run.
    const old = this.read(this.bestKey) as Best | null;
    if (!v && old && Number.isFinite(old.time) && old.time > 0 && Number.isFinite(old.score) && Array.isArray(old.splits)) {
      this.addRun({ time: old.time, score: old.score, at: 0 }); old.splits.forEach((t, i) => { const e = { time: t - (i ? old.splits[i - 1] : 0), at: 0 }; if (good(e)) this.addArea(i, e); });
    }
    return this.data;
  }
  private addRun(r: RunEntry): boolean {
    const { runs } = this.data; if (runs.some((q) => q.at === r.at && q.time === r.time)) return false;
    runs.push(r); runs.sort((a, b) => a.time - b.time || a.at - b.at); runs.length = Math.min(runs.length, LENGTH); return runs.includes(r);
  }
  private addArea(i: number, a: AreaEntry): boolean {
    const { areas } = this.data; while (areas.length <= i) areas.push(null);
    const was = areas[i]; if (was && was.time <= a.time) return false; areas[i] = a; return true;
  }
  private save(): void { try { this.at?.setItem(this.key, JSON.stringify(this.data)); } catch { /* kept until the page closes */ } }

  /** A finished run. True if it made the list. */
  run(time: number, score: number, at: number): boolean { this.refresh(); const made = this.addRun({ time, score, at }); if (made) this.save(); return made; }
  /** One area ridden from end to end, whether or not the run is finished. True if it is the fastest yet. */
  area(i: number, time: number, at: number): boolean { if (!(time > 0)) return false; this.refresh(); const best = this.addArea(i, { time, at }); if (best) this.save(); return best; }
}

/** "Today, 14:05", "Yesterday, 09:12", or "24 Dec 2026". */
export function when(at: number, now: number): string {
  if (!at) return 'Date not recorded';
  const d = new Date(at), day = (t: number) => { const q = new Date(t); return new Date(q.getFullYear(), q.getMonth(), q.getDate()).getTime(); }, ago = Math.round((day(now) - day(at)) / 864e5);
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (ago === 0) return `Today, ${time}`; if (ago === 1) return `Yesterday, ${time}`;
  return `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
}
