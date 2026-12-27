// Makes the still pictures behind the title screen: every track in every drawing style, without a rider. Run again when the scenery at a track's `demo` spot changes.
//   PORT=5186 node tools/title-pictures.mjs [track ...]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { TRACKS } from '../src/core/track.ts';
const port = +(process.env.PORT ?? 5186), only = process.argv.slice(2), out = 'public/title'; mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true }); let total = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } }), press = await browser.newPage();
  for (const t of Object.values(TRACKS)) for (const look of ['real', 'cartoon', 'manga', 'watercolor']) {
    if (only.length && !only.includes(t.id)) continue;
    await page.goto(`http://localhost:${port}/?track=${t.id}&look=${look}&s=${t.demo}&speed=30&shot=75&hud=0&empty=1`); await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
    const png = (await page.screenshot()).toString('base64');
    const made = await press.evaluate(async (data) => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
      return [[1600, 900, 0.72], [360, 203, 0.78]].map(([w, h, q]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h); return c.toDataURL('image/webp', q).split(',')[1]; });
    }, png);
    made.forEach((b, i) => { const f = Buffer.from(b, 'base64'); total += f.length; writeFileSync(`${out}/${t.id}-${look}${i ? '-s' : ''}.webp`, f); }); console.log('ok', t.id, look);
  }
} finally { await browser.close(); await server.close(); }
console.log(`${Math.round(total / 1024)} KB`); process.exit(0);
