// The rival's car: a yellow RX-7 in full racing trim, after two pictures from the user. One smooth skin instead of the 86's flat panels.
// Points towards -z, wheels on the road at y = 0. Metres.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, smoothstep } from '../core/noise.ts';
import { keepSharp } from '../render/pipeline.ts';
import { AMBER, box, CLEAR, dress, GLASS, panel, PLATE, rod, soften, STEEL, TRIM, wheelGeometry, type P3 } from './parts.ts';

const YELLOW = [0.86, 0.43, 0.004], CARBON = [0.014, 0.014, 0.016], SMOKE = [0.030, 0.027, 0.024], BRONZE = [0.115, 0.068, 0.028], DARK = [0.16, 0.006, 0.008], CALIPER = [0.42, 0.02, 0.012];
export const FD_SIZE = { wheel: 0.318, axle: 1.21, track: 0.775 };
const L = 2.12, SILL = 0.165, ARCH = 0.362, { wheel, axle } = FD_SIZE;

/** A smooth line through [z, value] points. */
function curve(pts: [number, number][]) {
  const n = pts.length, m = pts.map((_, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); });
  return (z: number) => { if (z <= pts[0][0]) return pts[0][1]; if (z >= pts[n - 1][0]) return pts[n - 1][1]; let i = 1; while (z > pts[i][0]) i++; const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], h = x1 - x0, t = (z - x0) / h, q = t * t, c = q * t; return y0 * (2 * c - 3 * q + 1) + m[i - 1] * h * (c - 2 * q + t) + y1 * (3 * q - 2 * c) + m[i] * h * (c - q); };
}
// ---- The lower body ----
/** Half its width, the height of the ridge along each wing, and the height along the middle. */
const wide = curve([[-L, 0.80], [-1.9, 0.86], [-1.5, 0.900], [-1.21, 0.918], [-0.8, 0.885], [-0.3, 0.850], [0.3, 0.850], [0.8, 0.895], [1.21, 0.930], [1.6, 0.910], [1.9, 0.865], [L, 0.82]]);
const ridge = curve([[-L, 0.500], [-1.95, 0.575], [-1.7, 0.650], [-1.21, 0.738], [-0.8, 0.745], [-0.3, 0.752], [0.3, 0.765], [0.8, 0.797], [1.21, 0.828], [1.7, 0.826], [L, 0.775]]);
const middle = curve([[-L, 0.520], [-1.95, 0.585], [-1.7, 0.630], [-1.21, 0.672], [-0.7, 0.735], [0.3, 0.80], [1.21, 0.850], [1.7, 0.850], [L, 0.810]]);
const widest = (z: number) => Math.min(0.50, ridge(z) - 0.07), inner = (z: number) => wide(z) * 0.74, N = 2.3;
/** Seen from above the nose and tail are bowed: how far a point moves back towards the middle of the car. */
const bow = (z: number, x: number) => z + 0.36 * smoothstep(-1.57, -2.08, z) * Math.min(1, Math.abs(x) / 0.88) ** 2.5 - 0.17 * smoothstep(1.58, 2.05, z) * Math.min(1, Math.abs(x) / 0.88) ** 2.4;
/** Half-width at a height, and height at a distance from the middle. */
const sideX = (z: number, y: number) => { const m = widest(z), w = wide(z), c = inner(z); return y <= m ? w - 0.035 * smoothstep(L, 1.5, Math.abs(z)) * ((m - y) / (m - SILL)) ** 2 : c + (w - c) * (1 - clamp((y - m) / (ridge(z) - m), 0, 1) ** N) ** (1 / N); };
const topY = (z: number, x: number) => { const a = Math.abs(x), c = inner(z), w = wide(z), m = widest(z), r = ridge(z); return a >= c ? m + (r - m) * (1 - clamp((a - c) / (w - c), 0, 1) ** N) ** (1 / N) : lerp(middle(z), r, 0.5 - 0.5 * Math.cos(Math.PI * (a / c) ** 1.35)); };
const arch = (z: number) => { let y = 0; for (const a of [-axle, axle]) { const d = Math.abs(z - a); if (d < ARCH) y = Math.max(y, wheel + Math.sqrt(ARCH * ARCH - d * d)); } return y; };
const flank = (s: number, z: number, y: number, off = 0): P3 => { const x = sideX(z, y) + off; return [s * x, y, bow(z, x)]; };
const lid = (z: number, x: number, off = 0): P3 => [x, topY(z, x) + off, bow(z, x)];
/** 1 across the end of the car, 0 at its corners, where the end meets the sides. */
const edgeOf = (x: number, z: number) => 1 - clamp(Math.abs(x) / wide(z), 0, 1) ** 3;
const nose = (x: number, y: number, off = 0): P3 => { const t = clamp((y - SILL) / (topY(-L, x) - SILL), 0, 1); return [x, y, bow(-L, x) - 0.055 * Math.sin(Math.PI * t ** 0.8) * edgeOf(x, -L) - off]; };
const tail = (x: number, y: number, off = 0): P3 => [x, y, bow(L, x) + (0.050 * smoothstep(0.61, 0.54, y) * smoothstep(0.24, 0.40, y) - 0.03 * smoothstep(0.66, 0.84, y)) * edgeOf(x, L) + off];

/** Lamp centres and spread: headlight x, width, y, height, then tail lamp x and width. */
export const FD_LAMPS = [0.50, 0.045, lid(-1.86, 0.50)[1] + 0.012, 0.03, 0.55, 0.13];

// ---- The cabin: a teardrop set into it ----
const FRONT = -0.70, BACK = 1.72, K = 4;
const crown = curve([[FRONT, 0.728], [-0.45, 0.900], [-0.2, 1.060], [0.02, 1.172], [0.25, 1.225], [0.5, 1.218], [0.8, 1.155], [1.1, 1.050], [1.4, 0.935], [BACK, 0.835]]);
const foot = curve([[FRONT, 0.76], [-0.3, 0.775], [0.2, 0.775], [0.7, 0.745], [1.1, 0.665], [1.45, 0.56], [BACK, 0.46]]);
const base = (z: number) => ridge(z) - 0.045;
/** Plan of the glass: the screen and the hatch both wrap round. */
const wrap = (z: number, x: number) => z + 0.40 * smoothstep(0.15, -0.6, z) * (Math.abs(x) / 0.76) ** 2.2 - 0.20 * smoothstep(0.7, 1.6, z) * (Math.abs(x) / 0.6) ** 2;
const roofX = (z: number, f: number) => foot(z) * (1 - clamp(f, 0, 1) ** K) ** (1 / K) * (1 - 0.20 * f);
const hut = (s: number, z: number, f: number, off = 0): P3 => { const x = roofX(z, f), y = lerp(base(z), crown(z), f); return [s * (x + off * (1 - f * 0.6)), y + off * f * 0.7, wrap(z, x)]; };
/** The same surface by distance from the middle, -1 to 1 of its width. */
const over = (z: number, k: number, off = 0): P3 => { const want = Math.abs(k) * foot(z); let a = 0, b = 1; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (roofX(z, m) > want) a = m; else b = m; } const y = lerp(base(z), crown(z), a); return [Math.sign(k) * want, y + off, wrap(z, want)]; };

export function fdGeometry(): { body: THREE.BufferGeometry; wheel: THREE.BufferGeometry; heads: THREE.BufferGeometry; tails: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [], tails: THREE.BufferGeometry[] = [], up: P3 = [0, 1, 0], fore: P3 = [0, 0, -1], aft: P3 = [0, 0, 1];
  const add = (...g: THREE.BufferGeometry[]) => parts.push(...g);
  // The skin from sill to sill, in one piece so light runs unbroken over the wings.
  const A = 13, B = 24, across = A * 2 + B;
  add(panel(168, across, (u, v) => {
    const z = lerp(-L, L, lerp(u, 0.5 - 0.5 * Math.cos(Math.PI * u), 0.6)), j = Math.round(v * across), s = j < across / 2 ? -1 : 1, i = Math.min(j, across - j), lo = Math.max(SILL + 0.09 * smoothstep(1.62, 2.05, z), arch(z)), m = Math.max(widest(z), lo), r = ridge(z);
    if (i <= 5) return flank(s, z, lerp(lo, m, i / 5));
    if (i < A) { const t = (i - 5) / (A - 5) * Math.PI / 2, y = lerp(m, r, Math.sin(t) ** 0.9); return flank(s, z, Math.min(y, r - 1e-5)); }
    return lid(z, s * inner(z) * (1 - (i - A) / (B / 2)));
  }, up, YELLOW, 0.22));
  add(panel(40, 10, (u, v) => { const x = (u * 2 - 1) * wide(-L); return nose(x, lerp(SILL, topY(-L, x), v)); }, fore, YELLOW, 0.22));
  add(panel(40, 14, (u, v) => { const x = (u * 2 - 1) * wide(L); return tail(x, lerp(0.25, topY(L, x), v)); }, aft, YELLOW, 0.22));
  /** A shape laid on a surface. `edge(t)`: its outline once round, in that surface's own two measures; filled from its middle. */
  const patch = (on: (a: number, b: number, off: number) => P3, edge: (t: number) => [number, number], off: number, out: P3, c: number[], rough: number, n = 36) => {
    let ca = 0, cb = 0; for (let i = 0; i < n; i++) { const e = edge(i / n); ca += e[0] / n; cb += e[1] / n; } add(panel(n, 4, (u, v) => { const e = edge(u % 1); return on(lerp(ca, e[0], v), lerp(cb, e[1], v), off); }, out, c, rough)); };
  /** Rounded box outline. */
  const round = (x0: number, x1: number, y0: number, y1: number, p = 0.45) => (t: number): [number, number] => { const a = t * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = (q: number) => Math.sign(q) * Math.abs(q) ** p; return [(x0 + x1) / 2 + e(c) * (x1 - x0) / 2, (y0 + y1) / 2 + e(s) * (y1 - y0) / 2]; };
  /** Straight-edged outline through corners. */
  const poly = (...p: [number, number][]) => (t: number): [number, number] => { const q = t * p.length, i = Math.floor(q) % p.length, a = p[i], b = p[(i + 1) % p.length], f = q - Math.floor(q); return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]; };
  const onNose = (x: number, y: number, off: number) => nose(x, y, off), onTail = (x: number, y: number, off: number) => tail(x, y, off);

  for (const s of [-1, 1]) {
    const out: P3 = [s, 0, 0], onSide = (z: number, y: number, off: number) => flank(s, z, y, off), onHut = (z: number, f: number, off: number) => hut(s, z, f, off), onLid = (x: number, z: number, off: number) => lid(z, x, off);
    const strip = (z0: number, z1: number, lo: (z: number) => number, hi: (z: number) => number, c: number[], rough: number, off: number, nu = 30, nv = 3) => add(panel(nu, nv, (u, v) => { const z = lerp(z0, z1, u); return flank(s, z, lerp(lo(z), hi(z), v), off); }, out, c, rough));
    // Bolted-on arches: a proud lip, a seam with rivets round it, and the dark well.
    for (const a of [-axle, axle]) {
      const ringAt = (u: number, r: number): [number, number] => { const t = lerp(-0.36, Math.PI + 0.36, u); return [a - Math.cos(t) * r, Math.max(SILL, wheel + Math.sin(t) * r)]; };
      add(panel(36, 4, (u, v) => { const [z, y] = ringAt(u, lerp(ARCH + 0.075, ARCH - 0.004, v)); return flank(s, z, Math.min(y, ridge(z) - 0.012), 0.024 * Math.sin(Math.min(1, v * 1.25) * Math.PI / 2) ** 1.4); }, out, YELLOW, 0.22));
      add(panel(36, 1, (u, v) => { const [z, y] = ringAt(u, ARCH - 0.004), p = flank(s, z, y, 0.024); return [lerp(p[0], s * 0.45, v), y, p[2]]; }, [0, -1, 0], TRIM, 1));
      add(panel(24, 1, (u, v) => { const t = u * Math.PI * 2, r = v * (ARCH + 0.01); return [s * 0.46, Math.max(SILL, wheel + Math.sin(t) * r), a - Math.cos(t) * r]; }, out, TRIM, 1)); // the inner wall, so nobody sees through
      for (let i = 0; i < 11; i++) { const [z, y] = ringAt(lerp(0.20, 0.80, i / 10), ARCH + 0.095), p = flank(s, z, Math.min(y, ridge(z) - 0.03), 0.002); add(dress(new THREE.SphereGeometry(0.0065, 6, 4).translate(...p), CARBON, 0.4)); }
      add(box(s * 0.735, wheel + 0.02, a + 0.135, 0.05, 0.15, 0.075, CALIPER, 0.4));
    }
    // Side skirt: flares out towards the back wheel, black along its foot.
    add(panel(26, 6, (u, v) => { const z = lerp(-axle + ARCH + 0.02, axle - ARCH - 0.02, u), y = lerp(0.125, 0.305, v); return flank(s, z, Math.max(y, SILL), lerp(0.018, 0.052, u) * Math.cos(v * Math.PI / 2) ** 0.7 + 0.002).map((q, i) => (i === 1 ? y : q)) as P3; }, out, YELLOW, 0.24));
    add(panel(26, 1, (u, v) => { const z = lerp(-axle + ARCH + 0.03, axle - ARCH + 0.0, u); return [s * (sideX(z, SILL) + lerp(0.020, 0.062, u)), lerp(0.095, 0.130, v), z]; }, out, CARBON, 0.5), box(s * 0.62, 0.11, 0, 0.50, 0.03, 1.6, CARBON, 0.8));
    patch(onSide, poly([-0.80, 0.36], [-0.70, 0.36], [-0.655, 0.60], [-0.755, 0.60]), 0.003, out, TRIM, 0.9, 16); // vent behind the front wheel
    // Doors: shut lines and the hidden handle at the back of the window.
    for (const [z0, z1] of [[-0.56, -0.60], [0.55, 0.62]]) add(panel(12, 1, (u, v) => { const y = lerp(0.30, base(z0) + 0.02, u); return flank(s, lerp(z0, z1, Math.sin(u * Math.PI)) + v * 0.007, y, 0.002); }, out, TRIM, 0.7));
    strip(-0.56, 0.55, () => 0.300, () => 0.306, TRIM, 0.7, 0.002, 20, 1); patch(onSide, round(0.41, 0.52, 0.695, 0.722), 0.003, out, TRIM, 0.6, 16);
    patch(onSide, round(-1.72, -1.62, 0.525, 0.555), 0.004, out, AMBER, 0.25, 16); patch(onSide, round(1.52, 1.64, 0.62, 0.72, 1), 0.002, out, YELLOW, 0.3, 20);
    // Side glass in a black surround: a door window, and a small one drawn out to a point behind it.
    const roofline = (z: number, k: number) => k * (1 - 0.62 * smoothstep(0.52, 1.10, z)) * (0.40 + 0.60 * smoothstep(-0.42, 0.0, z));
    const pane = (z0: number, z1: number, f0: number, k: number, off: number, c: number[], rough: number) => add(panel(22, 7, (u, v) => { const z = lerp(z0, z1, u); return onHut(z, lerp(f0, Math.max(f0 + 0.01, roofline(z, k)), v), off); }, out, c, rough));
    pane(-0.44, 1.07, 0.10, 0.80, 0.004, TRIM, 0.5); pane(-0.38, 0.50, 0.14, 0.765, 0.009, GLASS, 0.06); pane(0.545, 1.00, 0.14, 0.76, 0.009, GLASS, 0.06);
    // Mirrors: smooth yellow pods on short arms.
    const pod = soften(new THREE.BoxGeometry(0.20, 0.120, 0.13, 8, 6, 6), 0.052); { const q = pod.attributes.position; for (let i = 0; i < q.count; i++) if (q.getZ(i) < 0) q.setZ(i, q.getZ(i) * (1.25 - 0.5 * Math.abs(q.getX(i)) / 0.1)); pod.computeVertexNormals(); }
    add(dress(pod.translate(s * 0.925, 0.885, -0.36), YELLOW, 0.22), rod([s * 0.78, 0.77, -0.33], [s * 0.86, 0.86, -0.34], 0.022, YELLOW, 0.3), box(s * 0.925, 0.885, -0.293, 0.155, 0.085, 0.006, STEEL, 0.1));

    // Headlights: slim fixed lenses swept back over the wings, smoked, with two lamps inside.
    const eye = (g: number) => (t: number): [number, number] => { const a = t * Math.PI * 2, c = Math.cos(a), k = Math.sin(a); return [s * (0.555 + (0.180 + g) * Math.sign(c) * Math.abs(c) ** 0.8), -1.845 - 0.035 * c + (0.105 + g) * Math.sign(k) * Math.abs(k) ** 0.85]; };
    patch(onLid, eye(0.014), 0.003, up, TRIM, 0.6, 48); patch(onLid, eye(0), 0.007, up, SMOKE, 0.10, 48);
    for (const [x, big] of [[0.50, 1], [0.635, 0.62]]) { const z = -1.86, p = lid(z, s * x, 0.010); add(dress(new THREE.TorusGeometry(0.044 * big, 0.006, 6, 20).rotateX(-1.05).translate(...p), STEEL, 0.15)); heads.push(new THREE.CircleGeometry(0.037 * big, 18).rotateX(-1.05).rotateY(Math.PI).translate(p[0], p[1] + 0.002, p[2] - 0.001)); }
    patch(onLid, round(s * 0.29, s * 0.40, -1.35, -1.12, 0.6), 0.002, up, YELLOW, 0.3, 16);
    // Nose corners: brake ducts, a slot above them, carbon blades.
    patch(onNose, poly([s * 0.505, 0.200], [s * 0.755, 0.205], [s * 0.775, 0.385], [s * 0.575, 0.392]), 0.004, fore, TRIM, 0.9, 28); patch(onNose, round(s * 0.36, s * 0.51, 0.425, 0.462, 0.7), 0.004, fore, TRIM, 0.9, 20);
    for (const [y, l] of [[0.255, 0.17], [0.345, 0.12]]) { const a = flank(s, -1.99, y, 0.0), b = flank(s, -1.80, y + 0.05, 0.0); add(panel(6, 1, (u, v) => { const k = 1 + v * l * Math.sin(u * 2.4 + 0.2); return [lerp(a[0], b[0], u) * k, lerp(a[1], b[1], u) + v * 0.012, lerp(a[2], b[2], u) - v * 0.03]; }, up, CARBON, 0.4)); }

    // Tail lamps, round, in the smoked band.
    for (const [x, r, c] of [[0.625, 0.056, DARK], [0.475, 0.052, DARK]] as const) { const p = tail(s * x, 0.697, 0.016); add(dress(new THREE.CylinderGeometry(r, r, 0.012, 24).rotateX(Math.PI / 2).translate(p[0], p[1], p[2]), [...c], 0.12), dress(new THREE.TorusGeometry(r + 0.003, 0.005, 6, 24).translate(p[0], p[1], p[2] + 0.004), TRIM, 0.3)); tails.push(new THREE.RingGeometry(r * 0.35, r * 0.80, 24).translate(p[0], p[1], p[2] + 0.010)); }
    { const p = tail(s * 0.735, 0.692, 0.012); add(dress(soften(new THREE.BoxGeometry(0.055, 0.085, 0.012, 4, 4, 1), 0.005).translate(...p), AMBER, 0.2)); const q = tail(s * 0.355, 0.692, 0.012); add(dress(new THREE.CylinderGeometry(0.030, 0.030, 0.010, 18).rotateX(Math.PI / 2).translate(...q), CLEAR, 0.2)); }
    // Wing: carbon legs, end plates.
    const leg = new THREE.Shape(); leg.moveTo(1.77, 0.80); leg.lineTo(1.99, 0.79); leg.lineTo(1.985, 0.94); leg.lineTo(2.06, 1.135); leg.lineTo(1.89, 1.145); leg.lineTo(1.85, 0.99); leg.closePath(); const hole = new THREE.Path(); hole.absellipse(1.925, 0.96, 0.028, 0.045, 0, Math.PI * 2, true, 0); leg.holes.push(hole);
    add(dress(new THREE.ExtrudeGeometry(leg, { depth: 0.012, bevelEnabled: false, curveSegments: 10 }).rotateY(-Math.PI / 2).translate(s * 0.47 + 0.006, 0, 0), CARBON, 0.35));
    add(dress(soften(new THREE.BoxGeometry(0.014, 0.105, 0.31, 2, 6, 10), 0.006).translate(s * 0.815, 1.165, 1.985), YELLOW, 0.24));
    // Strakes under the tail.
    for (const x of [0.12, 0.30, 0.58]) add(box(s * x, 0.175, L - 0.10, 0.012, 0.11, 0.26, CARBON, 0.4)); add(box(s * 0.70, 0.205, L - 0.22, 0.22, 0.10, 0.16, CARBON, 0.4));
  }
  // The blade: a true wing section, flat on top, curved up at its back edge.
  add(panel(20, 16, (u, v) => { const x = lerp(-0.81, 0.81, u), a = v * Math.PI * 2, c = 0.5 - 0.5 * Math.cos(a), thick = 0.030 * Math.sin(a) * (1 - 0.55 * c); return [x, 1.145 + thick + 0.045 * c * c, 1.845 + c * 0.285]; }, up, YELLOW, 0.24));
  // Cabin: painted all over, then the glass.
  add(panel(44, 40, (u, v) => { const z = lerp(FRONT, BACK, u), t = v * 2 - 1, s = Math.sign(t) || 1, a = (1 - Math.abs(t)) * Math.PI / 2; return hut(s, z, Math.sin(a) ** 0.85); }, up, YELLOW, 0.22));
  const sheet = (z0: number, z1: number, k: (z: number) => number, off: number, c: number[], rough: number) => add(panel(16, 18, (u, v) => { const z = lerp(z0, z1, u); return over(z, (v * 2 - 1) * k(z), off); }, up, c, rough));
  sheet(-0.685, -0.015, (z) => lerp(0.925, 0.690, smoothstep(-0.7, 0, z)), 0.004, TRIM, 0.5); sheet(-0.635, -0.05, (z) => lerp(0.890, 0.655, smoothstep(-0.7, 0, z)), 0.009, GLASS, 0.05);
  sheet(0.60, 1.60, (z) => lerp(0.70, 0.80, smoothstep(0.6, 1.5, z)), 0.004, TRIM, 0.5); sheet(0.66, 1.50, (z) => lerp(0.645, 0.735, smoothstep(0.6, 1.5, z)), 0.009, GLASS, 0.05);
  for (const [a, b] of [[-0.72, -0.05], [0.02, 0.62]]) add(rod(over(-0.60, a, 0.018), over(-0.545, b, 0.018), 0.0065, TRIM));
  // Bonnet and hatch shut lines.
  const seam = (at: (t: number) => P3, n: number, r = 0.0032) => { for (let i = 0; i < n; i++) add(rod(at(i / n), at((i + 1) / n), r, TRIM, 0.7)); };
  seam((t) => { const x = lerp(-0.62, 0.62, t); return lid(-1.99 + 0.02 * Math.abs(x), x, 0.0005); }, 14); for (const s of [-1, 1]) seam((t) => lid(lerp(-1.66, -0.62, t), s * lerp(0.60, 0.66, t), 0.0005), 14);
  seam((t) => { const x = lerp(-0.60, 0.60, t); return tail(x, topY(L, x) - 0.035, 0.001); }, 14);
  // Nose: one wide mouth with a mesh, the plate in front of it, a carbon splitter wrapping the corners.
  patch(onNose, poly([-0.455, 0.200], [0.455, 0.200], [0.415, 0.392], [-0.415, 0.392]), 0.004, fore, TRIM, 0.95, 40);
  for (const y of [0.262, 0.308, 0.352]) add(panel(16, 1, (u, v) => nose(lerp(-0.43, 0.43, u), y + v * 0.005, 0.008), fore, CARBON, 0.4));
  { const p = nose(0, 0.36, 0.03); add(box(0, p[1], p[2], 0.33, 0.155, 0.012, PLATE, 0.4)); }
  for (const [y, dir] of [[0.150, 1], [0.122, -1]]) add(panel(40, 2, (u, v) => { const x = (u * 2 - 1) * 0.875; return [x, y, bow(-L, x) - 0.085 + v * 0.30]; }, [0, dir, 0], CARBON, 0.4)); add(panel(40, 1, (u, v) => { const x = (u * 2 - 1) * 0.875; return [x, lerp(0.122, 0.150, v), bow(-L, x) - 0.085]; }, fore, CARBON, 0.35));
  // Tail: the smoked band from side to side, the plate in its hollow, exhaust, and the undertray.
  patch(onTail, round(-0.785, 0.785, 0.618, 0.768, 0.5), 0.006, aft, SMOKE, 0.10, 72); patch(onTail, poly([-0.26, 0.355], [0.26, 0.355], [0.225, 0.55], [-0.225, 0.55]), 0.003, aft, TRIM, 0.6, 28);
  { const p = tail(0, 0.455, 0.014); add(box(0, p[1], p[2], 0.33, 0.165, 0.012, PLATE, 0.4)); }
  add(panel(36, 3, (u, v) => { const x = (u * 2 - 1) * 0.80; const p = tail(x, lerp(0.17, 0.315, v), 0.010); return [p[0], p[1], p[2] - 0.03 * (1 - v)]; }, aft, CARBON, 0.45), box(0, 0.165, L - 0.12, 1.45, 0.02, 0.42, CARBON, 0.5));
  { const tube = (r: number, l: number, c: number[], rough: number) => dress(new THREE.CylinderGeometry(r, r, l, 22, 1, r < 0.05).rotateX(Math.PI / 2).translate(0.44, 0.262, L + 0.03), c, rough); add(tube(0.058, 0.16, STEEL, 0.15), dress(new THREE.CircleGeometry(0.050, 22).translate(0.44, 0.262, L + 0.112), TRIM, 1)); }
  add(box(0, 0.23, 0, 1.40, 0.10, L * 2 - 0.5, TRIM, 1));
  return { body: mergeGeometries(parts)!, wheel: wheelGeometry(6, BRONZE, BRONZE).scale(1.12, wheel / 0.30, wheel / 0.30), heads: mergeGeometries(heads)!, tails: mergeGeometries(tails)! };
}

/** Team name on the back wings, plates front and back, badges on the tail. */
export function fdLettering(): THREE.Mesh | null {
  if (typeof document === 'undefined') return null;
  const ROWS = 5, H = 128, sheet = document.createElement('canvas'); sheet.width = 512; sheet.height = H * ROWS; const c = sheet.getContext('2d')!, geo: THREE.BufferGeometry[] = [], sans = '"Helvetica Neue",Arial,sans-serif', gothic = '"Hiragino Sans","Yu Gothic","Noto Sans CJK JP",Meiryo,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const write = (row: number, colour: string, ...items: [string, string, number, number][]) => { c.fillStyle = colour; for (const [t, font, x, y] of items) { c.font = font; c.fillText(t, x, row * H + y, 500); } };
  const lay = (row: number, w: number, h: number, at: (x: number, y: number) => P3) => { const g = new THREE.PlaneGeometry(w, h, 8, 2), q = g.attributes.position, t = g.attributes.uv; for (let i = 0; i < q.count; i++) { q.setXYZ(i, ...at(q.getX(i), q.getY(i))); t.setY(i, 1 - (row + 1 - t.getY(i)) / ROWS); } g.computeVertexNormals(); geo.push(g); };
  write(0, '#a80c10', ['REDSUNS', `900 104px ${sans}`, 256, 68]); write(1, '#101418', ['8-301', `700 124px ${sans}`, 290, 68], ['は', `700 60px ${gothic}`, 66, 74]); write(2, '#101418', ['赤城 33', `700 92px ${gothic}`, 256, 68]); write(3, '#ff4030', ['RX-7', `italic 900 112px ${sans}`, 256, 68]); write(4, '#0a0a0c', ['ROTARY', `900 58px ${sans}`, 256, 34], ['SUPER CONDITION', `800 46px ${sans}`, 256, 92]);
  for (const s of [-1, 1]) { lay(0, 0.40, 0.085, (x, y) => flank(s, 1.76 - s * x, 0.655 + y, 0.004)); lay(4, 0.36, 0.090, (x, y) => flank(s, -0.36 - s * x, 0.55 + y, 0.004)); }
  const f = nose(0, 0.36, 0.038)[2], b = tail(0, 0.455, 0.022)[2];
  lay(1, 0.30, 0.080, (x, y) => [-x, 0.338 + y, f]); lay(2, 0.18, 0.045, (x, y) => [-x, 0.408 + y, f]); lay(1, 0.30, 0.085, (x, y) => [x, 0.432 + y, b]); lay(2, 0.18, 0.048, (x, y) => [x, 0.506 + y, b]); lay(3, 0.19, 0.052, (x, y) => tail(0.20 + x, 0.692 + y, 0.012));
  const map = new THREE.CanvasTexture(sheet); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.45, roughness: 0.6, side: THREE.DoubleSide }); m.mrtNode = keepSharp;
  return new THREE.Mesh(mergeGeometries(geo)!, m);
}
