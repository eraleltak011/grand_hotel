// 2F guest corridor: runs north from the lobby gallery arch to a window at the end of the wing.
// Panelled wainscot, painted plaster, cornice, wall-to-wall red carpet with a border, numbered
// panelled doors with brass hardware (201 opens; the rooms not yet built are locked), sconces and
// ceiling domes, framed prints, floor directory, emergency exit, hydrant cabinet, extinguisher,
// smoke detectors and return-air grilles, and a lace-curtained window at the end.
import * as THREE from 'three';
import { loadModel } from '../assets/models.js';
import { Zone, WalkRect } from '../world/Zone.js';
import { Batcher, box, mat, lathe, smoothProfile, tube } from '../geom.js';
import { LEVEL, CORRIDOR_CEILING, PORTALS } from '../world/layout.js';
import { wingMaterials } from './wingMaterials.js';
import { wallFrame, wallSlab, wainscot, cornice } from '../assets/interior.js';
import { Door } from '../assets/door.js';
import { sconce, ceilingDome } from '../assets/lamps.js';
import { exitSignTexture, directoryTexture, labelTexture } from '../assets/signs.js';
import { wingNorthWindows } from '../exterior/facade.js';
import { zoneMaterials } from '../world/zoneMaterials.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const F0 = LEVEL['2F'];
export const COR = { x0: -2.2, x1: 0.2, z0: -39.7, z1: -14.5, t: 0.15 };

export class CorridorZone extends Zone {
  constructor(def) {
    super(def);
    this.probePoint = V3(-1.0, F0 + 1.5, -26);
    this.orbitView = [[-0.4, F0 + 1.9, -15.2], [-1.2, F0 + 1.0, -38], 62];
  }

  async build(ctx) {
    const { renderer, quality, hi } = ctx;
    const M = zoneMaterials(ctx.M, this, 'M:');
    const W = zoneMaterials(await wingMaterials(renderer, ctx.M, quality), this, 'W:');
    this.W = W;
    const b = new Batcher();
    const H = CORRIDOR_CEILING;
    const len = COR.z1 - COR.z0;
    const doors = PORTALS.filter((p) => p.a === 'corridor2f' && p.rect.axis === 'x');
    const west = doors.filter((p) => p.rect.at < -1).map((p) => ({ id: p.id, n: p.id.split('-')[1], zc: (p.rect.u0 + p.rect.u1) / 2, live: !p.reserved }));
    const east = doors.filter((p) => p.rect.at > -1).map((p) => ({ id: p.id, n: p.id.split('-')[1], zc: (p.rect.u0 + p.rect.u1) / 2 }));
    const DW = 0.9, DH = 2.1;

    // ---- wall frames (z out of the wall into the corridor)
    // west wall: runs from the lobby (z1) north (to z0); face at x0, normal +x
    const Fw = wallFrame(V3(COR.x0, F0, COR.z1), V3(0, 0, -1), V3(1, 0, 0));
    const holesW = west.map((d) => ({ u0: COR.z1 - d.zc - DW / 2, u1: COR.z1 - d.zc + DW / 2, v0: 0, v1: DH }));
    // east wall: runs from the end (z0) south; face at x1, normal -x
    const Fe = wallFrame(V3(COR.x1, F0, COR.z0), V3(0, 0, 1), V3(-1, 0, 0));
    const holesE = east.map((d) => ({ u0: d.zc - COR.z0 - DW / 2, u1: d.zc - COR.z0 + DW / 2, v0: 0, v1: DH }));
    // north end wall (inner face of the facade wall), normal +z; runs west -> east
    const Fn = wallFrame(V3(COR.x0, F0, COR.z0), V3(1, 0, 0), V3(0, 0, 1));
    const win = wingNorthWindows().find((w) => w.room === 'corridor2f');
    const holesN = [{ u0: win.u0 - COR.x0, u1: win.u1 - COR.x0, v0: win.v0 - F0, v1: win.v1 - F0 }];
    wallSlab(b, W.paint, Fw, len, H, COR.t, holesW);
    wallSlab(b, W.paint, Fe, len, H, COR.t, holesE);
    // the facade wall is the structure at the end; only the inner finish is added here
    wallSlab(b, W.paint, Fn, COR.x1 - COR.x0, H, 0.02, holesN);
    for (const [F, L, holes] of [[Fw, len, holesW], [Fe, len, holesE], [Fn, COR.x1 - COR.x0, holesN]]) {
      wainscot(b, M, F, L, holes, { h: 0.92, panelW: 0.6 });
      cornice(b, M, F, L, H, { holes });
    }
    // ---- floor & ceiling
    const floor = new THREE.PlaneGeometry(COR.x1 - COR.x0, len).rotateX(-Math.PI / 2);
    const uv = floor.attributes.uv, pos = floor.attributes.position;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + (COR.x1 - COR.x0) / 2) / 2.4, pos.getZ(i) / 1.0);
    b.add(floor, W.corridorCarpet, mat((COR.x0 + COR.x1) / 2, F0 + 0.004, (COR.z0 + COR.z1) / 2));
    b.add(box(COR.x1 - COR.x0 + 0.3, 0.05, len, { bevel: 0, uvScale: 2.2 }), W.paintCeiling, mat((COR.x0 + COR.x1) / 2, F0 + H + 0.025, (COR.z0 + COR.z1) / 2));
    // ceiling coves every module (beams over the party walls)
    for (let z = -16.6 - 2.025; z > COR.z0 + 1; z -= 4.05) b.add(box(COR.x1 - COR.x0, 0.12, 0.22, { bevel: 0.01, uvScale: 2 }), W.paintCeiling, mat((COR.x0 + COR.x1) / 2, F0 + H - 0.06, z));

    // ---- doors
    this.pendingDoors = [];
    for (const d of west) {
      // frame A = room side (x = -2.35), normal -x, u = +z
      const F = new THREE.Matrix4().makeBasis(V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0)).setPosition(COR.x0 - COR.t, F0, d.zc);
      Door.frameParts(b, M, F, { width: DW, height: DH, wallT: COR.t, faces: [-1] });
      const door = new Door({ M, frame: F, width: DW, height: DH, wallT: COR.t, hinge: 1, swing: 1, number: d.n, locked: !d.live, portalId: d.live ? d.id : null, name: d.n, closer: true, hanger: d.n === '205', leafMaterial: M.woodFurniture });
      if (!d.live) door.bakeStatic(b);
      this.pendingDoors.push({ door });
    }
    for (const d of east) {
      // frame A = far side (x = 0.35), normal +x, u = -z
      const F = new THREE.Matrix4().makeBasis(V3(0, 0, -1), V3(0, 1, 0), V3(1, 0, 0)).setPosition(COR.x1 + COR.t, F0, d.zc);
      Door.frameParts(b, M, F, { width: DW, height: DH, wallT: COR.t, faces: [-1] });
      const staff = d.n === '202', stair = d.n === '206';
      const door = new Door({ M, frame: F, width: DW, height: DH, wallT: COR.t, hinge: -1, swing: 1, number: staff ? 'STAFF' : stair ? '非常階段' : d.n, sub: staff ? '関係者以外立入禁止' : stair ? 'EMERGENCY STAIR' : '', locked: true, name: d.n, closer: true, leafMaterial: stair ? W.grille : M.woodFurniture });
      door.bakeStatic(b);
      this.pendingDoors.push({ door });
      if (stair) this.exitSign(b, W, V3(COR.x1 - 0.01, F0 + DH + 0.22, d.zc), -1);
    }
    // ---- lights: ceiling domes on the corridor axis, sconces on the walls between doors
    const cx = (COR.x0 + COR.x1) / 2;
    for (let z = -16.6 - 4.05 * 0.5 + 4.05; z > COR.z0 + 0.8; z -= 4.05) {
      const l = ceilingDome(b, M, W, V3(cx, F0 + H, z));
      l.pos.y -= 0.2;
      this.lights.push({ ...l, intensity: 4.0, shadow: false });
    }
    for (const d of west) for (const dz of [1.15]) {
      const u = COR.z1 - (d.zc + dz);
      if (u < 0.3) continue;
      this.glow.push(sconce(b, M, W, Fw, u, 1.72));
    }
    for (const d of east) {
      const u = d.zc - 1.15 - COR.z0;
      this.glow.push(sconce(b, M, W, Fe, u, 1.72));
    }
    // ---- end window (north) with lace & drapes, and a bench below
    this.endWindow(b, M, W, win);
    // ---- operational equipment & signage
    this.equipment(b, M, W, Fe, Fw, east, hi);
    // ---- prints in frames (CC0 Poly Haven model) on the east wall
    await this.prints(ctx, Fe);

    b.build(this.group, { name: 'corridor' });

    // ---- walk & collision
    this.walk.push(new WalkRect(COR.x0 + 0.28, COR.x1 - 0.28, COR.z0 + 0.32, COR.z1 + 0.12, F0));
    for (const d of west.filter((q) => q.live)) this.walk.push(new WalkRect(COR.x0 - COR.t - 0.12, COR.x0 + 0.3, d.zc - DW / 2 + 0.2, d.zc + DW / 2 - 0.2, F0));
  }

  exitSign(b, W, pos, dir) {
    const m = new THREE.MeshStandardMaterial({ map: exitSignTexture(0), emissiveMap: null, emissive: new THREE.Color(0.25, 0.9, 0.45), emissiveIntensity: 0.0, roughness: 0.4 });
    m.emissiveMap = m.map; m.emissive.setRGB(1, 1, 1); m.emissiveIntensity = 0.9;
    m.userData.zoneOwned = true;
    const g = box(0.42, 0.16, 0.05, { bevel: 0.004 });
    // front face uses the texture; the box UVs are projected, so add a textured plane on the front
    b.add(g, W.grille, mat(pos.x + dir * 0.03, pos.y, pos.z, 0, Math.PI / 2, 0));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.15), m);
    face.position.set(pos.x + dir * 0.056, pos.y, pos.z);
    face.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    this.group.add(face);
    this.glow.push({ pos: V3(pos.x + dir * 0.2, pos.y, pos.z), intensity: 0.35, color: new THREE.Color(0.3, 1.0, 0.5) });
  }

  endWindow(b, M, W, win) {
    const z = COR.z0, x0 = win.u0, x1 = win.u1, y0 = win.v0, y1 = win.v1;
    const xc = (x0 + x1) / 2, wd = x1 - x0, hh = y1 - y0;
    // reveal linings, sill, frame and casement sashes (two leaves with transom)
    const t = 0.3;
    b.add(box(wd, 0.03, t, { bevel: 0 }), M.wood, mat(xc, y1 - 0.015, z - t / 2));
    b.add(box(0.03, hh, t, { bevel: 0, grain: 'y' }), M.wood, mat(x0 + 0.015, (y0 + y1) / 2, z - t / 2));
    b.add(box(0.03, hh, t, { bevel: 0, grain: 'y' }), M.wood, mat(x1 - 0.015, (y0 + y1) / 2, z - t / 2));
    b.add(box(wd + 0.16, 0.045, t + 0.1, { bevel: 0.008 }), M.marbleTop, mat(xc, y0 - 0.02, z - t / 2 + 0.05));
    const fz = z - 0.17;
    const bar = (w, h, x, y) => b.add(box(w, h, 0.06, { bevel: 0.005, grain: h > w ? 'y' : 'x' }), M.woodDark, mat(x, y, fz));
    bar(wd, 0.06, xc, y0 + 0.03); bar(wd, 0.06, xc, y1 - 0.03); bar(0.06, hh, x0 + 0.03, (y0 + y1) / 2); bar(0.06, hh, x1 - 0.03, (y0 + y1) / 2);
    bar(0.05, hh * 0.72, xc, y0 + hh * 0.36); bar(wd, 0.05, xc, y0 + hh * 0.72);
    for (const x of [x0 + wd * 0.25, x1 - wd * 0.25]) bar(0.025, hh * 0.72 - 0.06, x, y0 + hh * 0.36);
    for (const yy of [y0 + hh * 0.36]) bar(wd, 0.025, xc, yy);
    b.add(box(wd - 0.08, hh - 0.08, 0.006, { bevel: 0 }), M.windowGlass, mat(xc, (y0 + y1) / 2, fz - 0.005));
    // casing on the corridor face
    const F = wallFrame(V3(0, 0, z), V3(1, 0, 0), V3(0, 0, 1));
    Door.frameParts(new Proxy(b, { get: (o, k) => (k === 'add' ? (g, m2, mm) => { if (m2 === M.marbleTop || m2 === M.stepMarble) return; return o.add(g, m2, mm); } : o[k]) }), M, F.clone().multiply(mat(xc, y0, 0)), { width: wd, height: hh, wallT: 0.02, faces: [1], threshold: false });
    // lace panel (sheer, full width) and two drapes gathered with tie-backs
    const lace = new THREE.PlaneGeometry(wd + 0.1, hh + 0.25, 40, 6);
    const lp = lace.attributes.position;
    for (let i = 0; i < lp.count; i++) { const x = lp.getX(i); lp.setZ(i, 0.025 * Math.sin(x * 26) + 0.008 * Math.sin(x * 61)); }
    lace.computeVertexNormals();
    const luv = lace.attributes.uv; for (let i = 0; i < luv.count; i++) luv.setXY(i, luv.getX(i) * (wd + 0.1) / 0.42, luv.getY(i) * (hh + 0.25) / 0.42);
    b.add(lace, W.lace, mat(xc, (y0 + y1) / 2 + 0.06, z + 0.07));
    for (const s of [-1, 1]) b.add(drapeGeometry(0.42, hh + 0.6, 0.55, s), W.drape, mat(xc + s * (wd / 2 + 0.12), y0 - 0.35, z + 0.14));
    // rod & finials
    b.add(tube(new THREE.LineCurve3(V3(x0 - 0.55, y1 + 0.22, z + 0.16), V3(x1 + 0.55, y1 + 0.22, z + 0.16)), 2, 0.014, 10), M.brass, null);
    for (const x of [x0 - 0.58, x1 + 0.58]) b.add(new THREE.SphereGeometry(0.03, 12, 8), M.brass, mat(x, y1 + 0.22, z + 0.16));
    // upholstered bench under the window
    b.add(box(1.1, 0.1, 0.4, { bevel: 0.03, seg: 3 }), W.velvet, mat(xc, F0 + 0.44, z + 0.36));
    for (const dx of [-0.48, 0.48]) for (const dz of [-0.15, 0.15]) b.add(lathe(smoothProfile([[0.022, 0], [0.018, 0.12], [0.026, 0.22], [0.02, 0.36], [0.026, 0.4]], 12), 12), M.woodFurniture, mat(xc + dx, F0, z + 0.36 + dz));
    b.add(box(1.08, 0.06, 0.38, { bevel: 0.01 }), M.woodFurniture, mat(xc, F0 + 0.37, z + 0.36));
  }

  equipment(b, M, W, Fe, Fw, east, hi) {
    const add = (g, m, F, u, v, w, ...r) => b.add(g, m, F.clone().multiply(mat(u, v, w, ...r)));
    // floor directory at the corridor entrance (east wall, facing those coming from the lobby)
    const dirM = new THREE.MeshStandardMaterial({ map: directoryTexture([['201 – 211', '客室 ←'], ['202', 'リネン室'], ['204', 'スイート'], ['非常階段', 'EMERGENCY ↑']]), metalness: 0.7, roughness: 0.35 });
    dirM.userData.zoneOwned = true;
    const uDir = -15.25 - COR.z0;
    const plate = new THREE.Mesh(box(0.42, 0.32, 0.008, { bevel: 0.002 }), dirM);
    plate.applyMatrix4(Fe.clone().multiply(mat(uDir, 1.5, 0.006)));
    this.group.add(plate);
    // the box's front face carries projected uvs; use a plane for the readable face
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.315), dirM);
    face.applyMatrix4(Fe.clone().multiply(mat(uDir, 1.5, 0.0105)));
    this.group.add(face);
    // fire hydrant cabinet (消火栓) recessed in the east wall + its red indicator lamp
    const uH = -29.45 - COR.z0;
    add(box(0.7, 0.95, 0.03, { bevel: 0.004 }), W.redPaint, Fe, uH, 0.95, 0.015);
    add(box(0.62, 0.86, 0.01, { bevel: 0.002 }), W.redPaint, Fe, uH, 0.95, 0.032);
    const lab = new THREE.MeshStandardMaterial({ map: labelTexture('消火栓', { bg: '#a5100d', size: 60 }), roughness: 0.4 });
    lab.userData.zoneOwned = true;
    const lp = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.11), lab);
    lp.applyMatrix4(Fe.clone().multiply(mat(uH, 1.18, 0.039)));
    this.group.add(lp);
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 16).rotateX(Math.PI / 2), W.redPaint, Fe, uH, 1.58, 0.02);
    add(new THREE.SphereGeometry(0.03, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), M.globeGlass, Fe, uH, 1.58, 0.035);
    this.glow.push({ pos: V3(COR.x1 - 0.15, F0 + 1.58, -29.45), intensity: 0.25, color: new THREE.Color(1, 0.15, 0.1) });
    // fire extinguisher on a floor stand beside it
    {
      const p = Fe.clone().multiply(mat(uH + 0.62, 0, 0.16));
      b.add(box(0.26, 0.04, 0.2, { bevel: 0.01 }), W.redPaint, p.clone().multiply(mat(0, 0.02, 0)));
      b.add(lathe(smoothProfile([[0.001, 0], [0.075, 0], [0.08, 0.02], [0.08, 0.46], [0.07, 0.52], [0.03, 0.55], [0.02, 0.58]], 20), 24), W.redPaint, p.clone().multiply(mat(0, 0.04, 0)));
      b.add(lathe([[0.001, 0], [0.025, 0], [0.025, 0.06], [0.001, 0.06]], 12), M.chrome, p.clone().multiply(mat(0, 0.62, 0)));
      b.add(box(0.14, 0.012, 0.025, { bevel: 0.004 }), M.iron, p.clone().multiply(mat(0.04, 0.69, 0)));
      b.add(tube(new THREE.CatmullRomCurve3([V3(0.02, 0.6, 0.02), V3(0.08, 0.5, 0.07), V3(0.06, 0.3, 0.085)]), 12, 0.009, 8), M.iron, p.clone());
      const el = new THREE.MeshStandardMaterial({ map: labelTexture('消火器', { bg: '#f3efe6', fg: '#a5100d', size: 44, w: 192, h: 96, sub: 'ABC 粉末' }), roughness: 0.6 });
      el.userData.zoneOwned = true;
      const le = new THREE.Mesh(new THREE.CylinderGeometry(0.0805, 0.0805, 0.16, 24, 1, true, -0.8, 1.6), el);
      le.applyMatrix4(p.clone().multiply(mat(0, 0.3, 0, 0, -Math.PI / 2, 0)));
      this.group.add(le);
    }
    // smoke detectors & return-air grilles in the ceiling
    const cy = F0 + CORRIDOR_CEILING;
    for (let z = -18.6; z > COR.z0 + 1; z -= 8.1) {
      b.add(lathe(smoothProfile([[0.001, 0], [0.06, 0], [0.065, -0.015], [0.05, -0.035], [0.001, -0.04]], 10), 24), W.grille, mat(-1.0, cy, z));
      b.add(box(0.6, 0.01, 0.3, { bevel: 0.002 }), W.grille, mat(-1.0, cy - 0.005, z - 4.05));
      for (let k = 0; k < 14; k++) b.add(box(0.56, 0.012, 0.006, { bevel: 0 }), M.iron, mat(-1.0, cy - 0.012, z - 4.05 - 0.13 + k * 0.02));
    }
    // emergency exit sign hung from the ceiling, visible from the lobby end (arrow ahead)
    {
      const m = new THREE.MeshStandardMaterial({ map: exitSignTexture(0), roughness: 0.4 });
      m.emissiveMap = m.map; m.emissive = new THREE.Color(1, 1, 1); m.emissiveIntensity = 0.9; m.userData.zoneOwned = true;
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.17, 0.04), [W.grille, W.grille, W.grille, W.grille, m, m]);
      g.position.set(-1.0, cy - 0.32, -22.5);
      this.group.add(g);
      b.add(tube(new THREE.LineCurve3(V3(-1.15, cy - 0.24, -22.5), V3(-1.15, cy, -22.5)), 1, 0.004, 6), M.brass, null);
      b.add(tube(new THREE.LineCurve3(V3(-0.85, cy - 0.24, -22.5), V3(-0.85, cy, -22.5)), 1, 0.004, 6), M.brass, null);
      this.glow.push({ pos: V3(-1.0, cy - 0.5, -22.5), intensity: 0.3, color: new THREE.Color(0.3, 1.0, 0.5) });
    }
    // housekeeping: a room-service tray left outside 207 (lived-in)
    {
      const zc = -17.25 - 3 * 4.05 + 0.75;
      const p = mat(COR.x0 + 0.3, F0, zc);
      b.add(box(0.46, 0.02, 0.34, { bevel: 0.006 }), M.chrome, p.clone().multiply(mat(0, 0.01, 0)));
      b.add(lathe(smoothProfile([[0.001, 0], [0.1, 0], [0.12, 0.012], [0.13, 0.018]], 8), 24), W.porcelain, p.clone().multiply(mat(-0.08, 0.02, 0.02)));
      b.add(lathe(smoothProfile([[0.001, 0], [0.035, 0], [0.04, 0.07], [0.045, 0.08]], 10), 16), W.porcelain, p.clone().multiply(mat(0.12, 0.02, -0.08)));
      b.add(new THREE.TorusGeometry(0.03, 0.006, 6, 12, Math.PI).rotateY(Math.PI / 2), W.porcelain, p.clone().multiply(mat(0.165, 0.065, -0.08)));
    }
  }

  async prints(ctx, Fe) {
    // three framed prints (CC0 Poly Haven model) between the east-side doors at eye height
    for (const z of [-21.3, -29.45 + 1.7, -37.4]) {
      const o = await loadModel('fancy_picture_frame_01');
      if (!o) return;
      o.scale.setScalar(1.15);
      o.applyMatrix4(Fe.clone().multiply(mat(z - COR.z0, 1.62, 0.0)));
      this.group.add(o);
    }
  }
}

/** a gathered drape: vertical folds that fan out at the hem, slightly swaying */
export function drapeGeometry(w, h, gather, side) {
  const nx = 28, ny = 24;
  const g = new THREE.PlaneGeometry(w, h, nx, ny);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const t = (y + h / 2) / h; // 0 bottom .. 1 top
    // tie-back at 35 % height pulls the panel towards the wall side
    const tie = Math.exp(-Math.pow((t - 0.35) / 0.12, 2));
    const pinch = 1 - 0.55 * tie;
    const fold = Math.sin((x / w + 0.5) * Math.PI * 7) * 0.035 * (0.6 + 0.4 * (1 - t)) + Math.sin((x / w) * Math.PI * 17 + t * 3) * 0.008;
    p.setX(i, x * pinch + side * tie * w * 0.25);
    p.setY(i, y + h / 2);
    p.setZ(i, fold + (1 - t) * 0.03);
    uv.setXY(i, (x / w + 0.5) * w / 0.6, t * h / 0.6);
  }
  g.computeVertexNormals();
  return g;
}
