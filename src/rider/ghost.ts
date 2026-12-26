// Draws the ghost of the best run: the same rider, or the same car, made of cold light. It never blocks the view of the road or of the player.
import * as THREE from 'three/webgpu';
import { float, mix, mrt, normalLocal, normalView, positionLocal, positionViewDirection, smoothstep as ramp, uniform, uv, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, RideState, System, Vehicle } from '../core/types.ts';
import { smoothstep } from '../core/noise.ts';
import { keepSharp, type View } from '../render/pipeline.ts';
import type { Ghost } from '../core/ghost.ts';
import { buildBoard } from './board.ts';
import { createMotion, keepOff } from './motion.ts';
import { createRig } from './skeleton.ts';
import { createCarModel } from '../car/body.ts';
import { createCarMotion } from '../car/index.ts';

type N = any;
export interface GhostSystem extends System { race(ghost: Ghost | null, vehicle?: Vehicle): void; show(on: boolean): void }

export function createGhost(view: Pick<View, 'world' | 'camera' | 'toScene'>, figure: THREE.BufferGeometry): GhostSystem {
  const root = new THREE.Group(), rig = createRig(), motion = createMotion(rig), power = uniform(0);
  const light = new THREE.MeshBasicNodeMaterial({ transparent: true });
  const rim: N = float(1).sub((normalView as N).dot(positionViewDirection).abs()).pow(1.6);
  light.colorNode = mix(vec3(0.18, 0.62, 1.05), vec3(0.8, 1.9, 2.7), rim) as N;
  light.opacityNode = mix(float(0.38), float(0.95), rim).mul(power) as N;
  light.mrtNode = keepSharp;
  // First only its depth, so you see through the ghost but not into it.
  const shape = new THREE.MeshBasicNodeMaterial({ transparent: true, colorWrite: false }); shape.mrtNode = mrt({ velocity: (keepSharp as N).get('velocity') }) as N;
  shape.positionNode = (positionLocal as N).sub((normalLocal as N).normalize().mul(0.008)) as N; // a hair smaller, so the two passes never fight over the same depth
  const body = new THREE.SkinnedMesh(figure, light); body.bindMode = THREE.DetachedBindMode; body.bind(rig.skeleton, new THREE.Matrix4());
  const board = buildBoard(light);
  for (const m of [body, board.mesh]) {
    const under = new THREE.SkinnedMesh(m.geometry, shape); under.bindMode = THREE.DetachedBindMode; under.bind(m.skeleton, new THREE.Matrix4());
    m.renderOrder = 11; under.renderOrder = 10;
    for (const x of [m, under]) { x.frustumCulled = false; x.castShadow = x.receiveShadow = false; root.add(x); }
  }
  const cars = [createCarModel(light, true), createCarModel(shape, true)], drives = cars.map(createCarMotion);
  cars.forEach((c, i) => { for (const x of c.meshes) { x.renderOrder = 11 - i; x.castShadow = x.receiveShadow = false; } view.world.add(c.root); });
  // It mostly rides your own line, hidden behind you, so a thin beam stands over it.
  const glow = uniform(0), ray = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }), at: N = uv();
  ray.colorNode = vec3(0.45, 1.35, 2.1) as N; ray.mrtNode = mrt({ velocity: vec4(0, 0, 1, float(0)) }) as N;
  ray.opacityNode = ramp(0.5, 0.1, at.x.sub(0.5).abs()).mul(ramp(1, 0.15, at.y)).mul(ramp(0, 0.06, at.y)).mul(glow) as N;
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), ray); beam.frustumCulled = false; beam.renderOrder = 12; view.world.add(beam);
  root.name = 'ghost'; view.world.add(root);
  const m = new THREE.Matrix4(), f = new THREE.Vector3(), here = new THREE.Vector3();
  let ghost: Ghost | null = null, on = true, car = false, warm = 3; // drawn unseen for a few frames at load, so it does not stutter in later
  return {
    race(g, v) { ghost = g; car = v === '86'; motion.reset(); for (const x of drives) x.reset(); }, show(v) { on = v; },
    update({ ride, dt, time, paused }: FrameInfo) {
      const g: RideState | null = on && ghost ? ghost.at(ride.time) : null;
      if (!g) { power.value = 0; glow.value = 0; root.visible = beam.visible = warm > 0; for (const c of cars) { c.root.visible = warm > 0; c.root.position.copy(ride.position as THREE.Vector3); } if (warm > 0) { warm--; root.position.copy(ride.position as THREE.Vector3); beam.position.copy(root.position); } return; }
      root.position.copy(g.position as THREE.Vector3); if (!car) root.position.addScaledVector(g.right as THREE.Vector3, keepOff(g));
      const away = Math.hypot(g.position.x - ride.position.x, g.position.z - ride.position.z), lens = view.toScene(g.position, here).distanceTo(view.camera.position);
      // Fades out where it would cover the player or fill the lens, and as its run ends.
      power.value = smoothstep(car ? 2 : 0.5, car ? 5 : 1.8, away) * smoothstep(car ? 3 : 1.6, car ? 7 : 4, lens) * smoothstep(0, 0.5, ghost!.left(ride.time)) * (g.mode === 'crashed' ? Math.max(0, 1 - g.crashTime) : 1);
      const seen = power.value > 0.01 && lens < 700; root.visible = seen && !car; for (const c of cars) c.root.visible = seen && car;
      glow.value = 0.75 * power.value * smoothstep(4, 9, away); beam.visible = seen && glow.value > 0.01;
      if (!seen) return;
      // Grows with distance so it stays a few pixels wide and clears the player's head.
      beam.position.copy(root.position); beam.position.y += 1.5; beam.scale.set(Math.max(0.07, lens * 0.0045), 3 + lens * 0.10, 1);
      beam.rotation.y = Math.atan2(view.camera.position.x - here.x, view.camera.position.z - here.z);
      if (car) { for (const x of drives) x.update(g, paused ? 0 : dt); return; }
      root.quaternion.setFromRotationMatrix(m.makeBasis(g.right as THREE.Vector3, g.up as THREE.Vector3, f.copy(g.forward as THREE.Vector3).negate()));
      motion.update(g, paused ? 0 : dt, time, 0); board.update(motion.deck, motion.base, motion.steer, motion.spin); root.updateMatrixWorld();
    },
    reset() { motion.reset(); for (const x of drives) x.reset(); },
    dispose() { for (const c of cars) { c.root.removeFromParent(); c.dispose(); } root.removeFromParent(); beam.removeFromParent(); beam.geometry.dispose(); ray.dispose(); board.mesh.geometry.dispose(); light.dispose(); shape.dispose(); },
  };
}
