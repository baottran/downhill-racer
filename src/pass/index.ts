// Everything that stands on the Tokyo Pass and nowhere else.
import { vec3 } from 'three/tsl';
import type { RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { Settings } from '../core/settings.ts';
import type { View } from '../render/pipeline.ts';
import { buildShafts } from '../bay/redwoods.ts';
import { buildShrine, buildStrings } from './shrine.ts';
import { createTitans } from './titans.ts';
import { buildTokyo } from './tokyo.ts';
import { buildMist } from './mist.ts';
import { buildBamboo } from './bamboo.ts';
import { buildVillage } from './village.ts';
import { buildTrees, createPetals } from './trees.ts';

export function createPass(view: View, road: RoadQuery, terrain: TerrainQuery, _settings: Settings): System {
  let petals: ReturnType<typeof createPetals> | null = null, titans: ReturnType<typeof createTitans> | null = null, mist: ReturnType<typeof buildMist> | null = null;
  return {
    init() { buildTrees(view, road, terrain); buildShafts(view, road, 960, vec3(0.30, 0.44, 0.80)); buildShrine(view, road, terrain); buildStrings(view, road); buildTokyo(view, road, terrain); buildVillage(view, road, terrain); buildBamboo(view, road, terrain); mist = buildMist(view, road, terrain); titans = createTitans(view, terrain); petals = createPetals(view); },
    update(f) { petals?.update(f); titans?.update(f); mist?.update(f); },
  };
}
