// The whole sound of the game as one graph. The live game and the offline check both build exactly this.
import type { EdgeType, FrameInfo, GameEvent, ResetReason, RideState, RoadQuery } from '../core/types.ts';
import { clamp, rng, smoothstep } from '../core/noise.ts';
import { track } from '../core/track.ts';
import { BOUT, ShowClock } from '../core/show.ts';
import type { Noises } from './buffers.ts';
import { Kit, Par, Pool, type Hit } from './kit.ts';
import { Scrape, Slide, Wheels, Wind, Wobble, pace, type Around, type Rub } from './layers.ts';
import { Music } from './music.ts';
import { BLOCK, COLUMN, Cursor, POST, listCracks, listPassing, wallTable, type Passing } from './roadside.ts';

export interface Volumes { master: number; effects: number; music: number }
export type LayerName = 'wind' | 'wheels' | 'passing' | 'slide' | 'wobble' | 'scrape' | 'hits';

const LOOK = 0.16;      // seconds of road scheduled ahead, so timing does not depend on frame rate
const WHEELBASE = 0.72; // front and rear wheels each cross a crack
const RUB: Record<EdgeType, Rub> = { rail: 'metal', rock: 'rock', blocks: 'rock', snow: 'snow', verge: 'gravel', drop: 'gravel' };

const CRACK: Hit = { noise: 1.1, from: 620, to: 380, q: 1.1, tone: 0.4, pitch: 150, pitchTo: 80, attack: 0.004, decay: 0.013 };
const WHOOSH: { [kind: number]: Hit } = {
  [POST]: { noise: 1, from: 1150, to: 560, q: 1.1, attack: 0.03, decay: 0.03 },
  [COLUMN]: { noise: 1.5, from: 480, to: 220, q: 0.7, attack: 0.03, decay: 0.03 },
  [BLOCK]: { noise: 1.5, from: 620, to: 300, q: 0.8, attack: 0.03, decay: 0.03 },
};
const MARKER_WHOOSH: Hit = { noise: 1.2, from: 1700, to: 820, q: 1.3, attack: 0.03, decay: 0.03 };
const PUSH: Hit = { noise: 0.75, from: 1100, to: 520, q: 0.8, attack: 0.05, hold: 0.05, decay: 0.06 };
const STEP: Hit = { noise: 0.4, from: 260, q: 0.9, tone: 0.3, pitch: 110, pitchTo: 60, attack: 0.006, decay: 0.035 };
const BITE: Hit = { noise: 0.8, from: 1500, to: 700, q: 1.4, tone: 0.16, pitch: 1050, pitchTo: 640, attack: 0.008, hold: 0.02, decay: 0.05 };
const HOOK: Hit = { noise: 0.5, from: 800, to: 320, q: 1.2, tone: 0.2, pitch: 620, pitchTo: 210, attack: 0.006, decay: 0.06 };
const CLACK: Hit = { noise: 1.6, from: 900, to: 700, q: 4, tone: 0.2, pitch: 330, pitchTo: 240, attack: 0.004, decay: 0.04 };
const THUD: Hit = { noise: 1.1, from: 300, to: 130, q: 0.6, tone: 0.75, pitch: 120, pitchTo: 48, attack: 0.005, decay: 0.09 };
const CRUNCH: Hit = { noise: 1.1, from: 1100, to: 400, q: 0.5, attack: 0.006, hold: 0.03, decay: 0.08 };
const WHUMP: Hit = { noise: 1.0, from: 520, to: 200, q: 0.5, tone: 0.35, pitch: 90, pitchTo: 45, attack: 0.02, decay: 0.12 };
const CLANG: Hit[] = [388, 1046, 1693].map((pitch, i) => ({ tone: 0.2 / (i + 1), pitch, pitchTo: pitch * 0.99, noise: 0.5 / (i + 1), from: pitch, q: 9, attack: 0.004, decay: 0.26 / (i + 1) }));
const NEAR: Hit = { noise: 1.7, from: 1900, to: 520, q: 1.5, attack: 0.05, decay: 0.075 };
const RISE: Hit = { noise: 0.5, from: 300, to: 1100, q: 1.2, tone: 0.07, pitch: 293.66, attack: 0.35, decay: 0.2 };
const SURGE: Hit = { noise: 1.5, from: 180, to: 820, q: 0.6, tone: 0.3, pitch: 52, pitchTo: 96, attack: 0.09, hold: 0.12, decay: 0.42 };
const BELL: Hit = { tone: 0.12, pitch: 587.33, attack: 0.02, decay: 0.45 };
/** A firework a few hundred metres off: a deep thump, then a crackle. */
const BOOM: Hit = { noise: 1.3, from: 240, to: 70, q: 0.5, tone: 0.55, pitch: 74, pitchTo: 34, attack: 0.008, hold: 0.05, decay: 0.34 };
const CRACKLE: Hit = { noise: 0.5, from: 2600, to: 1500, q: 0.8, attack: 0.12, hold: 0.25, decay: 0.3 };
const TUMBLE = [0.16, 0.34, 0.5, 0.7, 0.86, 1.05]; // seconds into the crash

export class SoundGraph {
  /** Volume of each part, for solo and mute while testing. */
  readonly layers = {} as Record<LayerName, GainNode>;
  readonly kit: Kit;
  private wind: Wind; private wheels: Wheels; private slide: Slide; private wobble: Wobble; private scrape: Scrape; private music: Music;
  private hits: Pool; private whooshes: Pool; private clicks: Pool;
  private fx: Par; private tune: Par; private muffle: Par; private master: Par; private bed: Par;
  private duck: GainNode; private musicDuck: GainNode; private dip: GainNode; private fade: GainNode;
  private volumes: Volumes = { master: 0.8, effects: 1, music: 0.6 };
  private around: Around = { shelterL: 0, shelterR: 0, echoL: 0, echoR: 0, clearL: 9, clearR: 9, rolling: 0, moving: 0, gravel: 0 };
  private walls: ReturnType<typeof wallTable>[] | null;
  private passing: Passing | null; private passed: Cursor | null;
  private cracks: Float32Array; private cracked: Cursor;
  private rand = rng(42);
  private shows: ShowClock | null; private lastBout = 0;
  private paused = false;
  private lastS = NaN; private lastCrash = 0;
  private lastBite = -9; private lastRespawn = -9; private lastRub = -9;
  private rub: Rub | null = null; private rubForce = 0; private rubSide = 0;

  constructor(ctx: BaseAudioContext, noises: Noises, road?: RoadQuery) {
    const kit = this.kit = new Kit(ctx, noises);
    // Last in the chain: a curve that is straight up to 0.7 and can never pass 0.94.
    const bend = (x: number) => { const a = Math.abs(x); return Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.24 * Math.tanh((a - 0.7) / 0.24)); };
    const safety = kit.keep(new WaveShaperNode(ctx, { curve: Float32Array.from({ length: 2049 }, (_, i) => bend((i - 1024) / 1024)) }), ctx.destination);
    // The browser's compressor adds make-up gain of its own; the trim takes it back out.
    const trim = kit.gain(0.75, safety);
    const limiter = kit.keep(new DynamicsCompressorNode(ctx, { threshold: -6, knee: 4, ratio: 18, attack: 0.002, release: 0.14 }), trim);
    this.fade = kit.gain(0, limiter); this.fade.gain.setTargetAtTime(1, ctx.currentTime, 0.15);
    const master = kit.gain(0, this.fade), muffle = kit.filter('lowpass', 19000, 0.3, master);
    this.master = new Par(master.gain); this.muffle = new Par(muffle.frequency);
    const tune = kit.gain(0, muffle), fx = kit.gain(0, muffle); this.tune = new Par(tune.gain); this.fx = new Par(fx.gain);
    // The ear tires first around 3 kHz, so that range is held back for every effect.
    const soften = kit.filter('peaking', 3200, 0.8, fx, -6);
    this.dip = kit.gain(1, soften); this.duck = kit.gain(1, this.dip);
    const bed = kit.gain(1, this.duck); this.bed = new Par(bed.gain); // wind, wheels and roadside step back a little for the cues
    this.musicDuck = kit.gain(1, tune);
    // The bed sits well under the limiter, so cues have room to rise above it.
    const layer = (name: LayerName, level: number, out: AudioNode = this.duck) => (this.layers[name] = kit.gain(level, out));
    this.wind = new Wind(kit, layer('wind', 0.5, bed)); this.wheels = new Wheels(kit, layer('wheels', 0.2, bed));
    this.slide = new Slide(kit, layer('slide', 0.34)); this.wobble = new Wobble(kit, layer('wobble', 0.85)); this.scrape = new Scrape(kit, layer('scrape', 0.8));
    this.hits = new Pool(kit, 10, layer('hits', 0.85, this.dip));
    this.whooshes = new Pool(kit, 12, layer('passing', 0.2, bed)); this.clicks = new Pool(kit, 5, this.layers.wheels);
    this.music = new Music(kit, this.musicDuck); this.shows = road ? new ShowClock(road.finish, !!road.span) : null;
    this.passing = road ? listPassing(road) : null; this.passed = this.passing && new Cursor(this.passing.at);
    this.cracks = listCracks(road?.length ?? 6100); this.cracked = new Cursor(this.cracks);
    this.walls = road ? [wallTable(road, -1), wallTable(road, 1)] : null;
    this.setVolumes(this.volumes);
  }

  setVolumes(v: Volumes): void {
    this.volumes = v; this.applyVolumes();
  }
  private applyVolumes(): void {
    const t = this.kit.ctx.currentTime, v = this.volumes, sq = (x: number) => clamp(x, 0, 1) ** 1.5;
    this.master.to(sq(v.master) * 1.4, t, 0.03);
    this.fx.to(this.paused ? 0 : sq(v.effects), t, 0.04);
    this.tune.to(sq(v.music) * (this.paused ? 0.3 : 1), t, this.paused ? 0.1 : 0.2);
    this.muffle.to(this.paused ? 420 : 19000, t, 0.06);
  }

  /** Fades everything out or in, for a hidden tab. */
  setAudible(on: boolean): void { const g = this.fade.gain, t = this.kit.ctx.currentTime; g.cancelScheduledValues(t); g.setTargetAtTime(on ? 1 : 0, t, on ? 0.1 : 0.02); }

  update(f: FrameInfo): void {
    if (f.paused !== this.paused) { this.paused = f.paused; this.applyVolumes(); }
    if (f.paused) return;
    const r = f.ride, t = this.kit.ctx.currentTime;
    if (!(Math.abs(r.s - this.lastS) < 20)) this.seek(r.s);
    this.lastS = r.s;
    for (const e of f.events) this.event(e, r, t);
    this.look(r);
    const slide = this.slide.update(r, this.around), wobble = this.wobble.update(r, this.around), cue = Math.max(slide, wobble);
    this.wind.update(r, this.around, 1 - 0.5 * cue); this.wheels.update(r, this.around); this.bed.to(1 - 0.25 * cue, t);
    if (t - this.lastRub > 0.07) this.rub = null;
    this.scrape.update(this.rub, this.rubForce, this.rubSide, r.speed, this.around.gravel);
    if (r.mode === 'riding' && r.speed > 1) this.pass(r, t);
    this.tumble(r, t); this.fireworks(r, f.dt, t); this.bout(r, f.time, t);
    this.music.update(f.dt, r);
  }

  private look(r: RideState): void {
    const a = this.around, dt = 0.2, riding = r.mode === 'riding' ? 1 : 0;
    a.rolling = riding; a.moving += ((r.mode === 'riding' || r.mode === 'crashed' ? 1 : 0) - a.moving) * dt;
    a.clearL = r.clearLeft; a.clearR = r.clearRight;
    if (this.walls) {
      const i = Math.round(clamp(r.s, 0, this.walls[0].shelter.length - 1)), [L, R] = this.walls;
      const close = (c: number) => 1 - smoothstep(3, 9.5, c);
      a.shelterL = L.shelter[i] * close(r.clearLeft); a.shelterR = R.shelter[i] * close(r.clearRight); a.echoL = L.echo[i]; a.echoR = R.echo[i];
    }
    a.gravel = riding * smoothstep(3.55, 3.9, Math.abs(r.d)); // wheels off the asphalt
  }

  /** Cracks and roadside objects, timed by when the rider will reach them. */
  private pass(r: RideState, t: number): void {
    const v = r.speed, u = pace(v), ahead = r.s + v * LOOK;
    for (let i; (i = this.cracked.next(ahead)) >= 0;) {
      const at = t + (this.cracks[i] - r.s) / v; if (at < t - 0.05) continue;
      const size = 0.35 + 0.65 * this.rand() ** 2, level = 0.34 * size * u ** 0.6, tone = 0.85 + 0.4 * this.rand();
      this.clicks.play(Math.max(t, at), CRACK, level, -0.06, tone); this.clicks.play(Math.max(t, at) + WHEELBASE / v, CRACK, level * 0.8, 0.06, tone * 0.93);
    }
    const p = this.passing; if (!p) return;
    for (let i; (i = this.passed!.next(ahead)) >= 0;) {
      const at = t + (p.at[i] - r.s) / v; if (at < t - 0.03) continue;
      const side = p.side[i], gap = Math.max(0.35, p.offset[i] - side * r.d), h = WHOOSH[p.kind[i]] ?? MARKER_WHOOSH;
      // Closer and faster means shorter, brighter and louder.
      h.attack = clamp(0.5 * gap / v, 0.014, 0.1); h.decay = h.attack * 0.55;
      this.whooshes.play(Math.max(t, at - h.attack), h, 0.8 * u ** 1.6 * Math.min(1.7, 3.4 / (gap + 0.8)), side * 0.88, 0.7 + 0.4 * u + 0.12 * this.rand());
    }
  }

  private event(e: GameEvent, r: RideState, t: number): void {
    const u = pace(r.speed);
    switch (e.type) {
      case 'push': this.hits.play(t, PUSH, 0.6, 0.15, 0.92 + 0.16 * this.rand()); this.hits.play(t, STEP, 0.7, 0.15); break;
      case 'slideStart':
        if (t - this.lastBite > 0.3) this.hits.play(t, BITE, 0.35 + 0.4 * u, 0, 0.9 + 0.25 * u);
        this.lastBite = t; break;
      case 'slideEnd':
        if (t - this.lastBite > 0.12) this.hits.play(t, HOOK, 0.3 + 0.35 * u, 0, 0.9 + 0.3 * clamp(e.quality, 0, 1));
        this.lastBite = t; break;
      case 'scrape': this.rub = RUB[e.edge]; this.rubForce = e.force; this.rubSide = e.side; this.lastRub = t; break;
      case 'impact': this.impact(e.edge, 0.45 + 0.55 * clamp(e.force, 0, 1), e.side * 0.5, t); break;
      case 'bump': this.hits.play(t, THUD, 0.25 + 0.6 * e.force, e.side * 0.4); this.hits.play(t, CLACK, 0.3 + 0.4 * e.force, e.side * 0.5, 0.8); break;
      case 'nearMiss': this.hits.play(t, NEAR, 0.4 + 0.4 * u, e.side * 0.9, 1.15 - 0.4 * clamp(e.clearance, 0, 1)); break;
      case 'boost':
        if (e.phase === 3) { this.hits.play(t, SURGE, 1, 0, 0.7); this.hits.play(t + 0.08, SURGE, 0.6, 0, 1.5); this.hits.play(t + 0.1, BELL, 0.6, 0, 0.5); break; }
        this.hits.play(t, SURGE, e.phase === 1 ? 0.55 + 0.35 * e.power : 0.4, 0, e.phase === 1 ? 1 : 0.8); break;
      case 'wobbleWarning': this.hits.play(t, CLACK, 0.8, -0.2); this.hits.play(t + 0.07, CLACK, 0.8, 0.2, 1.12); break;
      case 'crash':
        this.impact(e.cause === 'edge' ? 'rock' : 'drop', e.cause === 'drop' ? 0.4 : 1, 0, t);
        this.dim(this.duck.gain, 0.4, 0.9, t); this.dim(this.musicDuck.gain, 0.45, 1.4, t); break;
      case 'respawn': this.respawn(t); break;
      case 'section': this.hits.play(t, BELL, 1, -0.25); this.hits.play(t + 0.19, BELL, 0.8, 0.25, 1.4983); break;
      case 'finish': [0.5, 0.7492, 1, 1.1892, 1.4983, 2].forEach((k, i) => this.hits.play(t + i * 0.17, BELL, 1.15, (i % 2 ? 0.3 : -0.3), k)); break;
    }
  }
  private impact(edge: EdgeType, force: number, pan: number, t: number): void {
    if (edge === 'snow') { this.hits.play(t, WHUMP, force, pan); return; }
    this.hits.play(t, THUD, force * 0.8, pan * 0.5);
    if (edge === 'rail') for (const h of CLANG) this.hits.play(t, h, force, pan, 0.96 + 0.08 * this.rand());
    else this.hits.play(t, CRUNCH, force * 0.7, pan);
  }
  /** Body and board hitting the road, placed by crash time so a pause holds them too. */
  private tumble(r: RideState, t: number): void {
    const c = r.mode === 'crashed' ? r.crashTime : 0;
    if (c > this.lastCrash) for (let i = 0; i < TUMBLE.length; i++) if (TUMBLE[i] > this.lastCrash && TUMBLE[i] <= c) {
      const k = (1 - i / 8) * 0.6, pan = (this.rand() - 0.5) * 0.7;
      this.hits.play(t, i % 2 ? CLACK : THUD, k, pan, 0.85 + 0.3 * this.rand()); this.hits.play(t, CRUNCH, k * 0.45, -pan, 0.8);
    }
    this.lastCrash = c;
  }
  /** The giants on the pass: far-off thunder with each blow, a long rumble with the breath. Louder at the overlook. */
  private bout(r: RideState, now: number, t: number): void {
    if (track.id !== 'pass') return; const at = now % BOUT.every, was = this.lastBout; this.lastBout = at; if (at < was || at - was > 0.5 || r.mode === 'finished') return;
    const near = smoothstep(1800, 3600, r.s) * (1 - 0.65 * smoothstep(4300, 5600, r.s)); if (near < 0.05) return; const due = (x: number) => was < x && at >= x;
    BOUT.hits.forEach((h, i) => { if (due(h + 0.35)) { this.hits.play(t, BOOM, near * 0.85, 0.35, i ? 0.72 : 0.6); this.hits.play(t + 0.16, BOOM, near * 0.4, 0.2, 0.5); } });
    for (let q = BOUT.beam[0]; q < BOUT.beam[1]; q += 0.32) if (due(q)) this.hits.play(t, BOOM, near * 0.24, 0.35, 0.5 + 0.1 * this.rand());
  }
  private fireworks(r: RideState, dt: number, t: number): void {
    this.shows?.step(r, this.paused ? 0 : dt, -0.3, (b, ending) => { // sound arrives late, though sooner than it really would
      const pan = clamp(b.right / 260, -0.8, 0.8), k = clamp(b.size / 70, 0.5, 1) * (!ending ? 0.5 : this.shows!.since > 10 ? 0.45 : 0.75);
      this.hits.play(t, BOOM, k, pan, 0.8 + 0.4 * this.rand()); if (b.kind === 2) this.hits.play(t + 0.25, CRACKLE, k * 0.4, pan, 0.9 + 0.3 * this.rand());
    });
  }
  private respawn(t: number): void {
    if (t - this.lastRespawn < 0.5) return; // told twice: by the event and by reset()
    this.lastRespawn = t; this.hits.play(t + 0.06, RISE, 0.7);
  }
  private dim(p: AudioParam, to: number, seconds: number, t: number): void { p.cancelScheduledValues(t); p.setTargetAtTime(to, t, 0.02); p.setTargetAtTime(1, t + seconds, 0.35); }
  private seek(s: number): void { this.cracked.seek(s); this.passed?.seek(s); this.lastS = s; }

  /** The rider has jumped: cut every tail, then let the new place fade in. */
  reset(reason: ResetReason, r: RideState): void {
    const t = this.kit.ctx.currentTime;
    this.hits.stop(t); this.whooshes.stop(t); this.clicks.stop(t);
    const d = this.dip.gain; d.cancelScheduledValues(t); d.setTargetAtTime(0, t, 0.008); d.setTargetAtTime(1, t + 0.05, 0.04);
    for (const g of [this.duck.gain, this.musicDuck.gain]) { g.cancelScheduledValues(t); g.setTargetAtTime(1, t + 0.04, 0.05); }
    this.rub = null; this.lastRub = this.lastBite = -9; this.lastCrash = 0; this.around.moving = 0;
    this.scrape.update(null, 0, 0, 0, 0);
    this.seek(r.s);
    if (reason === 'respawn') this.respawn(t); else this.music.reset(t);
  }
  dispose(): void { this.kit.dispose(); }
}
