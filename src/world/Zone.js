// A Zone is one space of the hotel (a room, a corridor, the lobby...). It owns its static geometry,
// dynamic objects, walkable areas, colliders, light candidates, glow spots, probes and portals, and
// can be loaded and unloaded independently.
import * as THREE from 'three';

/** Walk region: an axis-aligned rectangle in plan with a height function (floor, ramp, landing). */
export class WalkRect {
  constructor(x0, x1, z0, z1, h = 0) {
    this.x0 = Math.min(x0, x1); this.x1 = Math.max(x0, x1);
    this.z0 = Math.min(z0, z1); this.z1 = Math.max(z0, z1);
    this.h = typeof h === 'function' ? h : () => h;
  }
  contains(x, z) { return x >= this.x0 && x <= this.x1 && z >= this.z0 && z <= this.z1; }
}

export class Zone {
  /**
   * @param {object} def  layout entry { id, name, floor, bounds }
   */
  constructor(def) {
    this.id = def.id;
    this.name = def.name;
    this.floor = def.floor;
    const b = def.bounds;
    this.bounds = new THREE.Box3(new THREE.Vector3(b.x0, b.y0, b.z0), new THREE.Vector3(b.x1, b.y1, b.z1));
    this.group = new THREE.Group();    // static content (batched meshes)
    this.group.name = 'zone:' + this.id;
    this.dynamic = new THREE.Group();  // doors and anything that moves
    this.dynamic.name = 'zone-dyn:' + this.id;
    this.group.add(this.dynamic);
    this.walk = [];        // WalkRect[]
    this.colliders = [];   // {x0,x1,z0,z1,y0,y1}
    this.lights = [];      // light candidates {pos, intensity, color, shadow, mapSize, priority}
    this.glow = [];        // diffuse light pools {pos, intensity, color}
    this.portals = [];     // Portal[] (shared with the neighbouring zone)
    this.doors = [];       // Door[]
    this.probe = null;     // { volume, reflection } (lighting/probes.js)
    this.outdoor = false;
    this.loaded = false;
    this.visible = false;
    this.lastVisibleFrame = -1;
    this.loadTimeMs = 0;
  }

  /** Subclasses build their content into this.group. */
  async build(_ctx) {}

  async load(ctx) {
    if (this.loaded) return;
    const t0 = performance.now();
    await this.build(ctx);
    this.loaded = true;
    this.loadTimeMs = performance.now() - t0;
  }

  /** Free GPU resources owned by this zone (shared library materials/textures are kept). */
  unload() {
    if (!this.loaded) return;
    const owned = new Set();
    this.group.traverse((o) => {
      if (o.geometry && !o.geometry.userData.shared) owned.add(o.geometry);
      for (const m of [].concat(o.material || [])) if (m && m.userData.zoneOwned) owned.add(m);
    });
    for (const r of owned) r.dispose();
    for (const c of [...this.group.children]) if (c !== this.dynamic) this.group.remove(c);
    this.dynamic.clear();
    this.walk = []; this.colliders = []; this.lights = []; this.glow = []; this.doors = [];
    this.loaded = false;
  }

  /** Floor height under (x,z) closest to the previous feet height, within a step. */
  walkHeight(x, z, feet, step = 0.55) {
    let best = null, bd = Infinity;
    for (const r of this.walk) {
      if (!r.contains(x, z)) continue;
      const h = r.h(x, z);
      const d = Math.abs(h - feet);
      if (d < bd && d <= step) { bd = d; best = h; }
    }
    return best;
  }

  containsPoint(p, margin = 0) {
    const b = this.bounds;
    return p.x >= b.min.x - margin && p.x <= b.max.x + margin && p.y >= b.min.y - margin && p.y <= b.max.y + margin
      && p.z >= b.min.z - margin && p.z <= b.max.z + margin;
  }
}

/** Opening between two zones; optionally closed by a Door. */
export class Portal {
  constructor(def) {
    this.id = def.id;
    this.a = def.a; this.b = def.b;
    const r = def.rect;
    this.rect = r;
    this.door = null;
    this.arch = !!def.arch;
    // portal quad as a box (thin) for frustum tests
    const t = 0.05;
    const min = new THREE.Vector3(), max = new THREE.Vector3();
    if (r.axis === 'x') { min.set(r.at - t, r.y0, r.u0); max.set(r.at + t, r.y1, r.u1); }
    else { min.set(r.u0, r.y0, r.at - t); max.set(r.u1, r.y1, r.at + t); }
    this.box = new THREE.Box3(min, max);
    this.center = this.box.getCenter(new THREE.Vector3());
  }
  get open() { return !this.door || this.door.openness > 0.01; }
  other(zoneId) { return zoneId === this.a ? this.b : this.a; }
}
