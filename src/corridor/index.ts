// Everything within reach of the road: asphalt, paint, rails, posts, rock, snowbanks.
import * as THREE from 'three/webgpu';
import { attribute, float, cameraViewMatrix, normalWorldGeometry, vec4, positionWorld, cameraPosition, texture, vec2, vec3, mix, smoothstep, fract, max, normalWorld, normalize, reflect as reflectNode, mx_noise_float, fwidth, step, mrt, velocity } from 'three/tsl';
import type { EdgeType, RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { quality, type Settings } from '../core/settings.ts';
import { atmo, skyBase, worldPos } from '../render/sky.ts';
import { glowSide, groundSurface, mountainShadow, skyVisibility } from '../landscape/ground.ts';
import { contactShade, headlight, lightAim, setContact } from './contact.ts';
import { manga, roadStrokes } from '../render/manga.ts';
import { cartoon } from '../render/cartoon.ts';
import { detail, GRAIN } from '../render/detail.ts';
import { aimAir } from '../render/air.ts';
import { dampFrom, mirrored, reflection } from '../render/mirror.ts';
import { scan, scanAll } from '../render/surfaces.ts';
import { buildProps, loadProps } from './props.ts';
import { clamp, fbm, lerp, noise3, rng, smoothstep as ss } from '../core/noise.ts';
import { HALF_WIDTH } from '../core/road.ts';
import { asphaltTextures } from './asphalt.ts';
import { buildGates } from './gates.ts';
import { buildRush } from './rush.ts';
import { track } from '../core/track.ts';
import { cover, LAMP_EVERY, roadLight, STREET_EVERY } from '../core/galleries.ts';
type N = any;
const reflect: N = reflectNode;

const CHUNK = 100;
const BEYOND = [0.08, 0.2, 0.36, 0.54, 0.74, 0.96, 1.2, 1.45, 1.7, 1.95, 2.2, 2.5, 3, 3.8, 5, 6.8, 9.2, 12.5, 17, 23, 31];

export function createCorridor(view: View, road: RoadQuery, terrain: TerrainQuery, settings: Settings): System {
  let unwatch = () => {}; const aim = new THREE.Vector3();
  const group = new THREE.Group();

  function grid(rows: number, cols: number, at: (r: number, c: number, out: number[]) => void, extra: Record<string, { size: number; fn: (r: number, c: number) => number[] }>, centre: THREE.Vector3, flip: boolean): THREE.BufferGeometry {
    // One spare row at each end, so normals match across chunks.
    const R = rows + 2, all = new Float32Array(R * cols * 3), v: number[] = [0, 0, 0];
    for (let r = 0; r < R; r++) for (let c = 0; c < cols; c++) { at(r - 1, c, v); all.set([v[0] - centre.x, v[1] - centre.y, v[2] - centre.z], (r * cols + c) * 3); }
    const pos = new Float32Array(rows * cols * 3), nor = new Float32Array(rows * cols * 3);
    const g = (r: number, c: number, k: number) => all[(r * cols + c) * 3 + k];
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = (r * cols + c) * 3, c0 = Math.max(0, c - 1), c1 = Math.min(cols - 1, c + 1);
      for (let k = 0; k < 3; k++) pos[i + k] = g(r + 1, c, k);
      a.set(g(r + 2, c, 0) - g(r, c, 0), g(r + 2, c, 1) - g(r, c, 1), g(r + 2, c, 2) - g(r, c, 2));
      b.set(g(r + 1, c1, 0) - g(r + 1, c0, 0), g(r + 1, c1, 1) - g(r + 1, c0, 1), g(r + 1, c1, 2) - g(r + 1, c0, 2));
      b.cross(a).normalize(); if (flip) b.negate();
      nor.set([b.x, b.y, b.z], i);
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const p = r * cols + c, q = p + cols;
      if (flip) idx.push(p, q, p + 1, p + 1, q, q + 1); else idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    for (const [name, { size, fn }] of Object.entries(extra)) {
      const d = new Float32Array(rows * cols * size);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) d.set(fn(r, c), (r * cols + c) * size);
      geo.setAttribute(name, new THREE.BufferAttribute(d, size));
    }
    geo.setIndex(idx);
    return geo;
  }

  function roadMaterial(): THREE.Material {
    const tex = asphaltTextures(), m = new THREE.MeshStandardNodeMaterial();
    const rd: N = attribute('aRoad', 'vec2'), d = rd.x, s = rd.y; // metres across, metres along this chunk
    const lit: N = attribute('aLit', 'vec3'), roofed = lit.x, street: N = lit.y.max(0), lantern: N = lit.y.negate().max(0), chunk = lit.z;
    const fine: N = texture(tex.grain, vec2(d, s).mul(0.5)), wear: N = texture(tex.wear, vec2(d.div(12.5).add(0.5), s.div(25)));
    const patch = mx_noise_float(worldPos.mul(vec3(0.11, 0, 0.11))).mul(0.5).add(0.5);
    // Tyre tracks are polished darker and smoother.
    const tracks = smoothstep(0.55, 0.0, d.abs().sub(1.75).abs().sub(0.35).max(0));
    // Joints, tar seams and repaired squares run across the road, so there is always something coming at you.
    const cell = s.div(8.3333).floor(), odd = fract((cell.add(chunk.mul(12)).mul(12.9898).add(4.1)).sin().mul(43758.5)), odd2 = fract(odd.mul(57.31));
    const along = fract(s.div(8.3333)).mul(8.3333), wander = mx_noise_float(worldPos.mul(vec3(0.9, 0, 0.9))).mul(0.22);
    const seam = smoothstep(0.10, 0.045, along.sub(odd.mul(5).add(1.5)).sub(wander).abs()).mul(step(odd2, 0.75));
    const mend = step(0.55, odd2).mul(smoothstep(0.0, 0.06, along.sub(0.6))).mul(smoothstep(0.0, 0.06, odd.mul(4).add(2.6).sub(along))).mul(smoothstep(0.0, 0.05, d.mul(odd.sub(0.5).sign()).sub(0.25))).mul(smoothstep(0.0, 0.05, float(3.0).sub(d.abs())));
    // Scanned asphalt laid twice, turned and at another size, and swapped in broad patches, so its cracks never line up into a pattern.
    const one = scan('asphalt', vec2(d, s).div(3.1)), two = scan('asphalt', vec2(s, d).div(3.7).add(0.31)), swap: N = smoothstep(0.44, 0.56, patch).toVar(), stone: N = mix(one.tone, two.tone, swap), dent: N = mix(one.slope, vec2(two.slope.y, two.slope.x), swap);
    const base = vec3(0.050, 0.056, 0.070).mul(stone.mul(0.9).add(0.1)).mul(mend.mul(odd.mul(1.1).sub(0.5)).add(1)).mul(seam.mul(-0.75).add(1)).mul(fine.r.mul(1.1).add(0.42)).mul(patch.mul(0.45).add(0.78)).mul(tracks.mul(-0.16).add(1)).mul(wear.r.mul(1.0).add(0.0));
    const pool = (every: number, size: number): N => { const q = fract(s.div(every).add(0.5)).sub(0.5).mul(every / size); return q.mul(q).negate().exp(); };
    const aa = fwidth(d).max(0.004);
    const line = (c: number, w: number): N => smoothstep(float(w / 2).add(aa), float(w / 2).sub(aa), d.sub(c).abs());
    const dashes = step(fract(s.div(12.5)), 0.32);
    const paint = max(max(line(-3.32, 0.12), line(3.32, 0.12)), track.snow ? line(0, 0.11).mul(dashes) : line(-0.105, 0.085).add(line(0.105, 0.085))).mul(smoothstep(0.16, 0.42, fine.r.mul(0.55).add(wear.g.mul(0.5))));
    // Meltwater: thin, dark and shiny, mostly near the edges.
    const wetN = mx_noise_float(worldPos.mul(vec3(0.34, 0, 0.34)).add(40)).mul(0.7).add(mx_noise_float(worldPos.mul(vec3(1.3, 0, 1.3))).mul(0.18)).add(mx_noise_float(worldPos.mul(vec3(0.03, 0, 0.03)).add(9)).mul(0.35));
    const puddle = smoothstep(0.44, 0.56, wetN.add(smoothstep(2.0, 3.6, d.abs()).mul(0.16))).mul(smoothstep(0.8, 0.3, fine.r)).mul(track.snow ? 0.9 : 0);
    const surface = mix(mix(base, track.snow ? vec3(0.62, 0.64, 0.66) : mix(vec3(0.72, 0.36, 0.025), vec3(0.66, 0.65, 0.61), step(1, d.abs())), paint.mul(0.88)), base.mul(0.45), puddle);
    // Realistic look: rain or meltwater lying in the low parts of the scanned surface, deepest in broad patches and worn wheel tracks.
    const pond = smoothstep(track.night ? -0.30 : 0.0, track.night ? 0.42 : 0.5, wetN.add(tracks.mul(0.10)).add(seam.mul(0.2))), damp: N = (mirrored as N).mul(pond.mul(0.75).add(0.25)).mul(track.night ? 1 : 0.8).toVar(), film: N = damp.mul(smoothstep(1.25, 0.55, stone.g.mul(0.6).add(fine.r.mul(0.6)))).mul(paint.mul(-0.4).add(1)).clamp().toVar();
    m.colorNode = surface.mul(damp.mul(-0.38).add(1)).mul(roofed.mul(-0.62).add(1)).mul(contactShade);
    // Cartoon: broad flat sheets of meltwater that throw the last glow back at you.
    const sheet: N = smoothstep(0.10, 0.14, wetN.add(patch.sub(0.5).mul(0.25))).mul(cartoon).mul(roofed.oneMinus()).mul(track.snow ? 1 : 0);
    if (!track.snow) (m as N).receivedShadowNode = mountainShadow; // shade and sun pools under the trees
    m.aoNode = roofed.mul((cartoon as N).oneMinus()).mul(-0.85).add(1); // no open sky to mirror under a roof
    m.roughnessNode = mix(mix(float(0.92).sub(tracks.mul(0.14)).sub(stone.g.sub(0.8).mul(0.16)).sub(mend.mul(0.10)).add(seam.mul(-0.25)).sub(paint.mul(0.22)).clamp(0.3, 1), float(0.34), film.mul(0.85)), float(0.16), puddle);
    const far = smoothstep(4, 45, (positionWorld as N).sub(cameraPosition).length());
    const grain: N = (texture(tex.normal, vec2(d, s).mul(0.5)) as N).xy.mul(2).sub(1), t = vec2(grain.x.negate(), grain.y.negate()).mul(0.45).add(dent.mul(0.8)).mul(float(1).sub(far)).mul(float(1).sub(puddle));
    const across: N = attribute('aAcross', 'vec3'), ahead: N = across.cross(normalWorldGeometry as N).negate();
    m.normalNode = (cameraViewMatrix as N).mul(vec4((normalWorldGeometry as N).sub(across.mul(t.x)).sub(ahead.mul(t.y)), 0)).xyz.normalize();
    const eye = normalize((positionWorld as N).sub(cameraPosition)), r = reflect(eye, normalWorld);
    const fres = float(1).sub(max((normalWorld as N).dot(eye.negate()), 0)).pow(5);
    // Sky sheen: strong in puddles, faint at grazing angles everywhere.
    const toGlow: N = r.dot((atmo.glowDir as N)).max(0), shine: N = mix(atmo.zenith, (atmo.glow as N).mul(0.55), toGlow.pow(5)).mul(sheet).mul(0.55);
    const metres: N = (positionWorld as N).sub(cameraPosition).length(), pictured: N = reflection(mix(float(0.75), float(0.12), film.max(puddle)), t.mul(0.018), metres), water: N = film.mul(0.9).max(puddle.mul((mirrored as N).min(1))).mul(fres.mul(1.25).add(0.05)).mul(pictured.a).toVar();
    m.emissiveNode = pictured.rgb.mul(water).add(shine).add(skyBase(vec3(r.x, r.y.abs(), r.z)).mul(fres.mul(mix(float(0.14), float(0.8), puddle)).add(puddle.mul(0.02)).mul(water.sign().mul(pictured.a).mul(film.max(puddle)).oneMinus())).mul(roofed.mul(-0.8).add(1)).add(surface.mul(vec3(1.0, 0.58, 0.25)).mul(
      // Lamplight: a gentle ripple in the galleries (hard pools would flash about three times a second), pools under the street lamps.
      roofed.mul(pool(LAMP_EVERY, 5).mul(0.35).add(0.65)).mul(3.0).add(street.mul(pool(STREET_EVERY, 4.6)).mul(smoothstep(6.5, 0, d.add(2).abs())).mul(3.4))
      .add(lantern.mul(pool(STREET_EVERY / 2, 3.0)).mul(smoothstep(0.6, 4.2, d.abs()).mul(0.75).add(0.25)).mul(3.6))))).add(surface.mul(headlight));
    // Manga: pale asphalt with brush strokes running along it. The fourth velocity value tells the print which part is road.
    const plain: N = m.colorNode, lit2: N = m.emissiveNode, strokes: N = roadStrokes(d, s.add(chunk.mul(CHUNK))), white: N = paint.mul((manga as N));
    m.colorNode = mix(plain, plain.mul(1.5), manga).mul(strokes.oneMinus()); m.emissiveNode = mix(lit2, lit2.add(vec3(track.night ? 0.075 : 0.10)).add(white.mul(0.5)).mul(strokes.mul(white.oneMinus()).oneMinus()), manga);
    m.mrtNode = mrt({ velocity: vec4(velocity as N, 0, mix(float(1), float(0.75), manga)) }) as N;
    return m;
  }

  function sideMaterial(): THREE.Material {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
    const k: N = attribute('aKind', 'vec3'); // rockiness, snow bias, gravel
    const p: N = worldPos, g2 = mx_noise_float(p.mul(2.3)).mul(0.5).add(0.5), base: N = (normalWorldGeometry as N).normalize();
    const ground = groundSurface(base, k.x, k.y, float(0.3)), grit = scan('gravel', p.xz.div(1.9)), crust = scanAll('crust', base, 2.6), lumps = scanAll('crust', base, 13), bank: N = attribute('aBank', 'float');
    // Verge: scanned gravel with dirt worked into it. Ploughed banks: lumps of old snow and road dirt.
    const gravel = mix(vec3(0.050, 0.050, 0.054), vec3(0.092, 0.089, 0.086), g2).mul(grit.tone).mul(track.snow || track.night ? vec3(1) : vec3(1.75, 1.35, 0.95));
    // Crumbly where the plough threw it, smooth where the wind has packed it, with faint layers from each snowfall.
    const crumbly = smoothstep(0.35, 0.75, mx_noise_float(p.mul(vec3(0.33, 0.8, 0.33))).mul(0.6).add(lumps.height.mul(0.5)).add(0.2)), layers = mx_noise_float(vec3(p.x.mul(0.12), p.y.mul(3.6).add(g2.mul(0.8)), p.z.mul(0.12)));
    const bankNormal: N = base.sub(crust.bump.mul(crumbly.mul(0.55).add(0.08))).sub(lumps.bump.mul(1.0)).sub(vec3(0, 1, 0).mul(layers.mul(0.12))).normalize().toVar();
    const dirty = mix(vec3(0.62, 0.70, 0.82), vec3(0.40, 0.43, 0.49), smoothstep(0.45, 0.15, crust.height).mul(crumbly).mul(0.6)).mul(crust.tone.mul(0.25).add(0.75)).mul(layers.mul(0.10).add(1)).mul(glowSide(base, bankNormal));
    const slush: N = bank.mul(smoothstep(0.25, 0.75, bank.mul(0.75).add(crust.height.mul(0.5)))).toVar();
    // Damp streaks running down the face.
    const damp = smoothstep(0.12, 0.45, mx_noise_float(vec3(p.x.mul(0.5), p.y.mul(0.05), p.z.mul(0.5)))).mul(ground.rock);
    const spot: N = attribute('aRoofed', 'vec3'), roofed: N = spot.x;
    m.colorNode = mix(mix(ground.color.mul(float(1).sub(damp.mul(0.45))), dirty, slush), gravel, k.z).mul(roofed.mul(-0.6).add(1)).mul(contactShade);
    const flat = (s: N, by: number): N => base.sub(vec3(s.slope.x, 0, s.slope.y).mul(by)).normalize();
    m.normalNode = (cameraViewMatrix as N).mul(vec4((mix(mix(ground.normal, bankNormal, slush), flat(grit, 0.8), k.z) as N), 0)).xyz.normalize();
    // Lamp pools climb the wall beside each gallery lamp, and snow at the foot of a face throws cold light back up it.
    const q = fract(spot.y.add(0.5)).sub(0.5).mul(LAMP_EVERY / 4.5), poolLight = q.mul(q).negate().exp().mul(0.6).add(0.4);
    const bounce = base.y.oneMinus().clamp().mul(spot.z).mul(roofed.oneMinus()).mul(ground.cover.oneMinus()).mul(0.32);
    m.emissiveNode = ground.color.mul(vec3(1.0, 0.58, 0.25).mul(roofed).mul(poolLight).mul(1.05).add((atmo.horizon as N).mul(bounce)).add(headlight));
    m.roughnessNode = mix(float(1), float(0.45), damp);
    (m as N).receivedShadowNode = mountainShadow; m.aoNode = mix(float(1), skyVisibility, 0.55); // same baked light as the terrain it meets
    return m;
  }

  function railStrip(s0: number, s1: number, side: -1 | 1, centre: THREE.Vector3): THREE.BufferGeometry {
    // W-beam profile: [height, how far it bulges toward the road]
    const prof = [[0.44, 0], [0.47, 0.035], [0.52, 0.07], [0.56, 0.07], [0.595, 0.02], [0.63, 0.07], [0.67, 0.07], [0.72, 0.035], [0.75, 0], [0.74, -0.03], [0.44, -0.03]];
    const rows = Math.max(2, Math.ceil((s1 - s0) / 2) + 1), w = { x: 0, y: 0, z: 0 };
    return grid(rows, prof.length, (r, c, out) => {
      const s = clamp(s0 + (s1 - s0) * r / (rows - 1), s0 - 0.5, s1 + 0.5), e = road.edge(s, side).offset - 0.12;
      road.toWorld(s, side * (e - prof[c][1]), prof[c][0], w); out[0] = w.x; out[1] = w.y; out[2] = w.z;
    }, {}, centre, side > 0);
  }

  return {
    async init() {
      if (road.span) dampFrom(road.span[0]); view.world.add(group); const props = await loadProps();
      const roadMat = roadMaterial(), sideMat = sideMaterial();
      const steel = new THREE.MeshStandardNodeMaterial({ roughness: 0.42, metalness: 0.35, side: THREE.DoubleSide });
      const scuff = mx_noise_float(worldPos.mul(vec3(1.2, 7, 1.2))).mul(0.5).add(0.5);
      steel.colorNode = mix(vec3(0.20, 0.215, 0.235), vec3(0.42, 0.44, 0.47), scuff); steel.roughnessNode = mix(float(0.62), float(0.26), smoothstep(0.25, 0.7, scuff));
      const eye = normalize((positionWorld as N).sub(cameraPosition)), rr = reflect(eye, normalWorld);
      steel.emissiveNode = skyBase(vec3(rr.x, rr.y.abs(), rr.z)).mul(float(1).sub(max((normalWorld as N).dot(eye.negate()), 0)).pow(4).mul(0.45).add(0.05));

      const HALF = 6, w = { x: 0, y: 0, z: 0 }, centre = new THREE.Vector3();
      // Outside the hairpins the bank climbs to meet a snowfield. Snow on it hides the join.
      const [h0, h1] = [road.corners.find((c) => c.radius < 40)!.start - 90, road.corners.findLast((c) => c.radius < 40)!.end + 40];
      const bank = (s: number, side: -1 | 1, type: EdgeType) => (track.snow && type === 'rail' && terrain.height(road.toWorld(s, side * 34).x, road.toWorld(s, side * 34).z) > road.sample(s).y - 4 ? ss(h0, h0 + 40, s) * (1 - ss(h1 - 40, h1, s)) : 0);
      const isRock = (s: number, side: -1 | 1) => { let n = 0; for (let i = -2; i <= 2; i++) if (road.edge(s + i * 1.5, side).type === 'rock') n++; return n / 5; };
      /** On the bridge: its own deck instead of a hillside. */
      const aloft = (s: number) => !!road.span && s > road.span[0] && s < road.span[1];
      for (let s0 = -CHUNK; s0 < road.length + CHUNK; s0 += CHUNK) {
        const p = road.sample(s0 + CHUNK / 2); centre.set(p.x, p.y, p.z);
        const add = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = false) => {
          const m = new THREE.Mesh(geo, mat); m.position.copy(centre); m.receiveShadow = true; m.castShadow = shadow; group.add(m); return m;
        };
        add(grid(CHUNK / 2 + 1, HALF * 2 + 1, (r, c, out) => {
          const d = (c / HALF - 1) * HALF_WIDTH; road.toWorld(s0 + r * 2, d, 0.03 * (1 - (d / HALF_WIDTH) ** 2), w); out[0] = w.x; out[1] = w.y; out[2] = w.z;
        }, { aAcross: { size: 3, fn: (r) => { const q = road.sample(s0 + r * 2).right; return [q.x, q.y, q.z]; } }, aRoad: { size: 2, fn: (r, c) => [(c / HALF - 1) * HALF_WIDTH, r * 2] }, aLit: { size: 3, fn: (r) => { const s = s0 + r * 2; return [cover(s), roadLight(s), s0 / CHUNK]; } },
          uv: { size: 2, fn: (r, c) => [(c / HALF - 1) * HALF_WIDTH * 0.5, r] } }, centre, false), roadMat).userData.road = true;

        for (const side of [-1, 1] as const) {
          const cols = 3 + BEYOND.length;
          const dist = (s: number, c: number) => {
            const off = road.edge(s, side).offset, ext = road.extent(s, side);
            if (c === 0) return HALF_WIDTH; if (c === 1) return lerp(HALF_WIDTH, off, 0.5); if (c === 2) return off;
            return off + BEYOND[c - 3] / 31 * Math.max(ext - off, 0.5) * (ext > 30 ? 1 : lerp(1, 1, 0));
          };
          // Rows on the bridge fold up under its first and last metre.
          const kept = (r: number) => { const s = s0 + r; return !aloft(s) ? s : s < (road.span![0] + road.span![1]) / 2 ? road.span![0] : road.span![1]; };
          if (!aloft(s0) || !aloft(s0 + CHUNK)) add(grid(CHUNK + 1, cols, (r, c, out) => {
            const s = kept(r), a = dist(s, c), d = side * a, off = road.edge(s, side).offset, ext = road.extent(s, side);
            road.toWorld(s, d, 0, w);
            let y = c === 0 ? w.y : road.shoulderHeight(clamp(s, 0, road.length), d) + (s < 0 || s > road.length ? w.y - road.toWorld(clamp(s, 0, road.length), d).y : 0);
            const rock = isRock(s, side), base = w.y;
            road.toWorld(s, d, 0, w);
            const beyond = a - off;
            if (beyond > 0) {
              const amp = Math.min(1, beyond / 1.2), n = fbm(w.x * 0.32, y * 0.32, w.z * 0.32, 4), big = noise3(w.x * 0.07, y * 0.07, w.z * 0.07);
              // Buttresses, sharp ribs and stepped ledges, leaning back from the road.
              const rib = 1 - Math.abs(noise3(w.x * 0.19 + 7, y * 0.05, w.z * 0.19)) * 2, up = (y - base) / 2.1 + big * 0.8;
              const ledge = (up - Math.floor(up)) ** 3;
              const push = rock * amp * (n * 1.1 + big * 1.4 - Math.max(0, rib) * 0.9 - ledge * 0.55 + 1.5) * side;
              const q = road.sample(s); w.x += q.right.x * push; w.z += q.right.z * push;
              y += (1 - rock) * amp * n * 0.45;
              const t = ss(off + Math.min(5, (ext - off) * 0.15), ext, a); if (t > 0) y = lerp(y, terrain.height(w.x, w.z), t);
              if (c === cols - 1) y -= road.edge(s, side).type === 'snow' ? 0.25 : 1.2; // tuck the outer lip under the far terrain
            }
            out[0] = w.x; out[1] = y; out[2] = w.z;
          }, { aRoofed: { size: 3, fn: (r, c) => { const b = dist(s0 + r, c) - road.edge(s0 + r, side).offset; return [cover(s0 + r) * (1 - ss(0.5, 4, b)), (s0 + r) / LAMP_EVERY - Math.floor(s0 / LAMP_EVERY), 1 - ss(0.3, 3.5, b)]; } }, aKind: { size: 3, fn: (r, c) => {
            const s = s0 + r, e: EdgeType = road.edge(s, side).type, b = dist(s, c) - road.edge(s, side).offset, rock = isRock(s, side);
            // Old snow lies in patches along the foot of the wall and on the outer verge.
            const at = road.toWorld(s, side * dist(s, c)), drift = ss(-0.05, 0.3, noise3(at.x * 0.09, 3, at.z * 0.09)) * ss(-0.25, 0.1, b) * (1 - ss(0.12, 0.42, b));
            return [rock * ss(0.05, 0.4, b), e === 'snow' ? 1.2 * (1 - ss(0.35, 0.92, dist(s, c) / road.extent(s, side))) : // thins out before the strip ends, so the join does not show
               lerp(-0.1, 0, ss(0, 6, b)) - rock * 0.05 + drift * 0.9 * (1 - s / road.length * 0.8) + bank(s, side, e) * ss(1.5, 7, b), (e === 'snow' ? 1 - ss(-0.5, 0.1, b) : e === 'rock' ? 1 - ss(-0.12, 0.10, b) : 1 - ss(0.2, 1.6, b)) * (1 - drift)];
          } }, aBank: { size: 1, fn: (r, c) => { const s = s0 + r, b = dist(s, c) - road.edge(s, side).offset; return [road.edge(s, side).type === 'snow' ? ss(0, 0.2, b) * (1 - ss(1.3, 3.2, b)) : 0]; } } }, centre, side < 0), sideMat);

          // Rails: one strip per unbroken run inside this chunk.
          for (let a = s0; a < s0 + CHUNK;) {
            while (a < s0 + CHUNK && road.edge(a, side).type !== 'rail') a++;
            let b = a; while (b < s0 + CHUNK && road.edge(b, side).type === 'rail' && aloft(b) === aloft(a)) b++;
            if (b - a > 3 && !aloft((a + b) / 2) && a >= 0 && b <= road.length + 1) add(railStrip(a, b, side, centre), steel, true);
            a = Math.max(b, a + 1);
          }
        }
      }

      // Repeated pieces.
      const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), F = new THREE.Vector3(), U = new THREE.Vector3(), R = new THREE.Vector3(), P = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      const place = (s: number, d: number, h: number, scale = one) => {
        const p = road.sample(s); road.toWorld(s, d, h, w);
        R.set(p.right.x, p.right.y, p.right.z); U.set(p.up.x, p.up.y, p.up.z); F.set(-p.forward.x, -p.forward.y, -p.forward.z);
        Q.setFromRotationMatrix(M.makeBasis(R, U, F)); return new THREE.Matrix4().compose(P.set(w.x, w.y, w.z), Q, scale);
      };
      const instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], reach?: number) => {
        // Split by distance along the road so off-screen groups are skipped.
        const size = 240;
        for (let i = 0; i < list.length; i += size) {
          const part = list.slice(i, i + size), c = new THREE.Vector3().setFromMatrixPosition(part[part.length >> 1]);
          const im = new THREE.InstancedMesh(geo, mat, part.length), local = new THREE.Matrix4();
          part.forEach((m, j) => { local.copy(m); local.elements[12] -= c.x; local.elements[13] -= c.y; local.elements[14] -= c.z; im.setMatrixAt(j, local); });
          im.position.copy(c); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); if (reach) im.userData.reach = reach; group.add(im);
        }
      };
      const rnd = rng(11), posts: THREE.Matrix4[] = [], blocks: THREE.Matrix4[] = [], markers: THREE.Matrix4[] = [], boards: THREE.Matrix4[] = [];
      for (let s = 0; s < road.length; s += 4) for (const side of [-1, 1] as const) if (road.edge(s, side).type === 'rail' && !aloft(s)) posts.push(place(s, side * (road.edge(s, side).offset - 0.02), 0.28));
      for (let s = 0; s < road.length; s += 2.3) for (const side of [-1, 1] as const) if (road.edge(s, side).type === 'blocks')
        blocks.push(place(s, side * (road.edge(s, side).offset + 0.1 + rnd() * 0.1), 0.24 + rnd() * 0.06, new THREE.Vector3(0.9 + rnd() * 0.25, 0.9 + rnd() * 0.3, 0.85 + rnd() * 0.3)));
      for (let s = 5; s < road.length;) {
        const k = Math.abs(road.sample(s).curvature);
        for (const side of [-1, 1] as const) { const e = road.edge(s, side); if (e.type !== 'rock' && !aloft(s)) markers.push(place(s, side * (e.offset - (e.type === 'snow' ? 0.15 : e.type === 'rail' ? -0.12 : 0.25)), 0.5)); }
        s += k > 1 / 400 ? 9 : 25;
      }
      for (const c of road.corners) if (c.radius < 60) for (let s = c.start + 4; s < c.end; s += 9) {
        const side = -c.dir as 1 | -1; const m = place(s, side * (road.edge(s, side).offset + 0.45), 1.15);
        // Turn boards to face the approaching rider.
        boards.push(m.multiply(new THREE.Matrix4().makeRotationY(-c.dir * 0.6)).multiply(new THREE.Matrix4().makeScale(c.dir, 1, 1)));
      }
      instanced(new THREE.BoxGeometry(0.09, 0.62, 0.14), steel, posts);
      const stone = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 });
      stone.colorNode = mix(vec3(0.07, 0.075, 0.085), vec3(0.2, 0.2, 0.21), mx_noise_float(worldPos.mul(5)).mul(0.5).add(0.5)); detail(stone, GRAIN.stone);
      const block = new THREE.BoxGeometry(0.55, 0.62, 1.35, 3, 3, 5); { const p = block.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = noise3(x * 4 + 9, y * 4, z * 4) * 0.05; p.setXYZ(i, x * (1 + n) * (y > 0.2 ? 0.88 : 1), y + n, z * (y > 0.2 ? 0.94 : 1) + n); } block.computeVertexNormals(); }
      instanced(block, stone, blocks);
      const marker = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
      const my: N = attribute('position', 'vec3').y, refl = smoothstep(0.26, 0.27, my).mul(smoothstep(0.40, 0.39, my)), band = smoothstep(0.20, 0.21, my).mul(smoothstep(0.46, 0.45, my));
      marker.colorNode = mix(vec3(0.62, 0.64, 0.66), vec3(0.02), band); marker.emissiveNode = vec3(1.0, 0.72, 0.42).mul(refl).mul((atmo.lamps as N).mul(3.2).add(0.4));
      instanced(new THREE.BoxGeometry(0.1, 1.05, 0.035), marker, markers);
      const board = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, side: THREE.DoubleSide });
      const bp: N = attribute('position', 'vec3'), arrow = step(fract(bp.x.sub(bp.y.abs().mul(0.9)).mul(2.1).negate()), 0.5);
      const bc = mix(vec3(0.03), vec3(0.95, 0.66, 0.06), arrow); board.colorNode = bc; board.emissiveNode = bc.mul((atmo.lamps as N).mul(0.8).add(0.1));
      // Loose stones and lumps of old snow along both edges: small things passing close sell the speed.
      const stones: THREE.Matrix4[] = [], lumps: THREE.Matrix4[] = [], spin = new THREE.Matrix4(), size = new THREE.Vector3();
      for (let s = 2; s < road.length; s += 0.55) for (const side of [-1, 1] as const) {
        const e = road.edge(s, side), at = road.toWorld(s, side * 4.4), dens = noise3(at.x * 0.06, 8, at.z * 0.06) * 0.5 + 0.5;
        if (e.type === 'snow' || aloft(s) || rnd() > 0.15 + dens * 0.6) continue;
        const wall = e.type === 'rock', d = wall ? e.offset - 0.75 + rnd() ** 2 * 0.95 : HALF_WIDTH + 0.25 + rnd() * (e.offset - HALF_WIDTH + 0.6), r = 0.03 + rnd() ** 3 * (wall ? 0.3 : 0.12);
        const snowy = rnd() < 0.3 * (1 - s / road.length) + 0.05 && !!track.snow && cover(s) === 0;
        size.set(r * (0.8 + rnd() * 0.7), r * (0.6 + rnd() * 0.4), r * (0.8 + rnd() * 0.7));
        const m = place(s, side * d, 0).multiply(spin.makeRotationY(rnd() * 6.3)).scale(size); m.elements[13] = road.shoulderHeight(s, side * d) + r * 0.25;
        (snowy ? lumps : stones).push(m);
      }
      const pebble = new THREE.IcosahedronGeometry(1, 1); { const p = pebble.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + noise3(x * 1.7 + 4, y * 1.7, z * 1.7) * 0.45; p.setXYZ(i, x * k, y * k, z * k); } pebble.computeVertexNormals(); }
      instanced(pebble, stone, stones, 110);
      const ice = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }); ice.colorNode = vec3(0.55, 0.63, 0.76);
      instanced(pebble, ice, lumps, 110);
      buildRush(group, road, place, instanced); buildGates(group, road, place, instanced); const thin = buildProps(group, road, props); unwatch = settings.watch((v) => thin(quality(v).plants));
      if (boards.length) instanced(new THREE.BoxGeometry(1.1, 0.5, 0.03), board, boards);
    },
    update({ ride, vehicle }) { setContact(ride, vehicle); aimAir(view, road, ride, vehicle === '86', lightAim(ride, vehicle === '86', aim)); },
  };
}
