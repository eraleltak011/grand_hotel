import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', args: ['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:5173/?q=' + (process.argv[2]||'high') + '&pr=1');
await p.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 120000 });
console.log(await p.evaluate(() => { let tris = 0, meshes = 0, inst = 0, lights = 0, shadowL = 0;
  window.__lobby.scene.traverse((o) => { if (o.isLight) { lights++; if (o.castShadow) shadowL++; }
    if (!o.isMesh) return; meshes++; const g = o.geometry; const n = (g.index ? g.index.count : g.attributes.position.count) / 3; const c = o.isInstancedMesh ? o.count : 1; if (o.isInstancedMesh) inst++; tris += n * c; });
  return JSON.stringify({ tris: Math.round(tris), meshes, inst, lights, shadowL }); }));
await b.close();
