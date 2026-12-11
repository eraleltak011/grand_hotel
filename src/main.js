// Entry point: renderer, World (zones, portals, doors, light pool), camera rig, post-processing, UI.
import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { createMaterials } from './materials.js';
import { createLights } from './lighting.js';
import { createComposer } from './postfx.js';
import { CameraRig } from './controls.js';
import { applyGlow } from './glow.js';
import { World } from './world/World.js';
import { ZONES, PORTALS } from './world/layout.js';
import { LobbyZone } from './zones/lobby.js';
import { ExteriorZone } from './zones/exterior.js';
import { captureProbe } from './lighting/probes.js';
import { loadZoneGI, applyZoneGI } from './lighting/gi.js';
import { TimeOfDay } from './world/timeofday.js';

const params = new URLSearchParams(location.search);
const quality = params.get('q') === 'low' ? 'low' : 'high';
const hi = quality === 'high';
const useGI = !params.has('nogi');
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
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.05, 50000);

const stats = { t0: performance.now(), frames: 0, fps: 0, ms: 0 };
const L = (window.__lobby = { scene, renderer, camera, stats, ready: false, quality, timings: {}, THREE });

// zone classes by id; zones without a class are reserved areas (plans only)
const ZONE_CLASSES = { lobby: LobbyZone, terrace: ExteriorZone };
const lazy = {
  corridor2f: () => import('./zones/corridor.js').then((m) => m.CorridorZone).catch(() => null),
  room201: () => import('./zones/guestroom.js').then((m) => m.GuestRoomZone).catch(() => null),
};

/** Prepare a freshly loaded zone: depth materials, shadow flags, glow pool. */
function prepareZone(world, z) {
  const mats = new Set();
  const visit = (o) => {
    if (!o.isMesh || !o.material) return;
    const ud = o.material.userData || {};
    if (ud.depth) o.customDepthMaterial = ud.depth;
    if (ud.castShadow === false) o.castShadow = false;
    for (const m of [].concat(o.material)) if (m.isMeshStandardMaterial && m.metalness < 0.5 && !m.transparent && !m.userData.noGlow) mats.add(m);
  };
  z.group.traverse(visit);
  for (const d of z.doors || []) d.object.traverse(visit);
  applyGlow([...mats], world.glowUniforms);
  renderer.shadowMap.needsUpdate = true;
}

async function init() {
  const T = (k, t0) => (L.timings[k] = +(performance.now() - t0).toFixed(1));
  let t0 = performance.now();
  msg('textures');
  const { M } = await createMaterials(renderer, quality);
  L.M = M;
  T('materials', t0);

  const lights = createLights(scene, quality);
  const world = new World({ renderer, scene, quality, sun: lights.sun });
  const tod = new TimeOfDay(params.get('tod') || 'afternoon');
  world.ctx = { M, quality, hi, renderer, scene, lights, tod };
  L.tod = tod;
  world.ctxHooks = [(z) => prepareZone(world, z)];
  L.world = world;
  L.lights = lights;

  for (const def of ZONES) {
    if (def.status !== 'built') continue;
    let C = ZONE_CLASSES[def.id];
    if (!C && lazy[def.id]) C = await lazy[def.id]();
    if (C) world.addZone(new C(def));
  }
  for (const p of PORTALS) if (!p.reserved && world.zones.has(p.a) && world.zones.has(p.b)) world.addPortal(p);

  msg('lobby');
  t0 = performance.now();
  await world.zones.get('lobby').load(world.ctx);
  // baked GI replaces the window portals and the hemisphere fill (see lighting/gi.js)
  const withGI = async (z, roots = []) => {
    if (!useGI) return null;
    const t1 = performance.now();
    const gi = await loadZoneGI(z.id, tod.name);
    if (!gi) return null;
    const r = applyZoneGI(z, gi, roots);
    L.timings['gi:' + z.id] = +(performance.now() - t1).toFixed(1);
    (L.gi = L.gi || {})[z.id] = { matched: r.matched, expected: r.expected, split: r.split };
    if (r.matched < r.expected) console.warn(`GI ${z.id}: ${r.matched}/${r.expected} lightmapped meshes matched`);
    for (const p of lights.portals) p.visible = false;
    lights.hemi.visible = false;
    return r;
  };
  await withGI(world.zones.get('lobby'));
  prepareZone(world, world.zones.get('lobby'));
  T('lobby', t0);
  msg('exterior');
  t0 = performance.now();
  for (const z of world.outdoor) { await z.load(world.ctx); prepareZone(world, z); }
  T('exterior', t0);
  L.reflection = world.zones.get('lobby').reflection || null;

  // sky
  msg('sky');
  if (!world.outdoor.some((z) => z.providesSky)) {
    const hdr = await new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}hdri/autumn_forest_04_2k.hdr`);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.background = hdr;
    scene.backgroundIntensity = 0.55;
    scene.backgroundRotation.set(0, 2.2, 0);
  }

  // environment probe of the lobby (scene.environment)
  msg('light bake');
  t0 = performance.now();
  renderer.shadowMap.needsUpdate = true;
  world.updateVisibility(camera);
  // with baked GI the probe only supplies glossy reflections: its captured radiance is used as is
  captureProbe(world, world.zones.get('lobby'), { position: new THREE.Vector3(0, 2.6, 3), size: hi ? 256 : 128, passes: 2, intensity: world.zones.get('lobby').gi ? 1.0 : 0.55, asSceneEnv: true });
  renderer.shadowMap.needsUpdate = true;
  T('probe:lobby', t0);

  const loadZone = async (z) => {
    await z.load(world.ctx);
    for (const d of z.pendingDoors || []) world.addDoor(d.door, d.zone || z.id);
    z.pendingDoors = [];
    await withGI(z, (z.doors || []).map((d) => d.object));
    prepareZone(world, z);
    if (z.probePoint) captureProbe(world, z, { position: z.probePoint, size: hi ? 256 : 128, passes: 2, intensity: z.gi ? 1.0 : (z.probeIntensity || 0.55) });
  };
  // the other zones load after the first frame so the lobby appears quickly
  const loadRest = async () => {
    for (const z of world.zones.values()) {
      if (z.loaded) continue;
      const t1 = performance.now();
      await loadZone(z);
      L.timings['zone:' + z.id] = +(performance.now() - t1).toFixed(1);
    }
    renderer.shadowMap.needsUpdate = true;
  };

  const rig = new CameraRig(camera, renderer.domElement, world);
  const post = createComposer(renderer, scene, camera, quality, { aa: params.get('aa') || 'smaa' });
  // resolution scale (dynamic resolution below); the canvas keeps its CSS size
  L.setPR = (pr) => {
    renderer.setPixelRatio(pr);
    post.composer.setPixelRatio(pr);
    if (L.reflection) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); L.reflection.setSize(s.x, s.y); }
  };
  // Dynamic resolution: keep >= 30 fps by scaling the render resolution (not the effects).
  // Frame time from rAF deltas, averaged over 1 s; down when slower than ~29 fps, up when the
  // display rate (60 Hz) is reached with headroom. Off in shot/measurement mode or with ?drs=0.
  const drs = { on: !params.has('shot') && !params.has('pr') && params.get('drs') !== '0', max: renderer.getPixelRatio(), pr: renderer.getPixelRatio(), acc: 0, n: 0, t: 0 };
  drs.min = Math.max(0.5, drs.max * 0.5);
  L.drs = drs;
  L.rig = rig;
  L.post = post;
  L.setView = (n) => { rig.setMode('ref'); rig.setView(n); };
  L.teleport = (pos, target, fov) => { rig.setMode('ref'); rig.place(pos, target, fov); world.updateVisibility(camera); };
  L.renderFrame = () => { world.update(0, camera); world.zones.get('lobby').updateReflection(camera); post.composer.render(0); };
  L.measureZoneSwitch = async (id = 'room201') => {
    const z = world.zones.get(id);
    if (!z) return null;
    if (z.loaded) world._unloadZone(z);
    const t1 = performance.now();
    await loadZone(z);
    const ms = performance.now() - t1;
    return { zone: id, loadMs: +ms.toFixed(1), buildMs: +z.loadTimeMs.toFixed(1) };
  };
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
    walk: isTouch ? '左側で移動 ・ 右側で見回す ・ ドアをタップで開閉' : 'クリックで視点操作 ・ WASD で移動 ・ Shift で早足 ・ E でドア開閉 ・ Esc で解除',
  };
  const setMode = (m) => {
    rig.setMode(m);
    ui.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    hint.textContent = hints[m]; hint.style.opacity = 1;
    clearTimeout(setMode.t); setMode.t = setTimeout(() => (hint.style.opacity = 0), 5000);
  };
  L.setMode = setMode;
  ui.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  const qb = document.getElementById('q');
  qb.textContent = hi ? '高品質' : '軽量';
  qb.addEventListener('click', () => { params.set('q', hi ? 'low' : 'high'); location.search = params.toString(); });
  const tryDoor = () => {
    const d = world.pickDoor(camera);
    if (d) d.toggle();
    return d;
  };
  L.tryDoor = tryDoor;
  addEventListener('keydown', (e) => {
    if (e.code === 'Digit1') setMode('ref');
    if (e.code === 'Digit2') setMode('orbit');
    if (e.code === 'Digit3') setMode('walk');
    if (e.code === 'KeyE' || e.code === 'Enter') tryDoor();
    if (e.code === 'KeyP') { const s = document.getElementById('stats'); s.style.display = s.style.display === 'block' ? 'none' : 'block'; }
  });
  rig.onTap = () => tryDoor();
  const stick = document.getElementById('stick');
  const doorHint = document.getElementById('doorhint');

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    rig.setFov(rig.baseFov || camera.fov);
    renderer.setSize(innerWidth, innerHeight);
    post.setSize(innerWidth, innerHeight);
    if (L.reflection) { const s = renderer.getDrawingBufferSize(new THREE.Vector2()); L.reflection.setSize(s.x, s.y); }
  });

  const clock = new THREE.Clock();
  let frame = 0;
  const statsEl = document.getElementById('stats');
  const lobby = world.zones.get('lobby');
  renderer.setAnimationLoop(() => {
    const rawDt = clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    if (drs.on && L.ready && rawDt < 0.25) {
      drs.acc += rawDt; drs.n++;
      const now = performance.now();
      if (now - drs.t > 1000 && drs.n > 10) {
        const ft = (drs.acc / drs.n) * 1000;
        let p = drs.pr;
        if (ft > 34.5) p = Math.max(drs.min, p * Math.max(0.8, Math.sqrt(31 / ft)));
        else if (ft < 20) p = Math.min(drs.max, p * 1.1);
        p = Math.round(p * 20) / 20;
        if (p !== drs.pr) { drs.pr = p; L.setPR(p); }
        drs.ft = ft; drs.acc = 0; drs.n = 0; drs.t = now;
      }
    }
    const t1 = performance.now();
    rig.update(dt);
    world.update(dt, camera);
    for (const z of world.outdoor) if (z.tick) z.tick(dt, camera);
    if (rig.touch.move) { stick.style.display = 'block'; stick.style.left = rig.touch.move.x0 + 'px'; stick.style.top = rig.touch.move.y0 + 'px'; } else stick.style.display = 'none';
    if (doorHint && (frame & 7) === 0) {
      const d = rig.mode === 'walk' ? world.pickDoor(camera) : null;
      doorHint.style.opacity = d ? 1 : 0;
      if (d) doorHint.textContent = d.locked ? '施錠されています' : (isTouch ? 'タップで' : 'E で') + (d.target > 0.5 ? '閉める' : '開ける');
    }
    lobby.updateReflection(camera);
    post.grade.uniforms.uTime.value = (frame % 1000) * 0.37;
    post.composer.render(dt);
    frame++;
    stats.frames++;
    const now = performance.now();
    stats.ms = stats.ms * 0.95 + (now - t1) * 0.05;
    if (now - stats.t0 > 1000) {
      stats.fps = (stats.frames * 1000) / (now - stats.t0); stats.frames = 0; stats.t0 = now;
      const info = renderer.info;
      statsEl.textContent = `${stats.fps.toFixed(0)} fps  ${quality}  res x${renderer.getPixelRatio().toFixed(2)}${drs.on ? ' (auto)' : ''}\ncalls ${info.render.calls}  tris ${(info.render.triangles / 1e6).toFixed(2)}M\ngeo ${info.memory.geometries}  tex ${info.memory.textures}\nzone ${world.current ? world.current.id : '-'}  vis ${[...world.visibleSet].join(',')}`;
    }
    if (frame === 3) {
      L.timings.firstFrame = +(performance.now() - L.t0).toFixed(1);
      const l = document.getElementById('loading');
      l.style.opacity = 0; setTimeout(() => l.remove(), 1300);
      if (!params.has('shot')) setMode(rig.mode);
      loadRest().then(() => { L.ready = true; L.timings.allZones = +(performance.now() - L.t0).toFixed(1); }).catch((e) => { console.error(e); L.error = String(e.stack || e); });
    }
  });
}

L.t0 = performance.now();
init().catch((e) => { console.error(e); msg('error: ' + e.message); L.error = String(e.stack || e); });
