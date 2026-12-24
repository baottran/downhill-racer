// Real frame times over the whole road. Run with nothing else using the GPU.
//   node tools/perf.mjs            GPU cost at fixed spots, then a live 25 s ride for hitches
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const server = await createServer({ server: { port: 5189, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
const go = async (args, fn) => { const b = await chromium.launch({ channel: 'chrome', headless: true, args }); try { const p = await b.newPage({ viewport: { width: 2560, height: 1440 } }); await fn(p); } finally { await b.close(); } };
const sum = (a) => { a.sort((x, y) => x - y); const q = (f) => a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(1); return `median ${q(0.5)}  p95 ${q(0.95)}  p99 ${q(0.99)}  max ${a.at(-1).toFixed(1)} ms`; };
try {
  await go(['--disable-frame-rate-limit', '--disable-gpu-vsync'], async (p) => {
    for (const s of [100, 900, 2620, 3765, 5250]) {
      await p.goto(`http://localhost:5189/?s=${s}&speed=26&auto=1&ghost=1&lead=0.2&gputime=1`); await p.waitForFunction(() => window.__gpu?.length > 200, null, { timeout: 30000 });
      const r = await p.evaluate(() => ({ g: window.__gpu.slice(80), i: window.__info })); console.log(`GPU s=${s}: ${sum(r.g)}  draws ${r.i.draws}  triangles ${r.i.triangles}`);
    }
  });
  await go([], async (p) => {
    const t0 = Date.now(); await p.goto('http://localhost:5189/?s=2300&speed=26&auto=1&ghost=1&lead=0.2'); await p.waitForFunction(() => window.__ready, null, { timeout: 30000 }); console.log(`load ${Date.now() - t0} ms`);
    const gaps = await p.evaluate(() => new Promise((done) => { const out = []; let last = performance.now(); const end = last + 25000; const f = (n) => { out.push(n - last); last = n; n < end ? requestAnimationFrame(f) : done(out); }; requestAnimationFrame((n) => { last = n; requestAnimationFrame(f); }); }));
    const bad = gaps.map((g, i) => [i, g]).filter(([, g]) => g > 25); console.log(`live ride: ${gaps.length} frames, ${sum([...gaps])}, over 25 ms: ${bad.length}`, bad.slice(0, 8).map(([i, g]) => `#${i} ${g.toFixed(0)}`).join(' '));
  });
} finally { await server.close(); }
