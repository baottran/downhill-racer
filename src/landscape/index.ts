import * as THREE from 'three/webgpu';
import { float, vec3, mix, max, normalize, cameraPosition, positionWorld, mx_noise_float, time } from 'three/tsl';
import type { RoadQuery, System, TerrainQuery } from '../core/types.ts';
import type { View } from '../render/pipeline.ts';
import { atmo, skyBase, worldPos } from '../render/sky.ts';
import { groundColor } from './ground.ts';
type N = any;

/** Far terrain and fjord. Inside the corridor it sinks out of sight; the corridor mesh covers that strip. */
export function createLandscape(view: View, road: RoadQuery, terrain: TerrainQuery): System {
  return {
    init() {
      const x0 = -1800, x1 = 4200, z0 = -7000, z1 = 1500, cell = 25;
      const nx = (x1 - x0) / cell, nz = (z1 - z0) / cell, TILE = 40;
      const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1 });
      mat.colorNode = groundColor(float(0), float(0));
      for (let tz = 0; tz < nz; tz += TILE) for (let tx = 0; tx < nx; tx += TILE) {
        const w = Math.min(TILE, nx - tx), h = Math.min(TILE, nz - tz), cx = x0 + (tx + w / 2) * cell, cz = z0 + (tz + h / 2) * cell;
        const geo = new THREE.PlaneGeometry(w * cell, h * cell, w, h).rotateX(-Math.PI / 2), pos = geo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i) + cx, z = pos.getZ(i) + cz, n = road.nearest(x, z);
          pos.setY(i, terrain.height(x, z) - (n.dist < road.extent(n.s, n.d < 0 ? -1 : 1) + 6 ? 14 : 0));
        }
        geo.computeVertexNormals();
        const m = new THREE.Mesh(geo, mat); m.position.set(cx, 0, cz); view.world.add(m);
      }
      const water = new THREE.MeshBasicNodeMaterial();
      const p = worldPos, t = (time as N).mul(0.25);
      const n = normalize(vec3(mx_noise_float(vec3(p.x.mul(0.05), p.z.mul(0.09), t)).mul(0.05), 1, mx_noise_float(vec3(p.z.mul(0.05), p.x.mul(0.07), t.add(9))).mul(0.05)));
      const eye = normalize((positionWorld as N).sub(cameraPosition)), r = eye.sub(n.mul(eye.dot(n).mul(2)));
      const f = float(1).sub(max(n.dot(eye.negate()), 0)).pow(5).mul(0.95).add(0.04);
      water.colorNode = mix((atmo.zenith as N).mul(0.10), skyBase(vec3(r.x, r.y.abs(), r.z)), f);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(9000, 12000).rotateX(-Math.PI / 2), water);
      sea.position.set(2400, 0, -3000); view.world.add(sea);
    },
    update() {},
  };
}
