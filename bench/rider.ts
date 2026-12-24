// Rider on a turntable. Options:
//   pose=stand|ready|tuck|tuckL|tuckR|carveL|carveR|slideL|slideR|brake|push|wobble|crash   phase=0-1 for push and crash (or seconds for wobble)
//   angle=0 behind, 90 rider's right, 180 front   height=1.5 dist=3.9 fov=33   light=dusk|late|studio
//   scrape=1 rubs a rail on the right   replay=1&t=133 plays public/data/replay.json   live=1 keeps moving   stats=1 prints draw calls
import * as THREE from 'three/webgpu';
import { createView } from '../src/render/pipeline.ts';
import { Settings } from '../src/core/settings.ts';
import { createRoad } from '../src/core/road.ts';
import { Replay } from '../src/core/replay.ts';
import { createRideState } from '../src/core/ride-state.ts';
import type { RideState } from '../src/core/types.ts';
import { createRider } from '../src/rider/index.ts';
import { applyPose } from './rider-poses.ts';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d), w = window as any;
// hide=1 leaves the rider out, to compare draw calls
const app = document.getElementById('app')!, view = await createView(app, new Settings(), { fx: q.get('fx') ?? 'ao,taau,bloom' });
view.renderer.info.autoReset = false;
const road = createRoad(), replay = q.has('replay') ? new Replay(await (await fetch('/data/replay.json')).json(), road) : null;
const rider = createRider(view, replay ? road : undefined), light = q.get('light') ?? 'dusk'; if (q.has('hide')) view.world.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false; });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: light === 'studio' ? 0x6a6d72 : 0x2c2e33, roughness: 0.9 })); ground.receiveShadow = true; view.world.add(ground);
if (light === 'studio') { const k = new THREE.DirectionalLight(0xffffff, 2.2); k.position.set(-3, 5, 4); view.scene.add(k, new THREE.HemisphereLight(0xffffff, 0x888888, 1.6)); }
view.resize(innerWidth, innerHeight);

const pose = q.get('pose') ?? 'stand', ride: RideState = createRideState(); ride.forward.z = -1; ride.right.x = 1; ride.clearLeft = ride.clearRight = q.has('scrape') ? 0.35 : 3;
let time = 0, t0 = num('t', 0);
function frame(dt: number) {
  time += dt;
  const r = replay ? replay.at(t0 + time) : applyPose(ride, pose, time, q.has('phase') ? num('phase', 0) : undefined);
  if (!replay) r.position.z -= r.speed * dt; // really travels, so sparks fall behind
  view.recentre(r.position.x, r.position.z);
  rider.update({ dt, time, ride: r, events: replay ? replay.eventsBetween(t0 + time - dt, t0 + time) : q.has('scrape') ? [{ type: 'scrape', side: 1, edge: 'rail', force: 0.7, time }] : [], paused: false });
  { ground.position.copy(r.position as THREE.Vector3); ground.quaternion.copy(rider.root.quaternion); }
  view.updateAtmosphere(light === 'late' ? 0.75 : light === 'studio' ? 0.0 : 0.35, r);
  const a = num('angle', 0) * Math.PI / 180, h = num('height', 1.5), d = num('dist', 3.9), c = view.camera, p = new THREE.Vector3();
  view.toScene(r.position, p); const off = new THREE.Vector3(Math.sin(a) * d, h, Math.cos(a) * d).applyQuaternion(rider.root.quaternion);
  c.position.copy(p).add(off); c.fov = num('fov', 33); c.updateProjectionMatrix(); c.lookAt(p.x + num('lx', 0), p.y + num('ly', 0.72), p.z); c.updateMatrixWorld();
  view.renderer.info.reset(); view.render(dt);
}
w.__info = { backend: (view.renderer.backend as any).isWebGPUBackend ? 'webgpu' : 'webgl2' };
let n = 0; const frames = num('frames', 150);
view.renderer.setAnimationLoop(() => {
  if (n < frames || q.has('live')) { frame(1 / 60); n++; }
  if (n >= frames && !w.__ready) { if (q.has('stats')) console.warn(`triangles ${rider.triangles}, draw calls in frame ${view.renderer.info.render.drawCalls}, errors ${JSON.stringify(rider.motion.error)}`); w.__ready = true; }
});
