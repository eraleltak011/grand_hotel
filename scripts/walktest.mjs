// Interaction test: walk mode movement, collisions, stair climbing; orbit mode.
import { chromium } from 'playwright';
const out = process.argv[2] || '.';
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto('http://localhost:5173/?q=low&pr=1');
await page.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 120000 });
const cam = () => page.evaluate(() => { const p = window.__lobby.camera.position; return [p.x, p.y, p.z].map((v) => +v.toFixed(2)); });
await page.click('button[data-mode="walk"]');
await page.waitForTimeout(500);
console.log('walk start', await cam());
await page.keyboard.down('KeyW'); await page.waitForTimeout(2500); await page.keyboard.up('KeyW');
console.log('after W 2.5s', await cam());
// Teleport to stair foot facing up the stair (-z) and walk forward.
await page.evaluate(() => { const r = window.__lobby.rig; r.camera.position.set(5.1, 1.6, 1.2); r.yaw = 0; r.pitch = 0; if (r.syncLook) r.syncLook(); });
await page.keyboard.down('KeyW'); await page.waitForTimeout(6000); await page.keyboard.up('KeyW');
console.log('stair climb', await cam());
await page.screenshot({ path: out + '/walk_stair.png' });
// Run into a wall: from lounge aisle go -x
await page.evaluate(() => { const r = window.__lobby.rig; r.camera.position.set(-11, 1.6, 2.0); r.yaw = Math.PI / 2; r.pitch = 0; });
await page.keyboard.down('KeyW'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW');
console.log('wall test (x must stay > -13.5)', await cam());
await page.click('button[data-mode="orbit"]');
await page.waitForTimeout(500);
const a = await cam();
await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(900, 300, { steps: 10 }); await page.mouse.up();
await page.waitForTimeout(800);
console.log('orbit before/after drag', a, await cam());
await browser.close();
