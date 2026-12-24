export interface SettingsValues {
  blur: number; shake: number; roll: number; fov: number; // 0-1.5, 1 = as designed
  master: number; effects: number; music: number;         // 0-1
  resolution: number;                                     // scene scale, 0.5-1
  ghost: number;                                          // 1 = race your best run
}
export const DEFAULTS: SettingsValues = { blur: 1, shake: 1, roll: 1, fov: 1, master: 0.8, effects: 1, music: 0.6, resolution: 0.7, ghost: 1 };
export const COMFORT: Partial<SettingsValues> = { blur: 0.35, shake: 0, roll: 0.25, fov: 0.3 };
const KEY = 'downhill.settings';

export class Settings {
  values: SettingsValues = { ...DEFAULTS };
  private listeners = new Set<(v: SettingsValues) => void>();
  constructor() {
    if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) Object.assign(this.values, COMFORT);
    try { Object.assign(this.values, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* storage blocked: use defaults */ }
  }
  set(patch: Partial<SettingsValues>): void {
    Object.assign(this.values, patch);
    try { localStorage.setItem(KEY, JSON.stringify(this.values)); } catch { /* not saved */ }
    for (const l of this.listeners) l(this.values);
  }
  /** Calls back now and on every change. Returns a function that unsubscribes. */
  watch(l: (v: SettingsValues) => void): () => void { this.listeners.add(l); l(this.values); return () => this.listeners.delete(l); }
}
