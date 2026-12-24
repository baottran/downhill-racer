// Ground colour shared by far terrain and the roadside, so the two never show a seam.
// Snow, hollows and sky shadow come from the baked terrain maps, looked up by world position, so both meshes read the same values.
import * as THREE from 'three/webgpu';
import { Fn, float, fwidth, mix, normalWorld, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { worldPos } from '../render/sky.ts';
import { H_BASE, H_STEP, type TerrainLevel } from './terrain.ts';
import { detailTexture } from './detail.ts';
type N = any;

// ---- Baked maps, finest first. Neutral until useBakedMaps() is called. ----
const flat = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; };
const flatHollow = () => { const t = new THREE.DataTexture(new Uint8Array([128]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t; };
const slots = [0, 1, 2].map(() => ({ light: texture(flat()) as N, hollow: texture(flatHollow()) as N, from: uniform(new THREE.Vector2(-1e5, -1e5)), size: uniform(new THREE.Vector2(2e5, 2e5)), cell: uniform(1) }));

export function useBakedMaps(levels: readonly TerrainLevel[]): void {
  levels.forEach((l, n) => {
    const { nx, nz, h, cell } = l, rgba = new Uint8Array(nx * nz * 4);
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) {
      const w = i ? k - 1 : k, e = i < nx - 1 ? k + 1 : k, a = j ? k - nx : k, b = j < nz - 1 ? k + nx : k;
      const dx = (h[e] - h[w]) * H_STEP / ((e - w) * cell), dz = (h[b] - h[a]) * H_STEP / ((b - a) / nx * cell), q = 127.5 / Math.hypot(dx, 1, dz);
      rgba[k * 4] = 127.5 - dx * q + 0.5; rgba[k * 4 + 1] = 127.5 - dz * q + 0.5; rgba[k * 4 + 2] = l.ao[k]; rgba[k * 4 + 3] = l.sun[k];
    }
    const make = (data: Uint8Array, format: THREE.PixelFormat) => {
      const t = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, nx, nz, format);
      t.unpackAlignment = 1; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
    };
    const s = slots[n];
    s.light.value = make(rgba, THREE.RGBAFormat); s.hollow.value = make(l.hollow, THREE.RedFormat);
    s.from.value.set(l.x, l.z); s.size.value.set(nx, nz); s.cell.value = cell;
  });
}
const lookup = (pick: 'light' | 'hollow'): N => Fn(() => {
  const at = (s: (typeof slots)[number]): N => (s[pick] as N).sample((worldPos as N).xz.sub(s.from).div(s.cell).add(0.5).div(s.size));
  const v: N = at(slots[2]).toVar();
  for (const s of [slots[1], slots[0]]) { // ease each finer map in over 60 m
    const a = (worldPos as N).xz.sub(s.from), b = (s.size as N).sub(1).mul(s.cell).sub(a);
    v.assign(mix(v, at(s), smoothstep(0, 60, a.x.min(a.y).min(b.x).min(b.y))));
  }
  return v;
})().toVar();
/** x, z of the ground normal (0-1), sky visibility, share of the low sun that reaches this spot. */
export const bakedLight: N = lookup('light');
const bakedHollow: N = lookup('hollow').x;
export const bakedNormal: N = Fn(() => { const n = bakedLight.xy.mul(2).sub(1); return vec3(n.x, float(1).sub(n.dot(n)).max(0.01).sqrt(), n.y).normalize(); })();
/** For any ground material: `m.receivedShadowNode = mountainShadow`. Lets far mountains block the last light. */
export const mountainShadow: N = (shadow: N) => shadow.mul(bakedLight.w);
export const skyVisibility: N = bakedLight.z;

// ---- Broken-rock detail, seen from above and from both sides, at two sizes ----
const tile = texture(detailTexture()) as N;
const planes: N = Fn(([n]: [N]) => { const w = n.abs().pow(4).max(0.0001); return w.div(w.x.add(w.y).add(w.z)); });
/** Bump (xyz) and height (w) of the rock at one size, in metres per repeat. Beds lie flat, so side views are stretched sideways. */
const rockDetail: N = Fn(([n, size]: [N, N]) => {
  const p: N = worldPos, w = planes(n), k = float(1).div(size);
  const x = tile.sample(vec2(p.z.mul(0.45), p.y).mul(k)), y = tile.sample(p.xz.mul(k)), z = tile.sample(vec2(p.x.mul(0.45), p.y).mul(k));
  const g = (t: N) => t.xy.mul(2).sub(1);
  const bump = vec3(0, g(x).y, g(x).x).mul(w.x).add(vec3(g(y).x, 0, g(y).y).mul(w.y)).add(vec3(g(z).x, g(z).y, 0).mul(w.z));
  return vec4(bump, x.z.mul(w.x).add(y.z.mul(w.y)).add(z.z.mul(w.z)));
});
/** Ground normal with rock relief, for the far terrain. */
export const reliefNormal: N = Fn(() => {
  const n: N = bakedNormal.toVar(), steep = smoothstep(0.93, 0.7, n.y).mul(0.75).add(0.25);
  const b = rockDetail(n, float(83)).xyz.mul(0.8).add(rockDetail(n, float(17)).xyz.mul(0.5)).mul(steep);
  return n.sub(b).normalize();
})();

/** rockiness 0-1 pushes toward bare rock; snow -1 to 1 pushes away from or toward snow; 1 always covers. */
export const groundColor: N = Fn(([rockiness, snow]: [N, N]) => {
  const p: N = worldPos, up: N = (normalWorld as N).y, n: N = (normalWorld as N);
  const big = rockDetail(n, float(83)).w, fine = rockDetail(n, float(17)).w;
  const blotch = tile.sample(p.xz.mul(1 / 610)).w, patch = tile.sample(p.xz.mul(1 / 97)).w, crumb = tile.sample(p.xz.mul(1 / 13)).w;
  // Rock: cold grey, darker in cracks, with long pale and dark beds.
  const beds = tile.sample(vec2(p.x.add(p.z).mul(1 / 2300), p.y.add(blotch.mul(50)).mul(1 / 260))).z;
  const grit = rockDetail(n, float(4.3)).w;
  const rock = mix(vec3(0.012, 0.015, 0.023), vec3(0.108, 0.114, 0.132), big.mul(0.6).add(beds.mul(0.4)).sub(0.30).mul(2.3).clamp()).mul(fine.mul(1.5).add(0.25)).mul(grit.mul(1.1).add(0.45));
  const heath = mix(vec3(0.022, 0.025, 0.020), vec3(0.072, 0.056, 0.034), patch.mul(0.7).add(crumb.mul(0.3))).mul(fine.mul(0.7).add(0.65));
  const stones = mix(vec3(0.045, 0.047, 0.052), vec3(0.10, 0.10, 0.105), fine); // scree
  const steep = smoothstep(0.86, 0.68, up.add(patch.sub(0.5).mul(0.12)));
  const low = mix(heath, stones, smoothstep(0.93, 0.80, up).mul(0.8).max(smoothstep(420, 760, p.y.add(blotch.sub(0.5).mul(300)))));
  const bare = mix(low, rock, steep.max(rockiness));
  // Snow: lies in hollows and gullies, thins out on ribs and steep faces, reaches further down in the high country.
  const line = mix(float(0.40), float(0.0), smoothstep(20, 480, p.y)).sub(smoothstep(500, 1200, p.y).mul(0.26));
  const cover = bakedHollow.sub(0.5).mul(2.1).add(blotch.sub(0.5).mul(1.1)).add(patch.sub(0.5).mul(0.95)).add(crumb.sub(0.5).mul(0.35)).sub(fine.sub(0.5).mul(0.45)).sub(big.sub(0.5).mul(0.5))
    .sub(line).add(snow.max(0).mul(2.2)).add(snow.min(0)).sub(smoothstep(0.84, 0.58, up).mul(1.0));
  const white = vec3(0.64, 0.73, 0.86).mul(patch.mul(0.12).add(0.92));
  const edge = fwidth(cover).mul(0.8).max(0.04); // crisp up close, an honest average far away: no sparkle
  const dry = mix(bare, white, smoothstep(edge.negate(), edge, cover.sub(0.02)));
  const shore = smoothstep(1.0, 4.0, p.y.add(crumb.mul(2))); // wet, dark band at the waterline
  return dry.mul(shore.mul(0.7).add(0.3)).mul(skyVisibility.mul(0.45).add(0.55));
});

/** Heights for shaders, metres, as a filterable half-float texture of one level. */
export function heightTexture(l: TerrainLevel): THREE.DataTexture {
  const d = new Uint16Array(l.h.length); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(H_BASE + l.h[i] * H_STEP);
  const t = new THREE.DataTexture(d, l.nx, l.nz, THREE.RedFormat, THREE.HalfFloatType); t.unpackAlignment = 2;
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export { tile as detailTile };
