// Small helpers over Web Audio. Everything moves by exponential approach, which never jumps, so nothing clicks.
import type { Noises } from './buffers.ts';

/** A parameter that glides to its target and ignores changes too small to hear. */
export class Par {
  private p: AudioParam;
  private last: number;
  constructor(p: AudioParam) { this.p = p; this.last = p.value; }
  to(v: number, t: number, tau = 0.05): void {
    if (!Number.isFinite(v) || Math.abs(v - this.last) <= 1e-5 + Math.abs(this.last) * 0.003) return;
    this.last = v; this.p.setTargetAtTime(v, t, tau);
  }
}

/** Builds nodes and remembers them, so one call can let everything go. */
export class Kit {
  readonly ctx: BaseAudioContext;
  readonly noises: Noises;
  private nodes: AudioNode[] = [];
  private sources: AudioScheduledSourceNode[] = [];
  constructor(ctx: BaseAudioContext, noises: Noises) { this.ctx = ctx; this.noises = noises; }
  get count(): number { return this.nodes.length; }
  keep<T extends AudioNode>(n: T, to?: AudioNode | AudioParam): T {
    this.nodes.push(n);
    if (to instanceof AudioParam) n.connect(to); else if (to) n.connect(to);
    return n;
  }
  gain(value: number, to?: AudioNode | AudioParam): GainNode { return this.keep(new GainNode(this.ctx, { gain: value }), to); }
  filter(type: BiquadFilterType, frequency: number, Q: number, to: AudioNode, gain = 0): BiquadFilterNode {
    return this.keep(new BiquadFilterNode(this.ctx, { type, frequency, Q, gain }), to);
  }
  pan(value: number, to: AudioNode): StereoPannerNode { return this.keep(new StereoPannerNode(this.ctx, { pan: value }), to); }
  loop(name: keyof Noises, rate = 1, offset = 0): AudioBufferSourceNode {
    const n = this.keep(new AudioBufferSourceNode(this.ctx, { buffer: this.noises[name], loop: true, playbackRate: rate }));
    n.start(0, offset); this.sources.push(n); return n;
  }
  osc(type: OscillatorType | PeriodicWave, frequency: number, to: AudioNode, detune = 0): OscillatorNode {
    const n = this.keep(new OscillatorNode(this.ctx, { frequency, detune }), to);
    if (type instanceof PeriodicWave) n.setPeriodicWave(type); else n.type = type;
    n.start(); this.sources.push(n); return n;
  }
  dispose(): void {
    for (const s of this.sources) { try { s.stop(); } catch { /* already stopped */ } }
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = this.sources.length = 0;
  }
}

/** Shape of a short sound: filtered noise and a tone, each sliding from one pitch to another. */
export interface Hit {
  noise?: number; from?: number; to?: number; q?: number;
  tone?: number; pitch?: number; pitchTo?: number;
  attack: number; hold?: number; decay: number; // decay = seconds to fall by 63%
}

/** One reusable short-sound player. It runs for ever and is silent between hits, so playing creates no nodes. */
export class Voice {
  /** When the current sound has faded, used to pick a free voice. */
  end = 0;
  private filter: BiquadFilterNode;
  private noise: GainNode;
  private osc: OscillatorNode;
  private tone: GainNode;
  private panner: StereoPannerNode;
  constructor(kit: Kit, source: AudioNode, out: AudioNode) {
    this.panner = kit.pan(0, out);
    this.noise = kit.gain(0, this.panner); this.tone = kit.gain(0, this.panner);
    this.filter = kit.filter('bandpass', 800, 1, this.noise); source.connect(this.filter);
    this.osc = kit.osc('sine', 200, this.tone);
  }
  private static glide(p: AudioParam, a: number, b: number, t: number, attack: number, decay: number): void {
    p.cancelScheduledValues(t); p.setTargetAtTime(a, t, 0.001);
    if (b !== a) p.setTargetAtTime(b, t + Math.max(attack, 0.005), decay);
  }
  private static swell(p: AudioParam, peak: number, t: number, h: Hit): void {
    p.cancelScheduledValues(t); p.setTargetAtTime(peak, t, h.attack / 3); p.setTargetAtTime(0, t + h.attack + (h.hold ?? 0), h.decay);
  }
  play(t: number, h: Hit, level: number, pan = 0, pitchScale = 1): void {
    if (!Number.isFinite(t + level + pan)) return;
    const from = (h.from ?? 800) * pitchScale, pitch = (h.pitch ?? 200) * pitchScale;
    Voice.glide(this.filter.frequency, from, (h.to ?? h.from ?? 800) * pitchScale, t, h.attack, h.decay);
    this.filter.Q.setTargetAtTime(h.q ?? 1, t, 0.001);
    Voice.glide(this.osc.frequency, pitch, (h.pitchTo ?? h.pitch ?? 200) * pitchScale, t, h.attack, h.decay);
    this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.002);
    Voice.swell(this.noise.gain, (h.noise ?? 0) * level, t, h); Voice.swell(this.tone.gain, (h.tone ?? 0) * level, t, h);
    this.end = t + h.attack + (h.hold ?? 0) + h.decay * 5;
  }
  stop(t: number): void {
    for (const p of [this.noise.gain, this.tone.gain]) { p.cancelScheduledValues(t); p.setTargetAtTime(0, t, 0.01); }
    this.end = t;
  }
}

/** A fixed number of voices. When all are busy the one nearest its end is reused. */
export class Pool {
  private voices: Voice[];
  constructor(kit: Kit, size: number, out: AudioNode) {
    const a = kit.loop('white', 1, 0.4), b = kit.loop('white', 0.93, 1.7);
    this.voices = Array.from({ length: size }, (_, i) => new Voice(kit, i % 2 ? a : b, out));
  }
  play(t: number, h: Hit, level: number, pan = 0, pitchScale = 1): void {
    let best = this.voices[0];
    for (const v of this.voices) if (v.end < best.end) best = v;
    best.play(t, h, level, pan, pitchScale);
  }
  stop(t: number): void { for (const v of this.voices) v.stop(t); }
}
