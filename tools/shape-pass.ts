// The lie of the land for the Tokyo Pass track, used by bake-terrain.ts. The mountain stands on the left (-x); the road is cut into its
// face, and to the right (+x) the ground falls to a wide plain with the city on it, then the sea. A great lone peak closes the view ahead (-z).
import type { RoadQuery } from '../src/core/types.ts';
import { fbm, lerp, smoothstep as ss } from '../src/core/noise.ts';
import { FIGHT, PEAK, PLAIN } from '../src/core/plain.ts';

export function shapePass(road: RoadQuery) {
  const pts: { x: number; y: number; z: number }[] = []; for (let s = 0; s <= road.length; s += 20) pts.push(road.sample(s));
  /** The face the road is cut into: a tilted plane through the road nearby, so it falls whichever way the bends step down. y: its height here.
   *  e: metres out past the road on the city side, or (negative) up the mountain, beyond the ground the bends themselves cover. */
  function slope(x: number, z: number) {
    let w = 0, y = 0, xx = 0, zz = 0, near = Infinity; const g = pts.map((p) => { const q = (p.x - x) ** 2 + (p.z - z) ** 2, k = 1 / (q + 9000) ** 2; w += k; y += k * p.y; xx += k * p.x; zz += k * p.z; if (q < near) near = q; return k; });
    y /= w; xx /= w; zz /= w;
    let a = 0, b = 0, c = 0, u = 0, v = 0; pts.forEach((p, i) => { const k = g[i] / w, dx = p.x - xx, dz = p.z - zz, dy = p.y - y; a += k * dx * dx; b += k * dx * dz; c += k * dz * dz; u += k * dx * dy; v += k * dz * dy; });
    // Least squares, leaning towards falling to the city and ahead where the road alone does not say.
    const R = 900; a += R; c += R; u -= R * 0.25; v += R * 0.18; const det = a * c - b * b, gx = Math.max(-0.5, Math.min(0.1, (u * c - v * b) / det)), gz = Math.max(0, Math.min(0.45, (v * a - u * b) / det));
    const wide = Math.sqrt(Math.max(0, a - R)) * 1.3 + 12, dx = x - xx, inner = Math.max(-wide, Math.min(wide, dx)), dz = Math.max(-150, Math.min(260, z - zz));
    return { y: y + gx * inner + gz * dz, e: dx - inner, dist: Math.sqrt(near) };
  }
  function compose(x0: number, z0: number): number {
    const { y, e, dist } = slope(x0, z0), loose = 0.25 + 0.75 * ss(40, 500, dist), wx = fbm(x0 / 420, 3.5, z0 / 420, 4) * 200 * loose, wz = fbm(x0 / 420, 13.5, z0 / 420, 4) * 200 * loose, x = x0 + wx, z = z0 + wz;
    const plain = PLAIN.y + fbm(x0 / 700, 2, z0 / 700, 3) * 7;
    // Mountains: long ridges, higher to the west. Low hills only beyond the finish, or they would hide the peak.
    const foot = PLAIN.foot + fbm(z0 / 900, 6, 1.5, 3) * 500 + ss(-4400, -7000, z0) * 700 + ss(200, 1500, z0) * 500 - 420 * Math.exp(-(((z0 - FIGHT.z) / 650) ** 2)), back = foot - x, low = ss(-3300, -5200, z);
    const ridge = 1 - Math.abs(fbm(x / 1500, 5, z / 1500, 5)) * 2.6, rise = 1 - Math.exp(-Math.max(0, back) / lerp(1100, 1700, low)), wild = plain + rise * lerp(900, 330, low) * (0.55 + 0.6 * ridge) + fbm(x / 420, 8, z / 420, 4) * 90 * rise;
    const side = e > 0 ? y - 0.42 * e : y - e * 0.36 + Math.max(0, -e - 150) * 0.22;
    let h = lerp(Math.max(side, plain), Math.max(wild, plain), ss(260, 950, dist));
    // The peak: a clean cone that steepens towards a broken rim.
    const d = Math.hypot(x0 - PEAK.x, z0 - PEAK.z), cone = PEAK.top * 1.12 * Math.exp(-d / PEAK.wide) - 25; h = Math.max(h, Math.min(cone, PEAK.top - Math.max(0, 260 - d) * 0.22 + fbm(x0 / 90, 7, z0 / 90, 3) * 30));
    // The coast, with a bay reaching in towards the middle of the city.
    const shore = PLAIN.shore + fbm(z0 / 1300, 4, 3.5, 4) * 900 - 900 * Math.exp(-(((z0 + 3300) / 700) ** 2)), out = x0 - shore;
    if (out > -500) h = Math.min(h, out < 0 ? 3 - out * 0.03 : -out * 0.4); // slopes gently to the quays
    if (x0 > 7600) h = Math.max(-90, (x0 - 7600 + fbm(z0 / 900, 9, 2, 3) * 900) * 0.14); // hills across the water
    return Math.max(-90, h);
  }
  /** Highest the ground may be on the open side, so nothing comes between the road and the view. */
  const ceiling = (x: number, z: number) => { if (x < -500 || x > 1600 || z > 200 || z < -4300) return Infinity; const { y, e, dist } = slope(x, z); return e > 25 && dist < 900 ? Math.max(y - 0.34 * e - 2, 30) + Math.max(0, -3450 - z) * 0.7 : Infinity; };
  return { compose, ceiling, mid: [-1024, -5120, 8, 4096, 6144], near: [-640, -3904, 4, 1664, 4416] };
}
