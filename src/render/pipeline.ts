// Renderer, effect order and exposure. Only the main session adds or reorders passes.
import * as THREE from 'three/webgpu';
import { textureSize, pass, mrt, output, normalView, velocity, vec2, vec3, vec4, float, uv, uniform, Fn, Loop, int, mix, screenCoordinate, fract, floor, atan, step, sin, dot, smoothstep,
  renderOutput, convertToTexture, packNormalToRGB, unpackRGBToNormal, sample, fog, normalWorldGeometry } from 'three/tsl';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { nightfall, airAmount, airColor, atmo, setAtmosphere, skyFull } from './sky.ts';
import { createSkylight, createSunlight } from './light.ts';
import { airlight } from './air.ts';
import { createMirror, REFLECTED } from './mirror.ts';
import { cartoon, comicTone, inked, level, painted, sunAt, sunbeams } from './cartoon.ts';
import { manga, printed } from './manga.ts';
import { aimWatercolor, washed } from './watercolor.ts';
import { cover } from '../core/galleries.ts';
import { track } from '../core/track.ts';
import { atmosphere } from '../core/atmosphere.ts';
import { quality, type Settings } from '../core/settings.ts';
import type { RideState } from '../core/types.ts';

type N = any;
/** Give rider, board and glove materials `material.mrtNode = keepSharp`, and motion blur leaves them alone. */
export const keepSharp: N = mrt({ velocity: vec4(velocity as N, 1, 1) });
const ORIGIN_STEP = 512, AIM = new THREE.Vector3();

export interface View {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  /** Everything with a world position goes in here, never directly in the scene. */
  world: THREE.Group;
  camera: THREE.PerspectiveCamera;
  /** Keeps coordinates near the camera small. Call before moving the camera. */
  recentre(x: number, z: number): void;
  /** Call when everything is built: decides what throws shadows. */
  finish(): void;
  /** World to scene coordinates, for the camera. */
  toScene(p: { x: number; y: number; z: number }, out: THREE.Vector3): THREE.Vector3;
  updateAtmosphere(progress: number, ride: RideState): void;
  resize(w: number, h: number): void;
  render(dt: number): void;
}

export async function createView(canvasParent: HTMLElement, settings: Settings, opts: { webgl?: boolean; fx?: string } = {}): Promise<View> {
  const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: opts.webgl, reversedDepthBuffer: true });
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  await renderer.init();
  canvasParent.appendChild(renderer.domElement);

  const scene = new THREE.Scene(), world = new THREE.Group();
  scene.add(world);
  const camera = new THREE.PerspectiveCamera(43, 16 / 9, 0.1, 14000);
  (scene as N).backgroundNode = skyFull((normalWorldGeometry as N).normalize());
  (scene as N).fogNode = fog(airColor, airAmount);

  const hemi = new THREE.HemisphereLight(); scene.add(hemi);
  const sun = new THREE.DirectionalLight(); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 80 });
  scene.add(sun, sun.target);
  settings.watch((v) => { const n = quality(v).shadow; sun.shadow.mapSize.set(n, n); });
  const gpu = !!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend, sunlight = createSunlight(scene, sun, gpu), skylight = createSkylight(renderer, scene), SUN = new THREE.Vector3(0.62, 0.42, -0.78);

  const fx = new Set((opts.fx ?? 'ao,air,wet,taau,blur,bloom').split(','));
  const scenePass: N = pass(scene, camera);
  const buffers: N = mrt({ output, normal: packNormalToRGB(normalView), velocity: vec4(velocity as N, 0, 1) });
  // See-through light that writes a normal of zero then leaves the surface behind it alone; the same goes for motion. Only blend modes set here count, not those on a material.
  for (const k of ['normal', 'velocity']) buffers.setBlendMode(k, new THREE.BlendMode(THREE.MaterialBlending)); scenePass.setMRT(buffers);
  settings.watch((v) => scenePass.setResolutionScale(fx.has('taau') ? v.resolution : 1));
  const color = scenePass.getTextureNode('output'), depth = scenePass.getTextureNode('depth'), vel = scenePass.getTextureNode('velocity');
  scenePass.getTextureNode('normal'); // asked for now: if the first frame is drawn without it, every material is compiled twice
  const mirror = createMirror(renderer, scene, buffers); let riding: RideState | null = null; for (const l of [hemi, sun]) l.layers.enable(REFLECTED);
  const shutter = uniform(0.5);
  // Speed at the edges: 0 below about 45 km/h, 1 at full pace. `travel` moves the streaks by distance ridden.
  const rush = uniform(0), flare = uniform(0), surge = uniform(0), travel = uniform(0), aspect = uniform(16 / 9);
  const fromEye: N = (uv() as N).sub(vec2(0.5, 0.47));
  const rim: N = smoothstep(0.24, 0.62, fromEye.mul(vec2(1, 0.8)).length());
  /** The effects, in order, ending in the finished picture. */
  const exposure = uniform(1), edge = uniform(0);
  const look = (toon: boolean, print = false, wash = false): N => {
  let node: N = color;
  if (fx.has('ao')) {
    const normals = sample((u: N) => unpackRGBToNormal(scenePass.getTextureNode('normal').sample(u)));
    const a: N = ao(depth, normals, camera); a.radius.value = 0.9; a.samples.value = print || wash ? 7 : 12; // three greys, or pigment, hide the difference
   
    settings.watch((v) => { a.resolutionScale = quality(v).shade * (print || wash ? 0.7 : 1); });
    // Firmer than physical in the gaps: it is what seats stones, grass and posts on the ground.
    // Each point is shaded from few samples, in a pattern that repeats every 5 points. Averaging over that pattern removes the grain;
    // the frame blend alone cannot, because the rider never holds still. Points at another depth are left out, so shade stays inside outlines.
    const shade: N = Fn(() => {
      const u = uv(), t: N = a.getTextureNode(), step5 = vec2(1.67).div(vec2(textureSize(t, int(0)) as N)), d0: N = (depth.sample(u).r as N).add(1e-6).toVar(), sum: N = vec2(0).toVar();
      for (const [x, y] of [[0, 0], [-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) {
        const at = u.add(step5.mul(vec2(x, y))), w = (depth.sample(at).r as N).add(1e-6).div(d0).sub(1).abs().mul(-18).exp();
        sum.addAssign(vec2(t.sample(at).r.mul(w), w));
      }
      return sum.x.div(sum.y.max(1e-4));
    })();
    // Less on the rider, who is always in the middle of the picture and never holds still.
    // What is brightly lit or glowing is not darkened by what stands near it: only the light from all round is blocked in a gap, not the sun.
    const bright: N = toon ? float(0) : smoothstep(0.10, 0.75, (color.rgb as N).dot(vec3(0.2126, 0.7152, 0.0722)).mul(exposure)).mul(0.8);
    node = vec4(color.rgb.mul(mix(mix(shade.pow(1.5), float(1), bright), float(1), (vel.sample(uv()).z as N).clamp().mul(0.5))), 1);
  }
  // Painted first, then inked, so the brush never wipes out the lines; both before frames are blended, which steadies them.
  if (toon) { const t: N = convertToTexture(node); if (t.isRTTNode) settings.watch((v) => t.setResolutionScale(fx.has('taau') ? v.resolution : 1)); node = inked(print ? t : painted(t, vel, vec2(t.size())), depth, vel, (u) => unpackRGBToNormal(scenePass.getTextureNode('normal').sample(u)), vec2(textureSize(depth, int(0)) as N), wash, print); }
  if (!toon && gpu && fx.has('air')) {
    const mist: N = convertToTexture(airlight(depth, camera, sunlight.light)), size5: N = vec2(1.67).div(vec2(mist.size()) as N); settings.watch((v) => mist.setResolutionScale(quality(v).air * (fx.has('taau') ? v.resolution : 1)));
    let sum: N = vec4(0); for (const [x, y] of [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]]) sum = sum.add(mist.sample(uv().add(size5.mul(vec2(x, y))))); sum = sum.div(5).toVar();
    // Less over the rider, who is only a few metres away.
    const near: N = (vel.sample(uv()).z as N).clamp(); node = vec4((node as N).rgb.mul(mix(sum.a, float(1), near)).add(sum.rgb.mul(near.mul(-0.6).add(1))), 1);
  }
  if (fx.has('taau')) {
    // Must be the same size as the depth it is matched with. Left alone it is full size, which doubles pixels: a soft picture with dots along edges.
    const small: N = convertToTexture(node); if (small.isRTTNode) settings.watch((v) => small.setResolutionScale(v.resolution));
    const blend: N = taau(small, depth, vel, camera);
    // Depths here are shares of the 14 km view, so the defaults call anything within 7 m the same surface, and the board smears into the road.
    blend.depthThreshold = 0.06 / camera.far; blend.edgeDepthDiff = 0.4 / camera.far; blend.currentFrameWeight = 0.07;
    node = blend;
  }
  if (fx.has('blur') && !print) { // in print, strokes stand for motion
    const src: N = convertToTexture(node);
    node = Fn(() => {
      const u = uv(), here = vel.sample(u);
      // Motion vectors are clip-space with y up: turn into a screen offset, then limit its length.
      const v: N = here.xy.mul(vec2(0.5, -0.5)).mul(shutter).toVar();
      v.mulAssign(float(0.075).div(v.length().max(0.075)));
      // Reversed depth: distance is close to near / depth. Far ridges and sky stay sharp.
      const away = float(0.1).div((depth.sample(u).r as N).max(1e-6));
      v.mulAssign(smoothstep(170, 28, away));
      // The rim of the picture streams outward whatever is there, sky included.
      v.addAssign(fromEye.mul(rim).mul(rush).mul((flare as N).mul(0.12).add(0.15)));
      const jitter = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      const own = src.sample(u).rgb, d0: N = (depth.sample(u).r as N).add(1e-6).toVar();
      const sum: N = vec4(own, 1).toVar();
      const COUNT = 14, split: N = rim.mul(flare).mul(0.8); // boost pulls the colours apart along the blur, only at the rim
      Loop({ start: int(0), end: int(COUNT), type: 'int', condition: '<' }, ({ i }: N) => {
        const at: N = float(i).add(0.5).add(jitter).div(COUNT).sub(0.5), su = u.add(v.mul(at));
        const tint = vec3(1).add(vec3(1.6, 0, -1.6).mul(at).mul(split));
        const own2: N = vel.sample(su).z.lessThan(0.5).select(float(1), float(0)); // never pick up the rider
        // Something near and sharp keeps its edge: what lies well behind it is not smeared across it.
        const w: N = toon ? own2 : own2.mul(smoothstep(0.12, 0.55, (depth.sample(su).r as N).add(1e-6).div(d0)).mul(0.9).add(0.1));
        sum.addAssign(vec4(src.sample(su).rgb.mul(tint).mul(w), w));
      });
      return (vec4 as N)(mix(sum.rgb.div(sum.a), own, (here.z as N).clamp()), 1);
    })();
  }
  if (fx.has('bloom') && !print && !wash) { const t: N = convertToTexture(node); node = t.add(bloom(t, 0.3, 0.55, 1.0)); }
  if (!print) node = node.rgb.add(sunbeams(aspect, track.night ? mix((atmo.glow as N).mul(0.16), vec3(0.050, 0.075, 0.135), nightfall) : atmo.glow, depth, toon).mul(vel.sample(uv()).z.clamp().mul(-0.8).add(1)).mul(wash ? 0.55 : toon ? 1 : 0.6));
  // Thin streaks of air and ice crystals rushing past, only around the rim.
  const p0: N = fromEye.mul(vec2(aspect, 1)), radius: N = p0.length();
  const streak = (lanes: number, speed: number, seed: number, width: number): N => {
      const r = radius, turn = atan(p0.y, p0.x).div(Math.PI * 2).add(0.5);
      const a = turn.mul(lanes), id = floor(a).add(seed), h = fract(sin(id.mul(127.1)).mul(43758.5453)), h2 = fract(h.mul(91.7).add(0.37));
      const run = fract(float(1).div(r.add(0.25)).mul(0.55).add(travel.mul(speed).mul(h2.mul(0.5).add(0.75))).add(h)); // perspective: they speed up as they near you
      const dash = smoothstep(0.0, 0.05, run).mul(smoothstep(h2.mul(0.16).add(0.10), 0.05, run));
      const thin = smoothstep(width, 0, fract(a).sub(0.5).abs().mul(r)); // same thickness at any distance from the centre
      return dash.mul(thin).mul(step(0.45, h));
    };
  const streaks: N = Fn(() => {
    return streak(110, 0.034, 3, 0.16).add(streak(190, 0.047, 71, 0.13).mul(0.6)).mul(smoothstep(0.42, 0.95, radius)).mul(rush);
  })();
  const fromCentre = (uv() as N).sub(0.5).length();
  const shade = float(1).sub(smoothstep(0.35, 0.85, fromCentre).mul(edge));
  const grain = fract(sin(dot(screenCoordinate.xy, vec2(39.3468, 11.135))).mul(24634.6345)).sub(0.5).div(255);
  if (wash) return washed(convertToTexture(vec4(node.rgb, 1)), exposure, depth, vel, aspect, streaks);
  if (print) {
    const flat: N = printed(comicTone(node.rgb.mul(exposure), depth, vel), node.a, depth, vel, rush, travel, aspect, !!track.night), clear: N = vel.sample(uv()).z.clamp().oneMinus();
    const dark = streak(170, 0.041, 23, 0.13).mul(smoothstep(0.46, 0.95, radius)).mul(rush).mul(clear), white: N = streaks.mul(1.5).mul((flare as N).mul(0.6).add(1)).mul(clear);
    return vec4(mix(mix(flat.rgb, vec3(0.018, 0.016, 0.022), smoothstep(0.35, 0.55, dark)), vec3(0.955, 0.950, 0.930), smoothstep(0.35, 0.55, white)), 1);
  }
  if (toon) {
    // Speed lines in white and in ink, like a comic panel.
    const c = comicTone(node.rgb.mul(exposure), depth, vel), dark = streak(150, 0.041, 23, 0.15).mul(smoothstep(0.50, 1.0, radius)).mul(rush).mul(vel.sample(uv()).z.clamp().oneMinus());
    return vec4(mix(mix(c, vec3(0.05, 0.04, 0.12), dark.mul(0.75).clamp()), vec3(1, 0.99, 0.95), streaks.mul((flare as N).mul(0.4).add(1.0)).clamp()).mul(shade.mul(0.5).add(0.5)).add(grain), 1);
  }
  const toned: N = (renderOutput(vec4(node.rgb.mul(exposure).mul(shade).add(vec3(0.62, 0.78, 1.0).mul(streaks).mul((flare as N).mul(0.34).add(0.16))), 1)) as N).rgb;
  // Grade: firmer contrast and richer colour than the neutral tone curve, with cool shadows.
  const curve = mix(toned, toned.mul(toned).mul(vec3(3).sub(toned.mul(2))), 0.5);
  const grey = (curve as N).dot(vec3(0.2126, 0.7152, 0.0722));
  // Each place has its own film: cold blue shade and warm snow light in Norway, gold over soft blacks in Marin, violet night and pink light in Japan.
  const [dark, light, rich] = track.snow ? [vec3(-0.014, 0.000, 0.020), vec3(1.045, 1.005, 0.950), 1.20] : track.night ? [vec3(0.004, -0.006, 0.026), vec3(1.035, 0.985, 1.005), 1.26] : [vec3(0.010, 0.002, 0.004), vec3(1.050, 1.005, 0.925), 1.18];
  const graded = mix(vec3(grey), curve, (surge as N).mul(0.13).add(rich)).mul(mix(vec3(1), light, smoothstep(0.25, 0.85, grey))).add(dark.mul(float(1).sub(grey).pow(2)));
  return vec4(graded.clamp(0, 1).add(grain), 1); // dither last
  };
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  // Each look is its own chain, so the one that is off costs nothing.
  const looks: { [k: string]: N } = {};
  settings.watch((v) => {
    const k = v.cartoon > 2 ? 'watercolor' : v.cartoon > 1 ? 'manga' : v.cartoon > 0 ? 'cartoon' : 'real'; cartoon.value = +(k !== 'real'); manga.value = +(k === 'manga');
    const next = (looks[k] ??= look(k !== 'real', k === 'manga', k === 'watercolor')); if (pipeline.outputNode !== next) { pipeline.outputNode = next; pipeline.needsUpdate = true; }
  });

  let size: [number, number] | null = null, widest = 0;
  const origin = atmo.origin.value;
  const view: View = {
    renderer, scene, world, camera,
    recentre(x, z) {
      const ox = Math.round(x / ORIGIN_STEP) * ORIGIN_STEP, oz = Math.round(z / ORIGIN_STEP) * ORIGIN_STEP;
      if (Math.abs(x - origin.x) < ORIGIN_STEP * 0.6 && Math.abs(z - origin.z) < ORIGIN_STEP * 0.6) return;
      origin.set(ox, 0, oz); world.position.set(-ox, 0, -oz); world.updateMatrixWorld(true);
    },
    finish: () => sunlight.cast(world),
    toScene: (p, out) => out.set(p.x - origin.x, p.y, p.z - origin.z),
    updateAtmosphere(progress, ride) {
      riding = ride; const a = atmosphere(progress);
      setAtmosphere(a);
      hemi.color.setRGB(...a.skyLight); hemi.groundColor.setRGB(...a.groundLight); const real = !cartoon.value; hemi.intensity = a.ambient * (real ? 0.45 : 1); sunlight.on.value = +real; skylight.update(real, progress, a);
      sun.color.setRGB(...a.sunColor); sun.intensity = a.sunIntensity;
      view.toScene(ride.position, sun.target.position);
      // A little higher than the glow, so shadows stay short enough for one small map.
      sun.position.copy(sun.target.position).addScaledVector(SUN, 38); sunlight.aim(sun.target.position, ride.forward, SUN); sunlight.trim(ride.position);
      exposure.value = a.exposure; level.value = 1 / a.exposure;
      // A little above the real glow, so the beams fall across the road. Gone when it is behind, off to the side, or under a roof.
      const at = AIM.set(...track.rays).normalize().multiplyScalar(1000).add(camera.position).applyMatrix4(camera.matrixWorldInverse), ahead = at.z < -1;
      at.applyMatrix4(camera.projectionMatrix); const off = Math.max(Math.abs(at.x), Math.abs(at.y));
      sunAt.value.set(at.x * 0.5 + 0.5, 0.5 - at.y * 0.5, ahead ? Math.max(0, 1 - Math.max(0, off - 0.8) / 0.9) * (1 - cover(ride.s)) : 0);
      const pace = Math.min(1, Math.max(0, (ride.speed - 12) / 25));
      rush.value = pace * pace * (3 - 2 * pace) * Math.min(1.3, settings.values.blur) * (ride.mode === 'riding' ? 1 : 0.3) * (1 + 0.45 * ride.rush);
      surge.value = ride.rush * Math.min(1, settings.values.blur);
      flare.value += (Math.min(1, ride.boost + 0.35 * ride.rush) * Math.min(1, settings.values.blur) - flare.value) * 0.2;
      travel.value = ride.s % 5000;
      edge.value = 0.18 + 0.30 * pace + 0.14 * ride.rush;
    },
    resize(w, h) {
      size = [w, h]; widest = quality(settings.values).width;
      renderer.setPixelRatio(Math.min(devicePixelRatio, widest / Math.max(w, 1)));
      renderer.setSize(w, h); camera.aspect = w / h; aspect.value = w / h; camera.updateProjectionMatrix();
    },
    render(dt) {
      // Same streak length at any frame rate: about half a 60 fps frame of travel, doubled for drama.
      shutter.value = settings.values.blur * (cartoon.value ? 0.3 : 0.62) * (1 / 60) / Math.max(dt, 1 / 240);
      if (settings.values.cartoon > 2) aimWatercolor(camera);
      if (riding) mirror.render(camera, riding, sun.target.position, gpu && fx.has('wet') ? quality(settings.values).mirror : 0, !cartoon.value);
      pipeline.render();
    },
  };
  settings.watch((v) => { if (size && quality(v).width !== widest) view.resize(...size); });
  return view;
}
