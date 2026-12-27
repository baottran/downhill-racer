// The car on the road: turned into its drift, rolling on its springs, front wheels countersteering.
import * as THREE from 'three/webgpu';
import type { FrameInfo, RideState, System } from '../core/types.ts';
import { clamp, lerp } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { CAR_SIZE, createCarModel } from './body.ts';
import { carPaint } from './paint.ts';
import { createTyres } from './tyres.ts';

/** Follows a ride state with a car model. Also used by the ghost. */
export function createCarMotion(model: ReturnType<typeof createCarModel>) {
  const m = new THREE.Matrix4(), f = new THREE.Vector3(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let steer = 0, spin = 0, roll = 0, pitch = 0, was = 0, fresh = true;
  return {
    update(ride: RideState, dt: number) {
      const push = dt > 0 && !fresh ? clamp((ride.speed - was) / dt / 10, -1, 1) : 0, ease = (v: number, to: number, rate: number) => lerp(v, to, 1 - Math.exp(-rate * dt)); was = ride.speed; fresh = false;
      // In a slide the front wheels point where the car is going, plus what the player asks for.
      steer = ease(steer, clamp(ride.lean * lerp(0.30, 0.22, ride.slide) - ride.slideAngle * 0.8, -0.62, 0.62), 14);
      roll = ease(roll, clamp(0.045 * ride.lean + 0.05 * ride.slideDir * ride.slide, -0.09, 0.09), 7); pitch = ease(pitch, 0.035 * push, 6);
      spin = (spin + ride.speed * dt / CAR_SIZE.wheel) % (Math.PI * 2);
      model.root.position.copy(ride.position as THREE.Vector3);
      model.root.quaternion.setFromRotationMatrix(m.makeBasis(ride.right as THREE.Vector3, ride.up as THREE.Vector3, f.copy(ride.forward as THREE.Vector3).negate())).multiply(turn.setFromAxisAngle(up, -ride.slideAngle));
      model.pose(steer, spin, roll, pitch, ride.brake); model.root.updateMatrixWorld();
    },
    reset() { steer = roll = pitch = 0; fresh = true; },
  };
}

/** `other`: the rival's car, in red and without the lettering. */
export function createCar(view: Pick<View, 'world'>, other = false): System & { readonly root: THREE.Group; show(on: boolean): void } {
  const material = carPaint(), model = createCarModel(material, false, other), motion = createCarMotion(model), tyres = createTyres(view.world, other); model.root.name = 'car'; view.world.add(model.root);
  return {
    root: model.root,
    show(on) { model.root.visible = on; tyres.marks.visible = on; tyres.reset(true); tyres.smoke.visible = false; },
    update({ ride, dt, paused }: FrameInfo) { if (model.root.visible) { motion.update(ride, paused ? 0 : dt); tyres.update(ride, paused ? 0 : dt); } },
    reset(reason) { motion.reset(); tyres.reset(reason !== 'respawn'); },
    dispose() { tyres.dispose(); model.root.removeFromParent(); model.dispose(); material.dispose(); },
  };
}
