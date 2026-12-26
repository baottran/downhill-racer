// The manga look: black ink on paper. Three sheets of dotted screentone for the greys, foliage scribbled in solid black, dry brush strokes that run with
// the motion. The scene is drawn first as in the cartoon (flat tones, ink outlines); this turns the result into print.
// The road, the car and the tyre smoke read `manga` to draw their own strokes, in place, so those stick to them.
import * as THREE from 'three/webgpu';
import { rng } from '../core/noise.ts';
import { atan, cos, float, Fn, fwidth, If, luminance, mix, mx_noise_float, screenCoordinate, screenSize, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

type N = any;
/** 1 while the manga look is on. */
export const manga = uniform(0);
const PAPER = vec3(0.955, 0.950, 0.930), INK = vec3(0.018, 0.016, 0.022);

/** Soft noise worked out once, four different sheets of it, repeating every 32 units. Reading it costs far less than working it out for every pixel. */
const sheet = (() => {
  const CELLS = 32, SIZE = 256, px = new Uint8Array(SIZE * SIZE * 4), ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let c = 0; c < 4; c++) {
    const rand = rng(410 + c), turn = Float32Array.from({ length: CELLS * CELLS }, () => rand() * Math.PI * 2);
    const pull = (ix: number, iy: number, x: number, y: number) => { const a = turn[(iy % CELLS) * CELLS + (ix % CELLS)]; return Math.cos(a) * x + Math.sin(a) * y; };
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      const x = i / SIZE * CELLS, y = j / SIZE * CELLS, ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, U = ease(u), V = ease(v);
      const n = (pull(ix, iy, u, v) * (1 - U) + pull(ix + 1, iy, u - 1, v) * U) * (1 - V) + (pull(ix, iy + 1, u, v - 1) * (1 - U) + pull(ix + 1, iy + 1, u - 1, v - 1) * U) * V;
      px[(j * SIZE + i) * 4 + c] = Math.round((Math.max(-1, Math.min(1, n * 1.25)) * 0.5 + 0.5) * 255);
    }
  }
  const t = new THREE.DataTexture(px, SIZE, SIZE); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();
export const soft = (p: N, which: 'r' | 'g' | 'b' | 'a'): N => ((texture(sheet, p.div(32)) as N)[which] as N).mul(2).sub(1);

/** Dry brush strokes along the road, 0-1. d: metres across, s: metres along. Longer and denser in the wheel tracks and out by the edges. */
export const roadStrokes = (d: N, s: N): N => Fn(() => {
  const out: N = float(0).toVar();
  If((manga as N).greaterThan(0.5), () => {
    const wide: N = soft(vec2(d.mul(7.5), s.mul(0.17)), 'r'), thin: N = soft(vec2(d.mul(21), s.mul(0.42)), 'g'), where: N = soft(vec2(d.mul(0.55), s.mul(0.055)), 'b');
    out.assign(smoothstep(0.30, 0.42, wide.mul(0.62).add(thin.mul(0.50)).add(where.mul(0.42)).add(smoothstep(2.2, 3.6, d.abs()).mul(0.12))));
  });
  return out;
})();
/** Ink run down a panel, as if wiped with a nearly dry brush. p: position on the car, metres. */
export const drips = (p: N): N => Fn(() => {
  const out: N = float(0).toVar();
  If((manga as N).greaterThan(0.5), () => { const a: N = mx_noise_float(p.mul(vec3(34, 2.6, 34))), b: N = mx_noise_float(p.mul(vec3(2.1, 1.1, 2.1)).add(7)); out.assign(smoothstep(0.34, 0.44, a.mul(0.75).add(b.mul(0.55)))); });
  return out;
})();

/** color: the inked scene, tone-mapped, 0-1. lines: 0-1, the outlines of the scenery. depth and vel as in cartoon.ts. rush: 0-1 with speed. travel: metres ridden. */
export function printed(color: N, lines: N, depth: N, vel: N, rush: N, travel: N, aspect: N, night: boolean): N {
  return Fn(() => {
    const u: N = uv(), px: N = (screenCoordinate as N).xy.div((screenSize as N).y).mul(900).toVar(), V: N = vel.sample(u).toVar();
    const body: N = V.z.mul(V.w).clamp().toVar(), sky: N = smoothstep(1.5e-5, 0.6e-5, depth.sample(u).r).toVar(), road: N = V.w.sub(0.75).abs().mul(-12).add(1).clamp().toVar(), leaf: N = V.w.mul(-3).add(1).clamp().mul(V.z.oneMinus().clamp()).mul(sky.oneMinus()).toVar();
    const l: N = luminance(color).toVar();
    // Spread the greys: a night scene is mostly dark, and print has only a few steps to say it in.
    const g: N = (night ? smoothstep(0.10, 0.62, l) : smoothstep(0.16, 0.80, l)).toVar();
    g.assign(mix(g, smoothstep(0.12, 0.62, l), body));
    g.assign(mix(g, night ? smoothstep(0.16, 0.95, l) : l.mul(0.45).add(0.52), sky));
    // Strokes that stream out from where the road is heading, on everything but the sky and the rider.
    const from: N = u.sub(vec2(0.5, 0.45)).mul(vec2(aspect, 1)).toVar(), r: N = from.length().toVar(), turn: N = atan(from.y, from.x).div(Math.PI * 2).toVar(), run: N = float(0.55).div(r.add(0.25)).add(travel.mul(0.034)).toVar();
    const brush: N = soft(vec2(turn.mul(288), run.mul(1.6)), 'r').mul(0.65).add(soft(vec2(turn.mul(704), run.mul(2.6)), 'g').mul(0.45)).toVar();
    const near: N = smoothstep(0.12, 0.62, r).mul(sky.oneMinus()).mul(body.oneMinus()).mul((rush as N).mul(0.75).add(0.25)).toVar();
    g.addAssign(brush.mul(near).mul(mix(float(0.62), float(0.26), road)));
    // The road is a grey sheet, however well lit, so its white lines, the car and the smoke all stand out against it. Only paint is brighter than this.
    g.assign(mix(g, g.min(mix(float(0.63), float(1), smoothstep(0.80, 0.90, l))), road));
    // Edges between tones waver a little, like a hand-cut sheet.
    g.addAssign(soft(px.div(13), 'b').mul(0.035).mul(body.oneMinus()));
    // Foliage: solid black, with loops of white scratched out where light falls on it.
    const curl: N = soft(px.div(26), 'a').mul(5), scratch: N = soft(vec2(px.x.mul(curl.cos()).add(px.y.mul(curl.sin())).div(3.1), px.y.mul(curl.cos()).sub(px.x.mul(curl.sin())).div(13)), 'b').mul(0.5).add(0.5);
    const bush: N = smoothstep(-0.05, 0.05, g.mul(1.05).sub(scratch.mul(0.62).add(0.14)));
    // Screentone: dots at 45 degrees, in three sizes.
    const q: N = vec2(px.x.add(px.y), px.x.sub(px.y)).mul(0.7071).mul(6.2832 / 3.9), dot: N = cos(q.x).add(cos(q.y)).mul(0.25).add(0.5);
    const rim: N = fwidth(g).mul(0.75).clamp(0.010, 0.09).toVar(), pick = (at: number): N => smoothstep(float(at).sub(rim), float(at).add(rim), g), cover: N = mix(mix(mix(float(1.08), float(0.70), pick(0.20)), float(0.45), pick(0.36)), mix(float(0.24), float(-0.08), pick(0.70)), pick(0.52)).toVar();
    const tone: N = smoothstep(cover.add(0.13), cover.sub(0.13), dot); // 1 is ink: a wider cover means bigger dots
    // Pale leaves, blossom above all, keep a light sheet of dots in their shade, so a crown has some roundness.
    const shade: N = cover.max(mix(float(0.26), float(-0.08), smoothstep(0.64, 0.74, g))), petal: N = smoothstep(shade.add(0.13), shade.sub(0.13), dot).oneMinus();
    const flat: N = mix(tone.oneMinus(), bush.min(petal.max(smoothstep(0.55, 0.45, g))), leaf).clamp();
    // Outlines of the scenery are drawn with a pen, over the dots: black on light parts, scratched out in white, finer still, on dark ones.
    const pale: N = smoothstep(0.26, 0.34, mix(g, g.sub(0.12), leaf)).toVar(), pen: N = smoothstep(0.30, 0.55, lines).mul(pale), scrape: N = smoothstep(0.38, 0.62, lines.sub(leaf.mul(0.12))).mul(pale.oneMinus()).mul(0.92);
    return vec4(mix(mix(mix(INK, PAPER, flat), INK, pen), PAPER, scrape), l);
  })();
}
