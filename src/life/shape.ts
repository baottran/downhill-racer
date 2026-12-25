// Builds small figures out of rounded parts: limbs and bodies as tubes through rings, heads as balls. One material draws them all.
import * as THREE from 'three/webgpu';
import { attribute, mix, mx_noise_float, normalWorldGeometry, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3 } from '../core/noise.ts';
import { atmo } from '../render/sky.ts';

type N = any;
export type Tint = readonly [number, number, number];
/** Centre, half width, half depth, and a colour of its own if it has one. */
export type Ring = readonly [number, number, number, number, number, Tint?];

export class Shape {
  private parts: THREE.BufferGeometry[] = [];
  /** seed: which pattern a patchy hide gets. */
  seed: number;
  constructor(seed = 0) { this.seed = seed; }
  /** patch: 1 where the hide is patchy. */
  private add(g: THREE.BufferGeometry, tint: Tint, patch: number, tints?: Float32Array): this {
    const n = g.attributes.position.count, c = tints ?? new Float32Array(n * 3), h = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { if (!tints) c.set(tint, i * 3); h[i * 2] = patch; h[i * 2 + 1] = this.seed; }
    g.deleteAttribute('uv'); g.setAttribute('paint', new THREE.BufferAttribute(c, 3)); g.setAttribute('hide', new THREE.BufferAttribute(h, 2)); this.parts.push(g); return this;
  }
  /** A tube through the rings, closed at both ends. */
  tube(rings: readonly Ring[], tint: Tint, patch = 0, sides = 12): this {
    const pos: number[] = [], col: number[] = [], ix: number[] = [], T = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), last = rings.length - 1;
    rings.forEach((r, i) => {
      const a = rings[Math.max(0, i - 1)], b = rings[Math.min(last, i + 1)]; T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      X.set(1, 0, 0).addScaledVector(T, -T.x); if (X.lengthSq() < 0.05) X.set(0, 0, 1).addScaledVector(T, -T.z); X.normalize(); Y.crossVectors(T, X);
      for (let k = 0; k < sides; k++) { const q = k / sides * Math.PI * 2, c = Math.cos(q) * r[3], s = Math.sin(q) * r[4]; pos.push(r[0] + X.x * c + Y.x * s, r[1] + X.y * c + Y.y * s, r[2] + X.z * c + Y.z * s); col.push(...(r[5] ?? tint)); }
      if (i) for (let k = 0; k < sides; k++) { const p = (i - 1) * sides + k, q = (i - 1) * sides + (k + 1) % sides; ix.push(p, q, p + sides, q, q + sides, p + sides); }
    });
    for (const [i, flip] of [[0, true], [last, false]] as const) { const r = rings[i], c = pos.length / 3; pos.push(r[0], r[1], r[2]); col.push(...(r[5] ?? tint)); for (let k = 0; k < sides; k++) { const p = i * sides + k, q = i * sides + (k + 1) % sides; ix.push(c, flip ? q : p, flip ? p : q); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals(); return this.add(g, tint, patch, Float32Array.from(col));
  }
  /** lump: how uneven, as a share of the radius. */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, tint: Tint, lump = 0, fine = 12): this {
    const g = new THREE.SphereGeometry(1, fine, Math.ceil(fine * 0.7)), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), k = 1 + lump * noise3(a * 2 + x * 7, b * 2 + y * 5, c * 2 + this.seed); p.setXYZ(i, x + a * rx * k, y + b * ry * k, z + c * rz * k); }
    if (lump) g.computeVertexNormals(); return this.add(g, tint, 0);
  }
  build(): THREE.BufferGeometry { return mergeGeometries(this.parts)!; }
}

/** Lit like the ground, plus a warm edge towards the low sun. Patchy hides are worked out here, so they stay crisp. */
export function lifeMaterial(): THREE.Material {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 }), paint: N = attribute('paint', 'vec3'), hide: N = attribute('hide', 'vec2');
  const spots = smoothstep(0.02, 0.07, mx_noise_float((positionGeometry as N).mul(vec3(1.9, 1.7, 1.35)).add(hide.y.mul(13.7)))).mul(hide.x);
  const c: N = mix(paint, vec3(0.74, 0.70, 0.62), spots);
  m.colorNode = c; m.emissiveNode = c.mul((atmo.glow as N).mul((normalWorldGeometry as N).dot(atmo.glowDir as N).max(0)).mul(0.45).add((atmo.horizon as N).mul(0.16)));
  return m;
}
