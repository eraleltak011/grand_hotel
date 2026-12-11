// Headland terrain: the hotel stands on a plateau (garden level) that ends at a wooded bluff dropping
// ~38 m to a rocky shore. The west coast runs north-south; north of the hotel the shore swings east
// into a cove. Heights come from the signed distance to a shoreline polyline, shaped by a profile and
// broken up with noise. A height texture is exported for the sea shader (shallows & surf).
import * as THREE from 'three';
import { SITE, SEA_LEVEL } from '../world/layout.js';
import { applyHaze } from './haze.js';
import { loadTex } from '../materials.js';

export const GY = -0.3; // garden level (see garden.js)

// shoreline, south -> north (land on the east / right-hand side when walking along it)
const SHORE = [
  [-175, 900], [-168, 520], [-158, 300], [-146, 170], [-152, 60], [-141, -40], [-133, -120],
  [-108, -190], [-62, -248], [8, -300], [95, -338], [190, -352], [300, -340], [395, -300],
  [440, -420], [452, -700], [430, -1000], [470, -1500],
];

// ---- noise -------------------------------------------------------------------------------------
function hash(x, y) { let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x, y, o = 5) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
function ridged(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * (1 - Math.abs(vnoise(x * f, y * f))); f *= 2.1; a *= 0.5; } return s; }

/** signed distance to the shore: > 0 on land */
export function shoreDistance(x, z) {
  let best = Infinity, sign = 1;
  for (let i = 0; i < SHORE.length - 1; i++) {
    const [ax, az] = SHORE[i], [bx, bz] = SHORE[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + dx * t, pz = az + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      // land is to the right of the direction of travel (south -> north = -z)
      const cross = dx * (z - az) - dz * (x - ax);
      sign = cross > 0 ? 1 : -1;
    }
  }
  return best * sign;
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SEA = SEA_LEVEL;

/** inside the cultivated grounds (kept at garden level) */
export function groundsMask(x, z) {
  // the plateau around the buildings: x from the bluff edge to the approach road, z along the wing
  const ex = smooth(SITE.bluffEdgeX - 6, SITE.bluffEdgeX + 4, x) * (1 - smooth(70, 95, x));
  const ez = smooth(-95, -70, z) * (1 - smooth(60, 85, z));
  return ex * ez;
}

export function terrainHeight(x, z) {
  const n1 = fbm(x * 0.011, z * 0.011, 4);
  const d = shoreDistance(x, z) + n1 * 14 + fbm(x * 0.05, z * 0.05, 3) * 3;
  let h;
  if (d < 0) h = SEA - 1.2 - Math.min(30, -d * 0.11) + fbm(x * 0.02, z * 0.02, 3) * 1.5;
  else {
    // beach & rock shelf -> bluff -> rounded top
    const beach = SEA - 1.2 + Math.min(d, 10) * 0.42;
    const bluffT = smooth(9, 52, d);
    const cliff = Math.pow(bluffT, 0.7);
    h = beach + (GY - 0.4 - beach) * cliff;
    // rock ribs on the slope
    h += ridged(x * 0.035, z * 0.035, 4) * 5.5 * bluffT * (1 - bluffT) * 4 * smooth(10, 25, d);
    h += fbm(x * 0.09, z * 0.09, 3) * 0.6 * smooth(4, 20, d);
  }
  // inland: gentle rise towards the eastern hills (Izu's spine) beyond the approach road
  const inland = smooth(60, 420, x) * smooth(20, 160, d);
  h += inland * (55 + 35 * fbm(x * 0.006 + 3, z * 0.006, 4));
  // plateau undulation, then the grounds are held at garden level
  const plateau = GY + Math.sin(x * 0.3) * Math.cos(z * 0.25) * 0.08 - 0.04;
  const g = groundsMask(x, z);
  h = h * (1 - g) + plateau * g;
  return h;
}

/** grid with spacing growing away from the hotel */
function warp(t, span0, span1) { const s = Math.sign(t), a = Math.abs(t); const w = a * (0.18 + 0.82 * a * a); return s > 0 ? w * span1 : -w * span0; }

export function buildTerrain({ hi, envMap, renderer }) {
  const N = hi ? 300 : 170;
  const X0 = -430, X1 = 640, Z0 = -1500, Z1 = 900; // extents
  const cx = -20, cz = -10;
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  const col = new Float32Array((N + 1) * (N + 1) * 4);
  let k = 0;
  for (let j = 0; j <= N; j++) {
    const tz = (j / N) * 2 - 1;
    const z = cz + warp(tz, cz - Z0, Z1 - cz);
    for (let i = 0; i <= N; i++) {
      const tx = (i / N) * 2 - 1;
      const x = cx + warp(tx, cx - X0, X1 - cx);
      const y = terrainHeight(x, z);
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      // macro tint: r = dry-grass amount, g = forest floor (under pines), b = grounds (moss lawn), a = variation
      const d = shoreDistance(x, z);
      const forest = smooth(14, 26, d) * (1 - groundsMask(x, z)) * (0.6 + 0.4 * smooth(-0.2, 0.3, fbm(x * 0.02 + 7, z * 0.02, 3)));
      col[k * 4] = 0.5 + 0.5 * fbm(x * 0.013 + 11, z * 0.013, 3);
      col[k * 4 + 1] = forest;
      col[k * 4 + 2] = groundsMask(x, z);
      col[k * 4 + 3] = 0.5 + 0.5 * fbm(x * 0.07, z * 0.07, 3);
      k++;
    }
  }
  const idx = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMap, envMapIntensity: 1 });
  mat.userData.noGlow = true; mat.userData.keepEnv = true;
  const base = import.meta.env.BASE_URL + 'tex/';
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const T = {
    uGrassD: loadTex(base + 'leafy_grass_diff.jpg', true, aniso), uGrassN: loadTex(base + 'leafy_grass_nor.jpg', false, aniso),
    uRockD: loadTex(base + 'rock_face_diff.jpg', true, aniso), uRockN: loadTex(base + 'rock_face_nor.jpg', false, aniso),
    uSandD: loadTex(base + 'coast_sand_rocks_02_diff.jpg', true, aniso), uSandN: loadTex(base + 'coast_sand_rocks_02_nor.jpg', false, aniso),
  };
  const uniforms = { uSea: { value: SEA } };
  for (const [kk, p] of Object.entries(T)) { uniforms[kk] = { value: null }; p.then((t) => { uniforms[kk].value = t; }); }
  mat.vertexColors = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW;\nvarying vec3 vTN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTW = (modelMatrix * vec4(transformed,1.0)).xyz;\nvTN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTW; varying vec3 vTN;
        uniform sampler2D uGrassD, uGrassN, uRockD, uRockN, uSandD, uSandN;
        uniform float uSea;
        vec3 tW; vec3 tNw; float tRough;
        // two-scale sampling to hide tiling at distance
        vec4 dual(sampler2D t, vec2 uv, float far) { return mix(texture2D(t, uv), texture2D(t, uv * 0.137 + 0.31), far); }
        vec3 udn(vec3 tn, vec3 n, int ax) {
          if (ax == 1) return normalize(vec3(tn.x + n.x, n.y, tn.y + n.z));
          if (ax == 0) return normalize(vec3(n.x, tn.y + n.y, tn.x + n.z));
          return normalize(vec3(tn.x + n.x, tn.y + n.y, n.z));
        }`)
      .replace('#include <color_fragment>', `
        {
          vec3 n = normalize(vTN);
          float dist = length(vTW - cameraPosition);
          float far = smoothstep(25.0, 140.0, dist);
          float slope = 1.0 - n.y;
          float vary = vColor.a;
          float wRock = smoothstep(0.22, 0.42, slope + (vary - 0.5) * 0.18);
          float wSand = 1.0 - smoothstep(uSea + 1.8, uSea + 4.5, vTW.y + (vary - 0.5) * 1.5);
          wRock *= 1.0 - wSand * 0.6;
          float wGrass = max(0.0, 1.0 - wRock - wSand);
          // grass / sand: top projection; rock: triplanar
          vec2 uvT = vTW.xz / 3.2;
          vec4 gD = dual(uGrassD, uvT, far), sD = dual(uSandD, vTW.xz / 4.0, far);
          vec3 bw = pow(abs(n), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
          vec4 rX = dual(uRockD, vTW.zy / 6.0, far), rY = dual(uRockD, vTW.xz / 6.0, far), rZ = dual(uRockD, vTW.xy / 6.0, far);
          vec4 rD = rX * bw.x + rY * bw.y + rZ * bw.z;
          // macro tint: dry grass patches, darker forest floor, mossy garden lawn
          vec3 grass = gD.rgb * mix(vec3(0.72, 0.86, 0.6), vec3(1.05, 0.95, 0.62), vColor.r * 0.5);
          grass = mix(grass, gD.rgb * vec3(0.55, 0.62, 0.45), vColor.g * 0.75);
          grass = mix(grass, gD.rgb * vec3(0.62, 0.85, 0.5), vColor.b * 0.6);
          grass *= 0.78 + 0.44 * vary;
          vec3 albedo = grass * wGrass + rD.rgb * vec3(0.92, 0.9, 0.86) * wRock + sD.rgb * wSand;
          // wet band at the waterline
          albedo *= mix(1.0, 0.55, 1.0 - smoothstep(uSea - 0.2, uSea + 1.2, vTW.y));
          diffuseColor.rgb *= albedo;
          tRough = mix(0.95, 0.88, wRock) * mix(1.0, 0.5, 1.0 - smoothstep(uSea - 0.2, uSea + 1.0, vTW.y));
          // normals (UDN-blended, world space)
          vec3 gn = dual(uGrassN, uvT, far).xyz * 2.0 - 1.0;
          vec3 sn = dual(uSandN, vTW.xz / 4.0, far).xyz * 2.0 - 1.0;
          vec3 nx = udn(dual(uRockN, vTW.zy / 6.0, far).xyz * 2.0 - 1.0, n, 0);
          vec3 ny = udn(dual(uRockN, vTW.xz / 6.0, far).xyz * 2.0 - 1.0, n, 1);
          vec3 nz = udn(dual(uRockN, vTW.xy / 6.0, far).xyz * 2.0 - 1.0, n, 2);
          vec3 nRock = normalize(nx * bw.x + ny * bw.y + nz * bw.z);
          tNw = normalize(udn(gn * vec3(1.0, -1.0, 1.0), n, 1) * wGrass + nRock * wRock + udn(sn * vec3(1.0, -1.0, 1.0), n, 1) * wSand);
          tNw = normalize(mix(n, tNw, 1.0 - far * 0.5));
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tNw, 0.0)).xyz);');
  };
  mat.customProgramCacheKey = () => 'terrain';
  applyHaze(mat);
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, heightTexture: heightTexture() };
}

/** heights around the shore for the sea shader: covers the near terrain at ~2 m / texel */
export const HEIGHT_TEX = { x0: -430, x1: 640, z0: -1500, z1: 900, w: 320, h: 720 };
function heightTexture() {
  const { x0, x1, z0, z1, w, h } = HEIGHT_TEX;
  const data = new Uint16Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = x0 + (i + 0.5) / w * (x1 - x0), z = z0 + (j + 0.5) / h * (z1 - z0);
    // only the band near the waterline matters; far inland/offshore is clamped
    data[j * w + i] = THREE.DataUtils.toHalfFloat(terrainHeight(x, z));
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
