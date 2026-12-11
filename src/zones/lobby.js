// The grand lobby (1F hall + 2F gallery) as a zone. Wraps the original builders; their output is
// now parented to the zone group, their lights are registered as pooled candidates, and the walk
// logic is expressed as walk rectangles instead of lobby-specific code in the camera rig.
import * as THREE from 'three';
import { Zone, WalkRect } from '../world/Zone.js';
import { D } from '../dims.js';
import { Architecture } from '../architecture.js';
import { buildStair } from '../stair.js';
import { buildFixtures } from '../fixtures.js';
import { buildFurniture } from '../furniture.js';
import { buildDesk } from '../desk.js';
import { buildDecor } from '../decor.js';
import { FloorReflection } from '../reflection.js';

export class LobbyZone extends Zone {
  constructor(def) {
    super(def);
    this.keepLoaded = true; // the hub of the hotel: always resident
  }

  async build(ctx) {
    const { M, quality, hi, renderer } = ctx;
    const arch = new Architecture(M, quality);
    arch.build(this.group);
    this.arch = arch;
    const zctx = { scene: this.group, M, arch, quality, hi, renderer, lights: { candidates: this.lights }, glow: this.glow, zone: this };
    buildStair(zctx);
    buildFurniture(zctx);
    buildDesk(zctx);
    buildDecor(zctx);
    buildFixtures(zctx);
    if (ctx.extraLobby) await ctx.extraLobby(zctx);

    const floor = new THREE.Mesh(arch.floorGeo, M.floorMarble);
    floor.receiveShadow = true;
    floor.name = 'lobby-floor';
    this.group.add(floor);
    this.floor = floor;
    if (hi) this.reflection = new FloorReflection(renderer, ctx.scene, floor, M.floorMarble);

    this.colliders = arch.colliders;
    this.walkRects();
  }

  walkRects() {
    const s = D.stair, G = D.G, r = 0.3;
    const x0 = D.xL + r, x1 = D.xR - r, z0 = D.zB + r, z1 = D.zF - r;
    const W = this.walk;
    // ground floor, leaving out the stair block (reachable only from its foot)
    W.push(new WalkRect(x0, s.x0 - 0.05, z0, z1, 0));
    W.push(new WalkRect(s.x1 + 0.05, x1, z0, z1, 0));
    W.push(new WalkRect(s.x0 - 0.05, s.x1 + 0.05, s.zStart - 0.95, z1, 0));
    W.push(new WalkRect(s.x0 - 0.05, s.x1 + 0.05, z0, s.zEnd - 0.4, 0));
    // the stair flight as a ramp
    W.push(new WalkRect(s.x0 + 0.15, s.x1 - 0.15, s.zEnd - 0.1, s.zStart + 0.2,
      (x, z) => THREE.MathUtils.clamp((s.zStart - z) / (s.zStart - s.zEnd), 0, 1) * G));
    // gallery: west, east and back runs around the void (with balustrade clearance)
    const e = 0.35;
    W.push(new WalkRect(x0, D.vL - e, z0, z1, G));
    W.push(new WalkRect(D.vR + e, x1, z0, z1, G));
    W.push(new WalkRect(x0, x1, z0, D.vB - e, G));
    W.push(new WalkRect(s.x0 + 0.15, s.x1 - 0.15, D.vB - e, D.vB + 0.1, G)); // stair head
    // arch into the guest-wing corridor (wall thickness)
    W.push(new WalkRect(-1.9, -0.1, D.zB - D.wallT - 0.05, z0, G));
  }

  /** Lobby-specific: keep the floor mirror only while the lobby is drawn. */
  updateReflection(camera) {
    if (this.reflection && this.group.visible && this.reflection.enabled !== false) this.reflection.update(camera);
  }
}
