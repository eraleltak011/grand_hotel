// GPU-synchronised frame-time benchmark: renders N frames from fixed views and forces a pipeline
// flush (1-pixel readPixels) so timings measure GPU work, not requestAnimationFrame scheduling.
// usage: node scripts/bench.mjs [high|low] [views...]
import { chromium } from 'playwright';
const args = process.argv.slice(2);
const off = (args.find((a) => a.startsWith('--off=')) || '--off=').slice(6).split(',').filter(Boolean);
const pos = args.filter((a) => !a.startsWith('--'));
const q = pos[0] || 'high';
const views = pos.slice(1).length ? pos.slice(1) : ['ref', 'overview', 'lounge', 'desk'];
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto(`http://localhost:5173/?shot=1&q=${q}&pr=${process.env.PR || 1}`);
await page.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 180000 });
const res = await page.evaluate(async ([views, off]) => {
  const L = window.__lobby;
  if (off.includes('gtao') && L.post.gtao) L.post.gtao.enabled = false;
  if (off.includes('bloom')) L.post.bloom.enabled = false;
  if (off.includes('refl')) L.reflection = null;
  if (off.includes('point')) L.scene.traverse((o) => { if (o.isPointLight) o.intensity = 0; });
  if (off.includes('ptshadow')) L.scene.traverse((o) => { if (o.isPointLight && o.castShadow) { o.castShadow = false; } });
  if (off.includes('sun')) L.scene.traverse((o) => { if (o.isDirectionalLight) o.castShadow = false; });
  if (off.includes('area')) L.scene.traverse((o) => { if (o.isRectAreaLight) o.visible = false; });
  if (off.includes('glow')) L.scene.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m.userData.glow) { m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'x'; m.needsUpdate = true; } });
  if (off.includes('garden')) L.scene.traverse((o) => { if (o.name && /garden|leaf|maple|pine|shrub/i.test(o.name)) o.visible = false; });
  if (off.includes('msaa')) L.post.composer.renderTarget1.samples = 0, L.post.composer.renderTarget2.samples = 0; const gl = L.renderer.getContext(); const px = new Uint8Array(4);
  const out = {};
  for (const v of views) {
    L.setView(v);
    for (let i = 0; i < 10; i++) { if (L.reflection) L.reflection.update(L.camera); L.post.composer.render(0.016); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // minimum over 5 batches of 12 frames: robust against background load on the machine
    let best = 1e9;
    for (let k = 0; k < 5; k++) {
      const N = 12; const t0 = performance.now();
      for (let i = 0; i < N; i++) { L.camera.position.x += 0.002 * (i % 2 ? 1 : -1); L.camera.updateMatrixWorld(); if (L.reflection) L.reflection.update(L.camera); L.post.composer.render(0.016); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      best = Math.min(best, (performance.now() - t0) / N);
    }
    out[v] = +best.toFixed(1);
  }
  return out;
}, [views, off]);
console.log(q, off.join('+') || 'base', 'ms/frame', JSON.stringify(res));
await browser.close();
