// The figures themselves. Metres, feet at 0, facing +z. Parts that move hang from their own joint.
import * as THREE from 'three/webgpu';
import { Shape, type Ring, type Tint } from './shape.ts';

const DARK: Tint = [0.022, 0.019, 0.022], PINK: Tint = [0.52, 0.27, 0.22], HORN: Tint = [0.55, 0.48, 0.36];
const mesh = (s: Shape, m: THREE.Material) => { const o = new THREE.Mesh(s.build(), m); o.castShadow = o.receiveShadow = true; return o; };
const joint = (parent: THREE.Object3D, x: number, y: number, z: number, s: Shape, m: THREE.Material) => { const o = mesh(s, m); o.position.set(x, y, z); parent.add(o); return o; };

export interface Cow { root: THREE.Group; head: THREE.Object3D; tail: THREE.Object3D }
/** Black and white, red and white, or plain fawn. */
export function cowMaker(material: THREE.Material): (kind: number) => Cow {
  const kinds = ([[DARK, 1], [[0.150, 0.056, 0.028], 1], [DARK, 1], [[0.235, 0.135, 0.070], 0]] as [Tint, number][]).map(([coat, patch], i) => {
    const s = new Shape(i * 1.7 + 0.4);
    s.tube([[0, 1.14, -1.13, 0.12, 0.15], [0, 1.09, -1.04, 0.27, 0.32], [0, 1.04, -0.78, 0.35, 0.41], [0, 0.97, -0.3, 0.42, 0.47], [0, 0.97, 0.2, 0.41, 0.46], [0, 1.03, 0.62, 0.34, 0.42], [0, 1.08, 0.9, 0.24, 0.33], [0, 1.12, 1.05, 0.10, 0.17]], coat, patch, 16);
    for (const x of [-0.2, 0.2]) {
      const low: Tint = patch ? [0.62, 0.58, 0.50] : coat;
      s.tube([[x, 1.0, -0.80, 0.14, 0.22], [x, 0.70, -0.84, 0.10, 0.15], [x, 0.47, -0.95, 0.055, 0.075, low], [x, 0.12, -0.89, 0.048, 0.055, low]], coat, patch, 8); s.tube([[x, 0.13, -0.88, 0.06, 0.07], [x, 0, -0.85, 0.075, 0.095]], DARK, 0, 8);
      s.tube([[x, 0.95, 0.68, 0.12, 0.17], [x, 0.62, 0.70, 0.075, 0.095], [x, 0.42, 0.71, 0.06, 0.065, low], [x, 0.12, 0.70, 0.048, 0.052, low]], coat, patch, 8); s.tube([[x, 0.13, 0.70, 0.06, 0.07], [x, 0, 0.72, 0.075, 0.095]], DARK, 0, 8);
    }
    s.ball(0, 0.60, -0.55, 0.17, 0.13, 0.2, PINK);
    const h = new Shape(i * 1.7 + 0.9), face: Tint = patch ? [0.70, 0.66, 0.58] : coat;
    h.tube([[0, -0.06, -0.16, 0.18, 0.30], [0, 0.08, 0.14, 0.15, 0.25], [0, 0.22, 0.40, 0.11, 0.17], [0, 0.28, 0.52, 0.08, 0.10]], coat, patch, 10);
    h.tube([[0, 0.34, 0.42, 0.08, 0.08], [0, 0.33, 0.50, 0.135, 0.145], [0, 0.27, 0.66, 0.125, 0.135, face], [0, 0.19, 0.84, 0.085, 0.10, face], [0, 0.15, 0.93, 0.095, 0.095, PINK], [0, 0.13, 1.01, 0.065, 0.06, PINK]], coat, 0, 10);
    for (const x of [-1, 1]) { h.ball(x * 0.23, 0.36, 0.47, 0.12, 0.045, 0.06, coat); h.ball(x * 0.118, 0.32, 0.62, 0.022, 0.028, 0.028, DARK, 0, 6); h.ball(x * 0.045, 0.16, 1.03, 0.016, 0.016, 0.012, DARK, 0, 6); h.tube([[x * 0.08, 0.43, 0.46, 0.028, 0.028], [x * 0.15, 0.50, 0.47, 0.022, 0.022], [x * 0.17, 0.58, 0.50, 0.006, 0.006]], HORN, 0, 6); }
    h.ball(0.255, 0.33, 0.50, 0.035, 0.05, 0.012, [0.80, 0.55, 0.04], 0, 6); // ear tag
    const t = new Shape().tube([[0, 0, 0, 0.035, 0.035], [0, -0.25, -0.09, 0.022, 0.022], [0, -0.62, -0.10, 0.018, 0.018], [0, -0.70, -0.10, 0.045, 0.045, DARK], [0, -0.92, -0.09, 0.012, 0.012, DARK]], coat, 0, 6);
    return [s, h, t].map((q) => q.build());
  });
  return (kind) => {
    const [body, head, tail] = kinds[kind % kinds.length].map((g) => { const o = new THREE.Mesh(g, material); o.castShadow = o.receiveShadow = true; return o; }), root = new THREE.Group();
    head.position.set(0, 1.12, 0.88); tail.position.set(0, 1.26, -1.1); root.add(body, head, tail); return { root, head, tail };
  };
}

export interface Outfit { top: Tint; band?: Tint; legs: Tint; hat: Tint; bobble?: Tint; brim?: boolean; pack?: Tint; beard?: Tint; skin?: Tint; poles?: boolean; shorts?: boolean }
export interface Person { root: THREE.Group; arms: { upper: THREE.Object3D; fore: THREE.Object3D }[]; legs: THREE.Object3D[] }
/** arms and legs: [0] at -x, [1] at +x. */
export function person(o: Outfit, material: THREE.Material): Person {
  const root = new THREE.Group(), skin = o.skin ?? [0.56, 0.30, 0.19], boot: Tint = [0.10, 0.052, 0.026], band = o.band ?? o.top, b = new Shape();
  b.tube([[0, 0.86, 0, 0.15, 0.11, o.legs], [0, 0.945, 0, 0.175, 0.125, o.legs], [0, 0.95, 0, 0.19, 0.135], [0, 1.12, 0, 0.18, 0.13], [0, 1.25, 0.01, 0.195, 0.135], [0, 1.26, 0.01, 0.197, 0.137, band], [0, 1.36, 0, 0.205, 0.13, band], [0, 1.37, 0, 0.205, 0.13], [0, 1.45, -0.01, 0.13, 0.095], [0, 1.50, 0, 0.07, 0.07]], o.top, 0, 14);
  b.tube([[0, 1.46, 0, 0.055, 0.055], [0, 1.57, 0.01, 0.052, 0.052]], skin, 0, 8); b.ball(0, 1.655, 0.015, 0.092, 0.122, 0.105, skin); b.ball(0, 1.645, 0.122, 0.017, 0.024, 0.022, skin, 0, 6);
  for (const x of [-1, 1]) { b.ball(x * 0.036, 1.675, 0.110, 0.011, 0.014, 0.009, DARK, 0, 6); b.ball(x * 0.093, 1.65, 0.01, 0.015, 0.03, 0.02, skin, 0, 6); }
  if (o.beard) { b.ball(0, 1.575, 0.075, 0.075, 0.085, 0.052, o.beard, 0.25); b.ball(0, 1.615, 0.115, 0.05, 0.016, 0.018, o.beard); }
  b.ball(0, 1.715, 0, 0.108, 0.095, 0.12, o.hat); if (o.brim) b.tube([[0, 1.705, 0.02, 0.17, 0.18], [0, 1.72, 0.02, 0.165, 0.175]], o.hat, 0, 14);
  if (o.bobble) { b.ball(0, 1.825, -0.01, 0.045, 0.045, 0.045, o.bobble, 0.3, 8); b.tube([[0, 1.685, 0.005, 0.115, 0.125], [0, 1.72, 0.0, 0.115, 0.127]], o.bobble, 0, 14); }
  if (o.pack) { b.tube([[0, 0.98, -0.20, 0.13, 0.08], [0, 1.05, -0.22, 0.165, 0.115], [0, 1.35, -0.21, 0.155, 0.11], [0, 1.46, -0.18, 0.11, 0.07]], o.pack, 0, 10); b.tube([[-0.2, 1.49, -0.2, 0.065, 0.065], [0.2, 1.49, -0.2, 0.065, 0.065]], [0.10, 0.20, 0.30], 0, 10); for (const x of [-0.12, 0.12]) b.tube([[x, 1.46, -0.10, 0.024, 0.014], [x, 1.475, 0.02, 0.024, 0.014], [x, 1.36, 0.135, 0.024, 0.014], [x, 1.12, 0.12, 0.024, 0.014]], DARK, 0, 6); }
  root.add(mesh(b, material));
  const arms = [-1, 1].map((x) => {
    const upper = joint(root, x * 0.205, 1.405, 0, new Shape().ball(0, 0, 0, 0.066, 0.066, 0.066, o.top).tube([[0, 0.01, 0, 0.066, 0.066], [0, -0.28, 0, 0.05, 0.05]], o.top, 0, 9), material), f = new Shape();
    f.ball(0, 0, 0, 0.05, 0.05, 0.05, o.top, 0, 8).tube([[0, 0, 0, 0.05, 0.05], [0, -0.22, 0, 0.04, 0.04], [0, -0.225, 0, 0.032, 0.03, skin], [0, -0.26, 0, 0.028, 0.026, skin]], o.top, 0, 9).ball(0, -0.30, 0, 0.038, 0.06, 0.026, skin, 0, 8).ball(x * -0.035, -0.29, 0.012, 0.015, 0.035, 0.015, skin, 0, 6);
    if (o.poles) f.tube([[0, -0.24, -0.02, 0.016, 0.016, DARK], [0, -0.32, 0.0, 0.016, 0.016, DARK], [0, -0.33, 0.0, 0.009, 0.009], [0, -0.85, 0.92, 0.007, 0.007]], [0.55, 0.57, 0.60], 0, 6);
    return { upper, fore: joint(upper, 0, -0.28, 0, f, material) };
  });
  const calf: Ring[] = o.shorts ? [[0, -0.40, 0.0, 0.066, 0.07, o.legs], [0, -0.41, 0, 0.052, 0.056, skin], [0, -0.60, -0.012, 0.05, 0.056, skin], [0, -0.74, 0, 0.038, 0.04, skin]] : [[0, -0.45, 0, 0.062, 0.066], [0, -0.78, 0, 0.052, 0.056]];
  const legs = [-1, 1].map((x) => joint(root, x * 0.088, 0.91, 0, new Shape().tube([[0, 0.03, 0, 0.085, 0.10], ...calf], o.legs, 0, 9).tube([[0, -0.72, 0, 0.052, 0.056], [0, -0.83, 0, 0.055, 0.062]], boot, 0, 8).tube([[0, -0.86, -0.085, 0.04, 0.04], [0, -0.855, 0, 0.052, 0.055], [0, -0.865, 0.11, 0.05, 0.042], [0, -0.875, 0.18, 0.03, 0.024]], boot, 0, 8), material));
  return { root, arms, legs };
}

export function snowman(material: THREE.Material): THREE.Group {
  const s = new Shape(3), snow: Tint = [0.76, 0.81, 0.90], coal: Tint = [0.012, 0.012, 0.016], stick: Tint = [0.085, 0.045, 0.025], red: Tint = [0.66, 0.035, 0.03], root = new THREE.Group();
  s.ball(0, 0.52, 0, 0.66, 0.60, 0.64, snow, 0.09, 26).ball(0, 1.30, 0, 0.47, 0.44, 0.46, snow, 0.09, 22).ball(0, 1.87, 0, 0.31, 0.30, 0.31, snow, 0.06, 20);
  for (const x of [-0.11, 0.11]) s.ball(x, 1.95, 0.275, 0.036, 0.042, 0.03, coal, 0.2, 8);
  for (let i = -2; i <= 2; i++) s.ball(i * 0.062, 1.765 + i * i * 0.014, 0.285 - i * i * 0.008, 0.022, 0.022, 0.022, coal, 0.2, 7); // smile
  for (const [y, z] of [[1.12, 0.43], [1.30, 0.465], [1.47, 0.425]]) s.ball(0, y, z, 0.038, 0.038, 0.03, coal, 0.2, 8);
  s.tube([[0, 1.87, 0.27, 0.052, 0.052], [0.01, 1.865, 0.42, 0.035, 0.035], [0.02, 1.85, 0.60, 0.006, 0.006]], [0.88, 0.25, 0.02], 0, 8);
  s.tube([[0, 1.60, 0, 0.30, 0.30], [0, 1.64, 0, 0.345, 0.345], [0, 1.70, 0, 0.33, 0.33], [0, 1.73, 0, 0.27, 0.27]], red, 0, 18).tube([[0.17, 1.65, 0.28, 0.075, 0.03], [0.20, 1.42, 0.43, 0.075, 0.03], [0.21, 1.21, 0.46, 0.085, 0.025, [0.80, 0.74, 0.62]], [0.21, 1.13, 0.45, 0.085, 0.02]], red, 0, 8);
  s.tube([[0, 2.09, -0.02, 0.36, 0.36], [0, 2.125, -0.02, 0.36, 0.36]], coal, 0, 20).tube([[0, 2.10, -0.02, 0.232, 0.232, red], [0, 2.20, -0.025, 0.232, 0.232, red], [0, 2.202, -0.025, 0.222, 0.222], [0, 2.52, -0.04, 0.24, 0.24]], coal, 0, 18);
  for (const x of [-1, 1]) { const up = x > 0 ? 0.5 : 0.22; s.tube([[x * 0.36, 1.38, 0.05, 0.028, 0.028], [x * 0.72, 1.38 + up * 0.6, 0.12, 0.022, 0.022], [x * 1.02, 1.38 + up * 1.3, 0.14, 0.012, 0.012]], stick, 0, 6); for (const q of [-0.12, 0.10]) s.tube([[x * 0.86, 1.38 + up * 0.92, 0.13, 0.014, 0.014], [x * (0.97 + q * 0.2), 1.38 + up * 0.92 + 0.17 + q * 0.4, 0.13 + q, 0.006, 0.006]], stick, 0, 5); }
  root.add(mesh(s, material)); return root;
}

/** A snow shovel, standing on its blade. */
export function shovel(material: THREE.Material): THREE.Mesh {
  return mesh(new Shape().tube([[0, 0.02, 0, 0.21, 0.012], [0, 0.36, -0.03, 0.21, 0.014], [0, 0.40, -0.03, 0.05, 0.016]], [0.62, 0.05, 0.03], 0, 10).tube([[0, 0.34, -0.02, 0.018, 0.018], [0, 1.28, -0.04, 0.016, 0.016]], [0.42, 0.27, 0.13], 0, 7).tube([[-0.075, 1.29, -0.04, 0.02, 0.02], [0.075, 1.29, -0.04, 0.02, 0.02]], DARK, 0, 7), material);
}
