// Per-zone material variants. Zones other than the lobby get lazily cloned materials so that they can
// carry their own environment probe / lightmap uniforms without touching the shared library.
// Textures are shared (not cloned); only the small material objects are duplicated.

export function zoneMaterials(M, zone, prefix = '') {
  const cache = zone.materials || new Map();
  zone.materials = cache;
  return new Proxy(M, {
    get(target, key) {
      const m = target[key];
      if (!m || !m.isMaterial) return m;
      let c = cache.get(prefix + String(key));
      if (!c) {
        c = m.clone();
        c.name = (m.name || String(key)) + '@' + zone.id;
        c.userData = { ...m.userData, zoneOwned: true, base: key };
        cache.set(prefix + String(key), c);
      }
      return c;
    },
  });
}

/** Assign an environment (PMREM texture) to every material used inside the zone group. */
export function setZoneEnvironment(zone, tex, intensity) {
  zone.group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (!m || !('envMap' in m)) continue;
      if (m.userData.keepEnv) continue;
      const changed = !m.envMap !== !tex;
      m.envMap = tex;
      m.envMapIntensity = intensity;
      if (changed) m.needsUpdate = true;
    }
  });
}
