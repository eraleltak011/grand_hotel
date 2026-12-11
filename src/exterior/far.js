// Distant landforms seen across the bay: the far coast running north to a wooded headland, a low
// promontory on the southern horizon and a rocky islet. Low-resolution heightfields with vertex
// colour (forest / cliff / surf line); the haze does most of the work at these distances.
import * as THREE from 'three';
import { SITE, SEA_LEVEL } from '../world/layout.js';
import { fbm } from './terrain.js';
import { applyHaze } from './haze.js';

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function segDist(x, z, pts) {
  let best = Infinity, sign = 1;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best) { best = d; sign = dx * (z - az) - dz * (x - ax) > 0 ? 1 : -1; }
  }
  return best * sign;
}

function field({ x0, x1, z0, z1, nx, nz, height }) {
  const pos = [], col = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + (x1 - x0) * i / nx, z = z0 + (z1 - z0) * j / nz;
    const [y, c] = height(x, z);
    pos.push(x, y, z); col.push(c[0], c[1], c[2]);
  }
  const idx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const FOREST = [0.035, 0.06, 0.03], FOREST2 = [0.05, 0.075, 0.035], CLIFF = [0.2, 0.18, 0.15], SURF = [0.55, 0.56, 0.55];

function landColor(d, y, x, z) {
  const n = 0.5 + 0.5 * fbm(x * 0.004, z * 0.004, 3);
  let c = FOREST.map((v, k) => v + (FOREST2[k] - v) * n);
  const cliff = smooth(60, 8, d) * smooth(SEA_LEVEL + 1, SEA_LEVEL + 6, y);
  c = c.map((v, k) => v + (CLIFF[k] - v) * cliff);
  const surf = smooth(8, 0, d);
  return c.map((v, k) => v + (SURF[k] - v) * surf * 0.6);
}

export function buildFar({ hi, envMap }) {
  const group = new THREE.Group();
  group.name = 'far-land';
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMap, envMapIntensity: 1 });
  mat.userData.noGlow = true; mat.userData.keepEnv = true;
  applyHaze(mat);
  const q = hi ? 1 : 0.6;

  // far coast: from the cove's east shore northwards and out to the headland (land on the east side)
  const coast = [[470, -1500], [380, -2300], [-200, -3300], [-1100, -4200], [-2100, -4850], [-2750, -5250], [-2650, -5600], [-1900, -6000], [-600, -6600], [900, -7200]];
  const gc = field({
    x0: -3300, x1: 2600, z0: -7600, z1: -1350, nx: Math.round(220 * q), nz: Math.round(240 * q),
    height: (x, z) => {
      const d = segDist(x, z, coast) + fbm(x * 0.003, z * 0.003, 4) * 120;
      let y;
      if (d < 0) y = SEA_LEVEL - 20;
      else {
        const ridge = 1 - Math.abs(fbm(x * 0.0012 + 5, z * 0.0012, 4));
        const top = 120 + 380 * smooth(300, 2500, d) * (0.5 + 0.5 * ridge) + (x - SITE.capeNorth.x) * 0;
        y = SEA_LEVEL + Math.min(d * 0.9, top) + fbm(x * 0.01, z * 0.01, 4) * 18 * smooth(20, 200, d);
        // the headland rises to a rounded summit
        const cape = Math.exp(-((x - SITE.capeNorth.x) ** 2 + (z - SITE.capeNorth.z) ** 2) / (900 * 900));
        y += cape * SITE.capeNorth.h * smooth(10, 300, d);
      }
      return [y, landColor(d, y, x, z)];
    },
  });
  group.add(new THREE.Mesh(gc, mat));

  // southern promontory on the horizon
  const gs = field({
    x0: SITE.capeSouth.x - 2600, x1: SITE.capeSouth.x + 2600, z0: SITE.capeSouth.z - 1400, z1: SITE.capeSouth.z + 2600, nx: Math.round(110 * q), nz: Math.round(90 * q),
    height: (x, z) => {
      const dx = (x - SITE.capeSouth.x) / 2200, dz = (z - SITE.capeSouth.z - 900) / 1500;
      const r = Math.sqrt(dx * dx + dz * dz) + fbm(x * 0.002, z * 0.002, 3) * 0.25;
      const d = (1 - r) * 1500;
      const y = d < 0 ? SEA_LEVEL - 20 : SEA_LEVEL + Math.min(d * 0.6, SITE.capeSouth.h * (0.6 + 0.4 * smooth(0, 900, d))) + fbm(x * 0.008, z * 0.008, 3) * 10;
      return [y, landColor(d, y, x, z)];
    },
  });
  group.add(new THREE.Mesh(gs, mat));

  // islet
  const gi = field({
    x0: SITE.islet.x - 90, x1: SITE.islet.x + 90, z0: SITE.islet.z - 70, z1: SITE.islet.z + 70, nx: 48, nz: 40,
    height: (x, z) => {
      const dx = (x - SITE.islet.x) / 70, dz = (z - SITE.islet.z) / 45;
      const r = Math.sqrt(dx * dx + dz * dz) + fbm(x * 0.05, z * 0.05, 3) * 0.3;
      const d = (1 - r) * 60;
      const y = d < 0 ? SEA_LEVEL - 6 : SEA_LEVEL + Math.min(d * 0.9, SITE.islet.h) + fbm(x * 0.1, z * 0.1, 3) * 2;
      const c = d < 15 ? CLIFF : FOREST2;
      return [y, d < 2 ? SURF : c];
    },
  });
  group.add(new THREE.Mesh(gi, mat));
  group.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
  return group;
}
