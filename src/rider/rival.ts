// Draws the other racer: the same rider or car in other colours, with their own sparks, smoke and tyre marks, and a small arrow over them.
import * as THREE from 'three/webgpu';
import { mrt, uniform, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, RideState, System, TimedEvent, Vehicle } from '../core/types.ts';
import type { RoadQuery } from '../core/types.ts';
import { smoothstep } from '../core/noise.ts';
import type { View } from '../render/pipeline.ts';
import { createCar } from '../car/index.ts';
import { createRider } from './index.ts';

type N = any;
export interface RivalView extends System {
  /** Who to draw, or null for nobody. */
  race(st: RideState | null, vehicle: Vehicle): void;
  /** What happened to them since the last drawn frame. */
  hear(events: readonly TimedEvent[]): void;
}
const NONE: readonly TimedEvent[] = [];

export function createRivalView(view: Pick<View, 'world' | 'camera' | 'toScene'>, road: RoadQuery, figure: THREE.BufferGeometry): RivalView {
  const rider = createRider(view, road, figure), car = createCar(view, true), show = uniform(0);
  // An arrow pointing down at them, turned to the camera and always at least a few pixels tall.
  const tip = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  tip.colorNode = vec3(2.3, 0.95, 0.10) as N; tip.opacityNode = show as N; tip.mrtNode = mrt({ velocity: vec4(0, 0, 1, 0) }) as N;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 1, 0, 0, 0, 0, 0, 0.35, 0, 0.5, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2]);
  const arrow = new THREE.Mesh(g, tip), here = new THREE.Vector3(); arrow.frustumCulled = false; arrow.renderOrder = 12; arrow.castShadow = false; view.world.add(arrow);
  let st: RideState | null = null, kind: Vehicle = 'board', heard: readonly TimedEvent[] = NONE, warm = 3; // both are drawn for a few frames at load, so neither stutters in later
  const pick = () => { rider.show(!!st && kind === 'board'); car.show(!!st && kind === '86'); arrow.visible = !!st; };
  return {
    race(s, v) { st = s; kind = v; if (!warm) pick(); },
    hear(e) { heard = e; },
    update(f: FrameInfo) {
      if (warm && !--warm) pick();
      const s = st ?? f.ride, mine: FrameInfo = { ...f, ride: s, events: heard, vehicle: kind }; heard = NONE; rider.update(mine); car.update(mine);
      if (!st) { show.value = 0; if (!warm) arrow.visible = false; else arrow.position.copy(s.position as THREE.Vector3); return; }
      const away = view.toScene(st.position, here).distanceTo(view.camera.position), tall = Math.max(0.22, away * 0.017);
      arrow.position.copy(st.position as THREE.Vector3); arrow.position.y += (kind === '86' ? 1.65 : 2.05) + tall * 0.3; arrow.scale.setScalar(tall);
      arrow.rotation.y = Math.atan2(view.camera.position.x - here.x, view.camera.position.z - here.z);
      show.value = 0.9 * smoothstep(5, 11, away) * (1 - smoothstep(420, 560, away)); // close by you can see who it is
    },
    reset(r, ride) { rider.reset?.(r, ride); car.reset?.(r, ride); },
    dispose() { rider.dispose?.(); car.dispose?.(); arrow.removeFromParent(); g.dispose(); tip.dispose(); },
  };
}
