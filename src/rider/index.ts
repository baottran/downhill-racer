// The rider: a posed, suited figure on a longboard, with sparks from the glove.
import * as THREE from 'three/webgpu';
import type { FrameInfo, RoadQuery, RoadSample, System, Vec3, RideState } from '../core/types.ts';
import { clamp } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { buildBoard } from './board.ts';
import { buildFigure, paintedMaterial, rivalFigure } from './figure.ts';
import { createMotion, keepOff, type Motion } from './motion.ts';
import { track } from '../core/track.ts';
import { createSparks } from './sparks.ts';
import { createRig, type Rig } from './skeleton.ts';

export interface RiderSystem extends System { readonly motion: Motion; readonly rig: Rig; readonly root: THREE.Group; readonly triangles: number; readonly figure: THREE.BufferGeometry; show(on: boolean): void }

/** `road` is optional. With it, the head turns towards the next bend before the body leans. */
/** `other`: the player's figure, to make the rival from it in other colours. */
export function createRider(view: Pick<View, 'world'>, road?: RoadQuery, other?: THREE.BufferGeometry): RiderSystem {
  const root = new THREE.Group(), rig = createRig(), motion = createMotion(rig), material = paintedMaterial(), board = buildBoard(material);
  // Bones stay out of the scene at the origin; the mesh carries the position.
  const body = new THREE.SkinnedMesh(other ? rivalFigure(other) : buildFigure(rig.joints), material);
  body.bindMode = THREE.DetachedBindMode; body.bind(rig.skeleton, new THREE.Matrix4()); body.castShadow = body.receiveShadow = true; body.frustumCulled = false;
  root.add(body, board.mesh); view.world.add(root);
  const sparks = createSparks(view.world, !other), foot = new THREE.Vector3();
  /** On the pass the hands are bare, so the sparks come from the trucks under the board. */
  const under = (r: RideState) => foot.set(r.position.x, r.position.y, r.position.z).addScaledVector(r.forward as THREE.Vector3, -0.12).addScaledVector(r.right as THREE.Vector3, -0.3 * Math.sign(r.slideAngle));
  const m = new THREE.Matrix4(), f = new THREE.Vector3(), glove = new THREE.Vector3(), hit = new THREE.Vector3();
  let sample: RoadSample | undefined, still = 0;
  const count = (g: THREE.BufferGeometry) => g.index!.count / 3;
  return {
    motion, rig, root, figure: body.geometry, triangles: count(body.geometry) + count(board.mesh.geometry),
    show(on) { root.visible = on; if (!on) sparks.reset(); },
    update({ ride, dt, time, events, paused }: FrameInfo) {
      if (!root.visible) return;
      if (paused) dt = 0; else still = time;
      root.position.copy(ride.position as THREE.Vector3).addScaledVector(ride.right as THREE.Vector3, keepOff(ride));
      root.quaternion.setFromRotationMatrix(m.makeBasis(ride.right as THREE.Vector3, ride.up as THREE.Vector3, f.copy(ride.forward as THREE.Vector3).negate()));
      let bend = 0;
      if (road && ride.speed > 3) { sample = road.sample(Math.min(road.length, ride.s + clamp(ride.speed * 1.1, 8, 34)), sample); bend = clamp(sample.curvature * 11, -0.45, 0.45); }
      motion.update(ride, dt, still, bend); board.update(motion.deck, motion.base, motion.steer, motion.spin); root.updateMatrixWorld();
      if (paused) return;
      glove.copy(motion.glove).applyQuaternion(root.quaternion).add(root.position);
      let source: Vec3 = track.id === 'pass' ? under(ride) : glove;
      if (motion.planted > 0.6 && ride.speed > 3) sparks.glove(source, ride, motion.planted * clamp(ride.speed / 14, 0.25, 1), dt, still);
      for (const e of events) if (e.type === 'scrape' && e.edge === 'rail') {
        hit.copy(root.position).addScaledVector(ride.right as THREE.Vector3, e.side * Math.min(0.6, e.side > 0 ? ride.clearRight : ride.clearLeft)).addScaledVector(ride.up as THREE.Vector3, 0.55);
        sparks.rail(hit, ride, e.side, e.force); if (motion.planted <= 0.6) source = hit;
      }
      sparks.update(ride, dt, still, source);
    },
    reset() { motion.reset(); sparks.reset(); },
    dispose() { root.removeFromParent(); sparks.mesh.removeFromParent(); sparks.light.removeFromParent(); body.geometry.dispose(); board.mesh.geometry.dispose(); material.dispose(); },
  };
}
