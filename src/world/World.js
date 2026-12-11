// World: the set of zones, the portals between them and the systems that work across zones —
// portal visibility, streaming (load/unload), walking & collision, the pooled practical lights,
// the glow-spot pool and the sun shadow fit.
import * as THREE from 'three';
import { Portal } from './Zone.js';

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();

export class World {
  constructor({ renderer, scene, quality, sun }) {
    this.renderer = renderer;
    this.scene = scene;
    this.quality = quality;
    this.hi = quality === 'high';
    this.sun = sun;
    this.zones = new Map();
    this.portals = [];
    this.doors = [];
    this.outdoor = [];          // zones always visible (exterior world)
    this.current = null;        // zone the camera is in
    this.frame = 0;
    this.visibleSet = new Set();
    this.ctx = null;            // shared build context (materials, renderer...)
    this.onVisibilityChange = [];
    // pooled practical lights: one shadowed + K plain point lights; the count never changes so
    // shaders are never recompiled when zones appear or disappear.
    this.poolSize = this.hi ? 3 : 2;
    this.pool = [];
    const shadowL = new THREE.PointLight(0xffffff, 0, 0, 2);
    shadowL.castShadow = this.hi; // LQ: the slot is a plain light (no cube shadow pass)
    shadowL.shadow.mapSize.set(this.hi ? 1024 : 512, this.hi ? 1024 : 512);
    shadowL.shadow.bias = -0.002; shadowL.shadow.normalBias = 0.03; shadowL.shadow.radius = 4;
    shadowL.shadow.camera.near = 0.3; shadowL.shadow.camera.far = 25;
    scene.add(shadowL);
    this.shadowLight = shadowL;
    for (let i = 0; i < this.poolSize; i++) { const l = new THREE.PointLight(0xffffff, 0, 0, 2); scene.add(l); this.pool.push(l); }
    this._lightKey = '';
    // glow pool (diffuse-only light pools, see glow.js)
    this.glowMax = this.hi ? 40 : 24;
    this.glowUniforms = {
      uGlowPos: { value: Array.from({ length: this.glowMax }, () => new THREE.Vector3(0, -999, 0)) },
      uGlowCol: { value: Array.from({ length: this.glowMax }, () => new THREE.Vector3()) },
      uGlowR2: { value: 25 },
    };
  }

  addZone(zone) {
    this.zones.set(zone.id, zone);
    this.scene.add(zone.group);
    zone.group.visible = false;
    if (zone.outdoor) this.outdoor.push(zone);
    return zone;
  }

  addPortal(def) {
    const p = new Portal(def);
    this.portals.push(p);
    for (const id of [p.a, p.b]) { const z = this.zones.get(id); if (z) z.portals.push(p); }
    return p;
  }

  addDoor(door, zoneId) {
    this.doors.push(door);
    const z = this.zones.get(zoneId);
    z.doors.push(door);
    const p = door.portalId ? this.portals.find((q) => q.id === door.portalId) : null;
    if (p) {
      // a portal door belongs to both spaces: drawn whenever either side is visible
      p.door = door;
      door.zones = [p.a, p.b];
      if (!this.doorGroup) { this.doorGroup = new THREE.Group(); this.doorGroup.name = 'portal-doors'; this.scene.add(this.doorGroup); }
      this.doorGroup.add(door.object);
    } else z.dynamic.add(door.object);
  }

  // ------------------------------------------------------------ streaming
  /** Load the zone containing p and its portal neighbours; unload zones two portals away. */
  async streamAround(p) {
    const here = this.zoneAt(p) || this.current;
    if (!here) return;
    const want = new Set([here.id]);
    for (const pt of here.portals) if (this.zones.has(pt.other(here.id))) want.add(pt.other(here.id));
    const loads = [];
    for (const id of want) { const z = this.zones.get(id); if (!z.loaded) loads.push(z.load(this.ctx).then(() => this._afterLoad(z))); }
    await Promise.all(loads);
    for (const z of this.zones.values()) {
      if (z.outdoor || want.has(z.id) || !z.loaded || z.keepLoaded) continue;
      if (this.frame - z.lastVisibleFrame > 120) this._unloadZone(z);
    }
  }

  _afterLoad(z) {
    for (const cb of this.ctxHooks || []) cb(z);
    this._lightKey = '';
  }

  _unloadZone(z) {
    this.doors = this.doors.filter((d) => !z.doors.includes(d));
    for (const p of z.portals) if (p.door && z.doors.includes(p.door)) p.door = null;
    z.unload();
    this._lightKey = '';
  }

  // ------------------------------------------------------------ queries
  zoneAt(p) {
    let best = null;
    for (const z of this.zones.values()) {
      if (z.outdoor || !z.containsPoint(p, 0.05)) continue;
      // smallest containing zone wins (room inside a wing, etc.)
      if (!best || z.bounds.getSize(new THREE.Vector3()).lengthSq() < best.bounds.getSize(new THREE.Vector3()).lengthSq()) best = z;
    }
    return best;
  }

  groundAt(x, z, feet) {
    let best = null, bd = Infinity;
    for (const zn of this.zones.values()) {
      if (!zn.loaded) continue;
      const h = zn.walkHeight(x, z, feet);
      if (h !== null && Math.abs(h - feet) < bd) { bd = Math.abs(h - feet); best = h; }
    }
    return best;
  }

  /**
   * Move feet position from prev to next with walkable-area constraint and collider push-out.
   * Returns the resolved position (Vector3, y = floor height).
   */
  resolveMove(prev, next, radius = 0.28) {
    const out = next.clone();
    let g = this.groundAt(out.x, out.z, prev.y);
    if (g === null) {
      // slide along one axis
      const gx = this.groundAt(next.x, prev.z, prev.y), gz = this.groundAt(prev.x, next.z, prev.y);
      if (gx !== null) { out.z = prev.z; g = gx; }
      else if (gz !== null) { out.x = prev.x; g = gz; }
      else { out.copy(prev); g = prev.y; }
    }
    out.y = g;
    // colliders of nearby zones + door leaves
    for (const zn of this.zones.values()) {
      if (!zn.loaded || zn.outdoor) continue;
      if (!zn.containsPoint(out, 2.0)) continue;
      for (const c of zn.colliders) this._pushOut(out, c, radius);
    }
    for (const d of this.doors) for (const c of d.colliders()) this._pushOut(out, c, radius);
    // pushed somewhere unwalkable? revert
    if (this.groundAt(out.x, out.z, out.y) === null) { out.copy(prev); }
    return out;
  }

  _pushOut(p, c, r) {
    const feet = p.y;
    if (c.y0 !== undefined && (feet > c.y1 || feet + 1.7 < c.y0)) return;
    if (p.x > c.x0 - r && p.x < c.x1 + r && p.z > c.z0 - r && p.z < c.z1 + r) {
      const dx0 = p.x - (c.x0 - r), dx1 = c.x1 + r - p.x, dz0 = p.z - (c.z0 - r), dz1 = c.z1 + r - p.z;
      const m = Math.min(dx0, dx1, dz0, dz1);
      if (m === dx0) p.x = c.x0 - r; else if (m === dx1) p.x = c.x1 + r; else if (m === dz0) p.z = c.z0 - r; else p.z = c.z1 + r;
    }
  }

  // ------------------------------------------------------------ visibility
  /** Portal flood-fill from the camera's zone through open portals inside the view frustum. */
  updateVisibility(camera) {
    this.frame++;
    camera.updateMatrixWorld();
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    const cam = camera.position;
    // inside a zone -> flood from it; in a doorway / wall thickness (just outside the last zone) -> keep
    // the last zone; genuinely outside every building zone -> show everything that is loaded
    let start = this.zoneAt(cam);
    if (!start && this.current && this.current.bounds.distanceToPoint(cam) < 1.0) start = this.current;
    this.current = start;
    const vis = new Set();
    for (const z of this.outdoor) vis.add(z.id);
    if (start) {
      const stack = [[start.id, 0]];
      vis.add(start.id);
      while (stack.length) {
        const [id, depth] = stack.pop();
        if (depth > 3) continue;
        const z = this.zones.get(id);
        for (const p of z.portals) {
          const o = p.other(id);
          if (vis.has(o) || !this.zones.has(o) || !p.open) continue;
          // the portal must be in view, unless the camera stands in its doorway
          const near = p.box.distanceToPoint(cam) < 0.8;
          if (!near && !_frustum.intersectsBox(p.box)) continue;
          const oz = this.zones.get(o);
          if (!oz.loaded) continue;
          if (!near && !_frustum.intersectsBox(oz.bounds)) continue;
          vis.add(o);
          stack.push([o, depth + 1]);
        }
      }
    } else {
      // outside every zone (orbit views from above, transitions): show all loaded zones
      for (const z of this.zones.values()) if (z.loaded) vis.add(z.id);
    }
    let changed = vis.size !== this.visibleSet.size;
    for (const z of this.zones.values()) {
      const v = vis.has(z.id) && z.loaded;
      if (v) z.lastVisibleFrame = this.frame;
      if (z.group.visible !== v) { z.group.visible = v; changed = true; }
      z.visible = v;
    }
    for (const d of this.doors) if (d.zones) d.object.visible = d.zones.some((id) => vis.has(id) && this.zones.get(id)?.loaded);
    this.visibleSet = vis;
    if (changed) { this._lightKey = ''; for (const cb of this.onVisibilityChange) cb(vis); }
    this._assignLights(cam);
    return vis;
  }

  /** Zones reachable from a zone through open portals (no frustum test), plus outdoors. */
  reachableFrom(zone, depth = 2) {
    const vis = new Set([zone.id]);
    let front = [zone];
    for (let d = 0; d < depth; d++) {
      const next = [];
      for (const z of front) for (const p of z.portals) {
        const o = p.other(z.id);
        if (vis.has(o) || !this.zones.has(o) || !p.open) continue;
        vis.add(o); next.push(this.zones.get(o));
      }
      front = next;
    }
    for (const z of this.outdoor) vis.add(z.id);
    return vis;
  }

  /** Assign the light pool for an arbitrary set of zones and viewpoint (probe captures). */
  lightsFor(set, point) {
    const keep = this.visibleSet;
    this.visibleSet = set;
    this._lightKey = '';
    this._assignLights(point);
    this.visibleSet = keep;
    this._lightKey = '';
  }

  // ------------------------------------------------------------ lights
  _assignLights(cam) {
    const key = [...this.visibleSet].sort().join(',') + '|' + (this.current ? this.current.id : '-') + '|' + Math.round(cam.x / 3) + ',' + Math.round(cam.z / 3) + ',' + Math.round(cam.y / 3);
    if (key === this._lightKey) return;
    this._lightKey = key;
    const cands = [];
    const glow = [];
    for (const id of this.visibleSet) {
      const z = this.zones.get(id);
      if (!z || !z.loaded) continue;
      for (const l of z.lights) cands.push(l);
      for (const gs of z.glow) glow.push(gs);
    }
    const score = (l) => (l.priority || 1) * l.intensity / Math.max(1, l.pos.distanceToSquared(cam));
    // shadow-casting light: best shadow candidate
    const sc = (this.hi ? cands.filter((l) => l.shadow) : cands).sort((a, b) => score(b) - score(a))[0];
    if (sc) {
      if (!this.shadowLight.position.equals(sc.pos)) this.renderer.shadowMap.needsUpdate = true;
      this.shadowLight.position.copy(sc.pos); this.shadowLight.color.copy(sc.color); this.shadowLight.intensity = sc.intensity;
    } else this.shadowLight.intensity = 0;
    const rest = cands.filter((l) => l !== sc).sort((a, b) => score(b) - score(a));
    for (let i = 0; i < this.pool.length; i++) {
      const l = this.pool[i], c = rest[i];
      if (c) { l.position.copy(c.pos); l.color.copy(c.color); l.intensity = c.intensity; l.distance = c.distance || 0; }
      else l.intensity = 0;
    }
    // lights that did not get a pool slot fall back to a glow pool so nothing goes dark
    for (const c of rest.slice(this.pool.length)) glow.push({ pos: c.pos, intensity: c.intensity * 0.8, color: c.color });
    glow.sort((a, b) => a.pos.distanceToSquared(cam) / a.intensity - b.pos.distanceToSquared(cam) / b.intensity);
    const P = this.glowUniforms.uGlowPos.value, C = this.glowUniforms.uGlowCol.value;
    for (let i = 0; i < this.glowMax; i++) {
      const g = glow[i];
      if (g) { P[i].copy(g.pos); C[i].set(g.color.r, g.color.g, g.color.b).multiplyScalar(g.intensity); }
      else { P[i].set(0, -999, 0); C[i].set(0, 0, 0); }
    }
  }

  // ------------------------------------------------------------ sun shadow
  /** Fit the directional shadow camera to the visible interior zones (re-render on change). */
  fitSunShadow() {
    const sun = this.sun;
    if (!sun) return;
    const box = new THREE.Box3();
    for (const id of this.visibleSet) {
      const z = this.zones.get(id);
      if (!z || z.outdoor) continue;
      box.union(z.bounds);
    }
    if (box.isEmpty()) return;
    box.expandByScalar(1.5);
    const cam = sun.shadow.camera;
    const dir = sun.position.clone().sub(sun.target.position).normalize();
    const c = box.getCenter(new THREE.Vector3());
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(dir, 60);
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
    cam.position.copy(sun.position); cam.lookAt(c); cam.updateMatrixWorld();
    const inv = cam.matrixWorldInverse;
    const lb = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) { v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(inv); lb.expandByPoint(v); }
    const key = lb.min.toArray().concat(lb.max.toArray()).map((n) => n.toFixed(1)).join(',');
    if (key === this._shadowKey) return;
    this._shadowKey = key;
    cam.left = lb.min.x; cam.right = lb.max.x; cam.bottom = lb.min.y; cam.top = lb.max.y;
    cam.near = Math.max(0.5, -lb.max.z - 30); cam.far = -lb.min.z + 5;
    cam.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------ doors
  update(dt, camera) {
    let moving = false;
    for (const d of this.doors) moving = d.update(dt) || moving;
    if (moving) this._doorsMoved = true;
    else if (this._doorsMoved) { this._doorsMoved = false; this.renderer.shadowMap.needsUpdate = true; }
    this.updateVisibility(camera);
    this.fitSunShadow();
  }

  /** Door the camera is looking at within reach, or null. */
  pickDoor(camera, reach = 2.4) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0, 0), camera);
    ray.far = reach;
    const objs = this.doors.filter((d) => d.object.parent && d.object.parent.visible !== false).map((d) => d.pickable);
    const hit = ray.intersectObjects(objs, true)[0];
    if (!hit) return null;
    return this.doors.find((d) => { let o = hit.object; while (o) { if (o === d.pickable) return true; o = o.parent; } return false; }) || null;
  }
}
