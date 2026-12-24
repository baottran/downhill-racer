// Shapes described by distance, turned into meshes. Lets clothing be one smooth skin instead of joined-up primitives.
import { clamp } from '../core/noise.ts';

export type Sdf = (x: number, y: number, z: number) => number;
export interface Box { min: [number, number, number]; max: [number, number, number] }

export const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export const ellipsoid = (x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
  const a = Math.hypot(x / rx, y / ry, z / rz); if (a < 1e-6) return -Math.min(rx, ry, rz);
  return a * (a - 1) / Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
};
export const roundBox = (x: number, y: number, z: number, hx: number, hy: number, hz: number, r: number) => {
  const a = Math.abs(x) - hx + r, b = Math.abs(y) - hy + r, c = Math.abs(z) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
/** Capsule from a to b with radii ra and rb. */
export const limb = (x: number, y: number, z: number, a: readonly number[], b: readonly number[], ra: number, rb: number) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - (ra + (rb - ra) * t);
};
/** Smooth curve through [position, value] points. */
export const curve = (pts: readonly (readonly [number, number])[]) => (v: number) => {
  let i = 0; while (i < pts.length - 2 && v > pts[i + 1][0]) i++;
  const t = clamp((v - pts[i][0]) / (pts[i + 1][0] - pts[i][0]), 0, 1), s = t * t * (3 - 2 * t);
  return pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (t * 0.45 + s * 0.55);
};

export interface Surface { position: number[]; normal: number[]; index: number[] }

/** Surface nets: one vertex per crossed cell, pulled onto the surface, with normals from the shape itself. */
export function surface(f: Sdf, box: Box, h: number): Surface {
  const n = [0, 1, 2].map((k) => Math.ceil((box.max[k] - box.min[k]) / h) + 2), [nx, ny, nz] = n, [ox, oy, oz] = box.min;
  const v = new Float32Array(nx * ny * nz).fill(1), at = (i: number, j: number, k: number) => i + nx * (j + ny * k), B = 6;
  // Skip blocks that are clearly far from the surface. The factor allows for shapes that are not exact distances.
  const reach = h * B * 0.87 * 1.5 + 0.012;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(ox + (i + B / 2) * h, oy + (j + B / 2) * h, oz + (k + B / 2) * h), far = Math.abs(c) > reach;
    for (let c2 = k; c2 < Math.min(k + B, nz); c2++) for (let b = j; b < Math.min(j + B, ny); b++) for (let a = i; a < Math.min(i + B, nx); a++) v[at(a, b, c2)] = far ? c : f(ox + a * h, oy + b * h, oz + c2 * h);
  }
  const ids = new Int32Array(v.length).fill(-1), position: number[] = [], normal: number[] = [], index: number[] = [], e = h * 0.65;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; for (let c = 0; c < 8; c++) if (v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, m = 0;
    for (let c = 0; c < 8; c++) for (let ax = 1; ax < 8; ax <<= 1) {
      const d = c | ax; if (d === c || ((mask >> c) & 1) === ((mask >> d) & 1)) continue;
      const a = v[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))], b = v[at(i + (d & 1), j + ((d >> 1) & 1), k + (d >> 2))], t = a / (a - b);
      sx += (c & 1) + (ax === 1 ? t : 0); sy += ((c >> 1) & 1) + (ax === 2 ? t : 0); sz += (c >> 2) + (ax === 4 ? t : 0); m++;
    }
    let x = ox + (i + sx / m) * h, y = oy + (j + sy / m) * h, z = oz + (k + sz / m) * h, gx = 0, gy = 1, gz = 0;
    for (let it = 0; it < 2; it++) {
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1, step = clamp(f(x, y, z) / Math.max(l / (2 * e), 0.5), -h * 0.4, h * 0.4); gx /= l; gy /= l; gz /= l;
      if (it === 0) { x -= gx * step; y -= gy * step; z -= gz * step; }
    }
    ids[at(i, j, k)] = position.length / 3; position.push(x, y, z); normal.push(gx, gy, gz);
  }
  const step = [1, nx, nx * ny];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const p = at(i, j, k), inside = v[p] < 0;
    for (let ax = 0; ax < 3; ax++) {
      if (inside === v[p + step[ax]] < 0) continue;
      const u = step[(ax + 1) % 3], w = step[(ax + 2) % 3], a = ids[p], b = ids[p - u], c = ids[p - u - w], d = ids[p - w];
      if (a < 0 || b < 0 || c < 0 || d < 0) continue;
      if (inside) index.push(a, b, c, a, c, d); else index.push(a, c, b, a, d, c);
    }
  }
  return { position, normal, index };
}
