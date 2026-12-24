// Placeholder rider: simple shapes that show stance and lean. The Rider agent replaces this.
import * as THREE from 'three/webgpu';
import type { FrameInfo, System } from '../core/types.ts';
import { keepSharp, type View } from '../render/pipeline.ts';

export function createRider(view: View): System {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const mat = (color: number, roughness = 0.85) => { const m = new THREE.MeshStandardNodeMaterial({ color, roughness }); m.mrtNode = keepSharp; return m; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], parent: THREE.Object3D) => { const o = new THREE.Mesh(g, m); o.position.set(...p); o.castShadow = true; parent.add(o); return o; };
  const board = add(new THREE.BoxGeometry(0.24, 0.02, 0.98), mat(0x3a2415), [0, 0.12, 0], root);
  for (const z of [-0.33, 0.33]) for (const x of [-0.1, 0.1]) add(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 16).rotateZ(Math.PI / 2), mat(0x887755), [x, -0.084, z], board);
  const legs = [-0.22, 0.24].map((z) => add(new THREE.CapsuleGeometry(0.085, 0.55, 6, 12), mat(0x141b2b), [0, 0.42, z], body));
  const torso = add(new THREE.CapsuleGeometry(0.19, 0.42, 8, 16), mat(0xbdb39c), [0, 0.98, 0], body);
  const head = add(new THREE.SphereGeometry(0.145, 24, 16), mat(0xe09a10, 0.35), [0, 1.42, -0.05], body);
  view.world.add(root);
  const m = new THREE.Matrix4(), r = new THREE.Vector3(), u = new THREE.Vector3(), f = new THREE.Vector3();
  return {
    update({ ride }: FrameInfo) {
      r.copy(ride.right as THREE.Vector3); u.copy(ride.up as THREE.Vector3); f.copy(ride.forward as THREE.Vector3).negate();
      root.position.copy(ride.position as THREE.Vector3); root.quaternion.setFromRotationMatrix(m.makeBasis(r, u, f));
      board.rotation.set(0, -ride.slideAngle, -ride.lean * 0.18);
      const crouch = Math.max(ride.tuck, ride.slide * 0.9);
      body.rotation.set(0, -ride.slideAngle * 0.6, -ride.lean * (0.35 + 0.35 * ride.slide));
      for (const l of legs) { l.scale.y = 1 - crouch * 0.45; l.position.y = 0.42 - crouch * 0.12; }
      torso.position.y = 0.98 - crouch * 0.42; torso.rotation.x = -crouch * 1.2; torso.position.z = -crouch * 0.12;
      head.position.set(0, 1.42 - crouch * 0.66, -0.05 - crouch * 0.42);
    },
  };
}
