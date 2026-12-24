// Phase 0A renderer stress test. URL options:
//   fx=ao,taau,blur,bloom | none   scale=0.7   w=2560 h=1440   gl=1 (WebGL2 mode)   blur=stock
import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, normalView, velocity, vec2, vec3, vec4, float, uv, uniform, Fn, Loop, int,
  texture, positionWorld, positionView, mix, smoothstep, screenCoordinate, fract, sin, dot,
  renderOutput, convertToTexture, packNormalToRGB, unpackRGBToNormal, sample
} from 'three/tsl';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { motionBlur as stockBlur } from 'three/addons/tsl/display/MotionBlur.js';

const q = new URLSearchParams(location.search);
const W = +(q.get('w') ?? 2560), H = +(q.get('h') ?? 1440);
const SCALE = +(q.get('scale') ?? 0.7);
const FX = new Set((q.get('fx') ?? 'ao,taau,blur,bloom').split(','));
const SPEED = +(q.get('speed') ?? 30); // m/s

const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: q.get('gl') === '1', reversedDepthBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const haze = new THREE.Color(0x6f87ad);
scene.background = haze;
const camera = new THREE.PerspectiveCamera(56, W / H, 0.1, 8000);

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function noiseTexture(size, base, amp) {
  const d = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = base + (rnd() - 0.5) * amp + (rnd() > 0.97 ? 50 : 0);
    d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v * 1.05; d[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true;
  return t;
}
const grain = noiseTexture(1024, 120, 110), coarse = noiseTexture(256, 128, 160);

const withHaze = (c) => mix(c, vec3(haze.r, haze.g, haze.b), smoothstep(40, 3000, positionView.z.negate()));

// Road, moving in -z
const LEN = 6000;
const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75 });
{
  const p = positionWorld.xz;
  const g = texture(grain, p.mul(0.9)).r, c = texture(coarse, p.mul(0.03)).r;
  const asphalt = vec3(0.09, 0.1, 0.12).mul(g.mul(1.6).add(0.2)).mul(c.add(0.5));
  const x = p.x.abs();
  const edge = smoothstep(3.35, 3.38, x).mul(float(1).sub(smoothstep(3.5, 3.53, x)));
  const dash = float(1).sub(smoothstep(0.06, 0.09, x)).mul(smoothstep(0.62, 0.63, fract(p.y.div(9))));
  roadMat.colorNode = withHaze(mix(asphalt, vec3(0.75), edge.add(dash).clamp().mul(g.add(0.4))));
}
const road = new THREE.Mesh(new THREE.PlaneGeometry(8, LEN, 4, 600).rotateX(-Math.PI / 2), roadMat);
road.position.z = -LEN / 2 + 50; road.receiveShadow = true; scene.add(road);

// Terrain, about 500k triangles
{
  const geo = new THREE.PlaneGeometry(6000, LEN, 500, 500).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), a = Math.max(0, Math.abs(x) - 14);
    pos.setY(i, -0.3 + Math.min(1, a / 500) * (300 + 220 * Math.sin(x * 0.004 + z * 0.002) + 160 * Math.sin(z * 0.006 - x * 0.003) + 40 * Math.sin(x * 0.03) * Math.sin(z * 0.027)));
  }
  geo.computeVertexNormals();
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
  const n = texture(coarse, positionWorld.xz.mul(0.008)).r, d = texture(grain, positionWorld.xz.mul(0.15)).r;
  m.colorNode = withHaze(mix(vec3(0.05, 0.06, 0.09), vec3(0.75, 0.82, 0.95), smoothstep(0.47, 0.55, n.mul(0.8).add(d.mul(0.2)))));
  const mesh = new THREE.Mesh(geo, m); mesh.position.z = -LEN / 2; scene.add(mesh);
}

// 5,000 instanced props: posts and rocks beside the road
{
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 });
  mat.colorNode = withHaze(vec3(0.45, 0.48, 0.55));
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), mat, 3000);
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), mat, 2000);
  const m = new THREE.Matrix4(), qn = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < 3000; i++) { m.makeTranslation(i % 2 ? 4.3 : -4.3, 0.45, 20 - Math.floor(i / 2) * 3); posts.setMatrixAt(i, m); }
  for (let i = 0; i < 2000; i++) {
    qn.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, 0)); s.setScalar(0.4 + rnd() * 1.6);
    v.set((rnd() > 0.5 ? 1 : -1) * (6 + rnd() * 10), 0.1, 20 - rnd() * 3000); m.compose(v, qn, s); rocks.setMatrixAt(i, m);
  }
  posts.castShadow = true;
  for (const o of [posts, rocks]) { o.frustumCulled = false; scene.add(o); }
}

// Skinned stand-in rider
const RIDER = vec4(velocity, 1, 1);
const riderGroup = new THREE.Group(); scene.add(riderGroup);
let bones;
{
  const geo = new THREE.CapsuleGeometry(0.28, 0.9, 16, 32, 24);
  const p = geo.attributes.position, si = [], sw = [];
  for (let i = 0; i < p.count; i++) { const t = THREE.MathUtils.clamp((p.getY(i) + 0.73) / 1.46 * 3, 0, 2.999), b = Math.floor(t); si.push(b, b + 1, 0, 0); sw.push(1 - (t - b), t - b, 0, 0); }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xc9c2ae, roughness: 0.9 });
  mat.mrtNode = mrt({ velocity: RIDER });
  bones = [0, 1, 2, 3].map(() => new THREE.Bone());
  bones[0].position.y = -0.73; for (let i = 1; i < 4; i++) { bones[i].position.y = 1.46 / 3; bones[i - 1].add(bones[i]); }
  const mesh = new THREE.SkinnedMesh(geo, mat); mesh.add(bones[0]); mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = true; mesh.frustumCulled = false; mesh.position.y = 0.85; riderGroup.add(mesh);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 32, 24), new THREE.MeshStandardNodeMaterial({ color: 0xf0b020, roughness: 0.3 }));
  helmet.material.mrtNode = mrt({ velocity: RIDER }); helmet.position.y = 0.5; bones[3].add(helmet);
}

// 400 instanced sparks
const sparkMat = new THREE.MeshBasicNodeMaterial(); sparkMat.colorNode = vec3(14, 6, 1.4);
const sparks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.01, 0.01, 0.12), sparkMat, 400);
sparks.frustumCulled = false; scene.add(sparks);
const sparkP = Array.from({ length: 400 }, () => [rnd(), (rnd() - 0.5) * 2, rnd() * 1.4]);

scene.add(new THREE.HemisphereLight(0x9db8e8, 0x20242c, 2.2));
const sun = new THREE.DirectionalLight(0xffb27a, 1.6); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 60 });
scene.add(sun, sun.target);
const sparkLight = new THREE.PointLight(0xff8a30, 12, 7); scene.add(sparkLight);

// Effects
const scenePass = pass(scene, camera);
scenePass.setMRT(mrt({ output, normal: packNormalToRGB(normalView), velocity: vec4(velocity, 0, 1) }));
scenePass.setResolutionScale(FX.has('taau') ? SCALE : 1);
const color = scenePass.getTextureNode('output'), depth = scenePass.getTextureNode('depth'), vel = scenePass.getTextureNode('velocity');
const shutter = uniform(0.5);
let node = color;
if (FX.has('ao')) {
  const nrm = sample((u) => unpackRGBToNormal(scenePass.getTextureNode('normal').sample(u)));
  const a = ao(depth, nrm, camera); a.resolutionScale = 0.5; a.radius.value = 0.6;
  node = vec4(color.rgb.mul(a.getTextureNode().sample(uv()).r), 1);
}
if (FX.has('taau')) node = taau(convertToTexture(node), depth, vel, camera);
if (FX.has('blur')) {
  const src = convertToTexture(node);
  if (q.get('blur') === 'stock') node = stockBlur(src, vel.xy);
  else {
    node = Fn(() => {
      const u = uv();
      const here = vel.sample(u);
      // motion vectors are clip-space, Y up: convert to screen offset, then limit length
      const v = here.xy.mul(vec2(0.5, -0.5)).mul(shutter).toVar();
      const len = v.length().toVar();
      v.mulAssign(float(0.06).div(len.max(0.06)));
      const jitter = fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      const sum = vec4(src.sample(u).rgb, 1).toVar();
      const N = 12;
      Loop({ start: int(0), end: int(N), type: 'int', condition: '<' }, ({ i }) => {
        const t = float(i).add(0.5).add(jitter).div(N).sub(0.5);
        const su = u.add(v.mul(t));
        const w = vel.sample(su).z.lessThan(0.5).select(float(1), float(0)); // skip taps that land on the rider
        sum.addAssign(vec4(src.sample(su).rgb.mul(w), w));
      });
      const blurred = sum.rgb.div(sum.a);
      return vec4(mix(blurred, src.sample(u).rgb, here.z.clamp()), 1);
    })();
  }
}
if (FX.has('bloom')) { const t = convertToTexture(node); node = t.add(bloom(t, 0.35, 0.5, 1.2)); }
const pipeline = new THREE.RenderPipeline(renderer);
pipeline.outputColorTransform = false;
const noise = fract(sin(dot(screenCoordinate.xy, vec2(39.3468, 11.135))).mul(24634.6345)).sub(0.5).div(255);
pipeline.outputNode = renderOutput(node).add(noise);

let dist = 0, last = 0, frame = 0;
const m4 = new THREE.Matrix4();
function step(dt) {
  dist += SPEED * dt; const t = frame / 60;
  const x = Math.sin(t * 0.7) * 1.2;
  riderGroup.position.set(x, 0, -dist); riderGroup.rotation.z = -Math.cos(t * 0.7) * 0.25;
  bones[1].rotation.x = -0.6 + Math.sin(t * 9) * 0.05; bones[2].rotation.x = -0.5;
  camera.position.set(x * 0.8, 1.6, -dist + 3.6); camera.lookAt(x * 0.6, 0.9, -dist - 12);
  sun.position.set(x + 12, 14, -dist - 10); sun.target.position.set(x, 0, -dist - 2);
  sparkLight.position.set(x - 0.6, 0.2, -dist);
  sparkP.forEach(([a, b, c], i) => { const k = (a + t * 2.2) % 1; m4.makeTranslation(x - 0.6 + b * k * 0.8, 0.03 + c * k * (1 - k), -dist + k * 2.2); sparks.setMatrixAt(i, m4); });
  sparks.instanceMatrix.needsUpdate = true;
  shutter.value = 0.5 * (1 / 60) / Math.max(dt, 1e-3);
  frame++;
}

const timer = new THREE.GPUTimer(renderer);
const gpu = [], cpu = [], gaps = [];
window.__info = { backend: renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl2' };
window.__errors = [];
addEventListener('error', (e) => window.__errors.push(String(e.message)));
renderer.setAnimationLoop((now) => {
  const gap = now - last; last = now;
  step(1 / 60);
  timer.begin(); const c0 = performance.now(); pipeline.render(); const c1 = performance.now(); const measured = frame > 60;
  timer.end().then((r) => { if (measured && r?.delta) gpu.push(r.delta); });
  if (frame > 60) { cpu.push(c1 - c0); gaps.push(gap); }
  if (frame === 240) {
    const pct = (a, p) => +[...a].sort((x, y) => x - y)[Math.floor(a.length * p)]?.toFixed(2);
    window.__result = { ...window.__info, gpuMedian: pct(gpu, 0.5), gpuP95: pct(gpu, 0.95), cpuMedian: pct(cpu, 0.5), cpuP95: pct(cpu, 0.95), frameGapMedian: pct(gaps, 0.5), calls: renderer.info.render.drawCalls, tris: renderer.info.render.triangles };
    document.title = JSON.stringify(window.__result);
  }
});
