// The sea: a polar grid out past the true horizon (earth curvature applied), shaded with the standard
// physical BRDF (water IOR 1.333 -> Fresnel, GGX sun glint, sky reflections from the sky PMREM).
// Waves are a sum of directional components from 60 m swell to 8 cm ripples. Components smaller than
// a pixel are faded out and their slope variance is folded into the roughness, so the surface goes
// from crisp ripples near the shore to a widening glitter path towards the horizon without aliasing.
// Shallows over the rock shelf, surf at the waterline and haze are added on top.
import * as THREE from 'three';
import { SEA_LEVEL } from '../world/layout.js';
import { HEIGHT_TEX } from './terrain.js';
import { applyHaze } from './haze.js';

const NW = 20;

function waveSet() {
  // wind ~4 m/s from the west-south-west: waves travel towards the shore (east-north-east)
  const base = Math.atan2(-0.32, 0.95);
  const out = [];
  let r = 7;
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < NW; i++) {
    const t = i / (NW - 1);
    const lambda = 60 * Math.pow(0.08 / 60, t);          // 60 m .. 8 cm
    // a*k: long waves are gentle, the short wind waves carry most of the slope (Cox-Munk ~ 4 m/s)
    const steep = THREE.MathUtils.lerp(0.012, 0.055, Math.pow(t, 0.7));
    const spread = THREE.MathUtils.lerp(0.5, 1.3, t);
    const a = base + (rnd() * 2 - 1) * spread;
    const amp = steep / (2 * Math.PI / lambda);
    out.push(new THREE.Vector4(Math.cos(a), Math.sin(a), lambda, amp));
  }
  return out;
}

export function buildSea({ hi, envMap, heightTexture }) {
  // polar grid: rings with exponential spacing
  const rings = hi ? 110 : 64, segs = hi ? 300 : 160;
  const r0 = 40, r1 = 34000;
  const cx = -60, cz = -60;
  const pos = [];
  for (let j = 0; j <= rings; j++) {
    const r = r0 * Math.pow(r1 / r0, j / rings);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r);
    }
  }
  // centre cap (under the land anyway)
  const idx = [];
  for (let j = 0; j < rings; j++) for (let i = 0; i < segs; i++) {
    const a = j * segs + i, b = j * segs + ((i + 1) % segs), c = a + segs, d = b + segs;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 0, cz), r1);

  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0.012, 0.05, 0.065), roughness: 0.09, metalness: 0, ior: 1.333, specularIntensity: 1,
    envMap, envMapIntensity: 1,
  });
  mat.userData.noGlow = true; mat.userData.keepEnv = true;
  const uniforms = {
    uTime: { value: 0 },
    uWaves: { value: waveSet() },
    uHeight: { value: heightTexture },
    uHRect: { value: new THREE.Vector4(HEIGHT_TEX.x0, HEIGHT_TEX.z0, HEIGHT_TEX.x1 - HEIGHT_TEX.x0, HEIGHT_TEX.z1 - HEIGHT_TEX.z0) },
    uSeaY: { value: SEA_LEVEL },
    uShallow: { value: new THREE.Color(0.06, 0.2, 0.19) },
    uDebug: { value: 0 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        uniform float uTime;
        varying vec3 vSeaW;`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = vec3(position);
        {
          vec3 wp0 = (modelMatrix * vec4(position, 1.0)).xyz;
          float rr = length(wp0.xz - cameraPosition.xz);
          // long, low swell (calm bay) + earth curvature
          float sw = 0.0;
          sw += 0.16 * sin(dot(vec2(0.95, -0.31), wp0.xz) * 0.0898 - 0.938 * uTime);
          sw += 0.09 * sin(dot(vec2(0.86, 0.51), wp0.xz) * 0.157 - 1.24 * uTime + 1.3);
          sw += 0.05 * sin(dot(vec2(0.99, 0.12), wp0.xz) * 0.262 - 1.6 * uTime + 0.4);
          transformed.y += sw * (1.0 - smoothstep(400.0, 2500.0, rr)) - rr * rr / (2.0 * 6371000.0);
        }`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vSeaW = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        #define NW ${NW}
        uniform float uTime;
        uniform vec4 uWaves[NW];
        uniform sampler2D uHeight;
        uniform vec4 uHRect;
        uniform float uSeaY;
        uniform vec3 uShallow;
        uniform float uDebug;
        vec3 seaDbg;
        varying vec3 vSeaW;
        float sHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float sNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sHash(i), sHash(i + vec2(1, 0)), f.x), mix(sHash(i + vec2(0, 1)), sHash(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 seaN; float seaUnres = 0.0; float seaFoam = 0.0;
        {
          vec2 p = vSeaW.xz;
          vec2 fw = fwidth(p);
          float foot = max(fw.x, fw.y);
          vec2 grad = vec2(0.0);
          for (int i = 0; i < NW; i++) {
            vec4 w = uWaves[i];
            float k = 6.2831853 / w.z;
            float om = sqrt(9.81 * k);
            float ph = k * dot(w.xy, p) - om * uTime + float(i) * 1.731;
            float s = w.w * k;
            float vis = 1.0 - smoothstep(0.3, 1.0, foot * k * 0.35);
            grad += w.xy * (s * cos(ph) * vis);
            seaUnres += 0.5 * s * s * (1.0 - vis);
          }
          seaN = normalize(vec3(-grad.x, 1.0, -grad.y));
          // depth of water above the terrain
          vec2 huv = (p - uHRect.xy) / uHRect.zw;
          float ground = (huv.x > 0.0 && huv.x < 1.0 && huv.y > 0.0 && huv.y < 1.0) ? texture2D(uHeight, huv).r : uSeaY - 60.0;
          float depth = uSeaY - ground;
          // shallows: the rock shelf shows through as a lighter, greener band
          float sh = 1.0 - smoothstep(0.3, 7.0, depth);
          diffuseColor.rgb = mix(diffuseColor.rgb, uShallow, sh * 0.85);
          // surf: broken foam where waves run onto the rocks
          float aa = smoothstep(0.15, 0.6, foot);
          float n = mix(sNoise(p * 0.9 + vec2(uTime * 0.25, -uTime * 0.18)) * 0.6 + sNoise(p * 3.1 - uTime * 0.4) * 0.4, 0.5, aa);
          float surge = 0.5 + 0.5 * sin(dot(vec2(0.95, -0.31), p) * 0.0898 - 0.938 * uTime);
          seaFoam = (1.0 - smoothstep(0.0, 1.1 + surge * 0.8, depth)) * smoothstep(0.35, 0.75, n + surge * 0.25);
          seaFoam += (1.0 - smoothstep(0.0, 0.25, depth)) * 0.6;
          seaFoam = clamp(seaFoam, 0.0, 1.0) * (1.0 - smoothstep(150.0, 600.0, length(vSeaW - cameraPosition)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.84, 0.84), seaFoam);
          seaDbg = vec3(clamp(depth / 40.0, 0.0, 1.0), seaFoam, sh);
        }`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = roughness;
        {
          float a2 = pow(roughnessFactor, 4.0) + 2.0 * seaUnres;
          roughnessFactor = clamp(pow(a2, 0.25), 0.04, 0.5);
          roughnessFactor = mix(roughnessFactor, 0.85, seaFoam);
        }`)
      .replace('#include <opaque_fragment>', 'if (uDebug > 0.5) outgoingLight = uDebug > 1.5 ? vec3(seaN.x * 5.0 + 0.5, seaN.z * 5.0 + 0.5, roughnessFactor) : seaDbg;\n#include <opaque_fragment>')
      .replace('#include <normal_fragment_maps>', `
        normal = normalize((viewMatrix * vec4(mix(seaN, vec3(0.0, 1.0, 0.0), seaFoam * 0.7), 0.0)).xyz);`);
  };
  mat.customProgramCacheKey = () => 'sea';
  applyHaze(mat);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.y = SEA_LEVEL;
  mesh.name = 'sea';
  mesh.frustumCulled = false;
  mesh.userData.noPrepass = true;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.userData.tick = (t) => { uniforms.uTime.value = t; };
  mesh.userData.uniforms = uniforms;
  return mesh;
}
