// What the tyres leave behind in a drift: smoke that hangs and drifts off, and dark marks on the road.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, instancedDynamicBufferAttribute, mix, mrt, mx_noise_float, positionWorld, smoothstep, time, uv, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, RideState } from '../core/types.ts';
import { clamp, rng } from '../core/noise.ts';
import { manga } from '../render/manga.ts';
import { atmo, worldPos } from '../render/sky.ts';
import { CAR_SIZE } from './body.ts';

type N = any;
const PUFFS = 150, MARKS = 900, GAP = 0.45, HALF = 0.085;
/** Leaves the normals and motion of what lies behind alone. */
const seeThrough = () => mrt({ normal: vec4(0), velocity: vec4(0) }) as N;

/** How hard the tyres are sliding, 0-1. */
export const scrub = (r: RideState): number => r.mode === 'crashed' ? 0 : clamp((Math.abs(r.slideAngle) - 0.16) / 0.42, 0, 1) * clamp((r.speed - 5) / 11, 0, 1) * r.slide;

/** `theirs`: the rival's, which the player drives through. */
export function createTyres(parent: THREE.Object3D, theirs = false) {
  const rand = rng(86), C = CAR_SIZE;
  // Smoke: a fixed pool of soft puffs, drawn in one call.
  const p = new Float64Array(PUFFS * 3), v = new Float32Array(PUFFS * 3), age = new Float32Array(PUFFS).fill(9), life = new Float32Array(PUFFS).fill(1), big = new Float32Array(PUFFS), thick = new Float32Array(PUFFS);
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4), look = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 2), 2);
  const sm = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false }), a: N = instancedDynamicBufferAttribute(spot as N, 'vec4'), b: N = instancedDynamicBufferAttribute(look as N, 'vec2');
  sm.positionNode = a.xyz; sm.scaleNode = a.w;
  const u: N = (uv() as N).sub(0.5).mul(2), swirl = mx_noise_float(vec3(u.mul(1.35), b.y.add((time as N).mul(0.35)))).mul(0.7).add(mx_noise_float(vec3(u.mul(3.4), b.y.mul(2))).mul(0.3)), eye = (positionWorld as N).sub(cameraPosition).length();
  sm.colorNode = mix((atmo.zenith as N).mul(0.40).add((atmo.horizon as N).mul(0.50)), (atmo.horizon as N).mul(1.05).add((atmo.zenith as N).mul(0.15)).add((atmo.glow as N).mul(0.14)), smoothstep(-0.7, 0.7, u.y.add(swirl))).add((manga as N).mul(smoothstep(-0.55, 0.0, u.y.add(swirl))).mul(1.1)); // in manga, white clouds
  sm.opacityNode = smoothstep(1, 0.1, u.length().sub(swirl.mul(0.6))).mul(smoothstep(1, 0.75, u.length())).mul(mix(b.x, b.x.mul(theirs ? 0.9 : 1.9).clamp(), manga)).mul(mix(smoothstep(1.3, 3.8, eye), theirs ? smoothstep(8, 18, eye) : smoothstep(2.5, 8.5, eye), manga)); // thins out before it reaches the lens. In manga it is flat white, and would hide the player's car: thinner in front of it, the rival's above all
  sm.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0, 0, 0, sm.opacityNode as N) }) as N; // dense smoke also hides the ink lines of what it covers
  const smoke = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sm, PUFFS), I = new THREE.Matrix4(); for (let i = 0; i < PUFFS; i++) smoke.setMatrixAt(i, I);
  smoke.count = 0; smoke.frustumCulled = false; smoke.renderOrder = 4; smoke.name = 'tyre smoke'; parent.add(smoke);

  // Marks: a ring of short strips, oldest overwritten first.
  const quad = new Float32Array(MARKS * 12), dark = new Float32Array(MARKS * 8), index: number[] = []; for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
  const g = new THREE.BufferGeometry(), aPos = new THREE.BufferAttribute(quad, 3).setUsage(THREE.DynamicDrawUsage), aInk = new THREE.BufferAttribute(dark, 2).setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', aPos); g.setAttribute('ink', aInk); g.setIndex(index);
  const mm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), ink: N = attribute('ink', 'vec2'), grit = mx_noise_float((worldPos as N).mul(vec3(17, 1, 17))).mul(0.5).add(0.5);
  mm.colorNode = vec3(0.006, 0.006, 0.009); mm.opacityNode = ink.x.mul(smoothstep(1, 0.55, ink.y.abs())).mul(grit.mul(0.5).add(0.62)).clamp(); mm.mrtNode = seeThrough();
  const marks = new THREE.Mesh(g, mm), anchor = new THREE.Vector3(); marks.frustumCulled = false; marks.renderOrder = 1; marks.name = 'skid marks'; parent.add(marks);

  let nextPuff = 0, nextMark = 0, owed = 0, off = true; const last = [0, 1].map(() => ({ at: new THREE.Vector3(), l: new THREE.Vector3(), r: new THREE.Vector3(), k: 0, on: false }));
  const nose = new THREE.Vector3(), flank = new THREE.Vector3(), wheel = new THREE.Vector3(), go = new THREE.Vector3(), l = new THREE.Vector3(), r2 = new THREE.Vector3(), up = new THREE.Vector3(), f = new THREE.Vector3(), rt = new THREE.Vector3();
  function wheelAt(r: RideState, side: number, back: number) {
    const c = Math.cos(r.slideAngle), s = Math.sin(r.slideAngle); f.copy(r.forward as THREE.Vector3); rt.copy(r.right as THREE.Vector3);
    nose.copy(f).multiplyScalar(c).addScaledVector(rt, s); flank.copy(rt).multiplyScalar(c).addScaledVector(f, -s);
    return wheel.copy(r.position as THREE.Vector3).addScaledVector(flank, side * C.track).addScaledVector(nose, -back * C.axle);
  }
  return {
    smoke, marks,
    update(r: RideState, dt: number) {
      const k = scrub(r); up.copy(r.up as THREE.Vector3);
      if (dt > 0) {
        // Marks from the rear wheels, laid across the way the car is really going.
        last.forEach((w, i) => {
          const at = wheelAt(r, i * 2 - 1, 1); if (k < 0.06) { w.on = false; return; }
          if (w.on && at.distanceTo(w.at) < GAP) return; if (w.on && at.distanceTo(w.at) > 12) w.on = false;
          if (off) { anchor.copy(at); marks.position.copy(anchor); off = false; }
          go.copy(w.on ? at : f).sub(w.on ? w.at : go.set(0, 0, 0)); if (!w.on) go.copy(f); go.normalize(); const wide = HALF * (1 + 0.6 * Math.abs(Math.sin(r.slideAngle)));
          l.crossVectors(up, go).normalize().multiplyScalar(wide); r2.copy(at).sub(l); l.add(at); for (const q of [l, r2]) q.addScaledVector(up, 0.018).sub(anchor);
          const ink = 0.30 + 0.5 * k;
          if (w.on) { const n = nextMark; nextMark = (nextMark + 1) % MARKS; [w.l, w.r, l, r2].forEach((q, j) => { q.toArray(quad, n * 12 + j * 3); dark[n * 8 + j * 2] = j < 2 ? w.k : ink; dark[n * 8 + j * 2 + 1] = j % 2 ? 1 : -1; }); aPos.needsUpdate = aInk.needsUpdate = true; }
          w.at.copy(at); w.l.copy(l); w.r.copy(r2); w.k = w.on ? ink : 0; w.on = true;
        });
        for (owed += dt * Math.min(95, r.speed * 2.9) * k; owed > 1; owed--) {
          const at = wheelAt(r, rand() < 0.5 ? -1 : 1, 1.12 + rand() * 0.25), i = nextPuff; nextPuff = (nextPuff + 1) % PUFFS; const keep = r.speed * (0.52 + rand() * 0.42), back = rand() * r.speed * dt;
          // Dragged along at first, then left behind; thrown to the outside of the slide.
          for (let c = 0; c < 3; c++) { const e = c === 0 ? 'x' : c === 1 ? 'y' : 'z'; p[i * 3 + c] = at[e] - f[e] * back + up[e] * 0.18; v[i * 3 + c] = f[e] * keep - rt[e] * Math.sign(r.slideAngle) * (0.8 + rand() * 1.8) + up[e] * (0.8 + rand() * 1.5); }
          age[i] = 0; life[i] = 0.9 + rand() * 0.9; big[i] = 1.5 + rand() * 1.7 + k * 1.2; thick[i] = (0.24 + 0.26 * k) * (0.7 + rand() * 0.5); look.array[i * 2 + 1] = rand() * 60;
        }
      }
      // Drawn close to where the car is now, so numbers stay small.
      const o = r.position, S = spot.array, K = look.array; smoke.position.set(o.x, o.y, o.z); let live = 0;
      for (let i = 0; i < PUFFS; i++) {
        const t = age[i] = age[i] + dt, q = t / life[i]; if (q >= 1) { K[i * 2] = 0; S[i * 4 + 3] = 0; continue; } live = i + 1;
        const drag = Math.exp(-2.1 * dt); v[i * 3] *= drag; v[i * 3 + 1] = v[i * 3 + 1] * drag + 0.5 * dt; v[i * 3 + 2] *= drag;
        for (let c = 0; c < 3; c++) p[i * 3 + c] += v[i * 3 + c] * dt;
        S[i * 4] = p[i * 3] - o.x; S[i * 4 + 1] = p[i * 3 + 1] - o.y; S[i * 4 + 2] = p[i * 3 + 2] - o.z; S[i * 4 + 3] = 0.35 + big[i] * Math.sqrt(q) * 1.15;
        K[i * 2] = thick[i] * Math.min(1, q * 5) * (1 - q) ** 1.4;
      }
      smoke.count = live; smoke.visible = live > 0; spot.needsUpdate = look.needsUpdate = true;
    },
    /** `wipe` also clears the road: a new run starts clean, a respawn keeps its marks. */
    reset(wipe: boolean) { age.fill(9); smoke.count = 0; owed = 0; for (const w of last) w.on = false; if (wipe) { dark.fill(0); quad.fill(0); aPos.needsUpdate = aInk.needsUpdate = true; nextMark = 0; off = true; } },
    dispose() { smoke.removeFromParent(); marks.removeFromParent(); smoke.geometry.dispose(); sm.dispose(); g.dispose(); mm.dispose(); },
  };
}
