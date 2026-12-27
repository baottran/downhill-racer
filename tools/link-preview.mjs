// Makes public/link-preview.jpg, the card chat apps show for a link to the game (tags in index.html). 1200x630, under 300 KB, as some apps skip bigger ones.
//   PORT=5187 node tools/link-preview.mjs
// After a change, rename the picture here and in index.html: apps keep the old one for a long time.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { writeFileSync } from 'node:fs';
const port = +(process.env.PORT ?? 5187), server = await createServer({ server: { port, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const game = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 2 });
  await game.goto(`http://localhost:${port}/?track=bay&drive=86&look=cartoon&s=2480&speed=30&shot=80&hud=0&rival=1`); await game.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const shot = (await game.screenshot({ type: 'jpeg', quality: 95 })).toString('base64'), card = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await card.setContent(`<style>*{margin:0}body{width:1200px;height:630px;position:relative;overflow:hidden;color:#f3f7ff;font-family:"Avenir Next Condensed","Avenir Next","Helvetica Neue",Arial,sans-serif}
    img,i{position:absolute;inset:0;width:100%;height:100%}i{background:linear-gradient(90deg,#080e1be6,#080e1b99 32%,#080e1b00 58%)}
    h1{position:absolute;left:56px;top:50px;font:italic 800 148px/.88 "Avenir Next Condensed","Avenir Next",sans-serif;letter-spacing:-.02em;text-shadow:0 4px 24px #0008}</style>
    <img src="data:image/jpeg;base64,${shot}"><i></i><h1>Downhill<br>Racer</h1>`);
  await card.waitForFunction(() => document.querySelector('img').complete);
  const out = await card.screenshot({ type: 'jpeg', quality: 86 }); writeFileSync('public/link-preview.jpg', out); console.log(Math.round(out.length / 1024), 'KB');
} finally { await browser.close(); await server.close(); }
process.exit(0);
