// Japanese garden beyond the west windows: autumn maples, cloud-pruned pines, clipped
// azaleas, stone lantern, stepping stones, gravel, and a tiled-roof pavilion.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, lathe, smoothProfile, clean, rng, mergeGeometries } from './geom.js';
import { taperTube } from './furniture.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = rng(99);
const rr = (a, b) => a + (b - a) * R();
const GY = -0.3; // garden ground level

function grow(b, M, base, dir, len, rad, depth, leafSpots, opts) {
  const end = base.clone().addScaledVector(dir, len);
  const mid = base.clone().lerp(end, 0.5).add(V3(rr(-1, 1), rr(-0.3, 0.3), rr(-1, 1)).multiplyScalar(len * 0.12));
  const c = new THREE.CatmullRomCurve3([base, mid, end]);
  b.bark.push(taperTube(c, (t) => rad * (1 - t * 0.45), Math.max(4, Math.round(len * 8)), depth > 2 ? 8 : 5));
  if (depth === 0 || rad < 0.012) { leafSpots.push({ p: end, d: dir.clone() }); return; }
  const n = depth > 3 ? 2 : 3;
  for (let i = 0; i < n; i++) {
    const nd = dir.clone().add(V3(rr(-1, 1), rr(-0.25, 0.45) + opts.up, rr(-1, 1)).multiplyScalar(opts.spread)).normalize();
    if (opts.flat) nd.y *= 0.35;
    nd.normalize();
    grow(b, M, c.getPointAt(rr(0.65, 1)), nd, len * rr(0.62, 0.8), rad * 0.62, depth - 1, leafSpots, opts);
  }
  if (depth <= 2) leafSpots.push({ p: mid, d: dir.clone() });
}

function maple(x, z, s, M, store) {
  const b = { bark: [] };
  const spots = [];
  grow(b, M, V3(x, GY, z), V3(rr(-0.2, 0.2), 1, rr(-0.2, 0.2)).normalize(), 1.6 * s, 0.13 * s, 5, spots, { up: 0.2, spread: 0.9 });
  store.bark.push(...b.bark);
  // leaf clusters
  for (const sp of spots) {
    const n = 26;
    for (let i = 0; i < n; i++) {
      const p = sp.p.clone().add(V3(rr(-1, 1), rr(-0.4, 0.6), rr(-1, 1)).multiplyScalar(0.5 * s));
      store.maple.push({ p, s: rr(0.07, 0.11) * s, r: [rr(-1, 1), rr(0, 6.3), rr(-1, 1)] });
    }
  }
}

export function pine(x, z, s, store, tuftsPerPad = 90) {
  const b = { bark: [] };
  const spots = [];
  // leaning trunk
  const base = V3(x, GY, z);
  const c = new THREE.CatmullRomCurve3([base, base.clone().add(V3(0.4, 1.2, 0.1).multiplyScalar(s)), base.clone().add(V3(-0.2, 2.6, 0.3).multiplyScalar(s)), base.clone().add(V3(0.5, 3.8, -0.2).multiplyScalar(s))]);
  store.bark.push(taperTube(c, (t) => 0.16 * s * (1 - t * 0.6), 30, 10));
  // horizontal tiers ending in cloud pads
  for (let k = 0; k < 6; k++) {
    const t = 0.35 + k * 0.12;
    const p = c.getPointAt(Math.min(t, 1));
    const a = k * 2.4 + rr(-0.3, 0.3);
    const L = (1.8 - k * 0.2) * s;
    const end = p.clone().add(V3(Math.cos(a) * L, rr(0.0, 0.25), Math.sin(a) * L));
    const bc = new THREE.CatmullRomCurve3([p, p.clone().lerp(end, 0.5).add(V3(0, 0.15, 0)), end]);
    store.bark.push(taperTube(bc, (tt) => 0.06 * s * (1 - tt * 0.6), 12, 6));
    spots.push(end);
  }
  spots.push(c.getPointAt(1));
  for (const sp of spots) {
    // flattened pad of needle tufts
    const n = tuftsPerPad;
    for (let i = 0; i < n; i++) {
      const a = rr(0, Math.PI * 2), r = Math.sqrt(R()) * 0.75 * s;
      const p = sp.clone().add(V3(Math.cos(a) * r, rr(-0.08, 0.22) * s, Math.sin(a) * r * 0.85));
      store.pine.push({ p, s: rr(0.16, 0.24) * s * Math.sqrt(90 / n), r: [rr(-0.8, 0.8) - Math.PI / 2 * 0.6, rr(0, 6.3), rr(-0.5, 0.5)] });
    }
  }
}

function shrub(x, z, sx, sy, sz, store) {
  const n = Math.round(260 * sx * sz);
  for (let i = 0; i < n; i++) {
    const u = rr(0, Math.PI * 2), v = Math.acos(rr(-0.2, 1));
    const p = V3(x + Math.sin(v) * Math.cos(u) * sx, GY + Math.cos(v) * sy, z + Math.sin(v) * Math.sin(u) * sz);
    store.shrub.push({ p, s: rr(0.14, 0.2), r: [rr(-1.5, 1.5), rr(0, 6.3), rr(-1.5, 1.5)] });
  }
  // inner volume so it doesn't look hollow
  store.cores.push({ x, z, sx: sx * 0.92, sy: sy * 0.9, sz: sz * 0.92 });
}

function instLeaves(scene, items, material, colorFn, geo) {
  const g = geo || new THREE.PlaneGeometry(1, 1);
  const m = new THREE.InstancedMesh(g, material, items.length);
  const col = new THREE.Color();
  items.forEach((it, i) => {
    m.setMatrixAt(i, mat(it.p.x, it.p.y, it.p.z, it.r[0], it.r[1], it.r[2], it.s, it.s, it.s));
    colorFn(col, i, it);
    m.setColorAt(i, col);
  });
  m.castShadow = true; m.receiveShadow = true;
  m.customDepthMaterial = material.userData.depth;
  m.computeBoundingSphere();
  scene.add(m);
  return m;
}

export function buildGarden(ctx) {
  const { scene, M } = ctx;
  const b = new Batcher();
  const store = { bark: [], maple: [], pine: [], shrub: [], cores: [] };
  const X0 = D.xL - D.wallT; // exterior face
  // ground: moss lawn with soft undulation (replaced by the exterior terrain when present)
  if (!ctx.noGround) {
  const ground = new THREE.PlaneGeometry(60, 70, 60, 70);
  ground.rotateX(-Math.PI / 2);
  const gp = ground.attributes.position, gu = ground.attributes.uv;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i) + X0 - 30, z = gp.getZ(i);
    const h = Math.max(0, (-x - 22)) * 0.08 + Math.sin(x * 0.3) * Math.cos(z * 0.25) * 0.12;
    gp.setXYZ(i, x, GY + h, z);
    gu.setXY(i, x / 6, z / 6);
  }
  ground.computeVertexNormals();
  b.add(ground, M.moss);
  }
  // sea-side terrace along the lobby facade: granite slabs in running bond, kerb, foundation plinth
  const TW = ctx.terraceWidth || 2.4;
  {
    const z0 = D.zB - 1.6, z1 = D.zF + 1.6;
    let row = 0;
    for (let x = X0; x > X0 - TW + 0.01; x -= 0.6, row++) {
      const w = Math.min(0.6, x - (X0 - TW));
      let z = z0 + (row % 2) * 0.45;
      if (row % 2) b.add(box(w - 0.008, 0.08, 0.45 - 0.008, { bevel: 0.006, uvScale: 1 }), M.stone, mat(x - w / 2, GY + 0.04, z0 + 0.225));
      while (z < z1 - 0.05) {
        const L = Math.min(0.9, z1 - z);
        b.add(box(w - 0.008, 0.08 + rr(-0.003, 0.003), L - 0.008, { bevel: 0.006, uvScale: 1, uvOffset: [rr(0, 1), rr(0, 1)] }), M.stone, mat(x - w / 2, GY + 0.04, z + L / 2, rr(-0.002, 0.002), 0, rr(-0.002, 0.002)));
        z += L;
      }
    }
  }
  b.add(box(0.25, 0.6, D.zF - D.zB + 1, { bevel: 0.02, uvScale: 1.5 }), M.stone, mat(X0 - 0.1, GY + 0.0, (D.zF + D.zB) / 2));
  // kerb stones at the terrace edge
  for (let z = D.zB - 2; z < D.zF + 2; z += 0.62) b.add(box(0.18, 0.16, 0.6, { bevel: 0.03, uvScale: 1 }), M.stone, mat(X0 - TW - 0.09, GY + 0.04, z + rr(-0.01, 0.01), 0, rr(-0.02, 0.02), 0));
  const off = TW - 2.4 + 0.9; // garden features shift outward to make room for the terrace
  // stepping stones meandering
  for (let i = 0; i < 18; i++) {
    const z = 11 - i * 1.25, x = X0 - 4 - off - Math.sin(i * 0.6) * 1.4;
    const g = clean(new THREE.CylinderGeometry(rr(0.3, 0.42), rr(0.32, 0.45), 0.12, 9));
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) p.setXYZ(k, p.getX(k) * (1 + Math.sin(k * 1.7) * 0.08), p.getY(k), p.getZ(k) * (0.8 + Math.cos(k * 2.3) * 0.08));
    g.computeVertexNormals();
    b.add(g, M.stone, mat(x, GY + 0.04, z, 0, rr(0, 3), 0));
  }
  // stone lantern (kasuga-doro)
  {
    const lx = X0 - 3.0 - off, lz = 1.6;
    const at = (...a) => mat(lx, GY, lz).multiply(mat(...a));
    b.add(lathe([[0.001, 0], [0.32, 0], [0.32, 0.08], [0.22, 0.14], [0.001, 0.14]], 6, Math.PI / 6), M.stone, at());
    b.add(lathe(smoothProfile([[0.1, 0], [0.09, 0.3], [0.1, 0.55], [0.12, 0.6]], 12), 16), M.stone, at(0, 0.14, 0));
    b.add(lathe([[0.001, 0], [0.18, 0], [0.26, 0.1], [0.26, 0.14], [0.001, 0.14]], 6, Math.PI / 6), M.stone, at(0, 0.74, 0));
    b.add(lathe([[0.17, 0], [0.17, 0.32], [0.001, 0.32]], 6, Math.PI / 6), M.stone, at(0, 0.88, 0));
    b.add(box(0.12, 0.12, 0.2, { bevel: 0 }), M.shoji, at(0.12, 1.04, 0));
    b.add(lathe(smoothProfile([[0.001, 0.25], [0.12, 0.18], [0.3, 0.06], [0.42, 0.02], [0.44, 0.0], [0.38, -0.01], [0.001, 0.0]], 16), 6, Math.PI / 6), M.stone, at(0, 1.2, 0));
    b.add(lathe(smoothProfile([[0.001, 0], [0.07, 0.02], [0.08, 0.07], [0.04, 0.13], [0.001, 0.16]], 12), 12), M.stone, at(0, 1.44, 0));
  }
  // garden rocks
  for (const [x, z, s] of [[X0 - 2.6 - off, 4.2, 0.6], [X0 - 5.2 - off, -2.5, 0.8], [X0 - 3.5 - off, -7.5, 0.5], [X0 - 6 - off, 7, 0.7]]) {
    const g = clean(new THREE.IcosahedronGeometry(s, 3));
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) { const v = V3(p.getX(k), p.getY(k), p.getZ(k)); const n = 1 + 0.18 * Math.sin(v.x * 7 + v.z * 3) + 0.1 * Math.cos(v.y * 9); v.multiplyScalar(n); v.y *= 0.6; p.setXYZ(k, v.x, v.y, v.z); }
    g.computeVertexNormals();
    b.add(g, M.stone, mat(x, GY + s * 0.15, z));
  }
  // trees
  maple(X0 - 3.6 - off, 8.0, 1.25, M, store);
  maple(X0 - 5.5 - off, -3.2, 1.45, M, store);
  maple(X0 - 3.2 - off, -10.5, 1.1, M, store);
  maple(X0 - 9.5, 3.0, 1.6, M, store);
  maple(X0 - 8.0, 13.5, 1.3, M, store);
  pine(X0 - 6.5, 10.5, 1.2, store);
  pine(X0 - 8.0, -9.0, 1.4, store);
  pine(X0 - 2.8 - off, -0.5, 0.75, store);
  // clipped azalea mounds
  for (const [x, z, a, h, c] of [[X0 - 1.8, 9.8, 0.9, 0.55, 0.7], [X0 - 2.0, 6.2, 0.7, 0.45, 0.6], [X0 - 2.2, -1.8, 1.1, 0.6, 0.8], [X0 - 1.9, -5.5, 0.8, 0.5, 0.7], [X0 - 4.5, 0.2, 0.6, 0.4, 0.5], [X0 - 2.4, -12.8, 1.0, 0.55, 0.8], [X0 - 7, -5.5, 1.2, 0.7, 1.0]]) shrub(x - off - 0.4, z, a, h, c, store);
  // pavilion with tiled hip roof in the distance
  {
    const px = X0 - 14, pz = 2;
    b.add(box(6, 3, 5, { bevel: 0, uvScale: 2 }), M.plaster, mat(px, GY + 1.5, pz));
    for (let i = 0; i < 7; i++) b.add(box(0.14, 3, 0.14, { bevel: 0.01 }), M.woodDark, mat(px + 3.02, GY + 1.5, pz - 2.5 + i * (5 / 6)));
    b.add(box(0.05, 1.8, 4.6, { bevel: 0 }), M.shoji, mat(px + 3.03, GY + 1.2, pz));
    const roof = new THREE.BufferGeometry();
    const w = 4.2, d = 3.6, h = 1.8, ry = GY + 3;
    const v = [[-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d], [-w * 0.45, h, 0], [w * 0.45, h, 0]];
    const tri = [[0, 1, 5], [0, 5, 4], [2, 3, 4], [2, 4, 5], [1, 2, 5], [3, 0, 4]];
    const pos = [];
    for (const t of tri) for (const k of t) pos.push(v[k][0], v[k][1], v[k][2]);
    roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roof.computeVertexNormals();
    b.add(roof, M.roofTile, mat(px, ry, pz, 0, Math.PI / 2, 0));
    b.add(roof, M.roofTile, mat(px, ry - 0.02, pz, 0, Math.PI / 2, 0, 1, -0.05, 1));
  }
  // (the lawn now runs out to the bluff-edge balustrade; no boundary hedge)

  const bark = mergeGeometries(store.bark, false);
  b.add(bark, M.bark);
  // shrub cores
  for (const c of store.cores) {
    const g = clean(new THREE.SphereGeometry(1, 16, 10));
    g.scale(c.sx, c.sy, c.sz);
    b.add(g, M.leafGreen, mat(c.x, GY, c.z));
  }
  b.build(scene, { name: 'garden' });

  const palette = [new THREE.Color(0.62, 0.06, 0.02), new THREE.Color(0.78, 0.16, 0.03), new THREE.Color(0.85, 0.36, 0.05), new THREE.Color(0.55, 0.08, 0.05), new THREE.Color(0.9, 0.55, 0.1)];
  instLeaves(scene, store.maple, M.mapleLeaf, (c, i, it) => {
    const k = Math.floor(R() * palette.length);
    c.copy(palette[k]);
    if (it.p.x > D.xL - 6 && R() < 0.15) c.lerp(new THREE.Color(0.35, 0.4, 0.08), 0.6);
  });
  instLeaves(scene, store.pine, M.pineTuft, (c) => c.setRGB(rr(0.05, 0.08), rr(0.13, 0.18), rr(0.05, 0.07)));
  instLeaves(scene, store.shrub, M.shrubLeaf, (c) => c.setRGB(rr(0.05, 0.08), rr(0.16, 0.22), rr(0.03, 0.05)));
}
