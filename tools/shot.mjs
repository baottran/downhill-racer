// Screenshots in full Chrome. Fails unless WebGPU is really active.
//   PORT=5181 node tools/shot.mjs name "s=2900&speed=28&shot=90" [name2 "query2" ...]
// Saves shots/<name>.png at 1280x720 (SIZE=2560x1440 to change). Runs queue behind a lock so GPU jobs never overlap.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdirSync, rmdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const args = process.argv.slice(2), port = +(process.env.PORT ?? 5180), [W, H] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const lock = join(tmpdir(), 'downhill-gpu.lock');
const locked = async () => { for (let i = 0; ; i++) { try { mkdirSync(lock); return; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 90000) rmdirSync(lock); } catch {} if (i > 600) throw new Error('GPU lock busy'); await new Promise((r) => setTimeout(r, 300)); } } };
mkdirSync('shots', { recursive: true });
const server = await createServer({ server: { port, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
await locked(); let bad = 0, browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (let i = 0; i < args.length; i += 2) {
    const page = await browser.newPage({ viewport: { width: W, height: H } }), logs = [], t = Date.now();
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text().slice(0, 400)));
    let fail; const broken = new Promise((r) => { fail = r; });
    page.on('pageerror', () => setTimeout(() => fail(null), 300)); page.on('pageerror', (e) => logs.push('PAGE ERROR ' + String(e.stack ?? e).slice(0, 700)));
    const path = args[i + 1].startsWith('/') ? args[i + 1] : `/?${args[i + 1]}`;
    await page.goto(`http://localhost:${port}${path}`);
    const ok = await Promise.race([page.waitForFunction(() => window.__ready, null, { timeout: 30000 }).catch(() => null), broken]); // a page that fails to start ends the wait at once
    const info = await page.evaluate(() => window.__info ?? {});
    if (!ok || info.backend !== 'webgpu') { bad++; console.log(`FAIL ${args[i]}: ready ${!!ok}, backend ${info.backend}`); }
    else console.log(`ok ${args[i]} ${Date.now() - t} ms`);
    await page.screenshot({ path: `shots/${args[i]}.png` });
    if (logs.length) console.log('  ' + [...new Set(logs)].slice(0, 6).join('\n  '));
    await page.close();
  }
} finally { await browser?.close(); try { rmdirSync(lock); } catch {} await server.close(); }
process.exit(bad ? 1 : 0);
