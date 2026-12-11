// The outdoor world shared by every window: garden & terrace near the building, the wooded bluff and
// rocky shore in the middle distance, the sea, the far capes and the sky. Always resident & visible.
// Everything outdoors is lit by the sun + the sky (sky-only PMREM), never by an interior probe.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Zone } from '../world/Zone.js';
import { zoneMaterials, setZoneEnvironment } from '../world/zoneMaterials.js';
import { buildGarden, pine } from '../garden.js';
import { SkyDome } from '../exterior/sky.js';
import { buildTerrain, terrainHeight, shoreDistance, groundsMask, fbm, GY } from '../exterior/terrain.js';
import { buildSea } from '../exterior/sea.js';
import { buildFar } from '../exterior/far.js';
import { applyHaze } from '../exterior/haze.js';
import { buildFacades } from '../exterior/facade.js';
import { Batcher, box, mat, lathe, smoothProfile, mergeGeometries, rng } from '../geom.js';
import { SITE } from '../world/layout.js';

const R = rng(1234);
const rr = (a, b) => a + (b - a) * R();

export class ExteriorZone extends Zone {
  constructor(def) {
    super(def);
    this.outdoor = true;
    this.keepLoaded = true;
    this.providesSky = true;
    this.time = 0;
  }

  async build(ctx) {
    const { renderer, scene, hi, lights, tod } = ctx;
    // ---- sky & sun
    this.sky = new SkyDome(renderer);
    this.sky.scale = 0.5;
    const applyTod = (t) => {
      this.sky.apply(t);
      const sun = lights.sun;
      sun.color.copy(t.p.sunColor);
      sun.intensity = t.p.sunIntensity;
      sun.position.copy(sun.target.position).addScaledVector(t.sunDir, 60);
    };
    tod.onChange(applyTod);
    scene.add(this.sky.sky);
    scene.background = null;
    const env = this.sky.bakeEnv(hi ? 256 : 128);
    this.skyEnv = env;

    // ---- near: garden & terrace (zone-owned material copies so they can take the sky environment)
    const M = zoneMaterials(ctx.M, this);
    buildGarden({ scene: this.group, M, quality: ctx.quality, hi, renderer, zone: this, noGround: true, terraceWidth: 2.4 });

    // ---- terrain, sea, distant land
    const { mesh: terrain, heightTexture } = buildTerrain({ hi, envMap: env, renderer });
    this.group.add(terrain);
    this.sea = buildSea({ hi, envMap: env, heightTexture });
    this.group.add(this.sea);
    this.group.add(buildFar({ hi, envMap: env }));

    // ---- bluff-edge balustrade & woods
    this.buildBalustrade(M);
    this.buildWoods(M, env, hi);
    await this.placeRocks(env, hi);

    // ---- the hotel's own exterior (facades seen from the windows)
    buildFacades({ group: this.group, M, hi });

    setZoneEnvironment(this, env, 1.0);
    this.group.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.userData.noGlow = o.material.userData.noGlow ?? true; });
  }

  buildBalustrade(M) {
    // stone balustrade along the top of the bluff, following the terrain (railing of the grounds)
    const b = new Batcher();
    const x = SITE.bluffEdgeX + 1.5;
    const balGeo = lathe(smoothProfile([[0.001, 0], [0.07, 0], [0.07, 0.05], [0.045, 0.09], [0.075, 0.26], [0.045, 0.45], [0.06, 0.5], [0.06, 0.55], [0.001, 0.55]], 24), 12);
    const items = [];
    for (let z = -78; z < 70; z += 2.6) {
      const y0 = terrainHeight(x, z), y1 = terrainHeight(x, z + 2.6);
      b.add(box(0.36, 0.95, 0.36, { bevel: 0.02, uvScale: 1 }), M.stone, mat(x, y0 + 0.47, z));
      b.add(box(0.44, 0.08, 0.44, { bevel: 0.015, uvScale: 1 }), M.stone, mat(x, y0 + 0.98, z));
      const len = 2.6 - 0.36, zc = z + 1.3, yc = (y0 + y1) / 2;
      b.add(box(0.26, 0.12, len, { bevel: 0.015, uvScale: 1.2 }), M.stone, mat(x, yc + 0.06, zc));
      b.add(box(0.3, 0.1, len, { bevel: 0.02, uvScale: 1.2 }), M.stone, mat(x, yc + 0.85, zc));
      for (let k = 0; k < 9; k++) items.push(mat(x, yc + 0.12, z + 0.38 + k * (len - 0.2) / 8.6));
    }
    b.build(this.group, { name: 'balustrade' });
    const im = new THREE.InstancedMesh(balGeo, M.stone, items.length);
    items.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = true; im.receiveShadow = true;
    this.group.add(im);
  }

  buildWoods(M, env, hi) {
    // black pines (kuromatsu) on the bluff and around the grounds: a few variants, instanced
    const variants = [];
    const nV = 4;
    for (let v = 0; v < nV; v++) {
      const store = { bark: [], pine: [] };
      pine(0, 0, 1.7 + v * 0.4, store, hi ? 40 : 24);
      const bark = mergeGeometries(store.bark.map((g) => g.index ? g.toNonIndexed() : g).map((g) => { g.deleteAttribute('uv1'); return g; }), false);
      const tufts = [];
      for (const it of store.pine) {
        const q = new THREE.PlaneGeometry(1, 1);
        q.applyMatrix4(mat(it.p.x, it.p.y + 0.3, it.p.z, it.r[0], it.r[1], it.r[2], it.s * 1.35, it.s * 1.35, it.s * 1.35));
        tufts.push(q);
      }
      variants.push({ bark, tuft: mergeGeometries(tufts, false) });
    }
    const barkM = M.bark.clone(); barkM.envMap = env; applyHaze(barkM);
    const tuftM = M.pineTuft.clone(); tuftM.envMap = env; applyHaze(tuftM);
    barkM.userData = { ...M.bark.userData, keepEnv: true, noGlow: true };
    tuftM.userData = { ...M.pineTuft.userData, keepEnv: true, noGlow: true };
    const spots = [];
    let tries = 0;
    const N = hi ? 560 : 260;
    while (spots.length < N && tries++ < 40000) {
      const x = rr(-175, 260), z = rr(-420, 420);
      const d = shoreDistance(x, z);
      if (d < 9 || d > 260) continue;
      // the bluff face (d 15..55) is densely wooded; inland thinner
      if (d > 60 && R() < 0.55) continue;
      if (groundsMask(x, z) > 0.05) continue;
      // keep the bluff top open in front of the hotel (the view), denser to the sides
      const open = Math.abs(z + 10) < 70 && x < SITE.bluffEdgeX + 2 && x > SITE.bluffEdgeX - 30;
      if (open && R() < 0.45) continue;
      const dens = 0.5 + 0.5 * fbm(x * 0.02 + 4, z * 0.02, 3);
      if (R() > dens * 1.4) continue;
      const y = terrainHeight(x, z);
      const yx = terrainHeight(x + 1, z) - y, yz = terrainHeight(x, z + 1) - y;
      if (Math.hypot(yx, yz) > 0.9) continue;
      spots.push([x, y, z]);
    }
    const byV = variants.map(() => []);
    for (const s of spots) byV[Math.floor(R() * nV)].push(s);
    const col = new THREE.Color();
    // spatial chunks (8 sectors around the hotel x 2 distance rings) so frustum culling can drop the
    // woods behind the camera instead of drawing every instance every frame
    const chunkOf = ([x, , z]) => {
      const a = Math.atan2(z + 10, x), d = Math.hypot(x, z + 10);
      return Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8) % 8 + (d > 70 ? 8 : 0);
    };
    variants.forEach((v, vi) => {
      const chunks = new Map();
      for (const sp of byV[vi]) { const k = chunkOf(sp); if (!chunks.has(k)) chunks.set(k, []); chunks.get(k).push(sp); }
      for (const list of chunks.values()) {
        const ib = new THREE.InstancedMesh(v.bark, barkM, list.length);
        const it = new THREE.InstancedMesh(v.tuft, tuftM, list.length);
        list.forEach(([x, y, z], i) => {
          const s = rr(0.8, 1.25);
          const m = mat(x, y - GY - 0.15, z, 0, rr(0, 6.28), 0, s, s * rr(0.9, 1.15), s);
          ib.setMatrixAt(i, m); it.setMatrixAt(i, m);
          it.setColorAt(i, col.setRGB(rr(0.05, 0.075), rr(0.12, 0.17), rr(0.05, 0.07)));
        });
        it.customDepthMaterial = M.pineTuft.userData.depth;
        for (const m of [ib, it]) { m.castShadow = false; m.receiveShadow = false; m.computeBoundingSphere(); m.name = 'woods'; this.group.add(m); }
      }
    });
  }

  async placeRocks(env, hi) {
    const loader = new GLTFLoader();
    const base = import.meta.env.BASE_URL + 'models/glb/';
    const load = (n) => loader.loadAsync(base + n + '.glb').then((g) => g.scene).catch(() => null);
    const [c1, c2, c4, rocks, land] = await Promise.all(['coastal_cliff_01', 'coastal_cliff_02', 'coastal_cliff_04', 'coast_rocks_01', 'coast_land_rocks_02'].map(load));
    const prep = (s) => {
      s.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material;
        m.envMap = env; m.envMapIntensity = 1;
        m.userData.keepEnv = true; m.userData.noGlow = true;
        applyHaze(m);
        o.castShadow = false; o.receiveShadow = false;
      });
      return s;
    };
    const along = (z) => {
      // a point on the shoreline and the direction along it
      let x = -200;
      for (let k = 0; k < 40; k++) { const d = shoreDistance(x, z); x += d * -0.9; if (Math.abs(d) < 0.2) break; }
      const x2 = (() => { let xx = x; for (let k = 0; k < 40; k++) { const d = shoreDistance(xx, z - 5); xx -= d * 0.9; } return xx; })();
      return { x, a: Math.atan2(x2 - x, -5) };
    };
    const put = (src, z, { off = 0, y = -39, rot = 0, s = 1 } = {}) => {
      if (!src) return;
      const o = prep(src.clone(true));
      const { x, a } = along(z);
      o.position.set(x - off, y, z);
      o.rotation.y = a + rot;
      o.scale.setScalar(s);
      this.group.add(o);
    };
    put(c1, 120, { off: -6, rot: Math.PI / 2 });
    put(c4, 30, { off: -4, rot: Math.PI / 2 });
    put(c2, -60, { off: -5, rot: Math.PI / 2, s: 1.2 });
    put(c1, -150, { off: -6, rot: Math.PI / 2, s: 1.1 });
    put(rocks, -10, { off: 14, y: -38.6, rot: 0.3 });
    put(rocks, 200, { off: 12, y: -38.6, rot: 2.1, s: 0.8 });
    if (land) for (let i = 0; i < (hi ? 10 : 5); i++) put(land, -220 + i * 45 + rr(-10, 10), { off: rr(-2, 6), y: -38.4, rot: rr(0, 6.3), s: rr(0.8, 1.4) });
  }

  tick(dt) {
    this.time += dt;
    if (this.sea) this.sea.userData.tick(this.time);
    if (this.sky) this.sky.sky.material.uniforms.time.value = this.time;
  }
}
