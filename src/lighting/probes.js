// Per-space environment probes: a cube capture at a representative point of each zone, rendered
// with only the zones visible from there, filtered to PMREM. Two passes approximate one bounce of
// the probe's own lighting. The lobby keeps scene.environment; other zones get their own map.
import * as THREE from 'three';
import { setZoneEnvironment } from '../world/zoneMaterials.js';

export function captureProbe(world, zone, { position, size = 256, passes = 2, intensity = 0.55, asSceneEnv = false } = {}) {
  const { renderer, scene } = world;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const crt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(0.05, 50000, crt);
  cam.position.copy(position);
  scene.add(cam);
  // visibility: the zone, its portal neighbours (through open or arch portals) and the outdoors
  const prev = new Map();
  for (const z of world.zones.values()) prev.set(z, z.group.visible);
  const vis = world.reachableFrom(zone, 2);
  for (const z of world.zones.values()) z.group.visible = z.loaded && (vis.has(z.id) || z.outdoor);
  world.lightsFor(vis, position);
  // hide light-emitting meshes' bloom-only extras? (emissive surfaces stay: they are real sources)
  let envRT = null;
  for (let i = 0; i < passes; i++) {
    const tp = performance.now();
    cam.update(renderer, scene);
    renderer.getContext().finish();
    if (window.__lobby) window.__lobby.timings['probe:' + zone.id + ':pass' + i] = +(performance.now() - tp).toFixed(1);
    const next = pmrem.fromCubemap(crt.texture);
    if (envRT) envRT.dispose();
    envRT = next;
    if (asSceneEnv) { scene.environment = envRT.texture; scene.environmentIntensity = intensity; }
    else setZoneEnvironment(zone, envRT.texture, intensity);
  }
  scene.remove(cam);
  crt.dispose();
  pmrem.dispose();
  for (const [z, v] of prev) z.group.visible = v;
  world._lightKey = '';
  if (zone.probe && zone.probe.envRT) zone.probe.envRT.dispose();
  zone.probe = { ...(zone.probe || {}), envRT, position: position.clone(), intensity };
  return envRT;
}
