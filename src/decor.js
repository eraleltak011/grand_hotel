// Decor: the central lily & blossom arrangement in a blue-and-white porcelain vase,
// the Mt. Fuji painting, potted kentia palms, tea services, bud vases.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, sweep, PROFILES, lathe, smoothProfile, tube, clean, rng, mergeGeometries } from './geom.js';
import { taperTube } from './furniture.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = rng(1234);
const rr = (a, b) => a + (b - a) * R();

// ---- lily: six recurved tepals, stamens, pistil ----
let _lily = null;
function lilyParts() {
  if (_lily) return _lily;
  const L = 0.12, W = 0.034;
  const petal = new THREE.PlaneGeometry(1, 1, 4, 14);
  const p = petal.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5; // 0..1 across
    const t = p.getY(i) + 0.5; // 0..1 along
    const width = W * Math.pow(Math.sin(Math.min(1, t * 1.05) * Math.PI), 0.65) * (1 - t * 0.25);
    const x = (u - 0.5) * width;
    // recurve: angle grows along the tepal
    const ang = 0.35 + t * t * 2.1;
    let y = 0, z = 0, a = 0, step = L / 14;
    for (let k = 0; k < Math.round(t * 14); k++) { const aa = 0.35 + Math.pow(k / 14, 2) * 2.1; y += Math.cos(aa) * step; z += Math.sin(aa) * step; }
    // channel along midrib + wavy margin
    const cup = (u - 0.5) * (u - 0.5) * 0.04 + Math.sin(t * 18 + u * 3) * 0.0015 * Math.abs(u - 0.5) * 2;
    p.setXYZ(i, x, y, z + cup - (1 - t) * 0.0);
    void ang; void a;
  }
  petal.computeVertexNormals();
  const parts = [];
  for (let k = 0; k < 6; k++) {
    const g = petal.clone();
    // tilt outward from the axis then rotate around it
    g.applyMatrix4(mat(0, 0, 0, -0.15 + (k % 2) * 0.12, (k / 6) * Math.PI * 2, 0).multiply(mat(0, 0, 0, 0, 0, 0)));
    parts.push(g);
  }
  // rotate so petals open upward-outward: petal local y is along length, z = outward
  const head = mergeGeometries(parts.map((g) => clean(g)), false);
  const stamen = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    const c = new THREE.CatmullRomCurve3([V3(0, 0, 0), V3(Math.cos(a) * 0.012, 0.05, Math.sin(a) * 0.012), V3(Math.cos(a) * 0.03, 0.085, Math.sin(a) * 0.03)]);
    stamen.push(tube(c, 10, 0.0012, 4));
  }
  const anther = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    const g = clean(new THREE.CapsuleGeometry(0.003, 0.009, 3, 6));
    g.applyMatrix4(mat(Math.cos(a) * 0.031, 0.088, Math.sin(a) * 0.031, 0, -a, Math.PI / 2));
    anther.push(g);
  }
  _lily = { head, stamen: mergeGeometries(stamen, false), anther: mergeGeometries(anther, false), pistil: tube(new THREE.CatmullRomCurve3([V3(0, 0, 0), V3(0.003, 0.05, 0), V3(0.008, 0.095, 0.004)]), 8, 0.0016, 5) };
  return _lily;
}

function blossomGeo() {
  // five-petal flower, ~2cm
  const parts = [];
  for (let k = 0; k < 5; k++) {
    const g = new THREE.CircleGeometry(0.009, 8);
    g.scale(1, 1.25, 1);
    g.translate(0, 0.0075, 0);
    g.rotateX(-0.35);
    g.rotateZ((k / 5) * Math.PI * 2);
    parts.push(clean(g));
  }
  const f = mergeGeometries(parts, false);
  f.rotateX(-Math.PI / 2);
  return f;
}

function arrangement(b, M, base, scale = 1, { lilies = 9, branches = 7, vaseH = 0.72 } = {}) {
  const at = (...a) => mat(base.x, base.y, base.z).multiply(mat(...a));
  // vase: baluster form
  const prof = smoothProfile([[0.001, 0], [0.12, 0], [0.13, 0.015], [0.15, 0.06], [0.2, 0.2], [0.225, 0.33], [0.21, 0.45], [0.16, 0.55], [0.1, 0.61], [0.085, 0.65], [0.09, 0.69], [0.13, 0.72]].map(([r, y]) => [r * scale, y * (vaseH / 0.72) * scale]), 80);
  const vase = lathe(prof, 64);
  b.add(vase, M.porcelain, at());
  b.add(lathe([[0.13 * scale, 0], [0.124 * scale, 0.005], [0.0011, 0.005]], 48), M.porcelain, at(0, vaseH * scale - 0.005, 0));
  // brass vase stand (carved)
  b.add(lathe(smoothProfile([[0.001, 0.0], [0.2 * scale, 0], [0.21 * scale, 0.02], [0.17 * scale, 0.04], [0.15 * scale, 0.045]], 12), 48), M.woodDark, at(0, -0.045, 0));
  const top = V3(base.x, base.y + vaseH * scale, base.z);
  const lp = lilyParts();
  // lilies on arching stems
  for (let i = 0; i < lilies; i++) {
    const a = (i / lilies) * Math.PI * 2 + rr(-0.3, 0.3);
    const reach = rr(0.18, 0.42) * scale;
    const h = rr(0.35, 0.65) * scale;
    const end = V3(Math.cos(a) * reach, h, Math.sin(a) * reach);
    const c = new THREE.CatmullRomCurve3([V3(0, -0.2, 0), V3(Math.cos(a) * 0.03, 0.05, Math.sin(a) * 0.03), V3(end.x * 0.6, h * 0.75, end.z * 0.6), end]);
    b.add(tube(c, 20, 0.0045, 5), M.stem, mat(top.x, top.y, top.z));
    // leaves along the stem
    for (let k = 0; k < 3; k++) {
      const t = 0.35 + k * 0.18;
      const p0 = c.getPointAt(t);
      const lg = new THREE.PlaneGeometry(0.016, 0.11, 1, 6);
      const lpp = lg.attributes.position;
      for (let q = 0; q < lpp.count; q++) { const yy = lpp.getY(q) + 0.055; lpp.setX(q, lpp.getX(q) * Math.sin((yy / 0.11) * Math.PI)); lpp.setZ(q, -yy * yy * 2.5); }
      lg.computeVertexNormals();
      lg.translate(0, 0.055, 0);
      b.add(lg, M.leafGreen, mat(top.x + p0.x, top.y + p0.y, top.z + p0.z, rr(-0.6, 0.6), a + k * 2.1, rr(0.6, 1.1)));
    }
    // flower or bud at the end, facing outward
    const tan = c.getTangentAt(1);
    const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), V3(tan.x * 1.4, tan.y * 0.6 + 0.2, tan.z * 1.4).normalize());
    const fm = new THREE.Matrix4().compose(V3(top.x + end.x, top.y + end.y, top.z + end.z), q, V3(scale, scale, scale));
    if (i % 4 === 3) {
      const bud = clean(new THREE.SphereGeometry(0.014, 10, 8)); bud.scale(1, 4.5, 1); bud.translate(0, 0.05, 0);
      b.add(bud, M.lilyPetal, fm);
    } else {
      b.add(lp.head, M.lilyPetal, fm);
      b.add(lp.stamen, M.stem, fm);
      b.add(lp.anther, M.stamen, fm);
      b.add(lp.pistil, M.stem, fm);
    }
  }
  // flowering branches (pink plum/cherry), arching high and wide
  const bl = blossomGeo();
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + rr(0, 0.5);
    const reach = rr(0.45, 0.85) * scale, h = rr(0.7, 1.25) * scale;
    const pts = [V3(0, -0.2, 0), V3(Math.cos(a) * 0.04, 0.1, Math.sin(a) * 0.04)];
    const mid = V3(Math.cos(a) * reach * 0.45, h * 0.6, Math.sin(a) * reach * 0.45).add(V3(rr(-0.08, 0.08), 0, rr(-0.08, 0.08)));
    pts.push(mid, V3(Math.cos(a + rr(-0.3, 0.3)) * reach, h, Math.sin(a + rr(-0.3, 0.3)) * reach));
    const c = new THREE.CatmullRomCurve3(pts);
    b.add(taperTube(c, (t) => 0.007 * (1 - t * 0.75), 24, 6), M.twig, mat(top.x, top.y, top.z));
    // side twigs with blossoms
    for (let k = 0; k < 6; k++) {
      const t = 0.35 + k * 0.11;
      const p0 = c.getPointAt(t);
      const dir = V3(rr(-1, 1), rr(0.2, 0.9), rr(-1, 1)).normalize().multiplyScalar(rr(0.08, 0.2) * scale);
      const c2 = new THREE.CatmullRomCurve3([p0, p0.clone().addScaledVector(dir, 0.5).add(V3(0, 0.02, 0)), p0.clone().add(dir)]);
      b.add(taperTube(c2, (tt) => 0.0035 * (1 - tt * 0.7), 8, 5), M.twig, mat(top.x, top.y, top.z));
      for (let f = 0; f < 10; f++) {
        const pp = c2.getPointAt(rr(0.15, 1));
        b.add(bl, M.blossom, mat(top.x + pp.x + rr(-0.01, 0.01), top.y + pp.y + rr(-0.01, 0.01), top.z + pp.z + rr(-0.01, 0.01), rr(-1, 1), rr(0, 6.28), rr(-1, 1), scale, scale, scale));
      }
    }
    for (let f = 0; f < 14; f++) {
      const pp = c.getPointAt(rr(0.3, 1));
      b.add(bl, M.blossom, mat(top.x + pp.x, top.y + pp.y, top.z + pp.z, rr(-1, 1), rr(0, 6.28), rr(-1, 1), scale, scale, scale));
    }
  }
  // a few broad aspidistra leaves at the base for mass
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.4;
    const lg = new THREE.PlaneGeometry(0.09, 0.5, 2, 10);
    const lpp = lg.attributes.position;
    for (let q = 0; q < lpp.count; q++) { const yy = lpp.getY(q) + 0.25; const k = Math.sin((yy / 0.5) * Math.PI) ** 0.6; lpp.setX(q, lpp.getX(q) * k); lpp.setZ(q, yy * yy * 0.9 + Math.abs(lpp.getX(q)) * 0.3); }
    lg.computeVertexNormals(); lg.translate(0, 0.25, 0);
    b.add(lg, M.leafGreen, mat(top.x, top.y - 0.02, top.z, 0, a, 0).multiply(mat(0, 0, 0, 0.75, 0, 0, scale, scale, scale)));
  }
}

function budVase(b, M, p, lily = true) {
  b.add(lathe(smoothProfile([[0.001, 0], [0.035, 0], [0.04, 0.02], [0.03, 0.08], [0.014, 0.14], [0.016, 0.16], [0.022, 0.17]], 30), 32), M.glassClear, mat(p.x, p.y, p.z));
  b.add(lathe([[0.001, 0], [0.033, 0], [0.03, 0.06], [0.001, 0.06]], 24), M.water, mat(p.x, p.y + 0.003, p.z));
  const lp = lilyParts();
  const c = new THREE.CatmullRomCurve3([V3(0, 0.01, 0), V3(0.01, 0.15, 0), V3(0.03, 0.27, 0.01)]);
  b.add(tube(c, 10, 0.003, 5), M.stem, mat(p.x, p.y, p.z));
  if (lily) {
    const fm = mat(p.x + 0.03, p.y + 0.27, p.z + 0.01, 0, 0, -0.5, 0.85, 0.85, 0.85);
    b.add(lp.head, M.lilyPetal, fm); b.add(lp.stamen, M.stem, fm); b.add(lp.anther, M.stamen, fm);
  }
  const lg = new THREE.PlaneGeometry(0.018, 0.12, 1, 5);
  const lpp = lg.attributes.position;
  for (let q = 0; q < lpp.count; q++) { const yy = lpp.getY(q) + 0.06; lpp.setX(q, lpp.getX(q) * Math.sin((yy / 0.12) * Math.PI)); lpp.setZ(q, yy * yy * 2); }
  lg.computeVertexNormals(); lg.translate(0, 0.06, 0);
  b.add(lg, M.leafGreen, mat(p.x, p.y + 0.15, p.z, 0.4, 1.2, 0.5));
}

function teaSet(b, M, p, ry = 0) {
  const at = (...a) => mat(p.x, p.y, p.z, 0, ry, 0).multiply(mat(...a));
  const saucer = lathe(smoothProfile([[0.001, 0], [0.05, 0.0], [0.07, 0.01], [0.075, 0.016], [0.07, 0.014], [0.05, 0.006], [0.001, 0.006]], 20), 40);
  const cup = lathe(smoothProfile([[0.001, 0.0], [0.025, 0.0], [0.03, 0.01], [0.042, 0.04], [0.046, 0.06], [0.044, 0.062], [0.04, 0.042], [0.028, 0.014], [0.001, 0.012]], 24), 40);
  const handle = tube(new THREE.CatmullRomCurve3([V3(0.04, 0.05, 0), V3(0.065, 0.048, 0), V3(0.068, 0.03, 0), V3(0.042, 0.02, 0)]), 12, 0.004, 6);
  const tea = lathe([[0.001, 0], [0.04, 0], [0.001, 0]], 24);
  for (const [dx, dz, a] of [[0.12, 0.05, 0.4], [-0.1, 0.1, 2.4]]) {
    b.add(saucer, M.porcelain, at(dx, 0, dz));
    b.add(cup, M.porcelain, at(dx, 0.006, dz, 0, a, 0));
    b.add(handle, M.porcelain, at(dx, 0.006, dz, 0, a, 0));
    b.add(new THREE.CircleGeometry(0.039, 24).rotateX(-Math.PI / 2), M.lacquerBlack, at(dx, 0.05, dz));
    b.add(box(0.012, 0.002, 0.09, { bevel: 0.0005 }), M.chrome, at(dx + 0.05, 0.012, dz + 0.02, 0, a, 0));
  }
  // teapot
  const pot = lathe(smoothProfile([[0.001, 0], [0.05, 0], [0.07, 0.03], [0.075, 0.06], [0.065, 0.1], [0.04, 0.12], [0.03, 0.125]], 24), 40);
  b.add(pot, M.porcelain, at(0, 0, -0.08));
  b.add(lathe(smoothProfile([[0.001, 0.03], [0.02, 0.025], [0.035, 0.01], [0.036, 0]], 10), 24), M.porcelain, at(0, 0.125, -0.08));
  b.add(tube(new THREE.CatmullRomCurve3([V3(0.06, 0.04, 0), V3(0.1, 0.07, 0), V3(0.12, 0.11, 0)]), 10, 0.008, 6), M.porcelain, at(0, 0, -0.08));
  b.add(tube(new THREE.CatmullRomCurve3([V3(-0.06, 0.1, 0), V3(-0.1, 0.09, 0), V3(-0.105, 0.05, 0), V3(-0.07, 0.03, 0)]), 12, 0.006, 6), M.porcelain, at(0, 0, -0.08));
}

function kentia(b, M, x, z, s = 1) {
  const at = (...a) => mat(x, 0, z).multiply(mat(...a));
  // brass jardiniere with lion-ring handles
  b.add(lathe(smoothProfile([[0.001, 0], [0.2, 0], [0.24, 0.05], [0.28, 0.25], [0.3, 0.42], [0.32, 0.46], [0.3, 0.47], [0.001, 0.47]], 40), 48), M.brassDark, at());
  for (const a of [0, Math.PI]) b.add(clean(new THREE.TorusGeometry(0.04, 0.007, 8, 20)), M.brass, at(Math.cos(a) * 0.3, 0.33, Math.sin(a) * 0.3, 0, a + Math.PI / 2, 0));
  b.add(new THREE.CircleGeometry(0.29, 32).rotateX(-Math.PI / 2), M.moss, at(0, 0.44, 0));
  // stems and fronds
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + rr(-0.2, 0.2);
    const h = rr(1.1, 1.9) * s, reach = rr(0.5, 0.95) * s;
    const c = new THREE.CatmullRomCurve3([V3(0, 0.42, 0), V3(Math.cos(a) * 0.08, h * 0.55, Math.sin(a) * 0.08), V3(Math.cos(a) * reach * 0.6, h, Math.sin(a) * reach * 0.6), V3(Math.cos(a) * reach, h - 0.35 * s, Math.sin(a) * reach)]);
    b.add(taperTube(c, (t) => 0.012 * (1 - t * 0.8), 24, 5), M.stem, at());
    const geos = [];
    for (let k = 0; k < 30; k++) {
      const t = 0.42 + (k / 30) * 0.58;
      const p0 = c.getPointAt(t), tan = c.getTangentAt(t);
      const side = V3().crossVectors(tan, V3(0, 1, 0)).normalize();
      for (const sg of [-1, 1]) {
        const len = 0.32 * s * Math.sin(((k + 2) / 32) * Math.PI) + 0.05;
        const lf = new THREE.PlaneGeometry(0.022, len, 1, 4);
        const lpp = lf.attributes.position;
        for (let q = 0; q < lpp.count; q++) { const yy = lpp.getY(q) + len / 2; lpp.setX(q, lpp.getX(q) * Math.sin(Math.min(1, (yy / len) * 1.2) * Math.PI * 0.5 + 0.3)); lpp.setZ(q, -(yy * yy) * 1.6); }
        lf.translate(0, len / 2, 0);
        const dir = side.clone().multiplyScalar(sg).addScaledVector(tan, 0.5).add(V3(0, -0.35, 0)).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir);
        lf.applyQuaternion(q);
        lf.translate(p0.x, p0.y, p0.z);
        geos.push(clean(lf));
      }
    }
    const merged = mergeGeometries(geos, false);
    merged.computeVertexNormals();
    b.add(merged, M.leafGreen, at());
  }
}

function painting(b, M, scene, cx, cy, z, w, h) {
  const canvas = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.painting);
  canvas.position.set(cx, cy, z + 0.03);
  canvas.receiveShadow = true;
  scene.add(canvas);
  const path = [V3(-w / 2, -h / 2, 0), V3(-w / 2, h / 2, 0), V3(w / 2, h / 2, 0), V3(w / 2, -h / 2, 0)];
  b.add(sweep(PROFILES.frame(1.3), path, { closed: true, up: V3(0, 0, 1) }), M.gold, mat(cx, cy, z + 0.02));
  // inner gilt slip & backing
  b.add(sweep([[0, 0], [0.03, 0], [0.03, 0.012], [0, 0.02]], path, { closed: true, up: V3(0, 0, 1) }), M.brass, mat(cx, cy, z + 0.025));
  b.add(box(w + 0.4, h + 0.4, 0.03, { bevel: 0 }), M.woodDark, mat(cx, cy, z));
  // picture light above
  b.add(lathe(smoothProfile([[0.001, 0], [0.03, 0.0], [0.035, 0.01], [0.001, 0.02]], 6), 16), M.brass, mat(cx, cy + h / 2 + 0.33, z + 0.05, Math.PI / 2, 0, 0));
}

export function buildDecor(ctx) {
  const { scene, M } = ctx;
  const b = new Batcher();
  // central arrangement
  if (ctx.flowerTable) arrangement(b, M, ctx.flowerTable.clone().add(V3(0, 0.05, 0)), 1.45, { lilies: 24, branches: 13, vaseH: 0.72 });
  // Fuji painting above the stair landing on the back wall
  painting(b, M, scene, 6.7, 8.5, D.zB + 0.075, 3.9, 1.9); // clears the shinkabe rails (55mm proud of the wall)
  // smaller painting in the back aisle between the doors (crop of the same work)
  // palms
  kentia(b, M, 7.4, 11.2, 1.0);
  kentia(b, M, -2.2, -8.3, 1.1);
  kentia(b, M, 2.2, -8.3, 1.0);
  kentia(b, M, -12.9, 11.4, 0.9);
  kentia(b, M, 7.3, -1.2, 0.9);
  for (const [x, z] of [[7.4, 11.2], [-2.2, -8.3], [2.2, -8.3], [-12.9, 11.4], [7.3, -1.2]]) ctx.arch.colliders.push({ x0: x - 0.35, x1: x + 0.35, z0: z - 0.35, z1: z + 0.35, y0: 0, y1: 2 });
  // lounge tables
  const tables = ctx.loungeTables || [];
  tables.forEach((p, i) => {
    if (i === 0) { budVase(b, M, V3(p.x + 0.2, p.y, p.z + 0.18)); teaSet(b, M, V3(p.x + 0.12, p.y, p.z - 0.18), 0.6); }
    else if (i % 2 === 1) teaSet(b, M, V3(p.x, p.y, p.z), i * 1.3);
    else budVase(b, M, V3(p.x + 0.1, p.y, p.z), true);
  });
  // ikebana on the front desk: bronze usubata vase with lilies
  if (ctx.deskFlowers) {
    const p = ctx.deskFlowers;
    b.add(lathe(smoothProfile([[0.001, 0], [0.06, 0], [0.065, 0.02], [0.03, 0.08], [0.025, 0.16], [0.03, 0.2], [0.15, 0.205], [0.15, 0.215], [0.02, 0.215]], 40), 40), M.brassDark, mat(p.x, p.y, p.z));
    arrangement(b, M, V3(p.x, p.y + 0.2 - 0.2 * 0.35, p.z), 0.35, { lilies: 5, branches: 3, vaseH: 0.0001 });
  }
  b.build(scene, { name: 'decor' });
}
