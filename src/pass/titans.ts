// Two giants fighting over Tokyo: a horned beast with ember crystals growing from its shoulders, and a purple and green war machine with a crescent crest,
// a tower shield and a blade of light. Built at 10 units tall, facing +z, then scaled up. Colours above 1 give off their own light.
import * as THREE from 'three/webgpu';
import { attribute, float, instancedBufferAttribute, mix, mx_noise_float, normalWorldGeometry, positionGeometry, positionWorld, cameraPosition, smoothstep, time, uniform, uv, varying, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { FrameInfo, TerrainQuery } from '../core/types.ts';
import { clamp, lerp, rng, smoothstep as ss } from '../core/noise.ts';
import { FIGHT } from '../core/plain.ts';
import { BOUT } from '../core/show.ts';
import { Shape, type Tint } from '../life/shape.ts';
import type { View } from '../render/pipeline.ts';
import { airAmount, atmo } from '../render/sky.ts';
import { lightOnly, type N } from '../bay/kit.ts';

const SIZE = 54;
const HIDE: Tint = [0.040, 0.088, 0.105], BELLY: Tint = [0.24, 0.20, 0.145], PLATE: Tint = [0.030, 0.045, 0.062], BONE: Tint = [0.52, 0.44, 0.30], EMBER: Tint = [3.4, 0.85, 0.10], EYE: Tint = [4.0, 2.6, 0.3];
const PURPLE: Tint = [0.200, 0.050, 0.520], DEEP: Tint = [0.085, 0.022, 0.24], GREEN: Tint = [0.045, 0.60, 0.14], FRAME: Tint = [0.030, 0.030, 0.045], GOLD: Tint = [0.85, 0.52, 0.09], LIGHT: Tint = [0.5, 3.6, 0.9];

/** Slabs of armour, narrowed towards the top (or bottom, above 1), all in one shape. */
class Armour {
  private parts: THREE.BufferGeometry[] = [];
  slab(w: number, h: number, l: number, x: number, y: number, z: number, tint: Tint, top = 1, tilt = 0): this {
    const g = new THREE.BoxGeometry(w, h, l), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * top); p.setZ(i, p.getZ(i) * top); }
    g.computeVertexNormals(); if (tilt) g.rotateZ(tilt); g.translate(x, y, z); g.deleteAttribute('uv'); const n = p.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set(tint, i * 3);
    g.setAttribute('paint', new THREE.BufferAttribute(c, 3)); g.setAttribute('hide', new THREE.BufferAttribute(new Float32Array(n * 2), 2)); this.parts.push(g); return this;
  }
  /** Rounded parts too. */
  round(make: (s: Shape) => Shape): this { this.parts.push(make(new Shape()).build()); return this; }
  build(): THREE.BufferGeometry { return mergeGeometries(this.parts)!; }
}
const flash = uniform(0), ember = uniform(1);
function skin(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 }), paint: N = attribute('paint', 'vec3'), lit: N = paint.x.max(paint.y).max(paint.z).greaterThan(1.01).select(float(1), float(0)), n: N = normalWorldGeometry, eye: N = (positionWorld as N).sub(cameraPosition).normalize();
  const rough: N = mx_noise_float((positionGeometry as N).mul(3.2)).mul(0.16).add(0.95), c: N = paint.mul(rough).mul(lit.oneMinus());
  m.colorNode = c; const rim: N = n.dot(eye.negate()).clamp().oneMinus().pow(2.2);
  // The burning streets light them from below, the moon and the city from behind; each blow lights both up.
  m.emissiveNode = c.mul(vec3(1.0, 0.50, 0.26).mul(n.y.mul(-0.55).add(0.60)).mul(0.62)).add(c.mul(0.16)).add(mix(atmo.glow as N, vec3(0.30, 0.42, 0.80), 0.5).mul(rim).mul(0.42)).add(c.add(0.03).mul(vec3(1, 0.86, 0.66)).mul(flash).mul(2.2)).add(paint.mul(lit).mul(ember));
  return m;
}
const hang = (parent: THREE.Object3D, g: THREE.BufferGeometry | null, m: THREE.Material, x: number, y: number, z: number): THREE.Object3D => { const o = g ? new THREE.Mesh(g, m) : new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };

function beast(m: THREE.Material) {
  const root = new THREE.Group(), hips = hang(root, null, m, 0, 0, 0), r = rng(8);
  const body = new Shape(2).tube([[0, 3.2, -0.9, 0.9, 0.9], [0, 3.9, -0.5, 1.65, 1.5], [0, 5.1, -0.1, 1.95, 1.75], [0, 6.5, 0.25, 1.95, 1.6], [0, 7.5, 0.65, 1.45, 1.25], [0, 8.2, 1.15, 0.85, 0.85]], HIDE, 0, 16).tube([[0, 3.7, 0.55, 0.8, 0.5], [0, 5.0, 1.15, 1.15, 0.6], [0, 6.4, 1.3, 1.1, 0.6], [0, 7.5, 1.45, 0.75, 0.5]], BELLY, 0, 12);
  for (let i = 0; i < 6; i++) body.tube([[0, 4.2 + i * 0.68, -1.75 + i * 0.22, 1.5 - Math.abs(i - 2.5) * 0.16, 0.30], [0, 4.75 + i * 0.68, -1.95 + i * 0.22, 0.9 - Math.abs(i - 2.5) * 0.1, 0.22]], PLATE, 0, 10); // overlapping shell down the back
  for (const x of [-1, 1]) for (let i = 0; i < 7; i++) { const a = 0.35 + i * 0.27, h = 0.9 + r() * 1.5, bx = x * (0.75 + i * 0.19), by = 7.75 - i * 0.17, bz = -0.25 - (i % 2) * 0.6; body.tube([[bx, by - 0.4, bz, 0.26, 0.26], [bx + x * Math.sin(a) * h * 0.6, by + Math.cos(a) * h * 0.6, bz - 0.3, 0.20, 0.20], [bx + x * Math.sin(a) * h, by + Math.cos(a) * h, bz - 0.5, 0.02, 0.02]], EMBER, 0, 5); }
  for (let i = 0; i < 4; i++) body.tube([[-0.5 + i * 0.12, 4.6 + i * 0.7, 1.72 - i * 0.02, 0.06, 0.05], [0.5 - i * 0.12, 4.75 + i * 0.7, 1.74 - i * 0.02, 0.06, 0.05]], EMBER, 0, 5); // cracks that glow
  const torso = hang(hips, body.build(), m, 0, 0, 0), head = hang(torso, null, m, 0, 8.25, 1.25);
  const skull = new Shape(5).tube([[0, 0.0, -0.4, 0.75, 0.75], [0, 0.35, 0.1, 0.85, 0.72], [0, 0.35, 0.9, 0.66, 0.50], [0, 0.18, 1.7, 0.40, 0.30], [0, 0.0, 2.15, 0.16, 0.18]], HIDE, 0, 12).tube([[0, 0.95, -0.2, 0.55, 0.16], [0, 0.78, 0.9, 0.4, 0.14], [0, 0.42, 1.8, 0.16, 0.10]], PLATE, 0, 8);
  for (const x of [-1, 1]) {
    skull.ball(x * 0.56, 0.52, 0.72, 0.13, 0.09, 0.17, EYE, 0, 8).ball(x * 0.44, 0.40, 1.15, 0.09, 0.06, 0.12, EYE, 0, 8); // four eyes
    skull.tube([[x * 0.5, 0.8, -0.1, 0.24, 0.24], [x * 1.05, 1.35, -0.75, 0.19, 0.19], [x * 1.35, 2.15, -1.15, 0.13, 0.13], [x * 1.25, 3.0, -1.05, 0.03, 0.03]], BONE, 0, 8).tube([[x * 1.1, 1.45, -0.8, 0.12, 0.12], [x * 1.75, 1.85, -0.55, 0.08, 0.08], [x * 2.1, 2.4, -0.2, 0.02, 0.02]], BONE, 0, 7); // antlers
    for (let i = 0; i < 4; i++) skull.tube([[x * (0.42 - i * 0.07), 0.05, 1.15 + i * 0.25, 0.06, 0.06], [x * (0.42 - i * 0.07), -0.25, 1.2 + i * 0.25, 0.01, 0.01]], BONE, 0, 5);
  }
  hang(head, skull.build(), m, 0, 0, 0); const jaw = hang(head, new Shape(6).tube([[0, 0, 0, 0.6, 0.3], [0, -0.05, 0.8, 0.5, 0.24], [0, 0.02, 1.6, 0.26, 0.15], [0, 0.08, 1.85, 0.08, 0.08]], HIDE, 0, 10).tube([[0, 0.17, 0.3, 0.36, 0.08], [0, 0.15, 1.3, 0.2, 0.06]], EMBER, 0, 8).build(), m, 0, -0.22, 0.1), mouth = hang(head, null, m, 0, -0.1, 2.0);
  const arms = [-1, 1].map((x) => { const upper = hang(torso, new Shape(7).ball(0, 0, 0, 0.85, 0.8, 0.8, HIDE, 0.12, 12).tube([[0, 0, 0, 0.68, 0.66], [x * 0.2, -1.6, 0.1, 0.52, 0.52]], HIDE, 0, 10).tube([[x * 0.45, 0.6, -0.1, 0.55, 0.6], [x * 0.72, -0.4, 0, 0.35, 0.55]], PLATE, 0, 8).build(), m, x * 1.75, 7.0, 0.45);
    const f = new Shape(9).tube([[0, 0, 0, 0.55, 0.55], [0, -0.9, 0.15, 0.68, 0.64], [0, -1.7, 0.2, 0.42, 0.42]], HIDE, 0, 10).ball(0, -1.95, 0.25, 0.52, 0.42, 0.48, HIDE, 0.1, 10); for (let i = -1; i <= 2; i++) f.tube([[i * 0.24 - 0.1, -2.15, 0.45, 0.14, 0.14], [i * 0.30 - 0.1, -2.65, 0.75, 0.10, 0.10], [i * 0.32 - 0.1, -3.1, 0.65, 0.015, 0.015]], BONE, 0, 6);
    return { upper, fore: hang(upper, f.build(), m, x * 0.2, -1.6, 0.1) }; });
  const legs = [-1, 1].map((x) => { const l = new Shape(11).tube([[0, 0.5, 0, 0.95, 1.1], [x * 0.25, -0.9, 0.35, 1.05, 1.15], [x * 0.35, -2.0, 0.6, 0.72, 0.75], [x * 0.35, -3.1, -0.1, 0.60, 0.62], [x * 0.35, -3.75, 0.1, 0.80, 0.85], [x * 0.35, -4.05, 0.25, 0.95, 1.15]], HIDE, 0, 12); for (let i = -1; i <= 1; i++) l.tube([[x * 0.35 + i * 0.5, -3.85, 1.0, 0.26, 0.24], [x * 0.35 + i * 0.62, -4.0, 1.75, 0.04, 0.04]], BONE, 0, 6); return hang(hips, l.build(), m, x * 1.15, 4.0, -0.4); });
  const tail: THREE.Object3D[] = []; let at: THREE.Object3D = hips; for (let i = 0; i < 6; i++) { const a = 1.15 * 0.78 ** i, s = new Shape(20 + i).tube([[0, 0, 0.25, a, a], [0, 0, -1.55, a * 0.80, a * 0.80]], HIDE, 0, 10).tube([[0, a * 0.8, -0.3, a * 0.6, 0.3], [0, a * 0.95, -1.1, a * 0.3, 0.12]], PLATE, 0, 6); at = hang(at, s.build(), m, 0, i ? 0 : 3.5, i ? -1.45 : -1.2); tail.push(at); }
  return { root, hips, torso, head, jaw, mouth, arms, legs, tail };
}

function machine(m: THREE.Material) {
  const root = new THREE.Group(), hips = hang(root, new Armour().slab(1.7, 0.9, 1.3, 0, 0, 0, FRAME).slab(0.75, 1.3, 0.4, 0, -0.25, 0.75, PURPLE, 1.5).slab(0.7, 1.4, 1.1, -1.05, -0.25, 0, GREEN, 0.8, 0.2).slab(0.7, 1.4, 1.1, 1.05, -0.25, 0, GREEN, 0.8, -0.2).build(), m, 0, 4.6, 0);
  const t = new Armour().slab(1.25, 1.2, 1.0, 0, 0.9, 0, FRAME).slab(2.9, 1.9, 1.7, 0, 2.35, 0.05, PURPLE, 1.12).slab(1.5, 1.2, 0.5, 0, 2.5, 0.95, DEEP, 1.25).slab(0.62, 0.62, 0.2, 0, 2.55, 1.22, LIGHT).slab(2.5, 0.28, 0.35, 0, 1.55, 0.85, GREEN).slab(0.35, 0.75, 0.3, -1.15, 2.7, 0.95, GREEN, 0.7).slab(0.35, 0.75, 0.3, 1.15, 2.7, 0.95, GREEN, 0.7).slab(2.2, 0.5, 1.1, 0, 3.45, -0.05, FRAME, 0.7);
  for (const x of [-0.8, 0.8]) t.slab(0.95, 2.3, 0.9, x, 2.5, -1.2, DEEP, 0.8).slab(0.6, 0.25, 0.6, x, 1.3, -1.25, LIGHT).slab(0.28, 2.6, 0.7, x * 1.75, 3.4, -1.35, GREEN, 0.4, x > 0 ? -0.5 : 0.5); // boosters and fins
  const torso = hang(hips, t.build(), m, 0, 0.1, 0);
  const crest = new Armour().slab(0.95, 0.95, 1.05, 0, 0.5, 0, PURPLE, 0.82).slab(1.25, 0.28, 1.3, 0, 0.22, -0.1, DEEP, 0.8).slab(0.74, 0.2, 0.12, 0, 0.52, 0.53, LIGHT).slab(0.5, 0.42, 0.3, 0, 0.16, 0.48, FRAME, 1.2).slab(0.34, 0.9, 0.9, -0.66, 0.42, -0.1, GREEN, 0.6, 0.25).slab(0.34, 0.9, 0.9, 0.66, 0.42, -0.1, GREEN, 0.6, -0.25).round((s) => { const ring: [number, number, number, number, number][] = []; for (let i = 0; i <= 10; i++) { const a = -2.5 + i * 0.5, k = 0.17 * Math.sin((i / 10) * Math.PI) + 0.015; ring.push([Math.sin(a * 0.72) * 1.15, 1.75 - Math.cos(a * 0.72) * 0.95, 0.40, k, 0.07]); } return s.tube(ring, GOLD, 0, 6); });
  const head = hang(torso, crest.build(), m, 0, 3.6, 0.1);
  const arms = [-1, 1].map((x) => { const upper = hang(torso, new Armour().slab(1.75, 0.55, 1.9, x * 0.45, 0.65, 0, GREEN, 0.72, x * -0.25).slab(1.6, 0.9, 1.75, x * 0.4, 0.05, 0, PURPLE, 0.95, x * -0.18).slab(0.75, 1.7, 0.8, x * 0.1, -1.0, 0, FRAME).slab(0.2, 0.2, 1.3, x * 1.2, 0.2, 0, LIGHT).build(), m, x * 1.95, 2.85, 0);
    const f = new Armour().slab(0.95, 1.5, 1.05, 0, -0.75, 0, PURPLE, 0.78).slab(0.4, 1.2, 0.3, x * 0.4, -0.7, 0.2, GREEN).slab(0.6, 0.55, 0.65, 0, -1.75, 0.05, FRAME); if (x > 0) f.slab(0.28, 0.28, 1.1, 0, -1.8, 0.35, GOLD).slab(0.16, 0.42, 6.2, 0, -1.8, 3.9, LIGHT); else f.slab(0.35, 4.6, 2.5, -0.65, -0.9, 0.25, DEEP, 0.8).slab(0.2, 4.0, 2.05, -0.82, -0.9, 0.25, GREEN, 0.8).slab(0.14, 2.2, 0.35, -0.98, -0.8, 0.25, LIGHT).slab(0.14, 0.35, 1.2, -0.98, -0.4, 0.25, LIGHT);
    return { upper, fore: hang(upper, f.build(), m, x * 0.1, -1.75, 0) }; });
  const legs = [-1, 1].map((x) => hang(hips, new Armour().slab(0.95, 1.9, 1.05, 0, -0.9, 0, PURPLE, 1.1).slab(0.7, 0.6, 0.8, 0, -1.95, 0.05, FRAME).slab(0.85, 0.75, 0.4, 0, -1.95, 0.55, GREEN, 0.7).slab(1.25, 2.0, 1.4, 0, -3.1, -0.05, PURPLE, 0.74).slab(0.5, 1.5, 0.3, 0, -3.1, 0.68, DEEP).slab(0.22, 1.2, 0.9, x * 0.62, -3.1, 0, LIGHT, 0.7).slab(1.35, 0.55, 2.3, 0, -4.35, 0.3, DEEP, 0.75).slab(1.0, 0.35, 0.7, 0, -4.2, 1.1, GREEN, 0.7).build(), m, x * 0.8, 0, 0));
  return { root, hips, torso, head, arms, legs };
}

/** A soft round light or puff that always faces the camera. */
function puff(color: N, opacity: N): THREE.SpriteNodeMaterial { const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false }); m.colorNode = color; m.opacityNode = opacity; m.mrtNode = lightOnly; return m; }

export function createTitans(view: View, terrain: TerrainQuery) {
  const mat = skin(), a = beast(mat), b = machine(mat), stage = new THREE.Group(); stage.position.set(FIGHT.x, terrain.height(FIGHT.x, FIGHT.z) - 2, FIGHT.z); stage.rotation.y = -1.18; stage.scale.setScalar(SIZE); stage.name = 'titans';
  stage.add(a.root, b.root); view.world.add(stage); // across the line of sight from the overlook: the beast on the left
  const round: N = smoothstep(0.5, 0.0, (uv() as N).sub(0.5).length()), r = rng(99);
  // Breath: a white-hot core in an orange sheath, flickering along its length.
  const beam = new THREE.Group(), tube = new THREE.CylinderGeometry(1, 0.7, 1, 14, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5), run: N = (positionGeometry as N).z, wave: N = run.mul(26).sub((time as N).mul(38)).sin().mul(0.5).add(0.5);
  const core = new THREE.MeshBasicNodeMaterial({ fog: false }); core.colorNode = mix(vec3(3.2, 2.0, 0.8), vec3(3.6, 3.0, 2.0), wave); const sheath = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }); sheath.colorNode = vec3(1.9, 0.46, 0.05); sheath.opacityNode = wave.mul(0.25).add(0.38); for (const q of [core, sheath]) q.mrtNode = lightOnly;
  const inner = new THREE.Mesh(tube, core), outer = new THREE.Mesh(tube, sheath); beam.add(inner, outer); stage.add(beam);
  const heat = uniform(new THREE.Color(1, 0.5, 0.1)), burst = new THREE.Sprite(puff((heat as N).mul(2.2).add(round.pow(4).mul(2)), (() => { const d: N = (uv() as N).sub(0.5), ang: N = d.y.atan(d.x), l: N = d.length().mul(2); return smoothstep(1, 0, l.div(ang.mul(5).add(0.6).sin().abs().mul(0.5).add(ang.mul(11).sin().abs().mul(0.18)).add(0.36))).pow(0.8); })()) as N); stage.add(burst);
  const charge = new THREE.Sprite(puff(vec3(2.4, 0.9, 0.15).add(round.pow(3).mul(2)), round.pow(1.3)) as N); stage.add(charge);
  // Sparks: thrown out by each blow, streaming off the shield while the breath burns.
  const SPARKS = 150, seed = new Float32Array(SPARKS * 4); for (let i = 0; i < SPARKS; i++) { const y = r() * 1.5 - 0.5, q = r() * 6.283; seed.set([Math.cos(q), y, Math.sin(q), r()], i * 4); }
  const age = uniform(9), stream = uniform(0), sd: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 4) as N, 'vec4'), g: N = mix(age as N, (time as N).mul(1.5).add(sd.w.mul(17)).fract().mul(1.1), stream), live: N = varying(smoothstep(1.7, 0.2, g).mul(smoothstep(0, 0.03, g)));
  const sm = puff(mix(heat as N, vec3(1, 0.85, 0.5), 0.35).mul(2.4), round.mul(live)); sm.positionNode = sd.xyz.mul(vec3(4.2, 4.4, 4.2)).mul(sd.w.mul(0.8).add(0.5)).mul(g.mul(-1.6).exp().oneMinus()).sub(vec3(0, g.mul(g).mul(1.5), 0)); sm.scaleNode = live.mul(sd.w.mul(0.25).add(0.14));
  const sparks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sm, SPARKS), I = new THREE.Matrix4(); for (let i = 0; i < SPARKS; i++) sparks.setMatrixAt(i, I); sparks.frustumCulled = false; stage.add(sparks);
  // Smoke rising off the burning blocks round their feet, lit from beneath.
  const SMOKE = 46, puffs = new Float32Array(SMOKE * 4); for (let i = 0; i < SMOKE; i++) { const q = r() * 6.283, d = 2 + r() * 6.5; puffs.set([Math.cos(q) * d * 1.35, 0, Math.sin(q) * d, r()], i * 4); }
  const sp: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(puffs, 4) as N, 'vec4'), rise: N = varying((time as N).mul(0.045).add(sp.w.mul(9)).fract()), torn: N = mx_noise_float(vec3((uv() as N).mul(3.2).add(sp.w.mul(50)), (time as N).mul(0.25))).mul(0.5).add(0.62);
  const smoke = puff(mix(vec3(0.90, 0.26, 0.05), vec3(0.055, 0.050, 0.085), smoothstep(0.0, 0.30, rise.add((uv() as N).y.mul(0.16)))).add((flash as N).mul(0.05)), round.pow(0.55).mul(torn).mul(smoothstep(0, 0.08, rise)).mul(smoothstep(1, 0.45, rise)).mul(0.92).mul((airAmount as N).oneMinus()));
  smoke.positionNode = sp.xyz.add(vec3(rise.mul(2.2), rise.mul(5.5).add(0.25), 0)); smoke.scaleNode = rise.mul(4.4).add(1.5); const clouds = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), smoke, SMOKE); for (let i = 0; i < SMOKE; i++) clouds.setMatrixAt(i, I); clouds.frustumCulled = false; clouds.renderOrder = 3; stage.add(clouds);
  // Searchlights from the streets, and helicopters keeping their distance.
  const cone = new THREE.CylinderGeometry(0.75, 0.05, 16, 12, 1, true).translate(0, 8, 0), rayM = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }); const edge: N = (normalWorldGeometry as N).dot((positionWorld as N).sub(cameraPosition).normalize()).abs(); rayM.colorNode = vec3(0.22, 0.30, 0.42).mul(edge.pow(1.6)).mul(smoothstep(16, 1, (positionGeometry as N).y)).mul(0.75); rayM.mrtNode = lightOnly;
  const rays = Array.from({ length: 6 }, (_, i) => { const o = new THREE.Mesh(cone, rayM); o.position.set(-11 + i * 4.6, 0.2, i % 2 ? -5 : 4.5); stage.add(o); return o; });
  const red = puff(vec3(2.6, 0.2, 0.1), round.pow(2)), white = puff(vec3(2.2, 2.2, 2.4), round.pow(2)), copters = Array.from({ length: 4 }, (_, i) => { const o = new THREE.Sprite((i % 2 ? red : white) as N); o.scale.setScalar(0.42); stage.add(o); return o; });

  const V = new THREE.Vector3(), W = new THREE.Vector3(), hump = (t: number, u: number, v: number, w: number, x: number) => ss(u, v, t) * (1 - ss(w, x, t));
  return { update({ time: now, ride, dt, paused }: FrameInfo) {
    stage.visible = ride.s > 1000; if (!stage.visible || (paused && dt < 0)) return;
    const t = now % BOUT.every, [h0, h1] = BOUT.hits, [b0, b1] = BOUT.beam, breathe = Math.sin(now * 1.3), step = Math.sin(now * 0.9);
    const lunge = hump(t, 2.2, h0, 3.7, 5), swipe = hump(t, h0 - 0.55, h0 + 0.12, 3.9, 4.8), wind = hump(t, 1.9, 2.6, h0 - 0.5, h0), fire = hump(t, b0, b0 + 0.15, b1 - 0.2, b1), load = hump(t, b0 - 1.3, b0, b1 - 0.1, b1 + 0.4), raise = hump(t, 9.0, 9.7, h1 - 0.22, h1 - 0.05), slash = hump(t, h1 - 0.2, h1 + 0.08, 10.7, 11.8), hurt = hump(t, h1, h1 + 0.25, 11.2, 12.6), guard = Math.max(hump(t, 2.3, 2.9, 3.6, 4.6), hump(t, b0 - 0.8, b0 - 0.1, b1, b1 + 0.6)), shove = hump(t, h0, h0 + 0.15, 3.6, 4.8);
    // The beast: hunched and swaying, rears up when struck.
    a.root.position.set(-4.5 + lunge * 1.7 - hurt * 1.3 - load * 0.4, 0, 0); a.root.rotation.y = 1.25 + step * 0.06; a.torso.rotation.set(0.10 + 0.03 * breathe + lunge * 0.28 - hurt * 0.42 + load * 0.10, (wind - swipe) * 0.45, step * 0.04); a.torso.position.y = 0.06 * breathe;
    a.head.rotation.set(-0.12 - 0.25 * lunge - hurt * 0.75 + (load - fire) * -0.35 + fire * 0.05, 0.16 * Math.sin(now * 0.7) * (1 - fire), 0); a.jaw.rotation.x = 0.10 + 0.5 * Math.max(fire, hurt, lunge * 0.8) + 0.04 * breathe;
    a.arms[0].upper.rotation.set(-0.55 - 0.1 * breathe - hurt * 0.7, 0, -0.30 - hurt * 0.4); a.arms[0].fore.rotation.x = -0.75 - 0.2 * load; a.arms[1].upper.rotation.set(-0.5 - wind * 2.1 - swipe * 1.05 - hurt * 0.7, 0, 0.30 + wind * 0.45 - swipe * 0.5 + hurt * 0.4); a.arms[1].fore.rotation.x = -0.7 + swipe * 0.35 - wind * 0.4;
    a.legs[0].rotation.x = 0.16 * step + lunge * 0.22; a.legs[1].rotation.x = -0.16 * step - lunge * 0.28; a.tail.forEach((q, i) => { q.rotation.y = 0.26 * Math.sin(now * 1.1 - i * 0.65) + hurt * 0.22; q.rotation.x = i ? 0.09 - (i > 3 ? 0.17 : 0) : -0.28; });
    // The machine: shield arm in front, blade held low, then one overhead cut.
    b.root.position.set(4.6 + shove * 0.7 - slash * 1.9 - raise * 0.5 + fire * 0.4, 0, 0); b.root.rotation.y = -1.25 - step * 0.04; b.torso.rotation.set(0.06 + guard * 0.12 + slash * 0.40 - raise * 0.18 - shove * 0.22, raise * 0.35 - slash * 0.25 + guard * -0.35, 0); b.hips.position.y = 4.6 + 0.04 * breathe - guard * 0.22 - slash * 0.25; b.head.rotation.set(-0.05, 0.1 * step, 0);
    b.arms[0].upper.rotation.set(-0.65 - guard * 0.75, 0, -0.18); b.arms[0].fore.rotation.set(-0.55 - guard * 0.1, guard * 0.9, 0); b.arms[1].upper.rotation.set(-0.35 - raise * 2.5 - slash * 0.85, 0, 0.22 + raise * 0.25); b.arms[1].fore.rotation.set(-0.30 - raise * 0.4 + slash * 0.2, 0, 0);
    b.legs[0].rotation.x = -0.24 - slash * 0.35 - guard * 0.1; b.legs[1].rotation.x = 0.24 + slash * 0.3 + guard * 0.12;
    stage.updateMatrixWorld(true); const flick = 0.85 + 0.15 * Math.sin(now * 43);
    stage.worldToLocal(a.mouth.getWorldPosition(V)); stage.worldToLocal(b.arms[0].fore.localToWorld(W.set(-0.9, -0.9, 0.3)));
    beam.visible = fire > 0.02; beam.position.copy(V); { const w = W.clone(); beam.lookAt(stage.localToWorld(w)); } const k = 0.34 * fire * flick; inner.scale.set(k, k, V.distanceTo(W)); outer.scale.set(k * 2.1, k * 2.1, V.distanceTo(W)); // lookAt works in the world, scale in the stage
    charge.visible = load > 0.02; charge.position.copy(V); charge.scale.setScalar(load * (1.6 + fire * 1.0) * flick);
    const since = Math.min(...BOUT.hits.map((h) => (t >= h ? t - h : 99))), blade = t >= h1 && t < h1 + 3; if (blade) W.copy(a.root.position).add(new THREE.Vector3(1.9, 6.3, 0.9));
    burst.position.copy(W); const pop = since < 0.7 ? Math.exp(-since * 5) * ss(0, 0.04, since) : 0; burst.visible = pop > 0.02 || fire > 0.02; burst.scale.setScalar(Math.max(pop * 11, fire * (2.9 + 0.7 * Math.sin(now * 31)))); if (blade) heat.value.setRGB(0.25, 1, 0.35); else heat.value.setRGB(1, 0.5, 0.1);
    sparks.position.copy(W); stream.value = +(fire > 0.3); age.value = clamp(since, 0, 9); flash.value = lerp(pop, 0.45 * flick, fire); ember.value = 0.75 + 0.15 * breathe + load * 1.1;
    rays.forEach((o, i) => { o.rotation.set(0.20 * Math.sin(now * 0.31 + i * 1.9) + (i % 2 ? 0.28 : -0.28), 0, 0.32 * Math.sin(now * 0.23 + i * 2.3) + (i - 2.5) * 0.10); });
    copters.forEach((o, i) => { const q = now * (0.10 + i * 0.013) + i * 1.7; o.position.set(Math.cos(q) * (9 + i), 8.5 + i * 1.1 + Math.sin(now * 0.4 + i), Math.sin(q) * 7); o.visible = i % 2 === 0 || (now * 1.4 + i) % 1 < 0.5; });
  } };
}
