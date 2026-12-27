// Light for the realistic look: shadows that soften with distance from what casts them, long ones across the whole scene ahead, and light from the sky itself.
import * as THREE from 'three/webgpu';
import { Fn, float, If, int, interleavedGradientNoise, ivec2, mix, normalWorldGeometry, screenCoordinate, shadow, smoothstep, texture, textureLoad, uniform, vogelDiskSample } from 'three/tsl';
import { atmo, skyFull } from './sky.ts';
import { REFLECTED } from './mirror.ts';
import type { AtmosphereValues } from '../core/atmosphere.ts';

type N = any;
/** Layers of the two shadow maps. Close: the racers and what stands right by them, fine and sharp. Wide: trees, walls and rails well ahead. */
const CLOSE = 3, WIDE = 2;
const REACH = 75, AHEAD = 48;

/** Sharp where the thing touches the ground, softer the further its shadow falls. `box`: metres across the map; `deep`: metres from its near to far plane; `least`, `most`: blur in metres. */
const softening = (box: number, deep: number, least: number, most: number): N => (Fn as N)(({ depthTexture, shadowCoord, shadow: s }: N) => {
  const size: N = uniform(new THREE.Vector2()).onRenderUpdate(() => s.mapSize), phi: N = (interleavedGradientNoise as N)(screenCoordinate.xy).mul(6.2832).toVar();
  // How far above this point is whatever blocks the light? Depth is reversed: nearer the sun is a larger number.
  const seen: N = float(0).toVar(), sum: N = float(0).toVar(), wide = most / box;
  for (let i = 0; i < 6; i++) {
    const at: N = shadowCoord.xy.add((vogelDiskSample as N)(int(i), int(6), phi).mul(wide)), z: N = (textureLoad as N)(depthTexture, (ivec2 as N)(at.clamp(0, 0.9999).mul(size))).r.toVar();
    If(z.greaterThan(shadowCoord.z.add(0.0008)), () => { seen.addAssign(1); sum.addAssign(z); });
  }
  const out: N = float(1).toVar();
  If(seen.greaterThan(0), () => {
    const drop: N = sum.div(seen).sub(shadowCoord.z).mul(deep), blur: N = drop.mul(0.045).clamp(least, most).div(box).toVar(), lit: N = float(0).toVar();
    for (let i = 0; i < 9; i++) lit.addAssign((texture(depthTexture, shadowCoord.xy.add((vogelDiskSample as N)(int(i), int(9), phi).mul(blur))) as N).compare(shadowCoord.z));
    out.assign(lit.div(9));
  });
  return out;
});

/** Both maps as one shadow. Each half gets the material's own shading of shadows (`mountainShadow`), which is why that takes a root. */
class TwoShadows extends THREE.ShadowBaseNode {
  near: N; far: N; both: N;
  constructor(light: THREE.DirectionalLight, near: N, far: N, both: N) { super(light); this.near = near; this.far = far; this.both = both; }
  setup(): N { return this.near.mul(mix(float(1), this.far, this.both)); }
}

export function createSunlight(scene: THREE.Scene, sun: THREE.DirectionalLight, fine: boolean) {
  const long = new THREE.DirectionalLight(); // never lights anything itself: only a place for the wide map to look from
  long.shadow.mapSize.set(2048, 2048); long.shadow.bias = -0.0012; long.shadow.normalBias = 0.12;
  Object.assign(long.shadow.camera, { left: -REACH, right: REACH, top: REACH, bottom: -REACH, near: 1, far: 300 }); long.shadow.camera.layers.set(WIDE); sun.shadow.camera.layers.set(CLOSE);
  const holder = new THREE.Group(); holder.add(long.target); scene.add(holder);
  const on = uniform(0), from = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), at = new THREE.Vector3();
  if (fine) { (sun.shadow as N).filterNode = softening(20, 79, 0.018, 0.45); (long.shadow as N).filterNode = softening(REACH * 2, 299, 0.09, 1.4); }
  // Not in the scene, so it must keep its own matrices up to date.
  long.shadow.autoUpdate = false; sun.shadow.autoUpdate = false;
  // Made here, not on first use, so the haze (air.ts) can look into it too.
  const depth = new THREE.DepthTexture(2048, 2048), map = new THREE.RenderTarget(2048, 2048, { count: 0 }); depth.compareFunction = THREE.GreaterEqualCompare; map.depthTexture = depth; long.shadow.map = map as N;
  const wide: N = shadow(long as N, long.shadow as N); wide.setupRenderTarget = () => ({ shadowMap: map, depthTexture: depth }); const close: N = shadow(sun, sun.shadow as N); (sun.shadow as N).shadowNode = new TwoShadows(sun, close, wide, on);
  let tick = 0; const placed: { m: THREE.Object3D; x: number; y: number; z: number; r: number; reach: number; mirrored: boolean }[] = [];
  return {
    light: long, on,
    /** Once everything is built: what is solid throws a shadow, near or far. */
    cast(world: THREE.Object3D) {
      world.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return; const mat = m.material as THREE.Material;
        if (!mat.transparent && !m.userData.flat && !m.userData.road && !m.userData.reach) m.layers.enable(REFLECTED);
        if ((m as unknown as THREE.InstancedMesh).isInstancedMesh && m.frustumCulled && !mat.transparent) {
          const im = m as unknown as THREE.InstancedMesh; if (!im.boundingSphere) im.computeBoundingSphere(); m.updateWorldMatrix(true, false);
          const b = im.boundingSphere!.clone().applyMatrix4(m.matrixWorld).translate(atmo.origin.value); if (b.radius < 400) placed.push({ m, x: b.center.x, y: b.center.y, z: b.center.z, r: b.radius, reach: m.userData.reach ?? Infinity, mirrored: m.layers.isEnabled(REFLECTED) });
        }
        if (m.castShadow) m.layers.enable(CLOSE);
        if (mat.transparent || !m.receiveShadow || m.userData.flat || m.userData.reach || m.name === 'mountains' || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
        if (!m.frustumCulled) return; // the car
        m.castShadow = true; m.layers.enable(WIDE);
      });
    },
    /** Leaves out what is too far off to see: small things in the picture itself, everything past the end of the reflection in the mirror. Once a frame; `p` in world coordinates. */
    trim(p: { x: number; y: number; z: number }) {
      for (const o of placed) {
        const d = Math.hypot(o.x - p.x, o.y - p.y, o.z - p.z) - o.r;
        if (o.reach < Infinity) { if (d < o.reach) o.m.layers.enable(0); else o.m.layers.disable(0); }
        if (o.mirrored) { if (d < 125) o.m.layers.enable(REFLECTED); else o.m.layers.disable(REFLECTED); }
      }
    },
    /** `where`: the rider; `ahead`: the way they are going. Both in scene coordinates. */
    aim(where: THREE.Vector3, ahead: { x: number; z: number }, dir: THREE.Vector3) {
      sun.shadow.needsUpdate = true;
      if (!on.value) return;
      const d = from.copy(dir).normalize(); X.set(0, 1, 0).cross(d).normalize(); Y.copy(d).cross(X);
      // Moves in whole texels, so edges do not crawl.
      const cell = REACH * 2 / long.shadow.mapSize.x; at.set(where.x + ahead.x * AHEAD, where.y, where.z + ahead.z * AHEAD);
      const u = Math.round(at.dot(X) / cell) * cell, v = Math.round(at.dot(Y) / cell) * cell, w = at.dot(d);
      long.target.position.copy(X).multiplyScalar(u).addScaledVector(Y, v).addScaledVector(d, w); long.position.copy(long.target.position).addScaledVector(d, 150);
      long.target.updateMatrixWorld(); long.updateMatrixWorld(); if (tick++ % 3 === 0) long.shadow.needsUpdate = true; // the light stands still, so every third frame is plenty
    },
  };
}

/** Light and reflections from the whole sky, kept in a small cube map in full brightness range and made again as the evening goes on. */
export function createSkylight(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
  const maker = new THREE.PMREMGenerator(renderer), dome = new THREE.Scene(), m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false }), earth = uniform(new THREE.Color());
  const d: N = (normalWorldGeometry as N).normalize();
  m.colorNode = mix(earth as N, skyFull(d), smoothstep(-0.03, 0.02, d.y)) as N; dome.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), m));
  let made: THREE.RenderTarget | null = null, last = -9;
  return {
    /** Works it out afresh when the light has changed enough to see. */
    update(on: boolean, progress: number, a: AtmosphereValues) {
      if (!on) { if (scene.environment) scene.environment = null; return; }
      if (Math.abs(progress - last) < 0.012 && scene.environment) return; last = progress;
      earth.value.setRGB(...a.groundLight).multiplyScalar(0.10 * a.ambient);
      made = maker.fromScene(dome, 0, 0.1, 100, { size: 128, renderTarget: made as N }) as unknown as THREE.RenderTarget; scene.environment = made.texture;
    },
  };
}

