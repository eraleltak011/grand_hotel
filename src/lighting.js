// Lighting: low western sun through the garden windows, sky portals, practical lights,
// and a baked interior environment (cube capture -> PMREM) for indirect light & reflections.
import * as THREE from 'three';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { D } from './dims.js';

export const SUN_DIR = new THREE.Vector3(-1.0, 0.37, 0.36).normalize(); // towards the sun

export function createLights(scene, quality, arch) {
  const hi = quality === 'high';
  const lights = { practical: [] };
  // --- sun ---
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.78, 0.55), 9.5);
  const target = new THREE.Object3D();
  target.position.set(-2, 0, 0);
  scene.add(target);
  sun.target = target;
  sun.position.copy(target.position).addScaledVector(SUN_DIR, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(hi ? 4096 : 2048, hi ? 4096 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -22; sc.right = 22; sc.top = 20; sc.bottom = -20; sc.near = 5; sc.far = 90;
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = hi ? 2.5 : 1.5;
  scene.add(sun);
  lights.sun = sun;

  // --- sky portals: soft area light at each garden window (no shadows) ---
  RectAreaLightUniformsLib.init();
  // RectAreaLights are evaluated (LTC) for every fragment, so a few large portals are much cheaper
  // than one per window bay. Intensity is scaled by glazed area / portal area to keep the same flux.
  const portals = [];
  let glazed = 0;
  for (const [z0, z1] of D.bays) glazed += Math.abs(z0 - z1) - 1.9;
  const span = D.zF - D.zB;
  const k = glazed / span;
  const segs = hi ? [[D.zF - 0.6, -1.0], [-1.0, D.zB + 0.6]] : [[D.zF - 0.6, D.zB + 0.6]];
  for (const [z0, z1] of segs) {
    const zc = (z0 + z1) / 2, w = Math.abs(z0 - z1);
    const ra = new THREE.RectAreaLight(new THREE.Color(0.82, 0.86, 0.95), 2.0 * k, w, 9.6);
    ra.position.set(D.xL + 0.05, 5.4, zc);
    ra.lookAt(D.xL + 5, 5.4, zc);
    scene.add(ra);
    portals.push(ra);
  }
  lights.portals = portals;

  // very low hemispheric fill so nothing is pure black before the env bake
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.9, 0.85, 0.75), new THREE.Color(0.35, 0.18, 0.12), 0.15);
  scene.add(hemi);
  lights.hemi = hemi;
  return lights;
}

/** Point light helper for practicals. */
export function practical(scene, lights, pos, intensity, { color = new THREE.Color(1.0, 0.72, 0.45), distance = 0, shadow = false, mapSize = 512, decay = 2, priority = 1 } = {}) {
  // Zone-managed lights: register a candidate; the World assigns pooled PointLights to the most
  // important candidates of the visible zones (light count stays constant -> no shader recompiles).
  if (lights && lights.candidates) {
    const c = { pos: pos.clone(), intensity, color: color.clone(), distance, shadow, mapSize, priority: shadow ? 4 : priority };
    lights.candidates.push(c);
    return { position: c.pos, candidate: c, shadow: null };
  }
  const l = new THREE.PointLight(color, intensity, distance, decay);
  l.position.copy(pos);
  if (shadow) {
    l.castShadow = true;
    l.shadow.mapSize.set(mapSize, mapSize);
    l.shadow.bias = -0.002;
    l.shadow.normalBias = 0.03;
    l.shadow.radius = 4;
    l.shadow.camera.near = 0.3;
    l.shadow.camera.far = 30;
  }
  scene.add(l);
  lights.practical.push(l);
  return l;
}

/** Bake an interior environment map from a cube capture (2 passes approximate a bounce). */
export function bakeEnvironment(renderer, scene, { position = new THREE.Vector3(0, 3.2, 2), size = 256, passes = 2, intensity = 1 } = {}) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const crt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.05, 200, crt);
  cam.position.copy(position);
  scene.add(cam);
  let envRT = null;
  for (let i = 0; i < passes; i++) {
    cam.update(renderer, scene);
    const next = pmrem.fromCubemap(crt.texture);
    if (envRT) envRT.dispose();
    envRT = next;
    scene.environment = envRT.texture;
    scene.environmentIntensity = intensity;
  }
  scene.remove(cam);
  pmrem.dispose();
  return { envRT, cubeRT: crt };
}
