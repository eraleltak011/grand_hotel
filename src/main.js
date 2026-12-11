import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { createMaterials } from './materials.js';
import { Architecture } from './architecture.js';
import { buildStair } from './stair.js';
import { buildFixtures } from './fixtures.js';
import { buildFurniture } from './furniture.js';
import { buildDesk } from './desk.js';
import { buildDecor } from './decor.js';
import { buildGarden } from './garden.js';
import { createLights, bakeEnvironment } from './lighting.js';
import { createComposer } from './postfx.js';
import { CameraRig } from './controls.js';
import { applyGlow } from './glow.js';
import { FloorReflection } from './reflection.js';

const params = new URLSearchParams(location.search);
const quality = params.get('q') === 'low' ? 'low' : 'high';
const hi = quality === 'high';
const msg = (t) => { const e = document.getElementById('loadmsg'); if (e) e.textContent = t; };

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
const basePR = Math.min(devicePixelRatio, hi ? 2 : 1.25);
renderer.setPixelRatio(params.has('pr') ? parseFloat(params.get('pr')) : (hi ? Math.min(basePR, 1.5) : Math.min(basePR, 1)));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // static scene: update on demand
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.05, 400);

const stats = { t0: performance.now(), frames: 0, fps: 0, ms: 0 };
window.__lobby = { scene, renderer, camera, stats, ready: false, quality };

async function init() {
  msg('textures');
  const { M } = await createMaterials(renderer, quality);
  window.__lobby.M = M;
  msg('architecture');
  const arch = new Architecture(M, quality);
  arch.build(scene);
  const ctx = { scene, M, arch, quality, hi, lights: null, renderer };
  ctx.lights = createLights(scene, quality, arch);
  msg('staircase');
  buildStair(ctx);
  msg('furniture');
  buildFurniture(ctx);
  buildDesk(ctx);
  buildDecor(ctx);
  msg('lights');
  buildFixtures(ctx);
  msg('garden');
  buildGarden(ctx);
  // floor (own mesh for planar reflection)
  const floor = new THREE.Mesh(arch.floorGeo, M.floorMarble);
  floor.receiveShadow = true;
  floor.name = 'floor';
  scene.add(floor);
  let reflection = null;
  if (hi) reflection = new FloorReflection(renderer, scene, floor, M.floorMarble);
  window.__lobby.reflection = reflection;
  // small practical lamps -> diffuse light pools (see glow.js)
  const glowMats = new Set();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && m.metalness < 0.5 && !m.transparent) glowMats.add(m);
  });
  applyGlow([...glowMats], ctx.glow || []);

  // sky / garden backdrop
  msg('sky');
  const hdr = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}hdri/autumn_forest_04_2k.hdr`);
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.background = hdr;
  scene.backgroundIntensity = 0.55;
  scene.backgroundRotation.set(0, 2.2, 0);

  // shadows once, then bake environment from the lobby centre
  scene.traverse((o) => {
    if (o.isMesh && o.material && o.material.userData && o.material.userData.depth) o.customDepthMaterial = o.material.userData.depth;
    if (o.isMesh && o.material && o.material.userData && o.material.userData.castShadow === false) o.castShadow = false;
  });
  renderer.shadowMap.needsUpdate = true;
  msg('light bake');
  bakeEnvironment(renderer, scene, { position: new THREE.Vector3(0, 2.6, 3), size: hi ? 256 : 128, passes: 2, intensity: 0.55 });
  renderer.shadowMap.needsUpdate = true;

  const rig = new CameraRig(camera, renderer.domElement, arch);
  const post = createComposer(renderer, scene, camera, quality);
  window.__lobby.rig = rig;
  window.__lobby.post = post;
  window.__lobby.setView = (n) => { rig.setMode('ref'); rig.setView(n); };
  rig.setMode(params.get('mode') || 'ref');
  if (params.get('view')) rig.setView(params.get('view'));

  // UI
  const ui = document.getElementById('ui');
  const hint = document.getElementById('hint');
  const isTouch = matchMedia('(pointer: coarse)').matches;
  if (isTouch) ui.classList.add('touch');
  const hints = {
    ref: '',
    orbit: isTouch ? '一本指で回転・二本指で拡大' : 'ドラッグで回転 ・ ホイールで拡大 ・ 右ドラッグで移動',
    walk: isTouch ? '左側で移動 ・ 右側で見回す' : 'クリックで視点操作 ・ WASD で移動 ・ Shift で早足 ・ Esc で解除',
  };
  const setMode = (m) => {
    rig.setMode(m);
    ui.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    hint.textContent = hints[m]; hint.style.opacity = 1;
    clearTimeout(setMode.t); setMode.t = setTimeout(() => (hint.style.opacity = 0), 5000);
  };
  ui.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  const qb = document.getElementById('q');
  qb.textContent = hi ? '高品質' : '軽量';
  qb.addEventListener('click', () => { params.set('q', hi ? 'low' : 'high'); location.search = params.toString(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Digit1') setMode('ref');
    if (e.code === 'Digit2') setMode('orbit');
    if (e.code === 'Digit3') setMode('walk');
    if (e.code === 'KeyP') { const s = document.getElementById('stats'); s.style.display = s.style.display === 'block' ? 'none' : 'block'; }
  });
  const stick = document.getElementById('stick');

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    rig.setFov(rig.baseFov || camera.fov);
    renderer.setSize(innerWidth, innerHeight);
    post.setSize(innerWidth, innerHeight);
    if (reflection) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); reflection.setSize(s.x, s.y); }
  });

  const clock = new THREE.Clock();
  let frame = 0;
  const statsEl = document.getElementById('stats');
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const t0 = performance.now();
    rig.update(dt);
    if (rig.touch.move) { stick.style.display = 'block'; stick.style.left = rig.touch.move.x0 + 'px'; stick.style.top = rig.touch.move.y0 + 'px'; } else stick.style.display = 'none';
    if (reflection && reflection.enabled !== false) reflection.update(camera);
    post.grade.uniforms.uTime.value = (frame % 1000) * 0.37;
    post.composer.render(dt);
    frame++;
    stats.frames++;
    const now = performance.now();
    stats.ms = stats.ms * 0.95 + (now - t0) * 0.05;
    if (now - stats.t0 > 1000) {
      stats.fps = (stats.frames * 1000) / (now - stats.t0); stats.frames = 0; stats.t0 = now;
      const info = renderer.info;
      statsEl.textContent = `${stats.fps.toFixed(0)} fps  ${quality}\ncalls ${info.render.calls}  tris ${(info.render.triangles / 1e6).toFixed(2)}M\ngeo ${info.memory.geometries}  tex ${info.memory.textures}`;
    }
    if (frame === 3) {
      window.__lobby.ready = true;
      const l = document.getElementById('loading');
      l.style.opacity = 0; setTimeout(() => l.remove(), 1300);
      if (!params.has('shot')) setMode(rig.mode);
    }
  });
}

init().catch((e) => { console.error(e); msg('error: ' + e.message); window.__lobby.error = String(e.stack || e); });
