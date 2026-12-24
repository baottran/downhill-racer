// A quiet dusk pad in D minor. Notes are drawn at random from slowly drifting chords, so it never repeats.
import type { RideState } from '../core/types.ts';
import { clamp, lerp, rng } from '../core/noise.ts';
import { Par, Voice, type Hit, type Kit } from './kit.ts';
import { pace } from './layers.ts';

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
// Pitch classes, root first: Dm9, Bbmaj7, Fmaj9, Gm7, C sus. All within D natural minor.
const CHORDS = [[2, 5, 9, 0, 4], [10, 2, 5, 9], [5, 9, 0, 4, 7], [7, 10, 2, 5], [0, 7, 2, 5]];
const NEXT = [[1, 2, 3], [2, 4, 0], [0, 3, 1], [0, 1, 4], [0, 2]];
const BEAT = 60 / 52;
const PULSE: Hit = { tone: 1, noise: 0.05, from: 180, q: 0.8, attack: 0.09, hold: 0.05, decay: 0.32 };
const PLUCK: Hit = { tone: 1, attack: 0.03, decay: 0.45 };

export class Music {
  private kit: Kit;
  private rand = rng(1905);
  private chord = 0;
  private chordLeft = 18;
  private beat = 0;
  private pads: { gain: Par; a: OscillatorNode; b: OscillatorNode; left: number; fading: boolean; low: number; note: number }[];
  private pulse: Voice; private plucks: Voice[];
  private level: Par; private tone: Par; private echo: GainNode;
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    const all = kit.gain(0.18, out), tone = kit.filter('lowpass', 500, 0.4, all); this.level = new Par(all.gain); this.tone = new Par(tone.frequency);
    this.pads = [45, 52, 57, 64].map((low, i) => {
      const gain = kit.gain(0, kit.pan([-0.35, 0.4, -0.1, 0.2][i], tone)), note = this.pick(low);
      return { gain: new Par(gain.gain), a: kit.osc('triangle', hz(note), gain, -5), b: kit.osc('sawtooth', hz(note), kit.gain(0.22, gain), 6), left: 0.2 + i * 2.6, fading: true, low, note };
    });
    const src = kit.loop('brown', 1, 3);
    this.pulse = new Voice(kit, src, all);
    this.echo = kit.gain(1, all);
    const delay = kit.keep(new DelayNode(kit.ctx, { delayTime: BEAT * 0.75, maxDelayTime: 2 })), dull = kit.filter('lowpass', 1400, 0.4, delay), back = kit.gain(0.42, dull);
    delay.connect(back); delay.connect(this.echo);
    this.plucks = [0, 1].map(() => { const v = kit.gain(1, dull); v.connect(all); return new Voice(kit, src, v); });
  }
  private pick(low: number, not = -1): number {
    const c = CHORDS[this.chord], notes: number[] = [];
    for (let m = low; m < low + 12; m++) if (c.includes(m % 12) && m !== not) notes.push(m);
    return notes[Math.floor(this.rand() * notes.length)];
  }
  update(dt: number, r: RideState): void {
    const t = this.kit.ctx.currentTime, u = pace(r.speed), riding = r.mode === 'riding';
    const swell = clamp(0.62 * (r.multiplier - 1) / 4 + (riding ? 0.38 * u : 0), 0, 1);
    this.level.to(lerp(0.12, 0.34, swell), t, 1.2); this.tone.to(lerp(380, 1500, swell), t, 1.2);
    this.chordLeft -= dt;
    if (this.chordLeft < 0) { const n = NEXT[this.chord]; this.chord = n[Math.floor(this.rand() * n.length)]; this.chordLeft = BEAT * 4 * (4 + Math.floor(this.rand() * 4)); }
    for (const p of this.pads) {
      p.left -= dt;
      if (p.left > 0) continue;
      if (p.fading) { // silent by now, so the pitch can change
        p.note = this.pick(p.low, p.note); p.a.frequency.setTargetAtTime(hz(p.note), t, 0.01); p.b.frequency.setTargetAtTime(hz(p.note), t, 0.01);
        p.gain.to(0.12 + 0.05 * this.rand(), t + 0.05, 1.6); p.fading = false; p.left = 8 + 9 * this.rand();
      } else { p.gain.to(0, t, 0.75); p.fading = true; p.left = 3.8; }
    }
    this.beat += dt / BEAT;
    if (this.beat < 1) return;
    this.beat %= 1;
    if (this.rand() < 0.88) this.pulse.play(t, PULSE, 0.13 + 0.2 * swell, 0, hz(36 + ((CHORDS[this.chord][0] + 12) % 12)) / 200);
    if (this.rand() < 0.08 + 0.4 * swell) this.plucks[this.rand() < 0.5 ? 0 : 1].play(t + (this.rand() < 0.4 ? BEAT / 2 : 0), PLUCK, 0.05 + 0.06 * swell, this.rand() - 0.5, hz(this.pick(69)) / 200);
  }
  /** Cuts the echo tail and pending notes. The pad itself carries on. */
  reset(t: number): void {
    this.pulse.stop(t); for (const v of this.plucks) v.stop(t);
    const g = this.echo.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t, 0.02); g.setTargetAtTime(1, t + 6, 0.5);
  }
}
