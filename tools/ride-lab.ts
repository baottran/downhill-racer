// Compares playing styles over the whole run: node tools/ride-lab.ts
import { createRoad } from '../src/core/road.ts';
import { ride } from '../src/ride/bots.ts';
import * as S from '../src/ride/styles.ts';
const road = createRoad();
for (const [name, make] of Object.entries(S.styles)) {
  const r = ride(road, make());
  const causes: Record<string, number> = {};
  for (const e of r.events) if (e.type === 'crash') causes[e.cause] = (causes[e.cause] ?? 0) + 1;
  console.log(name.padEnd(14), r.finished ? 'ok ' : 'DNF', r.time.toFixed(0).padStart(4), 's  score', r.score.toFixed(0).padStart(6), ' top', (r.top * 3.6).toFixed(0), ' crashes', JSON.stringify(causes), ' slides', r.counts.slideEnd ?? 0, ' scrape s', ((r.counts.scrape ?? 0) / 120).toFixed(1), ' near', r.counts.nearMiss ?? 0, ' warn', r.counts.wobbleWarning ?? 0);
}
