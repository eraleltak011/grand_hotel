// Baked global illumination (scripts/bake/*): per-zone lightmap for the large static surfaces and an
// L1 irradiance-probe grid for everything else (mouldings, furniture, fabrics, doors).
//
// The bake holds what the runtime does not draw itself: the bounce light of the sun, the lamps and
// the glow spots, plus the direct and bounce light of the sky through the windows. The runtime keeps
// those three as direct lights. So for GI materials the env probe's *diffuse* term is removed (it was
// the old approximation of the same light) and the window RectArea portals and the hemisphere fill
// are switched off; the env probe stays for glossy reflections only. Nothing is counted twice.
import * as THREE from 'three';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';

const BASE = `${import.meta.env.BASE_URL}bake/`;

export async function loadZoneGI(zoneId, tod) {
  let man;
  try {
    const r = await fetch(`${BASE}${zoneId}/manifest.json`);
    if (!r.ok) return null;
    man = await r.json();
  } catch (e) { return null; }
  if (man.tod && tod && man.tod !== tod) return null; // baked for another time of day
  const dir = `${BASE}${zoneId}/`;
  const [lm, uvBuf, prBuf] = await Promise.all([
    man.lightmap ? new EXRLoader().setDataType(THREE.HalfFloatType).loadAsync(dir + man.lightmap) : null,
    man.meshes.length ? fetch(dir + 'uv.bin').then((r) => r.arrayBuffer()) : null,
    fetch(dir + man.probes.file).then((r) => r.arrayBuffer()),
  ]);
  if (lm) {
    lm.channel = 1;
    lm.colorSpace = THREE.NoColorSpace;
    lm.minFilter = THREE.LinearFilter; lm.magFilter = THREE.LinearFilter;
    lm.generateMipmaps = false;
    lm.needsUpdate = true;
  }
  // probe grid -> 3D texture: x, y, (colour * nz + z); texel = (a, bx, by, bz) of E(n) = a + b.n
  const [nx, ny, nz] = man.probes.dims;
  const src = new Float32Array(prBuf);
  const data = new Uint16Array(nx * ny * nz * 3 * 4);
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const s = (((z * ny + y) * nx + x) * 3) * 4;
    for (let c = 0; c < 3; c++) {
      const d = ((((c * nz + z) * ny + y) * nx) + x) * 4;
      for (let k = 0; k < 4; k++) data[d + k] = THREE.DataUtils.toHalfFloat(src[s + c * 4 + k]);
    }
  }
  const tex = new THREE.Data3DTexture(data, nx, ny, nz * 3);
  tex.format = THREE.RGBAFormat; tex.type = THREE.HalfFloatType;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.wrapR = tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  const o = man.probes.origin, st = man.probes.step;
  return {
    man, lightmap: lm, uv: uvBuf ? new Uint16Array(uvBuf) : null,
    uniforms: {
      uGIProbe: { value: tex },
      uGIOrigin: { value: new THREE.Vector3(o[0], o[1], o[2]) },
      uGIStep: { value: new THREE.Vector3(st[0], st[1], st[2]) },
      uGIDims: { value: new THREE.Vector3(nx, ny, nz) },
    },
  };
}

const keyOf = (o) => {
  const g = o.geometry;
  const triN = (g.index ? g.index.count : g.attributes.position.count) / 3;
  if (!g.boundingBox) g.computeBoundingBox();
  const c = g.boundingBox.clone().applyMatrix4(o.matrixWorld).getCenter(new THREE.Vector3());
  return `${o.name}|${[].concat(o.material).map((m) => m.name || m.type).join('+')}|${triN}|${c.x.toFixed(2)},${c.y.toFixed(2)},${c.z.toFixed(2)}`;
};

/** Shader patch: replaces the diffuse IBL term with the baked irradiance (lightmap or probes). */
function patchGI(m, gi, mode) {
  if (m.userData.gi) return;
  m.userData.gi = mode;
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    Object.assign(sh.uniforms, gi.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGIW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 gw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            gw = instanceMatrix * gw;
          #endif
          vGIW = (modelMatrix * gw).xyz;
        }`);
    const chunk = THREE.ShaderChunk.lights_fragment_maps;
    const diffuseIBL = /#if defined\( USE_ENVMAP \) && defined\( ENVMAP_TYPE_PMREM \)\s*#if defined\( STANDARD \) \|\| defined\( LAMBERT \) \|\| defined\( PHONG \)\s*iblIrradiance \+= getIBLIrradiance\( geometryNormal \);\s*#endif\s*#endif/;
    if (!diffuseIBL.test(chunk)) { console.warn('GI: lights_fragment_maps changed'); return; }
    let code = '';
    if (mode === 'lm') {
      // lightMapIrradiance is already added to irradiance above; feed it to the multi-scatter term too
      code = 'iblIrradiance += lightMapIrradiance;';
    } else {
      code = `{
        vec3 giN = inverseTransformDirection( geometryNormal, viewMatrix );
        vec3 giIrr = giProbeIrradiance( vGIW, giN );
        float giOut = giOutside( vGIW );
        #if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
          vec3 giEnv = getIBLIrradiance( geometryNormal );
        #else
          vec3 giEnv = vec3( 0.0 );
        #endif
        // inside the probe volume: baked irradiance; outside (outer faces of the shell): env probe
        irradiance += mix( giIrr, vec3( 0.0 ), giOut );
        iblIrradiance += mix( giIrr, giEnv, giOut );
      }`;
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGIW;
        uniform highp sampler3D uGIProbe;
        uniform vec3 uGIOrigin, uGIStep, uGIDims;
        vec3 giProbeIrradiance( vec3 p, vec3 n ) {
          vec3 g = ( p - uGIOrigin ) / uGIStep + 0.5;
          g = clamp( g, vec3( 0.5 ), uGIDims - 0.5 );
          vec2 xy = g.xy / uGIDims.xy;
          float zz = 3.0 * uGIDims.z;
          vec4 kr = texture( uGIProbe, vec3( xy, ( g.z ) / zz ) );
          vec4 kg = texture( uGIProbe, vec3( xy, ( g.z + uGIDims.z ) / zz ) );
          vec4 kb = texture( uGIProbe, vec3( xy, ( g.z + 2.0 * uGIDims.z ) / zz ) );
          return max( vec3( kr.x + dot( kr.yzw, n ), kg.x + dot( kg.yzw, n ), kb.x + dot( kb.yzw, n ) ), vec3( 0.0 ) );
        }
        float giOutside( vec3 p ) {
          vec3 lo = uGIOrigin - 0.5 * uGIStep, hi = uGIOrigin + ( uGIDims - 0.5 ) * uGIStep;
          vec3 d = max( lo - p, p - hi );
          return smoothstep( 0.05, 0.35, max( max( d.x, d.y ), d.z ) );
        }`)
      .replace('#include <lights_fragment_maps>', chunk.replace(diffuseIBL, mode === 'lm' ? `#if defined( USE_LIGHTMAP )\n${code}\n#endif` : code));
  };
  m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|gi-' + mode;
  m.needsUpdate = true;
}

function cloneWithHooks(m, suffix) {
  const c = m.clone();
  c.name = (m.name || m.type) + suffix;
  c.onBeforeCompile = m.onBeforeCompile;
  c.customProgramCacheKey = m.customProgramCacheKey;
  c.userData = { ...m.userData };
  delete c.userData.gi;
  return c;
}

/** Split triangles of `geo` (non-indexed) into the listed runs and the rest. */
function splitGeometry(geo, runs) {
  const triN = geo.attributes.position.count / 3;
  const mask = new Uint8Array(triN);
  for (const [s, n] of runs) mask.fill(1, s, s + n);
  const pick = (want) => {
    const out = new THREE.BufferGeometry();
    let cnt = 0;
    for (let t = 0; t < triN; t++) if (mask[t] === want) cnt++;
    if (!cnt) return null;
    for (const [name, a] of Object.entries(geo.attributes)) {
      const isz = a.itemSize, arr = new a.array.constructor(cnt * 3 * isz);
      let w = 0;
      for (let t = 0; t < triN; t++) {
        if (mask[t] !== want) continue;
        for (let c = 0; c < 3; c++) {
          const vi = t * 3 + c;
          for (let k = 0; k < isz; k++) arr[w++] = a.isInterleavedBufferAttribute ? a.getComponent(vi, k) : a.array[vi * isz + k];
        }
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, isz, a.normalized));
    }
    return out;
  };
  return { lm: pick(1), rest: pick(0) };
}

/**
 * Apply a zone's bake: split lightmapped triangles into their own meshes (with uv1), give every
 * material of the zone the GI shader patch. Call after the zone is built, before glow/depth prep.
 */
export function applyZoneGI(zone, gi, extraRoots = []) {
  const byKey = new Map(gi.man.meshes.map((e) => [e.key, e]));
  zone.group.updateMatrixWorld(true);
  const meshes = [];
  zone.group.traverse((o) => { if (o.isMesh && !o.isSkinnedMesh) meshes.push(o); });
  for (const r of extraRoots) r.traverse((o) => { if (o.isMesh) meshes.push(o); });
  // which materials are used by fully lightmapped meshes only (patched in place, keeps their hooks)
  const plan = [];
  const useLM = new Map(), useOther = new Map();
  for (const o of meshes) {
    const e = !Array.isArray(o.material) && byKey.get(keyOf(o));
    const full = e && e.tris === e.srcTris;
    plan.push([o, e]);
    const map = full ? useLM : useOther;
    map.set(o.material, (map.get(o.material) || 0) + 1);
    if (e && !full) useLM.set(o.material, (useLM.get(o.material) || 0) + 1);
  }
  const lmVariant = new Map();
  const lmMat = (m) => {
    let v = lmVariant.get(m);
    if (!v) {
      v = useOther.has(m) ? cloneWithHooks(m, '+lm') : m;
      v.lightMap = gi.lightmap; v.lightMapIntensity = 1;
      patchGI(v, gi, 'lm');
      lmVariant.set(m, v);
    }
    return v;
  };
  let matched = 0, split = 0;
  const uvAll = gi.uv;
  for (const [o, e] of plan) {
    if (!e || !gi.lightmap) continue;
    let geo = o.geometry;
    if (geo.index) geo = geo.toNonIndexed();
    const { lm, rest } = splitGeometry(geo, e.runs);
    if (!lm) continue;
    const uv = new Float32Array(e.tris * 6);
    for (let i = 0; i < e.tris * 6; i++) uv[i] = uvAll[e.uvOffset + i] / 65535;
    lm.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
    lm.computeBoundingBox(); lm.computeBoundingSphere();
    const base = o.material;
    if (!rest) {
      o.geometry = lm;
      o.material = lmMat(base);
    } else {
      rest.computeBoundingBox(); rest.computeBoundingSphere();
      o.geometry = rest;
      const lmMesh = new THREE.Mesh(lm, lmMat(base));
      lmMesh.name = o.name + ':lm';
      lmMesh.castShadow = o.castShadow; lmMesh.receiveShadow = o.receiveShadow;
      lmMesh.customDepthMaterial = o.customDepthMaterial;
      lmMesh.matrixAutoUpdate = o.matrixAutoUpdate;
      lmMesh.position.copy(o.position); lmMesh.quaternion.copy(o.quaternion); lmMesh.scale.copy(o.scale);
      lmMesh.renderOrder = o.renderOrder;
      o.parent.add(lmMesh);
      lmMesh.updateMatrixWorld(true);
      split++;
    }
    matched++;
  }
  // probe patch for everything else (materials owned by this zone)
  const probeMats = new Set();
  zone.group.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !m.userData.gi) probeMats.add(m);
  });
  for (const r of extraRoots) r.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m && m.isMeshStandardMaterial && !m.userData.gi) probeMats.add(m); });
  for (const m of probeMats) patchGI(m, gi, 'probe');
  zone.gi = { ...gi, matched, split, expected: gi.man.meshes.length };
  return zone.gi;
}
