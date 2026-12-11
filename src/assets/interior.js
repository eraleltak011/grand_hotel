// Reusable interior finish assets for the guest wing: wall slabs with openings, panelled wainscot
// with chair rail and skirting, cornice, picture rail. Every function works in a wall frame F:
// origin at the start of the wall on its finished face at floor level, x along the wall, y up,
// z out of the wall into the room. Openings are given as { u0, u1, v0, v1 } in that frame.
import * as THREE from 'three';
import { box, mat, sweep, clean, projectUV, PROFILES } from '../geom.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** Frame for a wall whose face lies on a plane, given its start point, direction along the wall and the room-side normal. */
export function wallFrame(origin, along, normal) {
  const x = along.clone().normalize(), z = normal.clone().normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(origin);
}

export function wallSlab(b, material, F, len, h, t, holes = [], { uvScale = 2.2 } = {}) {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0); sh.lineTo(len, 0); sh.lineTo(len, h); sh.lineTo(0, h); sh.lineTo(0, 0);
  for (const o of holes) {
    const p = new THREE.Path();
    p.moveTo(o.u0, o.v0); p.lineTo(o.u0, o.v1); p.lineTo(o.u1, o.v1); p.lineTo(o.u1, o.v0); p.lineTo(o.u0, o.v0);
    sh.holes.push(p);
  }
  const g = clean(new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false }));
  projectUV(g, uvScale, 'x');
  b.add(g, material, F.clone().multiply(mat(0, 0, -t)));
}

/** u-ranges of a run of length len minus the openings that reach below height v */
export function runs(len, holes, v, gap = 0.0) {
  const cut = holes.filter((o) => o.v0 < v).map((o) => [o.u0 - gap, o.u1 + gap]).sort((a, b) => a[0] - b[0]);
  const out = [];
  let u = 0;
  for (const [a, c] of cut) { if (a > u + 0.02) out.push([u, a]); u = Math.max(u, c); }
  if (len > u + 0.02) out.push([u, len]);
  return out;
}

const CHAIR = [[0, 0], [0.012, 0], [0.018, 0.008], [0.03, 0.012], [0.034, 0.024], [0.03, 0.036], [0.02, 0.04], [0.016, 0.052], [0, 0.056]];
const SKIRT = [[0, 0], [0.022, 0], [0.022, 0.13], [0.016, 0.14], [0.018, 0.155], [0.008, 0.17], [0, 0.17]];

/** Panelled wainscot: boards, stiles/rails framing raised panels, chair rail, skirting. */
export function wainscot(b, M, F, len, holes, { h = 0.95, panelW = 0.62, wood, trim, casingW = 0.09 } = {}) {
  wood = wood || M.woodPanel; trim = trim || M.woodDark;
  for (const [u0, u1] of runs(len, holes, h, casingW)) {
    const L = u1 - u0;
    const at = (...a) => F.clone().multiply(mat(...a));
    b.add(box(L, h, 0.012, { bevel: 0, uvScale: 1.2, grain: 'y' }), wood, at(u0 + L / 2, h / 2, 0.006));
    // rails
    b.add(box(L, 0.1, 0.01, { bevel: 0.002, uvScale: 1.2 }), wood, at(u0 + L / 2, 0.22, 0.017));
    b.add(box(L, 0.09, 0.01, { bevel: 0.002, uvScale: 1.2 }), wood, at(u0 + L / 2, h - 0.1, 0.017));
    // stiles & panels
    const n = Math.max(1, Math.round(L / panelW));
    const pw = L / n;
    for (let i = 0; i <= n; i++) b.add(box(0.08, h - 0.37, 0.01, { bevel: 0.002, uvScale: 1.2, grain: 'y' }), wood, at(u0 + i * pw + (i === 0 ? 0.04 : i === n ? -0.04 : 0), 0.27 + (h - 0.37) / 2 + 0.005, 0.017));
    for (let i = 0; i < n; i++) {
      const cx = u0 + (i + 0.5) * pw, ph = h - 0.47, w = pw - 0.14;
      if (w < 0.1) continue;
      b.add(box(w - 0.04, ph - 0.04, 0.012, { bevel: 0.008, seg: 2, uvScale: 1.2, grain: 'y' }), wood, at(cx, 0.27 + 0.05 + ph / 2 - 0.0, 0.016));
    }
    // chair rail & skirting (swept mouldings)
    b.add(sweep(CHAIR.map(([w, y]) => [y - 0.028, w]), [V3(u0, 0, 0), V3(u1, 0, 0)], { up: V3(0, 0, 1), capStart: true, capEnd: true }), trim, at(0, h, 0).multiply(new THREE.Matrix4().makeRotationX(0)));
    b.add(box(L, 0.17, 0.022, { bevel: 0.003, uvScale: 1.2 }), trim, at(u0 + L / 2, 0.085, 0.011));
    b.add(box(L, 0.02, 0.03, { bevel: 0.004, uvScale: 1.2 }), trim, at(u0 + L / 2, 0.17, 0.016));
  }
}

/** Skirting only (rooms with painted walls). */
export function skirting(b, M, F, len, holes, { trim, casingW = 0.09 } = {}) {
  trim = trim || M.woodDark;
  for (const [u0, u1] of runs(len, holes, 0.2, casingW)) {
    const L = u1 - u0;
    b.add(box(L, 0.14, 0.02, { bevel: 0.003, uvScale: 1.2 }), trim, F.clone().multiply(mat(u0 + L / 2, 0.07, 0.01)));
    b.add(box(L, 0.018, 0.026, { bevel: 0.004, uvScale: 1.2 }), trim, F.clone().multiply(mat(u0 + L / 2, 0.145, 0.013)));
  }
}

/** Cornice at the ceiling line and an optional picture rail. */
export function cornice(b, M, F, len, ceilH, { trim, rail = true, holes = [] } = {}) {
  trim = trim || M.woodDark;
  const prof = PROFILES.smallOgee ? PROFILES.smallOgee(1.6) : [[0, 0], [0.06, 0], [0.06, 0.06]];
  b.add(sweep(prof.map(([x, y]) => [y, x]), [V3(0, 0, 0), V3(len, 0, 0)], { up: V3(0, 0, 1), capStart: true, capEnd: true }), trim, F.clone().multiply(mat(0, ceilH - 0.002, 0)));
  if (rail) for (const [u0, u1] of runs(len, holes.map((o) => ({ ...o, v0: 0 })).filter((o) => o.v1 > ceilH - 0.4), 99, 0.05)) {
    const L = u1 - u0;
    b.add(box(L, 0.035, 0.022, { bevel: 0.006, uvScale: 1 }), trim, F.clone().multiply(mat(u0 + L / 2, ceilH - 0.34, 0.011)));
  }
}
