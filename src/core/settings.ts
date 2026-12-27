import { track, TRACKS, type TrackId } from './track.ts';

export interface SettingsValues {
  blur: number; shake: number; roll: number; fov: number; // 0-1.5, 1 = as designed
  master: number; effects: number; music: number;         // 0-1
  resolution: number;                                     // scene scale, 0.5-1
  quality: number;                                        // 0 low, 1 medium, 2 high
  cartoon: number;                                        // 0 realistic, 1 cartoon, 2 manga, 3 watercolor. Kept for each track: see `setup`
  tight: number; angle: number; keep: number;             // the drift, 0.5-1.5, 1 = as designed: see DriftFeel
  ghost: number;                                          // 1 = race your best run, when there is no rival: see `opponent`
  rival: number;                                          // 1 = race the other racer. Older saves have 2 or 3, which count the same
  vehicle: number;                                        // 0 longboard, 1 the 86. Kept for each track
  track: number;                                          // place in TRACK_IDS: 0 fjord, 1 Golden Gate, 2 Tokyo Pass. Read by track.ts while the page loads
}
export const DEFAULTS: SettingsValues = { blur: 1, shake: 1, roll: 1, fov: 1, master: 0.8, effects: 1, music: 0.6, resolution: 0.7, quality: 1, cartoon: 1, tight: 1, angle: 1, keep: 1, ghost: 0, rival: 1, vehicle: 0, track: 2 };
/** How drifting feels, set by the player. tight: how sharply it turns. angle: how far sideways it hangs. keep: how much speed a hard drift holds on to. */
export type DriftFeel = Pick<SettingsValues, 'tight' | 'angle' | 'keep'>;
/** Copies the player's choice into `out`, which the physics reads every step. Anything odd in storage counts as 1. */
export const driftFeel = (v: DriftFeel, out: DriftFeel = { tight: 1, angle: 1, keep: 1 }): DriftFeel => {
  for (const k of ['tight', 'angle', 'keep'] as const) out[k] = Number.isFinite(v[k]) ? Math.max(0.5, Math.min(1.5, v[k])) : 1;
  return out;
};
/** What each graphics level means. Picking one also sets the sharpness slider, which can then be moved on its own. width: most pixels drawn across. */
export const QUALITY = [
  { name: 'Low', resolution: 0.55, shade: 0.35, air: 0.4, mirror: 0, shadow: 512, plants: 0.35, width: 1920 },
  { name: 'Medium', resolution: 0.7, shade: 0.5, air: 0.5, mirror: 0.28, shadow: 1024, plants: 1, width: 2560 },
  { name: 'High', resolution: 0.8, shade: 0.6, air: 0.6, mirror: 0.42, shadow: 2048, plants: 1, width: 2560 },
] as const;
export const quality = (v: SettingsValues) => QUALITY[Math.max(0, Math.min(2, Math.round(v.quality)))] ?? QUALITY[1];
/** Who you race: the rival or your ghost, never both. The rival comes first, as older saves have both switched on. */
export const opponent = (v: Pick<SettingsValues, 'ghost' | 'rival'>): 'rival' | 'ghost' | null => (v.rival > 0 ? 'rival' : v.ghost > 0 ? 'ghost' : null);
export const COMFORT: Partial<SettingsValues> = { blur: 0.35, shake: 0, roll: 0.25, fov: 0.3 };
const KEY = 'downhill.settings', SETUPS = 'downhill.setups';

/** The vehicle and drawing style of one track: its own defaults, with the player's changes to that track on top. */
export type Setup = Pick<SettingsValues, 'vehicle' | 'cartoon'>;
type Saved = Partial<Record<TrackId, Partial<Setup>>>;
const saved = (): Saved => { try { return JSON.parse(localStorage.getItem(SETUPS) ?? '{}') ?? {}; } catch { return {}; } };
export function setup(id: TrackId): Setup {
  const { vehicle, cartoon } = saved()[id] ?? {}, d = TRACKS[id].start;
  return { vehicle: vehicle === 0 || vehicle === 1 ? vehicle : d.vehicle, cartoon: [0, 1, 2, 3].includes(cartoon!) ? cartoon! : d.cartoon };
}
/** Only what differs from the track's defaults is stored. */
export function keepSetup(id: TrackId, change: Partial<Setup>): void {
  const now = { ...setup(id), ...change }, d = TRACKS[id].start, all = saved(), own: Partial<Setup> = {};
  for (const k of ['vehicle', 'cartoon'] as const) if (now[k] !== d[k]) own[k] = now[k];
  if (Object.keys(own).length) all[id] = own; else delete all[id];
  try { localStorage.setItem(SETUPS, JSON.stringify(all)); } catch { /* not saved */ }
}

export class Settings {
  values: SettingsValues = { ...DEFAULTS };
  private listeners = new Set<(v: SettingsValues) => void>();
  constructor() {
    if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) Object.assign(this.values, COMFORT);
    try { Object.assign(this.values, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* storage blocked: use defaults */ }
    Object.assign(this.values, setup(track.id));
  }
  set(patch: Partial<SettingsValues>): void {
    Object.assign(this.values, patch);
    const { vehicle, cartoon } = patch;
    if (vehicle !== undefined || cartoon !== undefined) keepSetup(track.id, { ...(vehicle !== undefined && { vehicle }), ...(cartoon !== undefined && { cartoon }) });
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* not saved */ }
    for (const l of this.listeners) l(this.values);
  }
  /** Calls back now and on every change. Returns a function that unsubscribes. */
  watch(l: (v: SettingsValues) => void): () => void { this.listeners.add(l); l(this.values); return () => this.listeners.delete(l); }
}
