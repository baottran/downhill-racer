// Shared light and sky values as shader uniforms. Anything that needs to match the sky reads these.
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec3, vec4, float, mix, smoothstep, positionWorld, cameraPosition, dot, max, pow, exp, time, If, texture, vec2, mx_fractal_noise_float } from 'three/tsl';
import { clamp, lerp, rng } from '../core/noise.ts';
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

/** How dark the sky is, 0 at sunset to 1 at night: brings out the stars and the moon. */
export const nightfall: N = smoothstep(0.075, 0.018, (atmo.zenith as N).g);
/** The full moon hangs over the city, twice as large as life. Same side as the light in pipeline.ts. */
const MOON = vec3(...track.rays).normalize() as N, MOON_EDGE = Math.cos(0.040);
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
  if (track.night) {
    // Stars: one in a few cells of a fine grid, sharp points of different strength, hidden by cloud and by the glow near the horizon.
    const q: N = dir.normalize().mul(78), cell: N = q.floor(), h: N = cell.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453).fract(), spot: N = q.fract().sub(vec3(0.5).add(vec3(h.mul(7).fract(), h.mul(13).fract(), h.mul(29).fract()).sub(0.5).mul(0.4))).length();
    const star: N = smoothstep(0.17, 0.05, spot).mul(smoothstep(0.80, 1.0, h).pow(2)).mul(smoothstep(0.03, 0.30, dir.y)), m: N = dir.normalize().dot(MOON), face: N = smoothstep(MOON_EDGE - 0.00006, MOON_EDGE + 0.00004, m);
    const seas: N = smoothstep(-0.15, 0.35, mx_fractal_noise_float(dir.normalize().mul(38).add(4.2), 3, 2.1, 0.5)), halo: N = m.max(0).pow(900).mul(0.40).add(m.max(0).pow(60).mul(0.10));
    const night: N = mix(base.add(vec3(0.75, 0.85, 1.1).mul(star).mul(1.3).mul(nightfall)), lit.mul(0.95).add(vec3(0.20, 0.26, 0.42).mul(m.max(0).pow(14)).mul(0.35).mul(nightfall)), cover.mul(0.75)).add(vec3(0.55, 0.72, 1.1).mul(halo).mul(nightfall));
    return mix(mix(night, mix(vec3(1.55, 1.50, 1.32), vec3(0.98, 1.0, 1.02), seas), face.mul((nightfall as N).mul(0.7).add(0.3))), base.mul(0.80), smoothstep(0.0015, -0.0015, dir.y));
  }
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

/** Low fog, lit by the sunset or the moon. */
export const fogBase: N = Fn(() => {
  const d = (positionWorld as N).sub(cameraPosition).normalize(), toward = max(dot(d.xz.normalize(), atmo.glowDir.xz.normalize()), 0);
  return mix((atmo.horizon as N).mul(0.82).add((atmo.zenith as N).mul(0.12)), atmo.horizon, 0.4).add((atmo.glow as N).mul(pow(toward, 3).mul(0.34).add(0.03)));
})();
/** Billows, worked out once: r is their height, g how far they rise towards the sun. 8 cells across, repeating. */
function billows(): THREE.DataTexture {
  const S = 256, C = 8, r = rng(1579), dirs = Array.from({ length: C * C }, () => r() * 6.283), h = new Float32Array(S * S), px = new Uint8Array(S * S * 4), fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i / S * C, y = j / S * C, X = x | 0, Y = y | 0, u = x - X, v = y - Y, g = (a: number, b: number) => { const d = dirs[((Y + b) % C) * C + (X + a) % C]; return Math.cos(d) * (u - a) + Math.sin(d) * (v - b); };
    h[j * S + i] = lerp(lerp(g(0, 0), g(1, 0), fade(u)), lerp(g(0, 1), g(1, 1), fade(u)), fade(v)) * 1.25;
  }
  // A step of about a quarter cell towards the light: +x, -z.
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const k = j * S + i, to = ((j + S - 9) % S) * S + (i + 6) % S; px[k * 4] = 127.5 + 127.5 * clamp(h[k], -1, 1); px[k * 4 + 1] = 127.5 + 127.5 * clamp(h[k] - h[to], -1, 1); px[k * 4 + 3] = 255; }
  const t = new THREE.DataTexture(px, S, S); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
/** The bay: fog off the ocean, level 46. The pass: thin mist lying in the valley at the foot of the mountain. */
const LIES = track.night ? { level: 38, clear: 118, thick: -0.0042, base: 34 } : { level: 46, clear: 125, thick: -0.0075, base: 26 };
/** Colour of the fog between the eye and a point, and how much of it there is. A layer with a soft, uneven top: what stands taller rises out of it. */
const layer: N = track.snow ? vec4(0) : (() => { const map: N = texture(billows()); return Fn(() => {
  const eye: N = cameraPosition, to = (positionWorld as N).sub(eye).toVar(), y1: N = (worldPos as N).y, SOFT = 11, out: N = vec4(0).toVar();
  // Nothing to work out while both ends of the line of sight are well above it: the whole forest, and the hills.
  If(eye.y.min(y1).lessThan(LIES.clear), () => {
    // Its shape is read where the line of sight dips into the layer.
    const t = eye.y.sub(LIES.level).div(eye.y.sub(y1).max(0.01)).clamp(0, 1), q: N = (worldPos as N).sub(to.mul(float(1).sub(y1.lessThan(LIES.level).select(t, float(1))))).toVar(), drift = (time as N).mul(2.2);
    const look = (m: N, by: number): N => map.sample(vec2(q.x.add(drift.mul(by)), q.z).div(m).div(8)).level(0).xy.mul(2).sub(1);
    const both = look(vec2(330, 260), 1).mul(0.65).add(look(vec2(95, 80), 1.4).mul(0.35)).toVar(), n: N = both.x;
    // Thick off the ocean, torn into tongues inside the bay, clear by the city.
    const sea = track.night ? float(0) : smoothstep(-300, 1500, q.x), full = track.night ? smoothstep(-0.40, 0.25, n).mul(smoothstep(-2250, -2900, q.z)).mul(smoothstep(1350, 950, q.x)) : smoothstep(-0.35, 0.30, n.add(sea.mul(0.75)).sub(0.42)).mul(smoothstep(-1500, -300, q.x)).mul(smoothstep(-1500, -2050, q.z.add(max(q.x.sub(1500), 0).mul(-0.35))));
    const top = n.mul(20).add(sea.mul(8)).add(LIES.base);
    const under = (y: N): N => { const over = max(y.sub(top), 0); return y.min(top).add(float(1).sub(exp(over.div(-SOFT))).mul(SOFT)); };
    const low: N = eye.y.min(y1), high: N = max(max(eye.y, y1), low.add(0.5)), share = under(high).sub(under(low)).div(high.sub(low)).clamp(0, 1);
    // Crests catch the sun, hollows go lilac.
    const tone = mix(vec3(0.66, 0.68, 0.82), vec3(1.14, 1.06, 0.98), smoothstep(-0.30, 0.28, both.y.add(n.mul(0.35))));
    out.assign(vec4(fogBase.mul(tone), float(1).sub(exp(to.length().mul(share).mul(full).mul(LIES.thick))).mul(0.96)));
  });
  return out;
})().toVar(); })();
export const fogAmount: N = layer.w;
/** The same fog with its billows shaded. */
export const fogColor: N = layer.xyz;
/** Haze and fog together, for everything the scene fogs by itself. */
export const airAmount: N = track.snow ? hazeAmount : float(1).sub(float(1).sub(hazeAmount).mul(float(1).sub(fogAmount)));
export const airColor: N = track.snow ? hazeColor : mix(hazeColor, fogColor, (fogAmount as N).div((airAmount as N).max(1e-4)).clamp());
