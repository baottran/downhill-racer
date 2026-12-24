// Records a full scripted run: node tools/make-replay.ts
import { writeFileSync } from 'node:fs';
import { createRoad } from '../src/core/road.ts';
import { createRideSim } from '../src/ride/sim.ts';
import { autopilot } from '../src/ride/autopilot.ts';
import { Recorder } from '../src/core/replay.ts';
const road = createRoad(), sim = createRideSim(road), rec = new Recorder(30), input = { steer: 0, tuck: 0, brake: 0, slide: false };
sim.reset(0, 0);
const top: number[] = [], low: number[] = [], t0: number[] = [];
let step = 0, scrapes = 0;
for (; step < 120 * 600 && sim.state.mode !== 'finished'; step++) {
  if (step % 4 === 0) rec.add(sim.state);
  const i = sim.state.section, v = sim.state.speed * 3.6;
  top[i] = Math.max(top[i] ?? 0, v); low[i] = Math.min(low[i] ?? 999, v); t0[i] ??= sim.state.time;
  sim.step(1 / 120, autopilot(sim.state, road, input), (e) => { if (e.type === 'scrape') scrapes++; if (e.type !== 'scrape' || step % 12 === 0) rec.data.events.push({ ...e, time: sim.state.time }); });
}
rec.add(sim.state);
writeFileSync('public/data/replay.json', JSON.stringify(rec.data));
console.log(`${sim.state.mode} at s ${sim.state.s.toFixed(0)}, ${sim.state.time.toFixed(0)} s, scrape steps ${scrapes}, frames ${rec.data.frames.length}`);
road.sections.forEach((q, i) => console.log(q.name.padEnd(16), `avg ${((q.end - q.start) / ((t0[i + 1] ?? sim.state.time) - t0[i]) * 3.6).toFixed(0)} (target ${(q.targetSpeed * 3.6).toFixed(0)})  min ${low[i].toFixed(0)}  max ${top[i].toFixed(0)} km/h`));
