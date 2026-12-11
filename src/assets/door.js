// Reusable hinged door: frame + casings (static, batched by the caller) and a dynamic leaf with
// brass hardware that swings open/closed, updates its collider and drives portal visibility.
import * as THREE from 'three';
import { box, sweep, lathe, smoothProfile, tube, extrude, mat, clean, projectUV, mergeGeometries } from '../geom.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const cache = new Map();

function plateTexture(text, sub) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 128);
  g.fillStyle = '#000';
  g.font = '600 76px "Hiragino Mincho ProN","Yu Mincho","Times New Roman",serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, sub ? 56 : 66);
  if (sub) { g.font = '500 20px "Hiragino Mincho ProN",serif'; g.fillText(sub, 128, 106); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Leaf geometry (shared per size): stiles & rails with four raised & fielded panels, both faces. */
function leafGeometry(W, H, T) {
  const key = `leaf:${W}:${H}:${T}`;
  if (cache.has(key)) return cache.get(key);
  const parts = [];
  const st = 0.13, topR = 0.14, midR = 0.2, botR = 0.24;
  // core slab (slightly thinner than the frame members so the panels read as recessed)
  parts.push(box(W, H, T * 0.55, { bevel: 0, uvScale: 1.2, grain: 'y' }));
  // stiles & rails on both faces
  for (const s of [-1, 1]) {
    const z = s * (T / 2 - 0.006);
    const f = (g, x, y) => g.applyMatrix4(mat(x, y, z));
    parts.push(f(box(st, H, 0.012, { bevel: 0.002, uvScale: 1.2, grain: 'y' }), -W / 2 + st / 2, 0));
    parts.push(f(box(st, H, 0.012, { bevel: 0.002, uvScale: 1.2, grain: 'y' }), W / 2 - st / 2, 0));
    parts.push(f(box(W - 2 * st, topR, 0.012, { bevel: 0.002, uvScale: 1.2 }), 0, H / 2 - topR / 2));
    parts.push(f(box(W - 2 * st, botR, 0.012, { bevel: 0.002, uvScale: 1.2 }), 0, -H / 2 + botR / 2));
    parts.push(f(box(W - 2 * st, midR, 0.012, { bevel: 0.002, uvScale: 1.2 }), 0, -H / 2 + 1.0));
    // muntin between the two panel columns
    parts.push(f(box(0.11, H - topR - botR, 0.012, { bevel: 0.002, uvScale: 1.2, grain: 'y' }), 0, (botR - topR) / 2));
    // raised fields
    const pw = (W - 2 * st - 0.11) / 2;
    const fields = [
      [-(pw / 2 + 0.055), -H / 2 + botR + (1.0 - midR / 2 - botR) / 2, 1.0 - midR / 2 - botR],
      [(pw / 2 + 0.055), -H / 2 + botR + (1.0 - midR / 2 - botR) / 2, 1.0 - midR / 2 - botR],
    ];
    const upH = H - topR - 1.0 - midR / 2;
    fields.push([-(pw / 2 + 0.055), H / 2 - topR - upH / 2, upH], [(pw / 2 + 0.055), H / 2 - topR - upH / 2, upH]);
    for (const [x, y, h] of fields) {
      const fw = pw - 0.04, fh = h - 0.04;
      const sh = new THREE.Shape();
      sh.moveTo(-fw / 2, -fh / 2); sh.lineTo(fw / 2, -fh / 2); sh.lineTo(fw / 2, fh / 2); sh.lineTo(-fw / 2, fh / 2); sh.lineTo(-fw / 2, -fh / 2);
      const g = extrude(sh, 0.004, { bevel: 0.012, bevelSeg: 3, uvScale: 1.2, grain: 'y' });
      g.applyMatrix4(mat(x, y, s > 0 ? z - 0.002 : z + 0.002, 0, s > 0 ? 0 : Math.PI, 0));
      parts.push(g);
      // bolection moulding around the field
      const p = [V3(x - pw / 2, y - h / 2, 0), V3(x + pw / 2, y - h / 2, 0), V3(x + pw / 2, y + h / 2, 0), V3(x - pw / 2, y + h / 2, 0)];
      const mg = sweep([[0, 0], [0.008, 0], [0.012, 0.006], [0.012, 0.012], [0, 0.016]].map(([a, b]) => [b - 0.016, a]), s > 0 ? p : p.slice().reverse(), { closed: true, up: V3(0, 0, s) });
      mg.applyMatrix4(mat(0, 0, z + s * 0.006));
      parts.push(mg);
    }
  }
  const g = mergeGeometries(parts.map((p) => clean(p)), false);
  g.userData.shared = true;
  cache.set(key, g);
  return g;
}

function leverGeometry() {
  if (cache.has('lever')) return cache.get('lever');
  const rose = lathe(smoothProfile([[0.001, 0.012], [0.026, 0.011], [0.031, 0.006], [0.032, 0]], 8), 24).rotateX(Math.PI / 2);
  const neck = lathe(smoothProfile([[0.009, 0], [0.011, 0.02], [0.008, 0.045], [0.009, 0.055]], 8), 12).rotateX(Math.PI / 2);
  const arm = tube(new THREE.CatmullRomCurve3([V3(0, 0, 0.05), V3(0.04, 0.0, 0.062), V3(0.1, -0.004, 0.064), V3(0.125, -0.012, 0.058)]), 20, 0.0085, 10);
  const end = new THREE.SphereGeometry(0.011, 12, 8).translate(0.126, -0.012, 0.058);
  const g = mergeGeometries([rose, neck, arm, end].map(clean), false);
  g.userData.shared = true;
  cache.set('lever', g);
  return g;
}

export class Door {
  /**
   * @param {object} o
   *  M: material library; frame: Matrix4 with origin at the floor centre of the opening on face A,
   *  u = along the wall, w = normal pointing to face A's room; width, height, wallT,
   *  hinge: -1|1 (side along u), swing: 1 (into face A side) | -1 (into face B side),
   *  number: plate text on face B (corridor face), locked, portalId, batcher: Batcher for static parts.
   */
  constructor(o) {
    this.M = o.M;
    this.W = o.width || 0.9; this.H = o.height || 2.1; this.T = 0.045;
    this.wallT = o.wallT || 0.15;
    this.frame = o.frame.clone();
    this.hinge = o.hinge || -1;
    this.swing = o.swing || 1;
    this.locked = !!o.locked;
    this.portalId = o.portalId || null;
    this.name = o.name || 'door';
    this.openness = 0; this.target = 0; this.maxAngle = THREE.MathUtils.degToRad(o.maxAngle || 98);
    this.rattle = 0;
    this.object = new THREE.Group();
    this.object.name = 'door:' + this.name;
    this.object.matrixAutoUpdate = false;
    this.object.matrix.copy(this.frame);
    this.pivot = new THREE.Group();
    // hinge line: at the hinge-side jamb, on the swing face of the wall
    const wFace = this.swing > 0 ? 0 : -this.wallT;
    this.pivot.position.set(this.hinge * this.W / 2, 0, wFace - this.swing * this.T / 2);
    this.object.add(this.pivot);
    this.leaf = new THREE.Group();
    this.leaf.position.set(-this.hinge * this.W / 2, this.H / 2 + 0.006, 0);
    this.pivot.add(this.leaf);
    this.pickable = this.leaf;
    this._build(o);
    this._box = new THREE.Box3();
  }

  _build(o) {
    const { M } = this;
    const W = this.W - 0.006, H = this.H - 0.012, T = this.T;
    const leafM = o.leafMaterial || M.woodFurniture || M.wood;
    const leaf = new THREE.Mesh(leafGeometry(W, H, T), leafM);
    leaf.castShadow = true; leaf.receiveShadow = true;
    this.leaf.add(leaf);
    // hardware: lever handles on both faces, lock escutcheon, hinges
    const lever = leverGeometry();
    const hx = -this.hinge * (W / 2 - 0.075), hy = -H / 2 + 1.0;
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(lever, M.brass);
      h.position.set(hx, hy, s * T / 2);
      h.rotation.y = s > 0 ? 0 : Math.PI;
      if (this.hinge > 0) h.scale.x = -1;
      h.castShadow = true;
      this.leaf.add(h);
      const esc = new THREE.Mesh(cache.get('esc') || cache.set('esc', Object.assign(clean(box(0.042, 0.11, 0.004, { bevel: 0.0015 })), { userData: { shared: true } })).get('esc'), M.brass);
      esc.position.set(hx, hy - 0.09, s * (T / 2 + 0.002));
      this.leaf.add(esc);
    }
    for (const y of [-H / 2 + 0.25, 0.1, H / 2 - 0.25]) {
      const k = new THREE.Mesh(cache.get('hinge') || cache.set('hinge', Object.assign(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 12), { userData: { shared: true } })).get('hinge'), M.brass);
      k.position.set(this.hinge * (W / 2 + 0.004), y, -this.swing * (T / 2 - 0.004));
      this.leaf.add(k);
    }
    // corridor face (face B unless the door swings into B)
    const sB = -this.swing; // leaf face pointing away from the swing side
    if (o.number) {
      const pm = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.72, 0.52, 0.26), map: plateTexture(o.number, o.sub), metalness: 0.85, roughness: 0.32, clearcoat: 0.3 });
      pm.userData.zoneOwned = true;
      const plate = new THREE.Mesh(clean(box(0.16, 0.08, 0.004, { bevel: 0.002 })), pm);
      plate.position.set(0, H / 2 - 0.36, sB * (T / 2 + 0.006));
      if (sB < 0) plate.rotation.y = Math.PI;
      this.leaf.add(plate);
      // peephole
      const ph = new THREE.Mesh(lathe(smoothProfile([[0.001, 0.008], [0.012, 0.007], [0.014, 0]], 6), 16).rotateX(sB * Math.PI / 2), M.brass);
      ph.position.set(0, H / 2 - 0.55, sB * T / 2);
      this.leaf.add(ph);
      // brass kick plate
      const kp = new THREE.Mesh(clean(box(W - 0.06, 0.2, 0.002, { bevel: 0.001 })), M.brass);
      kp.position.set(0, -H / 2 + 0.12, sB * (T / 2 + 0.002));
      this.leaf.add(kp);
    }
    if (o.closer) {
      // overhead door closer on the push side
      const sA = this.swing;
      const body = new THREE.Mesh(clean(box(0.26, 0.055, 0.05, { bevel: 0.008 })), M.brassDark || M.brass);
      body.position.set(-this.hinge * 0.0 + this.hinge * (W / 2 - 0.2), H / 2 - 0.06, sA * (T / 2 + 0.025));
      this.leaf.add(body);
    }
    if (o.hanger) {
      // "Do not disturb" door hanger on the corridor-side lever
      const c = document.createElement('canvas'); c.width = 128; c.height = 320;
      const g = c.getContext('2d'); g.fillStyle = '#f1ead8'; g.fillRect(0, 0, 128, 320);
      g.fillStyle = '#7a1a1a'; g.fillRect(0, 300, 128, 20);
      g.fillStyle = '#2a2018'; g.font = '600 22px "Hiragino Mincho ProN",serif'; g.textAlign = 'center';
      g.fillText('おやすみ中', 64, 170); g.font = '13px serif'; g.fillText('DO NOT DISTURB', 64, 200);
      g.beginPath(); g.arc(64, 48, 22, 0, Math.PI * 2); g.fillStyle = '#6b5a45'; g.fill();
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const hm = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8, side: THREE.DoubleSide }); hm.userData.zoneOwned = true;
      const hp = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.225), hm);
      hp.position.set(hx + this.hinge * -0.0, hy - 0.13, sB * (T / 2 + 0.07));
      if (sB < 0) hp.rotation.y = Math.PI;
      hp.rotation.x = -0.05;
      this.leaf.add(hp);
    }
  }

  /** Static frame + casings + threshold, added to a Batcher in world space. */
  static frameParts(b, M, frame, { width = 0.9, height = 2.1, wallT = 0.15, casing = true, faces = [1, -1], threshold = true, casingMat, jambs = true } = {}) {
    const W = width, H = height;
    const at = (...a) => frame.clone().multiply(mat(...a));
    const jm = M.woodDark;
    // jamb linings
    if (jambs) b.add(box(0.03, H, wallT, { bevel: 0, uvScale: 1.4, grain: 'y' }), jm, at(-W / 2 - 0.015, H / 2, -wallT / 2));
    if (jambs) {
      b.add(box(0.03, H, wallT, { bevel: 0, uvScale: 1.4, grain: 'y' }), jm, at(W / 2 + 0.015, H / 2, -wallT / 2));
      b.add(box(W + 0.06, 0.03, wallT, { bevel: 0, uvScale: 1.4 }), jm, at(0, H + 0.015, -wallT / 2));
      // door stops
      b.add(box(0.015, H, 0.035, { bevel: 0.002 }), jm, at(-W / 2 + 0.0075, H / 2, -wallT / 2));
      b.add(box(0.015, H, 0.035, { bevel: 0.002 }), jm, at(W / 2 - 0.0075, H / 2, -wallT / 2));
      b.add(box(W, 0.015, 0.035, { bevel: 0.002 }), jm, at(0, H - 0.0075, -wallT / 2));
    }
    if (threshold) b.add(box(W + 0.06, 0.012, wallT + 0.02, { bevel: 0.004 }), M.marbleTop || M.stepMarble, at(0, 0.006, -wallT / 2));
    if (!casing) return;
    const cw = 0.09;
    const prof = [[0, 0], [0.01, 0], [0.014, 0.016], [0.02, 0.024], [0.02, 0.06], [0.026, 0.07], [0.026, cw - 0.012], [0.02, cw], [0, cw]].map(([w, l]) => [l, w]);
    for (const s of faces) {
      const F = s > 0 ? frame.clone() : frame.clone().multiply(mat(0, 0, -wallT, 0, Math.PI, 0));
      const pts = [V3(W / 2, 0, 0), V3(W / 2, H, 0), V3(-W / 2, H, 0), V3(-W / 2, 0, 0)];
      b.add(sweep(prof, pts, { up: V3(0, 0, 1), capStart: true, capEnd: true }), casingMat || jm, F.clone().multiply(mat(0, 0, 0.003)));
      for (const u of [-W / 2 - cw / 2, W / 2 + cw / 2]) b.add(box(cw + 0.02, 0.2, 0.034, { bevel: 0.004, uvScale: 0.6, grain: 'y' }), casingMat || jm, F.clone().multiply(mat(u, 0.1, 0.017)));
    }
  }

  /**
   * Bake a door that never moves (locked rooms not yet built) into a static batch: its meshes are
   * merged into the batcher and only an invisible pick box remains (so it can still say "locked").
   */
  bakeStatic(batcher) {
    this.object.updateMatrixWorld(true);
    const keep = [];
    this.object.traverse((o) => { if (o.isMesh) keep.push(o); });
    for (const o of keep) {
      if (o.material.userData.zoneOwned && o.material.map && o.material.map.isCanvasTexture) continue; // number plates stay separate
      batcher.add(o.geometry.clone(), o.material, o.matrixWorld.clone());
      o.parent.remove(o);
    }
    const pick = new THREE.Mesh(new THREE.BoxGeometry(this.W, this.H, this.T + 0.04), new THREE.MeshBasicMaterial());
    pick.visible = false; // raycast only (never drawn, never in the depth prepass)
    this.leaf.add(pick);
    this.pickable = pick;
    this.static = true;
    return this;
  }

  toggle() {
    if (this.locked) { this.rattle = 0.35; return false; }
    this.target = this.target > 0.5 ? 0 : 1;
    return true;
  }

  update(dt) {
    if (this.static) return false;
    let moving = false;
    if (this.rattle > 0) {
      this.rattle = Math.max(0, this.rattle - dt);
      this.pivot.rotation.y = this.swing * this.hinge * -0.012 * Math.sin(this.rattle * 60) * (this.rattle / 0.35);
      return true;
    }
    if (Math.abs(this.target - this.openness) > 1e-4) {
      const sp = 1.15; // ~0.9 s for a full swing, eased
      const d = this.target - this.openness;
      this.openness += Math.sign(d) * Math.min(Math.abs(d), dt * sp * (0.35 + 1.3 * Math.sin(Math.PI * Math.min(1, Math.max(0.05, this.openness)))));
      moving = true;
    }
    const e = this.openness * this.openness * (3 - 2 * this.openness);
    this.pivot.rotation.y = this.hinge * this.swing * e * this.maxAngle;
    return moving;
  }

  /** Collision boxes (world space) of the leaf in its current position. */
  colliders() {
    this.object.updateMatrixWorld(true);
    this.leaf.updateMatrixWorld(true);
    const b = this._box.makeEmpty();
    const v = new THREE.Vector3();
    const hw = this.W / 2, hz = this.T / 2 + 0.02;
    for (let i = 0; i < 4; i++) {
      v.set(i & 1 ? hw : -hw, 0, i & 2 ? hz : -hz).applyMatrix4(this.leaf.matrixWorld);
      b.expandByPoint(v);
    }
    // a swung leaf's AABB is fat; shrink it toward the leaf line so the doorway stays passable
    return [{ x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z, y0: b.min.y - 1.2, y1: b.max.y + 1.2, thin: true }];
  }
}
