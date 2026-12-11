import { chromium } from 'playwright';
const browser = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const tests = {
  base: () => {},
  noTrans: () => window.__lobby.scene.traverse((o) => { if (o.isMesh && o.material && o.material.transmission > 0) o.visible = false; }),
  noPoint: () => window.__lobby.scene.traverse((o) => { if (o.isPointLight) o.visible = false; }),
  noGtao: () => { window.__lobby.post.gtao.enabled = false; },
  noRefl: () => { window.__lobby.reflection && (window.__lobby.reflection.enabled = false); },
  noShadowPt: () => window.__lobby.scene.traverse((o) => { if (o.isPointLight && o.castShadow) o.castShadow = false; }),
  noBloom: () => { window.__lobby.post.bloom.enabled = false; },
  halfPR: () => { window.__lobby.renderer.setPixelRatio(0.5); window.dispatchEvent(new Event('resize')); },
};
for (const [name, fn] of Object.entries(tests)) {
  const page = await browser.newPage({ viewport: { width: 1672, height: 941 } });
  await page.goto(`http://localhost:5173/?shot=1&q=high&pr=1`);
  await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 300000 });
  await page.evaluate(fn);
  await page.waitForTimeout(8000);
  console.log(name, await page.evaluate(() => window.__lobby.stats.fps.toFixed(1)));
  await page.close();
}
await browser.close();
