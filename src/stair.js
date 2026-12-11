// Grand staircase: individually modelled marble steps with bullnose nosings, flared bottom
// steps, panelled stringer walls, crimson runner with brass stair rods, turned balusters,
// carved newel posts with opal globe lamps.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, sweep, PROFILES, lathe, smoothProfile, extrude, roundedRectShape, projectUV, clean } from './geom.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

export function buildStair(ctx) {
  const { scene, M, arch } = ctx;
  const b = new Batcher();
  const s = D.stair;
  const W = s.x1 - s.x0, xc = (s.x0 + s.x1) / 2;
  const rise = s.rise, tread = s.tread;
  const nose = 0.035; // nosing overhang

  // ---- steps ----
  for (let i = 0; i < s.n; i++) {
    const zf = s.zStart - i * tread; // front (nosing line)
    const y0 = i * rise, y1 = (i + 1) * rise;
    const flare = i < 3 ? (3 - i) * 0.28 : 0;
    if (flare > 0) {
      // plan shape with rounded (bullnose) ends, extruded up by the rise
      const w2 = W / 2 + flare + 0.2;
      const r = Math.min(0.45, tread * 1.4 + flare * 0.5);
      const d = tread + (i === 0 ? 0.25 : 0.12);
      const sh = roundedRectShape(w2 * 2, d, r);
      const g = extrude(sh, rise - 0.03, { bevel: 0.015, bevelSeg: 3, curveSegments: 16, uvScale: 1.2 });
      g.rotateX(-Math.PI / 2);
      b.add(g, M.stepMarble, mat(xc, y0 + 0.015, zf + nose - d / 2 + 0.0));
      // fill behind (solid mass to next step)
      b.add(box(W + 0.2, rise, tread * 1.2, { bevel: 0 }), M.stepMarble, mat(xc, y0 + rise / 2, zf - tread));
    } else {
      // side profile with bullnose nosing, extruded across the width
      const sh = new THREE.Shape();
      sh.moveTo(0, -rise); // bottom of riser at the front (below previous tread)
      sh.lineTo(0, rise - 0.045 - rise);
      sh.lineTo(0.005, -0.045);
      sh.quadraticCurveTo(nose + 0.004, -0.044, nose, -0.022);
      sh.quadraticCurveTo(nose + 0.002, 0, 0.012, 0);
      sh.lineTo(-tread - 0.02, 0);
      sh.lineTo(-tread - 0.02, -rise);
      sh.lineTo(0, -rise);
      const g = new THREE.ExtrudeGeometry(sh, { depth: W + 0.2, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: 1, curveSegments: 8 });
      const c = clean(g);
      projectUV(c, 1.0, 'z');
      // shape x -> world -z (forward = toward camera = +z), y up, extrude z -> world x
      const m = new THREE.Matrix4().makeBasis(V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0));
      m.setPosition(s.x1 + 0.1, y1, zf);
      // basis maps shape x to +z(world) at the nosing; extrude dir maps to -x
      b.add(c, M.stepMarble, m);
    }
  }
  // top landing nosing strip into gallery
  b.add(box(W + 0.2, 0.08, 0.3, { bevel: 0.01 }), M.stepMarble, mat(xc, D.G - 0.04, s.zEnd - 0.12));

  // ---- stringer walls (panelled, closed under-stair) ----
  const zA = s.zStart - 3 * tread; // where the straight flight begins
  const slopeY = (z) => (s.zStart - z) / tread * rise;
  for (const [x, side] of [[s.x0 - 0.1, -1], [s.x1 + 0.1, 1]]) {
    const sh = new THREE.Shape();
    sh.moveTo(zA, 0);
    sh.lineTo(s.zEnd, 0);
    sh.lineTo(s.zEnd, D.G + 0.1);
    sh.lineTo(zA, slopeY(zA) + 0.12);
    sh.lineTo(zA, 0);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.22, bevelEnabled: false });
    const c = clean(g);
    projectUV(c, 1.6, 'x');
    const m = new THREE.Matrix4().makeBasis(V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0));
    m.setPosition(x + 0.11, 0, 0);
    b.add(c, M.woodDark, m);
    // stringer cap moulding following the slope
    const p0 = V3(x, slopeY(zA) + 0.12, zA), p1 = V3(x, D.G + 0.1, s.zEnd);
    b.add(sweep([[-0.14, 0], [0.14, 0], [0.14, 0.03], [0.12, 0.05], [0.1, 0.06], [-0.1, 0.06], [-0.12, 0.05], [-0.14, 0.03]], [p0, p1], { capStart: true, capEnd: true }), M.woodDark);
    // marble skirting along the outer face, stepped with the stair
    b.add(box(0.03, 0.22, zA - s.zEnd, { bevel: 0.004 }), M.greenMarble, mat(x + side * 0.125, 0.11, (zA + s.zEnd) / 2));
    // raised panels on the outer face, tops following the slope
    const nP = 6;
    const L = zA - s.zEnd;
    for (let k = 0; k < nP; k++) {
      const za = zA - (L * k) / nP - 0.12, zb = zA - (L * (k + 1)) / nP + 0.12;
      const top = slopeY(za) - 0.25;
      const bot = 0.45;
      if (top - bot < 0.4) continue;
      const pw = za - zb, ph = top - bot;
      const pg = extrude(roundedRectShape(pw, ph, 0.015), 0.004, { bevel: 0.02, bevelSeg: 3, uvScale: 1.4, grain: 'y' });
      const mm = new THREE.Matrix4().makeRotationY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
      mm.setPosition(x + side * 0.115, bot + ph / 2, (za + zb) / 2);
      b.add(pg, M.wood, mm);
      const pm = PROFILES.smallOgee(0.4);
      const mg = sweep(pm.map(([a, c2]) => [-a, c2]), [V3(-pw / 2, -ph / 2, 0), V3(pw / 2, -ph / 2, 0), V3(pw / 2, ph / 2, 0), V3(-pw / 2, ph / 2, 0)], { closed: true, up: V3(0, 0, 1) });
      b.add(mg, M.woodDark, mm.clone());
    }
  }
  // back wall under the top of the stair
  b.add(box(W + 0.42, D.G, 0.2, { bevel: 0 }), M.woodDark, mat(xc, D.G / 2, s.zEnd - 0.1));

  // ---- runner (carpet) following the step profile ----
  const rw = 2.1;
  const pts = []; // (z, y) polyline from bottom to top
  pts.push([s.zStart + 0.25, 0.002]);
  for (let i = 0; i < s.n; i++) {
    const zf = s.zStart - i * tread + nose;
    const y0 = i * rise, y1 = (i + 1) * rise;
    pts.push([zf - nose + 0.01, y0 + 0.008]);
    pts.push([zf + 0.008, y1 - 0.03]);
    pts.push([zf + 0.006, y1 + 0.008]);
    pts.push([zf - 0.03, y1 + 0.012]);
  }
  pts.push([s.zEnd - 0.6, D.G + 0.012]);
  const pos = [], uv = [], idx = [];
  let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const [z, y] = pts[i];
    pos.push(xc - rw / 2, y, z, xc + rw / 2, y, z);
    uv.push(0, acc / 1.0, 1, acc / 1.0);
    if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  rg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  rg.setIndex(idx);
  rg.computeVertexNormals();
  // ensure normals point up/forward
  const nrm = rg.attributes.normal;
  if (nrm.getY(4) < 0) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } rg.setIndex(idx); rg.computeVertexNormals(); }
  b.add(rg, M.runner);
  // brass stair rods & eyes
  const rod = new THREE.CylinderGeometry(0.009, 0.009, rw + 0.12, 12).rotateZ(Math.PI / 2);
  const finial = lathe(smoothProfile([[0.001, 0], [0.014, 0.004], [0.016, 0.014], [0.008, 0.026], [0.001, 0.03]], 10), 12).rotateZ(Math.PI / 2);
  for (let i = 0; i < s.n; i++) {
    const zf = s.zStart - i * tread + nose;
    const y0 = i * rise;
    b.add(rod, M.brass, mat(xc, y0 + 0.022, zf - nose - 0.012));
    b.add(finial, M.brass, mat(xc + rw / 2 + 0.06, y0 + 0.022, zf - nose - 0.012));
    b.add(finial, M.brass, mat(xc - rw / 2 - 0.06, y0 + 0.022, zf - nose - 0.012, 0, Math.PI, 0));
  }

  // ---- balustrades & handrails ----
  const balMats = [];
  const railH = 0.92;
  for (const x of [s.x0 - 0.1, s.x1 + 0.1]) {
    const za = zA - 0.15, zb = s.zEnd + 0.05;
    const p0 = V3(x, slopeY(za) + 0.12 + 0.06, za), p1 = V3(x, D.G + 0.16, zb);
    const h0 = V3(x, slopeY(za + 0.3) + railH + 0.06, za), h1 = V3(x, D.G + railH + 0.08, zb - 0.02);
    // handrail
    const hr = PROFILES.handrail(0.12, 0.09);
    b.add(sweep(hr, [h0, h1], { capStart: true, capEnd: true }), M.woodRail);
    // balusters: 2 per tread, vertical, scaled to fit under the sloped rail
    const nB = Math.floor((za - zb) / (tread / 2));
    for (let k = 0; k <= nB; k++) {
      const z = za - k * (tread / 2);
      if (z < zb) break;
      const yb = p0.y + (p1.y - p0.y) * ((za - z) / (za - zb));
      const yt = h0.y + (h1.y - h0.y) * ((za - z) / (za - zb)) - 0.08;
      const sc = (yt - yb) / 0.765;
      balMats.push(mat(x, yb, z, 0, 0, 0, 1.05, sc, 1.05));
    }
    // newel posts
    newel(b, M, V3(x, slopeY(zA) + 0.0, zA + 0.25), 1.25, true, ctx);
    newel(b, M, V3(x, D.G, s.zEnd - 0.2), 1.2, false, ctx);
    // mid newel (pilaster-like) at half height
    const zm = (za + zb) / 2;
    arch.colliders.push({ x0: x - 0.2, x1: x + 0.2, z0: zA, z1: zA + 0.5, y0: 0, y1: 2.5 });
  }
  // the flared bottom steps continue into big newel pedestals on the lowest step
  b.build(scene, { name: 'stair' });
  const bm = new THREE.InstancedMesh(arch.balusterMesh.geometry, M.woodRail, balMats.length);
  balMats.forEach((m, i) => bm.setMatrixAt(i, m));
  bm.castShadow = bm.receiveShadow = true;
  bm.computeBoundingSphere();
  scene.add(bm);
}

// Carved newel post with brass collar and an opal globe lamp on top.
function newel(b, M, base, h, lamp, ctx) {
  const at = (...a) => mat(base.x, base.y, base.z).multiply(mat(...a));
  const w = 0.3;
  b.add(box(w + 0.08, 0.14, w + 0.08, { bevel: 0.012 }), M.woodDark, at(0, 0.07, 0));
  b.add(box(w, h - 0.35, w, { bevel: 0.008, uvScale: 1.2, grain: 'y' }), M.woodDark, at(0, 0.14 + (h - 0.35) / 2, 0));
  // sunk panels on 4 faces
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const pg = extrude(roundedRectShape(w - 0.1, h - 0.65, 0.01), 0.003, { bevel: 0.012, bevelSeg: 2, uvScale: 1, grain: 'y' });
    b.add(pg, M.wood, at(Math.sin(a) * (w / 2), 0.14 + (h - 0.35) / 2, Math.cos(a) * (w / 2), 0, a, 0));
    // carved rosette at the top of each face
    b.add(lathe(smoothProfile([[0, 0.02], [0.03, 0.018], [0.045, 0.008], [0.05, 0]], 8), 20), M.brass, at(Math.sin(a) * (w / 2 + 0.002), h - 0.33, Math.cos(a) * (w / 2 + 0.002), 0, a, 0).multiply(mat(0, 0, 0, Math.PI / 2, 0, 0)));
  }
  // cap: stacked mouldings
  const capY = h - 0.21;
  b.add(box(w + 0.06, 0.06, w + 0.06, { bevel: 0.01 }), M.woodDark, at(0, capY, 0));
  b.add(box(w + 0.12, 0.05, w + 0.12, { bevel: 0.015 }), M.woodDark, at(0, capY + 0.055, 0));
  b.add(lathe(smoothProfile([[0.17, 0], [0.16, 0.03], [0.12, 0.06], [0.09, 0.09], [0.07, 0.1]], 12), 24), M.woodDark, at(0, capY + 0.08, 0));
  if (lamp) {
    // brass holder & opal globe
    const holder = lathe(smoothProfile([[0.075, 0], [0.06, 0.02], [0.035, 0.05], [0.03, 0.09], [0.05, 0.12], [0.07, 0.13], [0.065, 0.14]], 30), 32);
    b.add(holder, M.brass, at(0, capY + 0.17, 0));
    const g = new THREE.SphereGeometry(0.16, 40, 28);
    b.add(g, M.globeGlass, at(0, capY + 0.17 + 0.14 + 0.14, 0));
    const p = new THREE.Vector3(base.x, base.y + capY + 0.45, base.z);
    ctx.lampSpots = ctx.lampSpots || [];
    ctx.lampSpots.push({ pos: p, kind: 'globe' });
  } else {
    b.add(lathe(smoothProfile([[0.001, 0.12], [0.05, 0.1], [0.07, 0.05], [0.05, 0.0]], 16), 24), M.woodDark, at(0, capY + 0.12, 0));
  }
  ctx.arch.colliders.push({ x0: base.x - 0.25, x1: base.x + 0.25, z0: base.z - 0.25, z1: base.z + 0.25, y0: base.y - 0.1, y1: base.y + 1.5 });
}
