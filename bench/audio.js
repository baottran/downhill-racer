// Renders the game's sound graph offline and measures it. bench/audio-check.mjs asserts on the results.
import { createRoad } from '../src/core/road.ts';
import { Replay } from '../src/core/replay.ts';
import { copyState, createRideState, deriveWorld } from '../src/core/ride-state.ts';
import { makeNoises } from '../src/audio/buffers.ts';
import { SoundGraph } from '../src/audio/graph.ts';
import { createAudio } from '../src/audio/index.ts';

const RATE = 48000, FPS = 60, road = createRoad(), noises = makeNoises(), FX = { master: 0.8, effects: 1, music: 0 };
const replay = new Replay(await (await fetch('/data/replay.json')).json(), road);

/** Runs the graph through OfflineAudioContext, one update per drawn frame, exactly as the live game does.
 *  step(t, ride) fills in the ride and may return { events, paused, reset }. */
async function render(seconds, step, { volumes = FX, solo, mute = [], fps = FPS } = {}) {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE), graph = new SoundGraph(ctx, noises, road), ride = createRideState();
  graph.setVolumes(volumes);
  for (const k in graph.layers) if ((solo && k !== solo) || mute.includes(k)) graph.layers[k].gain.value = 0;
  const nodes = graph.kit.count;
  const frame = (i) => {
    const t = i / fps, extra = step(t, ride, 1 / fps) ?? {};
    if (extra.reset) graph.reset(extra.reset, ride);
    graph.update({ dt: 1 / fps, time: t, ride, events: extra.events ?? [], paused: !!extra.paused });
  };
  frame(0);
  let failed; // an error inside a suspended frame must not hang the render
  for (let i = 1; i < seconds * fps; i++) ctx.suspend(i / fps).then(() => { try { frame(i); } catch (e) { failed ??= e; } return ctx.resume(); });
  const out = await ctx.startRendering();
  if (failed) throw failed;
  if (graph.kit.count !== nodes) throw new Error('nodes were created while playing');
  return { L: out.getChannelData(0), R: out.getChannelData(1), nodes };
}

/** A made-up ride at a steady place and speed. Values may be numbers or functions of time. */
const fake = (o) => (t, r, dt) => {
  if (t === 0) { Object.assign(r, createRideState()); r.s = o.s ?? 1100; r.mode = 'riding'; }
  for (const k in o) if (k !== 's' && k !== 'extra') r[k] = typeof o[k] === 'function' ? o[k](t) : o[k];
  if (t > 0) r.s += r.speed * dt;
  r.time = t; deriveWorld(r, road);
  return o.extra?.(t, dt, r);
};
const once = (at, event) => (t, dt) => (t >= at && t - dt < at ? { events: [{ ...event, time: t }] } : {});

// Measuring
const N = 8192, win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= N; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < N; i += len) { const j = i + len / 2, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
    }
  }
}
function spectrum({ L, R }, from = 1, to = Infinity) {
  const p = new Float64Array(N / 2), end = Math.min(L.length, to * RATE); let n = 0;
  for (const ch of [L, R]) for (let o = Math.floor(from * RATE); o + N <= end; o += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = ch[o + i] * win[i];
    fft(re, im); n++;
    for (let i = 0; i < N / 2; i++) p[i] += re[i] ** 2 + im[i] ** 2;
  }
  return p.map((v) => v / n / N / N);
}
const hz = (i) => (i * RATE) / N, db = (v) => 10 * Math.log10(v + 1e-14);
const aw = (f) => { const q = f * f, a = (12194 ** 2 * q * q) / ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2)); return (a * 1.2589) ** 2; };
const loud = (p) => db(p.reduce((s, v, i) => s + v * aw(hz(i)), 0));
const band = (p, a, b) => db(p.reduce((s, v, i) => (hz(i) >= a && hz(i) < b ? s + v : s), 0));
const centroid = (p) => { let a = 0, b = 0; for (let i = 3; hz(i) < 16000; i++) { const m = Math.sqrt(p[i]); a += m * hz(i); b += m; } return a / b; };
const rms = (x, a, b) => { let s = 0; const i0 = Math.floor(a * RATE), i1 = Math.min(x.length, Math.floor(b * RATE)); for (let i = i0; i < i1; i++) s += x[i] ** 2; return db(s / (i1 - i0)); };
const jump = ({ L, R }, a, b) => { let m = 0; for (const x of [L, R]) for (let i = Math.max(1, Math.floor(a * RATE)), e = Math.min(x.length, b * RATE); i < e; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
const peak = ({ L, R }) => { let m = 0; for (const x of [L, R]) for (const v of x) { if (!Number.isFinite(v)) return NaN; m = Math.max(m, Math.abs(v)); } return m; };
/** Knocks per second, from how the loudness envelope repeats. */
function knocks({ L }, from) {
  const h = 240, env = []; for (let i = Math.floor(from * RATE); i + h < L.length; i += h) { let s = 0; for (let j = 0; j < h; j++) s += L[i + j] ** 2; env.push(Math.sqrt(s / h)); }
  const mean = env.reduce((a, b) => a + b) / env.length; let best = 0, at = 0;
  for (let f = 3; f < 24; f += 0.1) { let c = 0, s = 0; env.forEach((v, i) => { const a = 2 * Math.PI * f * i * h / RATE; c += (v - mean) * Math.cos(a); s += (v - mean) * Math.sin(a); }); const m = c * c + s * s; if (m > best) { best = m; at = f; } }
  return at;
}

async function measure() {
  const out = { peaks: {} }, note = (name, r) => { out.peaks[name] = peak(r); return r; }, k100 = 100 / 3.6;
  const p = async (name, o, opt, secs = 3) => spectrum(note(name, await render(secs, fake(o), opt)));

  out.speed = [];
  for (let kmh = 20; kmh <= 110; kmh += 10) { const s = await p(`${kmh} km/h`, { speed: kmh / 3.6 }); out.speed.push({ kmh, loud: loud(s), centroid: centroid(s), harsh: band(s, 2000, 5000) - band(s, 20, 20000) }); }
  const stand = await p('standing', { speed: k100 }), tuck = await p('tucked', { speed: k100, tuck: 1 });
  out.tuck = { loud: loud(tuck) - loud(stand), centroid: centroid(tuck) / centroid(stand), low: band(tuck, 40, 400) - band(stand, 40, 400) };
  const wall = await p('rock wall', { speed: k100, s: 1240 }, { solo: 'wind' }), open = await p('open', { speed: k100 }, { solo: 'wind' });
  out.shelter = loud(wall) - loud(open);
  const echo = await render(2.5, fake({ speed: k100, s: 2300 }), { solo: 'wheels' }); out.echoSide = rms(echo.L, 1, 2.5) - rms(echo.R, 1, 2.5);

  const slide = { speed: k100, slide: 1, slideDir: 1, slideAngle: 0.9, grip: 0.9 }, over = async (part, o, a, b) => { const cue = await render(3, fake(o), { solo: part }), rest = await render(3, fake(o), { mute: [part] }); return band(spectrum(cue), a, b) - band(spectrum(rest), a, b); };
  out.slide = await over('slide', slide, 500, 1800);
  out.slideLimit = await over('slide', { ...slide, slideAngle: 1.2, grip: 1.15 }, 500, 1800);
  await p('slide', slide); out.wobble = [];
  for (const w of [0.1, 0.2, 0.3, 0.4, 0.6, 0.8, 1]) {
    await p(`wobble ${w}`, { speed: k100, wobble: w }); const solo = await render(4, fake({ speed: k100, wobble: w }), { solo: 'wobble' });
    out.wobble.push({ w, level: band(spectrum(solo), 350, 1900), over: await over('wobble', { speed: k100, wobble: w }, 350, 1900), tucked: await over('wobble', { speed: k100, wobble: w, tuck: 1 }, 350, 1900), rate: w > 0.15 ? knocks(solo, 1) : 0 });
  }

  // Sides: the sweepers have a rail on the right; hairpin legs running the other way have it on the left.
  const legs = [-1, 1].map((side) => { for (let s = 3300; s < 4500; s++) { let ok = true; for (let i = 0; i < 60; i++) ok &&= road.edge(s + i, side).type === 'rail' && road.edge(s + i, -side).type === 'rock'; if (ok) return s; } });
  out.sides = [];
  for (const s of legs) { const r = await render(2.2, fake({ speed: 25, s }), { solo: 'passing' }); out.sides.push(rms(r.R, 0.3, 2.2) - rms(r.L, 0.3, 2.2)); }
  const slow = await render(2.2, fake({ speed: 12, s: legs[1] }), { solo: 'passing' }), quick = await render(2.2, fake({ speed: 25, s: legs[1] }), { solo: 'passing' });
  out.passingGain = rms(quick.R, 0.3, 2.2) - rms(slow.R, 0.3, 2.2);
  // Same distances at any frame rate.
  const rough = await render(2.2, fake({ speed: 25, s: legs[1] }), { solo: 'passing', fps: 24 }); out.frameRate = rms(rough.R, 0.3, 2.2) - rms(quick.R, 0.3, 2.2);

  // Quiet when paused, reset or finished. Everything on, music included.
  const all = { volumes: { master: 0.8, effects: 1, music: 0.6 } }, quiet = async (name, o, at) => { const r = note(name, await render(5, fake(o), all)); return { drop: rms(r.L, at + 0.6, at + 1.4) - rms(r.L, at - 0.8, at), jump: jump(r, at - 0.05, at + 0.3), before: jump(r, at - 0.9, at - 0.05) }; };
  const stopAt = (at, reason) => ({ speed: (t) => (t < at ? 28 : 0), extra: (t, dt) => (t >= at && t - dt < at ? { reset: reason } : {}) });
  out.quiet = {
    paused: await quiet('pause', { speed: 28, wobble: 0.6, extra: (t) => ({ paused: t >= 2 && t < 4 }) }, 2),
    restart: await quiet('restart', stopAt(2, 'restart'), 2),
    finished: await quiet('finished', { speed: (t) => (t < 2 ? 28 : 2), mode: (t) => (t < 2 ? 'riding' : 'finished') }, 2),
  };

  // Transitions: the biggest jump between two samples while something changes, against the steady sound on both sides.
  const swap = { speed: k100 }, T = 2, click = async (name, o, opt) => { const r = note(name, await render(4, fake({ ...swap, ...o }), opt)); return { at: jump(r, T - 0.02, T + 0.12), around: Math.max(jump(r, 1, T - 0.02), jump(r, T + 0.3, 3.9)), r }; };
  const on = (v) => (t) => (t >= T ? v : 0), calm = { mute: ['wheels', 'passing'] }; // cracks and grit are tiny clicks themselves, so they are checked apart
  out.clicks = {};
  const cases = {
    'slide on': { slide: on(1), slideAngle: on(1), grip: on(1) }, 'slide off': { slide: (t) => (t < T ? 1 : 0), slideAngle: 1, grip: 1 }, 'wobble on': { wobble: on(1) },
    'tuck on': { tuck: on(1) }, 'speed drops': { speed: (t) => (t < T ? k100 : 8) }, 'teleport': { extra: (t, dt, r) => { if (t >= T && t - dt < T) { r.s = 2300; deriveWorld(r, road); return { reset: 'teleport' }; } } },
    'pause': { extra: (t) => ({ paused: t >= T && t < 3 }) }, 'resume': { extra: (t) => ({ paused: t >= 1.5 && t < T }) },
  };
  for (const [name, o] of Object.entries(cases)) { const { at, around } = await click(name, o, calm), w = await click(`${name}, wheels`, o, { solo: 'wheels' }); out.clicks[name] = { at, around }; out.clicks[`${name}, wheels`] = { at: w.at, around: w.around }; }
  // Prove the measure works: add a small click by hand and see it caught.
  { const { r, around } = await click('control', {}, calm); for (let i = T * RATE; i < r.L.length; i++) r.L[i] += 0.1 * Math.exp(-(i - T * RATE) / 400); out.control = { at: jump(r, T - 0.02, T + 0.12), around }; }
  // The hardest case: a pure tone has nowhere to hide a click.
  { const r = await render(3, fake({ speed: 0, extra: (t) => ({ paused: t >= 1.5 && t < 2 }) }), { volumes: { master: 1, effects: 0, music: 1 } }); out.musicJump = jump(r, 0, 3); }

  // Every one-shot must be heard over nothing, and stay clean.
  const E = { push: {}, slideStart: { dir: 1 }, slideEnd: { duration: 1, quality: 1 }, nearMiss: { side: 1, edge: 'rail', clearance: 0.3 }, wobbleWarning: {}, crash: { cause: 'edge' }, respawn: {}, section: { index: 1 }, finish: { time: 1, score: 1 } };
  for (const edge of ['snow', 'verge', 'rail', 'rock', 'blocks', 'drop']) E[`impact ${edge}`] = { type: 'impact', side: 1, edge, force: 1 };
  out.events = {};
  for (const [name, e] of Object.entries(E)) { const r = note(name, await render(1.6, fake({ speed: 25, extra: once(0.8, { type: name, ...e }) }), { solo: 'hits' })); out.events[name] = { level: Math.max(rms(r.L, 0.8, 1.0), rms(r.R, 0.8, 1.0), rms(r.L, 1, 1.4)), jump: jump(r, 0, 1.6) }; }
  for (const edge of ['snow', 'verge', 'rail', 'rock']) { const r = note(`scrape ${edge}`, await render(1.6, fake({ speed: 25, extra: (t) => (t > 0.6 ? { events: [{ type: 'scrape', side: 1, edge, force: 0.6, time: t }] } : {}) }), { solo: 'scrape' })); out.events[`scrape ${edge}`] = { level: rms(r.R, 0.9, 1.6), jump: jump(r, 0, 1.6) }; }
  out.windLevel = rms((await render(2, fake({ speed: 25 }), { solo: 'wind' })).L, 1, 2);

  // Music: under the ride, and rising with the multiplier.
  const song = async (m, speed) => { const r = note(`music x${m}`, await render(16, fake({ speed, multiplier: m }), { volumes: { master: 0.8, effects: 0, music: 0.6 } })); return loud(spectrum(r, 4)); };
  out.music = { low: await song(1, 12), high: await song(5, k100) };
  // Broken numbers from elsewhere must not reach the speakers.
  out.bad = peak(await render(1, fake({ speed: (t) => (t > 0.4 && t < 0.6 ? NaN : 25), extra: (t, dt, r) => { if (!Number.isFinite(r.s)) r.s = 1100; } })));
  // Everything at once, at full volume.
  out.worst = peak(await render(4, fake({ speed: 32, s: 2300, slide: 1, slideAngle: 1.2, grip: 1.3, wobble: 1, brake: 1, multiplier: 5, extra: (t, dt) => ({ events: [{ type: 'scrape', side: 1, edge: 'rail', force: 1, time: t }, ...(Math.floor(t * 3) !== Math.floor((t - dt) * 3) ? [{ type: 'impact', side: 1, edge: 'rail', force: 1, time: t }, { type: 'crash', cause: 'edge', time: t }] : [])] }) }), { volumes: { master: 1, effects: 1, music: 1 } }));
  return out;
}

/** The demo: replay stretches joined to made-up ones for what the replay lacks (pushes, one long slide, wobble, crash). */
function demo() {
  const parts = [], from = (t0, secs, o = {}) => parts.push({ secs, step: (t, r, dt) => { copyState(replay.at(t0 + t), r); r.multiplier = o.mult ?? 1; const events = replay.eventsBetween(t0 + t - dt, t0 + t); if (o.push) for (const k of o.push) if (t >= k && t - dt < k) events.push({ type: 'push', time: t }); return { events }; } });
  const made = (secs, o) => parts.push({ secs, step: fake(o) });
  from(0, 7, { push: [0.4, 1.3, 2.2] }); from(33, 6, { mult: 2 }); from(85, 8, { mult: 3 });
  const sl = (t) => Math.min(1, Math.max(0, (t - 1) * 7)) * Math.min(1, Math.max(0, (2.9 - t) * 7));
  made(4, { s: 3420, speed: (t) => 24 - 5 * Math.min(1.9, Math.max(0, t - 1)), multiplier: 3, slide: sl, slideDir: (t) => (sl(t) ? 1 : 0), slideAngle: (t) => sl(t) * (0.6 + 0.3 * t / 2), grip: (t) => 0.5 + 0.25 * t,
    extra: (t, dt) => ({ ...once(1, { type: 'slideStart', dir: 1 })(t, dt), ...(t > 2 ? once(2.8, { type: 'slideEnd', duration: 1.8, quality: 1 })(t, dt) : {}) }) });
  from(212, 5, { mult: 5 });
  const w = (t) => Math.min(1, Math.max(0, (t - 0.6) / 4.6));
  made(6.6, { s: 5200, speed: (t) => (t < 5.3 ? 31 : Math.max(0, 31 - 28 * (t - 5.3))), tuck: (t) => (t < 5.3 ? 1 : 0), multiplier: (t) => (t < 5.3 ? 5 : 1), wobble: w, mode: (t) => (t < 5.3 ? 'riding' : 'crashed'), crashTime: (t) => Math.max(0, t - 5.3),
    extra: (t, dt) => (t < 4.8 ? once(4.2, { type: 'wobbleWarning' }) : once(5.3, { type: 'crash', cause: 'wobble' }))(t, dt) });
  made(4, { s: 5260, speed: (t) => 18 + t * 2, extra: (t) => (t === 0 ? { reset: 'respawn' } : {}) });
  const total = parts.reduce((s, p) => s + p.secs, 0); let k = 0, base = 0;
  return { total, step: (t, r, dt) => {
    let first = t === 0;
    while (k < parts.length - 1 && t >= base + parts[k].secs - 1e-6) { base += parts[k++].secs; first = true; }
    const out = parts[k].step(first ? 0 : t - base, r, dt) ?? {};
    return first && t > 0 && !out.reset ? { ...out, reset: 'teleport' } : out;
  } };
}
function wav({ L, R }) {
  const b = new DataView(new ArrayBuffer(44 + L.length * 4)), text = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  text(0, 'RIFF'); b.setUint32(4, 36 + L.length * 4, true); text(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true);
  b.setUint32(24, RATE, true); b.setUint32(28, RATE * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); text(36, 'data'); b.setUint32(40, L.length * 4, true);
  for (let i = 0; i < L.length; i++) { b.setInt16(44 + i * 4, Math.round(L[i] * 32767), true); b.setInt16(46 + i * 4, Math.round(R[i] * 32767), true); }
  return b.buffer;
}
const full = { volumes: { master: 0.8, effects: 1, music: 0.6 } };
const renderDemo = async () => { const d = demo(); return render(d.total, d.step, full); };

/** The live wrapper: starts on a press, sleeps when hidden, survives missing audio, lets go when disposed. */
async function live() {
  const Real = window.AudioContext, made = [], wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {}, settings = { values: FX, watch(l) { l(FX); return () => {}; } };
  const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await wait(20); return ok(); };
  const ride = createRideState(), step = fake({ speed: 25 }), run = (a, n) => { for (let i = 0; i < n; i++) { step(i / 60, ride, 1 / 60); a.update({ dt: 1 / 60, time: i / 60, ride, events: [], paused: false }); } };
  const press = () => dispatchEvent(new PointerEvent('pointerdown'));
  window.AudioContext = undefined; { const a = createAudio(settings, road); a.init(); press(); run(a, 3); a.reset('start', ride); a.dispose(); } out.missing = true;
  window.AudioContext = class { constructor() { throw new Error('no device'); } }; { const a = createAudio(settings, road); a.init(); press(); run(a, 3); a.dispose(); } out.refused = true;
  window.AudioContext = class extends Real { constructor(o) { super(o); made.push(this); } };
  const a = createAudio(settings, road); a.init(); run(a, 5); out.waits = made.length === 0;
  press(); out.starts = await until(() => made[0]?.state === 'running'); run(a, 60); await wait(100);
  let hidden = true; Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange')); out.sleeps = await until(() => made[0].state === 'suspended');
  hidden = false; document.dispatchEvent(new Event('visibilitychange')); out.wakes = await until(() => made[0].state === 'running');
  delete document.hidden; a.dispose(); out.closes = await until(() => made[0].state === 'closed'); press(); out.once = made.length === 1;
  { const warn = console.warn; let warned = 0; console.warn = () => { warned++; }; const b = createAudio(settings); b.init(); press(); out.withoutRoad = await until(() => made[1]?.state === 'running'); run(b, 30); b.dispose(); console.warn = warn; out.withoutRoad &&= !warned; }
  window.AudioContext = Real; return out;
}

/** Level of each part on its own, for balancing: node bench/audio-check.mjs mix */
async function mix() {
  const rows = [], k = 100 / 3.6;
  for (const [name, solo, o] of [['wind 40', 'wind', { speed: 11 }], ['wind 100', 'wind', { speed: k }], ['wind tucked', 'wind', { speed: k, tuck: 1 }], ['wheels 40', 'wheels', { speed: 11 }], ['wheels 100', 'wheels', { speed: k }], ['wheels by rock', 'wheels', { speed: k, s: 2300 }], ['passing', 'passing', { speed: k }],
    ['slide', 'slide', { speed: k, slide: 1, slideAngle: 0.9, grip: 0.9 }], ['wobble .3', 'wobble', { speed: k, wobble: 0.3 }], ['wobble 1', 'wobble', { speed: k, wobble: 1 }], ['all 100', undefined, { speed: k }], ['all 110', undefined, { speed: 30.6 }]]) {
    const r = await render(3, fake(o), { solo }), s = spectrum(r); rows.push([name, ...[loud(s), rms(r.L, 1, 3), 20 * Math.log10(peak(r)), band(s, 350, 1900), centroid(s)].map((v) => v.toFixed(1)), jump(r, 1, 3).toFixed(3)].join('\t'));
  }
  return ['part\tdBA\trms\tpeak\tmid\tcentroid\tjump', ...rows].join('\n');
}

window.check = { measure, mix, live, async demo() { const r = await renderDemo(), bytes = new Uint8Array(wav(r)); let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return { peak: peak(r), seconds: r.L.length / RATE, nodes: r.nodes, wav: btoa(s) }; } };
window.__ready = true;

// By hand: listen to the demo, or ride with sliders.
const $ = (id) => document.getElementById(id);
$('demo').onclick = async () => { $('note').textContent = 'Rendering...'; const el = new Audio(URL.createObjectURL(new Blob([wav(await renderDemo())], { type: 'audio/wav' }))); $('note').textContent = ''; el.controls = true; $('note').append(el); el.play(); };
$('live').onclick = () => {
  $('live').disabled = true;
  const v = {}, a = createAudio({ values: full.volumes, watch(l) { l(full.volumes); return () => {}; } }, road), ride = createRideState();
  for (const [k, max, start] of [['speed', 34, 20], ['tuck', 1, 0], ['brake', 1, 0], ['slide', 1, 0], ['wobble', 1, 0], ['grip', 1.2, 0.5], ['multiplier', 5, 1]]) {
    v[k] = start; const l = document.createElement('label'), i = Object.assign(document.createElement('input'), { type: 'range', min: 0, max, step: 0.01, value: start });
    i.oninput = () => { v[k] = +i.value; }; l.append(i, ` ${k}`); $('sliders').append(l);
  }
  a.init(); dispatchEvent(new PointerEvent('pointerdown')); ride.s = 100; ride.mode = 'riding'; let last = performance.now(), slid = 0;
  const tick = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000), events = []; last = now;
    Object.assign(ride, v); ride.slideAngle = v.slide; ride.s = (ride.s + ride.speed * dt) % 6000; deriveWorld(ride, road);
    if (!!v.slide !== !!slid) events.push(v.slide ? { type: 'slideStart', dir: 1, time: now } : { type: 'slideEnd', duration: 1, quality: 1, time: now }); slid = v.slide;
    a.update({ dt, time: now / 1000, ride, events, paused: false }); requestAnimationFrame(tick);
  };
  tick();
};
