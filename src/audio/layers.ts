// The continuous sounds. Each layer builds its nodes once; update() only moves targets.
import type { RideState } from '../core/types.ts';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { Par, type Kit } from './kit.ts';

/** Speed as a share of 110 km/h. */
export const pace = (speed: number) => clamp(speed / 30.56, 0, 1.35);

/** What surrounds the rider at this instant, worked out once per frame. */
export interface Around { shelterL: number; shelterR: number; echoL: number; echoR: number; clearL: number; clearR: number; rolling: number; moving: number; gravel: number }

export class Wind {
  private kit: Kit;
  private roarF: Par; private roarG: Par; private roarB: Par;
  private bodyF: Par; private bodyQ: Par; private bodyG: Par; private bodyB: Par;
  private airF: Par; private airG: Par; private gust: Par; private pan: Par;
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    const pan = kit.pan(0, out); this.pan = new Par(pan.pan);
    const roar = kit.gain(0, pan), body = kit.gain(0, pan), air = kit.gain(0, pan);
    const roarF = kit.filter('lowpass', 200, 0.3, roar), bodyF = kit.filter('bandpass', 400, 0.6, body), airF = kit.filter('bandpass', 1500, 0.5, air);
    kit.loop('pink').connect(roarF); kit.loop('pink', 0.9, 2.2).connect(bodyF); kit.loop('white', 1, 1.1).connect(airF);
    // Gusts push the gains up and down directly, on the audio thread.
    const slow = kit.loop('slow', 0.5), roarB = kit.gain(0, roar.gain), bodyB = kit.gain(0, body.gain);
    slow.connect(roarB); slow.connect(bodyB);
    this.gust = new Par(slow.playbackRate);
    this.roarF = new Par(roarF.frequency); this.roarG = new Par(roar.gain); this.roarB = new Par(roarB.gain);
    this.bodyF = new Par(bodyF.frequency); this.bodyQ = new Par(bodyF.Q); this.bodyG = new Par(body.gain); this.bodyB = new Par(bodyB.gain);
    this.airF = new Par(airF.frequency); this.airG = new Par(air.gain);
  }
  /** `space` is 1 normally and lower when a cue needs room. */
  update(r: RideState, a: Around, space: number): void {
    const t = this.kit.ctx.currentTime, u = pace(r.speed) * (1 + 0.12 * (r.boost ?? 0) + 0.1 * (r.rush ?? 0)), k = r.tuck, shelter = Math.max(a.shelterL, a.shelterR);
    const level = u ** 1.55 * a.moving * space * (1 - 0.42 * shelter);
    const roar = 0.42 * level * lerp(1, 0.5, k) * (1 + 0.4 * r.brake), body = 0.42 * level * lerp(1, 0.8, k);
    const beat = u * lerp(0.26, 0.16, k); // slow swells, never a flutter
    this.roarF.to((170 + 780 * u) * lerp(1, 0.75, k) * (1 - 0.3 * shelter), t); this.roarG.to(roar, t); this.roarB.to(roar * beat, t);
    this.bodyF.to((300 + 480 * u) * lerp(1, 1.3, k), t); this.bodyQ.to(lerp(0.45, 0.6, k), t); // broad: a narrow band here whistles this.bodyG.to(body, t); this.bodyB.to(body * beat, t);
    this.airF.to(1300 + 1700 * u, t); this.airG.to(0.035 * level * u * lerp(1, 0.9, k), t);
    this.gust.to(0.3 + 0.35 * u, t, 0.2);
    this.pan.to(clamp(-0.22 * r.lean - 0.35 * r.yaw + 0.25 * (a.shelterL - a.shelterR), -0.5, 0.5), t, 0.12);
  }
}

export class Wheels {
  private kit: Kit;
  private a: Par; private b: Par; private humG: Par; private humF: Par;
  private rumF: Par; private rumG: Par; private grainR: Par; private grainF: Par; private grainG: Par;
  private echo: { time: Par; gain: Par }[];
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    const bus = kit.gain(1, out);
    const wave = kit.ctx.createPeriodicWave(new Float32Array(9), Float32Array.from([0, 0.5, 1, 0.45, 0.4, 0.1, 0.22, 0, 0.08]));
    const hum = kit.gain(0, bus), humF = kit.filter('lowpass', 400, 0.5, hum);
    const a = kit.osc(wave, 20, humF), b = kit.osc(wave, 20.2, humF);
    this.a = new Par(a.frequency); this.b = new Par(b.frequency); this.humG = new Par(hum.gain); this.humF = new Par(humF.frequency);
    // Uneven road pulls the pitch about a little, so the hum never sounds like a machine.
    const drift = kit.gain(14, a.detune); kit.loop('slow', 0.8, 5).connect(drift); drift.connect(b.detune);
    const rum = kit.gain(0, bus), rumF = kit.filter('lowpass', 80, 0.5, rum); kit.loop('brown').connect(rumF);
    this.rumF = new Par(rumF.frequency); this.rumG = new Par(rum.gain);
    const grain = kit.gain(0, bus), grainF = kit.filter('bandpass', 700, 0.45, grain), src = kit.loop('grain', 0.1); src.connect(grainF);
    this.grainR = new Par(src.playbackRate); this.grainF = new Par(grainF.frequency); this.grainG = new Par(grain.gain);
    // Walls: the same wheel sound, a few milliseconds late, from the wall's side.
    this.echo = [-1, 1].map((side) => {
      const gain = kit.gain(0, kit.pan(side * 0.85, out)), tone = kit.filter('highpass', 260, 0.5, gain);
      const delay = kit.keep(new DelayNode(kit.ctx, { delayTime: 0.02, maxDelayTime: 0.1 }), tone); bus.connect(delay);
      return { time: new Par(delay.delayTime), gain: new Par(gain.gain) };
    });
  }
  update(r: RideState, a: Around): void {
    const t = this.kit.ctx.currentTime, u = pace(r.speed), roll = a.rolling, load = 1 + 0.25 * Math.abs(r.lean), grip = 1 - 0.7 * r.slide;
    const spin = r.speed / (Math.PI * 0.07) * (1 + 0.015 * Math.abs(r.lean)); // 70 mm wheels
    this.a.to(spin, t); this.b.to(spin * 1.008, t);
    this.humG.to(0.006 * u ** 1.1 * roll * load * grip, t); this.humF.to(180 + 620 * u, t);
    this.rumF.to(70 + 150 * u, t); this.rumG.to(0.14 * u ** 0.9 * roll, t);
    this.grainR.to(clamp(r.speed / 20, 0.03, 2.2), t); this.grainF.to(500 + 1100 * u, t); this.grainG.to(0.16 * u ** 1.05 * roll * load, t);
    const near = (clear: number) => 1 / (1 + (Math.max(clear, 0.3) / 3.5) ** 2);
    this.echo[0].gain.to(1.7 * a.echoL * near(a.clearL), t); this.echo[1].gain.to(1.7 * a.echoR * near(a.clearR), t);
    this.echo[0].time.to(clamp(2 * a.clearL / 343, 0.002, 0.08), t, 0.12); this.echo[1].time.to(clamp(2 * a.clearR / 343, 0.002, 0.08), t, 0.12);
  }
}

export class Slide {
  private kit: Kit;
  private a: Par; private b: Par; private focus: Par; private cry: Par; private rough: Par; private roarF: Par; private roarG: Par; private pan: Par;
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    const pan = kit.pan(0, out); this.pan = new Par(pan.pan);
    // Screech: two close tones shaken by noise, so they catch and slip like urethane.
    const cry = kit.gain(0, pan), focus = kit.filter('bandpass', 900, 1.6, cry);
    const a = kit.osc('sawtooth', 700, focus), b = kit.osc('sawtooth', 712, focus);
    const rough = kit.gain(0, a.frequency); rough.connect(b.frequency);
    const shake = kit.filter('lowpass', 140, 0.5, rough); kit.loop('white', 1, 2.3).connect(shake);
    const roar = kit.gain(0, pan), roarF = kit.filter('bandpass', 500, 0.7, roar); kit.loop('pink', 1.1, 3.1).connect(roarF);
    this.a = new Par(a.frequency); this.b = new Par(b.frequency); this.focus = new Par(focus.frequency); this.cry = new Par(cry.gain); this.rough = new Par(rough.gain);
    this.roarF = new Par(roarF.frequency); this.roarG = new Par(roar.gain);
  }
  /** Returns how loud the slide is, 0-1. */
  update(r: RideState, a: Around): number {
    const t = this.kit.ctx.currentTime, u = pace(r.speed), turn = clamp(Math.abs(r.slideAngle) / 1.1, 0, 1), grip = clamp(r.grip, 0, 1.3);
    const level = clamp(r.slide, 0, 1) * smoothstep(1.5, 11, r.speed) * a.rolling;
    // Faster and shallower sings higher; near the limit it drops, roughens and gets louder.
    const f = 560 + 420 * u + 260 * (1 - turn) - 130 * smoothstep(0.7, 1.2, grip);
    this.a.to(f, t, 0.03); this.b.to(f * 1.017, t, 0.03); this.focus.to(f * 1.35, t, 0.03);
    this.cry.to(level * (0.07 + 0.05 * turn) * (0.65 + 0.45 * grip), t, 0.025); this.rough.to(level * (420 + 1100 * grip), t, 0.03);
    this.roarF.to(330 + 420 * u + 150 * grip, t, 0.04); this.roarG.to(level * (0.65 + 0.7 * turn) * (0.55 + 0.45 * u), t, 0.03);
    this.pan.to(clamp(r.slideAngle * 0.12, -0.2, 0.2), t);
    return level;
  }
}

export class Wobble {
  private kit: Kit;
  private rateA: Par; private rateB: Par; private wood: Par; private metal: Par; private bright: Par;
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    // A pulse train opens and shuts the gate on ringing noise: trucks knocking against their seats.
    const n = 8, wave = kit.ctx.createPeriodicWave(Float32Array.from({ length: n }, (_, i) => (i ? 1 - i / n : 0)), new Float32Array(n));
    const curve = Float32Array.from({ length: 257 }, (_, i) => Math.max(0, (i - 128) / 128) ** 0.5);
    const wood = kit.gain(0, out), metal = kit.gain(0, out);
    this.wood = new Par(wood.gain); this.metal = new Par(metal.gain);
    const src = kit.loop('white', 1, 0.7);
    const bright: BiquadFilterNode[] = [];
    const rates = [-0.3, 0.3].map((side) => {
      const gate = (to: AudioNode) => kit.gain(0, kit.pan(side, to));
      const low = gate(wood), high = gate(metal);
      src.connect(kit.filter('bandpass', side < 0 ? 430 : 510, 5, low)); src.connect(kit.filter('bandpass', side < 0 ? 890 : 1010, 7, low));
      // A struck note under the noise gives each knock a pitch, which carries through wind far better than noise alone.
      kit.osc('triangle', side < 0 ? 415 : 498, kit.gain(0.12, low)); kit.osc('triangle', side < 0 ? 905 : 1010, kit.gain(0.05, low)); kit.osc('triangle', side < 0 ? 1430 : 1590, kit.gain(0.035, high));
      const f = kit.filter('bandpass', 1500, 6, high); src.connect(f); bright.push(f);
      const shape = kit.keep(new WaveShaperNode(kit.ctx, { curve }), low.gain); shape.connect(high.gain);
      return new Par(kit.osc(wave, 6, shape).frequency);
    });
    [this.rateA, this.rateB] = rates;
    const lift = kit.keep(new ConstantSourceNode(kit.ctx, { offset: 0 })); lift.connect(bright[0].frequency); lift.connect(bright[1].frequency); lift.start();
    this.bright = new Par(lift.offset);
  }
  /** Returns how urgent the rattle is, 0-1. */
  update(r: RideState, a: Around): number {
    const t = this.kit.ctx.currentTime, w = clamp(r.wobble, 0, 1), on = smoothstep(0.12, 0.23, w) * a.rolling;
    const rate = 5.5 + 12 * w ** 1.3;
    this.rateA.to(rate, t, 0.08); this.rateB.to(rate * lerp(0.83, 1, smoothstep(0.4, 0.95, w)), t, 0.08); // the trucks fall into step near the end
    this.wood.to(on * (0.95 + 1.1 * w), t); this.metal.to(on * 1.8 * smoothstep(0.45, 1, w), t); this.bright.to(500 * w * w, t);
    return on * w;
  }
}

export type Rub = 'metal' | 'rock' | 'snow' | 'gravel';
export class Scrape {
  private kit: Kit;
  private gains: Record<Rub, Par>; private pan: Par; private gritty: Par; private packed: Par;
  constructor(kit: Kit, out: AudioNode) {
    this.kit = kit;
    const pan = kit.pan(0, out), make = () => kit.gain(0, pan); this.pan = new Par(pan.pan);
    const metal = make(), rock = make(), snow = make(), gravel = make();
    const white = kit.loop('white', 1, 2.7), grit = kit.loop('grain', 1, 1.9), stones = kit.loop('grain', 0.45, 0.6);
    // Uneven spacing makes it ring like a long steel beam instead of a bell.
    for (const [f, q, g] of [[430, 14, 1], [1130, 22, 1], [1790, 26, 0.7], [5600, 5, 0.12]]) grit.connect(kit.filter('bandpass', f, q, kit.gain(g * 3, metal)));
    white.connect(kit.filter('bandpass', 1300, 0.6, kit.gain(0.25, metal)));
    stones.connect(kit.filter('lowpass', 1300, 0.4, rock)); stones.connect(kit.filter('bandpass', 240, 1.2, kit.gain(1.6, rock)));
    white.connect(kit.filter('bandpass', 750, 0.4, snow));
    grit.connect(kit.filter('bandpass', 1000, 0.4, gravel));
    this.gains = { metal: new Par(metal.gain), rock: new Par(rock.gain), snow: new Par(snow.gain), gravel: new Par(gravel.gain) };
    this.gritty = new Par(grit.playbackRate); this.packed = new Par(stones.playbackRate);
  }
  update(kind: Rub | null, force: number, side: number, speed: number, gravel: number): void {
    const t = this.kit.ctx.currentTime, u = pace(speed), level = kind ? (0.35 + 0.65 * clamp(force, 0, 1)) * (0.25 + 0.75 * u) : 0;
    this.gains.metal.to(kind === 'metal' ? level * 0.5 : 0, t, 0.02); this.gains.rock.to(kind === 'rock' ? level * 0.55 : 0, t, 0.02);
    this.gains.snow.to(kind === 'snow' ? level * 0.7 : 0, t, 0.04); this.gains.gravel.to(Math.max(kind === 'gravel' ? level : 0, gravel * (0.2 + 0.8 * u)) * 0.36, t, 0.04);
    this.gritty.to(0.5 + u, t); this.packed.to(0.25 + 0.5 * u, t);
    if (side) this.pan.to(side * 0.6, t, 0.02);
  }
}
