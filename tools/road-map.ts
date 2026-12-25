// Draws the road from above: node tools/road-map.ts > shots/road.svg
import { createRoad } from '../src/core/road.ts';
const road = createRoad((process.argv[2] ?? "fjord") as "fjord"), colors = ['#7ab', '#4a8', '#c74', '#c4a', '#47c'];
const pts = Array.from({ length: Math.floor(road.length / 5) + 1 }, (_, i) => road.sample(i * 5));
const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), pad = 80;
const x0 = Math.min(...xs) - pad, z0 = Math.min(...zs) - pad, w = Math.max(...xs) - x0 + pad, h = Math.max(...zs) - z0 + pad;
let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${z0} ${w} ${h}" width="${Math.round(w / 3)}" height="${Math.round(h / 3)}"><rect x="${x0}" y="${z0}" width="${w}" height="${h}" fill="#fff"/>`;
road.sections.forEach((sec, i) => {
  const p = pts.filter((q) => q.s >= sec.start && q.s <= sec.end + 5);
  o += `<polyline fill="none" stroke="${colors[i]}" stroke-width="8" points="${p.map((q) => `${q.x.toFixed(1)},${q.z.toFixed(1)}`).join(' ')}"/><text x="${p[0].x + 20}" y="${p[0].z}" font-size="50">${sec.name} y=${p[0].y.toFixed(0)}</text>`;
});
console.log(o + '</svg>');
console.error(`length ${road.length}, box ${w.toFixed(0)} x ${h.toFixed(0)}, x ${x0.toFixed(0)}..${(x0 + w).toFixed(0)}, z ${z0.toFixed(0)}..${(z0 + h).toFixed(0)}, start y ${pts[0].y.toFixed(0)}, corners ${road.corners.length}`);
