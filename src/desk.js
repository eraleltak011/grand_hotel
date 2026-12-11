// Front desk: panelled counter with pilasters & marble top, key cabinet with brass number
// plates and keys, wall clock, reception sign, bell, lamps, telephone, guest book, pens.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, sweep, PROFILES, lathe, smoothProfile, extrude, roundedRectShape, tube, clean, rng } from './geom.js';
import { practical } from './lighting.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = rng(11);

function textTexture(lines, { w = 1024, h = 256, bg = null, color = '#d8b46a', font = 'Hiragino Mincho ProN, Yu Mincho, serif', size = 120, weight = '600' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); } else g.clearRect(0, 0, w, h);
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  lines.forEach((l, i) => {
    g.font = `${weight} ${l.size || size}px ${font}`;
    if (l.spacing) g.letterSpacing = l.spacing;
    g.fillText(l.text, w / 2, (h * (i + 0.5)) / lines.length + (l.dy || 0));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildDesk(ctx) {
  const { scene, M, arch, hi } = ctx;
  const b = new Batcher();
  // local frame: counter front faces -x. u = along z, w = toward the lobby (-x)
  const x0 = 10.55; // front face plane
  const zA = -2.6, zB = 6.4, L = zB - zA, zc = (zA + zB) / 2;
  const H = 1.08, Dp = 0.72;
  const F = mat(x0, 0, zc, 0, -Math.PI / 2, 0); // local x = +z(world)? (rotate -90: x->-z?)
  // build in world coords directly for clarity
  // carcass
  b.add(box(Dp, H - 0.05, L, { bevel: 0.004, uvScale: 1.5, grain: 'z' }), M.woodDark, mat(x0 + Dp / 2, (H - 0.05) / 2, zc));
  // plinth: green marble base
  b.add(box(0.06, 0.16, L + 0.08, { bevel: 0.006, uvScale: 0.8 }), M.greenMarble, mat(x0 - 0.02, 0.08, zc));
  b.add(sweep(PROFILES.smallOgee(0.8).map(([a, c]) => [a, c]), [V3(x0 + 0.01, 0.16, zB + 0.04), V3(x0 + 0.01, 0.16, zA - 0.04)], { capStart: true, capEnd: true }), M.woodDark);
  // front: pilasters + raised panels
  const bays = 8;
  const bw = L / bays;
  for (let i = 0; i <= bays; i++) {
    const z = zA + i * bw;
    b.add(box(0.06, H - 0.3, 0.13, { bevel: 0.008, uvScale: 1, grain: 'y' }), M.woodDark, mat(x0 - 0.03, 0.16 + (H - 0.3) / 2, z));
    // fluting on pilaster
    for (const dz of [-0.035, 0, 0.035]) b.add(box(0.008, H - 0.45, 0.014, { bevel: 0.003 }), M.wood, mat(x0 - 0.062, 0.16 + (H - 0.3) / 2, z + dz));
    // capital block & carved bracket
    b.add(box(0.09, 0.07, 0.17, { bevel: 0.008 }), M.woodDark, mat(x0 - 0.045, H - 0.17, z));
    const br = new THREE.Shape();
    br.moveTo(0, 0); br.lineTo(0, 0.12); br.lineTo(0.08, 0.12); br.bezierCurveTo(0.08, 0.06, 0.03, 0.06, 0.02, 0);
    const bg = extrude(br, 0.07, { bevel: 0.006 });
    b.add(bg, M.woodDark, mat(x0 - 0.06, H - 0.26, z - 0.035, 0, -Math.PI / 2, 0).multiply(mat(0, 0, 0, 0, Math.PI, 0)));
    b.add(lathe(smoothProfile([[0.001, 0.015], [0.02, 0.012], [0.03, 0.004], [0.032, 0]], 8), 16), M.brass, mat(x0 - 0.065, H - 0.32, z, 0, 0, Math.PI / 2));
  }
  for (let i = 0; i < bays; i++) {
    const z = zA + (i + 0.5) * bw;
    const pw = bw - 0.2, ph = H - 0.52;
    const pg = extrude(roundedRectShape(pw, ph, 0.02), 0.004, { bevel: 0.025, bevelSeg: 3, uvScale: 1.2, grain: 'y' });
    b.add(pg, M.wood, mat(x0 - 0.0, 0.24 + ph / 2 + 0.02, z, 0, -Math.PI / 2, 0));
    const pm = PROFILES.smallOgee(0.45);
    b.add(sweep(pm.map(([a, c]) => [-a, c]), [V3(-pw / 2 - 0.02, -ph / 2 - 0.02, 0), V3(pw / 2 + 0.02, -ph / 2 - 0.02, 0), V3(pw / 2 + 0.02, ph / 2 + 0.02, 0), V3(-pw / 2 - 0.02, ph / 2 + 0.02, 0)], { closed: true, up: V3(0, 0, 1) }), M.woodDark, mat(x0, 0.24 + ph / 2 + 0.02, z, 0, -Math.PI / 2, 0));
    // carved medallion in the panel
    // carved diamond lozenge in the panel field
    const lz = new THREE.Shape(); lz.moveTo(0, 0.11); lz.lineTo(0.16, 0); lz.lineTo(0, -0.11); lz.lineTo(-0.16, 0); lz.lineTo(0, 0.11);
    b.add(extrude(lz, 0.002, { bevel: 0.008, bevelSeg: 2 }), M.woodDark, mat(x0 - 0.045, 0.24 + ph / 2 + 0.02, z, 0, -Math.PI / 2, 0));
  }
  // frieze & marble top with bullnose
  b.add(box(0.05, 0.1, L + 0.04, { bevel: 0.006, uvScale: 1.2, grain: 'z' }), M.woodDark, mat(x0 - 0.04, H - 0.1, zc));
  b.add(sweep(PROFILES.smallOgee(0.7).map(([a, c]) => [a, c]), [V3(x0 - 0.06, H - 0.05, zB + 0.02), V3(x0 - 0.06, H - 0.05, zA - 0.02)], { capStart: true, capEnd: true }), M.woodDark);
  const topShape = roundedRectShape(L + 0.16, Dp + 0.18, 0.02);
  const topGeo = extrude(topShape, 0.03, { bevel: 0.012, bevelSeg: 4, uvScale: 1.3 });
  { const tm = new THREE.Matrix4().makeBasis(V3(0, 0, 1), V3(1, 0, 0), V3(0, 1, 0)); tm.setPosition(x0 + Dp / 2 - 0.05, H - 0.003, zc); b.add(topGeo, M.marbleTop, tm); }
  // raised transaction ledge at the back of the counter (guest side writing shelf)
  b.add(box(0.06, 0.12, L, { bevel: 0.006 }), M.woodDark, mat(x0 + Dp - 0.05, H + 0.1, zc));
  // return ends
  for (const z of [zA - 0.04, zB + 0.04]) b.add(box(Dp + 0.02, H - 0.05, 0.06, { bevel: 0.006, uvScale: 1.3, grain: 'y' }), M.woodDark, mat(x0 + Dp / 2, (H - 0.05) / 2, z));
  arch.colliders.push({ x0: x0 - 0.15, x1: x0 + Dp + 0.1, z0: zA - 0.1, z1: zB + 0.1, y0: 0, y1: 1.2 });

  // ---- back wall: key cabinet ----
  const wx = D.xR; // wall face
  const kz0 = -0.6, kz1 = 4.6, ky0 = 0.95, ky1 = 2.65;
  const cols = 16, rows = 7;
  const cw = (kz1 - kz0) / cols, ch = (ky1 - ky0) / rows;
  // carcass as a frame (sides, top, bottom, back) so the pigeonholes read as open cubbies
  b.add(box(0.36, 0.08, kz1 - kz0 + 0.16, { bevel: 0.008, uvScale: 1.2 }), M.woodDark, mat(wx - 0.18, ky1 + 0.04, (kz0 + kz1) / 2));
  b.add(box(0.36, 0.08, kz1 - kz0 + 0.16, { bevel: 0.008, uvScale: 1.2 }), M.woodDark, mat(wx - 0.18, ky0 - 0.04, (kz0 + kz1) / 2));
  for (const z of [kz0 - 0.04, kz1 + 0.04]) b.add(box(0.36, ky1 - ky0 + 0.16, 0.08, { bevel: 0.008, uvScale: 1.2, grain: 'y' }), M.woodDark, mat(wx - 0.18, (ky0 + ky1) / 2, z));
  // cornice
  b.add(sweep(PROFILES.crown(0.5).map(([a, c]) => [a, c]), [V3(wx - 0.36, ky1 + 0.08, kz0 - 0.08), V3(wx - 0.36, ky1 + 0.08, kz1 + 0.08)].reverse(), { capStart: true, capEnd: true }), M.woodDark);
  // grid of pigeonholes (dividers) + cubbies
  for (let i = 0; i <= cols; i++) b.add(box(0.3, ky1 - ky0, 0.012, { bevel: 0.002, uvScale: 0.8, grain: 'y' }), M.wood, mat(wx - 0.2, (ky0 + ky1) / 2, kz0 + i * cw));
  for (let j = 0; j <= rows; j++) b.add(box(0.3, 0.012, kz1 - kz0, { bevel: 0.002, uvScale: 0.8, grain: 'z' }), M.wood, mat(wx - 0.2, ky0 + j * ch, (kz0 + kz1) / 2));
  b.add(box(0.02, ky1 - ky0, kz1 - kz0, { bevel: 0 }), M.woodPanel, mat(wx - 0.05, (ky0 + ky1) / 2, (kz0 + kz1) / 2));
  // brass number plates, hooks, keys with tassel fobs & letters
  const plate = box(0.004, 0.018, 0.05, { bevel: 0.001 });
  const key = lathe(smoothProfile([[0.001, 0], [0.006, 0.004], [0.004, 0.06], [0.012, 0.07], [0.014, 0.085], [0.006, 0.095], [0.001, 0.095]], 12), 8);
  const fob = lathe(smoothProfile([[0.001, 0], [0.012, 0.01], [0.016, 0.04], [0.01, 0.07], [0.004, 0.08]], 12), 10);
  const letter = box(0.004, 0.08, 0.11, { bevel: 0.001 });
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const z = kz0 + (i + 0.5) * cw, y = ky0 + (j + 1) * ch;
    b.add(plate, M.brass, mat(wx - 0.36, y - 0.02, z));
    if (R() < 0.62) {
      b.add(key, M.brassDark, mat(wx - 0.33, y - 0.15, z + (R() - 0.5) * 0.02, 0, 0, Math.PI));
      b.add(fob, R() < 0.5 ? M.lacquerBlack : M.brassDark, mat(wx - 0.33, y - 0.24, z, 0, 0, Math.PI));
    }
    if (R() < 0.18) b.add(letter, R() < 0.5 ? M.paper : M.paperAged, mat(wx - 0.27, y - ch + 0.05, z + (R() - 0.5) * 0.03, 0, 0, -0.08));
  }
  // low back counter with drawers along the wall
  b.add(box(0.55, 0.9, kz1 - kz0 + 1.4, { bevel: 0.006, uvScale: 1.4 }), M.woodDark, mat(wx - 0.275 - 0.36, 0.45, (kz0 + kz1) / 2));
  for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) {
    const z = kz0 - 0.7 + 0.15 + i * ((kz1 - kz0 + 1.4 - 0.3) / 9) + ((kz1 - kz0 + 1.4 - 0.3) / 18);
    b.add(box(0.015, 0.22, (kz1 - kz0 + 1.4 - 0.3) / 9 - 0.04, { bevel: 0.004 }), M.wood, mat(wx - 0.92, 0.18 + j * 0.27, z));
    b.add(clean(new THREE.TorusGeometry(0.018, 0.004, 6, 16, Math.PI)).rotateY(Math.PI / 2), M.brass, mat(wx - 0.935, 0.24 + j * 0.27, z));
  }
  b.add(box(0.6, 0.03, kz1 - kz0 + 1.44, { bevel: 0.008 }), M.marbleTop, mat(wx - 0.63, 0.915, (kz0 + kz1) / 2));

  // ---- wall clock above the key cabinet ----
  const clk = V3(wx - 0.06, 3.45, (kz0 + kz1) / 2);
  const cm = mat(clk.x, clk.y, clk.z, 0, -Math.PI / 2, 0);
  const at = (...a) => cm.clone().multiply(mat(...a));
  b.add(lathe(smoothProfile([[0.001, 0.0], [0.34, 0], [0.36, 0.02], [0.35, 0.05], [0.32, 0.06], [0.3, 0.05], [0.001, 0.05]], 20), 64), M.brass, at(0, 0, 0, Math.PI / 2, 0, 0));
  const faceTex = clockFace();
  const face = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.35 });
  const fm = new THREE.Mesh(new THREE.CircleGeometry(0.3, 64), face);
  fm.applyMatrix4(at(0, 0, 0.055));
  scene.add(fm);
  b.add(box(0.012, 0.17, 0.006, { bevel: 0 }), M.dial, at(0.035, 0.06, 0.065, 0, 0, -1.1).multiply(mat(0, 0.0, 0)));
  b.add(box(0.008, 0.24, 0.006, { bevel: 0 }), M.dial, at(-0.04, 0.1, 0.07, 0, 0, 0.35));
  b.add(new THREE.SphereGeometry(0.012, 12, 8), M.brass, at(0, 0, 0.072));
  // glass over the dial
  b.add(new THREE.SphereGeometry(0.31, 48, 16, 0, Math.PI * 2, 0, 0.5), M.glassClear, at(0, 0, -0.2, Math.PI / 2, 0, 0));

  // ---- reception sign board ----
  const signTex = textTexture([{ text: 'フ ロ ン ト', size: 110 }, { text: 'RECEPTION  ·  CASHIER', size: 48, spacing: '6px' }], { w: 1024, h: 300, color: '#e2c17a' });
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, transparent: true, metalness: 1, roughness: 0.35, color: new THREE.Color(1, 0.85, 0.55) });
  const signBoard = box(0.05, 0.42, 1.5, { bevel: 0.012, uvScale: 1.2 });
  b.add(signBoard, M.woodDark, mat(wx - 0.035, 4.1, (kz0 + kz1) / 2));
  b.add(sweep(PROFILES.frame(0.35), rectPathYZ(0.42, 1.5), { closed: true, up: V3(-1, 0, 0) }), M.gold, mat(wx - 0.06, 4.1, (kz0 + kz1) / 2));
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.4), signMat);
  sm.position.set(wx - 0.064, 4.1, (kz0 + kz1) / 2);
  sm.rotation.y = -Math.PI / 2;
  scene.add(sm);
  // hanging counter sign
  const deskSignTex = textTexture([{ text: '受 付', size: 150 }, { text: 'FRONT DESK', size: 52, spacing: '8px' }], { w: 512, h: 300, color: '#e8d2a2', bg: '#1a0f0a' });
  const dsm = new THREE.MeshStandardMaterial({ map: deskSignTex, roughness: 0.5 });

  // ---- counter top items ----
  const ty = H + 0.03 + 0.012;
  const items = new Batcher();
  // brass service bell
  const bell = (z) => {
    items.add(lathe(smoothProfile([[0.001, 0], [0.05, 0], [0.052, 0.006], [0.045, 0.012], [0.001, 0.012]], 10), 32), M.woodDark, mat(x0 + 0.18, ty, z));
    items.add(lathe(smoothProfile([[0.044, 0], [0.043, 0.012], [0.036, 0.03], [0.022, 0.042], [0.001, 0.046]], 20), 40), M.chrome, mat(x0 + 0.18, ty + 0.012, z));
    items.add(lathe(smoothProfile([[0.001, 0], [0.004, 0.0], [0.004, 0.012], [0.008, 0.016], [0.001, 0.02]], 8), 12), M.brass, mat(x0 + 0.18, ty + 0.054, z));
  };
  bell(1.1);
  // banker's / desk lamps with cream pleated shades
  const deskLamp = (z) => {
    const lx = x0 + 0.48;
    items.add(lathe(smoothProfile([[0.001, 0], [0.09, 0], [0.095, 0.012], [0.07, 0.03], [0.03, 0.05], [0.022, 0.08]], 16), 32), M.brass, mat(lx, ty, z));
    items.add(lathe(smoothProfile([[0.014, 0], [0.012, 0.15], [0.02, 0.2], [0.012, 0.26], [0.012, 0.36], [0.018, 0.38]], 20), 16), M.brass, mat(lx, ty + 0.08, z));
    const shadeProf = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24; shadeProf.push([0.17 - t * 0.09, t * 0.2]); }
    const shade = lathe(shadeProf, 32);
    // pleats
    const sp = shade.attributes.position;
    for (let i = 0; i < sp.count; i++) { const a = Math.atan2(sp.getZ(i), sp.getX(i)); const k = 1 + 0.025 * Math.cos(a * 32); sp.setX(i, sp.getX(i) * k); sp.setZ(i, sp.getZ(i) * k); }
    shade.computeVertexNormals();
    items.add(shade, M.shadeFabric, mat(lx, ty + 0.36, z));
    items.add(new THREE.SphereGeometry(0.035, 12, 8), M.bulb, mat(lx, ty + 0.42, z));
    items.add(lathe(smoothProfile([[0.001, 0], [0.012, 0.01], [0.006, 0.03], [0.001, 0.04]], 8), 10), M.brass, mat(lx, ty + 0.57, z));
    (ctx.glow ||= []).push({ pos: V3(lx - 0.1, ty + 0.4, z), intensity: 4, color: new THREE.Color(1.0, 0.7, 0.42) });
  };
  deskLamp(-0.9);
  deskLamp(4.4);
  // telephone (black lacquer, classic cradle)
  {
    const tz = 3.3, tx = x0 + 0.42;
    items.add(lathe(smoothProfile([[0.001, 0], [0.11, 0], [0.115, 0.02], [0.1, 0.06], [0.07, 0.09], [0.05, 0.1], [0.001, 0.105]], 20), 6, Math.PI / 6), M.lacquerBlack, mat(tx, ty, tz, 0, 0, 0, 1, 1, 1.15));
    items.add(lathe([[0.001, 0], [0.045, 0], [0.045, 0.006], [0.001, 0.006]], 32), M.clockFace, mat(tx - 0.075, ty + 0.06, tz, 0, 0, Math.PI / 2 - 0.5));
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 1.6 + 0.5; items.add(clean(new THREE.TorusGeometry(0.006, 0.002, 4, 10)), M.chrome, mat(tx - 0.08, ty + 0.06 + Math.sin(a) * 0.032 * 0.85, tz + Math.cos(a) * 0.032, 0, Math.PI / 2, 0).multiply(mat(0, 0, 0, 0.5, 0, 0))); }
    const hs = new THREE.CatmullRomCurve3([V3(0, 0.0, -0.11), V3(0, 0.035, -0.06), V3(0, 0.045, 0), V3(0, 0.035, 0.06), V3(0, 0.0, 0.11)]);
    items.add(tube(hs, 30, 0.014, 10), M.lacquerBlack, mat(tx + 0.01, ty + 0.12, tz));
    for (const s of [-1, 1]) items.add(lathe(smoothProfile([[0.001, 0], [0.032, 0], [0.034, 0.012], [0.02, 0.03], [0.012, 0.04]], 12), 20), M.lacquerBlack, mat(tx + 0.01, ty + 0.1, tz + s * 0.12, s > 0 ? 0.3 : -0.3, 0, 0).multiply(mat(0, 0, 0, Math.PI, 0, 0)));
    const cord = new THREE.CatmullRomCurve3([V3(tx + 0.08, ty + 0.03, tz - 0.05), V3(tx + 0.18, ty + 0.005, tz - 0.12), V3(tx + 0.3, ty + 0.005, tz - 0.05), V3(tx + 0.33, ty - 0.02, tz + 0.1)]);
    items.add(tube(cord, 40, 0.004, 6), M.lacquerBlack);
  }
  // guest register: open leather book with pages
  {
    const gz = 1.9, gx = x0 + 0.2;
    for (const s of [-1, 1]) {
      const page = new THREE.PlaneGeometry(0.21, 0.3, 12, 1);
      const pp = page.attributes.position;
      for (let i = 0; i < pp.count; i++) { const u = (pp.getX(i) + 0.105) / 0.21; pp.setZ(i, Math.sin(u * Math.PI) * 0.012 * (s > 0 ? 1 : 1) + (1 - u) * 0.0); }
      page.computeVertexNormals();
      items.add(page, M.paper, mat(gx, ty + 0.018, gz + s * 0.108, -Math.PI / 2, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2).multiply(mat(0, 0, 0, 0, 0, 0, 1, 1, 1)));
    }
    items.add(box(0.32, 0.012, 0.46, { bevel: 0.004 }), M.leather, mat(gx, ty + 0.006, gz));
    // fountain pen & inkstand
    items.add(lathe(smoothProfile([[0.001, 0], [0.005, 0.01], [0.006, 0.08], [0.005, 0.13], [0.001, 0.14]], 12), 10), M.lacquerBlack, mat(gx + 0.02, ty + 0.03, gz + 0.32, Math.PI / 2, 0, 0.3));
    items.add(box(0.12, 0.02, 0.2, { bevel: 0.006 }), M.marbleTop, mat(gx + 0.05, ty + 0.01, gz + 0.45));
    items.add(lathe(smoothProfile([[0.001, 0], [0.028, 0], [0.03, 0.02], [0.02, 0.04], [0.012, 0.045]], 10), 16), M.glassClear, mat(gx + 0.05, ty + 0.02, gz + 0.4));
    items.add(lathe(smoothProfile([[0.001, 0], [0.02, 0.005], [0.018, 0.012], [0.001, 0.014]], 6), 16), M.brass, mat(gx + 0.05, ty + 0.06, gz + 0.4));
    items.add(lathe(smoothProfile([[0.001, 0], [0.004, 0.02], [0.004, 0.13], [0.001, 0.15]], 6), 8), M.lacquerBlack, mat(gx + 0.05, ty + 0.03, gz + 0.5, 0.45, 0, 0));
  }
  // card stand placard "御用の方はベルを"
  {
    const ptex = textTexture([{ text: '御用の方は', size: 64 }, { text: 'ベルをお鳴らしください', size: 52 }], { w: 512, h: 256, color: '#3a2a1c', bg: '#efe6d2', weight: '500' });
    const pm = new THREE.MeshStandardMaterial({ map: ptex, roughness: 0.6 });
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.09), pm);
    pl.position.set(x0 + 0.16, ty + 0.07, 0.75); pl.rotation.set(0, -Math.PI / 2, 0); pl.rotateX(-0.25);
    scene.add(pl);
    items.add(box(0.008, 0.1, 0.2, { bevel: 0.002 }), M.brass, mat(x0 + 0.165, ty + 0.065, 0.75, 0, 0, 0.25));
    items.add(box(0.06, 0.006, 0.2, { bevel: 0.002 }), M.brass, mat(x0 + 0.17, ty + 0.003, 0.75));
  }
  // small ikebana on the counter
  ctx.deskFlowers = V3(x0 + 0.42, ty, 0.1);
  items.build(scene, { name: 'desk-items' });
  b.build(scene, { name: 'desk' });
}

function rectPathYZ(h, w) {
  return [V3(0, -h / 2, -w / 2), V3(0, -h / 2, w / 2), V3(0, h / 2, w / 2), V3(0, h / 2, -w / 2)];
}

function clockFace() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 256, 40, 256, 256, 256);
  grd.addColorStop(0, '#efe7d4'); grd.addColorStop(1, '#d9ccb0');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  g.translate(256, 256);
  g.strokeStyle = '#2a2018'; g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, 228, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, 200, 0, Math.PI * 2); g.lineWidth = 1.5; g.stroke();
  const roman = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  g.fillStyle = '#1e1812';
  g.font = '600 40px "Times New Roman", serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.save(); g.rotate(a); g.translate(0, -165); g.fillText(roman[i], 0, 0); g.restore();
  }
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    g.save(); g.rotate(a); g.fillRect(-1, -226, 2, i % 5 === 0 ? 22 : 10); g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
