// Before/after comparison harness: identical cameras, identical resolution, identical metrics.
// usage: node scripts/compare.mjs <label> [--q=high|low] [--only=a,b] [--url=http://localhost:5173/]
// writes docs/compare/<label>/<shot>.png and docs/compare/<label>/metrics.json
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const label = args.find((a) => !a.startsWith('--')) || 'after';
const q = opt.q || 'high';
const W = 1600, H = 900;
const base = opt.url || 'http://localhost:5173/';
const out = path.join('docs/compare', label + (q === 'low' ? '_low' : ''));
fs.mkdirSync(out, { recursive: true });

import { SHOTS } from './compare-shots.mjs';

const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
const logs = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
const t0 = Date.now();
await page.goto(`${base}?shot=1&q=${q}&pr=1`);
await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 600000 });
const startup = (Date.now() - t0) / 1000;
await page.addStyleTag({ content: '#ui,#hint,#stats,#doorhint,#reticle,#loading{display:none!important}' });

const only = opt.only ? opt.only.split(',') : Object.keys(SHOTS);
// warm-up: visit every camera once so shader compilation / texture upload / zone streaming are not
// billed to whichever shot happens to come first
for (const name of only) {
  const s = SHOTS[name];
  await page.evaluate(([s]) => {
    const L = window.__lobby;
    if (s.zone && !(L.world && L.world.zones && L.world.zones.get && L.world.zones.get(s.zone))) return;
    if (L.teleport) L.teleport(s.pos, s.target, s.fov); else { L.rig.setMode('ref'); L.camera.position.set(...s.pos); L.camera.lookAt(...s.target); }
    const frame = L.renderFrame || (() => { if (L.reflection) L.reflection.update(L.camera); L.post.composer.render(0.016); });
    for (let i = 0; i < 12; i++) frame();
  }, [s]);
}
const metrics = { label, quality: q, resolution: [W, H], startup_s: startup, shots: {} };
metrics.timings = await page.evaluate(() => window.__lobby.timings);
for (const name of only) {
  const s = SHOTS[name];
  const ok = await page.evaluate(async ([s]) => {
    const L = window.__lobby;
    if (s.zone && !(L.world && L.world.zones && L.world.zones.get && L.world.zones.get(s.zone))) return false;
    if (L.world && L.world.doors) for (const d of L.world.doors) if (d.portalId) { const o = d.portalId === s.open ? 1 : 0; d.target = o; d.openness = o; d.update(0); }
    if (L.teleport) await L.teleport(s.pos, s.target, s.fov);
    else {
      L.rig.setMode('ref');
      L.camera.position.set(...s.pos); L.rig.setFov(s.fov); L.camera.lookAt(...s.target); L.rig.orbit.target.set(...s.target);
    }
    return true;
  }, [s]);
  if (!ok) continue;
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(out, name + '.png') });
  // GPU-synchronised timing of the whole frame (scene + reflection + post), camera jittering so caches can't hide work
  const m = await page.evaluate(() => {
    const L = window.__lobby; const r = L.renderer; const gl = r.getContext(); const px = new Uint8Array(4);
    const frame = L.renderFrame || (() => { if (L.reflection) L.reflection.update(L.camera); L.post.composer.render(0.016); });
    for (let i = 0; i < 6; i++) frame();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let best = 1e9;
    for (let k = 0; k < 4; k++) {
      const t = performance.now();
      for (let i = 0; i < 10; i++) { L.camera.position.x += 0.002 * (i % 2 ? 1 : -1); L.camera.updateMatrixWorld(); frame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
      best = Math.min(best, (performance.now() - t) / 10);
    }
    r.info.autoReset = false; r.info.reset(); frame(); r.info.autoReset = true;
    return { ms: +best.toFixed(1), calls: r.info.render.calls, tris: r.info.render.triangles };
  });
  metrics.shots[name] = m;
  console.log(name, JSON.stringify(m));
}
metrics.memory = await page.evaluate(() => {
  const L = window.__lobby; const seenG = new Set(); const seenT = new Set();
  let geo = 0, tex = 0, tris = 0, meshes = 0;
  const texBytes = (t) => {
    if (!t || seenT.has(t)) return; seenT.add(t);
    const img = t.image || {}; const w = img.width || (t.source && t.source.data && t.source.data.width) || 0; const h = img.height || 0; const d = img.depth || 1;
    const bpp = t.isCompressedTexture ? 1 : (t.type === 1016 || t.type === 1015 ? (t.type === 1015 ? 16 : 8) : 4);
    tex += w * h * d * bpp * (t.generateMipmaps !== false || (t.mipmaps && t.mipmaps.length) ? 1.333 : 1);
  };
  L.scene.traverse((o) => {
    if (o.isMesh) {
      meshes++;
      const g = o.geometry; const n = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1); tris += n;
      if (!seenG.has(g)) { seenG.add(g); for (const a of Object.values(g.attributes)) geo += a.array.byteLength; if (g.index) geo += g.index.array.byteLength; if (o.isInstancedMesh) geo += o.instanceMatrix.array.byteLength; }
      for (const m of [].concat(o.material)) for (const k of Object.keys(m)) if (m[k] && m[k].isTexture) texBytes(m[k]);
    }
  });
  if (L.scene.background && L.scene.background.isTexture) texBytes(L.scene.background);
  if (L.scene.environment) texBytes(L.scene.environment);
  return { meshes, loaded_tris: Math.round(tris), geometry_MB: +(geo / 1048576).toFixed(1), textures_MB: +(tex / 1048576).toFixed(1), gl: L.renderer.info.memory };
});
metrics.zoneSwitch = await page.evaluate(async () => (window.__lobby.measureZoneSwitch ? await window.__lobby.measureZoneSwitch() : null));
metrics.console = logs.filter((l) => !/favicon|Clock: This module/.test(l)).slice(0, 20);
fs.writeFileSync(path.join(out, 'metrics.json'), JSON.stringify(metrics, null, 2));
console.log('startup', startup, 's', JSON.stringify(metrics.memory));
await browser.close();
