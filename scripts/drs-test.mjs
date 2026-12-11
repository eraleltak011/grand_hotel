// Dynamic-resolution check: real rAF loop (no shot mode), Retina-like device scale, fixed lobby view.
// usage: node scripts/drs-test.mjs [q] [dpr] [extra-params]
import { chromium } from 'playwright';
import { SHOTS } from './compare-shots.mjs';
const [q = 'high', dpr = '2', extra = ''] = process.argv.slice(2);
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: +dpr });
await page.goto(`http://localhost:5173/?q=${q}${extra}`);
await page.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 300000 });
const s = SHOTS.lobby_wide;
await page.evaluate(([s]) => { const L = window.__lobby; L.teleport(s.pos, s.target, s.fov); L.__walk = setInterval(() => { L.camera.position.x += 0.004 * Math.sin(performance.now() / 300); L.camera.updateMatrixWorld(); }, 16); }, [s]);
for (let i = 0; i < 12; i++) {
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => { const L = window.__lobby; return { fps: +L.stats.fps.toFixed(1), pr: L.renderer.getPixelRatio(), ft: L.drs && L.drs.ft ? +L.drs.ft.toFixed(1) : null, buf: L.renderer.getDrawingBufferSize(new L.THREE.Vector2()).toArray() }; });
  console.log(((i + 1) * 1.5).toFixed(1) + 's', JSON.stringify(r));
}
await browser.close();
