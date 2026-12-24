// Seamless broken-rock texture: red/green = slope, blue = height (cracks low, faces high), alpha = soft blotches.
// Being a mipmapped texture, it melts to an even tone in the distance and does not shimmer.
import * as THREE from 'three/webgpu';

export const DETAIL_SIZE = 512;

export function detailTexture(): THREE.DataTexture {
  const S = DETAIL_SIZE, hash = (x: number, y: number, s: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const noise = (x: number, y: number, cells: number, seed: number) => { // repeats every `cells`
    const X = x * cells / S, Y = y * cells / S, i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b);
    const g = (p: number, q: number) => hash(((i + p) % cells + cells) % cells, ((j + q) % cells + cells) % cells, seed);
    return (g(0, 0) * (1 - u) + g(1, 0) * u) * (1 - v) + (g(0, 1) * (1 - u) + g(1, 1) * u) * v;
  };
  const h = new Float32Array(S * S), soft = new Float32Array(S * S);
  for (let y = 0, k = 0; y < S; y++) for (let x = 0; x < S; x++, k++) {
    const wx = x + (noise(x, y, 6, 1) - 0.5) * 60, wy = y + (noise(x, y, 6, 2) - 0.5) * 60;
    let v = 0, a = 0.5;
    for (let o = 0, c = 5; o < 6; o++, c *= 2, a *= 0.55) { const r = 1 - Math.abs(2 * noise(wx, wy, c, 10 + o) - 1); v += a * (o < 3 ? 1 - r * r * r : noise(wx, wy, c, 10 + o)); }
    h[k] = v;
    soft[k] = noise(x, y, 7, 30) * 0.5 + noise(x, y, 15, 31) * 0.28 + noise(x, y, 37, 32) * 0.22;
  }
  const range = (a: Float32Array) => { let m = 0, q = 0; for (const v of a) m += v; m /= a.length; for (const v of a) q += (v - m) ** 2; q = Math.sqrt(q / a.length); return (v: number) => 0.5 + (v - m) / q * 0.17; };
  const rh = range(h), rs = range(soft), out = new Uint8Array(S * S * 4), at = (x: number, y: number) => rh(h[((y + S) % S) * S + (x + S) % S]);
  for (let y = 0, k = 0; y < S; y++) for (let x = 0; x < S; x++, k++) out.set([
    127.5 + 127 * Math.max(-1, Math.min(1, (at(x + 1, y) - at(x - 1, y)) * 2.2)), 127.5 + 127 * Math.max(-1, Math.min(1, (at(x, y + 1) - at(x, y - 1)) * 2.2)),
    255 * Math.max(0, Math.min(1, rh(h[k]))), 255 * Math.max(0, Math.min(1, rs(soft[k])))], k * 4);
  const t = new THREE.DataTexture(out, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
