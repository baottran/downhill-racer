// Placeholder terrain. The Landscape agent replaces this with the baked, eroded one behind the same interface.
import type { RoadQuery, TerrainQuery } from '../core/types.ts';
import { fbm, lerp, smoothstep } from '../core/noise.ts';

export function placeholderTerrain(road: RoadQuery): TerrainQuery {
  return {
    height(x, z) {
      const n = road.nearest(x, z), p = road.sample(n.s), east = x - p.x, a = Math.abs(east);
      const rough = fbm(x * 0.0035, 0, z * 0.0035, 5) * Math.min(1, n.dist / 250);
      let h: number;
      if (east > 0) {
        h = p.y - east * 0.62 + rough * 150;
        h = Math.max(h, -40);
        if (x > 1500) h = Math.max(h, -40 + (x - 1500) * 0.95 + fbm(x * 0.0016, 5, z * 0.0016, 6) * 700 * smoothstep(1500, 2300, x));
      } else h = p.y + Math.min(a, 1400) * 0.5 + rough * 330;
      const ext = road.extent(n.s, n.d < 0 ? -1 : 1);
      if (n.dist < ext + 40) h = lerp(road.shoulderHeight(n.s, n.d), h, smoothstep(ext * 0.7, ext + 40, n.dist));
      return h;
    },
  };
}
