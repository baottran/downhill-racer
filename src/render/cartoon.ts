// The cartoon look: ink outlines, two flat tones on the rider, painted-over scenery, sunbeams and comic speed lines.
// The rider and road read `cartoon`; everything else happens to the finished picture in pipeline.ts, and only when it is on.
import { track } from '../core/track.ts';
import { soft } from './manga.ts';
import * as THREE from 'three/webgpu';
import { attribute, atan, float, luminance, mix, normalView, positionView, screenCoordinate, smoothstep, sRGBTransferOETF, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

type N = any;
/** 0 realistic, 1 cartoon. */
export const cartoon = uniform(0);
/** Undoes the exposure for the rider, whose colours are picked by eye and should stay the same all the way down. */
export const level = uniform(1);
/** Where the last light sits on screen (0-1, y down), and how much of it can be seen. */
export const sunAt = uniform(new THREE.Vector3(0.5, 0.3, 0));
const INK = vec3(0.012, 0.010, 0.030), SOFT_INK = vec3(0.020, 0.016, 0.055), BRIGHT = 1.45;

/** Flat comic colours, one per part, in place of the realistic paint. Linear. */
export function flatPaint(part: string, c: number[]): number[] {
  if (track.id === 'pass') { // the school shirt: white, near-black and brown, as they are
    if (part === 'hair') return [0.085, 0.036, 0.026];
    if (part.startsWith('arm') || part.startsWith('glove') || part.startsWith('ear') || part === 'face' || part === 'liner') return [0.80, 0.50, 0.33];
    if (part === 'wheel') return [0.95, 0.13, 0.025];
    if (part !== 'grip') return c[2] >= c[0] && c[2] > 0.2 ? c.slice(0, 3) : c[0] > 0.3 && c[0] > c[2] * 2 ? [0.80, 0.50, 0.33] : c.slice(0, 3).map((v) => Math.min(0.9, v * 1.3));
  }
  if (!track.snow) { // the coast outfit already has flat, strong colours: only lift them
    if (part === 'jacket') return [0.040, 0.038, 0.062];
    if (part === 'trousers') return [0.62, 0.53, 0.40];
    if (part === 'shell') return c[0] > 0.3 ? [0.90, 0.085, 0.065] : [0.02, 0.018, 0.03];
    if (part === 'wheel') return [0.95, 0.13, 0.025];
    if (part.startsWith('arm') || part === 'face' || (part === 'liner' && c[0] > 0.3)) return [0.72, 0.38, 0.22];
    if (part !== 'grip') return c.slice(0, 3).map((v) => Math.min(0.9, v * 1.3));
  }
  const light = Math.max(c[0], c[1], c[2]);
  if (part === 'jacket' || part === 'torso' || part === 'sleeve') return light < 0.3 ? [0.50, 0.17, 0.012] : [0.86, 0.34, 0.022];
  if (part === 'trousers') return [0.040, 0.038, 0.075];
  if (part === 'shell') return light > 0.3 ? [0.93, 0.55, 0.035] : [0.02, 0.018, 0.03];
  if (part.startsWith('sole')) return light > 0.4 ? [0.90, 0.88, 0.84] : [0.25, 0.14, 0.06];
  if (part.startsWith('upper')) return c[0] > 0.45 ? [0.88, 0.86, 0.82] : [0.030, 0.028, 0.045];
  if (part === 'grip') return [0.78, 0.47, 0.19];
  if (part === 'wheel') return [0.012, 0.50, 0.42];
  return c;
}

/** Two tones with a hard edge, a few drawn folds, and a rim where the last light catches the outline. `fold` is 0-1, highest along a crease; `glow` is the strength of the rim. */
export const celShade = (fold: N, cloth: N, glow = 0.55): N => asPicked(celFlat(fold, cloth, glow, track.id === 'pass'));
/** Through the tone curve backwards, so colours come out as picked. */
export const asPicked = (c: N): N => c.clamp(0, 0.97).oneMinus().log().negate().div(BRIGHT).mul(level);
/** The two tones by themselves, before `asPicked`. */
export function celFlat(fold: N, cloth: N, glow = 0.55, pale = false): N {
  const paint: N = attribute('toon', 'vec3'), n: N = normalView, light = n.dot(vec3(0.46, 0.80, 0.38).normalize()).sub(fold.mul(cloth).mul(0.34));
  const lit = smoothstep(0.10, 0.14, light), top = smoothstep(0.80, 0.84, light), shaded = paint.mul(pale ? mix(mix(vec3(0.42, 0.34, 0.56), vec3(0.66, 0.50, 0.46), smoothstep(0.5, 0.75, paint.x)), vec3(0.54, 0.58, 0.82), smoothstep(0.45, 0.65, paint.z)) : vec3(0.42, 0.34, 0.56)).add(vec3(0.004, 0.005, 0.016));
  const rim: N = float(1).sub(n.dot((positionView as N).negate().normalize()).max(0)), edge = smoothstep(0.66, 0.70, rim).mul(smoothstep(0.1, 0.4, n.x.add(n.y)));
  const flat: N = mix(mix(shaded, paint, lit), paint.mul(1.12).add(0.02), top.mul(0.7));
  return mix(flat, vec3(1.0, 0.80, 0.52), edge.mul(glow).mul(track.snow ? 1 : smoothstep(0.03, 0.4, paint.x.max(paint.y).max(paint.z)).mul(0.85).add(0.15))).clamp(0, 0.97); // a black shirt hardly catches it
}

/** Ink where the shape changes. Sampled from the scene before frames are blended, which keeps the lines steady. pencil: thin, grey-brown and broken instead.
 *  print: the scenery's lines are finer and find more, and come back as the fourth value, so manga.ts can print them solid instead of in dots. */
export function inked(color: N, depth: N, vel: N, normal: (u: N) => N, size: N, pencil = false, print = false): N {
  const u: N = uv(), px: N = vec2(1).div(size), thick: N = size.y.div(1000);
  const far = (at: N): N => float(0.1).div((depth.sample(at).r as N).max(5e-6)), z0: N = far(u).toVar(), solid = (at: N): N => { const v: N = vel.sample(at); return v.z.mul(v.w).clamp(); }, body: N = solid(u).toVar(), n0: N = normal(u);
  const ring = (w: number): { bend: N; body: N; turn: N } => {
    const d: N = px.mul(thick.mul(w)), at = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => u.add(d.mul(vec2(x, y)))), z = at.map(far);
    return {
      bend: z[0].add(z[1]).sub(z0.mul(2)).max(z[2].add(z[3]).sub(z0.mul(2))).div(z0), // only the nearer side of an edge is drawn
      body: at.reduce((m: N, a) => m.max(solid(a).sub(body).abs()), float(0)),
      turn: at.reduce((m: N, a) => m.max(normal(a).dot(n0).oneMinus()), float(0)),
    };
  };
  const near = ring(pencil ? 1.5 : 2.6);
  const rider: N = near.body.max(body.mul(smoothstep(0.012, 0.030, near.bend).max(smoothstep(0.42, 0.62, near.turn))));
  // Scenery: outlines of shapes only, never surface detail. Raw depth is straight along any flat surface, however steeply seen, so roads and slopes stay clean.
  // Drawn just outside the nearer shape, so thin poles and rails keep their colour.
  const raw = (at: N): N => depth.sample(at).r, r0: N = raw(u).toVar(), step2: N = px.mul(thick.mul(print ? 1.5 : pencil ? 2.1 : 3.1));
  const gap = (x: number, y: number): N => { const o: N = step2.mul(vec2(x, y)), a: N = raw(u.add(o)).toVar(), b: N = raw(u.sub(o)).toVar(); return a.add(b).sub(r0.mul(2)).div(a.max(b).add(2e-6)); };
  const edge: N = gap(1, 0).max(gap(0, 1)).max(gap(0.7, 0.7)).max(gap(0.7, -0.7)), front: N = float(0.1).div(raw(u.add(step2)).max(raw(u.sub(step2))).max(raw(u.add(step2.mul(vec2(1, -1))))).max(raw(u.add(step2.mul(vec2(-1, 1))))).max(5e-6));
  // Nothing round snowflakes, sparks and trails (they write 0 as the fourth velocity value), nor round single blades of grass (they write a half).
  const blade = (v: N): N => v.w.sub(0.5).abs().mul(-5).add(1).clamp(); let speck: N = float(0), grass: N = blade(vel.sample(u)); for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) { const v: N = vel.sample(u.add(step2.mul(vec2(x, y)))).toVar(); speck = speck.max(v.z.mul(v.w.oneMinus())); if (x % 1 === 0 && y % 1 === 0) grass = grass.max(blade(v)); }
  // Strongest close by, lighter with distance, but ridgelines keep a thin line against the sky.
  const scenery: N = smoothstep(0.08, 0.22, edge).mul(smoothstep(1200, 30, front).mul(0.30).add(0.66)).mul(vel.sample(u).z.clamp().oneMinus()).mul(speck.clamp().oneMinus()).mul(grass.oneMinus());
  if (print) {
    // Far things fill few pixels, so they need a bigger step in depth to earn a line; leaves close by would otherwise be all lines.
    const leaf: N = vel.sample(u).w.mul(-3).add(1).clamp(), least: N = mix(float(0.035), mix(float(0.050), float(0.032), smoothstep(12, 70, front)), leaf);
    const fine: N = smoothstep(least, least.mul(2.2), edge).mul(vel.sample(u).z.clamp().oneMinus()).mul(speck.clamp().oneMinus()).mul(grass.oneMinus());
    return vec4(mix(color.rgb, INK, rider.clamp()), fine);
  }
  if (pencil) {
    const q: N = (screenCoordinate as N).xy.div(thick), press: N = (smoothstep as any)(-0.55, 0.10, soft(q.div(38), 'r').add(soft(q.div(9), 'g').mul(0.3)) as N) as N, lead: N = (vec3(0.045, 0.036, 0.034) as N).mul(level); // the same grey by day and night
    return vec4((mix as N)(color.rgb, color.rgb.mul(0.10).add(lead.mul(0.6)), scenery.mul(1.35).clamp().mul(press).mul(0.95).max(rider.clamp().mul(press.mul(0.35).add(0.55)))), 1);
  }
  return vec4(mix(mix(color.rgb, color.rgb.mul(0.10).add(SOFT_INK), scenery), INK, rider.clamp()), 1);
}

/** Flattens texture into brush-sized patches and keeps edges: each point takes the calmest of the four corners round it. */
export function painted(tex: N, vel: N, size: N): N {
  const u: N = uv(), px: N = vec2(1).div(size).mul(size.y.div(900)), own: N = tex.sample(u).rgb;
  let best: N = own, least: N = float(1e9);
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    let sum: N = vec3(0), sq: N = float(0);
    for (const [x, y] of [[0.4, 0.4], [2.6, 0.6], [0.6, 2.6], [2.8, 2.8]]) { const c: N = tex.sample(u.add(px.mul(vec2(x * sx, y * sy)))).rgb.min(8).toVar(), l = luminance(c); sum = sum.add(c); sq = sq.add(l.mul(l)); }
    const mean: N = sum.div(4).toVar(), l = luminance(mean), spread: N = sq.div(4).sub(l.mul(l)).div(l.mul(l).add(1e-4)).toVar(), take = spread.lessThan(least).toVar();
    best = take.select(mean, best).toVar(); least = take.select(spread, least).toVar();
  }
  return mix(best, own, vel.sample(u).z.clamp()) as N;
}

/** Shafts of light from the last glow: uneven, soft-edged, drifting slowly. Only as strong as the open sky around their source.
 *  Drawn shapes in the cartoon; broader and hazier, melting into each other, in the realistic look. */
export function sunbeams(aspect: N, tint: N, depth: N, toon: boolean): N {
  const at: N = (sunAt as N).xy, p: N = (uv() as N).sub(at).mul(vec2(aspect, 1)), r = p.length(), a: N = atan(p.y, p.x), t: N = (time as N).mul(0.04);
  const wave = (k: number, o: number, drift: number): N => a.mul(k).add(o).add(t.mul(drift)).sin();
  const shaft = toon ? smoothstep(0.0, 1.05, wave(3, 0.6, 1).mul(0.5).add(wave(11, 2.1, -1.6).mul(0.6)).add(wave(23, 4.4, 2.3).mul(0.45)))
    : smoothstep(-0.7, 1.5, wave(3, 0.6, 1).mul(0.45).add(wave(11, 2.1, -1.6).mul(0.55)).add(wave(23, 4.4, 2.3).mul(0.35)).add(wave(41, 1.2, -3).mul(0.18)));
  const [beam, halo] = toon ? [0.62, 0.26] : [0.95, 0.50];
  let open: N = float(0); for (const [x, y] of [[0, 0], [-0.05, 0.02], [0.05, 0.02], [-0.025, -0.05], [0.025, -0.05], [0, 0.06]]) open = open.add(smoothstep(1e-5, 0, depth.sample(at.add(vec2(x, y)).clamp(0.002, 0.998)).r).div(6));
  return tint.mul(shaft.mul(smoothstep(0.02, 0.35, r)).mul(r.mul(-1.15).exp()).mul(beam).add(r.mul(r).mul(-7).exp().mul(halo))).mul(smoothstep(0.40, 0.75, (uv() as N).y).mul(-0.55).add(1)).mul((sunAt as N).z).mul((open as N).mul(0.9).add(0.1));
}

/** Richer than the realistic tone curve, then gathered into a few steps of brightness. The sky keeps its smooth fade. */
export function comicTone(hdr: N, depth: N, vel: N): N {
  const c: N = sRGBTransferOETF(hdr.mul(-BRIGHT).exp().oneMinus().clamp() as N), l: N = luminance(c).max(0.004), k = l.mul(7), f = k.fract();
  const step: N = k.floor().add(smoothstep(0.38, 0.62, f)).add(0.15).div(7), solid: N = smoothstep(0, 1e-5, depth.sample(uv()).r).mul(vel.sample(uv()).z.clamp().oneMinus());
  const flat: N = c.mul(mix(float(1), step.div(l), solid.mul(0.6))), grey: N = luminance(flat);
  // Violet shade, warm light, strong colour.
  return mix(vec3(grey), flat, 1.32).mul(mix(vec3(0.96, 0.92, 1.12), vec3(1.04, 1.01, 0.95), smoothstep(0.15, 0.7, grey))).clamp(0, 1);
}
