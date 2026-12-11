// Playwright screenshot harness: node scripts/shoot.mjs [outDir] [views...] [--q=low] [--w=1672 --h=941]
import { chromium } from 'playwright';
import fs from 'fs';
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const pos = args.filter((a) => !a.startsWith('--'));
const out = pos[0] || 'shots';
const views = pos.slice(1).length ? pos.slice(1) : ['ref'];
const W = +(opt.w || 1672), H = +(opt.h || 941);
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  headless: opt.headed ? false : true,
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
const url = `${opt.url || 'http://localhost:5173/'}?shot=1&q=${opt.q || 'high'}&pr=1`;
const t0 = Date.now();
await page.goto(url);
await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 300000 });
const err = await page.evaluate(() => window.__lobby.error);
console.log('load', ((Date.now() - t0) / 1000).toFixed(1) + 's');
if (err) console.log('ERROR', err);
const gl = await page.evaluate(() => { const g = window.__lobby.renderer.getContext(); const d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a'; });
console.log('gpu', gl);
for (const v of views) {
  await page.evaluate((v) => window.__lobby.setView(v), v);
  await page.waitForTimeout(+(opt.wait || 1500));
  const fps = await page.evaluate(() => window.__lobby.stats.fps.toFixed(1));
  await page.screenshot({ path: `${out}/${v}.png` });
  console.log('shot', v, 'fps', fps);
}
const info = await page.evaluate(() => { const i = window.__lobby.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, geos: i.memory.geometries, tex: i.memory.textures, progs: i.programs.length }; });
console.log(JSON.stringify(info));
console.log(logs.filter((l) => !l.includes('[vite]')).slice(0, 40).join('\n'));
await browser.close();
