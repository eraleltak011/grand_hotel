// Walk-route test: gallery -> arch -> corridor -> (closed door blocks) -> E opens 201 -> room -> bathroom;
// furniture / wall collisions. Uses real keyboard input in walk mode.
// usage: node scripts/walkroute.mjs [q=high|low] [outDir]
import { chromium } from 'playwright';
const q = process.argv[2] || 'high';
const out = process.argv[3] || '.';
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(`http://localhost:5173/?q=${q}`);
await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 180000 });
const state = () => page.evaluate(() => {
  const L = window.__lobby, p = L.camera.position, z = L.world.zoneAt(p);
  return { pos: [p.x, p.y, p.z].map((v) => +v.toFixed(2)), zone: z ? z.id : null };
});
const start = (pos, tgt) => page.evaluate(([pos, tgt]) => { const L = window.__lobby; L.teleport(pos, tgt, 65); L.setMode('walk'); }, [pos, tgt]);
const hold = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(250); };
const results = [];
const check = (name, ok, s) => { results.push({ name, ok, ...s }); console.log(ok ? 'PASS' : 'FAIL', name, JSON.stringify(s)); };

// 1. gallery -> through the arch into the corridor
await start([-1.0, 7.0, -11.5], [-1.0, 7.0, -30]);
let s0 = await state();
await hold('KeyW', 4500);
let s = await state();
check('gallery -> corridor through the arch', s.zone === 'corridor2f' && s.pos[2] < -15, { from: s0, to: s });
// 2. closed door 201 blocks
await page.evaluate(() => { const d = window.__lobby.world.doors.find((d) => d.portalId === 'corridor-201'); d.target = 0; d.openness = 0; d.update(0); });
await start([-1.0, 7.0, -17.25], [-9, 7.0, -17.25]);
await hold('KeyW', 2500);
s = await state();
check('closed door blocks (x stays > -2.3)', s.pos[0] > -2.3, s);
// 3. E opens it, walk into the room
await page.keyboard.press('KeyE');
await page.waitForTimeout(1500);
const open = await page.evaluate(() => window.__lobby.world.doors.find((d) => d.portalId === 'corridor-201').openness);
await hold('KeyW', 4000);
s = await state();
check('E opens 201 and the guest walks in', open > 0.9 && s.zone === 'room201' && s.pos[0] < -4, { open, ...s });
await page.screenshot({ path: out + '/walk_room.png' });
// 4. keep going: bedroom, stops at the window wall
await hold('KeyW', 5000);
s = await state();
check('bedroom reached, window wall stops (x > -10.2)', s.pos[0] < -8.5 && s.pos[0] > -10.2, s);
// 5. bed blocks: from the desk side walk south into bed 1
await start([-6.5, 7.0, -17.9], [-6.5, 7.0, -10]);
await hold('KeyW', 2500);
s = await state();
check('bed blocks (z stays < -16.7)', s.pos[2] < -16.7, s);
// 6. entry hall -> bathroom through its open door
await start([-3.6, 7.0, -17.3], [-3.6, 7.0, -10]);
await hold('KeyW', 2500);
s = await state();
check('entry -> bathroom', s.pos[2] > -16.5 && s.pos[2] < -15.0, s);
await page.screenshot({ path: out + '/walk_bath.png' });
// 7. back out to the corridor and close the door behind (E from the room side)
await start([-3.0, 7.0, -17.25], [2, 7.0, -17.25]);
await hold('KeyW', 2500);
s = await state();
check('room -> corridor', s.zone === 'corridor2f', s);
console.log(JSON.stringify({ q, pass: results.filter((r) => r.ok).length, total: results.length }));
await browser.close();
