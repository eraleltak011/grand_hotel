// "Lamp glow": cheap diffuse-only light pools from the many small practical lamps (wall sconces,
// aisle pendants, newel globes). Real PointLights cost a full BRDF evaluation for every fragment of
// every material; these only add wrapped-Lambert irradiance within a short radius, and the
// positions live in world space so the planar-reflection and cube-capture passes stay correct.
import * as THREE from 'three';

export function applyGlow(materials, spots, { radius = 5.0 } = {}) {
  if (!spots.length) return;
  const N = spots.length;
  const uniforms = {
    uGlowPos: { value: spots.map((s) => s.pos.clone()) },
    uGlowCol: { value: spots.map((s) => s.color.clone().multiplyScalar(s.intensity)) },
    uGlowR2: { value: radius * radius },
  };
  for (const m of materials) {
    if (!m || m.userData.glow) continue;
    m.userData.glow = true;
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (sh, r) => {
      if (prev) prev.call(m, sh, r);
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGlowW;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          {
            vec4 gp = vec4(transformed, 1.0);
            #ifdef USE_INSTANCING
              gp = instanceMatrix * gp;
            #endif
            vGlowW = (modelMatrix * gp).xyz;
          }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          #define GLOW_N ${N}
          uniform vec3 uGlowPos[GLOW_N];
          uniform vec3 uGlowCol[GLOW_N];
          uniform float uGlowR2;
          varying vec3 vGlowW;`)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          {
            vec3 gN = inverseTransformDirection(normal, viewMatrix);
            for (int i = 0; i < GLOW_N; i++) {
              vec3 L = uGlowPos[i] - vGlowW;
              float d2 = dot(L, L);
              if (d2 > uGlowR2) continue;
              float ndl = dot(gN, L * inversesqrt(d2));
              float wrap = max((ndl + 0.25) / 1.25, 0.0);
              float win = 1.0 - d2 / uGlowR2;
              irradiance += uGlowCol[i] * wrap * win * win / (d2 + 0.08);
            }
          }`);
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|glow' + N;
    m.needsUpdate = true;
  }
}
