// Two lines of condensed air off the rider's hips, only at full momentum. They hang in the world, so they draw the path just ridden.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, float, Fn, modelWorldMatrix, mrt, positionGeometry, smoothstep, uniform, varying, vec3, vec4 } from 'three/tsl';
import type { FrameInfo, System } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';

type N = any;
const POINTS = 26, GAP = 0.32;

export function createTrails(view: View): System {
  const n = POINTS * 2 * 2, pos = new Float32Array(n * 3), next = new Float32Array(n * 3), info = new Float32Array(n * 2), idx: number[] = [];
  for (let k = 0; k < 2; k++) for (let i = 0; i < POINTS; i++) for (let e = 0; e < 2; e++) {
    const v = (k * POINTS + i) * 2 + e; info[v * 2] = i / (POINTS - 1); info[v * 2 + 1] = e * 2 - 1;
    if (i < POINTS - 1 && e === 0) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  }
  const g = new THREE.BufferGeometry(), aPos = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), aNext = new THREE.BufferAttribute(next, 3).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position', aPos); g.setAttribute('next', aNext); g.setAttribute('info', new THREE.BufferAttribute(info, 2)); g.setIndex(idx);
  const power = uniform(0), m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false });
  const age: N = attribute('info', 'vec2').x, edge: N = attribute('info', 'vec2').y;
  m.vertexNode = (Fn as N)(() => {
    const w = modelWorldMatrix as N, p: N = w.mul((vec4 as N)(positionGeometry, 1)).xyz, q = w.mul((vec4 as N)(attribute('next', 'vec3'), 1)).xyz, to = (cameraPosition as N).sub(p);
    // Thin at the rider, thin again where it dies, and gone before it reaches the lens.
    const wide = smoothstep(0, 0.12, age).mul(smoothstep(1, 0.35, age)).mul(smoothstep(0.7, 2.0, to.length())).mul(power).mul(float(0.018).max(to.length().mul(0.0022)));
    return (cameraProjectionMatrix as N).mul((cameraViewMatrix as N).mul((vec4 as N)(p.add(q.sub(p).cross(to).normalize().mul(edge).mul(wide)), 1)));
  })();
  m.colorNode = vec3(0.75, 1.15, 1.7).mul(varying(age.oneMinus().mul(0.8).add(0.2)) as N) as N;
  m.mrtNode = mrt({ velocity: vec4(0, 0, 1, float(0)) /* 0: no ink outline */ }) as N;
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; view.world.add(mesh);
  // World positions, newest first. The head moves every frame; a point is laid down each GAP metres.
  const path = [0, 1].map(() => new Float64Array(POINTS * 3)); let fresh = true;
  return {
    update({ ride: r, paused }: FrameInfo) {
      if (paused) return;
      power.value = r.mode === 'riding' ? r.rush : 0; mesh.visible = power.value > 0.01;
      const o = r.position; mesh.position.set(o.x, o.y, o.z);
      path.forEach((p, k) => {
        const out = (k * 2 - 1) * 0.30, up = 0.62 + 0.25 * (1 - r.tuck) - 0.25 * r.slide;
        const x = o.x + r.right.x * out + r.up.x * up, y = o.y + r.right.y * out + r.up.y * up, z = o.z + r.right.z * out + r.up.z * up;
        if (fresh) for (let i = 0; i < POINTS; i++) { p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z; }
        // At high speed one frame covers more than one gap, so fill in between.
        for (let guard = 0; guard < POINTS; guard++) {
          const dx = x - p[3], dy = y - p[4], dz = z - p[5], d = Math.hypot(dx, dy, dz); if (d < GAP * 2) break;
          p.copyWithin(6, 3, (POINTS - 1) * 3); const t = GAP / d; p[3] = p[6] + dx * t; p[4] = p[7] + dy * t; p[5] = p[8] + dz * t;
        }
        p[0] = x; p[1] = y; p[2] = z;
        for (let i = 0; i < POINTS; i++) { const j = Math.min(i + 1, POINTS - 1), h = j === i ? i - 1 : i; for (let e = 0; e < 2; e++) { const v = ((k * POINTS + i) * 2 + e) * 3; for (let c = 0; c < 3; c++) { const base = [o.x, o.y, o.z][c]; pos[v + c] = p[i * 3 + c] - base; next[v + c] = pos[v + c] + p[j * 3 + c] - p[h * 3 + c]; } } }
      });
      fresh = false; aPos.needsUpdate = aNext.needsUpdate = true;
    },
    reset() { fresh = true; },
    dispose() { mesh.removeFromParent(); g.dispose(); m.dispose(); },
  };
}
