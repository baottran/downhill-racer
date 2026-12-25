// Ice crystals hanging in the air. They fill a box that travels with the camera, so they pass with true depth.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, Fn, fract, mix, mrt, positionGeometry, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import { atmo } from '../render/sky.ts';
import { track } from '../core/track.ts';
import type { FrameInfo, System } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import type { Settings } from '../core/settings.ts';
import { rng } from '../core/noise.ts';
import { cover } from '../core/galleries.ts';

type N = any;
const COUNT = 1300, BOX = new THREE.Vector3(34, 11, 34);

export function createSpindrift(view: View, settings: Settings): System {
  const g = new THREE.InstancedBufferGeometry(), r = rng(311);
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2]);
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, () => r()), 4)); g.instanceCount = COUNT;
  const shift = uniform(new THREE.Vector3()), streak = uniform(new THREE.Vector3()), amount = uniform(0);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }), seed: N = attribute('seed', 'vec4' as 'vec3');
  const box = vec3(BOX.x, BOX.y, BOX.z), rel: N = (fract as N)(seed.xyz.sub(shift)).sub(0.5).mul(box);
  const away: N = rel.length(), show: N = smoothstep(1.3, 3.2, away).mul(smoothstep(16.5, 10, away)).mul(smoothstep(seed.w, seed.w.add(0.12), amount));
  m.vertexNode = (Fn as N)(() => {
    const head: N = (cameraPosition as N).add(rel), p: N = head.sub((streak as N).mul((positionGeometry as N).y)), to = (cameraPosition as N).sub(p);
    const across = (streak as N).cross(to).normalize(), wide = float(0.0035).add(seed.w.mul(0.0035)).max(away.mul(0.0016)).mul(show);
    return (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul((vec4 as N)(p.add(across.mul((positionGeometry as N).x).mul(wide)), 1)));
  })();
  // Always a little brighter than the sky behind, or it would read as dirt.
  m.colorNode = mix((atmo.horizon as N).mul(0.9).add(0.06), (atmo.horizon as N).mul(1.5).add(vec3(0.16, 0.19, 0.22)), varying(seed.w.mul(seed.w)) as N).mul(track.snow || track.night ? vec3(track.night ? 0.6 : 1) : vec3(2.1, 1.7, 1.25)) as N; // on the coast: gold dust and pollen
  m.mrtNode = mrt({ velocity: vec4(0, 0, 1, float(0)) /* 0: no ink outline */ }) as N; // they carry their own streak
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; view.scene.add(mesh); // follows the camera, so it has no place in the world
  const cam = new THREE.Vector3(), part = (v: number) => v - Math.floor(v);
  return {
    update({ ride, time, paused }: FrameInfo) {
      if (paused) return;
      const o = view.world.position, v = ride.speed, f = ride.forward; cam.copy(view.camera.position);
      // Position in the world, plus a breeze off the fjord.
      shift.value.set(part((cam.x - o.x + time * 2.2) / BOX.x), part((cam.y + time * 0.5) / BOX.y), part((cam.z - o.z - time * 0.8) / BOX.z));
      const long = Math.max(v, 1) * 0.020 * (1 + 0.8 * ride.boost + 0.6 * ride.rush); streak.value.set(-f.x * long, -f.y * long, -f.z * long);
      amount.value = Math.min(1, Math.max(0, (v - 9) / 24)) * Math.min(1.12, settings.values.blur + 0.12) * (1 - 0.75 * cover(ride.s)) * (0.75 + 0.25 * ride.boost + 0.2 * ride.rush);
    },
    dispose() { mesh.removeFromParent(); g.dispose(); m.dispose(); },
  };
}
