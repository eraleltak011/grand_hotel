// Frame-time breakdown at a fixed camera: toggles one subsystem at a time and measures GPU-synchronised
// frame time (same method as compare.mjs). usage: node scripts/perf-breakdown.mjs [shot] [q] [w] [h]
import { chromium } from 'playwright';
import { SHOTS } from './compare-shots.mjs';
const [shot = 'lobby_wide', q = 'high', w = '1600', h = '900'] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
await page.goto(`http://localhost:5173/?shot=1&q=${q}&pr=${process.env.PR || 1}`);
await page.waitForFunction(() => window.__lobby && (window.__lobby.ready || window.__lobby.error), null, { timeout: 300000 });
const s = SHOTS[shot];
await page.evaluate(([s]) => window.__lobby.teleport(s.pos, s.target, s.fov), [s]);
await page.waitForTimeout(800);
const measure = () => page.evaluate(() => {
  const L = window.__lobby; const r = L.renderer; const gl = r.getContext(); const px = new Uint8Array(4);
  for (let i = 0; i < 5; i++) L.renderFrame();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let best = 1e9;
  for (let k = 0; k < 4; k++) {
    const t = performance.now();
    for (let i = 0; i < 10; i++) { L.camera.position.x += 0.002 * (i % 2 ? 1 : -1); L.camera.updateMatrixWorld(); L.renderFrame(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
    best = Math.min(best, (performance.now() - t) / 10);
  }
  r.info.autoReset = false; r.info.reset(); L.renderFrame(); r.info.autoReset = true;
  return { ms: +best.toFixed(1), calls: r.info.render.calls, tris: r.info.render.triangles };
});
const toggles = {
  baseline: ['', ''],
  'no exterior (terrain/sea/far/woods/facades)': ['for (const z of L.world.outdoor) for (const c of z.group.children) { c.userData.__v = c.visible; c.visible = false; } L.renderer.shadowMap.needsUpdate = true;', 'for (const z of L.world.outdoor) for (const c of z.group.children) c.visible = c.userData.__v; L.renderer.shadowMap.needsUpdate = true;'],
  'no floor reflection': ['L.__refl = L.world.zones.get("lobby").reflection; L.world.zones.get("lobby").reflection = null; if (L.__refl && L.__refl.mesh) L.__refl.mesh.visible = false;', 'L.world.zones.get("lobby").reflection = L.__refl; if (L.__refl && L.__refl.mesh) L.__refl.mesh.visible = true;'],
  'no shadow maps': ['L.renderer.shadowMap.enabled = false;', 'L.renderer.shadowMap.enabled = true;'],
  'no GTAO': ['L.post.gtao && (L.post.gtao.enabled = false);', 'L.post.gtao && (L.post.gtao.enabled = true);'],
  'no bloom': ['L.post.bloom.enabled = false;', 'L.post.bloom.enabled = true;'],
  'no depth prepass': ['L.__rp = L.post.renderPass.render; L.post.renderPass.render = function (r, w, rb) { r.setRenderTarget(this.renderToScreen ? null : rb); r.setClearColor(0, 0); r.clear(); r.render(this.scene, this.camera); };', 'L.post.renderPass.render = L.__rp;'],
  'MSAA 4 -> 0': ['for (const t of [L.post.composer.renderTarget1, L.post.composer.renderTarget2]) { t.__s = t.samples; t.samples = 0; t.dispose(); }', 'for (const t of [L.post.composer.renderTarget1, L.post.composer.renderTarget2]) { t.samples = t.__s; t.dispose(); }'],
  'GTAO samples 16 -> 8, denoise 16 -> 8': ['L.post.gtao && (L.post.gtao.updateGtaoMaterial({ samples: 8 }), L.post.gtao.updatePdMaterial({ samples: 8 }));', 'L.post.gtao && (L.post.gtao.updateGtaoMaterial({ samples: 16 }), L.post.gtao.updatePdMaterial({ samples: 16 }));'],
  'no glow pool (40 spots)': ['L.__g = L.world.glowUniforms.uGlowR2.value; L.world.glowUniforms.uGlowR2.value = 0.0001;', 'L.world.glowUniforms.uGlowR2.value = L.__g;'],
  'no point-light shadow': ['L.world.shadowLight.castShadow = false;', 'L.world.shadowLight.castShadow = true;'],
};
// exterior parts one by one (top-level children of the outdoor zone)
const parts = await page.evaluate(() => window.__lobby.world.outdoor.flatMap((z) => z.group.children.map((c, i) => [i, c.name || c.type, (() => { let n = 0; c.traverse((o) => { if (o.isMesh) n += ((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3) * (o.isInstancedMesh ? o.count : 1); }); return Math.round(n); })()])));
console.log('exterior parts', JSON.stringify(parts));
for (const [i, name, n] of parts) if (n > 50000) toggles[`no exterior part ${name} (${n} tris)`] = [`const c = L.world.outdoor[0].group.children[${i}]; c.visible = false; L.renderer.shadowMap.needsUpdate = true;`, `L.world.outdoor[0].group.children[${i}].visible = true; L.renderer.shadowMap.needsUpdate = true;`];
const out = {};
await measure();
for (const [name, [on, off]] of [...Object.entries(toggles), ['baseline (again)', ['', '']]]) {
  await page.evaluate((c) => { const L = window.__lobby; new Function('L', c)(L); }, on);
  out[name] = await measure();
  await page.evaluate((c) => { const L = window.__lobby; new Function('L', c)(L); }, off);
  console.log(name.padEnd(48), JSON.stringify(out[name]));
}
await browser.close();
