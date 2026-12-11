// Light fixtures: the main brass chandelier with hexagonal glass lanterns, secondary
// chandeliers, column sconces, soffit pendant lanterns, globe lamps — plus their lights.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, sweep, lathe, smoothProfile, extrude, tube, clean } from './geom.js';
import { practical } from './lighting.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const WARM = new THREE.Color(1.0, 0.70, 0.42);

// --- shared lantern parts (hexagonal: lathe with 6 radial segments) ---
function lanternParts(r = 0.13, h = 0.4) {
  const roof = lathe([[r * 1.35, 0], [r * 1.3, 0.012], [r * 1.05, 0.04], [r * 0.7, 0.085], [r * 0.4, 0.12], [r * 0.25, 0.14], [r * 0.18, 0.16], [0.001, 0.165]].map(([a, c]) => [a, c * (h / 0.4)]), 6, Math.PI / 6);
  const roofTrim = lathe([[r * 1.38, -0.005], [r * 1.42, 0.004], [r * 1.38, 0.014], [r * 1.25, 0.016]], 6, Math.PI / 6);
  const glass = lathe([[r * 1.0, 0], [r * 0.86, -h * 0.72]], 6, Math.PI / 6);
  const band = lathe([[r * 1.04, 0.012], [r * 1.07, 0], [r * 1.04, -0.012], [r * 0.96, -0.012], [r * 0.96, 0.012]], 6, Math.PI / 6);
  const bottom = lathe(smoothProfile([[r * 0.9, 0], [r * 0.75, -0.035], [r * 0.45, -0.07], [r * 0.2, -0.09], [r * 0.12, -0.13], [r * 0.16, -0.16], [0.001, -0.2]], 24).map(([a, c]) => [a, c * (h / 0.4)]), 6, Math.PI / 6);
  const finial = lathe(smoothProfile([[0.001, 0], [0.02, 0.01], [0.012, 0.04], [0.022, 0.06], [0.006, 0.09], [0.001, 0.1]], 12), 12);
  const ring = clean(new THREE.TorusGeometry(0.025, 0.006, 8, 20));
  // corner posts
  const post = clean(new THREE.CylinderGeometry(0.006, 0.006, h * 0.74, 6));
  // ornamental cresting leaf on roof corners
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0); leaf.quadraticCurveTo(0.03, 0.03, 0.012, 0.07); leaf.quadraticCurveTo(0.0, 0.05, -0.01, 0.07); leaf.quadraticCurveTo(-0.02, 0.03, 0, 0);
  const crest = extrude(leaf, 0.002, { bevel: 0.002, bevelSeg: 1 });
  return { roof, roofTrim, glass, band, bottom, finial, ring, post, crest, r, h };
}

function addLantern(b, M, P, Mx) {
  const { r, h } = P;
  const at = (...a) => Mx.clone().multiply(mat(...a));
  b.add(P.roof, M.brass, at(0, 0, 0));
  b.add(P.roofTrim, M.brass, at(0, 0, 0));
  b.add(P.finial, M.brass, at(0, 0.16 * (h / 0.4), 0));
  b.add(P.ring, M.brass, at(0, 0.27 * (h / 0.4) - 0.02, 0));
  b.add(P.band, M.brass, at(0, -0.005, 0));
  b.glass.push(P.glass.clone().applyMatrix4(at(0, -0.012, 0)));
  b.add(P.band, M.brass, at(0, -0.012 - h * 0.72, 0, 0, 0, 0, 0.86, 1, 0.86));
  b.add(P.bottom, M.brass, at(0, -0.012 - h * 0.72, 0, 0, 0, 0, 0.86, 1, 0.86));
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + Math.PI / 6 + Math.PI / 6;
    const rr = r * 0.93;
    b.add(P.post, M.brass, at(Math.sin(a) * rr, -0.012 - h * 0.36, Math.cos(a) * rr, 0.1 * Math.cos(a) * 0, 0, 0));
    b.add(P.crest, M.brass, at(Math.sin(a) * r * 1.3, 0.012, Math.cos(a) * r * 1.3, 0, a, 0));
  }
}

// S-scroll arm curve from the stem outwards
function scrollArm(r0, y0, r1, y1, drop) {
  return new THREE.CatmullRomCurve3([
    V3(r0, y0, 0), V3(r0 + (r1 - r0) * 0.15, y0 + 0.12, 0), V3(r0 + (r1 - r0) * 0.45, y0 + 0.16, 0),
    V3(r0 + (r1 - r0) * 0.75, y0 + 0.05, 0), V3(r1 - 0.02, y1 + 0.1, 0), V3(r1, y1, 0), V3(r1, y1 - drop, 0),
  ], false, 'catmullrom', 0.5);
}
function spiral(r = 0.07, turns = 1.4, n = 40) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, a = t * turns * Math.PI * 2;
    const rr = r * (1 - t * 0.75);
    pts.push(V3(Math.cos(a) * rr, Math.sin(a) * rr, 0));
  }
  return new THREE.CatmullRomCurve3(pts);
}

function chain(b, M, x, z, yTop, yBot, link = 0.075) {
  const g = clean(new THREE.TorusGeometry(link * 0.5, 0.008, 6, 14));
  g.scale(0.6, 1, 1);
  const n = Math.floor((yTop - yBot) / (link * 0.78));
  for (let i = 0; i < n; i++) b.add(g, M.brassDark, mat(x, yTop - i * link * 0.78 - link * 0.4, z, 0, (i % 2) * Math.PI / 2, 0));
}

class FixtureBatch extends Batcher { constructor() { super(); this.glass = []; } }

export function buildFixtures(ctx) {
  const { scene, M, arch, hi, lights } = ctx;
  const b = new FixtureBatch();
  const glow = (ctx.glow = ctx.glow || []);
  const big = lanternParts(0.15, 0.46);
  const mid = lanternParts(0.12, 0.36);
  const small = lanternParts(0.1, 0.3);

  // ================= main chandelier =================
  const cx = 0, cz = -0.75;
  const top = D.C, hang = 9.8, U = 1.2;
  chandelier(b, M, big, mid, cx, cz, top, hang, 1.0, false, U);
  const main = practical(scene, lights, V3(cx, hang + 0.25 - 3.5 * U, cz), hi ? 80 : 95, { shadow: hi, mapSize: 1024, color: WARM });
  if (main.shadow) { main.shadow.camera.far = 25; }
  // secondary chandeliers in the front bays (smaller, single tier)
  for (const z of [4.5, 9.3]) {
    chandelier(b, M, mid, small, 0, z, top, 9.4, 0.7, true);
  }
  practical(scene, lights, V3(0, 8.5, 6.9), 45, { color: WARM });
  // side bays of the atrium: single large lanterns
  for (const z of [4.5, -0.75, -6.25]) for (const x of [-5.3, 5.3]) {
    chain(b, M, x, z, top - 0.35, 8.9);
    addLantern(b, M, big, mat(x, 8.85, z));
    b.add(lathe(smoothProfile([[0.001, 0], [0.12, 0], [0.1, -0.04], [0.04, -0.08], [0.02, -0.12]], 12), 24), M.brass, mat(x, top - 0.34, z));
  }
  for (const x of [-5.3, 5.3]) practical(scene, lights, V3(x, 8.3, -0.75), 18, { color: WARM });
  for (const z of [4.5, -6.25]) for (const x of [-5.3, 5.3]) glow.push({ pos: V3(x, 8.5, z), intensity: 12, color: WARM });

  // ================= soffit pendant lanterns (ground aisles) =================
  const zs = [11.55, ...D.sideColZ];
  let li = 0;
  for (let i = 0; i < zs.length - 1; i++) {
    const z = (zs[i] + zs[i + 1]) / 2;
    for (const x of [-10.75, 11]) {
      chain(b, M, x, z, D.slabBot - 0.3, 3.55, 0.06);
      addLantern(b, M, mid, mat(x, 3.5, z));
      b.add(lathe(smoothProfile([[0.001, 0], [0.09, 0], [0.08, -0.03], [0.03, -0.06]], 10), 20), M.brass, mat(x, D.slabBot - 0.3, z));
      glow.push({ pos: V3(x, 3.2, z), intensity: 11, color: WARM });
      li++;
    }
  }
  // back aisle pendants
  for (const x of [-5.6, 0, 9.6]) {
    chain(b, M, x, -11.5, D.slabBot - 0.3, 3.55, 0.06);
    addLantern(b, M, mid, mat(x, 3.5, -11.5));
    glow.push({ pos: V3(x, 3.2, -11.5), intensity: 11, color: WARM });
  }

  // ================= column sconces =================
  const tulip = lathe(smoothProfile([[0.02, 0], [0.04, 0.02], [0.065, 0.07], [0.08, 0.13], [0.085, 0.16]], 20), 24);
  const tulipIn = lathe(smoothProfile([[0.018, 0.005], [0.038, 0.024], [0.062, 0.072], [0.077, 0.13], [0.082, 0.155]], 20), 24);
  for (const sp of arch.sconceSpots) {
    const ang = Math.atan2(sp.n.x, sp.n.z);
    const F = mat(sp.pos.x, sp.pos.y, sp.pos.z, 0, ang, 0);
    const at = (...a) => F.clone().multiply(mat(...a));
    // oval backplate
    const bp = lathe(smoothProfile([[0.001, 0.02], [0.05, 0.018], [0.08, 0.01], [0.09, 0]], 10), 32);
    b.add(bp, M.brass, at(0, 0, 0, Math.PI / 2, 0, 0).multiply(mat(0, 0, 0, 0, 0, 0, 0.8, 1, 1.6)));
    // two curved arms
    for (const sx of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([V3(0, -0.04, 0.02), V3(sx * 0.06, -0.1, 0.1), V3(sx * 0.16, -0.06, 0.18), V3(sx * 0.2, 0.04, 0.2), V3(sx * 0.2, 0.08, 0.2)]);
      b.add(tube(c, 24, 0.011, 8), M.brass, at());
      b.add(tube(spiral(0.035, 1.3), 30, 0.005, 6), M.brass, at(sx * 0.1, -0.13, 0.12, 0, sx > 0 ? 0 : Math.PI, 0));
      const cup = lathe(smoothProfile([[0.001, 0], [0.03, 0.005], [0.045, 0.02], [0.03, 0.03], [0.022, 0.045]], 10), 20);
      b.add(cup, M.brass, at(sx * 0.2, 0.08, 0.2));
      b.glass.push(tulip.clone().applyMatrix4(at(sx * 0.2, 0.12, 0.2)));
      b.add(tulipIn, M.shadeFabric, at(sx * 0.2, 0.12, 0.2));
    }
    b.add(lathe(smoothProfile([[0.001, 0.0], [0.02, -0.02], [0.012, -0.06], [0.001, -0.09]], 10), 12), M.brass, at(0, -0.1, 0.03));
    sp.light = new THREE.Vector3().setFromMatrixPosition(at(0, 0.3, 0.26));
    glow.push({ pos: new THREE.Vector3().setFromMatrixPosition(at(0, 0.12, 0.22)), intensity: 5, color: WARM });
  }

  // ================= newel globe lights =================
  if (ctx.lampSpots && ctx.lampSpots.length) {
    for (const s of ctx.lampSpots) glow.push({ pos: s.pos.clone(), intensity: 4, color: new THREE.Color(1.0, 0.8, 0.56) });
  }

  const meshes = b.build(scene, { name: 'fixtures', castShadow: false });
  // glass: one merged mesh (emissive, no shadows)
  const { mergeGeometries } = awaitMerge();
  const gm = new THREE.Mesh(mergeGeometries(b.glass.map(clean), false), M.lanternGlass);
  gm.castShadow = false;
  gm.name = 'lantern-glass';
  scene.add(gm);
  for (const m of meshes) m.castShadow = false;
}

import { mergeGeometries as _mg } from './geom.js';
function awaitMerge() { return { mergeGeometries: _mg }; }

function chandelier(b, M, P1, P2, cx, cz, top, hang, s = 1, single = false, U = 1) {
  let at = (...a) => mat(cx, 0, cz).multiply(mat(...a));
  // ceiling canopy
  b.add(lathe(smoothProfile([[0.001, 0], [0.34 * s, 0], [0.33 * s, -0.04], [0.26 * s, -0.1], [0.12 * s, -0.16], [0.06 * s, -0.2], [0.05 * s, -0.24]], 24), 48), M.brass, at(0, top - 0.005, 0));
  b.add(clean(new THREE.TorusGeometry(0.34 * s, 0.012, 8, 48)).rotateX(Math.PI / 2), M.brass, at(0, top - 0.01, 0));
  chain(b, M, cx, cz, top - 0.24, hang + 0.25, 0.09 * Math.max(s, 0.8));
  // everything below the chain is scaled uniformly about the suspension point
  const US = new THREE.Matrix4().makeTranslation(cx, hang + 0.25, cz).multiply(new THREE.Matrix4().makeScale(U, U, U)).multiply(new THREE.Matrix4().makeTranslation(0, -hang - 0.25, 0));
  at = (...a) => US.clone().multiply(mat(...a));
  // crown ring with leaves
  const crownY = hang + 0.2;
  b.add(lathe(smoothProfile([[0.02, 0.06], [0.06 * s, 0.04], [0.16 * s, 0.0], [0.2 * s, -0.04], [0.19 * s, -0.08], [0.08 * s, -0.1], [0.04, -0.12]], 24), 32), M.brass, at(0, crownY, 0));
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0); leaf.bezierCurveTo(0.05, 0.05, 0.04, 0.14, 0, 0.2); leaf.bezierCurveTo(-0.04, 0.14, -0.05, 0.05, 0, 0);
  const lg = extrude(leaf, 0.003, { bevel: 0.003, bevelSeg: 1 });
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    b.add(lg, M.brass, at(Math.sin(a) * 0.17 * s, crownY + 0.02, Math.cos(a) * 0.17 * s, 0, a, 0).multiply(mat(0, 0, 0, -0.35, 0, 0)).multiply(mat(0, 0, 0, 0, 0, 0, s, s, s)));
  }
  // central stem: turned profile with knops & urn
  const stemH = single ? 1.2 : 2.1;
  const stem = smoothProfile([
    [0.03, 0], [0.045, -0.04], [0.03, -0.1], [0.028, -0.25], [0.06, -0.32], [0.075, -0.38], [0.06, -0.44], [0.03, -0.5],
    [0.028, -0.75], [0.09, -0.85], [0.12, -0.95], [0.11, -1.05], [0.05, -1.12], [0.04, -1.3], [0.07, -1.4], [0.04, -1.5],
    [0.035, -1.7], [0.15, -1.82], [0.16, -1.9], [0.1, -1.98], [0.05, -2.05], [0.02, -2.15], [0.001, -2.2],
  ].map(([r, y]) => [r * s, y * (stemH / 2.2)]), 120);
  b.add(lathe(stem, 32), M.brass, at(0, crownY - 0.12, 0));
  // ---- upper tier: 8 S-scroll arms with big lanterns ----
  const n1 = single ? 6 : 8;
  const R1 = 1.25 * s, y1 = crownY - 0.55 * (stemH / 2.2);
  for (let k = 0; k < n1; k++) {
    const a = (k / n1) * Math.PI * 2;
    const R = mat(0, 0, 0, 0, a, 0);
    const curve = scrollArm(0.06 * s, y1, R1, y1 + 0.18, 0.12);
    const g = tube(curve, 48, 0.017 * Math.max(s, 0.8), 10);
    b.add(g, M.brass, at().multiply(R));
    // decorative C-scrolls & spirals on the arm
    b.add(tube(spiral(0.08 * s, 1.5), 40, 0.007, 6), M.brass, at().multiply(R).multiply(mat(0.45 * R1, y1 + 0.05, 0)));
    b.add(tube(spiral(0.05 * s, 1.3), 30, 0.006, 6), M.brass, at().multiply(R).multiply(mat(0.75 * R1, y1 - 0.06, 0, 0, Math.PI, 0)));
    // drip pan + lantern hook
    b.add(lathe(smoothProfile([[0.001, 0], [0.05, 0.01], [0.07, 0.03], [0.065, 0.04]], 10), 24), M.brass, at().multiply(R).multiply(mat(R1, y1 + 0.06, 0)));
    addLantern(b, M, P1, at().multiply(R).multiply(mat(R1, y1 - 0.06 - 0.27 * (P1.h / 0.4) + 0.02, 0)));
    // hanging bead strands between arms
    const a2 = a + Math.PI / n1;
    const beads = clean(new THREE.SphereGeometry(0.012, 8, 6));
    for (let j = 0; j < 9; j++) {
      const t = j / 8;
      const rr = R1 * 0.55 + t * R1 * 0.3;
      const yy = y1 + 0.12 - Math.sin(t * Math.PI) * 0.18;
      b.add(beads, M.crystal, at(Math.sin(a2) * rr, yy, Math.cos(a2) * rr));
    }
  }
  // central ring connecting arms
  b.add(clean(new THREE.TorusGeometry(R1 * 0.62, 0.012, 8, 64)).rotateX(Math.PI / 2), M.brass, at(0, y1 + 0.12, 0));
  b.add(clean(new THREE.TorusGeometry(R1 * 0.3, 0.015, 8, 48)).rotateX(Math.PI / 2), M.brass, at(0, y1 + 0.03, 0));
  if (single) {
    addLantern(b, M, P2, at(0, y1 - 0.45, 0));
    return;
  }
  // ---- lower tier: 6 arms, smaller lanterns ----
  const n2 = 6, R2 = 0.75 * s, y2 = crownY - 1.35;
  for (let k = 0; k < n2; k++) {
    const a = (k / n2) * Math.PI * 2 + Math.PI / n2;
    const R = mat(0, 0, 0, 0, a, 0);
    const curve = scrollArm(0.08 * s, y2, R2, y2 + 0.12, 0.1);
    b.add(tube(curve, 40, 0.014, 10), M.brass, at().multiply(R));
    b.add(tube(spiral(0.06 * s, 1.4), 36, 0.006, 6), M.brass, at().multiply(R).multiply(mat(0.5 * R2, y2 + 0.02, 0)));
    addLantern(b, M, P2, at().multiply(R).multiply(mat(R2, y2 - 0.04 - 0.27 * (P2.h / 0.4) + 0.02, 0)));
  }
  // bottom: big central lantern & pendant finial
  addLantern(b, M, P1, at(0, y2 - 0.65, 0));
  b.add(lathe(smoothProfile([[0.001, 0], [0.03, -0.03], [0.05, -0.08], [0.03, -0.14], [0.012, -0.2], [0.001, -0.26]], 20), 24), M.brass, at(0, y2 - 0.65 - 0.62, 0));
}
