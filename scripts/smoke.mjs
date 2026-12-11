// Quick load check: prints console errors, timings and zone states. usage: node scripts/smoke.mjs [q=high] [secs=90]
import { chromium } from 'playwright';
const q = process.argv[2] || 'high', secs = +(process.argv[3] || 90);
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 600)));
await page.goto(`http://localhost:5173/?shot=1&q=${q}&pr=1`);
try {
  await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: secs * 1000 });
} catch { console.log('TIMEOUT'); }
const r = await page.evaluate(() => {
  const L = window.__lobby;
  return { ready: L.ready, error: L.error, timings: L.timings, zones: L.world ? [...L.world.zones.values()].map((z) => [z.id, z.loaded, z.walk.length, z.colliders.length, z.lights.length, z.glow.length]) : null };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
