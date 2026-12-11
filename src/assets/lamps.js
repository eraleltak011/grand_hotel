// Reusable light fittings for the guest wing. Each returns the light it represents as data
// ({ pos, intensity, color, shadow }) so the zone can register pooled light candidates / glow spots.
import * as THREE from 'three';
import { mat, lathe, smoothProfile, tube, box } from '../geom.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const WARM = new THREE.Color(1.0, 0.74, 0.47);

/** Brass wall sconce with a pleated fabric half-shade. F: wall frame (z out of wall). */
export function sconce(b, M, W, F, u, v) {
  const at = (...a) => F.clone().multiply(mat(u, v, 0)).multiply(mat(...a));
  b.add(lathe(smoothProfile([[0.001, 0.012], [0.05, 0.01], [0.058, 0.004], [0.06, 0]], 10), 24), M.brass, at(0, 0, 0, Math.PI / 2, 0, 0));
  b.add(tube(new THREE.CatmullRomCurve3([V3(0, 0, 0.01), V3(0, -0.02, 0.07), V3(0, 0.03, 0.13), V3(0, 0.08, 0.14)]), 16, 0.008, 8), M.brass, at());
  b.add(lathe(smoothProfile([[0.001, 0], [0.024, 0], [0.026, 0.02], [0.016, 0.04], [0.014, 0.06]], 10), 16), M.brass, at(0, 0.08, 0.14));
  // shade: pleated drum (24 pleats), warm emissive fabric
  const n = 48, pts = [];
  for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push([0.085 - 0.03 * t, t * 0.13]); }
  const g = lathe(pts, n);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
    const k = 1 + 0.035 * Math.cos(a * 24);
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  g.computeVertexNormals();
  b.add(g, W.paperLight, at(0, 0.1, 0.14));
  b.add(new THREE.SphereGeometry(0.018, 10, 8), M.bulb, at(0, 0.13, 0.14));
  const pos = new THREE.Vector3(u, v + 0.16, 0.18).applyMatrix4(F);
  return { pos, intensity: 1.6, color: WARM };
}

/** Flush ceiling light: brass ring with an opal glass dome. */
export function ceilingDome(b, M, W, pos) {
  const at = (...a) => mat(pos.x, pos.y, pos.z).multiply(mat(...a));
  b.add(lathe(smoothProfile([[0.001, 0], [0.19, 0], [0.2, -0.015], [0.17, -0.03]], 10), 40), M.brass, at());
  b.add(lathe(smoothProfile([[0.17, -0.02], [0.16, -0.07], [0.11, -0.12], [0.001, -0.14]], 16), 40), M.globeGlass, at());
  b.add(lathe(smoothProfile([[0.001, -0.15], [0.02, -0.15], [0.016, -0.17], [0.001, -0.18]], 6), 12), M.brass, at());
  return { pos: pos.clone().add(V3(0, -0.2, 0)), intensity: 5, color: WARM };
}

/** Table lamp: turned brass/porcelain base, pleated drum shade. */
export function tableLamp(b, M, W, x, y, z, { s = 1, base = 'brass' } = {}) {
  const at = (...a) => mat(x, y, z).multiply(mat(...a));
  const bm = base === 'porcelain' ? W.porcelain : M.brass;
  b.add(lathe(smoothProfile([[0.001, 0], [0.08, 0], [0.085, 0.015], [0.05, 0.03], [0.035, 0.06], [0.07, 0.14], [0.075, 0.2], [0.05, 0.27], [0.02, 0.3], [0.015, 0.38], [0.001, 0.39]].map(([r, h]) => [r * s, h * s]), 40), 32), bm, at());
  b.add(tube(new THREE.LineCurve3(V3(0, 0.38 * s, 0), V3(0, 0.5 * s, 0)), 2, 0.006, 8), M.brass, at());
  const pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([(0.17 - 0.06 * t) * s, (0.32 + t * 0.22) * s]); }
  const g = lathe(pts, 64);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const xx = p.getX(i), zz = p.getZ(i), a = Math.atan2(zz, xx); const k = 1 + 0.025 * Math.cos(a * 32); p.setX(i, xx * k); p.setZ(i, zz * k); }
  g.computeVertexNormals();
  b.add(g, M.shadeFabric, at());
  b.add(new THREE.SphereGeometry(0.025 * s, 10, 8), M.bulb, at(0, 0.46 * s, 0));
  return { pos: V3(x, y + 0.45 * s, z), intensity: 3.2, color: WARM };
}

/** Floor lamp: brass column on a weighted base, large drum shade. */
export function floorLamp(b, M, W, x, y, z) {
  const at = (...a) => mat(x, y, z).multiply(mat(...a));
  b.add(lathe(smoothProfile([[0.001, 0], [0.16, 0], [0.165, 0.012], [0.12, 0.03], [0.03, 0.05], [0.018, 0.08], [0.012, 0.12]], 30), 40), M.brass, at());
  b.add(tube(new THREE.LineCurve3(V3(0, 0.1, 0), V3(0, 1.36, 0)), 2, 0.011, 12), M.brass, at());
  for (const h of [0.5, 0.9]) b.add(lathe(smoothProfile([[0.011, -0.02], [0.022, 0], [0.011, 0.02]], 8), 16), M.brass, at(0, h, 0));
  const pts = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([0.24 - 0.06 * t, 1.18 + t * 0.32]); }
  const g = lathe(pts, 64);
  b.add(g, M.shadeFabric, at());
  b.add(new THREE.SphereGeometry(0.03, 10, 8), M.bulb, at(0, 1.32, 0));
  return { pos: V3(x, y + 1.32, z), intensity: 5.5, color: WARM };
}
