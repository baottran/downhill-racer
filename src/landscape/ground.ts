// Ground colour shared by far terrain and the roadside, so the two never show a seam.
// Snow, hollows and sky shadow come from the baked terrain maps, looked up by world position, so both meshes read the same values.
import * as THREE from 'three/webgpu';
import { Fn, cameraPosition, float, fract, fwidth, mix, mx_noise_float, smoothstep, step, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { atmo, worldPos } from '../render/sky.ts';
import { track } from '../core/track.ts';
import { GROVE } from '../core/grove.ts';
import { PLAIN } from '../core/plain.ts';
import { scan, scanAll } from '../render/surfaces.ts';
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
/** Called once for each of the two shadow maps, which are multiplied together: hence the root. */
const sunHere: N = (bakedLight.w as N).max(1e-4).sqrt();
export const mountainShadow: N = (shadow: N) => shadow.mul(sunHere);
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
/** Dusk light comes mostly from the glowing side of the sky, which one overall sky colour misses. Slopes facing it are brighter and warmer, slopes
 *  facing away bluer. Works from how far the detailed normal leans off the smooth one, so it adds relief without changing the overall light. */
export function glowSide(base: N, detailed: N): N {
  const lean: N = detailed.sub(base).dot(atmo.glowDir as N).clamp(-0.6, 0.6);
  return vec3(1).add(vec3(1.15, 0.95, 0.70).mul(lean));
}

/** What the ground looks like at a point: colour and world-space normal. Shared by terrain, roadside and loose rocks, so they never show a seam.
 *  `far` leaves out the close-up scans, which have blurred to their average beyond a kilometre or so.
 *  `base` is the smooth normal. rockiness 0-1 pushes toward bare rock; snow -1 to 1 pushes away from or toward snow; 1 always covers. */
export function groundSurface(base: N, rockiness: N, snow: N, relief: N = float(1), far = false): { color: N; normal: N; cover: N; rock: N } {
  return track.snow ? winterGround(base, rockiness, snow, relief, far) : track.night ? passGround(base, rockiness, relief, far) : coastGround(base, rockiness, relief, far);
}
/** 1 under the redwoods. Matches grove() in core. */
export const underTrees: N = Fn(() => {
  const g = GROVE, p: N = worldPos;
  return smoothstep(g.wide, g.wide - g.soft, p.x.sub(g.x).abs()).mul(smoothstep(g.z0 - g.soft / 2, g.z0 + g.soft / 2, p.z)).mul(smoothstep(g.z1, g.z1 - g.soft, p.z));
})();
/** The same scan twice, at unrelated sizes and turned, swapped in soft patches: no repeat to spot on a whole hillside. */
function mixedScan(n: N, a: number, b: number, where: N): { tone: N; bump: N; height: N } {
  const c = 0.809, s = 0.588, p: N = worldPos, turn = (v: N): N => vec3(v.x.mul(c).sub(v.z.mul(s)), v.y, v.x.mul(s).add(v.z.mul(c))), back = (v: N): N => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
  const one = scanAll('rock', n, a), two = scanAll('rock', turn(n), b, turn(p).add(vec3(17, 5, 31))), k: N = smoothstep(0.38, 0.62, where);
  return { tone: mix(one.tone, two.tone, k), bump: mix(one.bump, back(two.bump), k), height: mix(one.height, two.height, k) };
}
/** Smooth noise 0-1 without a grid or a repeat, for the outlines of meadow, scrub and rock. */
const soft = (metres: number, seed: number): N => mx_noise_float((worldPos as N).div(metres).add(seed)).mul(0.5).add(0.5);
/** California coast at the end of summer: gold grass, dark scrub in the hollows, ochre earth where the hill has slipped, brown needles under the redwoods. */
function coastGround(base: N, rockiness: N, relief: N, far: boolean): { color: N; normal: N; cover: N; rock: N } {
  const p: N = worldPos, n: N = base, big: N = rockDetail(n, float(127)).toVar(), pick: N = soft(46, 3).toVar();
  const mid = mixedScan(n, 41, 67, pick), near = far ? { tone: float(1), height: float(0.5), bump: vec3(0) } as { tone: N; height: N; bump: N } : mixedScan(n, 5.2, 8.3, soft(11, 9));
  // Rain has cut the bare slopes into gullies that run straight down, wide ones with narrow ones inside. Slope from two neighbours.
  const cut = (at: N): N => { const w = mx_noise_float(at.div(60)).mul(2.2), g = (m: number, tall: number): N => mx_noise_float(vec3(at.x.div(m).add(w), at.y.div(tall), at.z.div(m).add(w))).abs(); return g(19, 160).mul(3.4).add(g(7, 70).mul(1.1)); };
  const gully: N = cut(p).toVar(), carve: N = vec3(cut(p.add(vec3(0.8, 0, 0))).sub(gully), 0, cut(p.add(vec3(0, 0, 0.8))).sub(gully)).div(0.8), distant = smoothstep(60, 260, (worldPos as N).sub(cameraPosition.sub(atmo.origin)).length());
  // Only bare rock is rough. Grass and earth lie smooth, with soft swells.
  const bareness = smoothstep(0.80, 0.60, n.y).max(rockiness).toVar(), bumpy: N = (near.bump as N).mul(0.7).add(mid.bump.mul(distant.mul(-0.38).add(0.55))).add(big.xyz.mul(0.30).mul(relief)).add(carve.mul(1.1)).mul(bareness.mul(0.88).add(0.12)).toVar();
  const rough: N = n.sub(bumpy).normalize().toVar(), up: N = rough.y;
  const blotch: N = soft(210, 1).toVar(), broad: N = soft(38, 5).toVar(), patch: N = broad.mul(0.65).add(soft(13, 7).mul(0.35)).toVar(), crumb: N = far ? broad : soft(4.3, 2).mul(0.6).add(tile.sample(p.xz.mul(1 / 17)).w.mul(0.4)).toVar();
  const fine: N = tile.sample(vec2(p.x.mul(0.8).sub(p.z.mul(0.6)), p.x.mul(0.6).add(p.z.mul(0.8))).mul(1 / 5.3)).w.mul(0.5).add(tile.sample(p.xz.mul(1 / 3.1)).w.mul(0.5)).toVar();
  const grass = mix(vec3(0.17, 0.115, 0.030), vec3(0.36, 0.235, 0.075), patch.mul(0.55).add(crumb.mul(0.45)).sub(0.25).mul(2).clamp()).mul(fine.mul(0.9).add(0.55));
  const fresh = mix(vec3(0.050, 0.075, 0.018), vec3(0.125, 0.150, 0.036), crumb.mul(0.6).add(fine.mul(0.4)));
  const scrub = mix(vec3(0.014, 0.024, 0.009), vec3(0.050, 0.066, 0.022), crumb.mul(0.7).add(fine.mul(0.5)).sub(0.1).clamp());
  const soil = mix(vec3(0.15, 0.070, 0.028), vec3(0.34, 0.175, 0.080), mid.height).mul(near.tone);
  // Rock lies in long tilted beds, rust and cream, wavering along the cliff.
  const beds: N = mx_noise_float(vec3(p.x.mul(0.012), p.y.add(p.x.mul(0.22)).add(pick.mul(9)).mul(0.16), p.z.mul(0.012))).mul(0.5).add(0.5);
  const stone = mix(mix(vec3(0.070, 0.056, 0.044), vec3(0.115, 0.060, 0.036), beds), mix(vec3(0.27, 0.205, 0.15), vec3(0.31, 0.19, 0.115), beds), big.w.mul(0.35).add(mid.height.mul(0.45)).add(beds.mul(0.3)).sub(0.10).clamp()).mul(smoothstep(0, 1.3, gully).mul(0.45).add(0.62)).mul(near.tone).mul(near.height.mul(0.8).add(0.6));
  const damp: N = bakedHollow.sub(0.5).mul(2.6).add(blotch.sub(0.5).mul(1.3)).add(patch.sub(0.5).mul(1.5)).add(crumb.sub(0.5).mul(0.55)).add(fine.sub(0.5).mul(0.35)).toVar();
  const meadow = mix(mix(grass, fresh, smoothstep(-0.25, 0.25, damp).mul(0.75)), scrub, smoothstep(0.08, 0.34, damp));
  const steep = smoothstep(0.80, 0.60, n.y.mul(0.7).add(up.mul(0.3)).add(patch.sub(0.5).mul(0.24)).add(fine.sub(0.5).mul(0.06)));
  const slip = smoothstep(0.90, 0.76, n.y.add(patch.sub(0.5).mul(0.3)).add(crumb.sub(0.5).mul(0.08)).add(damp.mul(0.05))).mul(0.75);
  const wild = mix(mix(meadow, soil, slip), stone, steep.max(rockiness));
  const litter = mix(vec3(0.022, 0.013, 0.008), vec3(0.085, 0.043, 0.022), crumb.mul(0.5).add(fine.mul(0.6))), moss = mix(litter, vec3(0.030, 0.052, 0.014), smoothstep(0.48, 0.66, patch.mul(0.6).add(crumb.mul(0.4))).mul(0.8));
  // South of the strait it is city: streets and roofs, green only on the hills and in the parks.
  const town = smoothstep(-4050, -4350, p.z).mul(smoothstep(-4600, -4000, p.x)), streets = mix(mix(vec3(0.13, 0.125, 0.12), vec3(0.30, 0.285, 0.27), crumb), scrub.mul(1.4), smoothstep(0.50, 0.62, blotch.add(smoothstep(110, 230, p.y).mul(0.3))));
  const shore = smoothstep(0.6, 3.4, p.y.add(crumb.mul(2)));
  return { color: mix(mix(wild, moss, underTrees), streets, town).mul(shore.mul(0.75).add(0.25)).mul(skyVisibility.mul(0.25).add(0.75)), normal: rough, cover: float(0), rock: steep.max(rockiness) };
}
/** Where petals lie: along the cherry trees of the pass, thinning out away from the road. 0-1. */
export const petals: N = track.night ? Fn(() => { const p: N = worldPos; return smoothstep(-570, -650, p.z).mul(smoothstep(-1150, -1060, p.z)).mul(smoothstep(-500, -390, p.x)).mul(smoothstep(90, -10, p.x)); })().toVar() : float(0);
/** Single petals, about a hand apart, where `petals` is high. */
export const petalSpecks = (share: N): N => { const q: N = (worldPos as N).xz.mul(5.5), id = q.floor(), h: N = fract(id.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453)), at = q.fract().sub(vec2(h.mul(9).fract(), h.mul(17).fract()).mul(0.5).add(0.25)); return step(share.oneMinus(), h).mul(smoothstep(0.24, 0.14, at.length())); };
/** 1 in the city, 0 on the mountain and in the fields at its foot. */
export const town: N = track.night ? Fn(() => { const p: N = worldPos; return smoothstep(PLAIN.foot + 130, PLAIN.foot + 330, p.x.add(mx_noise_float(p.div(260)).mul(160))).mul(smoothstep(46, 26, p.y)).mul(smoothstep(1.5, 4, p.y)); })().toVar() : float(0);
/** Light in the streets of the city: main roads and side streets, melting into an even glow far off. */
export const streetGlow: N = track.night ? Fn(() => {
  const p: N = (worldPos as N).xz, q = vec2(p.x.mul(0.97).add(p.y.mul(0.24)), p.y.mul(0.97).sub(p.x.mul(0.24))).toVar(), foot = fwidth(q).length().max(0.5).toVar();
  const lines = (every: number, wide: number): N => { const g = (v: N): N => smoothstep(float(wide / 2).add(foot), 0, v.div(every).fract().sub(0.5).abs().mul(every)).mul(float(wide / 2).div(foot.mul(0.6).add(wide / 2))); return g(q.x).max(g(q.y)); };
  const busy = mx_noise_float((worldPos as N).div(420)).mul(0.5).add(0.6);
  return vec3(1.0, 0.52, 0.20).mul(lines(170, 14).mul(1.5)).add(vec3(1.0, 0.70, 0.42).mul(lines(43, 6).mul(0.42))).add(vec3(0.030, 0.018, 0.016)).mul(busy).mul(town);
})() : vec3(0);
/** A Japanese mountain in spring, by moonlight: moss and bamboo grass, wet grey rock, needles under the cedars, petals under the cherries, flooded fields at the foot, snow on the great peak. */
function passGround(base: N, rockiness: N, relief: N, far: boolean): { color: N; normal: N; cover: N; rock: N } {
  const p: N = worldPos, n: N = base, big: N = rockDetail(n, float(127)).toVar(), mid = mixedScan(n, 41, 67, soft(46, 3)), near = far ? { tone: float(1), height: float(0.5), bump: vec3(0) } as { tone: N; height: N; bump: N } : mixedScan(n, 5.2, 8.3, soft(11, 9));
  const steep: N = smoothstep(0.80, 0.62, n.y.add(soft(38, 5).sub(0.5).mul(0.2))).max(rockiness).toVar(), rough: N = n.sub((near.bump as N).mul(0.7).add(mid.bump.mul(0.5)).add(big.xyz.mul(0.4).mul(relief)).mul(steep.mul(0.85).add(0.15))).normalize().toVar();
  const broad: N = soft(60, 1).toVar(), crumb: N = far ? broad : soft(4.3, 2).mul(0.6).add(tile.sample(p.xz.mul(1 / 17)).w.mul(0.4)).toVar(), fine: N = tile.sample(p.xz.mul(1 / 3.7)).w.toVar();
  const green = mix(vec3(0.020, 0.045, 0.026), vec3(0.075, 0.125, 0.050), crumb.mul(0.6).add(fine.mul(0.5)).add(broad.mul(0.3)).sub(0.25).clamp()), wood = mix(vec3(0.010, 0.022, 0.018), vec3(0.030, 0.055, 0.036), crumb); // woods cover the slopes further off
  const stone = mix(vec3(0.050, 0.056, 0.066), vec3(0.165, 0.170, 0.180), big.w.mul(0.5).add(mid.height.mul(0.5))).mul(near.tone).mul(near.height.mul(0.8).add(0.6));
  const litter = mix(mix(vec3(0.022, 0.014, 0.010), vec3(0.070, 0.040, 0.024), crumb.mul(0.5).add(fine.mul(0.6))), vec3(0.034, 0.062, 0.022), smoothstep(0.45, 0.62, crumb).mul(0.8));
  const lie = (petals as N).mul(smoothstep(0.25, 0.75, crumb.mul(0.7).add(fine.mul(0.4)))), distant = far ? float(1) : smoothstep(90, 420, p.sub(cameraPosition.sub(atmo.origin)).length());
  // Fields: squares of still water with grass banks between them.
  const field = p.xz.div(vec2(46, 30)).add(vec2(p.z.div(30).floor().mul(0.37), 0)), rim = field.fract().sub(0.5).abs(), pond = smoothstep(0.47, 0.455, rim.x).mul(smoothstep(0.46, 0.44, rim.y)).mul(smoothstep(0.985, 0.996, n.y)).mul(smoothstep(34, 24, p.y)).mul(step(p.z, -2300)).mul((town as N).oneMinus());
  const wild = mix(mix(green, wood, distant.mul(0.75)), stone, steep), snowy = smoothstep(980, 1240, p.y.add(big.w.sub(0.5).mul(420)).add(broad.sub(0.5).mul(260)));
  let c: N = mix(wild, litter, (underTrees as N).mul(steep.oneMinus()));
  c = mix(c, vec3(0.74, 0.44, 0.53), lie.mul(0.55).max(far ? 0 : petalSpecks((petals as N).mul(0.55)).mul(0.9)).mul(steep.oneMinus()));
  c = mix(c, vec3(0.012, 0.018, 0.034), pond); c = mix(c, vec3(0.032, 0.032, 0.040), town); c = mix(c, vec3(0.90, 0.93, 1.0), snowy);
  return { color: c.mul(skyVisibility.mul(0.25).add(0.75)), normal: mix(rough, n, pond.max(town)).normalize(), cover: float(0), rock: steep };
}
function winterGround(base: N, rockiness: N, snow: N, relief: N, far: boolean): { color: N; normal: N; cover: N; rock: N } {
  const p: N = worldPos, n: N = base;
  const big: N = rockDetail(n, float(83)).toVar(), mid = scanAll('rock', n, 34), plain = { tone: float(1), height: float(0.5), bump: vec3(0) } as { tone: N; height: N; bump: N }, near = far ? plain : scanAll('rock', n, 5.2), dark = far ? plain : scanAll('dark', n, 3.4);
  const steepness = smoothstep(0.93, 0.7, n.y).mul(0.75).add(0.25), bumpy: N = (near.bump as N).mul(0.85).add(mid.bump.mul(0.9)).add(big.xyz.mul(0.8).mul(relief)).mul(steepness.max(rockiness)).toVar();
  const rough: N = (n as N).sub(bumpy).normalize().toVar(), up: N = rough.y;
  const blotch = tile.sample(p.xz.mul(1 / 610)).w.toVar(), patch = tile.sample(p.xz.mul(1 / 97)).w.toVar(), crumb = tile.sample(p.xz.mul(1 / 13)).w.toVar();
  // Rock: cold grey, with long pale and dark beds. The scan brings the cracks, facets and lichen.
  const beds = tile.sample(vec2(p.x.add(p.z).mul(1 / 2300), p.y.add(blotch.mul(50)).mul(1 / 260))).z;
  const wet = smoothstep(0.50, 0.66, tile.sample(vec2(p.x.add(p.z).mul(1 / 31), p.y.mul(1 / 90))).w), scans: N = mix(near.tone, dark.tone.mul(0.62), wet.mul(0.8));
  const rock = mix(vec3(0.058, 0.063, 0.077), vec3(0.185, 0.192, 0.210), big.w.mul(0.6).add(beds.mul(0.4)).sub(0.30).mul(2.3).clamp()).mul(scans).mul(mid.height.mul(0.9).add(0.55));
  const heath = mix(vec3(0.022, 0.025, 0.020), vec3(0.072, 0.056, 0.034), patch.mul(0.7).add(crumb.mul(0.3))).mul(near.height.mul(0.9).add(0.55));
  const stones = mix(vec3(0.045, 0.047, 0.052), vec3(0.10, 0.10, 0.105), mid.height).mul(near.tone); // scree
  const steep = smoothstep(0.86, 0.68, n.y.mul(0.5).add(up.mul(0.5)).add(patch.sub(0.5).mul(0.12)));
  const low = mix(heath, stones, smoothstep(0.93, 0.80, up).mul(0.8).max(smoothstep(420, 760, p.y.add(blotch.sub(0.5).mul(300)))));
  const bare = mix(low, rock, steep.max(rockiness));
  // Snow: lies in hollows and gullies, thins out on ribs and steep faces, reaches further down in the high country. It fills the low parts of the rock first.
  const line = mix(float(0.40), float(0.0), smoothstep(20, 480, p.y)).sub(smoothstep(500, 1200, p.y).mul(0.26));
  const depth: N = bakedHollow.sub(0.5).mul(2.1).add(blotch.sub(0.5).mul(1.1)).add(patch.sub(0.5).mul(0.95)).add(crumb.sub(0.5).mul(0.35)).sub(near.height.sub(0.5).mul(0.42)).sub(mid.height.sub(0.5).mul(0.35)).sub(big.w.sub(0.5).mul(0.5))
    .sub(line).add(snow.max(0).mul(2.2)).add(snow.min(0)).sub(smoothstep(0.84, 0.58, up).mul(1.0)).toVar();
  const edge = fwidth(depth).mul(0.8).max(0.05), cover: N = smoothstep(edge.negate(), edge, depth.sub(0.02)).toVar();
  // Wind-shaped snow, seen from above: ripples a hand high and long soft drifts.
  // Wind has combed it: low ridges a couple of metres apart run across the slope, broken up by broad soft drifts.
  const wind = vec2(p.x.mul(0.8).add(p.z.mul(0.6)), p.z.mul(0.8).sub(p.x.mul(0.6))), comb = scan('snow', wind.add(vec2(patch, crumb).mul(1.5)).div(vec2(4.2, 15)));
  const drift = far ? plain : scanAll('snow', n, 2.3), swell = scan('snow', p.zx.div(41)), thin = smoothstep(0.5, 0.05, depth).mul(cover);
  const white = vec3(0.64, 0.73, 0.86).mul(patch.mul(0.12).add(0.92)).mul(drift.height.mul(0.22).add(0.89)).mul(comb.height.mul(0.30).add(0.85)).mul(mix(vec3(0.86, 0.93, 1.04), vec3(1.06, 1.02, 0.97), swell.height)).mul(thin.mul(-0.22).add(1));
  const snowy = n.sub(drift.bump.mul(0.75)).sub(vec3(comb.slope.x.mul(0.8).sub(comb.slope.y.mul(0.2)), 0, comb.slope.x.mul(0.6).add(comb.slope.y.mul(0.25))).mul(1.1)).sub(vec3(swell.slope.y, 0, swell.slope.x).mul(0.8)).sub(bumpy.mul(0.18)).normalize();
  // Dry crystals catch the light here and there, close to the camera only.
  const cell = p.xz.mul(26), id = cell.floor(), seed = fract(id.dot(vec2(12.9898, 78.233)).sin().mul(43758.5453)), glint = step(0.985, seed).mul(smoothstep(0.35, 0.1, cell.fract().sub(0.5).length())).mul(smoothstep(0.5, 0.15, fwidth(cell.x).add(fwidth(cell.y))));
  const lit: N = far ? white : white.mul(glowSide(n, snowy)).mul(glint.mul(1.6).add(1));
  const shore = smoothstep(1.0, 4.0, p.y.add(crumb.mul(2))); // wet, dark band at the waterline
  return { color: mix(bare, lit, cover).mul(shore.mul(0.7).add(0.3)).mul(skyVisibility.mul(0.2).add(0.8)), normal: (mix(rough, snowy, cover) as N).normalize(), cover, rock: steep.max(rockiness).mul(cover.oneMinus()) };
}

/** Heights for shaders, metres, as a filterable half-float texture of one level. */
export function heightTexture(l: TerrainLevel): THREE.DataTexture {
  const d = new Uint16Array(l.h.length); for (let i = 0; i < d.length; i++) d[i] = THREE.DataUtils.toHalfFloat(H_BASE + l.h[i] * H_STEP);
  const t = new THREE.DataTexture(d, l.nx, l.nz, THREE.RedFormat, THREE.HalfFloatType); t.unpackAlignment = 2;
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export { tile as detailTile };
