// Shared light and sky values as shader uniforms. Anything that needs to match the sky reads these.
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec3, float, mix, smoothstep, positionWorld, cameraPosition, dot, max, pow, exp, mx_fractal_noise_float } from 'three/tsl';
import { track } from '../core/track.ts';
import { GLOW_DIR, type AtmosphereValues } from '../core/atmosphere.ts';

type N = any; // TSL nodes: the published types are too loose to help here
const col = () => uniform(new THREE.Color());
export const atmo = {
  zenith: col(), horizon: col(), glow: col(), sunColor: col(),
  haze: uniform(0.0002), lamps: uniform(0), sunIntensity: uniform(1),
  glowDir: vec3(...GLOW_DIR),
  /** Add to positionWorld for true world coordinates: the world is shifted to stay near the camera. */
  origin: uniform(new THREE.Vector3()),
};
/** True world position in shaders. Use this, never positionWorld, for textures and noise. */
export const worldPos: N = (positionWorld as N).add(atmo.origin);

export function setAtmosphere(v: AtmosphereValues): void {
  atmo.zenith.value.setRGB(...v.zenith); atmo.horizon.value.setRGB(...v.horizon); atmo.glow.value.setRGB(...v.glow);
  atmo.sunColor.value.setRGB(...v.sunColor); atmo.haze.value = v.hazeDensity; atmo.lamps.value = v.lamps; atmo.sunIntensity.value = v.sunIntensity;
}

/** Sky without clouds. Cheap: also used for haze and wet reflections. */
export const skyBase: N = Fn(([dir]: [N]) => {
  const up = max(dir.y, 0);
  const base = mix(atmo.horizon, atmo.zenith, float(1).sub(exp(up.mul(-3.6))));
  const toward = max(dot(dir.xz.normalize(), atmo.glowDir.xz.normalize()), 0);
  const strip = exp(up.mul(-13)).mul(pow(toward, 4)).add(exp(up.mul(-4)).mul(pow(toward, 2)).mul(0.13));
  return base.add((atmo.glow as N).mul(strip));
});

export const skyFull: N = Fn(([dir]: [N]) => {
  const base = skyBase(dir).toVar();
  const up = max(dir.y, 0.02);
  const p = dir.xz.div(up.add(0.12)).mul(vec3(0.9, 0.35, 0).xy);
  const n = mx_fractal_noise_float(vec3(p, 3.7), 4, 2.1, 0.5);
  const band = smoothstep(0.02, 0.12, dir.y).mul(float(1).sub(smoothstep(0.45, 0.9, dir.y)));
  const cover = smoothstep(-0.05, 0.55, n).mul(band).mul(0.75);
  const toward = max(dot(dir.xz.normalize(), atmo.glowDir.xz.normalize()), 0);
  const lit = mix((atmo.horizon as N).mul(1.05), (atmo.glow as N).mul(0.75).add((atmo.horizon as N).mul(0.6)), pow(toward, 2).mul(exp(up.mul(-3))));
  if (track.snow) return mix(base, lit, cover);
  // The sun itself, half melted into the haze, and the sea running on to the horizon beyond the water mesh.
  const near: N = dir.normalize().dot(atmo.glowDir as N), sun = smoothstep(0.99962, 0.99978, near).mul(9).add(smoothstep(0.985, 1, near).pow(3).mul(0.9));
  return mix(mix(base, lit, cover).add((atmo.glow as N).mul(sun)), base.mul(0.80), smoothstep(0.0015, -0.0015, dir.y));
});

/** Haze colour matches the sky behind it, so ridges fade into the horizon. */
export const hazeColor: N = Fn(() => {
  const d = (positionWorld as N).sub(cameraPosition).normalize();
  const near = skyBase(vec3(d.x, max(d.y, 0.0).mul(0.6).add(0.10), d.z));
  // Mostly cold blue; only the farthest ridges catch the warm strip.
  const cold = mix(atmo.zenith, atmo.horizon, 0.62);
  return mix(cold, near, smoothstep(1500, 6500, (positionWorld as N).sub(cameraPosition).length()).mul(0.75));
})();
export const hazeAmount: N = Fn(() => {
  const v = (positionWorld as N).sub(cameraPosition), dist = v.length();
  // Thicker low in the valley.
  const mid = (worldPos.y as N).add((cameraPosition as N).y).mul(0.5);
  const thick = mix(float(1.7), float(0.75), smoothstep(0, 600, mid));
  return float(1).sub(exp(dist.mul(atmo.haze).mul(thick).negate())).clamp(0, 0.97);
})();
