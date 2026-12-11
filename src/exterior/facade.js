// Exterior shell of the guest wing (the parts seen from the lobby's windows, the room and the corridor
// end): cream stucco walls with a stone plinth, floor bands, timber-framed windows with drawn lace
// curtains, a bracketed eave and a hipped tile roof. The window openings of built rooms are left
// open — those rooms supply their own window units — so the same wall serves every future room.
import * as THREE from 'three';
import { Batcher, box, mat, clean, projectUV } from '../geom.js';
import { WING, LEVEL, WALL, ZONES } from '../world/layout.js';
import { GY } from './terrain.js';

/** window openings of the wing's west facade, in (u = z, v = y) */
export function wingWestWindows() {
  const out = [];
  const floors = [['1F', LEVEL['1F'], 1.0, 2.9], ['2F', LEVEL['2F'], 0.62, 1.95], ['3F', LEVEL['3F'], 0.62, 1.95], ['4F', LEVEL['4F'], 0.62, 1.95]];
  for (const [f, y0, sill, h] of floors) {
    for (let i = 0; i < 6; i++) {
      const zc = -16.6 - i * WING.module;
      const w = f === '1F' ? 2.6 : 2.4;
      const room = f === '2F' ? ZONES.find((z) => z.floor === '2F' && z.bounds.z0 < zc && z.bounds.z1 > zc && z.bounds.x1 < -2) : null;
      out.push({ u0: zc - w / 2, u1: zc + w / 2, v0: y0 + sill, v1: y0 + sill + h, floor: f, open: room && room.status === 'built', room: room && room.id });
    }
  }
  return out;
}
export function wingNorthWindows() {
  const out = [{ u0: -1.75, u1: -0.25, v0: LEVEL['2F'] + 0.75, v1: LEVEL['2F'] + 2.35, floor: '2F', open: true, room: 'corridor2f' }];
  for (const [f, y0] of [['1F', 0], ['3F', LEVEL['3F']], ['4F', LEVEL['4F']]]) out.push({ u0: -1.75, u1: -0.25, v0: y0 + 0.9, v1: y0 + 2.5, floor: f });
  for (const [f, y0] of [['1F', 0], ['2F', LEVEL['2F']], ['3F', LEVEL['3F']], ['4F', LEVEL['4F']]]) for (const xc of [-7.2, 4.6]) out.push({ u0: xc - 0.9, u1: xc + 0.9, v0: y0 + 0.85, v1: y0 + 2.55, floor: f });
  return out;
}

function wallWithHoles(u0, u1, v0, v1, holes, t) {
  const sh = new THREE.Shape();
  sh.moveTo(u0, v0); sh.lineTo(u1, v0); sh.lineTo(u1, v1); sh.lineTo(u0, v1); sh.lineTo(u0, v0);
  for (const h of holes) {
    const p = new THREE.Path();
    p.moveTo(h.u0, h.v0); p.lineTo(h.u0, h.v1); p.lineTo(h.u1, h.v1); p.lineTo(h.u1, h.v0); p.lineTo(h.u0, h.v0);
    sh.holes.push(p);
  }
  const g = clean(new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: false }));
  projectUV(g, 2.5, 'x');
  return g;
}

/** closed window seen from outside: frame, sash bars, glass, lace behind */
function closedWindow(b, M, F, o, curtain) {
  const W = o.u1 - o.u0, H = o.v1 - o.v0, uc = (o.u0 + o.u1) / 2, vc = (o.v0 + o.v1) / 2;
  const at = (...a) => F.clone().multiply(mat(...a));
  // reveal lining & sill
  // local z points into the building: + is inside, - is outside
  b.add(box(W + 0.24, 0.07, 0.22, { bevel: 0.01 }), M.stone, at(uc, o.v0 - 0.035, -0.04));
  // frame
  const d = 0.12;
  b.add(box(W, 0.07, 0.08, { bevel: 0.006 }), M.woodDark, at(uc, o.v1 - 0.035, d));
  b.add(box(W, 0.07, 0.08, { bevel: 0.006 }), M.woodDark, at(uc, o.v0 + 0.035, d));
  b.add(box(0.07, H, 0.08, { bevel: 0.006, grain: 'y' }), M.woodDark, at(o.u0 + 0.035, vc, d));
  b.add(box(0.07, H, 0.08, { bevel: 0.006, grain: 'y' }), M.woodDark, at(o.u1 - 0.035, vc, d));
  b.add(box(0.06, H, 0.07, { bevel: 0.006, grain: 'y' }), M.woodDark, at(uc, vc, d));
  b.add(box(W, 0.05, 0.07, { bevel: 0.006 }), M.woodDark, at(uc, o.v0 + H * 0.62, d));
  for (const u of [o.u0 + W * 0.25, o.u1 - W * 0.25]) b.add(box(0.03, H * 0.6, 0.05, { bevel: 0.004, grain: 'y' }), M.woodDark, at(u, o.v0 + H * 0.31, d));
  // glass and the curtain a little behind it
  b.add(box(W - 0.1, H - 0.1, 0.006, { bevel: 0 }), M.windowGlass, at(uc, vc, d + 0.01));
  b.add(box(W - 0.06, H - 0.04, 0.01, { bevel: 0 }), curtain, at(uc, vc, d + 0.16));
}

export function buildFacades({ group, M, hi }) {
  const b = new Batcher();
  const stucco = M.plaster;
  stucco.color.setRGB(0.86, 0.79, 0.66);
  const curtain = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.82, 0.78, 0.68), roughness: 0.95 });
  curtain.userData.zoneOwned = true;
  const t = WALL.exterior;
  const top = LEVEL.roof;
  // ---- west facade (x = WING.x0), u = z running north (-z) ; frame: u axis -> -z? use mat rotation
  {
    const holes = wingWestWindows();
    // frame: origin at (x0, 0, 0); local x -> world -z (u = -z), local z -> world +x (into the building)
    const F = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)).setPosition(WING.x0, 0, 0);
    const toU = (h) => ({ ...h, u0: -h.u1, u1: -h.u0 });
    const H = holes.map(toU);
    const g = wallWithHoles(-WING.z0 - 0.0, -WING.z1, GY - 0.2, top, H, t);
    b.add(g, stucco, F.clone());
    for (const h of H) if (!h.open) closedWindow(b, M, F, h, curtain);
    // stone plinth, floor bands, eave
    const len = WING.z0 - WING.z1;
    b.add(box(len, 0.9, 0.08, { bevel: 0.01, uvScale: 1.2 }), M.stone, F.clone().multiply(mat(-WING.z0 + len / 2, GY + 0.25, -0.04)));
    for (const y of [LEVEL['2F'] - 0.1, LEVEL['3F'] - 0.1, LEVEL['4F'] - 0.1]) b.add(box(len, 0.18, 0.09, { bevel: 0.015, uvScale: 1.5 }), stucco, F.clone().multiply(mat(-WING.z0 + len / 2, y, -0.045)));
    // keep the bands out of the open (room) windows: they sit below the sills so no clash
  }
  // ---- north facade (z = WING.z1), u = x
  {
    const holes = wingNorthWindows();
    const F = new THREE.Matrix4().setPosition(0, 0, WING.z1);
    const g = wallWithHoles(WING.x0, WING.x1, GY - 0.2, top, holes, t);
    b.add(g, stucco, F.clone());
    for (const h of holes) if (!h.open) closedWindow(b, M, F, h, curtain);
    const len = WING.x1 - WING.x0 + 0.16;
    b.add(box(len, 0.9, 0.08, { bevel: 0.01, uvScale: 1.2 }), M.stone, F.clone().multiply(mat((WING.x0 + WING.x1) / 2, GY + 0.25, -0.04)));
    for (const y of [LEVEL['2F'] - 0.1, LEVEL['3F'] - 0.1, LEVEL['4F'] - 0.1]) b.add(box(len, 0.18, 0.09, { bevel: 0.015, uvScale: 1.5 }), stucco, F.clone().multiply(mat((WING.x0 + WING.x1) / 2, y, -0.045)));
  }
  // ---- eave & hipped roof over the wing
  {
    const ov = 0.9;
    const x0 = WING.x0 - ov, x1 = WING.x1 + ov, z0 = WING.z1 - ov, z1 = WING.z0 + 0.2;
    b.add(box(x1 - x0, 0.32, z1 - z0, { bevel: 0.02, uvScale: 2 }), stucco, mat((x0 + x1) / 2, top + 0.16, (z0 + z1) / 2));
    // brackets under the eave (west & north)
    for (let z = WING.z0 - 0.6; z > WING.z1; z -= 1.35) b.add(box(ov - 0.1, 0.22, 0.12, { bevel: 0.01 }), M.woodDark, mat(WING.x0 - (ov - 0.1) / 2, top - 0.1, z));
    for (let x = WING.x0 + 0.4; x < WING.x1; x += 1.35) b.add(box(0.12, 0.22, ov - 0.1, { bevel: 0.01 }), M.woodDark, mat(x, top - 0.1, WING.z1 - (ov - 0.1) / 2));
    // hipped roof (half-hip toward the lobby)
    const rh = 4.2;
    const v = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [(x0 + x1) / 2, rh, z0 + (x1 - x0) / 2], [(x0 + x1) / 2, rh, z1]];
    const tri = [[0, 4, 1], [1, 5, 2], [1, 4, 5], [3, 4, 0], [3, 5, 4], [2, 5, 3]];
    const pos = [];
    for (const tr of tri) for (const k of tr) pos.push(...v[k]);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.computeVertexNormals();
    projectUV(rg, 1.2, 'x');
    b.add(rg, M.roofTile, mat(0, top + 0.32, 0));
  }
  // ---- the lobby block seen from outside: eave cornice with brackets and a full hipped tile roof
  //      (its walls are the lobby's own 0.5 m wall cores; x -14..14.5, z -14.5..12.5, eaves at 12.3)
  {
    const ov = 1.0, ey = 12.3;
    const x0 = -14 - ov, x1 = 14.5 + ov, z0 = -14.5 - 0.2, z1 = 12.5 + ov;
    b.add(box(x1 - x0, 0.42, z1 - z0, { bevel: 0.03, uvScale: 2 }), stucco, mat((x0 + x1) / 2, ey + 0.21, (z0 + z1) / 2));
    b.add(box(x1 - x0 + 0.1, 0.12, z1 - z0 + 0.1, { bevel: 0.03, uvScale: 2 }), M.stone, mat((x0 + x1) / 2, ey + 0.46, (z0 + z1) / 2));
    for (let z = z0 + 0.8; z < 12.5; z += 1.4) b.add(box(ov - 0.1, 0.26, 0.14, { bevel: 0.012 }), M.woodDark, mat(-14 - (ov - 0.1) / 2, ey - 0.12, z));
    for (let x = -13.6; x < 14.5; x += 1.4) b.add(box(0.14, 0.26, ov - 0.1, { bevel: 0.012 }), M.woodDark, mat(x, ey - 0.12, 12.5 + (ov - 0.1) / 2));
    const rh = 6.0, ry = ey + 0.52;
    const v = [[x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [x0 + (z1 - z0) / 2 * 0.62, rh, (z0 + z1) / 2], [x1 - (z1 - z0) / 2 * 0.62, rh, (z0 + z1) / 2]];
    const tri = [[0, 4, 1], [1, 4, 5], [1, 5, 2], [2, 5, 4], [2, 4, 3], [3, 4, 0]];
    const pos = [];
    for (const tr of tri) for (const k of tr) pos.push(...v[k]);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rg.computeVertexNormals();
    // keep normals pointing up/out whatever the winding above
    const nrm = rg.attributes.normal;
    let flip = 0; for (let i = 0; i < nrm.count; i++) flip += nrm.getY(i);
    if (flip < 0) { for (let i = 0; i < pos.length; i += 9) { for (let k = 0; k < 3; k++) { const t = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = t; } } rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); rg.computeVertexNormals(); }
    projectUV(rg, 1.2, 'x');
    b.add(rg, M.roofTile, mat(0, ry, 0));
    // ridge ornaments (shachi-like finials kept abstract) and a cupola vent
    for (const k of [4, 5]) b.add(box(0.5, 0.7, 0.5, { bevel: 0.08 }), M.roofTile, mat(v[k][0], ry + rh + 0.3, v[k][2]));
    b.add(box(v[5][0] - v[4][0], 0.28, 0.5, { bevel: 0.06 }), M.roofTile, mat((v[4][0] + v[5][0]) / 2, ry + rh + 0.1, v[4][2]));
  }
  b.build(group, { name: 'facades' });
}
