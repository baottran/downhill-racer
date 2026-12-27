// Fine relief for plain surfaces, in the realistic look: bumps, colour and shine taken from the scans already loaded, laid over any shape from three sides.
import type * as THREE from 'three/webgpu';
import { cameraPosition, cameraViewMatrix, float, mix, normalWorldGeometry, positionWorld, smoothstep, vec3, vec4 } from 'three/tsl';
import { cartoon } from './cartoon.ts';
import { atmo, worldPos } from './sky.ts';
import { scanAll, type Surface } from './surfaces.ts';

type N = any;
interface Grain { scan: Surface; /** Metres per repeat. */ size: number; /** Below 1 stretches it upwards, like bark. */ tall?: number; bump: number; tone: number; /** Roughness in the hollows and on the high spots. */ rough: [number, number]; reach?: number }

export const GRAIN = {
  bark: { scan: 'dark', size: 1.5, tall: 0.16, bump: 1.5, tone: 0.75, rough: [1, 0.72], reach: 45 },
  wood: { scan: 'dark', size: 0.7, tall: 0.3, bump: 0.9, tone: 0.6, rough: [1, 0.65], reach: 35 },
  concrete: { scan: 'asphalt', size: 2.3, bump: 0.35, tone: 0.30, rough: [0.98, 0.62], reach: 45 },
  stone: { scan: 'rock', size: 1.1, bump: 0.8, tone: 0.6, rough: [1, 0.7], reach: 30 },
  paint: { scan: 'asphalt', size: 1.9, bump: 0.05, tone: 0.12, rough: [0.72, 0.30], reach: 40 },
} satisfies Record<string, Grain>;

/** Call last, once the material's own colour and glow are set. */
export function detail(m: THREE.MeshStandardNodeMaterial, g: Grain): void {
  const n: N = (normalWorldGeometry as N).normalize(), at: N = g.tall ? (worldPos as N).mul(vec3(1, g.tall, 1)) : worldPos, s = scanAll(g.scan, n, g.size, at), reach = g.reach ?? 40;
  // Gone before it is too fine to draw, and in the drawn looks.
  const on: N = smoothstep(reach * 1.6, reach * 0.5, (positionWorld as N).sub(cameraPosition).length()).mul((cartoon as N).oneMinus()).toVar(), bump: N = s.bump.mul(on.mul(g.bump)).toVar(), tone: N = mix(vec3(1), s.tone, on.mul(g.tone)).toVar();
  if (m.colorNode) m.colorNode = (m.colorNode as N).mul(tone);
  if (m.emissiveNode) m.emissiveNode = (m.emissiveNode as N).mul(tone).mul(bump.dot(atmo.glowDir as N).mul(-0.9).add(1).clamp(0.3, 1.9)); // the painted-in light follows the relief too
  m.normalNode = (cameraViewMatrix as N).mul(vec4(n.sub(bump), 0)).xyz.normalize();
  m.roughnessNode = mix(float(m.roughness), mix(float(g.rough[0]), float(g.rough[1]), smoothstep(0.2, 0.8, s.height)), on);
}
