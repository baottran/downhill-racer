import { GPUTimer } from 'three/webgpu';
import { createRoad } from './core/road.ts';
import { Settings } from './core/settings.ts';
import { Input } from './core/input.ts';
import { EventQueue } from './core/events.ts';
import { Replay } from './core/replay.ts';
import { blendState, copyState, createRideState } from './core/ride-state.ts';
import type { FrameInfo, InputState, ResetReason, RideState, System } from './core/types.ts';
import { createView } from './render/pipeline.ts';
import { createRideSim, respawnPoint } from './ride/sim.ts';
import { autopilot } from './ride/autopilot.ts';
import { createRider } from './rider/index.ts';
import { loadTerrain } from './landscape/terrain.ts';
import { createLandscape } from './landscape/index.ts';
import { createCorridor } from './corridor/index.ts';
import { createCamera } from './speed/camera.ts';
import { createTrails } from './speed/trails.ts';
import { createSpindrift } from './speed/spindrift.ts';
import { createAudio } from './audio/index.ts';
import { createUi } from './ui/index.ts';

// Debug options: ?s=2400 start there  &speed=30 rolling (m/s)  &auto=1 scripted driver  &replay=1 recorded run
//   &shot=90 step exactly 90 frames, then hold still for a screenshot  &hud=0  &gl=1 WebGL2  &fx=ao,taau,blur,bloom
const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const w = window as unknown as { __ready?: boolean; __info?: unknown; __gpu?: number[] };
const STEP = 1 / 120;

async function start() {
  const app = document.getElementById('app')!, road = createRoad(), settings = new Settings(), input = new Input(), queue = new EventQueue();
  const view = await createView(app, settings, { webgl: q.get('gl') === '1', fx: q.get('fx') ?? undefined });
  const terrain = await loadTerrain(road), sim = createRideSim(road), ui = createUi(app, road);
  const replay = q.has('replay') ? new Replay(await (await fetch('/data/replay.json')).json(), road) : null;
  // The camera goes first: it also keeps the world centred on the rider.
  const systems: System[] = [createCamera(view, road, settings), createLandscape(view, road, terrain), createCorridor(view, road, terrain), createRider(view, road), createSpindrift(view, settings), createTrails(view), createAudio(settings, road), ui];
  for (const s of systems) await s.init?.();
  if (q.get('hud') === '0') app.classList.add('clean');

  const gpuTimer = q.has('gputime') ? new GPUTimer(view.renderer) : null; // used by tools/perf.mjs
  const prev: RideState = createRideState(), draw: RideState = createRideState();
  const startS = num('s', 0), startV = num('speed', 0), shot = num('shot', 0);
  let paused = false, hold = 0, time = 0, replayT = 0;
  const auto: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  const useAuto = q.get('auto') === '1' || shot > 0;

  function jump(s: number, v: number, reason: ResetReason) {
    sim.reset(s, v, reason); copyState(sim.state, prev); copyState(sim.state, draw); hold = 0; replayT = 0; queue.drain();
    for (const y of systems) y.reset?.(reason, draw);
    ui.message('');
  }
  const size = () => { view.resize(innerWidth, innerHeight); for (const s of systems) s.resize?.(innerWidth, innerHeight); };
  addEventListener('resize', size); size();
  input.on((a) => {
    if (a === 'restart') { paused = false; jump(startS, startV, 'restart'); }
    if (a === 'pause' && sim.state.mode !== 'finished') { paused = !paused; ui.message(paused ? 'Paused. Esc to carry on, R to restart' : ''); }
  });

  function frame(dt: number) {
    let events = queue.drain();
    if (!paused) {
      time += dt;
      if (replay) {
        const t0 = replayT; replayT = Math.min(replay.duration, replayT + dt);
        copyState(replay.at(replayT), draw); events = replay.eventsBetween(t0, replayT);
      } else {
        hold += dt;
        while (hold >= STEP) {
          copyState(sim.state, prev);
          sim.step(STEP, useAuto ? autopilot(sim.state, road, auto) : input.poll(), (e) => queue.push(e, sim.state.time));
          hold -= STEP;
          if (sim.state.mode === 'crashed' && sim.state.speed === 0 && sim.state.crashTime > 1.2) { const at = respawnPoint(road, sim.state.s); jump(at.s, at.speed, 'respawn'); queue.push({ type: 'respawn' }, sim.state.time); }
        }
        blendState(prev, sim.state, hold / STEP, draw, road); events = [...events, ...queue.drain()];
        if (sim.state.mode === 'finished') ui.message(`Finished in ${Math.floor(sim.state.time / 60)}:${String(Math.floor(sim.state.time % 60)).padStart(2, '0')}. R to ride again`);
      }
    } else input.poll();
    const info: FrameInfo = { dt, time, ride: draw, events, paused };
    view.updateAtmosphere(draw.s / road.length, draw);
    for (const s of systems) s.update(info);
    gpuTimer?.begin(); view.render(dt);
    gpuTimer?.end().then((t) => { if (t) (w.__gpu ??= []).push(t.delta); });
    if (gpuTimer) Object.assign(w.__info as object, { draws: view.renderer.info.render.drawCalls, triangles: view.renderer.info.render.triangles });
  }

  w.__info = { backend: (view.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2' };
  jump(startS, startV, 'start');
  document.getElementById('loading')?.remove();
  if (shot > 0) {
    // One exact step per drawn frame, whatever the machine's speed.
    let n = 0;
    view.renderer.setAnimationLoop(() => { if (n < shot) { frame(1 / 60); n++; } else if (n++ === shot + 2) { w.__ready = true; view.renderer.setAnimationLoop(null); } });
  } else {
    let last = performance.now();
    view.renderer.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; frame(Math.max(dt, 1e-4)); });
    w.__ready = true;
  }
}
start().catch((e) => { const l = document.getElementById('loading'); if (l) l.textContent = `Could not start: ${e.message ?? e}`; throw e; });
