// Runs bench/stress.html in full Chrome, one variant at a time.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const variants = process.argv.slice(2);
const server = await createServer({ server: { port: 5190, strictPort: true }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: process.env.UNCAPPED ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : [] });
try {
  for (const [i, v] of variants.entries()) {
    const page = await browser.newPage({ viewport: { width: 2560, height: 1440 } });
    const logs = [];
    page.on('console', (m) => ['error', 'warning'].includes(m.type()) && logs.push(m.text().slice(0, 300)));
    page.on('pageerror', (e) => logs.push('PAGEERROR ' + String(e).slice(0, 500)));
    await page.goto(`http://localhost:5190/bench/stress.html?${v}`);
    const ok = await page.waitForFunction(() => window.__result, null, { timeout: 60000 }).catch(() => null);
    console.log(v || '(default)', JSON.stringify(ok ? await page.evaluate(() => window.__result) : 'TIMEOUT'));
    if (logs.length) console.log('  logs:', [...new Set(logs)].slice(0, 5).join('\n        '));
    await page.screenshot({ path: `shots/stress-${i}.png` });
    await page.close();
  }
} finally { await browser.close(); await server.close(); }
