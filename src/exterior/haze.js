// Aerial perspective for outdoor materials: optical depth along the view ray through an atmosphere
// whose density falls off exponentially with height above the sea; in-scattered colour is the sky's
// own radiance at the horizon in that azimuth (sampled from the sky PMREM), so distant land and sea
// dissolve into exactly the sky colour behind them. Needs material.envMap = sky PMREM.
export const HAZE = {
  uHazeDensity: { value: 1 / 7500 },  // extinction at sea level (1/m): ~22 km visual range
  uHazeH: { value: 900 },             // scale height (m)
  uSeaLevel: { value: -38 },
  uHazeTint: { value: 1.0 },
};

export function applyHaze(material, { chain = true } = {}) {
  if (material.userData.haze) return material;
  material.userData.haze = true;
  const prev = chain ? material.onBeforeCompile : null;
  const prevKey = material.customProgramCacheKey;
  material.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(material, sh, r);
    Object.assign(sh.uniforms, HAZE);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHazeW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 hp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            hp = instanceMatrix * hp;
          #endif
          vHazeW = (modelMatrix * hp).xyz;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHazeW;
        uniform float uHazeDensity, uHazeH, uSeaLevel, uHazeTint;`)
      .replace('#include <opaque_fragment>', `
        #ifdef ENVMAP_TYPE_CUBE_UV
        {
          vec3 hv = vHazeW - cameraPosition;
          float hd = length(hv);
          vec3 hdir = hv / max(hd, 1e-3);
          float h0 = max(cameraPosition.y - uSeaLevel, 0.0), h1 = max(vHazeW.y - uSeaLevel, 0.0);
          float dh = h1 - h0;
          float avg = abs(dh) > 1.0 ? (exp(-h0 / uHazeH) - exp(-h1 / uHazeH)) * uHazeH / dh : exp(-h0 / uHazeH);
          float fogK = 1.0 - exp(-uHazeDensity * hd * avg);
          vec3 hz = normalize(vec3(hdir.x, max(hdir.y, 0.0) * 0.5 + 0.015, hdir.z));
          vec3 hazeCol = textureCubeUV(envMap, envMapRotation * hz, 0.18).rgb * envMapIntensity * uHazeTint;
          outgoingLight = mix(outgoingLight, hazeCol, fogK);
        }
        #endif
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => (prevKey ? prevKey.call(material) : '') + '|haze';
  material.needsUpdate = true;
  return material;
}
