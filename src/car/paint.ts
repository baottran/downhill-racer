// How the 86 is painted: gloss that mirrors the sky, windows you can see into, ribbed lamps. In the cartoon look, the same with drawn edges.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, float, Fn, If, mix, modelWorldMatrixInverse, mx_noise_float, normalWorld, output, positionGeometry, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';
import { drips, manga } from '../render/manga.ts';
import { asPicked, cartoon, celFlat } from '../render/cartoon.ts';
import { keepSharp } from '../render/pipeline.ts';
import { atmo, skyBase } from '../render/sky.ts';

type N = any;
type P3 = [number, number, number];
/** What a part is made of, per vertex. */
export const KIND = { paint: 0, glass: 1, lens: 2 };

/** Fine upright ribs, as moulded into lamp glass. */
export const ribs: N = (positionGeometry as N).x.mul(420).sin().mul(0.5).add(0.5).mul((positionGeometry as N).y.mul(210).sin().mul(0.25).add(0.75));

/** The cabin behind the glass, worked out per point: follow the line of sight in, past seats and driver, and out through another window. */
const cabin: N = Fn(() => {
  const p: N = positionGeometry, eye: N = (modelWorldMatrixInverse as N).mul(vec4(cameraPosition, 1)).xyz, d: N = p.sub(eye).normalize().add(1e-4).toVar();
  const t: N = vec3(-0.62, 0.80, -0.66).sub(p).div(d).max(vec3(0.62, 1.25, 1.45).sub(p).div(d)).toVar(), end = t.x.min(t.y).min(t.z), e: N = p.add(d.mul(end)).toVar();
  const within = (v: N, a: number, b: number): N => smoothstep(a - 0.012, a + 0.012, v).mul(smoothstep(b + 0.012, b - 0.012, v));
  const sides = within(e.y, 0.92, 1.19).mul(within(e.z, -0.46, 0.44).add(within(e.z, 0.57, 1.15))), ends = within(e.y, 0.93, 2).mul(smoothstep(-0.05, -0.09, e.z).add(smoothstep(0.80, 0.86, e.z)));
  const world: N = (positionWorld as N).sub(cameraPosition).normalize(), beyond = mix((atmo.horizon as N).mul(0.15), skyBase(vec3(world.x, world.y.max(0.02), world.z)).mul(vec3(0.34, 0.39, 0.41)), smoothstep(-0.10, 0.02, world.y));
  let c: N = mix((atmo.horizon as N).mul(vec3(0.030, 0.026, 0.028)), beyond, sides.add(ends).clamp());
  const put = (at: P3, size: P3, tone: number) => { const q: N = p.sub(vec3(...at)).div(vec3(...size)), v: N = d.div(vec3(...size)), near: N = q.add(v.mul(q.dot(v).negate().div(v.dot(v)).max(0))).length(); c = mix(c, (atmo.horizon as N).mul(tone), smoothstep(1.05, 0.95, near)); };
  put([0, 0.84, 1.02], [0.56, 0.12, 0.10], 0.009); put([0, 0.85, -0.50], [0.62, 0.075, 0.16], 0.012);
  for (const x of [-0.33, 0.33]) { put([x, 0.86, 0.38], [0.20, 0.21, 0.07], 0.014); put([x, 1.085, 0.40], [0.105, 0.055, 0.045], 0.017); }
  put([0.33, 0.87, 0.24], [0.21, 0.13, 0.12], 0.025); put([0.33, 1.075, 0.21], [0.080, 0.105, 0.095], 0.032); // right-hand drive
  return c;
})();

export function carPaint(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), paint: N = attribute('paint', 'vec3'), rough: N = attribute('rough', 'float'), kind: N = attribute('kind', 'float'), g: N = positionGeometry;
  const glass = kind.sub(1).abs().mul(-4).add(1).clamp(), lens = kind.sub(2).abs().mul(-4).add(1).clamp(), eye: N = (positionWorld as N).sub(cameraPosition).normalize(), n: N = normalWorld, facing: N = n.dot(eye.negate()).clamp();
  const r: N = eye.sub(n.mul(eye.dot(n).mul(2))).add(vec3(1e-4, 0, 1e-4)).toVar(), edge = facing.oneMinus().pow(5), gloss = smoothstep(0.52, 0.16, rough);
  // Sky above, road and hills below, and the sun where it falls.
  const line = mx_noise_float(vec3(r.x.mul(3), 0, r.z.mul(3))).mul(0.05), sky: N = skyBase(vec3(r.x, r.y.max(0.015), r.z)), low: N = (atmo.horizon as N).mul(vec3(0.17, 0.13, 0.115)), above = r.y.sub(line);
  const sun: N = (atmo.glow as N).mul(r.normalize().dot(atmo.glowDir as N).max(0).pow(60)), mirror: N = mix(low, sky, smoothstep(-0.05, 0.10, above)).add(sun.mul(1.6)), drawn: N = mix(low, sky, smoothstep(-0.012, 0.012, above)).add(sun.mul(0.8));
  let inside: N = vec3(0); inside = Fn(() => { const c: N = vec3(0).toVar(); If(glass.greaterThan(0.5), () => { c.assign(cabin); }); return c; })().toVar();
  const dust = smoothstep(0.46, 0.17, g.y).mul(mx_noise_float(g.mul(vec3(5, 9, 3))).mul(0.5).add(0.5)).mul(0.16).mul(lens.oneMinus());
  m.colorNode = mix(paint.mul(mix(float(1), ribs.mul(0.55).add(0.55), lens)), vec3(0.16, 0.12, 0.085), dust).mul(glass.oneMinus());
  m.roughnessNode = rough.add(dust.mul(1.5)).clamp(0.05, 1);
  const shine = edge.mul(0.80).add(0.075);
  m.emissiveNode = mix(mirror.mul(shine).mul(gloss).mul(dust.mul(-3).add(1)).add(paint.mul(atmo.horizon as N).mul(lens).mul(0.10)), inside.add(mirror.mul(edge.mul(0.85).add(0.085))), glass);
  // Drawn: flat tones, a clean-edged reflection, and two slanting glints on every window.
  const flat: N = celFlat(float(0.9), float(0), 0.05).mul(mix(float(1), ribs.mul(0.3).add(0.8), lens)), slant = g.y.mul(1.25).add(g.z.mul(0.62)).add(g.x.mul(0.30)).add(eye.x.mul(0.25)).mul(2.1).fract();
  const glint = smoothstep(0.30, 0.31, slant).mul(smoothstep(0.46, 0.45, slant)).add(smoothstep(0.50, 0.51, slant).mul(smoothstep(0.55, 0.54, slant))), light: N = paint.dot(vec3(0.33, 0.33, 0.33));
  const body: N = asPicked(flat.mul(mix(vec3(1), mix(vec3(0.86, 0.82, 0.93), vec3(1), smoothstep(-0.012, 0.012, above)), gloss.mul(light.clamp())))).add(drawn.mul(gloss).mul(edge.mul(0.5).add(mix(float(0.13), float(0.015), smoothstep(0.05, 0.4, light)))));
  const pane: N = inside.mul(0.95).add(vec3(0.010, 0.012, 0.026)).add(drawn.mul(edge.mul(0.6).add(0.07))).add((atmo.horizon as N).mul(glint).mul(0.10));
  // Manga: a white car with ink run down its sides, and windows all but black.
  const inkRun: N = drips(g).mul(lens.oneMinus()).mul(0.9), plain: N = mix(body.mul(inkRun.oneMinus()), pane.mul(mix(float(1), float(0.45), manga)).add((manga as N).mul(glint).mul(0.45)), glass);
  m.outputNode = mix(output as N, (vec4 as N)(plain, 1), cartoon) as N; m.mrtNode = keepSharp; return m;
}
