// Ground colour shared by far terrain and the roadside, so the two never show a seam.
import { Fn, vec3, float, mix, smoothstep, mx_noise_float, mx_fractal_noise_float, normalWorld } from 'three/tsl';
import { worldPos } from '../render/sky.ts';
type N = any;

/** rockiness 0-1 pushes toward bare rock; snow -1 to 1 pushes away from or toward snow. */
export const groundColor: N = Fn(([rockiness, snow]: [N, N]) => {
  const p = worldPos, up = (normalWorld as N).y;
  const big = mx_fractal_noise_float(p.mul(0.011), 3, 2, 0.5), mid = mx_noise_float(p.mul(0.13)), fine = mx_noise_float(p.mul(1.1));
  const rock = mix(vec3(0.030, 0.034, 0.046), vec3(0.085, 0.09, 0.105), mid.mul(0.5).add(0.5)).mul(fine.mul(0.35).add(1));
  const heath = mix(vec3(0.035, 0.036, 0.026), vec3(0.075, 0.062, 0.036), mid.mul(0.5).add(0.5)).mul(fine.mul(0.3).add(1));
  const bare = mix(heath, rock, smoothstep(0.92, 0.72, up).max(rockiness).max(smoothstep(250, 480, p.y)));
  const line = mix(float(0.42), float(-0.28), smoothstep(40, 560, p.y));
  const cover = big.mul(0.9).add(mid.mul(0.22)).add(fine.mul(0.06)).sub(line).add(snow).sub(smoothstep(0.9, 0.55, up).mul(0.9));
  return mix(bare, vec3(0.62, 0.70, 0.82).mul(fine.mul(0.05).add(1)), smoothstep(0.0, 0.10, cover));
});
