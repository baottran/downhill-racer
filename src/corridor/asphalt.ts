// Road surface textures, drawn once at start-up. Mipmapped so grain never shimmers.
import * as THREE from 'three/webgpu';
import { rng } from '../core/noise.ts';

function finish(t: THREE.Texture, w: number, h: number): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.anisotropy = 16;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; void w; void h;
  return t;
}

export function asphaltTextures(): { grain: THREE.Texture; normal: THREE.Texture; wear: THREE.Texture } {
  // 2 m tile: stones of mixed size pressed into dark binder.
  const S = 1024, h = new Float32Array(S * S).fill(0.12), tone = new Float32Array(S * S).fill(0.25), rnd = rng(5);
  for (let i = 0; i < 26000; i++) {
    const cx = rnd() * S, cy = rnd() * S, r = 1.6 + rnd() ** 3 * 6.5, top = 0.35 + rnd() * 0.65, c = 0.2 + rnd() * 0.6, sq = 0.7 + rnd() * 0.6;
    for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x <= r; x++) {
      const q = (x * x * sq + y * y / sq) / (r * r); if (q > 1) continue;
      const k = ((Math.floor(cy + y) + S) % S) * S + (Math.floor(cx + x) + S) % S, v = top * Math.sqrt(1 - q * 0.8);
      if (v > h[k]) { h[k] = v; tone[k] = c; }
    }
  }
  const g = new Uint8Array(S * S * 4), n = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, v = Math.min(1, tone[i] * 0.65 + h[i] * 0.35) * 255;
    g.set([v, v, v, 255], i * 4);
    const dx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x], l = Math.hypot(dx * 1.6, dy * 1.6, 1);
    n.set([(-dx * 1.6 / l * 0.5 + 0.5) * 255, (-dy * 1.6 / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], i * 4);
  }
  // 12.5 x 25 m tile: cracks, tar seams, repairs. Red = brightness, green = paint wear.
  const W = 1024, H = 2048, cv = new OffscreenCanvas(W, H), c = cv.getContext('2d')!;
  c.fillStyle = 'rgb(200,150,0)'; c.fillRect(0, 0, W, H);
  const px = W / 12.5;
  for (let i = 0; i < 260; i++) { const x = rnd() * W, y = rnd() * H, r = (0.2 + rnd() * 1.3) * px, d = rnd() > 0.5 ? 235 : 160, gr = c.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${d},${100 + rnd() * 130},0,0.22)`); gr.addColorStop(1, `rgba(${d},150,0,0)`); c.fillStyle = gr; c.fillRect(x - r, y - r, 2 * r, 2 * r); }
  for (let i = 0; i < 3; i++) { const x = (3 + rnd() * 5) * px, y = rnd() * H * 0.8, w = (1 + rnd() * 1.6) * px, l = (1.5 + rnd() * 4) * px; c.fillStyle = 'rgba(138,120,0,0.75)'; c.fillRect(x, y, w, l); c.strokeStyle = 'rgba(70,90,0,0.8)'; c.lineWidth = 3; c.strokeRect(x, y, w, l); }
  const crack = (x: number, y: number, a: number, len: number, wid: number, dark: number, wander: number) => {
    c.strokeStyle = `rgba(${dark},60,0,0.9)`; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y);
    for (let i = 0; i < len; i++) { a += (rnd() - 0.5) * wander; x += Math.cos(a) * 7; y += Math.sin(a) * 7; c.lineTo(x, y); if (rnd() > 0.985 && wid > 1.6) { c.lineWidth = wid; c.stroke(); crack(x, y, a + (rnd() - 0.5) * 2, len * 0.4, wid * 0.6, dark, wander); c.strokeStyle = `rgba(${dark},60,0,0.9)`; c.beginPath(); c.moveTo(x, y); } }
    c.lineWidth = wid; c.stroke();
  };
  for (let i = 0; i < 16; i++) crack((2.6 + rnd() * 7.4) * px, rnd() * H, rnd() * 6.3, 20 + rnd() * 70, 1.5 + rnd() * 1.6, 60, 0.9);
  for (let i = 0; i < 7; i++) crack((2.8 + rnd() * 1.2) * px, rnd() * H, (rnd() - 0.5) * 0.15, 90, 5 + rnd() * 3, 78, 0.28); // tar-sealed, across
  crack(6.45 * px, -20, Math.PI / 2, 310, 5, 88, 0.02); // centre joint
  const t = new THREE.CanvasTexture(cv);
  return {
    grain: finish(new THREE.DataTexture(g, S, S), S, S),
    normal: finish(new THREE.DataTexture(n, S, S), S, S),
    wear: finish(t, W, H),
  };
}
