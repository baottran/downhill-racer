// Everything that stands on the Golden Gate track and nowhere else.
import type { RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { Settings } from '../core/settings.ts';
import type { View } from '../render/pipeline.ts';
import { buildBridge } from './bridge.ts';
import { buildBoats, buildCity } from './city.ts';
import { buildFalls } from './falls.ts';
import { createFireworks } from './fireworks.ts';
import { buildFog } from './fog.ts';
import { createGrass } from './grass.ts';
import { buildShafts, buildTrees } from './redwoods.ts';

export function createBay(view: View, road: RoadQuery, terrain: TerrainQuery, settings: Settings): System {
  // Deep in the forest nothing beyond it can be seen, so it is not drawn.
  let beyond: { visible: boolean }[] = [], grass: ReturnType<typeof createGrass> | null = null, falls: { visible: boolean } | null = null, sparks: ReturnType<typeof createFireworks> | null = null;
  return { init() { beyond = buildTrees(view, road, terrain); buildShafts(view, road); buildBridge(view, road); buildCity(view, road, terrain); buildBoats(view, terrain); beyond.push(buildFog(view, road, terrain)); grass = createGrass(view, road, settings); falls = buildFalls(view, road); sparks = createFireworks(view, road); }, update(f) { grass?.update(f); sparks?.update(f); if (falls) falls.visible = f.ride.s > 120 && f.ride.s < 455; const open = f.ride.s > 640; for (const m of beyond) m.visible = open; } };
}
