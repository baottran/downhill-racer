// The lie of the land for the Golden Gate track, used by bake-terrain.ts. South is -z, west (the ocean) is +x.
// Distances are squeezed to fit the game, but everything stands in its true direction from the bridge.
import type { RoadQuery } from '../src/core/types.ts';
import { clamp, fbm, lerp, smoothstep as ss } from '../src/core/noise.ts';

type Poly = [number, number][];
const MARIN: Poly = [[760, -1500], [930, -2330], [1143, -2460], [1400, -2340], [1800, -2260], [2300, -2150], [2900, -1980], [3400, -1790], [3900, -1830], [4700, -2150], [4800, -1960], [4250, -1250], [4500, -300], [5300, 700], [6000, 2100], [6000, 5000], [-1500, 5000], [-1200, 1500], [-300, 700], [300, -300]];
const CITY: Poly = [[960, -3800], [1300, -3800], [1600, -4300], [2300, -4900], [2700, -5250], [2850, -7000], [3100, -17000], [-2600, -17000], [-2700, -9000], [-2900, -6200], [-2700, -5300], [-1900, -4550], [-900, -4270], [200, -4170], [700, -4010]];
const EAST: Poly = [[-5000, 4000], [-5250, -3000], [-4900, -9000], [-5200, -17000], [-9000, -17000], [-9000, 4000]];
/** x, z, height, radius. */
const MARIN_HILLS = [[1500, -650, 300, 700], [2350, 250, 430, 900], [4250, -650, 250, 560], [5000, 800, 300, 800], [350, 350, 210, 650], [3300, 1700, 640, 1300], [1000, 1700, 330, 900], [4400, -1750, 95, 420]];
const CITY_HILLS = [[1500, -5000, 80, 600], [600, -7400, 275, 750], [250, -7900, 270, 600], [-1450, -5350, 88, 330], [-1720, -5900, 100, 380], [-2230, -5060, 78, 190], [-300, -5300, 105, 620], [-900, -8200, 130, 600], [0, -12000, 390, 1800]];
const ISLANDS = [[-1250, -3150, 41, 230, 110], [-1700, -650, 232, 760, 620], [-3900, -4500, 95, 380, 330]]; // x, z, height, half length, half width: Alcatraz, Angel Island, Yerba Buena

/** Distance to the shore: positive inland, negative out at sea. */
function inland(poly: Poly, x: number, z: number): number {
  let d = Infinity, inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[j], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t)); if ((az > z) !== (bz > z) && x < dx * (z - az) / dz + ax) inside = !inside;
  }
  return inside ? d : -d;
}
const smin = (a: number, b: number, k: number) => { const d = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - d * d * k * 0.25; };
const hills = (list: number[][], x: number, z: number) => { let h = 0; for (const [cx, cz, top, r] of list) h += (top * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r * 0.7))) ** 2; return Math.sqrt(h); };

export function shapeBay(road: RoadQuery) {
  // The hillside the road is cut into: the average road height nearby, climbing to the north and falling to the south.
  const pts: { x: number; y: number; z: number }[] = []; for (let s = 0; s < road.span![0]; s += 20) pts.push(road.sample(s));
  function slope(x: number, z: number) {
    let w = 0, y = 0, zz = 0, near = Infinity;
    for (const p of pts) { const q = (p.x - x) ** 2 + (p.z - z) ** 2, g = 1 / (q + 9000) ** 2; w += g; y += g * p.y; zz += g * p.z; if (q < near) near = q; }
    return { y: y / w, dz: z - zz / w, dist: Math.sqrt(near) };
  }
  function compose(x0: number, z0: number): number {
    const { y, dz, dist } = slope(x0, z0), loose = ss(40, 500, dist), wx = fbm(x0 / 420, 3.5, z0 / 420, 4) * 190 * (0.25 + 0.75 * loose), wz = fbm(x0 / 420, 13.5, z0 / 420, 4) * 190 * (0.25 + 0.75 * loose), x = x0 + wx, z = z0 + wz;
    let h = -90;
    const m = inland(MARIN, x, z);
    const bed = (e: number) => Math.max(-90, -3 + e * 0.32);
    if (m > -400) {
      const wild = 60 + hills(MARIN_HILLS, x, z) + fbm(x / 520, 5, z / 520, 5) * 120, side = dz > 0 ? y + Math.min(dz * 0.36, 90 + dz * 0.12) : y + dz * 0.5;
      const land = lerp(side, wild, ss(220, 900, dist)) + fbm(x0 / 240, 8, z0 / 240, 3) * 34 * ss(50, 260, dist);
      h = m < 0 ? bed(m) : smin(Math.max(land, 6), m < 45 ? -3 + m * 1.35 : 58 + (m - 45) * 0.75, 26);
    }
    const c = inland(CITY, x0 + wx * 0.35, z0 + wz * 0.35);
    if (c > -400) h = Math.max(h, c < 0 ? bed(c) : smin(14 + hills(CITY_HILLS, x0, z0) + fbm(x0 / 500, 2, z0 / 500, 3) * 14, -2 + c * (x0 > 700 ? 0.55 : 0.12), 10));
    const e = inland(EAST, x, z); if (e > -400) h = Math.max(h, e < 0 ? bed(e) : Math.min(e * 0.5, 330 + fbm(x / 900, 4, z / 900, 4) * 330));
    for (const [cx, cz, top, a, b] of ISLANDS) { const q = Math.hypot((x0 + wx * 0.3 - cx) / a, (z0 + wz * 0.3 - cz) / b); if (q < 1.8) h = Math.max(h, q < 1 ? smin(top * (1 - q * q) * 1.1 + 4, (1 - q) * Math.min(a, b) * 1.1, 8) : -(q - 1) * 90); }
    return h;
  }
  /** Highest the ground may be on the seaward side, so nothing comes between the road and the view. */
  const ceiling = (x: number, z: number) => { if (z > -700 || z < -2700 || x < 800 || x > 3700) return Infinity; const { y, dz, dist } = slope(x, z); return dz < -45 && dist < 900 ? y + dz * 0.36 - 2 : Infinity; };
  return { compose, ceiling, mid: [0, -5120, 8, 4096, 6144], near: [960, -2560, 4, 2496, 2944] };
}
