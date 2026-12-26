// Fireworks over the last stretch of every race, and over the strait once the bridge finish is crossed. Every spark is worked out on the graphics card from its burst's age.
import * as THREE from 'three/webgpu';
import { float, instancedBufferAttribute, int, mix, smoothstep, uniformArray, uv, varying, vec3 } from 'three/tsl';
import type { FrameInfo, RoadQuery } from '../core/types.ts';
import { rng } from '../core/noise.ts';
import { ShowClock } from '../core/show.ts';
import type { View } from '../render/pipeline.ts';
import { lightOnly, type N } from '../bay/kit.ts';

const SLOTS = 12, SPARKS = 96, TAIL = 6, RISE = 1.0, LIFE = 3.2;
const HUES = [[1.0, 0.07, 0.05], [0.06, 0.38, 1.0], [1.0, 0.50, 0.05], [0.08, 0.90, 0.22], [1.0, 0.10, 0.62]], GOLD = [1.0, 0.52, 0.10];

export function createFireworks(view: View, road: RoadQuery) {
  const r = rng(4), n = SLOTS * SPARKS * TAIL, dir = new Float32Array(n * 4), id = new Float32Array(n * 3);
  for (let i = 0; i < SPARKS; i++) { // spread evenly over a ball
    const y = 1 - 2 * (i + 0.5) / SPARKS, a = i * 2.39996, k = Math.sqrt(1 - y * y), w = r();
    for (let b = 0; b < SLOTS; b++) for (let q = 0; q < TAIL; q++) { const j = (b * SPARKS + i) * TAIL + q; dir.set([Math.cos(a) * k, y, Math.sin(a) * k, w], j * 4); id.set([b, q, i / SPARKS], j * 3); }
  }
  const at = Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, 99)), look = Array.from({ length: SLOTS }, () => new THREE.Vector4(1, 1, 1, 0));
  const A: N = uniformArray(at, 'vec4'), B: N = uniformArray(look, 'vec4'), v: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(dir, 4) as N, 'vec4'), k: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(id, 3) as N, 'vec3');
  const slot: N = A.element((int as N)(k.x)), style: N = B.element((int as N)(k.x)), kind: N = style.w.div(1000).floor(), size: N = style.w.mod(1000), willow: N = kind.sub(2).abs().lessThan(0.5).select(float(1), float(0)), flat: N = kind.sub(1).abs().lessThan(0.5).select(float(1), float(0));
  const age: N = slot.w.sub(k.y.mul(mix(float(0.045), float(0.10), willow))), burst: N = age.max(0);
  // A ball, or a tilted ring; a willow is slower and hangs longer.
  const round: N = k.z.mul(Math.PI * 2 * 3), out: N = mix(v.xyz.mul(v.w.mul(0.16).add(0.88)), vec3(round.cos(), round.sin().mul(0.42), round.sin().mul(0.9)), flat);
  const open: N = out.mul(size).mul(burst.mul(mix(float(-2.6), float(-1.7), willow)).exp().oneMinus()).sub(vec3(0, burst.mul(burst).mul(mix(float(3.2), float(6.5), willow)), 0));
  // Before it bursts: one spark climbing, slowing as it nears the top.
  const climb: N = slot.w.lessThan(0).select(float(1), float(0)), lead: N = k.z.lessThan(0.09).select(float(1), float(0)), up: N = age.sub(k.z.mul(3)).min(0).div(RISE);
  const life: N = mix(float(LIFE * 0.62), float(LIFE), willow), fade: N = smoothstep(life, life.mul(0.35), age).mul(k.y.div(TAIL).oneMinus().pow(1.4)).mul(smoothstep(-0.02, 0.02, age));
  const glint: N = mix(float(1), v.w.mul(40).add(slot.w.mul(34)).sin().mul(0.5).add(0.6), smoothstep(0.55, 1, burst.div(life)));
  const strength: N = varying(mix(fade.mul(glint), lead.mul(up.add(1).clamp().pow(0.5)).mul(0.55).mul(slot.w.greaterThan(-RISE).select(float(1), float(0))), climb)), flash: N = varying(smoothstep(0.42, 0, age).mul(climb.oneMinus())), tint: N = varying(style.xyz);
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  m.positionNode = slot.xyz.add(mix(open, vec3(v.x.mul(1.5), up.mul(up).mul(-150), 0), climb)); m.scaleNode = strength.greaterThan(0.004).select(mix(float(4.6), float(2.4), k.y.div(TAIL)), float(0));
  const spot: N = smoothstep(1, 0, (uv() as N).sub(0.5).mul(2).length()); m.colorNode = mix(tint, vec3(1, 0.93, 0.8), flash.mul(0.75).add(spot.pow(5).mul(0.35)).clamp()).mul(flash.mul(4).add(2.1)); m.opacityNode = spot.pow(0.8).mul(strength).mul(1.7).clamp(); m.mrtNode = lightOnly;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), m, n), I = new THREE.Matrix4(); for (let i = 0; i < n; i++) mesh.setMatrixAt(i, I);
  const o = road.sample(road.finish), h = o.heading; mesh.position.set(o.x, o.y, o.z); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = 'fireworks'; mesh.visible = false; view.world.add(mesh);
  const clock = new ShowClock(road.finish, !!road.span); let turn = 0, on = false;
  return { update({ dt, ride, paused }: FrameInfo) {
    if (paused) return; for (const a of at) a.w += dt;
    const was = on; on = clock.step(ride, dt, RISE, (b, ending) => {
      // At the bridge everything is placed from the finish line; on the way, from the rider, along the way the road is heading.
      const i = turn++ % SLOTS, c = b.kind === 2 ? GOLD : HUES[b.hue], from = ending ? o : road.sample(ride.s), g = ending ? h : road.sample(ride.s + 120).heading;
      at[i].set(from.x - o.x + Math.sin(g) * b.ahead + Math.cos(g) * b.right, from.y - o.y + b.up, from.z - o.z - Math.cos(g) * b.ahead + Math.sin(g) * b.right, clock.since - b.t); look[i].set(c[0], c[1], c[2], b.kind * 1000 + b.size);
    });
    if (was && !on) for (const a of at) a.w = 99; mesh.visible = on;
  } };
}
