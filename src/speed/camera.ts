// Chase camera, flown like a camera car: low and close, left behind when the rider surges, leaning into bends, widening with speed.
import * as THREE from 'three/webgpu';
import type { FrameInfo, RideState, RoadQuery, System, Vec3 } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import type { Settings } from '../core/settings.ts';
import { track } from '../core/track.ts';
import { clamp, lerp, noise3, smoothstep } from '../core/noise.ts';

/** Seconds ahead, and how much each counts. */
const SIGHT = [[0.9, 0.35], [1.5, 0.4], [2.2, 0.25]] as const;

/** Slopes between which the camera starts looking up towards level, and how far: more on the pass, which is steep all the way down. */
const FALL = track.id === 'pass' ? [0.05, 0.14, 0.125] : [0.1, 0.2, 0.075];

export function createCamera(view: View, road: RoadQuery, settings: Settings): System {
  const cam = view.camera, pos = new THREE.Vector3(), look = new THREE.Vector3(), rider = new THREE.Vector3(), hero = new THREE.Vector3(), aim = new THREE.Vector3(), inView = new THREE.Vector3(), t: Vec3 = { x: 0, y: 0, z: 0 };
  let height = 1.6, side = 0, aheadD = 0, roll = 0, drift = 0, turn = 0, steep = 0, since = 0, lag = 0, lagV = 0, lastV = 0, jolt = 0, tele = 0, hfov = 70, heading = 0, fresh = true;
  const ease = (v: number, target: number, rate: number, dt: number) => lerp(v, target, 1 - Math.exp(-rate * dt));

  function update({ dt, time, ride, events, paused, vehicle }: FrameInfo) {
    const car = vehicle === '86';
    if (paused && !fresh) dt = 0;
    const v = ride.speed, fast = smoothstep(8, 40, v), S = settings.values, here = road.sample(ride.s), travel = here.heading + ride.yaw;
    const next = road.sample(ride.s + clamp(v * 1.1, 8, 34));
    const bend = clamp(next.curvature * 60, -1, 1);
    const k = fresh ? 1e6 : 1;
    // Where the road goes over the next two seconds, seen from the rider: 0 straight on, 1 clearly to the right.
    let way = 0;
    for (const [sec, share] of SIGHT) {
      road.toWorld(ride.s + Math.max(v, 7) * sec, 0, 0, t); const x = t.x - ride.position.x, z = t.z - ride.position.z;
      way += share * Math.atan2(x * Math.cos(travel) + z * Math.sin(travel), x * Math.sin(travel) - z * Math.cos(travel));
    }
    // Step to the inside of the coming bend and up a little, so the rider's body is not between the eye and the turn. In a drift the rider already hangs out of the way.
    turn = ease(turn, Math.tanh(way / 0.10) * (1 - ride.slide) * (1 - 0.6 * smoothstep(0.25, 0.7, Math.abs(way))), 2.6 * k, dt || 1e-3);
    height = ease(height, (car ? lerp(2.05, 1.75, fast) : lerp(1.62, 1.12, fast) - 0.18 * ride.tuck) - 0.14 * ride.rush + 0.36 * Math.abs(turn), 2.5 * k, dt || 1e-3);
    drift = ease(drift, ride.slide, 5 * k, dt || 1e-3); // drifts swing wide of the camera, so it drops back to keep the board in view
    side = ease(side, turn * (car ? 1.7 : 1.05), 5 * k, dt || 1e-3);
    aheadD = ease(aheadD, ride.d * 0.5, 3 * k, dt || 1e-3);
    steep = ease(steep, smoothstep(FALL[0], FALL[1], here.grade), 2.5 * k, dt || 1e-3);
    heading = ease(heading, travel, 7 * k, dt || 1e-3);
    // Surges: the rider pulls away from the camera, which then catches up like something on a spring.
    if (fresh) { lag = lagV = jolt = 0; lastV = v; }
    const pull = dt > 0 ? clamp((v - lastV) / dt, -12, 12) : 0; lastV = v;
    for (const e of events) if (e.type === 'boost') { jolt = Math.max(jolt, [1, 0.55, 1.5][e.phase - 1]); lagV += [3.2, 1.6, 5][e.phase - 1] * S.fov; }
    if (dt > 0) { lagV += (30 * (pull * 0.07 * S.fov - lag) - 7.5 * lagV) * dt; lag = clamp(lag + lagV * dt, -0.7, 1.6); jolt *= Math.exp(-3.2 * dt); }
    tele = ease(tele, ride.boost, (ride.boost > tele ? 7 : 1.6) * k, dt || 1e-3);
    // The view widens with speed and again with boost; the camera moves in to match, so the rider keeps their size.
    const want = lerp(70, 70 + 28 * S.fov, fast) + S.fov * (12 * tele + 9 * ride.rush);
    hfov += fresh ? want - hfov : clamp(want - hfov, -16 * dt, 60 * dt);
    const half = Math.tan(hfov * Math.PI / 360), dist = (car ? 6.6 : 3.9) * Math.tan(35 * Math.PI / 180) / half + 0.35 + (car ? 1.9 : 1.1) * drift + 0.6 * Math.abs(turn) + 0.7 * steep + lag;

    // Stand behind the direction of travel, but never inside a wall or beyond the edge.
    const px = ride.position.x - Math.sin(heading) * dist + here.right.x * side, pz = ride.position.z + Math.cos(heading) * dist + here.right.z * side;
    const dx = px - here.x, dz = pz - here.z, along = dx * Math.sin(here.heading) - dz * Math.cos(here.heading);
    const back = road.sample(ride.s + along), bd = (px - back.x) * Math.cos(back.heading) + (pz - back.z) * Math.sin(back.heading);
    const d = clamp(bd, -road.edge(back.s, -1).offset + 0.5, road.edge(back.s, 1).offset - 0.5);
    road.toWorld(ride.s + along, d, height, t);
    view.recentre(ride.position.x, ride.position.z);
    view.toScene(t, pos); view.toScene(ride.position, rider);

    // Look between the rider and the road ahead.
    road.toWorld(ride.s + clamp(v * 1.15, 9, 36), aheadD, 0.9, t); view.toScene(t, look);
    const near = rider.clone().addScaledVector(new THREE.Vector3(ride.forward.x, ride.forward.y, ride.forward.z), 7); near.y += car ? 0.85 : 0.75 - 0.35 * drift;
    look.lerp(near, car ? lerp(0.55, 0.8, drift) : 0.55); // a car thrown sideways is long: look more at it, so its tail stays in the picture
    // Riding along with the road hides how steep it is. On a steep pitch, look up towards level, so the road visibly falls away below the horizon.
    look.y += steep * pos.distanceTo(look) * FALL[2];
    cam.position.copy(pos); cam.up.set(0, 1, 0); cam.lookAt(look);

    // The bridge finish: a second after the line the camera swings low all the way round the rider, then settles behind them,
    // looking up at the tower, the sunset and the fireworks.
    since = ride.mode === 'finished' && road.span ? since + dt : 0;
    const show = smoothstep(1, 2.4, since);
    if (show > 0) {
      const u = clamp((since - 1) / 6, 0, 1), swing = lerp(0, 5.85, u * u * u * (u * (u * 6 - 15) + 10)) + 0.02 * Math.max(0, since - 6), end = smoothstep(4.2, 7, since);
      const R = (car ? lerp(6.6, 6.2, end) : lerp(3.6, 3.3, end)), side2 = clamp(ride.d - Math.sin(swing) * R, -9.6, 9.6), over = smoothstep(5.2, 6.8, Math.abs(side2));
      const tall = Math.max(lerp(car ? 1.25 : 1.05, car ? 0.75 : 0.50, end), over * 1.45);
      road.toWorld(ride.s - Math.cos(swing) * R, side2, tall, t); view.toScene(t, hero);
      // Aim at the rider, then drift off to the right of them and up, so they stand to one side of the view.
      const yaw = Math.atan2(rider.x - hero.x, -(rider.z - hero.z)) + end * (car ? 0.26 : 0.30), up = lerp(car ? -0.02 : 0.02, 0.20, end);
      aim.set(hero.x + Math.sin(yaw) * 10, hero.y + up * 10, hero.z - Math.cos(yaw) * 10);
      cam.position.lerp(hero, show); look.lerp(aim, show); cam.lookAt(look);
    }

    // Whoever drifts out to the edge of the road stays in the picture: past a point the camera turns with them.
    cam.updateMatrixWorld(); inView.copy(rider); inView.y += 0.6; if (!car) inView.addScaledVector(here.right as THREE.Vector3, 0.6 * ride.slide * Math.sign(ride.slideAngle)); // a slide lies well to one side of the board
    inView.applyMatrix4(cam.matrixWorldInverse);
    const off = inView.x / Math.max(-inView.z, 0.5) / half, wide = Math.abs(off);
    if (wide > 0.40) cam.rotateY((Math.atan(Math.sign(off) * (0.40 + 0.18 * (1 - Math.exp((0.40 - wide) / 0.18))) * half) - Math.atan(off * half)) * (1 - show));

    roll = ease(roll, -(ride.lean * 0.13 + bend * 0.035) * fast * S.roll * (1 - show), 5 * k, dt || 1e-3);
    // Road buzz grows with speed; a boost lands as one firm jolt that dies away.
    const a = 0.005 * S.shake * (fast * fast * 0.8 + ride.slide * 0.35 + tele * 0.45 + ride.rush * 0.5 + jolt * 2.2 + ride.wobble * 0.5);
    cam.rotateZ(roll + a * noise3(time * 17, 1, 0)); cam.rotateX(a * noise3(time * 23, 2, 0)); cam.rotateY(a * 0.7 * noise3(time * 19, 3, 0));
    const vfov = 2 * Math.atan(half / Math.max(cam.aspect, 1.2)) * 180 / Math.PI;
    if (Math.abs(vfov - cam.fov) > 1e-4) { cam.fov = vfov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    fresh = false;
  }
  return { update, reset(_r, _s: RideState) { fresh = true; } };
}
