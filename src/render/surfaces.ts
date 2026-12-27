// Photo-scanned surfaces (public/scans, made by tools/pack-scans.py). Each one adds only variation: the game picks the tint.
// All live in two layered textures, so any material can use any of them for two texture slots.
import { asset } from '../core/asset.ts';
import * as THREE from 'three/webgpu';
import { int, texture, vec2, vec3 } from 'three/tsl';
import { worldPos } from './sky.ts';

type N = any;
const NAMES = ['rock', 'dark', 'snow', 'crust', 'asphalt', 'gravel', 'cloth'] as const, SIZE = 1024;
export type Surface = (typeof NAMES)[number];

const layers = (fill: number[]) => {
  const data = new Uint8Array(SIZE * SIZE * 4 * NAMES.length); new Uint32Array(data.buffer).fill(new Uint32Array(new Uint8Array(fill).buffer)[0]);
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, NAMES.length);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  return t;
};
const tones = layers([128, 128, 128, 255]), shapes = layers([128, 128, 128, 255]);

/** Fills the textures. A missing file leaves that surface plain, and the game still runs. */
export async function loadSurfaces(progress?: (share: number) => void): Promise<void> {
  let done = 0;
  const cv = new OffscreenCanvas(SIZE, SIZE), g = cv.getContext('2d', { willReadFrequently: true })!;
  const files = NAMES.flatMap((n, i) => [[`${n}-c`, tones, i], [`${n}-s`, shapes, i]] as const);
  const pictures = await Promise.all(files.map(async ([f]) => { const r = await fetch(asset(`scans/${f}.webp`)); if (!r.ok) throw new Error(`${f}: ${r.status}`); return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' }); }).map((p) => p.catch((e) => { console.warn('Surface missing:', e); return null; }).finally(() => progress?.(++done / files.length))));
  pictures.forEach((p, k) => { if (!p) return; g.drawImage(p, 0, 0); (files[k][1].image.data as Uint8Array).set(g.getImageData(0, 0, SIZE, SIZE).data, files[k][2] * SIZE * SIZE * 4); p.close(); });
  tones.needsUpdate = shapes.needsUpdate = true;
}

/** tone: colour around 1. slope: how the height changes along u and v. */
export function scan(name: Surface, uv: N): { tone: N; slope: N; height: N } {
  const layer = int(NAMES.indexOf(name)), c: N = (texture(tones, uv) as N).depth(layer).rgb, s: N = (texture(shapes, uv) as N).depth(layer).xyz.toVar();
  return { tone: c.mul(c).mul(4), slope: vec2(s.x.mul(-2).add(1.004), s.y.mul(2).sub(1.004)), height: s.z };
}
/** The scan laid over any shape from three sides. `size` is metres per repeat. bump: world-space height gradient, to subtract from the normal. */
export function scanAll(name: Surface, n: N, size: number, at: N = worldPos): { tone: N; bump: N; height: N } {
  const w0: N = n.abs().pow(5).max(0.0001), w: N = w0.div(w0.x.add(w0.y).add(w0.z)).toVar(), p: N = at.div(size);
  const x = scan(name, vec2(p.z, p.y.negate())), y = scan(name, p.xz.add(0.37)), z = scan(name, vec2(p.x.add(0.61), p.y.negate()));
  return {
    tone: x.tone.mul(w.x).add(y.tone.mul(w.y)).add(z.tone.mul(w.z)),
    height: x.height.mul(w.x).add(y.height.mul(w.y)).add(z.height.mul(w.z)),
    bump: vec3(0, x.slope.y.negate(), x.slope.x).mul(w.x).add(vec3(y.slope.x, 0, y.slope.y).mul(w.y)).add(vec3(z.slope.x, z.slope.y.negate(), 0).mul(w.z)),
  };
}
