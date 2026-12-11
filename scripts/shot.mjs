// Ad-hoc camera shots: node scripts/shot.mjs out_prefix "px,py,pz>tx,ty,tz@fov" ... [--q=low] [--w=1280 --h=720]
import { chromium } from 'playwright';
const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const s = a.slice(2), i = s.indexOf('='); return i < 0 ? [s, true] : [s.slice(0, i), s.slice(i + 1)]; }));
const [prefix, ...views] = args.filter((a) => !a.startsWith('--'));
const W = +(opt.w || 1280), H = +(opt.h || 720);
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 400)));
page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text().slice(0, 300)); });
await page.goto(`http://localhost:5173/?shot=1&q=${opt.q || 'high'}&pr=1${opt.tod ? '&tod=' + opt.tod : ''}${opt.nogi ? '&nogi=1' : ''}`);
await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 180000 });
await page.addStyleTag({ content: '#ui,#hint,#stats,#doorhint,#reticle,#loading{display:none!important}' });
if (opt.hide) await page.evaluate((names) => { for (const n of names) { const o = window.__lobby.scene.getObjectByName(n); if (o) o.visible = false; else console.error('no object ' + n); } }, opt.hide.split(','));
if (opt.eval) await page.evaluate(opt.eval);
let i = 0;
for (const v of views) {
  const [a, rest] = v.split('>');
  const [b, f] = rest.split('@');
  const pos = a.split(',').map(Number), tgt = b.split(',').map(Number);
  await page.evaluate(([pos, tgt, fov, t]) => { const L = window.__lobby; L.teleport(pos, tgt, fov); if (t) for (const z of L.world.outdoor) if (z.tick) z.tick(0); for (let k = 0; k < 4; k++) L.renderFrame(); }, [pos, tgt, +(f || 60), 0]);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${prefix}_${i++}.png` });
}
await browser.close();
