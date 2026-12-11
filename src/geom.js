// Geometry helpers: batching, world-scale UV projection, profile sweeps, mouldings.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();

export function mat(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// Keep only position/normal/uv, non-indexed, so everything can be merged.
export function clean(g) {
  let geo = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(geo.attributes)) {
    if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  }
  geo.morphAttributes = {};
  return geo;
}

/**
 * Box-projection UVs in object space at a physical scale (metres per texture repeat).
 * grain: 'x' | 'y' | 'z' — the axis along which wood grain should run (texture u axis).
 */
export function projectUV(geo, metresPerRepeat = 1, grain = 'x', offset = null) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const uv = geo.attributes.uv || new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  const ox = offset ? offset[0] : Math.random() * 7, oy = offset ? offset[1] : Math.random() * 7;
  const k = 1 / metresPerRepeat;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i)), nz = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // the two axes spanning the face
    let a, b, an, bn;
    if (nx >= ny && nx >= nz) { a = z; an = 'z'; b = y; bn = 'y'; }
    else if (ny >= nx && ny >= nz) { a = x; an = 'x'; b = z; bn = 'z'; }
    else { a = x; an = 'x'; b = y; bn = 'y'; }
    let u, v;
    if (bn === grain) { u = b; v = a; } else { u = a; v = b; }
    if (an !== grain && bn !== grain) { u = a; v = b; } // end-grain face
    uv.setXY(i, u * k + ox, v * k + oy);
  }
  geo.setAttribute('uv', uv);
  uv.needsUpdate = true;
  return geo;
}

/** Static mesh batching per material (keeps draw calls low). */
export class Batcher {
  constructor() { this.buckets = new Map(); }
  add(geo, material, matrix) {
    let g = clean(geo.clone ? geo : geo);
    if (g === geo) g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    let b = this.buckets.get(material);
    if (!b) { b = []; this.buckets.set(material, b); }
    b.push(g);
    return g;
  }
  build(parent, { castShadow = true, receiveShadow = true, name = 'batch' } = {}) {
    const out = [];
    for (const [material, geos] of this.buckets) {
      // chunk to avoid gigantic single buffers & help culling
      const chunk = 400;
      for (let i = 0; i < geos.length; i += chunk) {
        const merged = mergeGeometries(geos.slice(i, i + chunk), false);
        merged.computeBoundingSphere();
        merged.computeBoundingBox();
        const mesh = new THREE.Mesh(merged, material);
        mesh.castShadow = castShadow && material.userData.castShadow !== false;
        mesh.receiveShadow = receiveShadow;
        mesh.name = `${name}:${material.name}`;
        mesh.matrixAutoUpdate = false;
        parent.add(mesh);
        out.push(mesh);
      }
    }
    this.buckets.clear();
    return out;
  }
}

/** Box with optional bevel (rounded box) & physical UVs. */
export function box(w, h, d, { bevel = 0.004, seg = 2, uvScale = 1, grain = 'x', uvOffset = null } = {}) {
  let g;
  if (bevel > 0) g = new RoundedBoxGeometry(w, h, d, seg, Math.min(bevel, w / 2.01, h / 2.01, d / 2.01));
  else g = new THREE.BoxGeometry(w, h, d);
  g = clean(g);
  projectUV(g, uvScale, grain, uvOffset);
  return g;
}

export function roundedRectShape(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape();
  const x = cx - w / 2, y = cy - h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/**
 * Sweep a 2D profile along a 3D polyline.
 * profile: array of [px, py] where px = outward offset (along side vector), py = up offset.
 * path: Vector3[]; up: reference up vector (default Y). Mitred corners.
 */
export function sweep(profile, path, { closed = false, up = new THREE.Vector3(0, 1, 0), uvScale = 1, capStart = false, capEnd = false } = {}) {
  const n = path.length, m = profile.length;
  const tangents = [], sides = [], ups = [];
  for (let i = 0; i < n; i++) {
    let t;
    const prev = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const next = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const t0 = new THREE.Vector3().subVectors(path[i], prev);
    const t1 = new THREE.Vector3().subVectors(next, path[i]);
    if (t0.lengthSq() < 1e-12) t0.copy(t1);
    if (t1.lengthSq() < 1e-12) t1.copy(t0);
    t0.normalize(); t1.normalize();
    t = new THREE.Vector3().addVectors(t0, t1).normalize();
    let side = new THREE.Vector3().crossVectors(t, up);
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
    side.normalize();
    const u = new THREE.Vector3().crossVectors(side, t).normalize();
    // mitre scale
    const cosHalf = Math.max(0.25, t0.dot(t));
    const sideM = side.clone().multiplyScalar(1 / cosHalf);
    // only scale the component perpendicular to the bend; approximate: scale both side & up by the mitre in bend plane
    const bendAxis = new THREE.Vector3().crossVectors(t0, t1);
    if (bendAxis.lengthSq() > 1e-10) {
      bendAxis.normalize();
      // vector in bend plane perpendicular to t
      const inPlane = new THREE.Vector3().crossVectors(bendAxis, t).normalize();
      sides.push({ side, up: u, inPlane, k: 1 / cosHalf });
    } else sides.push({ side, up: u, inPlane: null, k: 1 });
    tangents.push(t);
  }
  // cumulative length
  const L = [0];
  for (let i = 1; i < n; i++) L.push(L[i - 1] + path[i].distanceTo(path[i - 1]));
  if (closed) L.push(L[n - 1] + path[0].distanceTo(path[n - 1]));
  // profile arc length
  const P = [0];
  for (let j = 1; j < m; j++) P.push(P[j - 1] + Math.hypot(profile[j][0] - profile[j - 1][0], profile[j][1] - profile[j - 1][1]));

  const pos = [], uv = [], idx = [];
  const ring = closed ? n + 1 : n;
  const tmp = new THREE.Vector3();
  for (let i = 0; i < ring; i++) {
    const ii = i % n;
    const f = sides[ii];
    for (let j = 0; j < m; j++) {
      const [px, py] = profile[j];
      tmp.copy(path[ii]).addScaledVector(f.side, px).addScaledVector(f.up, py);
      if (f.inPlane) {
        // apply mitre stretch along the in-plane direction
        const off = new THREE.Vector3().copy(f.side).multiplyScalar(px).addScaledVector(f.up, py);
        const d = off.dot(f.inPlane);
        tmp.addScaledVector(f.inPlane, d * (f.k - 1));
      }
      pos.push(tmp.x, tmp.y, tmp.z);
      uv.push(L[i] / uvScale, P[j] / uvScale);
    }
  }
  for (let i = 0; i < ring - 1; i++) {
    for (let j = 0; j < m - 1; j++) {
      const a = i * m + j, b = (i + 1) * m + j, c = (i + 1) * m + j + 1, d = i * m + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  {
    // orientation check: normals should point away from the profile centroid
    let cx = 0, cy = 0;
    for (const [x, y] of profile) { cx += x; cy += y; }
    cx /= m; cy /= m;
    let score = 0;
    const nrm = g.attributes.normal;
    const i0 = Math.min(1, ring - 1) * m;
    const f = sides[Math.min(1, n - 1)];
    for (let j = 0; j < m; j++) {
      const d = new THREE.Vector3().addScaledVector(f.side, profile[j][0] - cx).addScaledVector(f.up, profile[j][1] - cy);
      score += d.dot(new THREE.Vector3().fromBufferAttribute(nrm, i0 + j));
    }
    if (score < 0) {
      for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
      g.setIndex(idx);
      g.computeVertexNormals();
    }
  }
  const parts = [g];
  if (!closed && (capStart || capEnd)) {
    const contour = profile.map(([x, y]) => new THREE.Vector2(x, y));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const mk = (i, flip) => {
      const f = sides[i];
      const p = [];
      for (const t of tris) {
        const order = flip ? [t[0], t[2], t[1]] : t;
        for (const k of order) {
          const [px, py] = profile[k];
          const v = path[i].clone().addScaledVector(f.side, px).addScaledVector(f.up, py);
          p.push(v.x, v.y, v.z);
        }
      }
      const c = new THREE.BufferGeometry();
      c.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      c.computeVertexNormals();
      // make sure the cap faces away from the sweep
      const nrm = new THREE.Vector3().fromBufferAttribute(c.attributes.normal, 0);
      const want = tangents[i].clone().multiplyScalar(flip ? -1 : 1);
      if (nrm.dot(want) < 0) {
        const a = c.attributes.position.array;
        for (let q = 0; q < a.length; q += 9) for (let r = 0; r < 3; r++) { const tmp2 = a[q + 3 + r]; a[q + 3 + r] = a[q + 6 + r]; a[q + 6 + r] = tmp2; }
        c.computeVertexNormals();
      }
      return c;
    };
    if (capStart) parts.push(mk(0, true));
    if (capEnd) parts.push(mk(n - 1, false));
  }
  if (parts.length > 1) g = mergeGeometries(parts.map(clean), false);
  return clean(g);
}

/** Rectangle path (closed) in XY plane at z=0 then oriented by matrix later. */
export function rectPath(w, h) {
  return [new THREE.Vector3(-w / 2, -h / 2, 0), new THREE.Vector3(w / 2, -h / 2, 0), new THREE.Vector3(w / 2, h / 2, 0), new THREE.Vector3(-w / 2, h / 2, 0)];
}

// ---- moulding profiles (px outward, py up). Units metres ----
const arc = (cx, cy, r, a0, a1, steps = 6) => {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
};
export const PROFILES = {
  // classical crown: fillet + cyma recta + fillet (height ~0.32, projection ~0.3)
  crown(scale = 1) {
    const p = [[0, 0], [0.02, 0], [0.02, 0.025], [0.045, 0.03]];
    p.push(...arc(0.045, 0.1, 0.07, -Math.PI / 2, 0, 6).map(([x, y]) => [x, y]));
    p.push(...arc(0.185, 0.1, 0.07, Math.PI, Math.PI / 2, 6));
    p.push([0.2, 0.18], [0.2, 0.2], [0.23, 0.205], [0.23, 0.235], [0.27, 0.24], [0.27, 0.27], [0, 0.27]);
    return p.map(([x, y]) => [x * scale, y * scale]);
  },
  baseboard(h = 0.22) {
    return [[0, 0], [0.022, 0], [0.022, h - 0.05], [0.018, h - 0.045], ...arc(0.018, h - 0.025, 0.02, -Math.PI / 2, Math.PI / 2, 6).map(([x, y]) => [Math.max(x, 0.004), y]), [0.008, h - 0.004], [0.008, h], [0, h]];
  },
  chairRail() {
    return [[0, 0], [0.012, 0], [0.012, 0.01], ...arc(0.012, 0.03, 0.02, -Math.PI / 2, Math.PI / 2, 8), [0.012, 0.05], [0.012, 0.065], [0, 0.065]];
  },
  smallOgee(s = 1) {
    return [[0, 0], [0.01, 0], ...arc(0.01, 0.02, 0.02, -Math.PI / 2, 0, 5), ...arc(0.05, 0.02, 0.02, Math.PI, Math.PI / 2, 5), [0.05, 0.05], [0, 0.05]].map(([x, y]) => [x * s, y * s]);
  },
  // handrail: mushroom profile centred on x=0 (px lateral), bottom at y=0
  handrail(w = 0.09, h = 0.075) {
    const pts = [];
    const steps = 18;
    for (let i = 0; i <= steps; i++) {
      const a = Math.PI * (i / steps); // 0..pi over the top
      pts.push([Math.cos(a) * w / 2, h * 0.45 + Math.sin(a) * h * 0.55]);
    }
    // under-cut neck
    pts.push([-w / 2, h * 0.3], [-w * 0.32, h * 0.18], [-w * 0.3, 0], [w * 0.3, 0], [w * 0.32, h * 0.18], [w / 2, h * 0.3]);
    pts.push(pts[0]);
    return pts.reverse();
  },
  frame(s = 1) { // ornate picture frame (outward = toward the picture outer edge)
    return [[0, 0], [0, 0.02], ...arc(0.025, 0.035, 0.025, Math.PI, Math.PI / 2, 5), [0.04, 0.07], ...arc(0.07, 0.07, 0.03, Math.PI, 0, 8), [0.1, 0.06], [0.12, 0.08], ...arc(0.14, 0.08, 0.02, Math.PI, 0, 5), [0.16, 0], [0, 0]].map(([x, y]) => [x * s, y * s]);
  },
};

/** Lathe from [r,y] pairs. */
export function lathe(points, segments = 32, phiStart = 0, phiLength = Math.PI * 2) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y)), segments, phiStart, phiLength);
  return clean(g);
}

/** Smooth a polyline profile with Catmull-Rom (for organic lathe profiles). */
export function smoothProfile(points, samples = 64) {
  const c = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return c.getSpacedPoints(samples).map((v) => [v.x, v.y]);
}

/** Tube along a curve, clean. */
export function tube(curve, segs = 32, r = 0.01, radial = 8, closed = false) {
  return clean(new THREE.TubeGeometry(curve, segs, r, radial, closed));
}

/** Extruded shape lying in XY, extruded along +Z by depth with bevel. */
export function extrude(shape, depth, { bevel = 0.004, bevelSeg = 2, curveSegments = 12, uvScale = 1, grain = 'x' } = {}) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: bevelSeg, curveSegments,
  });
  const c = clean(g);
  projectUV(c, uvScale, grain);
  return c;
}

export { mergeGeometries, mergeVertices, RoundedBoxGeometry };

/** Deterministic random */
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
