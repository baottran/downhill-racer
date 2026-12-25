// Start and finish: a lit gantry over the road, a chequered line, and pennants down the last straight.
import * as THREE from 'three/webgpu';
import { attribute, float, mix, step, fract, texture, time, uv, vec3 } from 'three/tsl';
import type { RoadQuery } from '../core/types.ts';
import { TUNING } from '../ride/tuning.ts';

type N = any;
type Place = (s: number, d: number, h: number, scale?: THREE.Vector3) => THREE.Matrix4;
type Instanced = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => void;
export const START_GATE = 24;

function lettering(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1536; c.height = 192; const g = c.getContext('2d')!;
  g.fillStyle = '#d9480f'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.font = 'italic 800 150px "Avenir Next Condensed","Helvetica Neue",Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '14px'; g.fillText(text, c.width / 2, c.height / 2 + 8, c.width - 80);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildGates(group: THREE.Group, road: RoadQuery, place: Place, instanced: Instanced): void {
  const finish = road.length - TUNING.finishBeforeEnd, legs: THREE.Matrix4[] = [], bars: THREE.Matrix4[] = [], lights: THREE.Matrix4[] = [];
  const steel = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.3 }); steel.colorNode = vec3(0.10, 0.11, 0.13);
  const bulb = new THREE.MeshStandardNodeMaterial({ roughness: 1 }); bulb.colorNode = vec3(0.1); bulb.emissiveNode = vec3(1, 0.86, 0.62).mul(8);
  for (const [s, text] of [[START_GATE, 'DOWNHILL RACER'], [finish, 'FINISH']] as const) {
    const l = road.edge(s, -1).offset + 0.75, r = road.edge(s, 1).offset + 0.75, mid = (r - l) / 2, wide = l + r;
    for (const d of [-l, r]) for (const q of [-0.3, 0.3]) legs.push(place(s + q, d, 2.8));
    for (const h of [4.75, 6.25]) bars.push(place(s, mid, h, new THREE.Vector3(wide + 0.3, 1, 1)));
    for (let i = 0; i < 7; i++) lights.push(place(s - 0.35, mid + (i / 6 - 0.5) * (wide - 1), 6.42));
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), pic: N = texture(lettering(text)).sample(uv()); m.colorNode = pic.rgb; m.emissiveNode = pic.rgb.mul(0.55);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(wide - 0.1, 1.36), m); banner.applyMatrix4(place(s - 0.12, mid, 5.5)); group.add(banner);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(wide - 0.1, 1.36), steel); back.applyMatrix4(place(s + 0.12, mid, 5.5).multiply(new THREE.Matrix4().makeRotationY(Math.PI))); group.add(back);
    // Chequered line, three rows deep.
    const check = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), u: N = uv(), odd = fract((u.x.mul(18).floor() as N).add(u.y.mul(3).floor()).mul(0.5)).mul(2);
    check.colorNode = mix(vec3(0.02), vec3(0.75), step(0.5, odd)); check.polygonOffset = true; check.polygonOffsetFactor = -2; check.polygonOffsetUnits = -2;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(6.7, 1.1), check); line.receiveShadow = true;
    line.applyMatrix4(place(s, 0, 0.045).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))); group.add(line);
  }
  instanced(new THREE.BoxGeometry(0.12, 7.4, 0.12), steel, legs); instanced(new THREE.BoxGeometry(1, 0.1, 0.12), steel, bars); instanced(new THREE.BoxGeometry(0.34, 0.12, 0.2), bulb, lights);

  const poles: THREE.Matrix4[] = [], flags: THREE.Matrix4[] = [];
  for (let s = finish - 72; s < finish + 45; s += 6) for (const side of [-1, 1] as const) { const d = side * (road.edge(s, side).offset + 0.45); poles.push(place(s, d, 1.5)); flags.push(place(s, d + 0.42, 2.55)); }
  instanced(new THREE.CylinderGeometry(0.03, 0.035, 3.2, 5), steel, poles);
  const cloth = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide }), at: N = attribute('position', 'vec3'), out = at.x.add(0.4).div(0.8);
  cloth.positionNode = at.add(vec3(0, 0, 1).mul((time as N).mul(9).add(at.x.mul(6)).sin().mul(0.10).mul(out)));
  cloth.colorNode = mix(vec3(0.72, 0.10, 0.02), vec3(0.8), step(0.62, out)); cloth.emissiveNode = (cloth.colorNode as N).mul(float(0.25));
  instanced(new THREE.PlaneGeometry(0.8, 0.62, 6, 1), cloth, flags);
}
