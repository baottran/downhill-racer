// Sparks from the glove and the rail. A fixed pool of streaks drawn in one call, plus one warm light.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, modelWorldMatrix, mrt, positionGeometry, vec3, vec4, cameraProjectionMatrix, Fn, mix, varying } from 'three/tsl';
import { rng, noise3 } from '../core/noise.ts';
import type { RideState, Vec3 } from '../core/types.ts';

type N = any;
const MAX = 900, G = 9.81;
/** `lit`: with a light of its own. Every light costs every material, so only the player has one. */
export function createSparks(parent: THREE.Object3D, lit = true) {
  const rand = rng(77), px = new Float64Array(MAX), py = new Float64Array(MAX), pz = new Float64Array(MAX), vx = new Float32Array(MAX), vy = new Float32Array(MAX), vz = new Float32Array(MAX);
  const age = new Float32Array(MAX).fill(9), life = new Float32Array(MAX).fill(1), size = new Float32Array(MAX), ground = new Float64Array(MAX * 4);
  const head = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), tail = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3), info = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  for (const a of [head, tail, info]) a.setUsage(THREE.DynamicDrawUsage);
  const g = new THREE.InstancedBufferGeometry(); g.instanceCount = 0;
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -0.7, 0.8, 0, 0.7, 0.8, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
  g.setAttribute('head', head); g.setAttribute('tail', tail); g.setAttribute('info', info);

  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), A = (n: string, t: string): N => attribute(n, t as 'vec3');
  // A tapered ribbon facing the camera. Never thinner than about a pixel, or it would flicker.
  m.vertexNode = (Fn as N)(() => {
    const w = modelWorldMatrix as N, a = w.mul((vec4 as N)(A('tail', 'vec3'), 1)).xyz, b = w.mul((vec4 as N)(A('head', 'vec3'), 1)).xyz, p: N = mix(a, b, (positionGeometry as N).y);
    const to = (cameraPosition as N).sub(p), across = b.sub(a).cross(to).normalize(), wide = A('info', 'vec2').y.max(to.length().mul(0.00085));
    return (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul((vec4 as N)(p.add(across.mul((positionGeometry as N).x).mul(wide)), 1)));
  })();
  const heat: N = varying(A('info', 'vec2').x), along: N = varying((positionGeometry as N).y);
  // White-hot, then yellow, then deep orange. Well above 1 so it blooms.
  m.colorNode = mix(vec3(2.4, 0.42, 0.04), vec3(11, 5.4, 1.5), heat.mul(along.mul(0.6).add(0.4)).clamp()).mul(heat.mul(0.85).add(0.15)) as N;
  // Streaks already show their own motion, so no blur touches them (z marks sharp, as on the rider). Blurring points this
  // small and bright breaks them into a lattice.
  m.mrtNode = mrt({ velocity: vec4(0, 0, 1, float(0)) /* 0: no ink outline */ }) as N;
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.castShadow = false; parent.add(mesh);
  const light = new THREE.PointLight(0xff8a35, 0, 5, 2); if (lit) parent.add(light); // always present: adding a light later would rebuild every material

  let next = 0, owed = 0, power = 0; const at = new THREE.Vector3();
  function spawn(p: Vec3, f: Vec3, r: Vec3, u: Vec3, ride: RideState, fwd: number, out: number, up: number, long: number) {
    const i = next; next = (next + 1) % MAX;
    px[i] = p.x + (rand() - 0.5) * 0.03; py[i] = p.y + 0.006; pz[i] = p.z + (rand() - 0.5) * 0.03;
    vx[i] = f.x * fwd + r.x * out + u.x * up; vy[i] = f.y * fwd + r.y * out + u.y * up; vz[i] = f.z * fwd + r.z * out + u.z * up;
    age[i] = rand() * 0.012; life[i] = long; size[i] = 0.0011 + rand() * rand() * 0.0030;
    ground[i * 4] = u.x; ground[i * 4 + 1] = u.y; ground[i * 4 + 2] = u.z; ground[i * 4 + 3] = u.x * ride.position.x + u.y * ride.position.y + u.z * ride.position.z;
  }
  return {
    mesh, light,
    /** Glove on the road. `force` 0-1. */
    glove(p: Vec3, ride: RideState, force: number, dt: number, time: number) {
      // Comes in gusts: grit under the puck, not a tap left running.
      const gust = 0.45 + 0.9 * Math.max(0, noise3(time * 9, 0.3, 5)) + (noise3(time * 23, 7, 1) > 0.42 ? 1.1 : 0);
      owed += dt * 1500 * force * gust; power = Math.max(power, force * (0.6 + 0.45 * gust));
      for (; owed > 1; owed--) {
        // Thrown off slower than the rider, so they fall behind; a few are left almost standing on the road.
        const keep = rand() < 0.14 ? 0.25 + rand() * 0.3 : 0.70 + rand() * 0.29, a = rand() * 2 - 1;
        spawn(p, ride.forward, ride.right, ride.up, ride, ride.speed * keep, -Math.sign(ride.slideDir || ride.slideAngle || 1) * 0.9 + a * (0.5 + rand() * 3.2), 0.2 + rand() * rand() * 3.2, 0.14 + rand() * rand() * 0.6);
      }
    },
    /** Board and glove against the guardrail. */
    rail(p: Vec3, ride: RideState, sideways: number, force: number) {
      const n = 1 + Math.round(3 * Math.min(1, force)); power = Math.max(power, 0.35 * Math.min(1, force) + 0.15);
      for (let i = 0; i < n; i++) spawn(p, ride.forward, ride.right, ride.up, ride, ride.speed * (0.5 + rand() * 0.4), -sideways * rand() * 2.2, rand() * 2 - 0.2, 0.15 + rand() * 0.4);
    },
    update(ride: RideState, dt: number, time: number, source: Vec3) {
      const o = ride.position, h = head.array, t = tail.array, k = info.array, shutter = 1 / 30, rv = ride.speed; let n = 0;
      mesh.position.set(o.x, o.y, o.z);
      for (let i = 0; i < MAX; i++) {
        if (age[i] >= life[i]) continue; age[i] += dt; if (age[i] >= life[i]) continue;
        const drag = Math.exp(-1.1 * dt); vx[i] *= drag; vz[i] *= drag; vy[i] = vy[i] * drag - G * dt;
        px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
        const ux = ground[i * 4], uy = ground[i * 4 + 1], uz = ground[i * 4 + 2], over = ux * px[i] + uy * py[i] + uz * pz[i] - ground[i * 4 + 3];
        if (over < 0.004) { const d = 0.004 - over, into = vx[i] * ux + vy[i] * uy + vz[i] * uz; px[i] += ux * d; py[i] += uy * d; pz[i] += uz * d; if (into < 0) { const b = -1.42 * into; vx[i] += ux * b; vy[i] += uy * b; vz[i] += uz * b; vx[i] *= 0.88; vz[i] *= 0.88; } }
        const cool = 1 - age[i] / life[i];
        // Streak length is motion seen by the camera, which travels with the rider.
        let sx = (vx[i] - ride.forward.x * rv) * shutter, sy = (vy[i] - ride.forward.y * rv) * shutter, sz = (vz[i] - ride.forward.z * rv) * shutter;
        const len = Math.hypot(sx, sy, sz) || 1e-6, fit = Math.max(0.02, Math.min(len, 0.30, 0.02 + (age[i] / shutter) * len)) / len; sx *= fit; sy *= fit; sz *= fit;
        const j = n * 3; h[j] = px[i] - o.x; h[j + 1] = py[i] - o.y; h[j + 2] = pz[i] - o.z; t[j] = h[j] - sx; t[j + 1] = h[j + 1] - sy; t[j + 2] = h[j + 2] - sz;
        k[n * 2] = cool; k[n * 2 + 1] = size[i] * (0.4 + 0.6 * cool); n++;
      }
      g.instanceCount = n; head.needsUpdate = tail.needsUpdate = info.needsUpdate = true;
      // Sits a little behind and above the contact, so the road, glove and sleeve all catch it.
      at.set(source.x, source.y, source.z).addScaledVector(ride.up as THREE.Vector3, 0.14).addScaledVector(ride.forward as THREE.Vector3, -0.17).addScaledVector(ride.right as THREE.Vector3, 0.1 * Math.sign(ride.slideAngle)); light.position.copy(at);
      light.intensity = 2.6 * power * (0.72 + 0.45 * noise3(time * 27, 3, 9)); power *= Math.exp(-dt * 14); if (power < 0.004) power = light.intensity = 0;
    },
    reset() { age.fill(9); g.instanceCount = 0; owed = 0; power = 0; light.intensity = 0; },
  };
}
