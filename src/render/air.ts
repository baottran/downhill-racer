// Light you can see in the air, in the realistic look: sunlight cut into shafts by whatever stands in its way, and a glow round lamps and headlights.
// Worked out per point of a small picture and blended over frames, so few steps are enough.
import * as THREE from 'three/webgpu';
import { exp, float, Fn, getViewPosition, int, interleavedGradientNoise, Loop, mix, screenCoordinate, smoothstep, texture, uniform, uniformArray, uv, vec3, vec4 } from 'three/tsl';
import { atmo } from './sky.ts';
import { cover, roadLight, STREET, STREET_EVERY } from '../core/galleries.ts';
import { lerp, smoothstep as ss } from '../core/noise.ts';
import { track } from '../core/track.ts';
import type { RideState, RoadQuery } from '../core/types.ts';
import type { View } from './pipeline.ts';

type N = any;
/** Nearest lamps: position in the scene, and strength. */
const SLOTS = 6, lamps = uniformArray(Array.from({ length: SLOTS }, () => new THREE.Vector4(0, -1e4, 0, 0)), 'vec4') as N, spots = lamps.array as THREE.Vector4[];
const beam = uniform(new THREE.Vector3(0, 0, -1)), front = uniform(new THREE.Vector3()), power = uniform(0), turn = uniform(0), roofed = uniform(0);
/** How thick the air is: heavy under trees, where it shows the shafts, and thin in the open, where it would only wash the view out. */
const thick = uniform(0), STEPS = 14, FAR = 95;

/** Finds the lamps round the rider and points the headlights along `aim`. Call once a frame. */
export function aimAir(view: View, road: RoadQuery, ride: RideState, car: boolean, aim: THREE.Vector3): void {
  turn.value = (turn.value + 1) % 32; // another grain each frame, which the frame blending averages out
  const p = new THREE.Vector3(), kind = roadLight(ride.s), every = kind < 0 ? STREET_EVERY / 2 : STREET_EVERY;
  for (let i = 0; i < SLOTS; i++) {
    const spot = spots[i]; spot.w = 0; if (!kind) continue;
    const from = kind > 0 ? STREET[0] : 0, s = from + (Math.floor((ride.s - from) / every) + (kind < 0 ? i >> 1 : i)) * every; if (s < 0 || s > road.length || roadLight(s) !== kind || (kind > 0 && (s < STREET[0] || s > STREET[1]))) continue;
    const side = kind < 0 && i % 2 ? 1 : -1, edge = road.edge(s, side).offset; view.toScene(road.toWorld(s, kind > 0 ? 2.3 - edge : side * (edge + 0.55), kind > 0 ? 6.1 : 1.6), p); spot.set(p.x, p.y, p.z, kind > 0 ? 1 : 0.22);
  }
  view.toScene(ride.position, p); front.value.copy(p).addScaledVector(aim, car ? 2 : 0.4); front.value.y += car ? 0.7 : 1.2; beam.value.copy(aim);
  power.value = track.night ? (car ? 1 : 0.35) : 0; roofed.value = cover(ride.s);
  thick.value = track.snow ? 0.0045 : track.night ? lerp(0.010, 0.0035, ss(1050, 1300, ride.s)) : lerp(0.012, 0.0035, ss(1050, 1300, ride.s));
}

/** rgb: light added by the air. a: how much of what lies behind still comes through. `sunlit(p)`: 1 where the sun reaches a point of the scene, 0 in shadow. */
export function airlight(depth: N, camera: THREE.PerspectiveCamera, long: THREE.DirectionalLight): N {
  const back = uniform(camera.projectionMatrixInverse), toWorld = uniform(camera.matrixWorld), eye = uniform(new THREE.Vector3()).onRenderUpdate((_f: N, self: N) => self.value.setFromMatrixPosition(camera.matrixWorld)) as N;
  const matrix = uniform(new THREE.Matrix4()).onRenderUpdate((_f: N, self: N) => { const c = long.shadow.camera; self.value.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); }) as N, map = long.shadow.map!.depthTexture!;
  return Fn(() => {
    const at: N = (toWorld as N).mul(vec4((getViewPosition as N)(uv(), depth.sample(uv()).r.max(1e-6), back), 1)).xyz, to: N = at.sub(eye).toVar(), full: N = to.length().toVar(), dir: N = to.div(full).toVar(), run: N = full.min(FAR).toVar();
    const step: N = run.div(STEPS), jitter: N = (interleavedGradientNoise as N)((screenCoordinate as N).xy.add((turn as N).mul(5.588))), sun: N = float(0).toVar(), lamp: N = float(0).toVar();
    Loop({ start: int(0), end: int(STEPS), type: 'int', condition: '<' }, ({ i }: N) => {
      const t: N = float(i).add(jitter).mul(step), p: N = eye.add(dir.mul(t)).toVar(), q: N = (matrix as N).mul(vec4(p, 1)).xyz.toVar(), u: N = vec3(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5), q.z);
      const inside: N = q.x.abs().max(q.y.abs()).lessThan(1), lit: N = (texture(map, u.xy) as N).level(0).compare(u.z);
      sun.addAssign(inside.select(lit, float(1)).mul(exp(t.mul(-0.012))));
      if (track.night) { const w: N = p.sub(front), ahead: N = w.dot(beam as N), off: N = w.dot(w).sub(ahead.mul(ahead)).max(0), wide: N = ahead.max(0).mul(0.20).add(0.5); lamp.addAssign(off.div(wide.mul(wide)).negate().exp().mul(smoothstep(0, 2, ahead)).div(ahead.mul(ahead).mul(0.006).add(1))); }
    });
    // Forward scattering: haze glows most towards the sun.
    const c: N = dir.dot(atmo.glowDir as N), phase: N = float(0.75).div(float(1.25).sub(c).pow(1.5)).mul(track.night ? 0.05 : 0.17).sub(track.night ? 0.004 : 0.012).max(0);
    const out: N = (atmo.sunColor as N).mul(atmo.sunIntensity as N).mul(sun.mul(step).mul(thick as N)).mul(phase).mul((roofed as N).oneMinus()).toVar();
    out.addAssign(vec3(1.0, 0.86, 0.62).mul(lamp.mul(step)).mul(power as N).mul(0.017));
    // Lamps: the whole line of sight at once, from the exact sum of 1 / distance squared along it.
    Loop({ start: int(0), end: int(SLOTS), type: 'int', condition: '<' }, ({ i }: N) => {
      const l: N = lamps.element(i), q: N = eye.sub(l.xyz), b: N = dir.dot(q), k: N = q.dot(q).sub(b.mul(b)).max(0.12).sqrt().reciprocal().toVar();
      out.addAssign(vec3(1.0, 0.60, 0.27).mul(k.mul(run.add(b).mul(k).atan().sub(b.mul(k).atan()))).mul(l.w).mul(0.05).div(float(0.03).div(k.mul(k)).add(1)));
    });
    return vec4(out, mix(float(1), exp(run.mul(thick as N).mul(-0.22)), (roofed as N).oneMinus()));
  })();
}
