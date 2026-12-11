// Building shell: floor, walls with windows/doors, columns, gallery slabs, fascia,
// balustrade, coffered ceilings. Everything static is batched per material.
import * as THREE from 'three';
import { D } from './dims.js';
import { Batcher, box, mat, sweep, PROFILES, lathe, smoothProfile, extrude, roundedRectShape, rng, clean, projectUV } from './geom.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const R = rng(42);

// Wall frame: origin on the interior face, w = inward normal (x,z), u = up × w.
function wallM(px, pz, wx, wz) {
  const u = V3(wz, 0, -wx), v = V3(0, 1, 0), w = V3(wx, 0, wz);
  const m = new THREE.Matrix4().makeBasis(u, v, w);
  m.setPosition(px, 0, pz);
  return m;
}
const mul = (M, ...a) => M.clone().multiply(mat(...a));

export class Architecture {
  constructor(M, quality) {
    this.M = M; this.q = quality;
    this.b = new Batcher();
    this.balusters = []; // matrices for instanced balusters
    this.colliders = []; // 2D boxes {x0,x1,z0,z1,y0,y1}
    this.sconceSpots = []; // {pos, normal}
    this.lanternSpots = [];
    this.windowLights = []; // window openings for light portals
  }

  build(scene) {
    this.floor();
    this.walls();
    this.columns();
    this.gallerySlabs();
    this.balustrades();
    this.ceiling();
    const meshes = this.b.build(scene, { name: 'arch' });
    this.instancedBalusters(scene);
    return meshes;
  }

  // ---------------------------------------------------------------- floor
  floor() {
    const { M } = this;
    const w = D.xR - D.xL, d = D.zF - D.zB;
    const g = new THREE.PlaneGeometry(w, d, 1, 1);
    g.rotateX(-Math.PI / 2);
    g.translate((D.xL + D.xR) / 2, 0, (D.zF + D.zB) / 2);
    // UV: texture covers 3.6 m (4 tiles of 0.9 m)
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3.6, -p.getZ(i) / 3.6);
    this.floorGeo = g; // floor is its own mesh (planar reflections)
    // slab under the floor (thickness) for exterior view
    this.b.add(box(w + 1, 0.4, d + 1, { bevel: 0 }), M.stone, mat((D.xL + D.xR) / 2, -0.201, (D.zF + D.zB) / 2));
  }

  // ---------------------------------------------------------------- walls
  walls() {
    const t = D.wallT;
    // left (garden) wall: x = xL, inward +x. u = -z
    const L = wallM(D.xL, 0, 1, 0);
    const winsG = [], winsU = [];
    for (const [z0, z1] of D.bays) {
      const u0 = -z0 + 0.85, u1 = -z1 - 0.85;
      winsG.push({ u0, u1, v0: 0.55, v1: 4.25, kind: 'window', cols: 3, transom: 3.25 });
      winsU.push({ u0: u0 + 0.2, u1: u1 - 0.2, v0: 6.3, v1: 10.6, kind: 'window', cols: 3, transom: 9.3 });
    }
    this.wall(L, -D.zF, -D.zB, [...winsG, ...winsU], 'left');

    // back wall z = zB, inward +z, u = x
    const B = wallM(0, D.zB, 0, 1);
    const backOpen = [
      { u0: -6.6, u1: -4.6, v0: 0, v1: 3.1, kind: 'door' },
      { u0: -1.0, u1: 1.0, v0: 0, v1: 3.1, kind: 'door' },
      { u0: 9.6, u1: 11.2, v0: 0, v1: 2.6, kind: 'elevator' },
      // 2F: arched opening from the back gallery into the guest-wing corridor (portal gallery-corridor)
      { u0: -2.2, u1: 0.2, v0: D.G, v1: D.G + 2.55, kind: 'arch' },
    ];
    this.wall(B, D.xL, D.xR, backOpen, 'back');

    // right wall x = xR, inward -x, u = z
    const Rr = wallM(D.xR, 0, -1, 0);
    const rOpen = [{ u0: -8.2, u1: -6.8, v0: 0, v1: 2.7, kind: 'door' }];
    for (const [z0, z1] of D.bays) rOpen.push({ u0: z1 + 1.05, u1: z0 - 1.05, v0: 6.6, v1: 10.4, kind: 'window', cols: 2, transom: 9.2, frosted: true });
    this.wall(Rr, D.zB, D.zF, rOpen, 'right');

    // front wall z = zF, inward -z, u = -x
    const F = wallM(0, D.zF, 0, -1);
    const fOpen = [
      { u0: -1.7, u1: 1.7, v0: 0, v1: 4.3, kind: 'entrance' },
      { u0: -6.6, u1: -3.8, v0: 0, v1: 4.3, kind: 'entrance' },
      { u0: 3.8, u1: 6.6, v0: 0, v1: 4.3, kind: 'entrance' },
      { u0: -6.4, u1: -3.8, v0: 6.2, v1: 10.6, kind: 'window', cols: 2, transom: 9.3 },
      { u0: -1.5, u1: 1.5, v0: 6.2, v1: 10.6, kind: 'window', cols: 3, transom: 9.3 },
      { u0: 3.8, u1: 6.4, v0: 6.2, v1: 10.6, kind: 'window', cols: 2, transom: 9.3 },
    ];
    this.wall(F, D.xR * -1 + 0, -D.xL, fOpen, 'front');
  }

  // Build a wall from u=ua..ub with openings & finishes. M = local frame.
  wall(Mw, ua, ub, openings, side) {
    const { b, M } = this;
    const t = D.wallT;
    const H = D.C + 0.3;
    // core: cut by openings — split into u-slices at opening boundaries
    const cuts = new Set([ua, ub]);
    for (const o of openings) { cuts.add(o.u0); cuts.add(o.u1); }
    const us = [...cuts].filter((u) => u >= ua && u <= ub).sort((a, b2) => a - b2);
    for (let i = 0; i < us.length - 1; i++) {
      const u0 = us[i], u1 = us[i + 1];
      if (u1 - u0 < 1e-4) continue;
      const mid = (u0 + u1) / 2;
      const holes = openings.filter((o) => o.u0 <= mid && o.u1 >= mid).sort((a, c) => a.v0 - c.v0);
      let v = 0;
      const solid = [];
      for (const h of holes) { if (h.v0 > v) solid.push([v, h.v0]); v = Math.max(v, h.v1); }
      if (v < H) solid.push([v, H]);
      for (const [v0, v1] of solid) {
        b.add(box(u1 - u0, v1 - v0, t, { bevel: 0, uvScale: 2.2 }), M.plaster, mul(Mw, (u0 + u1) / 2, (v0 + v1) / 2, -t / 2));
      }
    }
    // finishes per storey
    const zones = [
      { v0: 0, v1: 2.15, kind: 'wainscot', base: true },
      { v0: 2.15, v1: D.slabBot, kind: 'shinkabe', posts: 1.2, rails: [3.5] },
      { v0: D.G, v1: D.G + 1.3, kind: 'wainscot', base: true },
      { v0: D.G + 1.3, v1: D.C - 0.45, kind: 'shinkabe', posts: 1.2, rails: [D.G + 3.3, D.G + 4.7] },
    ];
    const solidIntervals = (v0, v1) => {
      let segs = [[ua, ub]];
      for (const o of openings) {
        if (o.v1 <= v0 || o.v0 >= v1) continue;
        const pad = 0.12; // casing width
        const next = [];
        for (const [s0, s1] of segs) {
          const c0 = o.u0 - pad, c1 = o.u1 + pad;
          if (c1 <= s0 || c0 >= s1) { next.push([s0, s1]); continue; }
          if (c0 > s0) next.push([s0, c0]);
          if (c1 < s1) next.push([c1, s1]);
        }
        segs = next;
      }
      return segs.filter(([a, c]) => c - a > 0.05);
    };
    for (const z of zones) {
      for (const [s0, s1] of solidIntervals(z.v0, z.v1)) {
        if (z.kind === 'wainscot') this.wainscot(Mw, s0, s1, z.v0, z.v1, z.base);
        else this.shinkabe(Mw, s0, s1, z.v0, z.v1, z.posts, z.rails);
      }
    }
    // band at gallery-floor level & crown at ceiling, continuous
    const crown = PROFILES.crown(1.1);
    b.add(sweep(crown, [V3(ua, 0, 0), V3(ub, 0, 0)], { up: V3(0, 1, 0) }), M.woodDark, mul(Mw, 0, D.C - 0.297, 0));
    // openings
    for (const o of openings) {
      if (o.kind === 'window') this.windowUnit(Mw, o, side);
      else if (o.kind === 'door') this.doorway(Mw, o);
      else if (o.kind === 'entrance') this.entrance(Mw, o);
      else if (o.kind === 'elevator') this.elevator(Mw, o);
      else if (o.kind === 'arch') this.archway(Mw, o);
    }
  }

  wainscot(Mw, u0, u1, v0, v1, base) {
    const { b, M } = this;
    const L = u1 - u0;
    // backer
    b.add(box(L, v1 - v0, 0.025, { bevel: 0, uvScale: 1.4 }), M.woodDark, mul(Mw, (u0 + u1) / 2, (v0 + v1) / 2, 0.0125));
    // raised panels
    const n = Math.max(1, Math.round(L / 0.85));
    const stile = 0.1, rail = 0.12;
    const pw = (L - (n + 1) * stile) / n;
    const ph = (v1 - v0) - (base ? 0.2 : 0) - rail * 2 - 0.08;
    if (pw > 0.12 && ph > 0.15) {
      const shape = roundedRectShape(pw - 0.02, ph - 0.02, 0.01);
      const pg = extrude(shape, 0.004, { bevel: 0.018, bevelSeg: 3, uvScale: 1.2, grain: 'y' });
      const vy = v0 + (base ? 0.2 : 0) + rail + ph / 2;
      for (let i = 0; i < n; i++) {
        const uc = u0 + stile + pw / 2 + i * (pw + stile);
        b.add(pg, M.wood, mul(Mw, uc, vy, 0.025));
        // panel mould
        const pm = PROFILES.smallOgee(0.35);
        const path = [V3(-pw / 2, -ph / 2, 0), V3(pw / 2, -ph / 2, 0), V3(pw / 2, ph / 2, 0), V3(-pw / 2, ph / 2, 0)];
        const mg = sweep(pm.map(([x, y]) => [-x, y]), path, { closed: true, up: V3(0, 0, 1) });
        b.add(mg, M.woodDark, mul(Mw, uc, vy, 0.025));
      }
    }
    if (base) {
      const bb = PROFILES.baseboard(0.2);
      b.add(sweep(bb.map(([x, y]) => [-y, x]), [V3(u0, 0, 0), V3(u1, 0, 0)], { up: V3(0, 0, 1), capStart: true, capEnd: true }), M.woodDark, mul(Mw, 0, v0, 0.025));
    }
    // cap rail
    const cr = PROFILES.chairRail();
    b.add(sweep(cr.map(([x, y]) => [-y, x]), [V3(u0, 0, 0), V3(u1, 0, 0)], { up: V3(0, 0, 1), capStart: true, capEnd: true }), M.woodDark, mul(Mw, 0, v1 - 0.065, 0.025));
  }

  shinkabe(Mw, u0, u1, v0, v1, postPitch, rails) {
    const { b, M } = this;
    const L = u1 - u0;
    const n = Math.max(1, Math.round(L / postPitch));
    const pw = 0.13;
    for (let i = 0; i <= n; i++) {
      const u = THREE.MathUtils.clamp(u0 + (L * i) / n, u0 + pw / 2, u1 - pw / 2);
      b.add(box(pw, v1 - v0, 0.05, { bevel: 0.006, uvScale: 1.6, grain: 'y' }), M.woodDark, mul(Mw, u, (v0 + v1) / 2, 0.025));
    }
    for (const rv of [v0 + 0.05, ...rails, v1 - 0.05]) {
      if (rv <= v0 || rv >= v1) continue;
      b.add(box(L, 0.11, 0.055, { bevel: 0.006, uvScale: 1.6, grain: 'x' }), M.woodDark, mul(Mw, (u0 + u1) / 2, rv, 0.028));
    }
  }

  // casing around an opening on the wall face (3 sides) + reveals
  casing(Mw, o, { sill = true } = {}) {
    const { b, M } = this;
    const t = D.wallT;
    const cw = 0.14;
    const prof = [[0, 0], [0.012, 0], [0.018, 0.02], [0.026, 0.03], [0.026, 0.07], [0.034, 0.08], [0.036, cw - 0.015], [0.03, cw], [0, cw]];
    // profile: px = out from wall (w), py = lateral (away from opening)
    const pr = prof.map(([w, l]) => [l, w]);
    const pts = [V3(o.u1, o.v0, 0), V3(o.u1, o.v1, 0), V3(o.u0, o.v1, 0), V3(o.u0, o.v0, 0)];
    // sweep needs side = outward from opening: walk the opening anti-clockwise seen from room
    const g = sweep(pr.map(([l, w]) => [l, w]), pts, { up: V3(0, 0, 1), capStart: true, capEnd: true });
    b.add(g, M.woodDark, Mw.clone().multiply(mat(0, 0, 0.005)));
    // reveals (jambs/head/sill lining)
    const W = o.u1 - o.u0, Hh = o.v1 - o.v0;
    b.add(box(0.03, Hh, t, { bevel: 0, uvScale: 1.5, grain: 'y' }), M.wood, mul(Mw, o.u0 + 0.015, (o.v0 + o.v1) / 2, -t / 2));
    b.add(box(0.03, Hh, t, { bevel: 0, uvScale: 1.5, grain: 'y' }), M.wood, mul(Mw, o.u1 - 0.015, (o.v0 + o.v1) / 2, -t / 2));
    b.add(box(W, 0.03, t, { bevel: 0, uvScale: 1.5 }), M.wood, mul(Mw, (o.u0 + o.u1) / 2, o.v1 - 0.015, -t / 2));
    // head ornament: cornice over the casing
    b.add(box(W + cw * 2 + 0.12, 0.09, 0.09, { bevel: 0.01 }), M.woodDark, mul(Mw, (o.u0 + o.u1) / 2, o.v1 + cw + 0.045, 0.045));
    b.add(sweep(PROFILES.smallOgee(0.9).map(([x, y]) => [-y, x]), [V3(o.u0 - cw - 0.04, 0, 0), V3(o.u1 + cw + 0.04, 0, 0)], { up: V3(0, 0, 1), capStart: true, capEnd: true }), M.woodDark, mul(Mw, 0, o.v1 + cw + 0.09, 0.0));
  }

  // Round-headed opening through the full wall: plaster spandrels, wooden soffit lining, moulded
  // architraves on both faces and a carved keystone on the lobby side.
  archway(Mw, o) {
    const { b, M } = this;
    const t = D.wallT;
    const r = (o.u1 - o.u0) / 2, uc = (o.u0 + o.u1) / 2, spring = o.v1 - r;
    const sh = new THREE.Shape();
    sh.moveTo(o.u0, spring); sh.lineTo(o.u0, o.v1 + 0.001); sh.lineTo(o.u1, o.v1 + 0.001); sh.lineTo(o.u1, spring);
    sh.absarc(uc, spring, r, 0, Math.PI, false);
    let sp = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false, curveSegments: 48 });
    sp = clean(sp); projectUV(sp, 2.2, 'x');
    b.add(sp, M.plaster, mul(Mw, 0, 0, -t));
    const arcPts = (rr, n = 40) => {
      const pts = [V3(uc + rr, o.v0, 0), V3(uc + rr, spring, 0)];
      for (let i = 1; i < n; i++) { const a = (i / n) * Math.PI; pts.push(V3(uc + Math.cos(a) * rr, spring + Math.sin(a) * rr, 0)); }
      pts.push(V3(uc - rr, spring, 0), V3(uc - rr, o.v0, 0));
      return pts;
    };
    // soffit & jamb lining (wood)
    b.add(sweep([[-0.028, -t], [0, -t], [0, 0], [-0.028, 0]], arcPts(r), { up: V3(0, 0, 1), uvScale: 1.5 }), M.wood, Mw.clone());
    // architraves on both faces
    const cw = 0.15;
    const prof = [[0, 0], [0.014, 0], [0.02, 0.022], [0.03, 0.034], [0.03, 0.08], [0.04, 0.092], [0.042, cw - 0.016], [0.034, cw], [0, cw]].map(([w, l]) => [l, w]);
    const back = Mw.clone().multiply(mat(0, 0, -t, 0, Math.PI, 0));
    b.add(sweep(prof, arcPts(r), { up: V3(0, 0, 1), capStart: true, capEnd: true }), M.woodDark, Mw.clone().multiply(mat(0, 0, 0.004)));
    const mirrored = arcPts(r).map((p) => V3(-p.x, p.y, 0)).reverse();
    b.add(sweep(prof, mirrored, { up: V3(0, 0, 1), capStart: true, capEnd: true }), M.woodDark, back.clone().multiply(mat(0, 0, 0.004)));
    // keystone with a carved rosette (lobby face)
    const ks = new THREE.Shape();
    ks.moveTo(-0.11, 0); ks.lineTo(0.11, 0); ks.lineTo(0.15, 0.32); ks.lineTo(-0.15, 0.32); ks.lineTo(-0.11, 0);
    const kg = extrude(ks, 0.06, { bevel: 0.01, bevelSeg: 2, uvScale: 0.6, grain: 'y' });
    b.add(kg, M.woodDark, mul(Mw, uc, o.v1 - 0.05, 0.0));
    b.add(lathe(smoothProfile([[0.001, 0.016], [0.03, 0.014], [0.05, 0.006], [0.055, 0]], 8), 20), M.gold, mul(Mw, uc, o.v1 + 0.11, 0.07, Math.PI / 2, 0, 0));
    // plinth blocks at the foot of each architrave
    for (const u of [o.u0 - cw / 2, o.u1 + cw / 2]) {
      b.add(box(cw + 0.03, 0.24, 0.05, { bevel: 0.006, uvScale: 0.6, grain: 'y' }), M.woodDark, mul(Mw, u, o.v0 + 0.12, 0.025));
      b.add(box(cw + 0.03, 0.24, 0.05, { bevel: 0.006, uvScale: 0.6, grain: 'y' }), M.woodDark, back.clone().multiply(mat(-u, o.v0 + 0.12, 0.025)));
    }
  }

  windowUnit(Mw, o, side) {
    const { b, M } = this;
    const t = D.wallT;
    const W = o.u1 - o.u0, H = o.v1 - o.v0;
    const uc = (o.u0 + o.u1) / 2;
    this.casing(Mw, o);
    // sill (stool) & apron
    b.add(box(W + 0.36, 0.05, t * 0.6 + 0.16, { bevel: 0.012, uvScale: 1.2 }), M.woodDark, mul(Mw, uc, o.v0 - 0.025, -t * 0.3 + 0.08));
    b.add(box(W + 0.2, 0.12, 0.03, { bevel: 0.006 }), M.woodDark, mul(Mw, uc, o.v0 - 0.11, 0.015));
    b.add(box(W, 0.03, t, { bevel: 0 }), M.wood, mul(Mw, uc, o.v0 + 0.015, -t / 2));
    // below-sill raised panel (ground floor)
    const floorV = o.v0 > D.G ? D.G : 0;
    if (o.v0 - floorV > 0.3) this.wainscot(Mw, o.u0 - 0.12, o.u1 + 0.12, floorV, o.v0 - 0.15, true);
    // frame at depth: sash plane
    const fw = -t * 0.55; // frame plane (w)
    const fd = 0.12;
    const fr = (u, v, w_, h_, d_ = fd) => b.add(box(w_, h_, d_, { bevel: 0.006, uvScale: 1.2, grain: w_ > h_ ? 'x' : 'y' }), M.woodDark, mul(Mw, u, v, fw));
    fr(o.u0 + 0.05, (o.v0 + o.v1) / 2, 0.1, H);
    fr(o.u1 - 0.05, (o.v0 + o.v1) / 2, 0.1, H);
    fr(uc, o.v1 - 0.05, W, 0.1);
    fr(uc, o.v0 + 0.05, W, 0.1);
    const cols = o.cols || 3;
    const innerW = W - 0.1;
    for (let i = 1; i < cols; i++) fr(o.u0 + 0.05 + (innerW * i) / cols, (o.v0 + o.v1) / 2, 0.085, H - 0.1, 0.13);
    const tr = o.transom || o.v1;
    if (tr < o.v1) fr(uc, tr, W - 0.1, 0.1, 0.13);
    // muntins: upper lights 2x3 small panes per column, lower lights 1 horizontal bar
    const mw = 0.028;
    for (let i = 0; i < cols; i++) {
      const cu0 = o.u0 + 0.05 + (innerW * i) / cols, cu1 = o.u0 + 0.05 + (innerW * (i + 1)) / cols;
      const cuc = (cu0 + cu1) / 2;
      if (tr < o.v1) {
        // transom: 3 vertical x 2 horizontal
        for (let k = 1; k < 3; k++) fr(cu0 + ((cu1 - cu0) * k) / 3, (tr + o.v1) / 2, mw, o.v1 - tr - 0.1, 0.05);
        fr(cuc, (tr + o.v1) / 2, cu1 - cu0, mw, 0.05);
      }
      // lower: two horizontal bars, one vertical
      const lv0 = o.v0 + 0.1, lv1 = tr - 0.05;
      for (let k = 1; k < 3; k++) fr(cuc, lv0 + ((lv1 - lv0) * k) / 3, cu1 - cu0, mw, 0.05);
      fr(cuc, (lv0 + lv1) / 2, mw, lv1 - lv0, 0.05);
    }
    // glass
    const glass = new THREE.PlaneGeometry(W - 0.1, H - 0.1);
    b.add(glass, o.frosted ? M.windowGlass : M.windowGlass, mul(Mw, uc, (o.v0 + o.v1) / 2, fw));
    this.windowLights.push({ M: Mw.clone(), o, side });
  }

  doorway(Mw, o) {
    const { b, M } = this;
    const t = D.wallT;
    this.casing(Mw, o, { sill: false });
    const W = o.u1 - o.u0, H = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2;
    // a short corridor beyond: floor, walls and a warm-lit end wall
    const depth = 4;
    b.add(box(W, 0.02, depth, { bevel: 0 }), M.carpetPlain, mul(Mw, uc, 0.01, -t - depth / 2));
    b.add(box(0.1, H + 0.6, depth, { bevel: 0 }), M.plaster, mul(Mw, o.u0 - 0.05, H / 2, -t - depth / 2));
    b.add(box(0.1, H + 0.6, depth, { bevel: 0 }), M.plaster, mul(Mw, o.u1 + 0.05, H / 2, -t - depth / 2));
    b.add(box(W + 0.2, 0.1, depth, { bevel: 0 }), M.plaster, mul(Mw, uc, H + 0.05, -t - depth / 2));
    b.add(box(W + 0.2, H + 0.6, 0.1, { bevel: 0 }), M.corridorGlow, mul(Mw, uc, H / 2, -t - depth));
    // wainscot inside corridor
    b.add(box(0.03, 1.1, depth, { bevel: 0, uvScale: 1.3 }), M.woodDark, mul(Mw, o.u0 + 0.015, 0.55, -t - depth / 2));
    b.add(box(0.03, 1.1, depth, { bevel: 0, uvScale: 1.3 }), M.woodDark, mul(Mw, o.u1 - 0.015, 0.55, -t - depth / 2));
    // transom lattice above the opening (kumiko-like)
    this.lanternSpots.push({ M: Mw.clone(), u: uc, v: H - 0.2, w: -t - depth * 0.5, corridor: true });
  }

  entrance(Mw, o) {
    const { b, M } = this;
    const t = D.wallT;
    this.casing(Mw, o, { sill: false });
    const W = o.u1 - o.u0, H = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2;
    const fw = -t * 0.5;
    const doorH = 3.2;
    const fr = (u, v, w_, h_, d_ = 0.12, m = M.woodDark) => b.add(box(w_, h_, d_, { bevel: 0.006, uvScale: 1.2, grain: w_ > h_ ? 'x' : 'y' }), m, mul(Mw, u, v, fw));
    fr(uc, doorH + 0.06, W, 0.14, 0.16);
    // double doors: stiles, rails, glazed
    const leaves = 2;
    const lw = W / leaves;
    for (let i = 0; i < leaves; i++) {
      const lu0 = o.u0 + i * lw, lu1 = lu0 + lw, luc = (lu0 + lu1) / 2;
      fr(lu0 + 0.06, doorH / 2, 0.12, doorH, 0.07);
      fr(lu1 - 0.06, doorH / 2, 0.12, doorH, 0.07);
      fr(luc, 0.2, lw, 0.4, 0.07);
      fr(luc, doorH - 0.08, lw, 0.16, 0.07);
      fr(luc, 1.05, lw, 0.1, 0.07);
      // raised kick panel
      const kp = extrude(roundedRectShape(lw - 0.32, 0.45, 0.01), 0.004, { bevel: 0.015 });
      b.add(kp, M.wood, mul(Mw, luc, 0.67, fw + 0.02));
      b.add(kp, M.wood, mul(Mw, luc, 0.67, fw - 0.02, 0, Math.PI, 0));
      // muntins
      for (let k = 1; k < 3; k++) fr(lu0 + 0.12 + ((lw - 0.24) * k) / 3, (1.1 + doorH - 0.16) / 2, 0.025, doorH - 1.26, 0.04);
      for (let k = 1; k < 4; k++) fr(luc, 1.1 + ((doorH - 1.26) * k) / 4, lw - 0.24, 0.025, 0.04);
      b.add(new THREE.PlaneGeometry(lw - 0.24, doorH - 1.25), M.windowGlass, mul(Mw, luc, (1.1 + doorH - 0.16) / 2, fw));
      // brass push bars
      const bar = new THREE.CylinderGeometry(0.018, 0.018, 0.9, 12);
      const bx = i === 0 ? lu1 - 0.22 : lu0 + 0.22;
      b.add(bar, M.brass, mul(Mw, bx, 1.15, fw + 0.12));
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), M.brass, mul(Mw, bx, 1.5, fw + 0.07, Math.PI / 2));
      b.add(new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8), M.brass, mul(Mw, bx, 0.8, fw + 0.07, Math.PI / 2));
      b.add(box(lw - 0.04, 0.18, 0.008, { bevel: 0.002 }), M.brass, mul(Mw, luc, 0.1, fw + 0.04));
    }
    // transom glazing
    const tv0 = doorH + 0.13, tv1 = o.v1;
    for (let k = 1; k < 6; k++) fr(o.u0 + (W * k) / 6, (tv0 + tv1) / 2, 0.03, tv1 - tv0, 0.05);
    b.add(new THREE.PlaneGeometry(W, tv1 - tv0), M.windowGlass, mul(Mw, uc, (tv0 + tv1) / 2, fw));
    // vestibule beyond (simple porch floor)
    b.add(box(W + 0.4, 0.04, 3, { bevel: 0 }), M.stone, mul(Mw, uc, -0.02, -t - 1.5));
    this.windowLights.push({ M: Mw.clone(), o, side: 'front' });
  }

  elevator(Mw, o) {
    const { b, M } = this;
    const W = o.u1 - o.u0, H = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2;
    this.casing(Mw, o, { sill: false });
    // brass doors with engraved panels
    for (let i = 0; i < 2; i++) {
      const du = o.u0 + W * (i + 0.5) / 2;
      b.add(box(W / 2 - 0.01, H, 0.04, { bevel: 0.004 }), M.brassDark, mul(Mw, du, H / 2, -0.12));
      for (let k = 0; k < 3; k++) {
        const pg = extrude(roundedRectShape(W / 2 - 0.2, 0.55, 0.02), 0.002, { bevel: 0.006 });
        b.add(pg, M.brass, mul(Mw, du, 0.5 + k * 0.75, -0.1));
      }
    }
    // floor indicator dial (semicircle) above the door
    b.add(new THREE.TorusGeometry(0.31, 0.022, 10, 48, Math.PI), M.brass, mul(Mw, uc, o.v1 + 0.45, 0.07));
    b.add(box(0.7, 0.04, 0.05, { bevel: 0.01 }), M.brass, mul(Mw, uc, o.v1 + 0.44, 0.06));
    b.add(new THREE.CircleGeometry(0.28, 48, 0, Math.PI), M.clockFace, mul(Mw, uc, o.v1 + 0.45, 0.075));
    b.add(box(0.012, 0.24, 0.006, { bevel: 0 }), M.dial, mul(Mw, uc + 0.05, o.v1 + 0.56, 0.08, 0, 0, -0.4));
    // call button plate
    b.add(box(0.12, 0.22, 0.01, { bevel: 0.003 }), M.brass, mul(Mw, o.u1 + 0.3, 1.15, 0.02));
    b.add(new THREE.SphereGeometry(0.018, 16, 8), M.globeGlass, mul(Mw, o.u1 + 0.3, 1.18, 0.03));
  }

  // ---------------------------------------------------------------- columns
  columnPositions() {
    const pos = [];
    for (const x of [D.vL, D.vR]) for (const z of [11.55, ...D.sideColZ]) pos.push([x, z]);
    for (const x of D.backColX) pos.push([x, D.vB]);
    return pos;
  }

  columns() {
    for (const [x, z] of this.columnPositions()) this.column(x, z);
  }

  column(x, z) {
    const { b, M } = this;
    const w = D.colW;
    const C = mat(x, 0, z);
    const at = (...a) => C.clone().multiply(mat(...a));
    // green marble plinth + dado
    b.add(box(w + 0.16, 0.14, w + 0.16, { bevel: 0.01, uvScale: 0.9 }), M.greenMarble, at(0, 0.07, 0));
    b.add(box(w + 0.1, 1.42, w + 0.1, { bevel: 0.008, uvScale: 0.9, grain: 'y' }), M.greenMarble, at(0, 0.14 + 0.71, 0));
    const sq = (s) => [V3(-s, 0, -s), V3(-s, 0, s), V3(s, 0, s), V3(s, 0, -s)];
    // marble cap moulding (cyma) and brass bead
    b.add(sweep(PROFILES.smallOgee(1.2).map(([a, c]) => [a, c]), sq(w / 2 + 0.05), { closed: true }), M.greenMarble, at(0, 1.56, 0));
    b.add(sweep([[0, 0], [0.012, 0.004], [0.016, 0.015], [0.012, 0.026], [0, 0.03]], sq(w / 2 + 0.05), { closed: true }), M.brass, at(0, 1.62, 0));
    b.add(sweep([[0, 0], [0.03, 0], [0.03, 0.02], [0.01, 0.05], [0, 0.05]], sq(w / 2 + 0.05), { closed: true }), M.greenMarble, at(0, 0.14, 0));
    // wood shaft, ground storey
    const s0 = 1.6, s1 = D.fasciaBot - 0.3;
    this.shaft(C, s0, s1, w);
    // capital with corbels at gallery fascia
    b.add(box(w + 0.12, 0.28, w + 0.12, { bevel: 0.01, uvScale: 1.2 }), M.woodDark, at(0, s1 + 0.14, 0));
    b.add(sweep(PROFILES.smallOgee(1.4), sq(w / 2 + 0.06), { closed: true }), M.woodDark, at(0, s1 + 0.28, 0));
    b.add(box(w, D.G - s1 - 0.35, w, { bevel: 0.004, uvScale: 1.6, grain: 'y' }), M.woodDark, at(0, (s1 + 0.35 + D.G) / 2, 0));
    // corbel brackets (S-curve) on the 4 sides
    const cs = new THREE.Shape();
    cs.moveTo(0, 0); cs.lineTo(0, 0.55); cs.lineTo(0.34, 0.55); cs.lineTo(0.34, 0.45);
    cs.bezierCurveTo(0.2, 0.42, 0.24, 0.2, 0.12, 0.12); cs.bezierCurveTo(0.06, 0.08, 0.04, 0.02, 0, 0);
    const cg = extrude(cs, 0.16, { bevel: 0.012, bevelSeg: 2, uvScale: 1, grain: 'y' });
    cg.translate(0, 0, -0.08);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      b.add(cg, M.woodDark, at(Math.sin(a) * (w / 2 + 0.06), s1 + 0.28 - 0.55 + 0.27, Math.cos(a) * (w / 2 + 0.06), 0, a - Math.PI / 2, 0));
      // brass rosette on corbel
      b.add(lathe(smoothProfile([[0, 0.03], [0.04, 0.028], [0.06, 0.015], [0.065, 0]], 10), 24), M.brass, at(Math.sin(a) * (w / 2 + 0.06), s1 - 0.12, Math.cos(a) * (w / 2 + 0.06), 0, a, 0).multiply(mat(0, 0, 0, Math.PI / 2, 0, 0)));
    }
    // upper storey shaft
    const u0 = D.G + 0.02, u1 = D.C - 0.85;
    b.add(box(w + 0.06, 0.18, w + 0.06, { bevel: 0.008 }), M.woodDark, at(0, u0 + 0.09, 0));
    this.shaft(C, u0 + 0.18, u1, w);
    b.add(box(w + 0.14, 0.3, w + 0.14, { bevel: 0.01 }), M.woodDark, at(0, u1 + 0.15, 0));
    b.add(sweep(PROFILES.crown(0.8), sq(w / 2 + 0.07), { closed: true }), M.woodDark, at(0, u1 + 0.3, 0));
    b.add(box(w, D.C - u1 - 0.3, w, { bevel: 0 }), M.woodDark, at(0, (u1 + 0.3 + D.C) / 2, 0));
    this.colliders.push({ x0: x - w / 2 - 0.1, x1: x + w / 2 + 0.1, z0: z - w / 2 - 0.1, z1: z + w / 2 + 0.1 });
    // sconce positions on void-facing sides
    const faces = [];
    if (Math.abs(x) === 8 && z < 11) faces.push([-Math.sign(x), 0]);
    if (z === D.vB && Math.abs(x) < 8) faces.push([0, 1]);
    for (const [fx, fz] of faces) this.sconceSpots.push({ pos: V3(x + fx * (w / 2 + 0.05), 3.15, z + fz * (w / 2 + 0.05)), n: V3(fx, 0, fz) });
  }

  // panelled square shaft with brass corner fittings
  shaft(C, y0, y1, w) {
    const { b, M } = this;
    const at = (...a) => C.clone().multiply(mat(...a));
    const h = y1 - y0, yc = (y0 + y1) / 2;
    b.add(box(w - 0.06, h, w - 0.06, { bevel: 0, uvScale: 1.6, grain: 'y' }), M.woodDark, at(0, yc, 0));
    const st = 0.13; // stile width
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const F = at(0, 0, 0, 0, a, 0);
      const f = (...q) => F.clone().multiply(mat(...q));
      // stiles at the corners of each face
      b.add(box(st, h, 0.04, { bevel: 0.006, uvScale: 1.6, grain: 'y' }), M.woodDark, f(-w / 2 + st / 2, yc, w / 2 - 0.02));
      b.add(box(st, h, 0.04, { bevel: 0.006, uvScale: 1.6, grain: 'y' }), M.woodDark, f(w / 2 - st / 2, yc, w / 2 - 0.02));
      b.add(box(w - 2 * st, 0.16, 0.04, { bevel: 0.006 }), M.woodDark, f(0, y0 + 0.08, w / 2 - 0.02));
      b.add(box(w - 2 * st, 0.16, 0.04, { bevel: 0.006 }), M.woodDark, f(0, y1 - 0.08, w / 2 - 0.02));
      // recessed panel with raised field
      const pw = w - 2 * st - 0.04, ph = h - 0.36;
      const pg = extrude(roundedRectShape(pw - 0.05, ph - 0.05, 0.01), 0.003, { bevel: 0.02, bevelSeg: 2, uvScale: 1.4, grain: 'y' });
      b.add(pg, M.wood, f(0, yc, w / 2 - 0.045));
      const pm = PROFILES.smallOgee(0.3);
      b.add(sweep(pm.map(([x2, y2]) => [-x2, y2]), [V3(-pw / 2, -ph / 2, 0), V3(pw / 2, -ph / 2, 0), V3(pw / 2, ph / 2, 0), V3(-pw / 2, ph / 2, 0)], { closed: true, up: V3(0, 0, 1) }), M.woodDark, f(0, yc, w / 2 - 0.05));
      // brass corner fittings (kazari-kanagu) top & bottom
      for (const [yy, sgn] of [[y0 + 0.05, 1], [y1 - 0.05, -1]]) {
        const plate = new THREE.Shape();
        plate.moveTo(0, 0); plate.lineTo(0.09, 0); plate.quadraticCurveTo(0.075, 0.02, 0.07, 0.045); plate.quadraticCurveTo(0.03, 0.05, 0.025, 0.07);
        plate.quadraticCurveTo(0.02, 0.08, 0, 0.09); plate.lineTo(0, 0);
        const pgeo = extrude(plate, 0.002, { bevel: 0.002, bevelSeg: 1 });
        b.add(pgeo, M.brass, f(-w / 2 + 0.002, yy, w / 2 + 0.004, 0, 0, sgn > 0 ? 0 : -Math.PI / 2).multiply(mat(0, 0, 0, 0, 0, 0, 1, sgn > 0 ? 1 : 1)));
        b.add(pgeo, M.brass, f(w / 2 - 0.002, yy, w / 2 + 0.004, 0, 0, sgn > 0 ? Math.PI / 2 : Math.PI));
        // rivets
        for (const du of [-w / 2 + 0.04, w / 2 - 0.04]) b.add(new THREE.SphereGeometry(0.009, 8, 6), M.brass, f(du, yy + sgn * 0.04, w / 2 + 0.008));
      }
    }
  }

  // ---------------------------------------------------------------- gallery slabs & fascia
  gallerySlabs() {
    const { b, M } = this;
    const th = D.G - D.slabBot;
    const slabs = [
      [D.xL, D.vL, D.zB, D.zF], // left
      [D.vR, D.xR, D.zB, D.zF], // right
      [D.vL, D.vR, D.zB, D.vB], // back
    ];
    for (const [x0, x1, z0, z1] of slabs) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      b.add(box(x1 - x0, th, z1 - z0, { bevel: 0, uvScale: 2.5 }), M.ceilingPanel, mat(cx, (D.G + D.slabBot) / 2, cz));
      b.add(box(x1 - x0, 0.02, z1 - z0, { bevel: 0, uvScale: 1.2 }), M.carpetPlain, mat(cx, D.G + 0.01, cz));
    }
    // soffit beams (ground-floor aisle ceilings): transverse at columns + 2 between
    const soffitBeam = (x0, x1, z0, z1) => {
      const along = Math.abs(x1 - x0) > Math.abs(z1 - z0) ? 'x' : 'z';
      b.add(box(Math.abs(x1 - x0), 0.32, Math.abs(z1 - z0), { bevel: 0.008, uvScale: 1.6, grain: along }), M.woodDark, mat((x0 + x1) / 2, D.slabBot - 0.16, (z0 + z1) / 2));
    };
    const zs = [11.55, ...D.sideColZ];
    for (const z of zs) {
      soffitBeam(D.xL, D.vL, z - 0.17, z + 0.17);
      soffitBeam(D.vR, D.xR, z - 0.17, z + 0.17);
    }
    for (let i = 0; i < zs.length - 1; i++) {
      for (let k = 1; k < 3; k++) {
        const z = zs[i] + ((zs[i + 1] - zs[i]) * k) / 3;
        soffitBeam(D.xL, D.vL, z - 0.07, z + 0.07);
        soffitBeam(D.vR, D.xR, z - 0.07, z + 0.07);
      }
    }
    for (const x of [-10.75, 11]) soffitBeam(x - 0.08, x + 0.08, D.zB, D.zF);
    for (const x of [-8, ...D.backColX, 8]) soffitBeam(x - 0.15, x + 0.15, D.zB, D.vB);
    for (const z of [-11.5]) soffitBeam(D.vL, D.vR, z - 0.08, z + 0.08);
    // gold bosses at soffit beam crossings
    const boss = lathe(smoothProfile([[0, -0.04], [0.05, -0.035], [0.08, -0.015], [0.09, 0]], 12), 24);
    for (const z of zs) for (const x of [-10.75, 11]) b.add(boss, M.gold, mat(x, D.slabBot - 0.32, z));

    // fascia along void edges: left/right (z from vB to zF), back (x from vL to vR)
    this.fascia(D.vL, D.zF, D.vL, D.vB, 1);
    this.fascia(D.vR, D.vB, D.vR, D.zF, 1);
    this.fascia(D.vL, D.vB, D.stair.x0 - 0.1, D.vB, 1);
    this.fascia(D.stair.x1 + 0.1, D.vB, D.vR, D.vB, 1);
  }

  fascia(xa, za, xb, zb) {
    const { b, M } = this;
    const L = Math.hypot(xb - xa, zb - za);
    const dir = V3(xb - xa, 0, zb - za).normalize();
    const ang = Math.atan2(-dir.z, dir.x);
    const F = mat(xa, 0, za, 0, ang, 0); // local x along fascia; local z = normal
    const f = (...q) => F.clone().multiply(mat(...q));
    const h = D.G - D.fasciaBot, yc = (D.G + D.fasciaBot) / 2, th = 0.46;
    b.add(box(L, h, th, { bevel: 0.006, uvScale: 1.8 }), M.woodDark, f(L / 2, yc, 0));
    // panels & medallions between columns on both faces
    const n = Math.max(1, Math.round(L / 2.65));
    for (const side of [1, -1]) {
      for (let i = 0; i < n; i++) {
        const uc = (L * (i + 0.5)) / n;
        const pw = L / n - 0.9 - 0.25, ph = h - 0.32;
        if (pw < 0.3) continue;
        const pg = extrude(roundedRectShape(pw, ph, 0.02), 0.004, { bevel: 0.022, bevelSeg: 3, uvScale: 1.5 });
        b.add(pg, M.wood, f(uc, yc, side * th / 2, 0, side > 0 ? 0 : Math.PI, 0));
        const pm = PROFILES.smallOgee(0.45);
        b.add(sweep(pm.map(([x2, y2]) => [-x2, y2]), [V3(-pw / 2 - 0.02, -ph / 2 - 0.02, 0), V3(pw / 2 + 0.02, -ph / 2 - 0.02, 0), V3(pw / 2 + 0.02, ph / 2 + 0.02, 0), V3(-pw / 2 - 0.02, ph / 2 + 0.02, 0)], { closed: true, up: V3(0, 0, 1) }), M.woodDark, f(uc, yc, side * th / 2, 0, side > 0 ? 0 : Math.PI, 0));
        if (side > 0 || true) this.medallion(f(uc, yc, side * (th / 2 + 0.04), 0, side > 0 ? 0 : Math.PI, 0), 0.22);
      }
      // bottom bead & top moulding
      b.add(sweep([[0, 0], [0.03, 0], [0.045, 0.02], [0.04, 0.04], [0.02, 0.06], [0, 0.06]].map(([a, c]) => [a, c]), [V3(0, 0, 0), V3(L, 0, 0)], { up: V3(0, 1, 0), capStart: true, capEnd: true }), M.woodDark, f(0, D.fasciaBot, side * th / 2, 0, side > 0 ? 0 : 0, 0).multiply(side > 0 ? mat() : mat(L, 0, 0, 0, Math.PI, 0)));
      const crown = PROFILES.crown(0.55);
      b.add(sweep(crown.map(([a, c]) => [a, c - 0.15]), [V3(0, 0, 0), V3(L, 0, 0)], { capStart: true, capEnd: true }), M.woodDark, f(0, D.G - 0.0, side * th / 2).multiply(side > 0 ? mat() : mat(L, 0, 0, 0, Math.PI, 0)));
    }
    // dentil course under the top moulding (void side only)
    const dent = box(0.05, 0.07, 0.04, { bevel: 0.003 });
    for (let u = 0.1; u < L - 0.05; u += 0.11) b.add(dent, M.woodDark, f(u, D.G - 0.2, th / 2 + 0.02));
  }

  medallion(Mx, r) {
    const { b, M } = this;
    // stepped gold disc with petals (family crest-like rosette)
    b.add(lathe(smoothProfile([[0, 0.05], [r * 0.3, 0.048], [r * 0.6, 0.035], [r * 0.85, 0.02], [r, 0.008], [r, 0]], 12), 32), M.gold, Mx.clone().multiply(mat(0, 0, 0, Math.PI / 2, 0, 0)));
    const petal = new THREE.Shape();
    petal.moveTo(0, 0); petal.quadraticCurveTo(r * 0.28, r * 0.5, 0, r * 0.95); petal.quadraticCurveTo(-r * 0.28, r * 0.5, 0, 0);
    const pg = extrude(petal, 0.006, { bevel: 0.006, bevelSeg: 2 });
    for (let k = 0; k < 8; k++) b.add(pg, M.brass, Mx.clone().multiply(mat(0, 0, 0.03, 0, 0, (k * Math.PI) / 4)).multiply(mat(0, r * 0.15, 0)));
    b.add(new THREE.SphereGeometry(r * 0.2, 16, 8), M.gold, Mx.clone().multiply(mat(0, 0, 0.045, 0, 0, 0, 1, 1, 0.5)));
  }

  // ---------------------------------------------------------------- balustrades
  balustrades() {
    const st = D.stair;
    const runs = [
      [[D.vL, D.zF - 0.02], [D.vL, D.vB]],
      [[D.vL, D.vB], [st.x0 - 0.12, D.vB]],
      [[st.x1 + 0.12, D.vB], [D.vR, D.vB]],
      [[D.vR, D.vB], [D.vR, D.zF - 0.02]],
    ];
    const cols = this.columnPositions();
    for (const [[xa, za], [xb, zb]] of runs) {
      // split at columns
      const L = Math.hypot(xb - xa, zb - za);
      const dx = (xb - xa) / L, dz = (zb - za) / L;
      const stops = [0, L];
      for (const [cx, cz] of cols) {
        const t = (cx - xa) * dx + (cz - za) * dz;
        const off = Math.abs((cx - xa) * dz - (cz - za) * dx);
        if (off < 0.05 && t > -0.5 && t < L + 0.5) { stops.push(t - D.colW / 2, t + D.colW / 2); }
      }
      stops.sort((a, c) => a - c);
      const segs = [];
      let cur = 0;
      const blocked = (t) => cols.some(([cx, cz]) => {
        const tt = (cx - xa) * dx + (cz - za) * dz;
        const off = Math.abs((cx - xa) * dz - (cz - za) * dx);
        return off < 0.05 && Math.abs(t - tt) < D.colW / 2;
      });
      for (let i = 0; i < stops.length - 1; i++) {
        const a = Math.max(0, stops[i]), c = Math.min(L, stops[i + 1]);
        if (c - a > 0.3 && !blocked((a + c) / 2)) segs.push([a, c]);
      }
      for (const [a, c] of segs) this.railSegment(V3(xa + dx * a, D.G, za + dz * a), V3(xa + dx * c, D.G, za + dz * c));
    }
  }

  railSegment(p0, p1, { h = 1.0, pitch = 0.15, newel = true } = {}) {
    const { b, M } = this;
    const L = p0.distanceTo(p1);
    const dir = p1.clone().sub(p0).normalize();
    const ang = Math.atan2(-dir.z, dir.x);
    const F = mat(p0.x, p0.y, p0.z, 0, ang, 0);
    const f = (...q) => F.clone().multiply(mat(...q));
    // plinth (bottom rail)
    b.add(box(L, 0.12, 0.2, { bevel: 0.01, uvScale: 1.5 }), M.woodDark, f(L / 2, 0.06, 0));
    b.add(sweep(PROFILES.smallOgee(0.6).map(([a, c]) => [a, c]), [V3(0, 0, 0), V3(L, 0, 0)], { capStart: true, capEnd: true }), M.woodDark, f(0, 0.12, 0.1));
    b.add(sweep(PROFILES.smallOgee(0.6).map(([a, c]) => [a, c]), [V3(L, 0, 0), V3(0, 0, 0)], { capStart: true, capEnd: true }), M.woodDark, f(0, 0.12, -0.1));
    // handrail
    const hr = PROFILES.handrail(0.11, 0.085);
    b.add(sweep(hr, [V3(0, 0, 0), V3(L, 0, 0)], { capStart: true, capEnd: true }), M.woodRail, f(0, h - 0.085, 0));
    b.add(box(L, 0.04, 0.07, { bevel: 0.006 }), M.woodDark, f(L / 2, h - 0.105, 0));
    // balusters
    const n = Math.max(1, Math.floor((L - 0.1) / pitch));
    const pad = (L - (n - 1) * pitch) / 2;
    for (let i = 0; i < n; i++) {
      const u = pad + i * pitch;
      this.balusters.push(f(u, 0.12, 0));
    }
  }

  instancedBalusters(scene) {
    const prof = smoothProfile([
      [0.028, 0], [0.028, 0.05], [0.036, 0.06], [0.036, 0.075], [0.022, 0.1], [0.024, 0.16], [0.038, 0.24], [0.042, 0.3],
      [0.034, 0.37], [0.02, 0.44], [0.017, 0.52], [0.024, 0.55], [0.017, 0.58], [0.02, 0.65], [0.03, 0.68], [0.03, 0.7], [0.026, 0.72], [0.026, 0.765],
    ], 44);
    const g = lathe(prof, 12); // ~270 instances: 44x12 keeps the turned silhouette while staying vertex-light
    // square blocks top and bottom
    projectUV(g, 0.6, 'y');
    const n = this.balusters.length + (this.extraBalusters ? this.extraBalusters.length : 0);
    const mesh = new THREE.InstancedMesh(g, this.M.woodRail, Math.max(1, n));
    let i = 0;
    for (const m of [...this.balusters, ...(this.extraBalusters || [])]) mesh.setMatrixAt(i++, m);
    mesh.count = i;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.name = 'balusters';
    scene.add(mesh);
    this.balusterMesh = mesh;
  }

  // ---------------------------------------------------------------- ceilings
  ceiling() {
    const { b, M } = this;
    const C = D.C;
    // ceiling slab (closed box) over whole hall
    const w = D.xR - D.xL + 1, d = D.zF - D.zB + 1;
    b.add(box(w, 0.3, d, { bevel: 0, uvScale: 2.5 }), M.ceilingPanel, mat((D.xL + D.xR) / 2, C + 0.15, (D.zF + D.zB) / 2));
    // main beams of the atrium: transverse at column z, longitudinal at x = ±8, ±2.67
    const zs = [D.zF, 11.55, ...D.sideColZ];
    const xs = [D.vL, ...D.backColX, D.vR];
    const mbD = 0.7, mbW = 0.5;
    const beam = (x0, x1, z0, z1, depth, width, m = M.woodDark) => {
      const lx = x1 - x0, lz = z1 - z0;
      const alongX = Math.abs(lx) > Math.abs(lz);
      const L = alongX ? Math.abs(lx) : Math.abs(lz);
      const g = box(alongX ? L : width, depth, alongX ? width : L, { bevel: 0.01, uvScale: 1.8, grain: alongX ? 'x' : 'z' });
      b.add(g, m, mat((x0 + x1) / 2, C - depth / 2, (z0 + z1) / 2));
      // stepped moulding at beam bottom edges
      const ogee = PROFILES.smallOgee(0.8);
      const p0 = alongX ? [V3(x0, 0, 0), V3(x1, 0, 0)] : [V3(0, 0, z0), V3(0, 0, z1)];
      for (const s of [-1, 1]) {
        const off = alongX ? V3(0, C - depth + 0.0, (z0 + z1) / 2 + s * width / 2) : V3((x0 + x1) / 2 + s * width / 2, C - depth, 0);
        const path = p0.map((p) => p.clone().add(off));
        const prof = ogee.map(([a, c]) => [a, c]);
        const fwd = alongX ? s > 0 : s < 0;
        const g2 = sweep(prof, fwd ? path : path.slice().reverse(), { capStart: true, capEnd: true });
        b.add(g2, m);
      }
    };
    for (const z of zs) if (z !== D.zF) beam(D.vL, D.vR, z - mbW / 2, z + mbW / 2, mbD, mbW);
    for (const x of xs) beam(x - mbW / 2, x + mbW / 2, D.vB, D.zF, mbD, mbW);
    // gallery-level ceiling beams (outer zones)
    for (const z of [11.55, ...D.sideColZ, -11.5]) {
      beam(D.xL, D.vL, z - 0.2, z + 0.2, 0.5, 0.4);
      beam(D.vR, D.xR, z - 0.2, z + 0.2, 0.5, 0.4);
    }
    for (const x of xs) beam(x - 0.2, x + 0.2, D.zB, D.vB, 0.5, 0.4);
    // coffer grid inside each atrium bay: 3 x 3 coffers
    const zsB = [D.zF, 11.55, ...D.sideColZ].sort((a, c) => c - a);
    for (let i = 0; i < xs.length - 1; i++) {
      for (let j = 0; j < zsB.length - 1; j++) {
        const x0 = xs[i] + mbW / 2, x1 = xs[i + 1] - mbW / 2;
        const z0 = zsB[j + 1] + mbW / 2, z1 = zsB[j] - mbW / 2;
        if (z1 - z0 < 1.2) continue; // narrow front strip
        const nx = 3, nz = Math.max(2, Math.round((z1 - z0) / 1.6));
        const sw = 0.2, sd = 0.34;
        for (let k = 1; k < nx; k++) { const x = x0 + ((x1 - x0) * k) / nx; beam(x - sw / 2, x + sw / 2, z0, z1, sd, sw); }
        for (let k = 1; k < nz; k++) { const z = z0 + ((z1 - z0) * k) / nz; beam(x0, x1, z - sw / 2, z + sw / 2, sd, sw); }
        for (let a = 0; a < nx; a++) for (let c = 0; c < nz; c++) {
          const cx0 = x0 + ((x1 - x0) * a) / nx + (a > 0 ? sw / 2 : 0), cx1 = x0 + ((x1 - x0) * (a + 1)) / nx - (a < nx - 1 ? sw / 2 : 0);
          const cz0 = z0 + ((z1 - z0) * c) / nz + (c > 0 ? sw / 2 : 0), cz1 = z0 + ((z1 - z0) * (c + 1)) / nz - (c < nz - 1 ? sw / 2 : 0);
          this.coffer((cx0 + cx1) / 2, (cz0 + cz1) / 2, cx1 - cx0, cz1 - cz0);
        }
        // gold bosses at intersections
        const boss = lathe(smoothProfile([[0, -0.06], [0.06, -0.05], [0.1, -0.02], [0.12, 0]], 8), 20);
        for (let k = 1; k < nx; k++) for (let l = 1; l < nz; l++) {
          b.add(boss, M.gold, mat(x0 + ((x1 - x0) * k) / nx, C - 0.34, z0 + ((z1 - z0) * l) / nz));
        }
      }
    }
    // brass-capped crossings of main beams
    for (const x of xs) for (const z of zsB) {
      if (z === D.zF) continue;
      b.add(box(0.62, 0.08, 0.62, { bevel: 0.02 }), M.woodDark, mat(x, C - mbD - 0.04, z));
      this.medallion(mat(x, C - mbD - 0.08, z, Math.PI / 2, 0, 0), 0.24);
    }
  }

  coffer(cx, cz, w, d) {
    const { b, M } = this;
    const C = D.C;
    // stepped frame (two steps) inside the coffer & decorated panel
    const prof = [[0, 0], [0.06, 0], [0.06, -0.025], [0.075, -0.03], [0.075, -0.06], [0.11, -0.065], [0.11, -0.09], [0, -0.09]];
    const path = [V3(-w / 2, 0, -d / 2), V3(w / 2, 0, -d / 2), V3(w / 2, 0, d / 2), V3(-w / 2, 0, d / 2)];
    // profile px should point inward (toward coffer centre): negate x
    const g = sweep(prof, path, { closed: true });
    b.add(g, M.woodDark, mat(cx, C, cz));
    // gilded fillet line
    const gl = sweep([[0, 0], [0.012, 0], [0.012, -0.012], [0, -0.012]], [V3(-w / 2 + 0.13, 0, -d / 2 + 0.13), V3(w / 2 - 0.13, 0, -d / 2 + 0.13), V3(w / 2 - 0.13, 0, d / 2 - 0.13), V3(-w / 2 + 0.13, 0, d / 2 - 0.13)], { closed: true });
    b.add(gl, M.gold, mat(cx, C - 0.0, cz));
    // central rosette: carved wood ring + gold flower
    const r = Math.min(w, d) * 0.2;
    b.add(lathe(smoothProfile([[r * 1.25, 0], [r * 1.25, -0.02], [r * 1.1, -0.035], [r * 0.95, -0.03], [r * 0.9, 0]], 10), 32), M.woodDark, mat(cx, C, cz));
    const petal = new THREE.Shape();
    petal.moveTo(0, 0); petal.bezierCurveTo(r * 0.35, r * 0.3, r * 0.3, r * 0.75, 0, r * 0.9); petal.bezierCurveTo(-r * 0.3, r * 0.75, -r * 0.35, r * 0.3, 0, 0);
    const pg = extrude(petal, 0.004, { bevel: 0.006, bevelSeg: 2 });
    for (let k = 0; k < 12; k++) b.add(pg, M.gold, mat(cx, C - 0.01, cz, Math.PI / 2, 0, (k * Math.PI) / 6).multiply(mat(0, r * 0.12, 0)));
    b.add(new THREE.SphereGeometry(r * 0.22, 16, 8), M.gold, mat(cx, C - 0.01, cz, 0, 0, 0, 1, 0.5, 1));
    // corner fans
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const fan = lathe(smoothProfile([[0, 0], [0.09, -0.005], [0.12, -0.012], [0.125, 0]], 8), 8, 0, Math.PI / 2);
      b.add(fan, M.gold, mat(cx + sx * (w / 2 - 0.13), C - 0.001, cz + sz * (d / 2 - 0.13), 0, Math.atan2(-sz, sx) + Math.PI * 0.75 + Math.PI, 0));
    }
  }
}
