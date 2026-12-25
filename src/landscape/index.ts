// Mountains, fjord and village lights. The shapes come from public/data/terrain.bin (tools/bake-terrain.ts).
import * as THREE from 'three/webgpu';
import { cameraPosition, cameraViewMatrix, Fn, float, instancedBufferAttribute, Loop, int, max, mix, mrt, normalize, positionWorld, smoothstep, texture, time, uv, vec2, vec3, vec4 } from 'three/tsl';
import type { RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, fogAmount, fogColor, hazeAmount, hazeColor, skyBase, worldPos } from '../render/sky.ts';
import { clamp, rng } from '../core/noise.ts';
import { bakedNormal, detailTile, groundSurface, heightTexture, mountainShadow, skyVisibility, streetGlow, useBakedMaps } from './ground.ts';
import { decodeTree, DOMAIN, loadTerrain, type BakedTerrain, type TerrainLevel } from './terrain.ts';
import { track } from '../core/track.ts';
type N = any;

/** Metres the ground drops under the roadside mesh, which covers that strip. Full height again just inside its outer lip. */
const SINK = 14;

export function createLandscape(view: View, road: RoadQuery, terrain: TerrainQuery): System {
  let baked = terrain as BakedTerrain;

  /** 0 outside the roadside strip, up to SINK well inside it. */
  function sinker(): (x: number, z: number) => number {
    const near = new Set<number>(), key = (x: number, z: number) => Math.floor(x / 32) * 4096 + Math.floor(z / 32);
    for (let s = -140; s <= road.length + 140; s += 10) { const p = road.sample(s); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) near.add(key(p.x + a * 32, p.z + b * 32)); }
    return (x, z) => {
      if (!near.has(key(x, z))) return 0;
      const n = road.nearest(x, z); let d = n.d;
      if (road.span && n.s > road.span[0] && n.s < road.span[1]) return 0; // open ground under a bridge
      if (n.s <= 0.01 || n.s >= road.length - 0.01) { // the strip runs on 100 m past both ends
        const p = road.sample(n.s), a = Math.abs((x - p.x) * p.forward.x + (z - p.z) * p.forward.z);
        if (a > 92) return 0; if (a > 1) d = (x - p.x) * p.right.x + (z - p.z) * p.right.z;
      }
      const inside = road.extent(n.s, d < 0 ? -1 : 1) - Math.abs(d);
      return clamp((inside - 3) * 1.6, 0, SINK);
    };
  }

  function mountains(): void {
    // One shared vertex list, many index lists: neighbouring pieces use the very same vertices, so no hairline gaps.
    const id = new Map<number, number>(), pos: number[] = [], sink = sinker(), PIECE = 1024, side = DOMAIN.size / PIECE;
    const pieces: number[][] = Array.from({ length: side * side }, () => []);
    const vertex = (i: number, j: number) => {
      const k = j * 8192 + i; let v = id.get(k);
      if (v === undefined) { v = pos.length / 3; id.set(k, v); const x = DOMAIN.x + i * DOMAIN.unit, z = DOMAIN.z + j * DOMAIN.unit; pos.push(x, baked.height(x, z) - sink(x, z), z); }
      return v;
    };
    decodeTree(baked.tree, (ax, az, bx, bz, cx, cz) => {
      const a = vertex(ax, az), b = vertex(bx, bz), c = vertex(cx, cz);
      if (pos[a * 3 + 1] < -12 && pos[b * 3 + 1] < -12 && pos[c * 3 + 1] < -12) return; // sea bed
      const px = Math.min(side - 1, Math.floor((ax + bx + cx) / 3 * DOMAIN.unit / PIECE)), pz = Math.min(side - 1, Math.floor((az + bz + cz) / 3 * DOMAIN.unit / PIECE));
      const flip = (bx - ax) * (cz - az) - (bz - az) * (cx - ax) > 0;
      pieces[pz * side + px].push(a, flip ? c : b, flip ? b : c);
    });
    const position = new THREE.Float32BufferAttribute(pos, 3), up = new THREE.BufferAttribute(new Int8Array(pos.length / 3 * 4), 4, true);
    for (let i = 0; i < up.count; i++) up.array[i * 4 + 1] = 127;

    // The ploughed summit lies in an open snowfield, so the snowbanks beside the road have something to run into.
    const top = road.sample(-60), low = road.sample(road.sections[0].end - 60), from = vec2(top.x, top.z), along = vec2(low.x - top.x, low.z - top.z);
    const off: N = (worldPos as N).xz.sub(from), t = off.dot(along).div(along.dot(along)).clamp();
    // Flat ground only: the faces keep their rock.
    const material = (far: boolean) => {
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1 }), ground = groundSurface(bakedNormal, float(0), smoothstep(300, 60, off.sub(along.mul(t)).length()).mul(smoothstep(0.86, 0.95, bakedNormal.y)).mul(0.75), float(1), far);
      mat.colorNode = ground.color; mat.normalNode = (cameraViewMatrix as N).mul(vec4(ground.normal, 0)).xyz.normalize();
      if (track.night) mat.emissiveNode = streetGlow;
      mat.aoNode = skyVisibility.mul(0.65).add(0.35); // light also bounces off the snow opposite
      (mat as N).receivedShadowNode = mountainShadow; return mat;
    };
    const nearMat = material(false), farMat = material(true);

    // Merge far, sparse pieces to keep draw calls down.
    const groups = new Map<string, number[]>();
    pieces.forEach((ix, k) => { if (!ix.length) return; const px = k % side, pz = (k / side) | 0, [x0, x1, z0, z1] = track.snow ? [4, 8, 7, 14] : track.night ? [5, 8, 10, 14] : [6, 9, 9, 14], coarse = px < x0 || px > x1 || pz < z0 || pz > z1 ? 4 : 1, key = coarse > 1 ? `c${px >> 2},${pz >> 2}` : `${px},${pz}`; const g = groups.get(key) ?? []; for (const i of ix) g.push(i); groups.set(key, g); });
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const [key, ix] of groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', position); geo.setAttribute('normal', up); geo.setIndex(new THREE.Uint32BufferAttribute(ix, 1));
      box.makeEmpty(); for (const i of ix) box.expandByPoint(v.fromBufferAttribute(position, i));
      geo.boundingBox = box.clone(); geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(geo, key[0] === 'c' ? farMat : nearMat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = 'mountains'; view.world.add(m);
    }
  }

  function fjord(l: TerrainLevel): void {
    const ground = texture(heightTexture(l)) as N, span = vec2(l.nx, l.nz);
    const heightAt = (xz: N): N => ground.sample(xz.sub(vec2(l.x, l.z)).div(l.cell).add(0.5).div(span)).x;
    const m = new THREE.MeshBasicNodeMaterial({ fog: false });
    m.colorNode = Fn(() => {
      const p: N = worldPos, t = (time as N), to = (positionWorld as N).sub(cameraPosition), dist = to.length().toVar(), eye = to.div(dist).toVar();
      // Wind: long soft lanes of ruffled water between mirror-calm ones.
      const lane = detailTile.sample(vec2(p.x.mul(0.8).add(p.z.mul(0.6)).div(900), p.z.mul(0.8).sub(p.x.mul(0.6)).div(5200)).add(vec2(t.mul(0.0006), 0))).w;
      const ruffled = smoothstep(0.46, 0.70, lane).toVar();
      const w1 = detailTile.sample(p.xz.div(vec2(61, 43)).add(vec2(t.mul(0.011), t.mul(0.006)))).xy, w2 = detailTile.sample(p.zx.div(vec2(23, 29)).sub(vec2(t.mul(0.017), t.mul(0.009)))).xy;
      const wave = w1.add(w2).sub(1).mul(ruffled.mul(0.05).add(0.014));
      const n = normalize(vec3(wave.x, 1, wave.y));
      const r: N = eye.sub(n.mul(eye.dot(n).mul(2))).toVar(); r.y.assign(r.y.abs().max(0.004));
      // Walk along the reflected ray over the height map: do we meet a mountain before the sky?
      const over: N = float(-1).toVar(), far: N = float(4000).toVar(), step: N = float(24).toVar();
      Loop({ start: int(0), end: int(20), type: 'int', condition: '<' }, () => {
        const above = heightAt(p.xz.add(r.xz.mul(step))).sub(r.y.mul(step)).div(step);
        far.assign(above.greaterThan(0.0).and(over.lessThan(0.0)).select(step, far));
        over.assign(max(over, above)); step.mulAssign(1.34);
      });
      const hit = smoothstep(-0.012, 0.022, over);
      const sky = skyBase(normalize(vec3(r.x, r.y.add(ruffled.mul(0.10)).add(0.05), r.z))).mul(0.72);
      const slope = mix((atmo.zenith as N).mul(0.16), (atmo.horizon as N).mul(0.13), 0.5);
      const mountain = mix(slope, skyBase(normalize(vec3(r.x, 0.10, r.z))).mul(0.6), float(1).sub((far.mul(atmo.haze).mul(-1.0) as N).exp()));
      const facing = max(n.dot(eye.negate()), 0), mirror = float(1).sub(facing).pow(5).mul(mix(float(0.74), float(0.55), ruffled)).add(0.03);
      const depth = heightAt(p.xz), shallow = smoothstep(-9, 0, depth);
      const body = track.snow ? mix((atmo.zenith as N).mul(0.045), (atmo.horizon as N).mul(vec3(0.05, 0.075, 0.075)), shallow)
        : mix((atmo.zenith as N).mul(vec3(0.16, 0.30, 0.22)), (atmo.horizon as N).mul(vec3(0.07, 0.17, 0.15)), shallow); // deep teal, green inshore
      const lit = mix(body, mix(sky, mountain, hit), mirror);
      // Less haze than the slopes above it, or the water turns to milk.
      const mist: N = hazeAmount;
      const sea: N = mix(lit, (hazeColor as N).mul(mist.mul(0.35).add(0.62)), mist.mul(mist.mul(0.4).add(0.6)));
      return track.snow ? sea : mix(sea, fogColor, fogAmount);
    })();
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(26000, 26000).rotateX(-Math.PI / 2), m);
    sea.position.set(2400, 0, -7000); sea.name = 'fjord'; view.world.add(sea);
  }

  function villages(): void {
    // Centre, radius, number of lights.
    const places = [[1660, -4950, 200, 40], [1560, -3050, 130, 16], [2400, -7150, 200, 30], [430, -6150, 130, 14], [-260, -6880, 160, 22], [3720, -8620, 200, 22], [900, -950, 260, 16]];
    const rnd = rng(77), at: number[] = [];
    for (const [cx, cz, r, count] of places) for (let i = 0, tries = 0; i < count && tries < 4000; tries++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r * (1 + tries / 1500), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = baked.height(x, z);
      if (y < 2 || y > 60 || Math.hypot(baked.height(x + 12, z) - y, baked.height(x, z + 12) - y) > 9 || road.nearest(x, z).dist < 60) continue;
      at.push(x, y + 3.5, z, 0.45 + rnd() * rnd() * 1.6); i++;
    }
    const geo = new THREE.PlaneGeometry(1, 1), m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const a: N = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(at), 4) as N, 'vec4');
    m.positionNode = a.xyz;
    // Never smaller than about two pixels, or they would flicker; dimmer instead.
    const d = a.xyz.sub(atmo.origin).sub(cameraPosition).length();
    m.scaleNode = d.mul(0.0062).max(3);
    m.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0) }); // light only: leave the ground's normals and motion as they are
    const round = smoothstep(0.5, 0.05, (uv() as N).sub(0.5).length());
    m.colorNode = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.78, 0.5), a.w.mul(0.5).clamp()).mul(round.pow(3)).mul(a.w).mul(atmo.lamps).mul(11).mul(float(1).sub((hazeAmount as N).mul(0.75)));
    const lights = new THREE.InstancedMesh(geo, m, at.length / 4); lights.frustumCulled = false; lights.name = 'village lights';
    const I = new THREE.Matrix4(); for (let i = 0; i < lights.count; i++) lights.setMatrixAt(i, I);
    view.world.add(lights);
  }

  return {
    async init() {
      if (!baked.levels) baked = await loadTerrain(road); // given the placeholder: works, but the roadside will not quite meet the ground
      useBakedMaps(baked.levels);
      mountains(); fjord(baked.levels[baked.levels.length - 1]); if (track.snow) villages();
    },
    update() {},
  };
}
