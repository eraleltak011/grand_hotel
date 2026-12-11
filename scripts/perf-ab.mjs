// A/B frame-time comparison in one page, alternating the variants several times so that thermal
// drift (fanless M-series) affects all of them equally. Median of the per-round best times.
// usage: node scripts/perf-ab.mjs shot q variant1 variant2 ...   (variants: see VARIANTS)
import { chromium } from 'playwright';
import { SHOTS } from './compare-shots.mjs';
const [shot = 'lobby_wide', q = 'high', ...names] = process.argv.slice(2);
const VARIANTS = {
  base: ['', ''],
  msaa4: ['L.post.setAA("msaa4")', ''], msaa2: ['L.post.setAA("msaa2")', 'L.post.setAA("msaa4")'],
  smaa: ['L.post.setAA("smaa")', 'L.post.setAA("msaa4")'], smaa2: ['L.post.setAA("smaa2")', 'L.post.setAA("msaa4")'],
  none: ['L.post.setAA("none")', 'L.post.setAA("msaa4")'],
  nogtao: ['L.post.gtao.enabled = false', 'L.post.gtao.enabled = true'],
  norefl: ['L.__r = L.world.zones.get("lobby").reflection; L.world.zones.get("lobby").reflection = null', 'L.world.zones.get("lobby").reflection = L.__r'],
  noptshadow: ['L.world.shadowLight.castShadow = false', 'L.world.shadowLight.castShadow = true'],
  pr075: ['L.setPR && L.setPR(0.75)', 'L.setPR && L.setPR(1)'],
};
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto(`http://localhost:5173/?shot=1&q=${q}&pr=1${process.env.EXTRA || ''}`);
await page.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 300000 });
const s = SHOTS[shot];
await page.evaluate(([s]) => window.__lobby.teleport(s.pos, s.target, s.fov), [s]);
const run = (code) => page.evaluate((c) => { const L = window.__lobby; if (c) new Function('L', c)(L); }, code);
const measure = () => page.evaluate(() => {
  const L = window.__lobby; const gl = L.renderer.getContext(); const px = new Uint8Array(4);
  for (let i = 0; i < 6; i++) { L.camera.position.x += 0.003 * (i % 2 ? 1 : -1); L.camera.updateMatrixWorld(); L.renderFrame(); }
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let best = 1e9;
  for (let k = 0; k < 3; k++) {
    const t = performance.now();
    // the camera moves every frame (as when walking): the floor mirror re-renders at its own rate
    for (let i = 0; i < 12; i++) { L.camera.position.x += 0.003 * (i % 2 ? 1 : -1); L.camera.updateMatrixWorld(); L.renderFrame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    best = Math.min(best, (performance.now() - t) / 12);
  }
  return best;
});
const res = Object.fromEntries(names.map((n) => [n, []]));
await run(''); await measure();
for (let round = 0; round < 5; round++) {
  for (const n of names) {
    const [on, off] = VARIANTS[n] || [n, ''];
    await run(on); res[n].push(await measure()); await run(off);
  }
}
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
for (const n of names) console.log(shot.padEnd(12), n.padEnd(12), 'median', med(res[n]).toFixed(1), 'ms  rounds', res[n].map((x) => x.toFixed(1)).join(' '));
await browser.close();
