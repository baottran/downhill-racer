// Section table and events for the scripted driver: node tools/ride-report.ts
import { createRoad } from '../src/core/road.ts';
import { ride } from '../src/ride/bots.ts';
import { autopilot } from '../src/ride/autopilot.ts';
const road = createRoad(), r = ride(road, autopilot);
console.log(`${r.finished ? 'finished' : 'DID NOT FINISH'} in ${r.time.toFixed(1)} s, score ${r.score.toFixed(0)}, top ${(r.top * 3.6).toFixed(0)} km/h, ${JSON.stringify(r.counts)}`);
road.sections.forEach((q, i) => { const x = r.sections[i]; if (x) console.log(`${q.name.padEnd(16)} ${x.time.toFixed(1).padStart(5)} s  avg ${((x.dist / x.time) * 3.6).toFixed(0)} (target ${(q.targetSpeed * 3.6).toFixed(0)})  min ${(x.min * 3.6).toFixed(0)}  max ${(x.max * 3.6).toFixed(0)}`); });
for (const e of r.events) if (!['scrape', 'push'].includes(e.type)) console.log(e.time.toFixed(1).padStart(6), Math.round(e.s), (e.speed * 3.6).toFixed(0), JSON.stringify(e));
