// What a wet road reflects, in the realistic look: the scene drawn small a second time, from below the road, as in a mirror.
import * as THREE from 'three/webgpu';
import { float, positionWorld, texture, uniform, vec2, vec4 } from 'three/tsl';
import { track } from '../core/track.ts';
import { smoothstep as ss } from '../core/noise.ts';
import type { RideState } from '../core/types.ts';

type N = any;
export const REFLECTED = 4;
let BRIDGE = Infinity;
/** Says where the bridge begins, if there is one. */
export const dampFrom = (s: number): void => { BRIDGE = s; };
const FAR = 110;
// The same three pictures as the main pass, by name and format, so every material's compiled program serves both. Only the first is used.
const target = new THREE.RenderTarget(16, 16, { type: THREE.HalfFloatType, count: 3 });
['output', 'normal', 'velocity'].forEach((n, i) => { target.textures[i].name = n; });
target.depthTexture = new THREE.DepthTexture(16, 16); target.textures[0].minFilter = THREE.LinearMipmapLinearFilter; target.textures[0].generateMipmaps = true;
const matrix = uniform(new THREE.Matrix4()), amount = uniform(0);
/** 1 where the mirror is in use, 0 in the other looks and on dry road. */
export const mirrored: N = amount;

/** How wet the road is, by metres from the start. The Tokyo road shines after rain; fog leaves the bridge damp; snow melts across the fjord road. */
export const wetness = (s: number): number => track.snow ? 0.55 : track.night ? 1 : 0.75 * ss(BRIDGE - 160, BRIDGE, s);

/** The reflection at this point of the road. `rough` 0..1: how blurred. `tilt`: small sideways push from the grain of the surface. rgb: colour, a: how far to trust it. */
export function reflection(rough: N, tilt: N, away: N): N {
  const p: N = (matrix as N).mul(vec4(positionWorld as N, 1)), at: N = vec2(p.x.div(p.w).mul(0.5).add(0.5), p.y.div(p.w).mul(-0.5).add(0.5)).add(tilt).toVar(), level: N = rough.mul(3.6).add(0.3);
  // Rough wet ground draws reflections out towards you, so blur further up and down than sideways.
  let sum: N = vec4(0); for (const [y, w] of [[-1.5, 0.15], [-0.6, 0.25], [0, 0.2], [0.6, 0.25], [1.5, 0.15]]) sum = sum.add((texture(target.textures[0], at.add(vec2(0, rough.mul(0.05 * y)))) as N).level(level).mul(w));
  return vec4(sum.rgb.min(12), float(1).sub(away.div(FAR).clamp().pow(2)));
}

export function createMirror(renderer: THREE.WebGPURenderer, scene: THREE.Scene, buffers: N) {
  const eye = new THREE.PerspectiveCamera(), n = new THREE.Vector3(), on = new THREE.Vector3(), v = new THREE.Vector3(), look = new THREE.Vector3(), plane = new THREE.Plane(), c = new THREE.Vector4(), q = new THREE.Vector4(), size = new THREE.Vector2();
  eye.layers.set(REFLECTED); eye.matrixAutoUpdate = true;
  return {
    /** `where`: a point of the road in the scene. `share`: size compared with the picture on screen. */
    render(camera: THREE.PerspectiveCamera, ride: RideState, where: THREE.Vector3, share: number, real: boolean) {
      amount.value = real && share > 0 ? wetness(ride.s) : 0; if (amount.value < 0.01) return;
      renderer.getDrawingBufferSize(size); target.setSize(Math.max(16, Math.round(size.x * share)), Math.max(16, Math.round(size.y * share)));
      n.copy(ride.up as THREE.Vector3).normalize(); on.copy(where).addScaledVector(n, -0.06); camera.updateMatrixWorld();
      const flip = (p: THREE.Vector3) => p.addScaledVector(n, -2 * v.copy(p).sub(on).dot(n));
      look.set(0, 0, -1).transformDirection(camera.matrixWorld).add(camera.position); eye.position.copy(camera.position); flip(eye.position); flip(look);
      eye.up.set(0, 1, 0).transformDirection(camera.matrixWorld); eye.up.addScaledVector(n, -2 * eye.up.dot(n)); eye.lookAt(look); eye.updateMatrixWorld();
      eye.near = camera.near; eye.far = camera.far; eye.projectionMatrix.copy(camera.projectionMatrix);
      // Lay the near plane along the road, so nothing under it gets in front. Depth is reversed here: near is 1, far is 0.
      plane.setFromNormalAndCoplanarPoint(n, v.copy(on).addScaledVector(n, -0.25)).applyMatrix4(eye.matrixWorldInverse); c.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const m = eye.projectionMatrix.elements; q.set((Math.sign(c.x) + m[8]) / m[0], (Math.sign(c.y) + m[9]) / m[5], -1, 1 / eye.far); c.multiplyScalar(1 / c.dot(q));
      m[2] = -c.x; m[6] = -c.y; m[10] = -1 - c.z; m[14] = -c.w; eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
      matrix.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      const before = renderer.getMRT(), was = renderer.getRenderTarget(); renderer.setMRT(buffers); renderer.setRenderTarget(target); renderer.render(scene, eye); renderer.setRenderTarget(was); renderer.setMRT(before);
    },
  };
}
