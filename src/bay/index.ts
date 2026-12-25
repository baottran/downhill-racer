// Everything that stands on the Golden Gate track and nowhere else.
import type { RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { buildBridge } from './bridge.ts';
import { buildBoats, buildCity } from './city.ts';
import { buildShafts, buildTrees } from './redwoods.ts';

export function createBay(view: View, road: RoadQuery, terrain: TerrainQuery): System {
  return { init() { buildTrees(view, road, terrain); buildShafts(view, road); buildBridge(view, road); buildCity(view, road, terrain); buildBoats(view, terrain); }, update() {} };
}
