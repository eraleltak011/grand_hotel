// Lounge furniture: upholstered armchairs & sofas (plump cushions, piping, carved frames,
// turned legs), marble-top tables, Tiffany-style lamps, the main rug with fringe.
import * as THREE from 'three';
import { Batcher, box, mat, sweep, lathe, smoothProfile, extrude, tube, clean, projectUV, mergeVertices, rng } from './geom.js';
import { practical } from './lighting.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = rng(7);

/** Subdivided box with rounded edges and pillow-like puffing on its faces. */
export function softBox(w, h, d, r, { seg = [12, 6, 12], puff = [0, 0, 0], uvScale = 0.5, topPuff = null } = {}) {
  let g = new THREE.BoxGeometry(w, h, d, seg[0], seg[1], seg[2]);
  const p = g.attributes.position;
  const hw = w / 2, hh = h / 2, hd = d / 2;
  const inner = V3(), v = V3(), dir = V3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // spread vertices toward edges so rounded corners get resolution
    v.x = Math.sign(v.x) * hw * Math.pow(Math.abs(v.x) / hw, 0.7);
    v.y = Math.sign(v.y) * hh * Math.pow(Math.abs(v.y) / hh, 0.7);
    v.z = Math.sign(v.z) * hd * Math.pow(Math.abs(v.z) / hd, 0.7);
    inner.set(THREE.MathUtils.clamp(v.x, -hw + r, hw - r), THREE.MathUtils.clamp(v.y, -hh + r, hh - r), THREE.MathUtils.clamp(v.z, -hd + r, hd - r));
    dir.subVectors(v, inner);
    if (dir.lengthSq() > 1e-12) v.copy(inner).addScaledVector(dir.normalize(), r);
    const nx = v.x / hw, ny = v.y / hh, nz = v.z / hd;
    const fx = (1 - nx * nx), fy = (1 - ny * ny), fz = (1 - nz * nz);
    v.x += Math.sign(v.x) * puff[0] * fy * fz;
    v.y += Math.sign(v.y) * (v.y > 0 && topPuff !== null ? topPuff : puff[1]) * fx * fz;
    v.z += Math.sign(v.z) * puff[2] * fx * fy;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-5);
  g.computeVertexNormals();
  g = clean(g);
  projectUV(g, uvScale, 'x', [0, 0]);
  return g;
}

/** Tube whose radius varies along its length: rfn(t) -> radius. */
export function taperTube(curve, rfn, segs = 32, radial = 12) {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position;
  const c = V3(), v = V3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = rfn(i / segs);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return clean(g);
}

function roundedRectPath(w, d, r, y = 0, n = 6) {
  const pts = [];
  const cs = [[w / 2 - r, d / 2 - r, 0], [-w / 2 + r, d / 2 - r, Math.PI / 2], [-w / 2 + r, -d / 2 + r, Math.PI], [w / 2 - r, -d / 2 + r, Math.PI * 1.5]];
  for (const [cx, cz, a0] of cs) for (let i = 0; i <= n; i++) { const a = a0 + (i / n) * Math.PI / 2; pts.push(V3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r)); }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}
function piping(w, d, r, y, rad = 0.0065) { return tube(roundedRectPath(w, d, r, y), 96, rad, 6, true); }

// ---------------------------------------------------------------- armchair
const cache = {};
function armchairParts() {
  if (cache.arm) return cache.arm;
  const P = {};
  const W = 0.84, Dp = 0.8;
  P.base = softBox(W - 0.06, 0.2, Dp - 0.08, 0.04, { puff: [0.01, 0.005, 0.01] });
  P.seat = softBox(0.58, 0.13, 0.6, 0.05, { puff: [0.012, 0.03, 0.012], seg: [24, 10, 24], topPuff: 0.035 });
  P.seatPipeTop = piping(0.58, 0.6, 0.05, 0.05);
  P.seatPipeBot = piping(0.58, 0.6, 0.05, -0.05);
  // curved back: soft box bent around a vertical arc
  let back = softBox(0.74, 0.58, 0.16, 0.06, { puff: [0.01, 0.015, 0.03], seg: [36, 24, 12] });
  const bp = back.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i);
    const bend = 0.32 * (x * x) / 0.137; // curve the back around the sitter
    const topRound = y > 0.12 ? -(y - 0.12) * (y - 0.12) * 0.6 * (Math.abs(x) / 0.37) : 0;
    bp.setXYZ(i, x * (1 - 0.06 * (y + 0.29)), y + topRound, z + bend);
  }
  back.computeVertexNormals();
  projectUV(back, 0.5, 'x', [0, 0]);
  P.back = back;
  P.backPipe = tube(new THREE.CatmullRomCurve3((() => { const pts = []; for (let i = 0; i <= 20; i++) { const t = i / 20; const a = -0.37 + t * 0.74; const yy = 0.29 + 0.0 - (Math.abs(a) > 0.12 ? (0.29 - 0.12) * 0 : 0); pts.push(V3(a * 0.98, 0.27 - Math.pow(Math.abs(a) / 0.37, 3) * 0.08, 0.32 * a * a / 0.137 - 0.06)); } return pts; })()), 60, 0.007, 6);
  // arm: padded roll swept along a gently rising path, scroll at the front
  const armPath = [V3(0, 0, -0.34), V3(0, 0.03, -0.1), V3(0, 0.025, 0.2), V3(0, 0.0, 0.36)];
  const prof = [];
  for (let i = 0; i <= 16; i++) { const a = -Math.PI * 0.15 + (i / 16) * Math.PI * 1.3; prof.push([Math.cos(a) * 0.065, Math.sin(a) * 0.06]); }
  prof.push([-0.045, -0.2], [0.045, -0.2]);
  P.arm = sweep(prof, armPath, { capStart: true, capEnd: true, uvScale: 0.5 });
  // exposed wood: arm front facing with scroll (extruded silhouette)
  const sc = new THREE.Shape();
  sc.moveTo(-0.05, -0.36); sc.lineTo(0.05, -0.36); sc.lineTo(0.05, -0.02);
  sc.bezierCurveTo(0.09, 0.02, 0.09, 0.09, 0.03, 0.1); sc.bezierCurveTo(-0.03, 0.11, -0.08, 0.06, -0.075, 0.0);
  sc.bezierCurveTo(-0.07, -0.05, -0.05, -0.08, -0.05, -0.12); sc.lineTo(-0.05, -0.36);
  P.armFront = extrude(sc, 0.025, { bevel: 0.008, bevelSeg: 3, uvScale: 0.6, grain: 'y' });
  // carved rosette
  P.rosette = lathe(smoothProfile([[0.001, 0.012], [0.018, 0.011], [0.028, 0.005], [0.03, 0]], 8), 16);
  // seat rail (apron) with serpentine lower edge
  const ap = new THREE.Shape();
  ap.moveTo(-W / 2, 0); ap.lineTo(W / 2, 0); ap.lineTo(W / 2, -0.07);
  ap.bezierCurveTo(W * 0.3, -0.075, W * 0.15, -0.1, 0, -0.1); ap.bezierCurveTo(-W * 0.15, -0.1, -W * 0.3, -0.075, -W / 2, -0.07); ap.lineTo(-W / 2, 0);
  P.apron = extrude(ap, 0.025, { bevel: 0.006, bevelSeg: 2, uvScale: 0.8 });
  // turned front leg & splayed back leg
  P.legF = lathe(smoothProfile([[0.022, 0], [0.026, 0.02], [0.02, 0.04], [0.022, 0.08], [0.03, 0.12], [0.028, 0.16], [0.024, 0.19], [0.032, 0.21], [0.03, 0.24]], 40), 16);
  P.legB = taperTube(new THREE.CatmullRomCurve3([V3(0, 0, -0.05), V3(0, 0.12, -0.01), V3(0, 0.25, 0)]), (t) => 0.016 + t * 0.01, 12, 8);
  P.castor = lathe(smoothProfile([[0.001, 0], [0.018, 0.003], [0.022, 0.012], [0.016, 0.022], [0.012, 0.026]], 10), 12);
  cache.arm = P;
  return P;
}

export function armchair(b, M, x, z, ry, fabric) {
  const P = armchairParts();
  const F = mat(x, 0, z, 0, ry, 0);
  const at = (...a) => F.clone().multiply(mat(...a));
  const fab = fabric || M.damask;
  const W = 0.84;
  // legs
  for (const sx of [-1, 1]) {
    b.add(P.legF, M.woodFurniture, at(sx * (W / 2 - 0.06), 0.02, 0.3));
    b.add(P.castor, M.brass, at(sx * (W / 2 - 0.06), 0.0, 0.3));
    b.add(P.legB, M.woodFurniture, at(sx * (W / 2 - 0.06), 0.0, -0.3, 0, 0, 0));
  }
  b.add(P.base, fab, at(0, 0.36, 0));
  b.add(P.apron, M.woodFurniture, at(0, 0.29, 0.36));
  b.add(P.rosette, M.woodFurniture, at(0, 0.245, 0.39, Math.PI / 2, 0, 0));
  b.add(P.seat, fab, at(0, 0.52, 0.03));
  b.add(P.seatPipeTop, fab, at(0, 0.52, 0.03));
  b.add(P.seatPipeBot, fab, at(0, 0.52, 0.03));
  b.add(P.back, fab, at(0, 0.82, -0.3, -0.16, 0, 0));
  b.add(P.backPipe, fab, at(0, 0.82, -0.3, -0.16, 0, 0));
  for (const sx of [-1, 1]) {
    b.add(P.arm, fab, at(sx * (W / 2 - 0.05), 0.66, 0.0));
    b.add(P.armFront, M.woodFurniture, at(sx * (W / 2 - 0.05), 0.66, 0.36));
    b.add(P.rosette, M.brass, at(sx * (W / 2 - 0.05), 0.7, 0.395, Math.PI / 2, 0, 0));
    // upholstered arm side panel down to the base
    b.add(softBox(0.09, 0.26, 0.68, 0.03, { puff: [0.01, 0, 0], seg: [4, 10, 24] }), fab, at(sx * (W / 2 - 0.05), 0.52, -0.01));
  }
}

export function sofa(b, M, x, z, ry, fabric, seats = 3) {
  const fab = fabric || M.damask;
  const P = armchairParts();
  const F = mat(x, 0, z, 0, ry, 0);
  const at = (...a) => F.clone().multiply(mat(...a));
  const W = 0.6 * seats + 0.3;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.add(sz > 0 ? P.legF : P.legB, M.woodFurniture, at(sx * (W / 2 - 0.07), sz > 0 ? 0.02 : 0, sz * 0.32));
    if (sz > 0) b.add(P.castor, M.brass, at(sx * (W / 2 - 0.07), 0, 0.32));
  }
  b.add(softBox(W - 0.06, 0.2, 0.78, 0.04, { puff: [0.01, 0.005, 0.01], seg: [24, 8, 14] }), fab, at(0, 0.36, 0));
  // serpentine apron
  const ap = new THREE.Shape();
  ap.moveTo(-W / 2, 0); ap.lineTo(W / 2, 0); ap.lineTo(W / 2, -0.07);
  for (let k = seats; k > 0; k--) { const xa = -W / 2 + (W * k) / seats; ap.quadraticCurveTo(xa - W / seats / 2, -0.11, xa - W / seats, -0.07); }
  ap.lineTo(-W / 2, 0);
  b.add(extrude(ap, 0.025, { bevel: 0.006, bevelSeg: 2, uvScale: 0.8 }), M.woodFurniture, at(0, 0.29, 0.37));
  const sw = (W - 0.22) / seats;
  for (let i = 0; i < seats; i++) {
    const sx = -W / 2 + 0.11 + sw * (i + 0.5);
    b.add(P.seat, fab, at(sx, 0.52, 0.03, 0, 0, 0, sw / 0.6, 1, 1));
    b.add(P.seatPipeTop, fab, at(sx, 0.52, 0.03, 0, 0, 0, sw / 0.6, 1, 1));
    // loose back cushions
    b.add(softBox(sw - 0.03, 0.42, 0.16, 0.06, { puff: [0.01, 0.01, 0.04], seg: [16, 16, 12] }), fab, at(sx, 0.83, -0.24, -0.18, 0, 0));
  }
  // camel back frame (upholstered) with carved wood crest
  let back = softBox(W - 0.04, 0.5, 0.14, 0.05, { puff: [0, 0.01, 0.02], seg: [36, 12, 10] });
  const bp = back.attributes.position;
  for (let i = 0; i < bp.count; i++) { const xx = bp.getX(i), yy = bp.getY(i); if (yy > 0) bp.setY(i, yy + 0.08 * Math.cos((xx / W) * Math.PI) * (yy / 0.25)); }
  back.computeVertexNormals();
  b.add(back, fab, at(0, 0.82, -0.34, -0.12, 0, 0));
  const crest = new THREE.CatmullRomCurve3([V3(-W / 2 + 0.02, 1.06, -0.4), V3(-W / 4, 1.12, -0.4), V3(0, 1.15, -0.4), V3(W / 4, 1.12, -0.4), V3(W / 2 - 0.02, 1.06, -0.4)]);
  b.add(tube(crest, 40, 0.018, 8), M.woodFurniture, at(0, 0, 0.0, 0, 0, 0));
  for (const sx of [-1, 1]) {
    b.add(P.arm, fab, at(sx * (W / 2 - 0.05), 0.66, 0));
    b.add(P.armFront, M.woodFurniture, at(sx * (W / 2 - 0.05), 0.66, 0.36));
    b.add(P.rosette, M.brass, at(sx * (W / 2 - 0.05), 0.7, 0.395, Math.PI / 2, 0, 0));
    b.add(softBox(0.09, 0.26, 0.68, 0.03, { puff: [0.01, 0, 0], seg: [4, 10, 24] }), fab, at(sx * (W / 2 - 0.05), 0.52, -0.01));
  }
}

// ---------------------------------------------------------------- tables
export function roundTable(b, M, x, z, { r = 0.42, h = 0.6, top = 'marble' } = {}) {
  const at = (...a) => mat(x, 0, z).multiply(mat(...a));
  // top with moulded edge
  const tp = smoothProfile([[0.001, 0], [r - 0.02, 0], [r, -0.005], [r + 0.012, -0.015], [r + 0.012, -0.025], [r, -0.035], [r - 0.03, -0.04], [0.001, -0.04]], 30);
  const topGeo = lathe(tp, 64);
  projectUV(topGeo, 1.2, 'x');
  b.add(topGeo, top === 'marble' ? M.marbleTop : M.woodFurniture, at(0, h, 0));
  // apron ring
  b.add(lathe([[r - 0.06, 0], [r - 0.06, -0.08], [r - 0.08, -0.09], [r - 0.08, 0]], 48), M.woodFurniture, at(0, h - 0.04, 0));
  // four cabriole legs
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const c = new THREE.CatmullRomCurve3([V3(0, h - 0.08, 0), V3(0.03, h - 0.2, 0), V3(0.02, h * 0.45, 0), V3(-0.035, h * 0.18, 0), V3(0.01, 0.04, 0), V3(0.045, 0.0, 0)]);
    const g = taperTube(c, (t) => 0.026 - t * 0.012 + Math.max(0, t - 0.92) * 0.12, 40, 10);
    b.add(g, M.woodFurniture, at(Math.cos(a) * (r - 0.1), 0, Math.sin(a) * (r - 0.1), 0, -a, 0));
  }
  // stretcher with finial
  for (let k = 0; k < 2; k++) {
    const a = (k / 2) * Math.PI + Math.PI / 4;
    const c = new THREE.CatmullRomCurve3([V3(-(r - 0.12), 0.14, 0), V3(0, 0.1, 0), V3(r - 0.12, 0.14, 0)]);
    b.add(tube(c, 24, 0.012, 8), M.woodFurniture, at(0, 0, 0, 0, a, 0));
  }
  b.add(lathe(smoothProfile([[0.001, 0.0], [0.03, 0.02], [0.02, 0.05], [0.001, 0.08]], 12), 16), M.brass, at(0, 0.1, 0));
}

export function octagonTable(b, M, x, z, r = 0.75, h = 0.74) {
  const at = (...a) => mat(x, 0, z).multiply(mat(...a));
  const tp = [[0.001, 0], [r, 0], [r + 0.02, -0.015], [r + 0.02, -0.03], [r, -0.05], [0.001, -0.05]];
  b.add(lathe(tp, 8, Math.PI / 8), M.woodFurniture, at(0, h, 0));
  b.add(lathe([[r - 0.08, 0], [r - 0.08, -0.12], [r - 0.1, -0.13], [r - 0.1, 0]], 8, Math.PI / 8), M.woodDark, at(0, h - 0.05, 0));
  // 8 turned legs, lower octagonal shelf ring
  const leg = lathe(smoothProfile([[0.03, 0], [0.034, 0.03], [0.026, 0.06], [0.024, 0.2], [0.036, 0.3], [0.04, 0.36], [0.03, 0.44], [0.024, 0.55], [0.03, h - 0.15], [0.034, h - 0.12]], 60), 16);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    b.add(leg, M.woodFurniture, at(Math.sin(a) * (r - 0.14), 0, Math.cos(a) * (r - 0.14)));
  }
  b.add(lathe([[r - 0.08, 0], [r - 0.08, 0.035], [r - 0.2, 0.035], [r - 0.2, 0]], 8, Math.PI / 8), M.woodFurniture, at(0, 0.16, 0));
}

// ---------------------------------------------------------------- lamps
function tiffanyLamp(b, M, ctx, x, y, z, { light = true } = {}) {
  const at = (...a) => mat(x, y, z).multiply(mat(...a));
  // cut-crystal base & brass fittings
  const baseProf = smoothProfile([[0.001, 0], [0.09, 0], [0.095, 0.015], [0.07, 0.03], [0.05, 0.06], [0.075, 0.12], [0.085, 0.17], [0.07, 0.22], [0.035, 0.26], [0.028, 0.3]], 40);
  b.add(lathe(baseProf, 12), M.crystal, at(0, 0.02, 0));
  b.add(lathe([[0.001, 0], [0.1, 0], [0.1, 0.02], [0.085, 0.025], [0.001, 0.025]], 32), M.brass, at(0, 0, 0));
  b.add(lathe(smoothProfile([[0.03, 0], [0.035, 0.02], [0.014, 0.05], [0.012, 0.25], [0.02, 0.27], [0.012, 0.29]], 20), 16), M.brass, at(0, 0.3, 0));
  // dome shade (stained glass) with flared rim and finial
  const shadeProf = smoothProfile([[0.24, 0], [0.235, 0.03], [0.22, 0.08], [0.19, 0.14], [0.14, 0.2], [0.08, 0.24], [0.04, 0.255]], 40);
  const shade = lathe(shadeProf, 48);
  // UV: u around, v up
  const sp = shade.attributes.position, su = shade.attributes.uv;
  for (let i = 0; i < sp.count; i++) { const a = Math.atan2(sp.getZ(i), sp.getX(i)); su.setXY(i, (a / (Math.PI * 2) + 0.5) * 2, sp.getY(i) / 0.255); }
  b.add(shade, M.tiffany, at(0, 0.5, 0));
  b.add(clean(new THREE.TorusGeometry(0.24, 0.006, 6, 64)).rotateX(Math.PI / 2), M.brassDark, at(0, 0.5, 0));
  b.add(lathe(smoothProfile([[0.045, 0], [0.04, 0.02], [0.02, 0.04], [0.012, 0.07], [0.001, 0.08]], 12), 16), M.brass, at(0, 0.75, 0));
  // bead fringe
  const bead = clean(new THREE.CylinderGeometry(0.0012, 0.0012, 0.028, 4));
  const drop = clean(new THREE.SphereGeometry(0.0035, 6, 4));
  for (let k = 0; k < 72; k++) { const a = (k / 72) * Math.PI * 2; b.add(bead, M.brassDark, at(Math.cos(a) * 0.238, 0.486, Math.sin(a) * 0.238)); b.add(drop, M.crystal, at(Math.cos(a) * 0.238, 0.47, Math.sin(a) * 0.238)); }
  // bulbs (seen from below)
  b.add(new THREE.SphereGeometry(0.03, 16, 10), M.bulb, at(0, 0.56, 0));
  if (light) (ctx.glow ||= []).push({ pos: V3(x, y + 0.5, z), intensity: 3.4, color: new THREE.Color(1.0, 0.66, 0.36) });
}

// ---------------------------------------------------------------- rug
function rug(b, M, cx, cz, w, d) {
  const g = new THREE.BoxGeometry(w, 0.012, d, 1, 1, 1);
  const top = clean(g);
  // uv for top face covers 0..1 across the rug
  const p = top.attributes.position, uv = top.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, 0.5 - p.getZ(i) / d);
  b.add(top, M.rug, mat(cx, 0.006, cz));
  // fringe on the short ends
  const f = clean(new THREE.CylinderGeometry(0.0025, 0.002, 0.08, 4).rotateX(Math.PI / 2));
  for (const s of [-1, 1]) for (let x = -w / 2 + 0.02; x < w / 2; x += 0.018) {
    b.add(f, M.linen, mat(cx + x + (R() - 0.5) * 0.004, 0.004, cz + s * (d / 2 + 0.035), 0, (R() - 0.5) * 0.2, 0));
  }
}

export function buildFurniture(ctx) {
  const { scene, M, arch } = ctx;
  const b = new Batcher();
  const col = (x, z, r) => arch.colliders.push({ x0: x - r, x1: x + r, z0: z - r, z1: z + r, y0: 0, y1: 1.1 });

  // main rug down the centre of the atrium
  rug(b, M, -0.4, 4.4, 10.4, 13.0);
  // runner rugs in the side aisles
  // --- foreground conversation group (reference composition, left) ---
  roundTable(b, M, -4.6, 8.3, { r: 0.45, h: 0.62 });
  tiffanyLamp(b, M, ctx, -4.68, 0.62, 8.15);
  col(-4.6, 8.3, 0.5);
  armchair(b, M, -3.5, 9.3, -2.3); col(-3.5, 9.3, 0.45);
  armchair(b, M, -3.4, 7.3, -0.8); col(-3.4, 7.3, 0.45);
  sofa(b, M, -5.9, 8.3, Math.PI / 2, M.damask, 3); arch.colliders.push({ x0: -6.35, x1: -5.45, z0: 7.2, z1: 9.4, y0: 0, y1: 1.1 });

  // --- lounge groups in the garden aisle ---
  const groups = [[-11.0, 9.4], [-11.0, 4.5], [-11.0, -0.75], [-11.0, -6.2], [-11.0, -11.4]];
  groups.forEach(([gx, gz], i) => {
    roundTable(b, M, gx, gz, { r: 0.4, h: 0.6 });
    col(gx, gz, 0.45);
    if (i % 2 === 0) {
      sofa(b, M, gx - 1.25, gz, Math.PI / 2, i === 2 ? M.velvetPlum : M.damask, 2);
      arch.colliders.push({ x0: gx - 1.7, x1: gx - 0.8, z0: gz - 0.85, z1: gz + 0.85, y0: 0, y1: 1.1 });
      armchair(b, M, gx + 1.05, gz + 0.55, -Math.PI / 2 - 0.5); col(gx + 1.05, gz + 0.55, 0.45);
      armchair(b, M, gx + 1.05, gz - 0.55, -Math.PI / 2 + 0.5); col(gx + 1.05, gz - 0.55, 0.45);
    } else {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const ax = gx + Math.sin(a) * 1.05, az = gz + Math.cos(a) * 1.05;
        armchair(b, M, ax, az, a + Math.PI, k % 2 ? M.damask : M.damask);
        col(ax, az, 0.45);
      }
    }
    if (i === 1 || i === 3) tiffanyLamp(b, M, ctx, gx, 0.6, gz, { light: true });
  });
  // a pair of armchairs facing the stair, right of the rug
  armchair(b, M, 6.6, 6.2, -Math.PI / 2 - 0.3); col(6.6, 6.2, 0.45);
  armchair(b, M, 6.6, 4.4, -Math.PI / 2 + 0.3); col(6.6, 4.4, 0.45);
  roundTable(b, M, 6.5, 5.3, { r: 0.32, h: 0.55 }); col(6.5, 5.3, 0.35);

  // centre table for the flower arrangement
  octagonTable(b, M, 1.0, 1.0, 0.72, 0.74);
  col(1.0, 1.0, 0.8);
  ctx.flowerTable = V3(1.0, 0.74, 1.0);
  ctx.loungeTables = [V3(-4.6, 0.62, 8.3), ...groups.map(([gx, gz]) => V3(gx, 0.6, gz)), V3(6.5, 0.55, 5.3)];

  b.build(scene, { name: 'furniture' });
}
