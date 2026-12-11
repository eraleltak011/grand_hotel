// Export the lit interior zones (+ nearby exterior as context) from the running app for the Cycles bake.
// Usage: node scripts/bake/export.mjs out.bin [zone ...]   (dev server on :5173)
// File: u32 jsonLength | json | pad to 4 | float32 data (positions, then per-mesh material indices
// as float32, then the sky equirect RGB). Everything is in three.js world space (y up, metres) and in
// three's linear light units (sun = lux-like irradiance, point = candela).
import { chromium } from 'playwright';
import fs from 'node:fs';

const out = process.argv[2] || '.bake/scene.bin';
fs.mkdirSync(out.split('/').slice(0, -1).join('/') || '.', { recursive: true });
const zones = process.argv.slice(3).length ? process.argv.slice(3) : ['lobby', 'corridor2f', 'room201'];
const exe = process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 }, acceptDownloads: true });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto('http://localhost:5173/?q=high&shot=1&nogi=1');
await page.waitForFunction(() => window.__lobby && window.__lobby.ready, null, { timeout: 300000 });

const dl = page.waitForEvent('download', { timeout: 300000 });
const info = await page.evaluate(async ([targets]) => {
  const L = window.__lobby, THREE = L.THREE, world = L.world;
  const v = new THREE.Vector3(), m4 = new THREE.Matrix4(), im = new THREE.Matrix4();
  const toLin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const cv = document.createElement('canvas'); cv.width = cv.height = 16;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const texAvg = (t, alphaOnly) => {
    if (!t || !t.image) return null;
    const img = t.image;
    let px;
    try {
      if (img.data && img.width) { // DataTexture
        const d = img.data, n = img.width * img.height, ch = d.length / n, s = [0, 0, 0, 0];
        const step = Math.max(1, Math.floor(n / 4096));
        let k = 0;
        for (let i = 0; i < n; i += step, k++) for (let c = 0; c < 4; c++) s[c] += c < ch ? d[i * ch + c] : 255;
        const sc = d instanceof Float32Array ? 1 : d instanceof Uint16Array ? 1 / 65535 : 1 / 255;
        px = s.map((x) => (x / k) * sc);
        return t.colorSpace === 'srgb' ? [toLin(px[0]), toLin(px[1]), toLin(px[2]), px[3]] : px;
      }
      cx.clearRect(0, 0, 16, 16);
      cx.drawImage(img, 0, 0, 16, 16);
      const d = cx.getImageData(0, 0, 16, 16).data;
      const s = [0, 0, 0, 0];
      for (let i = 0; i < 256; i++) for (let c = 0; c < 4; c++) s[c] += (c < 3 && t.colorSpace === 'srgb' && !alphaOnly) ? toLin(d[i * 4 + c] / 255) : d[i * 4 + c] / 255;
      return s.map((x) => x / 256);
    } catch (e) { return null; }
  };
  const mats = [], matIndex = new Map();
  const matInfo = (m, mesh) => {
    const vc = m.vertexColors && mesh.geometry.attributes.color;
    let vcAvg = null;
    if (vc) { const a = vc.array, n = vc.count, s = [0, 0, 0]; for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) s[c] += a[i * vc.itemSize + c]; vcAvg = s.map((x) => x / n); }
    const key = m.uuid + (vcAvg ? vcAvg.map((x) => x.toFixed(2)).join() : '');
    if (matIndex.has(key)) return matIndex.get(key);
    const base = m.color ? [m.color.r, m.color.g, m.color.b] : [0.5, 0.5, 0.5];
    const ma = texAvg(m.map);
    const alb = base.map((c, i) => c * (ma ? ma[i] : 1) * (vcAvg ? vcAvg[i] : 1));
    let alpha = m.transparent ? m.opacity : 1;
    if (m.alphaMap) { const a = texAvg(m.alphaMap, true); if (a) alpha *= a[1]; }
    if (m.transmission > 0.5) alpha *= 0.1;
    const e = m.emissive ? [m.emissive.r, m.emissive.g, m.emissive.b].map((c) => c * (m.emissiveIntensity ?? 1)) : [0, 0, 0];
    const rec = { name: m.name || m.type, albedo: alb, metal: m.metalness ?? 0, rough: m.roughness ?? 0.6, alpha, emissive: e, transparent: !!m.transparent, side: m.side, type: m.type };
    mats.push(rec);
    matIndex.set(key, mats.length - 1);
    return mats.length - 1;
  };
  const chunks = [];
  let floats = 0;
  const meshes = [];
  const visibleChain = (o, stop) => { for (let p = o; p && p !== stop; p = p.parent) if (!p.visible) return false; return true; };
  const add = (o, zoneId, stop, opt = {}) => {
    if (!o.isMesh || o.isSkinnedMesh) return;
    if (!visibleChain(o, stop)) return;
    const g = o.geometry, pos = g.attributes.position;
    if (!pos) return;
    const idx = g.index, triN = (idx ? idx.count : pos.count) / 3;
    const matArr = [].concat(o.material);
    const triMat = new Int32Array(triN);
    if (Array.isArray(o.material) && g.groups.length) {
      triMat.fill(-1);
      for (const gr of g.groups) for (let t = gr.start / 3; t < Math.min(triN, (gr.start + gr.count) / 3); t++) triMat[t] = gr.materialIndex;
    }
    const mIdx = matArr.map((m) => matInfo(m, o));
    const inst = o.isInstancedMesh ? o.count : 1;
    o.updateWorldMatrix(true, false);
    const P = new Float32Array(triN * 9 * inst), MI = new Float32Array(triN * inst);
    let w = 0, wt = 0;
    const center = opt.clip;
    for (let k = 0; k < inst; k++) {
      if (o.isInstancedMesh) { o.getMatrixAt(k, im); m4.multiplyMatrices(o.matrixWorld, im); } else m4.copy(o.matrixWorld);
      for (let t = 0; t < triN; t++) {
        const s = w;
        for (let c = 0; c < 3; c++) {
          const vi = idx ? idx.getX(t * 3 + c) : t * 3 + c;
          v.fromBufferAttribute(pos, vi).applyMatrix4(m4);
          P[w++] = v.x; P[w++] = v.y; P[w++] = v.z;
        }
        if (center) { // context geometry: keep triangles near the building only
          const x = (P[s] + P[s + 3] + P[s + 6]) / 3, z = (P[s + 2] + P[s + 5] + P[s + 8]) / 3;
          if (Math.hypot(x - center[0], z - center[1]) > center[2]) { w = s; continue; }
        }
        const mi = triMat[t] >= 0 ? triMat[t] : 0;
        MI[wt++] = mIdx[mi] ?? mIdx[0];
      }
    }
    if (!wt) return;
    g.computeBoundingBox();
    const bb = g.boundingBox.clone().applyMatrix4(o.matrixWorld);
    const c = bb.getCenter(new THREE.Vector3());
    const key = `${o.name}|${matArr.map((m) => m.name || m.type).join('+')}|${triN}|${c.x.toFixed(2)},${c.y.toFixed(2)},${c.z.toFixed(2)}`;
    meshes.push({ key, zone: zoneId, name: o.name, tris: wt, offset: floats, instanced: !!o.isInstancedMesh, dynamic: !!opt.dynamic, context: !!opt.context, indexed: !!idx, srcTris: triN });
    chunks.push(P.subarray(0, wt * 9)); floats += wt * 9;
    meshes[meshes.length - 1].matOffset = -1;
    meshes[meshes.length - 1]._mi = MI.subarray(0, wt);
  };
  // the target zones (and every loaded interior zone as context)
  for (const z of world.zones.values()) {
    if (!z.loaded || z.outdoor) continue;
    const isT = targets.includes(z.id);
    z.group.traverse((o) => add(o, z.id, z.group, { context: !isT }));
  }
  for (const d of world.doors) d.object.traverse((o) => add(o, d.zones ? d.zones[0] : 'door', null, { dynamic: !d.static, context: true }));
  // exterior: buildings, terrain and garden near the hotel (no sky dome, no sea, no far land)
  for (const z of world.outdoor) {
    z.group.traverse((o) => {
      if (!o.isMesh) return;
      const n = (o.name || '').toLowerCase();
      if (o === z.sea || /sea|far|sky|cloud|haze/.test(n)) return;
      add(o, z.id, z.group, { context: true, clip: [0, 0, 140] });
    });
  }
  for (const mm of meshes) { mm.matOffset = floats; chunks.push(mm._mi); floats += mm._mi.length; delete mm._mi; }

  // lights
  const sun = L.lights.sun;
  const sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const lights = { sun: { dir: sunDir.toArray(), color: sun.color.toArray(), intensity: sun.intensity }, points: [], glow: [] };
  for (const z of world.zones.values()) {
    if (!z.loaded || z.outdoor) continue;
    for (const c of z.lights) lights.points.push({ zone: z.id, pos: c.pos.toArray(), color: c.color.toArray(), intensity: c.intensity, distance: c.distance || 0 });
    for (const g of z.glow) lights.glow.push({ zone: z.id, pos: g.pos.toArray(), color: g.color.toArray(), intensity: g.intensity });
  }
  lights.glowR2 = world.glowUniforms.uGlowR2.value;

  // sky: render the sky dome alone to a float cube, then resample to an equirect in Blender's
  // convention (z up: bx = x, by = -z, bz = y; u = (pi - atan2(by, bx)) / 2pi, v = elevation)
  const ext = world.outdoor.find((z) => z.sky);
  const sky = ext.sky.sky;
  const hidden = [];
  L.scene.traverse((o) => { if (o.isMesh && o !== sky && o.visible) { o.visible = false; hidden.push(o); } });
  const crt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.FloatType });
  const cam = new THREE.CubeCamera(1, 100000, crt);
  L.scene.add(cam);
  const tm = L.renderer.toneMapping; L.renderer.toneMapping = THREE.NoToneMapping;
  cam.update(L.renderer, L.scene);
  L.scene.remove(cam);
  for (const o of hidden) o.visible = true;
  const W = 512, H = 256;
  const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { cube: { value: crt.texture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `varying vec2 vUv; uniform samplerCube cube;
      void main(){
        float phi = 3.14159265 - vUv.x * 6.2831853;           // atan2(by, bx)
        float el = (vUv.y - 0.5) * 3.14159265;                 // v = 0 bottom
        vec3 b = vec3(cos(el) * cos(phi), cos(el) * sin(phi), sin(el));
        vec3 d = vec3(b.x, b.z, -b.y);                         // blender -> three
        gl_FragColor = vec4(textureCube(cube, d).rgb, 1.0);
      }`,
  }));
  const qs = new THREE.Scene(); qs.add(q);
  const oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  L.renderer.setRenderTarget(rt); L.renderer.render(qs, oc); L.renderer.setRenderTarget(null);
  L.renderer.toneMapping = tm;
  const skyPx = new Float32Array(W * H * 4);
  L.renderer.readRenderTargetPixels(rt, 0, 0, W, H, skyPx);
  const skyRGB = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) for (let c = 0; c < 3; c++) skyRGB[i * 3 + c] = skyPx[i * 4 + c];
  const skyOffset = floats; chunks.push(skyRGB); floats += skyRGB.length;

  const zonesInfo = {};
  for (const z of world.zones.values()) if (z.loaded && !z.outdoor) zonesInfo[z.id] = { bounds: [z.bounds.min.toArray(), z.bounds.max.toArray()], probePoint: z.probePoint ? z.probePoint.toArray() : null };
  const header = { version: 1, targets, tod: L.tod.name, meshes, materials: mats, lights, sky: { w: W, h: H, offset: skyOffset }, zones: zonesInfo, exposure: L.renderer.toneMappingExposure };
  const hj = new TextEncoder().encode(JSON.stringify(header));
  const pad = (4 - ((4 + hj.length) % 4)) % 4;
  const head = new Uint8Array(4 + hj.length + pad);
  new DataView(head.buffer).setUint32(0, hj.length, true);
  head.set(hj, 4);
  const blob = new Blob([head, ...chunks.map((c) => new Uint8Array(c.buffer, c.byteOffset, c.byteLength))]);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'scene.bin';
  document.body.appendChild(a); a.click();
  return { meshes: meshes.length, tris: meshes.reduce((s, m) => s + m.tris, 0), mats: mats.length, points: lights.points.length, glow: lights.glow.length, bytes: blob.size };
}, [zones]);
const d = await dl;
await d.saveAs(out);
console.log(JSON.stringify(info));
await browser.close();
