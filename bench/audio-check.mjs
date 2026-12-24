// Checks the sound without ears and writes shots/audio-demo.wav.   PORT=5183 node bench/audio-check.mjs
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const port = +(process.env.PORT ?? 5183), t0 = Date.now(), f = (v, n = 1) => (Number.isFinite(v) ? v.toFixed(n) : String(v));
let bad = 0; const ok = (pass, text) => { if (!pass) bad++; console.log(`${pass ? 'ok  ' : 'FAIL'} ${text}`); };
const server = await createServer({ server: { port, strictPort: true, hmr: false }, logLevel: 'error' }); await server.listen();
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage(); page.on('pageerror', (e) => ok(false, `page error: ${e.message}`)); page.on('console', (m) => m.type() === 'error' && console.log('  console:', m.text()));
  await page.goto(`http://localhost:${port}/bench/audio.html`); await page.waitForFunction(() => window.__ready, null, { timeout: 30000 });
  if (process.argv[2] === 'mix') { console.log(await page.evaluate(() => window.check.mix())); await browser.close(); await server.close(); process.exit(0); }
  const m = await page.evaluate(() => window.check.measure());

  for (const s of m.speed) console.log(`     ${String(s.kmh).padStart(3)} km/h  ${f(s.loud)} dBA  centroid ${f(s.centroid, 0)} Hz  2-5 kHz share ${f(s.harsh)} dB`);
  const steps = m.speed.slice(1).map((s, i) => ({ loud: s.loud - m.speed[i].loud, centroid: s.centroid - m.speed[i].centroid }));
  ok(steps.every((s) => s.loud > 0.4), `louder at every step of speed (smallest step ${f(Math.min(...steps.map((s) => s.loud)))} dB)`);
  ok(steps.every((s) => s.centroid > 0), `brighter at every step of speed (smallest step ${f(Math.min(...steps.map((s) => s.centroid)), 0)} Hz)`);
  ok(m.speed.every((s) => s.harsh < -9), '2-5 kHz stays at least 9 dB under the whole');
  ok(m.tuck.loud < -1.5 && m.tuck.centroid > 1.1 && m.tuck.low < -3, `tuck: ${f(m.tuck.loud)} dB overall, ${f(m.tuck.low)} dB below 400 Hz, centroid x${f(m.tuck.centroid, 2)}`);
  ok(m.shelter < -2, `wind beside rock: ${f(m.shelter)} dB`); ok(m.echoSide > 0.6, `wheel noise leans to the rock wall by ${f(m.echoSide)} dB`);
  ok(m.slide > 8 && m.slideLimit > m.slide, `slide over everything else in 500-1800 Hz: ${f(m.slide)} dB, at the limit ${f(m.slideLimit)} dB`);
  for (const w of m.wobble) console.log(`     wobble ${w.w}: ${f(w.over)} dB over everything else standing, ${f(w.tucked)} dB tucked, ${f(w.rate)} knocks/s`);
  const heard = m.wobble.filter((w) => w.w >= 0.3);
  ok(m.wobble[0].over < -30, 'no rattle at wobble 0.1');
  ok(heard.every((w) => w.over > 2) && heard.at(-1).over > 8, 'wobble stands out from 0.3 and clearly at 1');
  ok(heard.every((w, i) => !i || (w.over > heard[i - 1].over && w.level > heard[i - 1].level + 0.5 && w.rate > heard[i - 1].rate)), 'rattle gets louder and faster all the way up');
  ok(m.sides[0] < -8 && m.sides[1] > 8, `posts on the left ${f(m.sides[0])} dB, on the right ${f(m.sides[1])} dB (right minus left)`);
  ok(m.passingGain > 4, `posts at 90 km/h are ${f(m.passingGain)} dB over 43 km/h`); ok(Math.abs(m.frameRate) < 1.5, `posts at 24 fps match 60 fps within ${f(Math.abs(m.frameRate))} dB`);
  for (const [k, v] of Object.entries(m.quiet)) ok(v.drop < -18 && v.jump < Math.max(v.before * 1.3, 0.02), `${k}: falls ${f(-v.drop)} dB within 0.6 s`);
  for (const [k, v] of Object.entries(m.clicks)) ok(v.at < v.around * 1.35 && v.at < 0.35, `no click, ${k}: ${f(v.at, 3)} against ${f(v.around, 3)} around it`);
  ok(m.control.at > m.control.around * 1.35, `an added click is caught: ${f(m.control.at, 3)} against ${f(m.control.around, 3)}`);
  ok(m.musicJump < 0.03, `music alone, through a pause: largest jump ${f(m.musicJump, 4)}`);
  for (const [k, v] of Object.entries(m.events)) ok(v.level > m.windLevel - 14 && v.jump < 0.35, `${k}: ${f(v.level - m.windLevel)} dB against wind, largest jump ${f(v.jump, 3)}`);
  ok(m.music.high > m.music.low + 3 && m.music.high < m.speed.at(-2).loud - 4, `music ${f(m.music.low)} to ${f(m.music.high)} dBA with flow`);
  const top = Object.entries(m.peaks).sort((a, b) => b[1] - a[1])[0];
  ok(Object.values(m.peaks).every((p) => p > 0 && p < 0.9), `peaks: highest ${f(20 * Math.log10(top[1]))} dBFS (${top[0]}), no NaN`);
  ok(m.worst < 0.95, `everything at once at full volume: ${f(20 * Math.log10(m.worst))} dBFS`); ok(m.bad < 0.9, 'a NaN speed does not reach the output');

  await page.mouse.click(5, 5); const l = await page.evaluate(() => window.check.live());
  for (const [k, v] of Object.entries(l)) ok(v, `live: ${k}`);
  const d = await page.evaluate(() => window.check.demo()); mkdirSync('shots', { recursive: true }); writeFileSync('shots/audio-demo.wav', Buffer.from(d.wav, 'base64'));
  ok(d.peak < 0.9 && d.seconds > 35, `demo: ${f(d.seconds)} s, peak ${f(20 * Math.log10(d.peak))} dBFS, ${d.nodes} nodes, ${resolve('shots/audio-demo.wav')}`);
} finally { await browser?.close(); await server.close(); }
console.log(`${bad ? `${bad} failed` : 'all passed'} in ${f((Date.now() - t0) / 1000, 0)} s`);
process.exit(bad ? 1 : 0);
