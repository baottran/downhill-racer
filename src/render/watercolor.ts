// The watercolor look: thin washes on white paper. Colours settle into a few steps, pigment pools dark along their borders and lies in blotches,
// and pencil lines come and go. The scene is drawn first as in the cartoon; this paints the result.
import * as THREE from 'three/webgpu';
import { atan, float, Fn, fwidth, luminance, mix, screenCoordinate, screenSize, smoothstep, sRGBTransferOETF, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { soft } from './manga.ts';
import { atmo } from './sky.ts';

type N = any;
const PAPER = vec3(0.970, 0.962, 0.940), LINES = 900;
/** Where the camera looks, so blotches can be fixed to the ground and hills instead of the screen. right and up are scaled to the edge of the picture. */
const right = uniform(new THREE.Vector3()), up = uniform(new THREE.Vector3()), ahead = uniform(new THREE.Vector3()), eye = uniform(new THREE.Vector3()), tall = uniform(0.4), near = uniform(0.1), far = uniform(14000);
export function aimWatercolor(camera: THREE.PerspectiveCamera): void {
  camera.updateMatrixWorld(); camera.matrixWorld.extractBasis(right.value, up.value, ahead.value); ahead.value.negate();
  tall.value = Math.tan(camera.fov * Math.PI / 360) / camera.zoom; right.value.multiplyScalar(tall.value * camera.aspect); up.value.multiplyScalar(tall.value);
  eye.value.setFromMatrixPosition(camera.matrixWorld).add(atmo.origin.value); near.value = camera.near; far.value = camera.far;
}

/** tex: the scene in linear light, pencil lines included. streaks: 0-1, strokes of bare paper near the rim. */
export function washed(tex: N, exposure: N, depth: N, vel: N, aspect: N, streaks: N): N {
  return Fn(() => {
    const u: N = uv(), px: N = (screenCoordinate as N).xy.div((screenSize as N).y).mul(LINES).toVar(), one: N = vec2(float(1).div(aspect), 1).div(LINES).toVar();
    const V: N = vel.sample(u).toVar(), body: N = V.z.clamp().toVar(), d0: N = depth.sample(u).r.toVar(), sky: N = smoothstep(1.5e-5, 0.6e-5, d0).toVar();
    // Blotches of pigment: noise laid over the world, its size chosen so it always looks as big as a brush mark.
    const z: N = (near as N).mul(far).div(d0.mul((far as N).sub(near)).add(near)).toVar(), ray: N = (ahead as N).add((right as N).mul(u.x.mul(2).sub(1))).add((up as N).mul(float(1).sub(u.y.mul(2)))).toVar(), at3: N = (eye as N).add(ray.mul(z)).toVar();
    const flat: N = vec2(at3.x.add(at3.y.mul(0.73)), at3.z.sub(at3.y.mul(0.61))).toVar(), scale: N = z.mul(tall).mul(2 * 64 / LINES).log2().toVar(), step2: N = scale.floor().toVar(), between: N = scale.sub(step2).toVar();
    const laid = (finer: number, which: 'r' | 'g' | 'b' | 'a'): N => { const q: N = flat.mul(step2.negate().exp2().mul(finer)); return mix(soft(q, which), soft(q.mul(0.5).add(7.3), which), between); };
    // In the sky they are wide and low, like clouds, and go once round the horizon without a seam.
    const dome: N = vec2(atan(ray.x, ray.z.negate()).mul(32 / (Math.PI * 2)), ray.normalize().y.mul(13)).toVar();
    const blot: N = mix(laid(1, 'r').add(laid(3.7, 'g').mul(0.5)), soft(dome, 'r').add(soft(dome.mul(3), 'g').mul(0.45)), sky).toVar(), grain: N = soft(px.div(1.9), 'b').mul(0.6).add(soft(px.div(4.3), 'a').mul(0.4)).toVar();
    // Edges tremble a little, like a hand-held brush.
    const from: N = u.add(vec2(soft(px.div(17), 'r'), soft(px.div(17).add(11), 'g')).mul(one).mul(mix(float(3.2), float(1.0), body))).toVar();
    const tone = (at: N): N => (sRGBTransferOETF(tex.sample(at).rgb.mul(exposure).mul(-1.45).exp().oneMinus().clamp() as N) as N).mul(mix(vec3(1.05, 1.03, 0.90), vec3(1.0, 1.0, 0.985), body)).clamp();
    const own: N = tone(from).toVar(), round: N = tone(from.add(one.mul(vec2(6, 2)))).add(tone(from.add(one.mul(vec2(-6, -2))))).add(tone(from.add(one.mul(vec2(-2, 6))))).add(tone(from.add(one.mul(vec2(2, -6))))).div(4).toVar();
    const c: N = mix(own, round, body.oneMinus().mul(0.25)).toVar(), l: N = luminance(c).max(0.012).toVar();
    // Paper shines through everything, so even night is painted in deep washes and never in black.
    const lift: N = l.pow(0.66).mul(0.68).add(0.295).toVar(), k: N = lift.add(blot.mul(body.oneMinus()).mul(0.042)).mul(7).toVar(), f: N = k.fract().toVar(), slope: N = fwidth(k).toVar();
    const wash: N = k.floor().add(smoothstep(0.42, 0.58, f)).add(0.05).div(7), g: N = mix(lift, wash, mix(float(0.62), float(0.40), sky).mul(body.mul(-0.5).add(1))).clamp(0.05, 1).toVar();
    const grey: N = vec3(g), paint: N = mix(grey, c.mul(g.div(l)), mix(float(1.14), float(0.80), smoothstep(0.42, 0.10, l))).clamp(0.03, 1).toVar();
    // Pigment gathers just inside the border of a wash, and where something dark meets something light.
    const border: N = smoothstep(2.6, 0.4, float(0.5).sub(f).div(slope.max(0.004))).mul(smoothstep(0.5, 0.56, f).oneMinus()).mul(smoothstep(0.45, 0.15, slope)), gap: N = luminance(round).sub(luminance(own)).toVar(), pool: N = gap.mul(1.8).clamp(0, 0.45).add(smoothstep(0.05, 0.17, gap).mul(body.mul(-0.6).add(1)).mul(1.5)); // the second part brings out the pencil
    const load: N = blot.mul(mix(float(0.42), float(0.10), body)).add(border.mul(body.oneMinus()).mul(0.22)).add(pool).add(grain.mul(mix(float(0.24), float(0.10), body))).add(1).max(0.3);
    const out: N = PAPER.mul((paint.div(PAPER) as N).clamp(0.02, 1).pow(vec3(load))).toVar();
    // Specks the brush skipped, and clouds left white.
    const bare: N = mix(smoothstep(0.68, 0.78, blot.add(grain.mul(0.35)).add(g.mul(0.22))).mul(0.55), smoothstep(0.35, 0.75, blot.add(g.mul(0.35))).mul(0.60), sky).mul(body.oneMinus());
    out.assign(mix(out, PAPER, bare));
    // Speed lines are strokes of bare paper.
    const sheet: N = PAPER.mul(grain.mul(0.022).add(1));
    return vec4(mix(out, sheet, smoothstep(0.25, 0.75, (streaks as N).mul(1.2).add(grain.mul(0.25))).mul(0.6).mul(body.oneMinus())), 1);
  })();
}
