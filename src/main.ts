import { GPUTimer } from 'three/webgpu';
import { createRoad } from './core/road.ts';
import { opponent, driftFeel, Settings } from './core/settings.ts';
import { Input } from './core/input.ts';
import { EventQueue } from './core/events.ts';
import { Records, RunLog } from './core/run-log.ts';
import { Scoreboard } from './core/scoreboard.ts';
import { Ghost, GhostRecorder } from './core/ghost.ts';
import { asset } from './core/asset.ts';
import { Replay } from './core/replay.ts';
import { blendState, copyState, createRideState, deriveWorld } from './core/ride-state.ts';
import type { FrameInfo, InputState, ResetReason, RideState, System, TimedEvent, Vehicle } from './core/types.ts';
import { createView } from './render/pipeline.ts';
import { createRideSim, respawnPoint } from './ride/sim.ts';
import { autopilot } from './ride/autopilot.ts';
import { carPilot, createCarSim } from './ride/car.ts';
import { createRider } from './rider/index.ts';
import { createGhost } from './rider/ghost.ts';
import { createRivalView } from './rider/rival.ts';
import { createRival, GRID, raceGap } from './ride/rival.ts';
import { setRivalContact } from './corridor/contact.ts';
import { createCar } from './car/index.ts';
import { loadSurfaces } from './render/surfaces.ts';
import { loadTerrain } from './landscape/terrain.ts';
import { createLandscape } from './landscape/index.ts';
import { track, TRACK_IDS, TRACKS, type TrackId } from './core/track.ts';
import { createCorridor } from './corridor/index.ts';
import { createCamera } from './speed/camera.ts';
import { createTrails } from './speed/trails.ts';
import { createSpindrift } from './speed/spindrift.ts';
import { createAudio } from './audio/index.ts';
import { createLife } from './life/index.ts';
import { createFireworks } from './life/fireworks.ts';
import { createUi, type Screen } from './ui/index.ts';

// Debug options: ?s=2400 start there  &speed=30 rolling (m/s)  &auto=1 scripted driver  &replay=1 recorded run
//   &ghost=1 race the recorded run, &lead=1 seconds ahead  &rate=6 fast-forward  &clock=6 seconds already gone by  &keep=1 save the result anyway
//   &rival=1 races the other racer (nobody by default with these options)
//   &track=fjord|bay|pass picks the track without saving it
//   &drive=86|board picks the vehicle without saving it
//   &look=real|cartoon|manga|watercolor picks the drawing style without saving it
//   &screen=title|pause|settings|results opens that screen (any of these options skips the title otherwise)
//   &empty=1 leaves the road empty, for tools/title-pictures.mjs
//   &shot=90 step exactly 90 frames, then hold still for a screenshot  &hud=0  &gl=1 WebGL2  &fx=ao,air,wet,taau,blur,bloom
const q = new URLSearchParams(location.search), num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const w = window as unknown as { __ready?: boolean; __info?: unknown; __gpu?: number[] };
const STEP = 1 / 120;
/** Where the title screen's ride begins, with the best view ahead. */
const DEMO = track.demo;

async function start() {
  const app = document.getElementById('app')!, road = createRoad(), settings = new Settings(), input = new Input(), queue = new EventQueue();
  if (q.has('look')) settings.values.cartoon = Math.max(0, ['real', 'cartoon', 'manga', 'watercolor'].indexOf(q.get('look')!)); // for this visit only
  const log = new RunLog();
  // Each vehicle has its own physics, scripted driver, records and ghost.
  const feel = driftFeel(settings.values); settings.watch((v) => driftFeel(v, feel));
  const garage = { board: { sim: createRideSim(road, feel), pilot: autopilot, records: new Records(track.key) }, '86': { sim: createCarSim(road, feel), pilot: carPilot, records: new Records(`${track.key}.86`) } };
  let vehicle: Vehicle = (q.get('drive') ?? (settings.values.vehicle ? '86' : 'board')) === '86' ? '86' : 'board', { sim, pilot, records } = garage[vehicle];
  // One scoreboard for each racer on each track, read when first asked for.
  const boards = new Map<string, Scoreboard>(), scores = (id: TrackId, v: Vehicle) => { const k = TRACKS[id].key + (v === '86' ? '.86' : ''); let b = boards.get(k); if (!b) boards.set(k, b = new Scoreboard(k)); return b; };
  for (const v of ['board', '86'] as const) scores(track.id, v); // before a new best is saved, so an older one is carried over
  const startS = num('s', 0), startV = num('speed', 0), shot = num('shot', 0);
  const debug = ['s', 'speed', 'auto', 'replay', 'shot', 'drive'].some((k) => q.has(k)), wanted = q.get('screen') as Screen | null, titled = !debug && (wanted ?? 'title') === 'title';
  let screen: Screen = titled ? 'title' : 'ride', from: Screen = 'title', done = 0, let_go = false, paused = false;
  /** False while loading: the title screen is already up and takes choices, but there is no game behind it yet.  */
  let ready = false;
  if (titled) app.classList.add('clean', 'aside'); // hidden until the picture is there, and already in its place to the side: a new track must not slide in again
  const ui = createUi(app, road, settings, {
    start: () => { show('ride'); jump(startS, startV, 'start'); }, resume: () => show('ride'), restart: () => { show('ride'); jump(startS, startV, 'restart'); },
    title: () => { show('title'); jump(DEMO, 30, 'teleport'); }, settings: () => { from = screen; show('settings'); }, back: () => show(from),
    scores: () => { from = screen; show('scores'); }, board: (id, v) => scores(id, v).refresh(),
    // Another track is another page load: everything on it is built while loading.
    go: (t) => { if (t === track.id) return; settings.set({ track: TRACK_IDS.indexOf(t) }); const u = new URL(location.href); u.searchParams.set('track', t); location.replace(u); },
    pick: (v) => { if (v === vehicle) return; settings.set({ vehicle: +(v === '86') }); if (!ready) { vehicle = v; ui.vehicle(v); ui.best(garage[v].records.best, garage[v].records.rival); return; } board(v); jump(DEMO, 30, 'teleport'); },
  });
  ui.vehicle(vehicle); ui.best(records.best, records.rival);
  const loading = document.getElementById('loading')!, breath = () => new Promise<void>((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); setTimeout(r); }); }); // long enough to draw the new number; a hidden page draws nothing
  /** share: 0 to 1 of the loading done. */
  const loaded = (share: number) => { if (titled) ui.loading(share); else loading.textContent = `Loading ${Math.round(share * 100)}%`; return breath(); };
  if (titled) { await ui.ready; app.classList.remove('clean'); show('title'); loading.hidden = true; document.getElementById('hold')?.remove(); }
  await loaded(0.01);
  const view = await createView(app, settings, { webgl: q.get('gl') === '1', fx: q.get('fx') ?? undefined });
  // Loading in shares of the time each part takes: files to 35%, scenery to 85%, then the first frame, which prepares everything on the graphics card.
  let ground = 0, scans = 0; const got = () => void loaded(0.03 + 0.32 * (0.5 * ground + 0.5 * scans));
  const [terrain] = await Promise.all([loadTerrain(road, (k) => { ground = k; got(); }), loadSurfaces((k) => { scans = k; got(); }), ...(track.ghosts ?? []).map(async (v) => { // missing: there is simply no ghost until a run is finished
    try { const r = await fetch(asset(`data/ghost-${track.key}.${v}.json`)); if (r.ok) garage[v as Vehicle].records.lend(await r.json()); } catch (e) { console.warn('Ghost missing:', e); }
  })]);
  ui.best(garage[vehicle].records.best, garage[vehicle].records.rival);
  const replay = q.has('replay') ? new Replay(await (await fetch(asset('data/replay.json'))).json(), road) : null;
  const car = createCar(view);
  const rider = createRider(view, road), ghost = createGhost(view, rider.figure), foe = createRivalView(view, road, rider.figure), rival = createRival(road), recorder = new GhostRecorder();
  const stand = q.has('ghost') ? await (await fetch(asset('data/replay.json'))).json() : null;
  let past: Ghost | null = null;
  /** Whether this run has a rival, and everything that happened to them since the last frame. */
  let against = false; const theirs: TimedEvent[] = [];
  settings.watch((v) => ghost.show(!!stand || opponent(v) === 'ghost'));
  // The camera goes first: it also keeps the world centred on the rider.
  const extra = track.id === 'bay' ? (await import('./bay/index.ts')).createBay : track.id === 'pass' ? (await import('./pass/index.ts')).createPass : null;
  const parts: (() => System)[] = [() => createCamera(view, road, settings), () => createLandscape(view, road, terrain), () => createCorridor(view, road, terrain, settings), ...(extra ? [() => extra(view, road, terrain, settings)] : []), () => createLife(view, road, terrain), () => createFireworks(view, road), () => rider, () => car, () => ghost, () => foe, () => createSpindrift(view, settings), () => createTrails(view), () => createAudio(settings, road), () => ui];
  const systems: System[] = [];
  for (const [i, part] of parts.entries()) { systems.push(part()); await loaded(i ? 0.56 + 0.06 * i / parts.length : 0.36); } // the land is the slow one, both here and below
  for (const [i, y] of systems.entries()) { await y.init?.(); await loaded(i ? 0.82 + 0.05 * i / systems.length : 0.63); }
  view.finish();
  /** Swaps what is on the road. */
  function board(v: Vehicle) { vehicle = v; ({ sim, pilot, records } = garage[v]); rider.show(v === 'board'); car.show(v === '86'); ui.vehicle(v); ui.best(records.best, records.rival); }
  board(vehicle);
  if (q.get('empty') === '1') { rider.show(false); car.show(false); }
  if (q.get('hud') === '0') app.classList.add('clean');

  const gpuTimer = q.has('gputime') ? new GPUTimer(view.renderer) : null; // used by tools/perf.mjs
  const prev: RideState = createRideState(), draw: RideState = createRideState();
  const keep = startS === 0 && (!debug || q.get('keep') === '1'), rate = num('rate', 1);
  /** Seconds between the finish line and the results. The bridge has a show to watch first; Space skips it. */
  const outro = road.span ? 9 : 2;
  let hold = 0, time = num('clock', 0), replayT = 0;
  const auto: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  const IDLE: InputState = { steer: 0, tuck: 0, brake: 0, slide: false };
  const useAuto = q.get('auto') === '1' || shot > 0;

  function jump(s: number, v: number, reason: ResetReason) {
    sim.reset(s, v, reason); copyState(sim.state, prev); copyState(sim.state, draw); hold = 0; replayT = 0; queue.drain();
    for (const y of systems) y.reset?.(reason, draw);
    if (reason === 'respawn') return;
    log.clear(); recorder.clear(); done = 0; let_go = false;
    if (reason !== 'teleport') records.refresh();
    const run = reason === 'teleport' ? null : stand ?? (startS === 0 && opponent(settings.values) === 'ghost' ? records.rival?.run ?? null : null);
    past = run && new Ghost(run, road, startS, num('lead', 0)); ghost.race(past, vehicle);
    against = reason !== 'teleport' && !replay && (q.has('rival') || debug ? num('rival', 0) > 0 : opponent(settings.values) === 'rival'); theirs.length = 0;
    if (against) { rival.reset(vehicle, s, v); sim.state.d = GRID.player; deriveWorld(sim.state, road); copyState(sim.state, prev); copyState(sim.state, draw); }
    foe.race(against ? rival.state : null, vehicle); foe.reset?.(reason, rival.state); if (!against) setRivalContact(null);
    if (!demoing()) recorder.step(sim.state);
  }
  /** Space, or A on a pad, pressed afresh during the show. */
  const skipped = () => { const held = input.state.slide; if (!held) let_go = true; return outro > 2 && done > 1 && held && let_go; };
  function demoing() { return screen === 'title' || ((screen === 'settings' || screen === 'scores') && from === 'title'); }
  /** Opens a screen. The world keeps moving behind the title and the results; it stands still behind the rest. */
  function show(next: Screen) {
    screen = next; paused = next === 'pause' || (next === 'settings' && from === 'pause');
    input.hand(next === 'ride'); ui.show(next); app.classList.toggle('aside', demoing());
  }
  const size = () => { view.resize(innerWidth, innerHeight); for (const s of systems) s.resize?.(innerWidth, innerHeight); };
  addEventListener('resize', size); size();
  input.on((a) => {
    if (a === 'restart' && (screen === 'ride' || screen === 'pause' || screen === 'results')) { show('ride'); jump(startS, startV, 'restart'); }
    if (a === 'pause') { if (screen === 'ride' && !done) show('pause'); else if (screen === 'pause') show('ride'); else if (screen === 'settings' || screen === 'scores') show(from); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && screen === 'ride' && !useAuto && !done) show('pause'); });

  function frame(dt: number) {
    let events = queue.drain();
    const demo = demoing();
    if (!input.riding) { const m = input.menu(); if (m.back && (screen === 'pause' || screen === 'settings' || screen === 'scores')) show(screen === 'pause' ? 'ride' : from); else ui.menu(m); }
    if (!paused) {
      time += dt;
      if (replay) {
        const t0 = replayT; replayT = Math.min(replay.duration, replayT + dt);
        copyState(replay.at(replayT), draw); events = replay.eventsBetween(t0, replayT);
      } else {
        hold += dt * rate;
        while (hold >= STEP) {
          copyState(sim.state, prev);
          sim.step(STEP, useAuto || demo ? pilot(sim.state, road, auto) : input.riding ? input.poll() : IDLE, (e) => queue.push(e, sim.state.time));
          if (against) rival.step(STEP, sim.state, (e) => queue.push(e, sim.state.time), (e) => theirs.push({ ...e, time: sim.state.time }));
          hold -= STEP; if (!demo) recorder.step(sim.state);
          if (sim.state.mode === 'crashed' && sim.state.speed === 0 && sim.state.crashTime > 1.2) { const at = respawnPoint(road, sim.state.s); jump(at.s, at.speed, 'respawn'); queue.push({ type: 'respawn' }, sim.state.time); }
        }
        blendState(prev, sim.state, hold / STEP, draw, road); if (against) { rival.blend(hold / STEP); setRivalContact(rival.state, vehicle); foe.hear(theirs.splice(0)); } events = [...events, ...queue.drain()];
        if (demo) { if (sim.state.mode === 'finished') jump(DEMO, 30, 'teleport'); events = []; }
        else {
          log.add(draw, events, dt * rate);
          if (keep) for (const e of events) if (e.type === 'section' || e.type === 'finish') { // areas count even if the run is given up later
            const { splits } = log.result, i = e.type === 'section' ? e.index - 1 : splits.length - 1, b = scores(track.id, vehicle), now = Date.now();
            b.area(i, splits[i] - (i ? splits[i - 1] : 0), now); if (e.type === 'finish') b.run(e.time, e.score, now);
          }
          // Let the rider roll out under the finish gate before the results come up.
          if (sim.state.mode === 'finished' && screen === 'ride' && ((done += dt) > outro || skipped())) { ui.results(log.result, keep ? records.offer(log.result, recorder.data) : null, against ? rival.outcome() : null); ui.best(records.best, records.rival); show('results'); }
        }
      }
    } else if (input.riding) input.poll();
    app.classList.toggle('finale', outro > 2 && done > 0.8 && screen === 'ride');
    ui.rival(past && !demo && (stand || opponent(settings.values) === 'ghost') && draw.mode !== 'finished' ? past.gap(draw.time, draw.s) : null);
    ui.race(against && !demo && draw.mode !== 'finished' ? raceGap(draw, rival.state) : null, rival.state.s - draw.s);
    const info: FrameInfo = { dt, time, ride: draw, events, paused, vehicle };
    view.updateAtmosphere(Math.min(1, draw.s / (road.finish + 70)), draw);
    for (const s of systems) s.update(info);
    gpuTimer?.begin(); view.render(dt);
    gpuTimer?.end().then((t) => { if (t) (w.__gpu ??= []).push(t.delta); });
    if (gpuTimer) Object.assign(w.__info as object, { draws: view.renderer.info.render.drawCalls, triangles: view.renderer.info.render.triangles });
  }

  w.__info = { backend: (view.renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'webgpu' : 'webgl2' };
  if (wanted || !debug) {
    if (wanted === 'results') ui.results({ time: 182.31, score: 36297, top: 51.4, drifts: 4, longest: 3.2, nearMisses: 2, crashes: 1, rush: 41, splits: [33.2, 71.9, 111.4, 152.8, 182.31] }, { newTime: true, newScore: false, before: { time: 185.02, score: 37120, splits: [33.0, 72.4, 113.9, 154.6, 185.02] } });
    if (!titled) show(wanted ?? 'title'); jump(wanted && debug ? startS : DEMO, wanted && debug ? startV : 30, 'teleport');
  } else jump(startS, startV, 'start');
  await loaded(0.88); ready = true;
  const begun = () => { if (loading.isConnected) { loading.remove(); if (titled) ui.loading(null); } };
  if (shot > 0) Object.assign(w, { async __look(from: number[], to: number[], fov: number) { // looks from one place in the world to another
    const cam = view.camera; view.toScene({ x: from[0], y: from[1], z: from[2] }, cam.position); cam.fov = fov; cam.updateProjectionMatrix(); const o = cam.position.clone(); view.toScene({ x: to[0], y: to[1], z: to[2] }, o); cam.lookAt(o); cam.updateMatrixWorld(); for (let i = 0; i < 24; i++) { view.render(1 / 60); await new Promise(requestAnimationFrame); }
  }, async __orbit(x: number, y: number, z: number, look: number) { // walks round the car or rider: tools and close-up pictures
    const cam = view.camera, root = vehicle === '86' ? car.root : rider.root, o = root.position, d = cam.position.clone().set(x, y, z).applyQuaternion(root.quaternion), at = view.toScene({ x: o.x + d.x, y: o.y + d.y, z: o.z + d.z }, cam.position); cam.fov = 34; cam.updateProjectionMatrix();
    cam.lookAt(at.x - d.x, o.y + look, at.z - d.z); cam.updateMatrixWorld(); for (let i = 0; i < 24; i++) { view.render(1 / 60); await new Promise(requestAnimationFrame); }
  } });
  if (shot > 0) {
    // One exact step per drawn frame, whatever the machine's speed.
    let n = 0;
    view.renderer.setAnimationLoop(() => { if (n < shot) { frame(1 / 60); n++; begun(); } else if (n++ === shot + 2) { w.__ready = true; view.renderer.setAnimationLoop(null); } });
  } else {
    let last = performance.now();
    view.renderer.setAnimationLoop(() => { const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; frame(Math.max(dt, 1e-4)); begun(); w.__ready = true; });
  }
}
start().catch((e) => { document.getElementById('hold')?.remove(); const l = document.getElementById('loading'); if (l) { l.hidden = false; l.className = 'failed'; } if (l) l.textContent = `Could not start: ${e.message ?? e}`; throw e; });
