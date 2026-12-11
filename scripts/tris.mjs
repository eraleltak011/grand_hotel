// Triangle budget per mesh (name / material), largest first.
import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const p = await b.newPage();
await p.goto('http://localhost:5173/?q=' + (process.argv[2] || 'high') + '&pr=1');
await p.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 180000 });
const rows = await p.evaluate(() => {
  const M = window.__lobby.M; const names = new Map(Object.entries(M).map(([k, v]) => [v, k]));
  const r = [];
  window.__lobby.scene.traverse((o) => {
    if (!o.isMesh) return; const g = o.geometry;
    const n = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1);
    r.push([Math.round(n), (o.name || o.parent?.name || '?') + ' / ' + (names.get(o.material) || o.material.type)]);
  });
  return r.sort((a, b) => b[0] - a[0]).slice(0, 25);
});
for (const [n, k] of rows) console.log(String(n).padStart(9), k);
await b.close();
