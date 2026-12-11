// Cached loading of licensed glTF/GLB models (Poly Haven CC0, Blender-baked furnishings).
// Each call returns a fresh clone of the cached scene (geometry & textures shared).
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
const cache = new Map();

export function modelUrl(id) {
  if (id.endsWith('.glb') || id.endsWith('.gltf')) return import.meta.env.BASE_URL + 'models/' + id;
  return import.meta.env.BASE_URL + `models/${id}/${id}.gltf`;
}

export async function loadModel(id) {
  if (!cache.has(id)) cache.set(id, loader.loadAsync(modelUrl(id)).then((g) => {
    g.scene.traverse((o) => { if (o.isMesh) { o.geometry.userData.shared = true; for (const m of [].concat(o.material)) if (m) m.userData.shared = true; } });
    return g.scene;
  }).catch((e) => { console.warn('model', id, e.message); return null; }));
  const src = await cache.get(id);
  if (!src) return null;
  const o = src.clone(true);
  o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  return o;
}
