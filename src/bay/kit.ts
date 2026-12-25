// Small helpers shared by the Golden Gate scenery.
import * as THREE from 'three/webgpu';
import { mrt, vec4, velocity } from 'three/tsl';
import type { View } from '../render/pipeline.ts';

export type N = any;
export type P3 = [number, number, number];
/** For leaves, wires and other fine things: moves and blurs like the ground, but gets no ink outline. */
export const noInk: N = mrt({ velocity: vec4(velocity as N, 0, 0) });

/** For grass: no ink even from the outline of what stands behind it. */
export const noInkAtAll: N = mrt({ velocity: vec4(velocity as N, 0, 0.5) });

/** For see-through light: adds colour and leaves the normals and motion behind it alone. */
export const lightOnly: N = mrt({ normal: vec4(0), velocity: vec4(0) });

/** Many copies of one shape, split into squares of ground so what is out of sight costs nothing. */
export function scatter(view: View, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cell: number, tints?: THREE.Color[]): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const lots = new Map<string, number[]>();
  list.forEach((m, i) => { const k = `${Math.floor(m.elements[12] / cell)},${Math.floor(m.elements[14] / cell)}`; const l = lots.get(k); if (l) l.push(i); else lots.set(k, [i]); });
  const local = new THREE.Matrix4();
  for (const ix of lots.values()) {
    const c = new THREE.Vector3().setFromMatrixPosition(list[ix[0]]), im = new THREE.InstancedMesh(geo, mat, ix.length);
    ix.forEach((i, j) => { local.copy(list[i]); local.elements[12] -= c.x; local.elements[13] -= c.y; local.elements[14] -= c.z; im.setMatrixAt(j, local); if (tints) im.setColorAt(j, tints[i]); });
    im.position.copy(c); im.receiveShadow = true; im.computeBoundingSphere(); view.world.add(im); out.push(im);
  }
  return out;
}

/** Collects straight bars between points, drawn together as stretched boxes. */
export class Bars {
  list: THREE.Matrix4[] = [];
  private X = new THREE.Vector3(); private Y = new THREE.Vector3(); private Z = new THREE.Vector3();
  /** From a to b, `w` wide and `h` high. */
  add(a: P3, b: P3, w: number, h = w): void {
    const { X, Y, Z } = this; Z.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = Z.length(); Z.divideScalar(l);
    if (Math.abs(Z.y) > 0.98) X.set(1, 0, 0); else X.set(-Z.z, 0, Z.x).normalize(); // width stays level
    Y.crossVectors(Z, X).normalize(); X.crossVectors(Y, Z);
    const m = new THREE.Matrix4().makeBasis(X.clone().multiplyScalar(w), Y.clone().multiplyScalar(h), Z.clone().multiplyScalar(l)); m.setPosition((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); this.list.push(m);
  }
  /** An upright block standing on y0. */
  block(x: number, z: number, y0: number, y1: number, w: number, l: number): void { const m = new THREE.Matrix4().makeScale(w, y1 - y0, l); m.setPosition(x, (y0 + y1) / 2, z); this.list.push(m); }
}
