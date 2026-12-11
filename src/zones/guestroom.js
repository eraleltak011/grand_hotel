// Room 201: ocean-view twin (≈31 m²) at the south end of the 2F guest wing.
//   entry hall (closet, luggage rack, slippers)  ->  bedroom (two beds on a shared headboard console,
//   writing desk + mirror, TV cabinet, window bay with two armchairs, tea table and floor lamp)
//   bathroom off the entry hall (tiled tub with shower, vanity with mirror, WC, towels).
// Plan: x -10.4 (sea-facing facade) .. -2.35 (corridor wall), z -18.55 (north party wall) .. -14.65.
import * as THREE from 'three';
import { Zone, WalkRect } from '../world/Zone.js';
import { Batcher, box, mat, lathe, smoothProfile, tube, extrude, clean, rng } from '../geom.js';
import { LEVEL, ROOM_CEILING } from '../world/layout.js';
import { zoneMaterials } from '../world/zoneMaterials.js';
import { wingMaterials } from './wingMaterials.js';
import { wallFrame, wallSlab, skirting, cornice } from '../assets/interior.js';
import { Door } from '../assets/door.js';
import { tableLamp, floorLamp, ceilingDome, WARM } from '../assets/lamps.js';
import { bookletTexture, pamphletTexture, newspaperTexture } from '../assets/signs.js';
import { loadModel } from '../assets/models.js';
import { wingWestWindows } from '../exterior/facade.js';
import { drapeGeometry } from './corridor.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const F0 = LEVEL['2F'];
const H = ROOM_CEILING;
export const ROOM = { x0: -10.4, x1: -2.35, z0: -18.55, z1: -14.65, xP: -5.05, zBath: -16.65, zEntry: -16.75, entryH: 2.4 };
const ENTRY_DOOR = { zc: -17.25, w: 0.9, h: 2.1 };
const BATH_DOOR = { xc: -3.6, w: 0.7, h: 2.0 };

export class GuestRoomZone extends Zone {
  constructor(def) {
    super(def);
    this.probePoint = V3(-7.4, F0 + 1.4, -17.2);
    this.probeIntensity = 0.6;
    this.orbitView = [[-3.2, F0 + 2.1, -17.6], [-9.6, F0 + 0.9, -16.4], 70];
  }

  async build(ctx) {
    const { renderer, quality, hi } = ctx;
    const M = zoneMaterials(ctx.M, this, 'M:');
    const W = zoneMaterials(await wingMaterials(renderer, ctx.M, quality), this, 'W:');
    this.M = M; this.W = W; this.hi = hi;
    const b = new Batcher();
    this.b = b;
    this.pendingDoors = [];
    this.shell(b, M, W);
    this.windowBay(b, M, W);
    this.beds(b, M, W);
    this.desk(b, M, W);
    this.entry(b, M, W);
    this.bathroom(b, M, W);
    await this.models(M, W);
    b.build(this.group, { name: 'room201' });
    this.walkAreas();
  }

  // ------------------------------------------------------------------ shell
  shell(b, M, W) {
    const R = ROOM;
    const t = 0.012;
    // finished wall faces (the structure behind belongs to the facade / corridor / party walls)
    const win = wingWestWindows().find((w) => w.room === 'room201');
    this.win = win;
    // west (window) wall: runs south->north? frame x along -z starting at z1, normal +x
    const Fw = wallFrame(V3(R.x0 + 0.002, F0, R.z1), V3(0, 0, -1), V3(1, 0, 0));
    const holeW = { u0: R.z1 - win.u1, u1: R.z1 - win.u0, v0: win.v0 - F0, v1: win.v1 - F0 };
    wallSlab(b, W.paint, Fw, R.z1 - R.z0, H, t, [holeW]);
    // north party wall (bedroom + entry), face at z0, normal +z, runs west->east
    const Fn = wallFrame(V3(R.x0, F0, R.z0), V3(1, 0, 0), V3(0, 0, 1));
    wallSlab(b, W.paint, Fn, R.x1 - R.x0, H, 0.15);
    // south wall of the bedroom (behind the headboards), face at z1, normal -z, runs east->west from xP
    const Fs = wallFrame(V3(R.xP, F0, R.z1), V3(-1, 0, 0), V3(0, 0, -1));
    wallSlab(b, W.paint, Fs, R.xP - R.x0, H, 0.15);
    // corridor wall, room face (entry hall + bathroom), normal -x, runs north->south
    const Fe = wallFrame(V3(R.x1 - 0.002, F0, R.z0), V3(0, 0, 1), V3(-1, 0, 0));
    const holeE = { u0: ENTRY_DOOR.zc - ENTRY_DOOR.w / 2 - R.z0, u1: ENTRY_DOOR.zc + ENTRY_DOOR.w / 2 - R.z0, v0: 0, v1: ENTRY_DOOR.h };
    wallSlab(b, W.paint, Fe, R.z1 - R.z0, H, t, [holeE]);
    // partition bedroom | bathroom (x = xP, 0.1 thick), bedroom face
    const Fp = wallFrame(V3(R.xP, F0, R.zEntry), V3(0, 0, 1), V3(-1, 0, 0));
    wallSlab(b, W.paint, Fp, R.z1 - R.zEntry, H, 0.1);
    // partition entry | bathroom (z = zEntry .. zBath), entry face (normal -z), with the bath door
    const Fb = wallFrame(V3(R.x1, F0, R.zEntry), V3(-1, 0, 0), V3(0, 0, -1));
    const holeB = { u0: R.x1 - (BATH_DOOR.xc + BATH_DOOR.w / 2), u1: R.x1 - (BATH_DOOR.xc - BATH_DOOR.w / 2), v0: 0, v1: BATH_DOOR.h };
    wallSlab(b, W.paint, Fb, R.x1 - (R.xP + 0.1), R.entryH, 0.1, [holeB]);
    // bulkhead over the entry hall -> bedroom opening and the lowered entry ceiling
    b.add(box(0.12, H - R.entryH, R.zEntry - R.z0, { bevel: 0.004 }), W.paintCeiling, mat(R.xP + 0.04, F0 + R.entryH + (H - R.entryH) / 2, (R.z0 + R.zEntry) / 2));
    b.add(box(R.x1 - R.xP, 0.04, R.zEntry - R.z0, { bevel: 0 }), W.paintCeiling, mat((R.xP + R.x1) / 2, F0 + R.entryH + 0.02, (R.z0 + R.zEntry) / 2));
    // floors: carpet in the bedroom, parquet in the entry hall, marble tile in the bathroom
    const plane = (x0, x1, z0, z1, m, rep) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2);
      const uv = g.attributes.uv, p = g.attributes.position;
      for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + (x0 + x1) / 2) / rep, -(p.getZ(i) + (z0 + z1) / 2) / rep);
      b.add(g, m, mat((x0 + x1) / 2, F0 + 0.004, (z0 + z1) / 2));
    };
    plane(R.x0, R.xP, R.z0, R.z1, W.roomCarpet, 2.0);
    plane(R.xP, R.x1, R.z0, R.zEntry, W.parquet, 1.4);
    plane(R.xP + 0.1, R.x1, R.zBath, R.z1, W.tileFloor, 1.2);
    // the carpet edge meets the parquet under a brass threshold strip
    b.add(box(0.03, 0.006, R.zEntry - R.z0, { bevel: 0.002 }), M.brass, mat(R.xP, F0 + 0.007, (R.z0 + R.zEntry) / 2));
    // ceilings (bedroom has a shallow cove)
    b.add(box(R.xP - R.x0, 0.05, R.z1 - R.z0, { bevel: 0, uvScale: 2.2 }), W.paintCeiling, mat((R.x0 + R.xP) / 2, F0 + H + 0.025, (R.z0 + R.z1) / 2));
    b.add(box(R.x1 - R.xP, 0.05, R.z1 - R.zBath, { bevel: 0, uvScale: 2.2 }), W.paintCeiling, mat((R.xP + R.x1) / 2, F0 + 2.3 + 0.025, (R.zBath + R.z1) / 2));
    // trim: skirting + cornice + picture rail in the bedroom; skirting in the entry
    const bedroomWalls = [
      [wallFrame(V3(R.x0 + 0.014, F0, R.z1), V3(0, 0, -1), V3(1, 0, 0)), R.z1 - R.z0, [holeW]],
      [wallFrame(V3(R.x0, F0, R.z0), V3(1, 0, 0), V3(0, 0, 1)), R.xP - R.x0, []],
      [Fs, R.xP - R.x0, []],
      [wallFrame(V3(R.xP - 0.1, F0, R.zEntry), V3(0, 0, 1), V3(-1, 0, 0)), R.z1 - R.zEntry, []],
    ];
    for (const [F, L, holes] of bedroomWalls) {
      skirting(b, M, F, L, holes, { trim: M.woodDark });
      cornice(b, M, F, L, H, { holes, trim: M.woodDark });
    }
    skirting(b, M, wallFrame(V3(R.xP, F0, R.z0), V3(1, 0, 0), V3(0, 0, 1)), R.x1 - R.xP, [], { trim: M.woodDark });
    skirting(b, M, Fe.clone().multiply(mat(0, 0, 0.012)), R.zEntry - R.z0, [holeE], { trim: M.woodDark });
    skirting(b, M, Fb, R.x1 - (R.xP + 0.1), [holeB], { trim: M.woodDark });
    // entry door (201) room-side casing; the leaf and jambs are built by the corridor
    const F201 = new THREE.Matrix4().makeBasis(V3(0, 0, 1), V3(0, 1, 0), V3(-1, 0, 0)).setPosition(R.x1, F0, ENTRY_DOOR.zc);
    Door.frameParts(b, M, F201, { width: ENTRY_DOOR.w, height: ENTRY_DOOR.h, wallT: 0.15, faces: [1], jambs: false, threshold: false });
    // door chain, fire-escape map and a room-key holder (master switch) by the door
    {
      const at = (x, y, z, ...r) => mat(x, y, z, ...r);
      b.add(box(0.07, 0.11, 0.012, { bevel: 0.003 }), M.brass, at(R.x1 - 0.008, F0 + 1.2, ENTRY_DOOR.zc - ENTRY_DOOR.w / 2 - 0.22, 0, Math.PI / 2, 0));
      b.add(box(0.045, 0.06, 0.02, { bevel: 0.004 }), W.bakelite, at(R.x1 - 0.016, F0 + 1.21, ENTRY_DOOR.zc - ENTRY_DOOR.w / 2 - 0.22, 0, Math.PI / 2, 0));
      for (const dy of [0, 0.075]) {
        b.add(box(0.08, 0.08, 0.008, { bevel: 0.002 }), W.porcelain, at(R.x1 - 0.006, F0 + 1.05 + dy, ENTRY_DOOR.zc - ENTRY_DOOR.w / 2 - 0.22, 0, Math.PI / 2, 0));
        b.add(box(0.016, 0.03, 0.012, { bevel: 0.003 }), W.bakelite, at(R.x1 - 0.012, F0 + 1.05 + dy, ENTRY_DOOR.zc - ENTRY_DOOR.w / 2 - 0.22, 0, Math.PI / 2, 0));
      }
    }
  }

  // ------------------------------------------------------------------ window
  windowBay(b, M, W) {
    const { win } = this;
    const x = ROOM.x0;
    const z0 = win.u0, z1 = win.u1, y0 = win.v0, y1 = win.v1;
    const zc = (z0 + z1) / 2, wd = z1 - z0, hh = y1 - y0;
    const reveal = 0.3; // facade wall x -10.7 .. -10.4
    // reveal linings & marble sill board
    b.add(box(reveal, 0.03, wd, { bevel: 0 }), M.wood, mat(x - reveal / 2, y1 - 0.015, zc));
    b.add(box(reveal, hh, 0.03, { bevel: 0, grain: 'y' }), M.wood, mat(x - reveal / 2, (y0 + y1) / 2, z0 + 0.015));
    b.add(box(reveal, hh, 0.03, { bevel: 0, grain: 'y' }), M.wood, mat(x - reveal / 2, (y0 + y1) / 2, z1 - 0.015));
    b.add(box(reveal + 0.14, 0.04, wd + 0.16, { bevel: 0.008 }), M.marbleTop, mat(x - reveal / 2 + 0.07, y0 - 0.02, zc));
    // under-sill panel with a radiator grille (perimeter heating of the period)
    b.add(box(0.2, y0 - F0 - 0.2, wd - 0.2, { bevel: 0.01 }), M.woodFurniture, mat(x + 0.1, F0 + (y0 - F0) / 2 + 0.07, zc));
    for (let k = 0; k < 26; k++) b.add(box(0.012, 0.22, 0.012, { bevel: 0 }), M.brass, mat(x + 0.205, F0 + 0.36, z0 + 0.25 + k * (wd - 0.5) / 25));
    // steel casement frame: two side-hung sashes and a fixed transom (frame line at x - 0.12)
    const fx = x - 0.12;
    const bar = (w, h, z, y, d = 0.05) => b.add(box(d, h, w, { bevel: 0.004, grain: h > w ? 'y' : 'x' }), M.woodDark, mat(fx, y, z));
    bar(wd, 0.07, zc, y0 + 0.035); bar(wd, 0.07, zc, y1 - 0.035);
    bar(0.07, hh, z0 + 0.035, (y0 + y1) / 2); bar(0.07, hh, z1 - 0.035, (y0 + y1) / 2);
    const yT = y0 + hh * 0.74;
    bar(wd, 0.06, zc, yT);
    bar(0.06, yT - y0, zc, (y0 + yT) / 2);
    // sash glazing bars (2 x 3 lights per sash)
    for (const s of [-1, 1]) {
      const zz = zc + s * wd / 4;
      bar(0.025, yT - y0 - 0.06, zz, (y0 + yT) / 2, 0.035);
      for (const k of [1, 2]) bar(wd / 2 - 0.08, 0.025, zz, y0 + (yT - y0) * k / 3, 0.035);
      // cockspur handle
      b.add(box(0.02, 0.12, 0.02, { bevel: 0.006 }), M.brass, mat(fx + 0.045, y0 + (yT - y0) * 0.48, zc + s * 0.07));
    }
    for (const k of [1, 2, 3]) bar(0.022, y1 - yT - 0.06, z0 + wd * k / 4, (yT + y1) / 2, 0.035);
    b.add(box(0.006, hh - 0.1, wd - 0.1, { bevel: 0 }), M.windowGlass, mat(fx - 0.01, (y0 + y1) / 2, zc));
    // curtains: pelmet box, lace sheers (closed), blackout drapes drawn to the sides
    const cy = F0 + H - 0.02;
    b.add(box(0.2, 0.26, wd + 1.3, { bevel: 0.01 }), M.woodFurniture, mat(x + 0.1, cy - 0.13, zc));
    b.add(box(0.012, 0.22, wd + 1.24, { bevel: 0.003 }), W.drape, mat(x + 0.205, cy - 0.13, zc));
    const laceH = cy - 0.27 - (F0 + 0.03);
    for (const s of [-1, 1]) {
      const lw = 0.75;
      const lace = new THREE.PlaneGeometry(lw, laceH, 40, 8);
      const lp = lace.attributes.position, luv = lace.attributes.uv;
      for (let i = 0; i < lp.count; i++) {
        const u = lp.getX(i), v = lp.getY(i);
        lp.setZ(i, 0.025 * Math.sin(u * 30) + 0.008 * Math.sin(u * 57 + v * 2) + 0.01 * Math.sin(v * 1.7 + u * 3));
        luv.setXY(i, (u + lw / 2) / 0.42, (v + laceH / 2) / 0.42);
      }
      lace.computeVertexNormals();
      b.add(lace, W.lace, mat(x + 0.07, F0 + 0.03 + laceH / 2, zc + s * (wd / 2 - 0.12), 0, Math.PI / 2, 0));
    }
    for (const s of [-1, 1]) {
      const g = drapeGeometry(0.62, laceH + 0.02, 0.5, -s);
      b.add(g, W.drape, mat(x + 0.13, F0 + 0.01, zc + s * (wd / 2 + 0.3), 0, Math.PI / 2, 0));
      // tassel tie-back
      b.add(new THREE.SphereGeometry(0.035, 12, 8).scale(1, 1.6, 1), W.velvet, mat(x + 0.2, F0 + 0.95, zc + s * (wd / 2 + 0.38)));
      b.add(new THREE.SphereGeometry(0.02, 8, 6), M.brass, mat(x + 0.02, F0 + 0.95, zc + s * (wd / 2 + 0.6)));
    }
  }

  // ------------------------------------------------------------------ beds & headboard console
  beds(b, M, W) {
    const zHead = ROOM.z1;
    this.bedX = [-6.5, -8.1];
    const consoleX = -7.3;
    // shared headboard wall panel (walnut frame, velvet upholstered pads)
    const pw = 3.5, ph = 1.05, py = F0 + 0.38;
    const pcx = -7.3;
    b.add(box(pw, ph + 0.08, 0.05, { bevel: 0.01, uvScale: 1.2 }), M.woodFurniture, mat(pcx, py + ph / 2, zHead - 0.025));
    b.add(box(pw + 0.05, 0.05, 0.08, { bevel: 0.012, uvScale: 1.2 }), M.woodDark, mat(pcx, py + ph + 0.06, zHead - 0.04));
    for (const bx of this.bedX) {
      // tufted pad: subdivided cushion with buttons on a diamond grid
      const g = tuftedPad(1.0, 0.62, 0.05, 6, 3);
      b.add(g, W.velvet, mat(bx, py + 0.58, zHead - 0.05));
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
        if ((i + j) % 2) continue;
        b.add(new THREE.SphereGeometry(0.011, 8, 6), W.velvet, mat(bx - 0.5 + (i + 0.5) * 1.0 / 6, py + 0.58 - 0.31 + (j + 0.5) * 0.62 / 3, zHead - 0.05 - 0.025));
      }
      // welt piping around the pad
      b.add(tube(new THREE.CatmullRomCurve3(roundedRectPts(1.0, 0.62, 0.04).map(([u, v]) => V3(bx + u, py + 0.58 + v, zHead - 0.055)), true), 160, 0.006, 6, true), M.woodDark, null);
      this.bedFrame(b, M, W, bx, zHead);
    }
    // bedside console (built into the headboard): drawers, control panel with dials & switches
    {
      const cx = consoleX, cz = zHead - 0.25;
      b.add(box(0.56, 0.56, 0.42, { bevel: 0.01, uvScale: 1 }), M.woodFurniture, mat(cx, F0 + 0.28 + 0.04, cz + 0.02));
      b.add(box(0.6, 0.03, 0.46, { bevel: 0.008 }), M.woodDark, mat(cx, F0 + 0.615, cz + 0.02));
      for (const y of [0.2, 0.42]) {
        b.add(box(0.5, 0.18, 0.01, { bevel: 0.004, uvScale: 1 }), M.woodFurniture, mat(cx, F0 + y, cz - 0.195));
        b.add(lathe(smoothProfile([[0.001, 0], [0.012, 0.004], [0.01, 0.016], [0.001, 0.02]], 6), 12).rotateX(-Math.PI / 2), M.brass, mat(cx, F0 + y, cz - 0.2));
      }
      // sloped control panel (radio, clock, light switches) set into the headboard above
      const pz = zHead - 0.07;
      b.add(box(0.5, 0.2, 0.06, { bevel: 0.01 }), M.woodDark, mat(cx, F0 + 0.74, pz, -0.35, 0, 0));
      b.add(box(0.44, 0.14, 0.004, { bevel: 0.002 }), M.brass, mat(cx, F0 + 0.745, pz - 0.034, -0.35, 0, 0));
      for (let k = 0; k < 5; k++) b.add(new THREE.CylinderGeometry(0.012, 0.014, 0.018, 14).rotateX(Math.PI / 2 - 0.35), W.bakelite, mat(cx - 0.17 + k * 0.085, F0 + 0.72, pz - 0.045));
      // little clock face
      const cf = new THREE.MeshStandardMaterial({ map: clockFace(), roughness: 0.3 });
      cf.userData.zoneOwned = true;
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.035, 24), cf);
      face.position.set(cx, F0 + 0.775, pz - 0.046);
      face.rotation.set(-0.35 + Math.PI, 0, Math.PI);
      face.rotation.set(0.35, Math.PI, 0);
      this.group.add(face);
      // telephone & table lamp on the console
      this.telephone(b, M, W, cx + 0.14, F0 + 0.63, cz + 0.05, 0.3);
      const l = tableLamp(b, M, W, cx - 0.1, F0 + 0.63, cz + 0.03, { s: 0.85, base: 'porcelain' });
      this.lights.push({ ...l, intensity: 5.5, priority: 2 });
    }
    // bed-end luggage bench is omitted; instead a folded bed scarf on each bed
  }

  bedFrame(b, M, W, bx, zHead) {
    const L = 2.0, Wd = 1.0;
    const zc = zHead - 0.06 - L / 2;
    // base (box spring) with a tailored valance, mattress, wooden plinth with turned feet
    b.add(box(Wd + 0.02, 0.07, L + 0.02, { bevel: 0.01 }), M.woodDark, mat(bx, F0 + 0.075, zc));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(lathe(smoothProfile([[0.025, 0], [0.022, 0.03], [0.03, 0.05]], 6), 12), M.woodDark, mat(bx + sx * (Wd / 2 - 0.05), F0, zc + sz * (L / 2 - 0.05)));
    // valance: a pleated skirt around the sides and the foot
    const skirt = (len, rot, x, z) => {
      const g = new THREE.PlaneGeometry(len, 0.22, Math.round(len * 40), 2);
      const p = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < p.count; i++) { const u = p.getX(i); p.setZ(i, 0.008 * Math.sin(u * Math.PI * 2 / 0.12) * (Math.abs(u) > len / 2 - 0.15 ? 2.5 : 0.4)); uv.setXY(i, (u + len / 2) / 0.6, (p.getY(i) + 0.11) / 0.6); }
      g.computeVertexNormals();
      b.add(g, W.linen, mat(x, F0 + 0.22, z, 0, rot, 0));
    };
    skirt(L, Math.PI / 2, bx - Wd / 2 - 0.012, zc);
    skirt(L, -Math.PI / 2, bx + Wd / 2 + 0.012, zc);
    skirt(Wd + 0.02, Math.PI, bx, zc - L / 2 - 0.012);
    b.add(box(Wd, 0.2, L, { bevel: 0.02, seg: 3 }), W.linen, mat(bx, F0 + 0.21, zc));
    b.add(box(Wd - 0.01, 0.24, L - 0.01, { bevel: 0.06, seg: 4 }), W.linen, mat(bx, F0 + 0.43, zc));
  }

  // ------------------------------------------------------------------ desk, TV, minibar, mirror
  desk(b, M, W) {
    const z = ROOM.z0;
    const dx = -6.9, dw = 1.35, dd = 0.55, dh = 0.72;
    const at = (...a) => mat(dx, F0, z + dd / 2).multiply(mat(...a));
    // writing desk: top with a moulded edge, apron with a drawer, tapered legs
    b.add(box(dw, 0.035, dd, { bevel: 0.01, seg: 3, uvScale: 1.2 }), M.woodFurniture, at(0, dh - 0.0175, 0));
    b.add(box(dw - 0.08, 0.12, dd - 0.06, { bevel: 0.004, uvScale: 1.2 }), M.woodFurniture, at(0, dh - 0.095, 0));
    b.add(box(0.5, 0.09, 0.01, { bevel: 0.003, uvScale: 1.2 }), M.woodFurniture, at(0.25, dh - 0.095, dd / 2 - 0.025));
    b.add(lathe(smoothProfile([[0.001, 0], [0.012, 0.004], [0.01, 0.016], [0.001, 0.02]], 6), 12).rotateX(Math.PI / 2), M.brass, at(0.25, dh - 0.095, dd / 2 - 0.02));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const g = lathe(smoothProfile([[0.016, 0], [0.02, 0.2], [0.026, 0.5], [0.028, 0.58]], 10), 12);
      b.add(g, M.woodFurniture, at(sx * (dw / 2 - 0.05), 0, sz * (dd / 2 - 0.05)));
    }
    // desk chair: upholstered seat & back, curved back rail
    this.deskChair(b, M, W, dx - 0.15, z + 0.76, Math.PI + 0.08); // tucked in at the desk
    // desk-top: lamp, guest booklet, blotter, pen tray, pamphlets, notepad
    const l = tableLamp(b, M, W, dx - 0.5, F0 + dh, z + 0.2, { s: 0.75 });
    this.lights.push({ ...l, intensity: 4.5, priority: 2 });
    b.add(box(0.5, 0.004, 0.34, { bevel: 0.002 }), M.leather || M.woodDark, at(0.1, dh + 0.002, 0.04));
    this.flatCard(bookletTexture(), 0.21, 0.29, V3(dx + 0.12, F0 + dh + 0.008, z + 0.32), -0.12, 0.012);
    this.flatCard(pamphletTexture(0), 0.1, 0.2, V3(dx + 0.52, F0 + dh + 0.004, z + 0.2), 0.2, 0.002);
    this.flatCard(pamphletTexture(1), 0.1, 0.2, V3(dx + 0.56, F0 + dh + 0.007, z + 0.22), 0.05, 0.002);
    // oval mirror with a gilt frame above the desk
    const mw = 0.62, mh = 0.84;
    const mirror = new THREE.Mesh(new THREE.CircleGeometry(1, 64).scale(mw / 2, mh / 2, 1), W.mirror);
    mirror.position.set(dx, F0 + 1.55, z + 0.03);
    this.group.add(mirror);
    const ring = [];
    for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2; ring.push(V3(Math.cos(a) * (mw / 2 + 0.03), Math.sin(a) * (mh / 2 + 0.03), 0)); }
    b.add(tube(new THREE.CatmullRomCurve3(ring, true), 192, 0.03, 10, true), M.gilt || M.brass, mat(dx, F0 + 1.55, z + 0.03));
    // TV cabinet with a minibar and a flat TV (the room is still in service)
    const tx = -5.65, tw = 0.95, td = 0.5, th = 0.62;
    b.add(box(tw, th, td, { bevel: 0.01, uvScale: 1.2 }), M.woodFurniture, mat(tx, F0 + th / 2 + 0.04, z + td / 2));
    b.add(box(tw + 0.03, 0.03, td + 0.03, { bevel: 0.008 }), M.woodDark, mat(tx, F0 + th + 0.055, z + td / 2));
    for (const s of [-1, 1]) {
      b.add(box(tw / 2 - 0.03, th - 0.1, 0.012, { bevel: 0.004, uvScale: 1.2, grain: 'y' }), M.woodFurniture, mat(tx + s * tw / 4, F0 + th / 2 + 0.04, z + td + 0.004));
      b.add(box(0.012, 0.08, 0.015, { bevel: 0.004 }), M.brass, mat(tx + s * 0.04, F0 + th / 2 + 0.06, z + td + 0.02));
    }
    for (const xx of [-0.4, 0.4]) b.add(box(0.05, 0.04, 0.05, { bevel: 0.006 }), M.woodDark, mat(tx + xx, F0 + 0.02, z + td / 2));
    const tvW = 0.82, tvH = 0.48;
    b.add(box(tvW, tvH, 0.035, { bevel: 0.006 }), W.bakelite, mat(tx, F0 + th + 0.12 + tvH / 2, z + 0.16));
    b.add(box(tvW - 0.02, tvH - 0.02, 0.002, { bevel: 0 }), W.screen, mat(tx, F0 + th + 0.12 + tvH / 2, z + 0.178));
    b.add(box(0.2, 0.01, 0.14, { bevel: 0.004 }), W.bakelite, mat(tx, F0 + th + 0.075, z + 0.16));
    b.add(box(0.04, 0.06, 0.03, { bevel: 0.004 }), W.bakelite, mat(tx, F0 + th + 0.1, z + 0.16));
    // tea tray with a thermos pot & two lidded cups on the cabinet
    this.colliders.push(
      { x0: dx - dw / 2, x1: dx + dw / 2, z0: z, z1: z + dd, y0: F0, y1: F0 + 1 },
      { x0: tx - tw / 2, x1: tx + tw / 2, z0: z, z1: z + td, y0: F0, y1: F0 + 1 },
      { x0: dx - 0.4, x1: dx + 0.1, z0: z + 0.55, z1: z + 0.98, y0: F0, y1: F0 + 1 },
    );
  }

  deskChair(b, M, W, x, z, ry) {
    const at = (...a) => mat(x, F0, z, 0, ry, 0).multiply(mat(...a));
    b.add(box(0.46, 0.08, 0.44, { bevel: 0.035, seg: 4 }), W.velvet, at(0, 0.47, 0));
    b.add(box(0.46, 0.035, 0.44, { bevel: 0.008 }), M.woodFurniture, at(0, 0.415, 0));
    for (const sx of [-1, 1]) {
      b.add(lathe(smoothProfile([[0.016, 0], [0.019, 0.2], [0.022, 0.4]], 8), 10), M.woodFurniture, at(sx * 0.2, 0, -0.18));
      // back legs rise into the back posts with a slight rake
      b.add(tube(new THREE.CatmullRomCurve3([V3(sx * 0.2, 0, 0.2), V3(sx * 0.2, 0.42, 0.19), V3(sx * 0.19, 0.9, 0.25)]), 16, 0.018, 8), M.woodFurniture, at());
    }
    b.add(box(0.4, 0.3, 0.06, { bevel: 0.025, seg: 3 }), W.velvet, at(0, 0.7, 0.215, -0.12, 0, 0));
    b.add(tube(new THREE.CatmullRomCurve3([V3(-0.2, 0.89, 0.245), V3(0, 0.91, 0.27), V3(0.2, 0.89, 0.245)]), 16, 0.02, 8), M.woodFurniture, at());
  }

  telephone(b, M, W, x, y, z, ry) {
    const at = (...a) => mat(x, y, z, 0, ry, 0).multiply(mat(...a));
    // 1970s push-button desk phone: wedge body, handset on the cradle, coiled cord
    const sh = new THREE.Shape();
    sh.moveTo(-0.09, 0); sh.lineTo(0.09, 0); sh.lineTo(0.085, 0.045); sh.lineTo(-0.085, 0.075); sh.lineTo(-0.09, 0);
    const body = extrude(sh, 0.18, { bevel: 0.012, bevelSeg: 3 });
    b.add(body, W.porcelain, at(0, 0, -0.09, 0, Math.PI / 2, 0));
    for (let i = 0; i < 12; i++) b.add(box(0.016, 0.006, 0.014, { bevel: 0.002 }), W.bakelite, at(-0.03 + (i % 3) * 0.022, 0.06 - Math.floor(i / 3) * 0.0, 0.03 - Math.floor(i / 3) * 0.02, 0, 0, 0.18));
    const hs = new THREE.CatmullRomCurve3([V3(0, 0.1, -0.09), V3(0, 0.12, -0.04), V3(0, 0.122, 0.04), V3(0, 0.1, 0.09)]);
    b.add(tube(hs, 16, 0.014, 8), W.porcelain, at(-0.055, 0, 0));
    for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.026, 12, 8).scale(1, 0.55, 1.15), W.porcelain, at(-0.055, 0.098, s * 0.09));
    const coil = [];
    for (let i = 0; i <= 160; i++) { const t = i / 160; const a = t * Math.PI * 2 * 18; coil.push(V3(-0.1 - 0.04 * Math.sin(t * Math.PI) + 0.006 * Math.cos(a), 0.012 + 0.006 * Math.sin(a), 0.1 - t * 0.12)); }
    b.add(tube(new THREE.CatmullRomCurve3(coil), 320, 0.0025, 4), W.porcelain, at());
  }

  flatCard(tex, w, h, pos, ry, thick = 0.003) {
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 });
    m.userData.zoneOwned = true;
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, thick, h), [this.W.porcelain, this.W.porcelain, m, this.W.porcelain, this.W.porcelain, this.W.porcelain]);
    o.position.copy(pos); o.position.y += thick / 2;
    o.rotation.y = ry;
    o.castShadow = true; o.receiveShadow = true;
    this.group.add(o);
  }

  // ------------------------------------------------------------------ entry hall
  entry(b, M, W) {
    const R = ROOM;
    // wardrobe: full-height louvred bi-fold doors on the north wall
    const cx0 = R.xP + 0.12, cx1 = -3.2, cd = 0.6, ch = R.entryH;
    const cxm = (cx0 + cx1) / 2, cw = cx1 - cx0;
    b.add(box(cw + 0.06, 0.06, cd, { bevel: 0.006 }), M.woodFurniture, mat(cxm, F0 + ch - 0.03, R.z0 + cd / 2));
    b.add(box(0.04, ch, cd, { bevel: 0.004, grain: 'y' }), M.woodFurniture, mat(cx0 - 0.02, F0 + ch / 2, R.z0 + cd / 2));
    b.add(box(0.04, ch, cd, { bevel: 0.004, grain: 'y' }), M.woodFurniture, mat(cx1 + 0.02, F0 + ch / 2, R.z0 + cd / 2));
    const leaves = 4, lw = cw / leaves;
    for (let i = 0; i < leaves; i++) {
      const lx = cx0 + (i + 0.5) * lw;
      const fz = R.z0 + cd + 0.01;
      const at = (...a) => mat(lx, F0, fz).multiply(mat(...a));
      const H2 = ch - 0.09;
      b.add(box(0.06, H2, 0.03, { bevel: 0.004, grain: 'y' }), M.woodFurniture, at(-lw / 2 + 0.03, H2 / 2 + 0.02, 0));
      b.add(box(0.06, H2, 0.03, { bevel: 0.004, grain: 'y' }), M.woodFurniture, at(lw / 2 - 0.03, H2 / 2 + 0.02, 0));
      for (const y of [0.07, H2 * 0.48, H2 - 0.03]) b.add(box(lw - 0.1, 0.08, 0.03, { bevel: 0.004 }), M.woodFurniture, at(0, y + 0.02, 0));
      // louvres (angled slats)
      for (const [ya, yb] of [[0.13, H2 * 0.48 - 0.05], [H2 * 0.48 + 0.05, H2 - 0.08]]) {
        const n = Math.floor((yb - ya) / 0.045);
        for (let k = 0; k < n; k++) b.add(box(lw - 0.11, 0.045, 0.006, { bevel: 0.001 }), M.woodFurniture, at(0, ya + 0.022 + k * (yb - ya) / n, 0, -0.75, 0, 0));
      }
      if (i === 1 || i === 2) b.add(lathe(smoothProfile([[0.001, 0], [0.012, 0.004], [0.01, 0.018], [0.001, 0.022]], 6), 12).rotateX(Math.PI / 2), M.brass, at((i === 1 ? 1 : -1) * (lw / 2 - 0.06), 1.05, 0.015));
    }
    // luggage rack (folding, brass-capped, webbing straps) and the suitcase on it (CC0 model)
    {
      const x = -2.85, z = R.z0 + 0.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(tube(new THREE.LineCurve3(V3(x + sx * 0.26, F0, z + sz * 0.16), V3(x - sx * 0.26, F0 + 0.48, z + sz * 0.16)), 2, 0.012, 8), M.woodFurniture, null);
      for (const sz of [-1, 1]) b.add(box(0.62, 0.03, 0.025, { bevel: 0.006 }), M.woodFurniture, mat(x, F0 + 0.49, z + sz * 0.16));
      for (const k of [-0.18, 0, 0.18]) b.add(box(0.05, 0.004, 0.34, { bevel: 0 }), W.velvet, mat(x + k, F0 + 0.505, z));
      this.rackPos = V3(x, F0 + 0.51, z);
      this.colliders.push({ x0: x - 0.32, x1: x + 0.32, z0: R.z0, z1: z + 0.22, y0: F0, y1: F0 + 1 });
    }
    // slippers (towelling, hotel issue) on a little mat by the door
    b.add(box(0.5, 0.008, 0.34, { bevel: 0.003 }), W.towel, mat(-2.75, F0 + 0.004, -17.05));
    for (const s of [-1, 1]) {
      const g = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.05, 0.035, 0.13);
      b.add(g, W.towel, mat(-2.75 + s * 0.065, F0 + 0.012, -17.05, 0, Math.PI / 2 + s * 0.06, 0));
      b.add(box(0.1, 0.012, 0.27, { bevel: 0.005 }), W.towel, mat(-2.75 + s * 0.065, F0 + 0.014, -17.05, 0, Math.PI / 2 + s * 0.06, 0));
    }
    // entry hall lighting: a flush dome in the lowered ceiling
    const l = ceilingDome(b, M, W, V3(-3.7, F0 + R.entryH, -17.65));
    this.lights.push({ ...l, intensity: 4.5, priority: 1 });
    this.colliders.push({ x0: cx0, x1: cx1, z0: R.z0, z1: R.z0 + cd + 0.03, y0: F0, y1: F0 + 2.4 });
  }

  // ------------------------------------------------------------------ bathroom
  bathroom(b, M, W) {
    const R = ROOM;
    const bx0 = R.xP + 0.1, bx1 = R.x1, bz0 = R.zBath, bz1 = R.z1, bh = 2.3;
    // tiled walls (white tiles to the ceiling), drawn inside the bathroom
    const tileWall = (F, L, holes) => wallSlab(b, W.tileWall, F, L, bh, 0.012, holes, { uvScale: 1.2 });
    // (faces sit 2-3 mm proud of the partitions behind them to avoid coplanar z-fighting)
    tileWall(wallFrame(V3(bx0 + 0.003, F0, bz1), V3(0, 0, -1), V3(1, 0, 0)), bz1 - bz0, []);               // west (tub side)
    tileWall(wallFrame(V3(bx1 - 0.01, F0, bz0), V3(0, 0, 1), V3(-1, 0, 0)), bz1 - bz0, []);       // east (corridor)
    tileWall(wallFrame(V3(bx1, F0, bz1 - 0.001), V3(-1, 0, 0), V3(0, 0, -1)), bx1 - bx0, []);     // south
    tileWall(wallFrame(V3(bx0, F0, bz0 + 0.003), V3(1, 0, 0), V3(0, 0, 1)), bx1 - bx0,
      [{ u0: BATH_DOOR.xc - BATH_DOOR.w / 2 - bx0, u1: BATH_DOOR.xc + BATH_DOOR.w / 2 - bx0, v0: 0, v1: BATH_DOOR.h }]); // north (door)
    // built-in tub (west wall): tiled apron, porcelain enamel shell with a rolled rim
    const tx0 = bx0, tx1 = bx0 + 0.76, tz0 = bz0, tz1 = bz0 + 1.55, th = 0.52;
    // tiled apron (front & end faces) and a tiled deck around the rim
    b.add(box(0.04, th - 0.04, tz1 - tz0, { bevel: 0.004, uvScale: 1.2 }), W.tileWall, mat(tx1 - 0.02, F0 + (th - 0.04) / 2, (tz0 + tz1) / 2));
    b.add(box(tx1 - tx0, th - 0.04, 0.04, { bevel: 0.004, uvScale: 1.2 }), W.tileWall, mat((tx0 + tx1) / 2, F0 + (th - 0.04) / 2, tz1 - 0.02));
    b.add(box(tx1 - tx0, 0.06, 0.08, { bevel: 0.006 }), W.tileWall, mat((tx0 + tx1) / 2, F0 + th - 0.03, tz1 - 0.04));
    b.add(tubShell(tx1 - tx0 - 0.01, tz1 - tz0 - 0.09, 0.44), W.porcelain, mat((tx0 + tx1) / 2, F0 + th - 0.01, (tz0 + tz1 - 0.08) / 2));
    // water in the tub? no — kept dry, with a folded bath mat on the rim
    b.add(box(0.06, 0.012, 0.5, { bevel: 0.004 }), W.porcelain, mat(tx1 - 0.03, F0 + th + 0.012, (tz0 + tz1) / 2));
    // mixer, spout & handheld shower on the end wall (south end of the tub = toward the vanity)
    {
      const wz = tz1 - 0.02;
      const at = (...a) => mat((tx0 + tx1) / 2, F0 + th + 0.22, bz0 + 0.02).multiply(mat(...a));
      b.add(box(0.26, 0.06, 0.05, { bevel: 0.02 }), M.chrome, at(0, 0, 0.03));
      for (const s of [-1, 1]) b.add(lathe(smoothProfile([[0.001, 0], [0.025, 0], [0.028, 0.02], [0.012, 0.035], [0.001, 0.04]], 8), 16).rotateX(Math.PI / 2), M.chrome, at(s * 0.13, 0, 0.055));
      b.add(tube(new THREE.CatmullRomCurve3([V3(0, -0.01, 0.05), V3(0, -0.02, 0.12), V3(0, -0.07, 0.17)]), 12, 0.012, 10), M.chrome, at());
      b.add(tube(new THREE.LineCurve3(V3(0.0, 0.05, 0.03), V3(0.0, 1.05, 0.03)), 2, 0.011, 10), M.chrome, at(0.18, 0, 0));
      b.add(lathe(smoothProfile([[0.001, 0], [0.03, 0.01], [0.035, 0.05], [0.014, 0.08], [0.012, 0.2]], 10), 16), M.chrome, at(0.18, 0.92, 0.07, Math.PI - 0.5, 0, 0));
      const hose = []; for (let i = 0; i <= 24; i++) { const t = i / 24; hose.push(V3(0.18 + 0.05 * Math.sin(t * Math.PI), 0.0 - 0.3 * Math.sin(t * Math.PI) + 0.82 * t * t, 0.06)); }
      b.add(tube(new THREE.CatmullRomCurve3(hose), 48, 0.008, 6), M.chrome, at());
      void wz;
    }
    // shower curtain rail along the open side of the tub and a drawn-back curtain
    b.add(tube(new THREE.LineCurve3(V3(tx1, F0 + 2.0, bz0 + 0.01), V3(tx1, F0 + 2.0, tz1)), 2, 0.012, 10), M.chrome, null);
    b.add(tube(new THREE.LineCurve3(V3(tx1, F0 + 2.0, tz1), V3(bx0 + 0.01, F0 + 2.0, tz1)), 2, 0.012, 10), M.chrome, null);
    {
      const g = drapeGeometry(0.34, 1.75, 0.5, 1);
      b.add(g, W.curtainVinyl, mat(tx1, F0 + 0.25, bz0 + 0.24, 0, -Math.PI / 2, 0));
    }
    // vanity on the south wall: marble counter, undermount basin, cabinet, mirror & lights
    const vx = -3.55, vw = 1.05, vd = 0.52, vh = 0.8;
    {
      const sh = new THREE.Shape();
      sh.moveTo(-vw / 2, -vd / 2); sh.lineTo(vw / 2, -vd / 2); sh.lineTo(vw / 2, vd / 2); sh.lineTo(-vw / 2, vd / 2); sh.lineTo(-vw / 2, -vd / 2);
      const hole = new THREE.Path(); hole.absellipse(0, -0.02, 0.19, 0.142, 0, Math.PI * 2, true);
      sh.holes.push(hole);
      const g = extrude(sh, 0.03, { bevel: 0.004, bevelSeg: 2, curveSegments: 48, uvScale: 1 });
      b.add(g, M.greenMarble || M.marbleTop, mat(vx, F0 + vh + 0.015, bz1 - vd / 2, Math.PI / 2, 0, 0));
    }
    // cabinet carcass stops below the bowl; a front apron closes the gap under the counter
    b.add(box(vw - 0.04, vh - 0.3, vd - 0.04, { bevel: 0.006, uvScale: 1.2 }), M.woodFurniture, mat(vx, F0 + (vh - 0.3) / 2 + 0.1, bz1 - vd / 2 - 0.01));
    b.add(box(vw - 0.04, 0.2, 0.02, { bevel: 0.004, uvScale: 1.2 }), M.woodFurniture, mat(vx, F0 + vh - 0.115, bz1 - vd + 0.03));
    for (const s of [-1, 1]) b.add(box(0.02, 0.2, vd - 0.06, { bevel: 0.003, uvScale: 1.2 }), M.woodFurniture, mat(vx + s * (vw / 2 - 0.03), F0 + vh - 0.115, bz1 - vd / 2));
    b.add(box(vw - 0.04, 0.1, vd - 0.1, { bevel: 0.004 }), M.woodDark, mat(vx, F0 + 0.05, bz1 - vd / 2 + 0.02));
    for (const s of [-1, 1]) {
      b.add(box(vw / 2 - 0.04, vh - 0.26, 0.012, { bevel: 0.004, grain: 'y' }), M.woodFurniture, mat(vx + s * vw / 4, F0 + (vh - 0.26) / 2 + 0.14, bz1 - vd + 0.012));
      b.add(box(0.012, 0.07, 0.018, { bevel: 0.004 }), M.brass, mat(vx + s * 0.05, F0 + vh - 0.2, bz1 - vd + 0.005));
    }
    const bowlM = W.porcelain.clone(); bowlM.side = THREE.DoubleSide; bowlM.userData.zoneOwned = true;
    b.add(lathe(smoothProfile([[0.001, -0.152], [0.08, -0.15], [0.15, -0.12], [0.19, -0.04], [0.2, 0]], 10), 40).scale(1, 1, 0.75), bowlM, mat(vx, F0 + vh + 0.016, bz1 - vd / 2 - 0.02));
    b.add(new THREE.CylinderGeometry(0.02, 0.02, 0.005, 16), M.chrome, mat(vx, F0 + vh - 0.135, bz1 - vd / 2 - 0.02));
    {
      // pillar taps & spout
      const at = (...a) => mat(vx, F0 + vh + 0.015, bz1 - 0.08).multiply(mat(...a));
      b.add(lathe(smoothProfile([[0.03, 0], [0.022, 0.02], [0.014, 0.05], [0.014, 0.12]], 10), 16), M.chrome, at());
      b.add(tube(new THREE.CatmullRomCurve3([V3(0, 0.12, 0), V3(0, 0.15, -0.05), V3(0, 0.12, -0.14)]), 16, 0.011, 10), M.chrome, at());
      for (const s of [-1, 1]) {
        b.add(lathe(smoothProfile([[0.025, 0], [0.018, 0.03], [0.012, 0.05]], 8), 14), M.chrome, at(s * 0.14, 0, 0));
        for (let k = 0; k < 4; k++) b.add(tube(new THREE.LineCurve3(V3(0, 0, 0), V3(0.032 * Math.cos(k * Math.PI / 2), 0, 0.032 * Math.sin(k * Math.PI / 2))), 1, 0.005, 6), M.chrome, at(s * 0.14, 0.06, 0));
        b.add(new THREE.SphereGeometry(0.012, 8, 6), W.porcelain, at(s * 0.14, 0.065, 0));
      }
      // amenity tray: soap dish, glasses, toothbrush pack, a small bottle set
      b.add(box(0.26, 0.01, 0.1, { bevel: 0.004 }), M.woodDark, at(0.32, 0.005, -0.05));
      for (const k of [0, 1, 2]) b.add(lathe(smoothProfile([[0.001, 0], [0.018, 0], [0.02, 0.01], [0.02, 0.08], [0.012, 0.1], [0.008, 0.12]], 10), 14), W.porcelain, at(0.24 + k * 0.07, 0.01, -0.05));
      for (const s of [-1, 1]) b.add(lathe([[0.001, 0], [0.028, 0], [0.032, 0.1], [0.001, 0.1]], 16), M.windowGlass, at(-0.33 + s * 0.04, 0.0, -0.06));
    }
    // mirror (tiled wall above the vanity) with brass edge and two sconces
    b.add(box(vw - 0.05, 0.75, 0.008, { bevel: 0.002 }), W.mirror, mat(vx, F0 + 1.55, bz1 - 0.017));
    b.add(box(vw - 0.02, 0.025, 0.02, { bevel: 0.006 }), M.brass, mat(vx, F0 + 1.935, bz1 - 0.02));
    b.add(box(vw - 0.02, 0.025, 0.02, { bevel: 0.006 }), M.brass, mat(vx, F0 + 1.165, bz1 - 0.02));
    const lm = ceilingDome(b, M, W, V3(-3.65, F0 + bh, (bz0 + bz1) / 2 + 0.1));
    this.lights.push({ ...lm, intensity: 5.0, priority: 1 });
    for (const s of [-1, 1]) {
      const p = V3(vx + s * (vw / 2 + 0.06), F0 + 1.62, bz1 - 0.07);
      b.add(lathe(smoothProfile([[0.001, -0.08], [0.035, -0.07], [0.04, 0.0], [0.03, 0.07], [0.001, 0.08]], 14), 20), M.globeGlass, mat(p.x, p.y, p.z));
      b.add(box(0.05, 0.12, 0.04, { bevel: 0.01 }), M.brass, mat(p.x, p.y - 0.12, bz1 - 0.035));
      this.glow.push({ pos: p, intensity: 1.2, color: WARM });
    }
    // WC (east wall), porcelain with a wooden seat; paper holder
    {
      const x = bx1 - 0.02, z = -16.05;
      const at = (...a) => mat(x, F0, z, 0, -Math.PI / 2, 0).multiply(mat(...a));
      b.add(lathe(smoothProfile([[0.12, 0], [0.11, 0.12], [0.13, 0.3], [0.19, 0.38], [0.2, 0.4]], 12), 32).scale(0.9, 1, 1.25), W.porcelain, at(0, 0, 0.35));
      b.add(box(0.36, 0.035, 0.46, { bevel: 0.016, seg: 3 }), M.woodFurniture, at(0, 0.42, 0.37));
      b.add(box(0.44, 0.38, 0.18, { bevel: 0.03, seg: 3 }), W.porcelain, at(0, 0.62, 0.09));
      b.add(box(0.47, 0.04, 0.21, { bevel: 0.014 }), W.porcelain, at(0, 0.83, 0.09));
      b.add(box(0.06, 0.014, 0.02, { bevel: 0.005 }), M.chrome, at(0.17, 0.74, 0.19));
      b.add(tube(new THREE.LineCurve3(V3(0, 0, 0), V3(0.14, 0, 0)), 1, 0.006, 8), M.chrome, mat(bx1 - 0.08, F0 + 0.7, -15.6));
      b.add(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 24).rotateZ(Math.PI / 2), W.linen, mat(bx1 - 0.08, F0 + 0.66, -15.53 + 0.0));
      this.colliders.push({ x0: bx1 - 0.7, x1: bx1, z0: z - 0.25, z1: z + 0.25, y0: F0, y1: F0 + 0.9 });
    }
    // towels: folded stack on a brass shelf above the WC, bath towel over a rail, hand towel by the basin
    {
      const sx = bx1 - 0.16, sz = -16.05;
      b.add(box(0.24, 0.02, 0.55, { bevel: 0.004 }), M.brass, mat(sx, F0 + 1.55, sz));
      for (let k = 0; k < 3; k++) b.add(towelFold(0.22, 0.06, 0.32 - k * 0.02), W.towel, mat(sx, F0 + 1.56 + k * 0.062, sz - 0.1 + k * 0.01));
      b.add(towelFold(0.2, 0.05, 0.22), W.towel, mat(sx, F0 + 1.56, sz + 0.17));
      // towel rail on the door-side wall with a hanging bath towel
      const ry = F0 + 1.3, rz = bz0 + 0.03;
      b.add(tube(new THREE.LineCurve3(V3(-3.05, ry, rz + 0.07), V3(-2.5, ry, rz + 0.07)), 2, 0.011, 10), M.brass, null);
      for (const xx of [-3.05, -2.5]) b.add(box(0.025, 0.025, 0.07, { bevel: 0.006 }), M.brass, mat(xx, ry, rz + 0.035));
      b.add(hangingTowel(0.5, 0.62), W.towel, mat(-2.775, ry, rz + 0.07));
      // hand towel ring beside the vanity
      b.add(new THREE.TorusGeometry(0.08, 0.007, 8, 32), M.brass, mat(vx - vw / 2 - 0.15, F0 + 1.2, bz1 - 0.02));
      b.add(hangingTowel(0.26, 0.36), W.towel, mat(vx - vw / 2 - 0.15, F0 + 1.12, bz1 - 0.045));
    }
    this.colliders.push(
      { x0: tx0, x1: tx1, z0: tz0, z1: tz1, y0: F0, y1: F0 + 0.6 },
      { x0: vx - vw / 2, x1: vx + vw / 2, z0: bz1 - vd, z1: bz1, y0: F0, y1: F0 + 1 },
    );
    // bathroom door: half-glazed? — a plain panelled leaf, hinged on the vanity side, opening inward
    const Fd = new THREE.Matrix4().makeBasis(V3(1, 0, 0), V3(0, 1, 0), V3(0, 0, 1)).setPosition(BATH_DOOR.xc, F0, R.zBath);
    Door.frameParts(b, M, Fd, { width: BATH_DOOR.w, height: BATH_DOOR.h, wallT: 0.1, faces: [1, -1] });
    const door = new Door({ M, frame: Fd, width: BATH_DOOR.w, height: BATH_DOOR.h, wallT: 0.1, hinge: 1, swing: 1, name: '201-bath', leafMaterial: M.woodFurniture, maxAngle: 92 });
    door.target = door.openness = 1; // left open against the WC wall
    door.update(0);
    this.pendingDoors.push({ door });
  }

  // ------------------------------------------------------------------ models & soft furnishings
  async models(M, W) {
    const hi = this.hi;
    const put = async (id, x, y, z, ry = 0, s = 1) => {
      const o = await loadModel(id);
      if (!o) return null;
      o.position.set(x, y, z); o.rotation.y = ry; o.scale.setScalar(s);
      this.group.add(o);
      return o;
    };
    // bed linen: cloth-simulated duvets (Blender), procedural pillows and a bed scarf
    for (const [i, bx] of this.bedX.entries()) {
      const d = await loadModel(`baked/bed_${i ? 'b' : 'a'}.glb`);
      const zc = ROOM.z1 - 0.06 - 1.0;
      if (d) {
        d.traverse((o) => { if (o.isMesh) { o.material = W.duvet; const uv = o.geometry.attributes.uv; if (uv && !o.geometry.userData.uvScaled) { for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2.6, uv.getY(k) * 2.8); uv.needsUpdate = true; o.geometry.userData.uvScaled = true; } } });
        d.position.set(bx, F0, zc); d.rotation.y = Math.PI;
        this.group.add(d);
      }
      const r = rng(7 + i * 13);
      for (const [k, px] of [-0.23, 0.23].entries()) {
        const g = pillowGeometry(0.62, 0.42, 0.15, r);
        const p = new THREE.Mesh(g, W.linen);
        p.position.set(bx + px * 0.95, F0 + 0.6 + 0.06, ROOM.z1 - 0.06 - 0.28 + k * 0.02);
        p.rotation.set(-0.42 - r() * 0.08, (r() - 0.5) * 0.12, (r() - 0.5) * 0.06);
        p.castShadow = p.receiveShadow = true;
        this.group.add(p);
      }
      // bed scarf (runner) across the foot
      const sc = new THREE.Mesh(bedScarf(1.34, 0.42), W.velvet);
      sc.position.set(bx, F0 + 0.6, zc - 0.62);
      sc.castShadow = sc.receiveShadow = true;
      this.group.add(sc);
      this.colliders.push({ x0: bx - 0.56, x1: bx + 0.56, z0: zc - 1.02, z1: ROOM.z1, y0: F0, y1: F0 + 0.7 });
    }
    this.colliders.push({ x0: -7.6, x1: -7.0, z0: ROOM.z1 - 0.5, z1: ROOM.z1, y0: F0, y1: F0 + 0.7 });
    // window bay: two armchairs facing each other across a round tea table, a floor lamp in the corner
    const tz = -16.75;
    await put('round_wooden_table_01', -9.72, F0, tz, 0, 0.82);
    const c1 = await put('ArmChair_01', -9.62, F0, tz - 0.78, 0.35);
    const c2 = await put('ArmChair_01', -9.62, F0, tz + 0.78, Math.PI - 0.35);
    for (const c of [c1, c2]) if (c) c.traverse((o) => { if (o.isMesh && o.material && /fabric|cloth|seat|cushion/i.test(o.material.name)) o.material = W.velvet; });
    await put('glb/tea_set_01.glb', -9.72, F0 + 0.6, tz, 0.4, 0.75);
    this.colliders.push(
      { x0: -10.2, x1: -9.25, z0: tz - 0.35, z1: tz + 0.35, y0: F0, y1: F0 + 0.8 },
      { x0: -10.1, x1: -9.15, z0: tz - 1.2, z1: tz - 0.4, y0: F0, y1: F0 + 0.8 },
      { x0: -10.1, x1: -9.15, z0: tz + 0.4, z1: tz + 1.2, y0: F0, y1: F0 + 0.8 },
    );
    const fl = floorLamp(this.b, M, W, -10.08, F0, -18.25);
    this.lights.push({ ...fl, intensity: 7, priority: 3, shadow: true, mapSize: 512 });
    this.colliders.push({ x0: -10.4, x1: -9.85, z0: -18.55, z1: -18.0, y0: F0, y1: F0 + 1.6 });
    // the guest's suitcase on the rack (CC0 vintage suitcase)
    if (this.rackPos) await put('vintage_suitcase', this.rackPos.x, this.rackPos.y, this.rackPos.z, Math.PI / 2 + 0.05, 0.9);
    // newspaper delivered under the door, a potted plant on the TV cabinet
    this.flatCard(newspaperTexture(3), 0.3, 0.42, V3(-2.7, F0 + 0.002, -17.45), 1.2, 0.004);
    if (hi) await put('glb/potted_plant_02.glb', -5.25, F0 + 0.69, ROOM.z0 + 0.25, 0.3, 0.45);
  }

  walkAreas() {
    const R = ROOM, r = 0.26;
    this.walk.push(
      new WalkRect(R.x0 + r, R.xP - r + 0.15, R.z0 + r, R.z1 - r, F0),                 // bedroom
      new WalkRect(R.xP - 0.3, R.x1 + 0.05, R.z0 + 0.6 + r, R.zEntry - r, F0),          // entry hall
      new WalkRect(BATH_DOOR.xc - BATH_DOOR.w / 2 + 0.15, BATH_DOOR.xc + BATH_DOOR.w / 2 - 0.15, R.zEntry - 0.3, R.zBath + 0.3, F0),
      new WalkRect(R.xP + 0.1 + 0.76 + r - 0.1, R.x1 - r, R.zBath + r, R.z1 - 0.52 - 0.05, F0),
    );
  }
}

// ---------------------------------------------------------------------------------- geometry helpers

function roundedRectPts(w, h, r, n = 8) {
  const pts = [];
  const c = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, Math.PI / 2], [-w / 2 + r, -h / 2 + r, Math.PI], [w / 2 - r, -h / 2 + r, Math.PI * 1.5]];
  for (const [cx, cy, a0] of c) for (let i = 0; i <= n; i++) { const a = a0 + i / n * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return pts;
}

/** Tufted upholstery pad: a cushion pulled in at the buttons (diamond grid), front faces +z (toward -z after mounting) */
function tuftedPad(w, h, d, nx, ny) {
  const g = new THREE.PlaneGeometry(w, h, nx * 8, ny * 8);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const u = (x / w + 0.5), v = (y / h + 0.5);
    const edge = Math.min(u, 1 - u, v * h / w, (1 - v) * h / w) * w;
    let z = d * Math.min(1, Math.pow(Math.max(0, edge) / 0.05, 0.6));
    // dimples at the buttons
    let dm = 1e9;
    for (let a = 0; a < nx; a++) for (let c = 0; c < ny; c++) {
      if ((a + c) % 2) continue;
      const bx = -w / 2 + (a + 0.5) * w / nx, by = -h / 2 + (c + 0.5) * h / ny;
      dm = Math.min(dm, Math.hypot(x - bx, y - by));
    }
    z -= d * 0.55 * Math.exp(-dm * dm / 0.0012);
    // fold lines between buttons (pleats run diagonally)
    p.setZ(i, z);
    uv.setXY(i, u * w / 0.5, v * h / 0.5);
  }
  g.computeVertexNormals();
  g.rotateY(Math.PI);
  return clean(g);
}

/** Pillow: superellipsoid with soft corners, a thinner border (seam) and asymmetric squash. */
function pillowGeometry(w, l, t, r) {
  const g = new THREE.SphereGeometry(1, 48, 28);
  const p = g.attributes.position, uv = g.attributes.uv;
  const ph1 = r() * 6, ph2 = r() * 6;
  for (let i = 0; i < p.count; i++) {
    const nx = p.getX(i), ny = p.getY(i), nz = p.getZ(i);
    const sx = Math.sign(nx) * Math.pow(Math.abs(nx), 0.35), sz = Math.sign(nz) * Math.pow(Math.abs(nz), 0.35);
    const e = Math.max(Math.abs(sx), Math.abs(sz));
    const thick = t / 2 * Math.pow(Math.max(0, 1 - Math.pow(e, 6)), 0.55) + 0.004;
    let y = Math.sign(ny) * Math.pow(Math.abs(ny), 0.8) * thick;
    // gravity squash (bottom flatter), wrinkles toward the corners
    if (y < 0) y *= 0.6;
    y += (0.006 * Math.sin(sx * 9 + ph1) * Math.sin(sz * 7 + ph2) + 0.004 * Math.sin((sx + sz) * 17 + ph1)) * e * e;
    // corners pulled in (ears)
    const ear = Math.pow(Math.abs(sx * sz), 3);
    p.setXYZ(i, sx * w / 2 * (1 - 0.05 * ear), y, sz * l / 2 * (1 - 0.05 * ear));
    uv.setXY(i, (sx + 1) * w / 0.8, (sz + 1) * l / 0.8);
  }
  g.computeVertexNormals();
  return g;
}

function bedScarf(w, l) {
  // runner lying over the duvet top and hanging down both sides
  const g = new THREE.PlaneGeometry(w, l, 60, 6);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    const over = Math.max(0, Math.abs(x) - 0.5);
    const yy = 0.09 - over * 1.6 * Math.min(1, over / 0.06) + 0.004 * Math.sin(x * 40 + y * 9);
    const xx = Math.sign(x) * Math.min(Math.abs(x), 0.5 + Math.max(0, over) * 0.08) + Math.sign(x) * 0.03 * Math.min(1, over / 0.05);
    p.setXYZ(i, xx, yy, -y);
    uv.setXY(i, (x + w / 2) / 0.5, (y + l / 2) / 0.5);
  }
  g.computeVertexNormals();
  return g;
}

function towelFold(w, h, d) {
  // folded towel: rounded slab with a visible fold roll on the front edge
  const g = box(w, h, d, { bevel: h * 0.45, seg: 4, uvScale: 0.3 });
  return g;
}

function hangingTowel(w, h) {
  // a towel folded over a rail: two layers hanging, slight sway
  const g = new THREE.PlaneGeometry(w, h, 16, 16);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setY(i, y - h / 2);
    p.setZ(i, 0.012 * Math.sin(x * 25) * (0.3 - y / h) + 0.02);
  }
  g.computeVertexNormals();
  const back = g.clone().translate(0, 0.0, -0.035);
  const top = new THREE.CylinderGeometry(0.02, 0.02, w, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0, 0.0);
  const merged = [clean(g), clean(back), clean(top)];
  const out = mergeAll(merged);
  return out;
}

function mergeAll(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
    o += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Enamelled tub shell: rounded-rectangle rim and a sloped basin (inner surface faces up/inward). */
function tubShell(w, l, depth) {
  const rimPts = roundedRectPts(w, l, 0.12, 6);
  const inPts = roundedRectPts(w - 0.12, l - 0.12, 0.18, 6);
  const botPts = roundedRectPts(w - 0.3, l - 0.36, 0.14, 6);
  const rings = [
    [rimPts, 0.0], [roundedRectPts(w - 0.02, l - 0.02, 0.11, 6), 0.012], [roundedRectPts(w - 0.08, l - 0.08, 0.14, 6), 0.0],
    [inPts, -0.03], [roundedRectPts(w - 0.2, l - 0.24, 0.17, 6), -depth * 0.6], [botPts, -depth],
  ];
  const n = rimPts.length;
  const pos = [], idx = [];
  for (const [pts, y] of rings) for (const [x, z] of pts) pos.push(x, y, z);
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b2 = r * n + (i + 1) % n, c = (r + 1) * n + i, d = (r + 1) * n + (i + 1) % n;
    idx.push(a, c, b2, b2, c, d);
  }
  // bottom cap
  const base = pos.length / 3;
  pos.push(0, -depth, 0);
  const last = (rings.length - 1) * n;
  for (let i = 0; i < n; i++) idx.push(last + i, base, last + (i + 1) % n);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return clean(g);
}

function clockFace() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#f2ead6'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2a2218'; g.lineWidth = 3;
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.beginPath(); g.moveTo(64 + Math.cos(a) * 50, 64 + Math.sin(a) * 50); g.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); g.stroke(); }
  g.lineWidth = 4; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + 28 * Math.cos(-2.2), 64 + 28 * Math.sin(-2.2)); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + 44 * Math.cos(-0.6), 64 + 44 * Math.sin(-0.6)); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
