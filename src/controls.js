// Three camera modes: reference composition, orbit overview, first-person walk (desktop + touch).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const VIEWS = {
  ref: { pos: [-3.1, 1.62, 11.0], target: [1.6, 4.3, -9.0], fov: 58 },
  overview: { pos: [-6.5, 9.5, 10.5], target: [0.5, 3.2, -3] },
  // extra inspection views used by the screenshot script
  stair: { pos: [1.2, 1.7, 2.8], target: [5.0, 2.6, -4], fov: 55 },
  desk: { pos: [6.2, 1.65, 5.6], target: [11.5, 1.2, 1.2], fov: 52 },
  lounge: { pos: [-9.6, 1.5, 0.3], target: [-11.6, 0.7, 4.6], fov: 55 },
  chandelier: { pos: [-3.5, 6.6, 4.2], target: [0, 8.4, -0.75], fov: 50 },
  gallery: { pos: [-10.8, 7.0, 9.5], target: [-8.5, 6.0, -4], fov: 60 },
  closeChair: { pos: [-5.6, 1.15, 9.3], target: [-7.0, 0.6, 7.6], fov: 45 },
  back: { pos: [2.0, 1.7, -6.0], target: [0, 2.6, 11], fov: 60 },
  floor: { pos: [-1.0, 0.55, 9.5], target: [4.0, 1.2, -4.0], fov: 55 },
  flowers: { pos: [-0.6, 1.6, 3.4], target: [1.0, 1.3, 1.0], fov: 50 },
  painting: { pos: [6.7, 7.0, -10.6], target: [6.7, 8.3, -14], fov: 55 },
};

export class CameraRig {
  constructor(camera, dom, world) {
    this.camera = camera; this.dom = dom; this.world = world;
    this.feet = new THREE.Vector3();
    this.mode = 'ref';
    this.orbit = new OrbitControls(camera, dom);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.maxDistance = 20; this.orbit.minDistance = 1.5;
    this.orbit.maxPolarAngle = Math.PI * 0.62;
    this.orbit.enabled = false;
    this.keys = new Set();
    this.yaw = 0; this.pitch = 0;
    this.vel = new THREE.Vector3();
    this.eye = 1.6;
    this.locked = false;
    this.touch = { move: null, look: null };
    this._bind();
  }

  _bind() {
    addEventListener('keydown', (e) => { this.keys.add(e.code); });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); });
    this.dom.addEventListener('click', () => {
      if (this.mode !== 'walk') return;
      if (this.isTouch) return;
      if (document.pointerLockElement !== this.dom) this.dom.requestPointerLock?.();
      else if (this.onTap) this.onTap();
    });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === this.dom; });
    addEventListener('mousemove', (e) => {
      if (this.mode !== 'walk') return;
      if (this.locked) { this.yaw -= e.movementX * 0.0022; this.pitch -= e.movementY * 0.0022; }
      else if (this.dragging) { this.yaw -= e.movementX * 0.004; this.pitch -= e.movementY * 0.004; }
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.35);
    });
    this.dom.addEventListener('mousedown', () => { this.dragging = true; });
    addEventListener('mouseup', () => { this.dragging = false; });
    // touch: left half = move stick, right half = look
    this.isTouch = matchMedia('(pointer: coarse)').matches;
    const ts = (e) => {
      if (this.mode !== 'walk') return;
      for (const t of e.changedTouches) {
        const left = t.clientX < innerWidth * 0.45;
        if (left && !this.touch.move) this.touch.move = { id: t.identifier, x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY };
        else if (!left && !this.touch.look) this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, t: performance.now() };
      }
      e.preventDefault();
    };
    const tm = (e) => {
      if (this.mode !== 'walk') return;
      for (const t of e.changedTouches) {
        if (this.touch.move && t.identifier === this.touch.move.id) { this.touch.move.x = t.clientX; this.touch.move.y = t.clientY; }
        if (this.touch.look && t.identifier === this.touch.look.id) {
          this.yaw -= (t.clientX - this.touch.look.x) * 0.006;
          this.pitch -= (t.clientY - this.touch.look.y) * 0.006;
          this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.35);
          this.touch.look.x = t.clientX; this.touch.look.y = t.clientY;
        }
      }
      e.preventDefault();
    };
    const te = (e) => {
      for (const t of e.changedTouches) {
        if (this.touch.move && t.identifier === this.touch.move.id) this.touch.move = null;
        if (this.touch.look && t.identifier === this.touch.look.id) {
          // a short tap on the look side operates the door in front
          if (performance.now() - this.touch.look.t < 250 && Math.hypot(t.clientX - this.touch.look.x0, t.clientY - this.touch.look.y0) < 12 && this.onTap) this.onTap();
          this.touch.look = null;
        }
      }
    };
    this.dom.addEventListener('touchstart', ts, { passive: false });
    this.dom.addEventListener('touchmove', tm, { passive: false });
    this.dom.addEventListener('touchend', te);
    this.dom.addEventListener('touchcancel', te);
  }

  // Portrait screens keep the horizontal field of a square view so the composition is not cropped to a sliver.
  setFov(f) {
    this.baseFov = f;
    const a = this.camera.aspect;
    this.camera.fov = a >= 1 ? f : Math.min(100, 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(f / 2)) / a)) * 0.85);
    this.camera.updateProjectionMatrix();
  }
  setView(name) {
    const v = VIEWS[name];
    if (!v) return;
    this.place(v.pos, v.target, v.fov || 58);
  }

  place(pos, target, fov = 58) {
    this.camera.position.set(...pos);
    this.setFov(fov);
    this.camera.lookAt(...target);
    this.orbit.target.set(...target);
  }

  setMode(mode) {
    this.mode = mode;
    document.body.classList.toggle('walk', mode === 'walk');
    this.orbit.enabled = mode === 'orbit';
    if (document.pointerLockElement) document.exitPointerLock();
    if (mode === 'ref') this.setView('ref');
    if (mode === 'orbit') {
      const here = this.world.zoneAt(this.camera.position);
      if (here && here.id !== 'lobby' && here.orbitView) { this.orbitZone = here; this.place(...here.orbitView); }
      else { this.orbitZone = null; this.setView('overview'); this.setFov(55); }
      this.orbit.update();
    }
    if (mode === 'walk') {
      // start from current position at eye height, facing current direction
      const p = this.camera.position;
      const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
      this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
      const gy = this.world.groundAt(p.x, p.z, p.y - this.eye);
      if (gy === null || Math.abs(p.y - gy - this.eye) > 0.6) {
        // start on the floor below the camera if there is one, else at the lobby entrance
        const g2 = this.world.groundAt(p.x, p.z, Math.max(0, p.y - this.eye - 1.0));
        if (g2 !== null && Math.abs(p.y - this.eye - g2) < 3) p.y = g2 + this.eye;
        else { p.set(-2.5, this.eye, 9.5); this.yaw = -0.15; this.pitch = 0.08; }
      }
      this.feet.set(p.x, p.y - this.eye, p.z);
      this.feet.y = this.world.groundAt(p.x, p.z, this.feet.y) ?? this.feet.y;
      this.setFov(62);
    }
  }

  update(dt) {
    if (this.mode === 'orbit') {
      this.orbit.update();
      // keep the orbit camera inside the zone it orbits in (the lobby, or the room it was started in)
      const p = this.camera.position;
      const z = this.orbitZone || this.world.zones.get('lobby');
      const b = z.bounds;
      const m = 0.5;
      p.x = THREE.MathUtils.clamp(p.x, b.min.x + m, b.max.x - m);
      p.z = THREE.MathUtils.clamp(p.z, b.min.z + m, b.max.z - m);
      p.y = THREE.MathUtils.clamp(p.y, b.min.y + 0.4, b.max.y - (z.id === 'lobby' ? 0.9 : 0.15));
      return;
    }
    if (this.mode !== 'walk') return;
    const f = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = new THREE.Vector3(-f.z, 0, f.x);
    const want = new THREE.Vector3();
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) want.add(f);
    if (k.has('KeyS') || k.has('ArrowDown')) want.sub(f);
    if (k.has('KeyD') || k.has('ArrowRight')) want.add(r);
    if (k.has('KeyA') || k.has('ArrowLeft')) want.sub(r);
    if (this.touch.move) {
      const dx = (this.touch.move.x - this.touch.move.x0) / 60, dy = (this.touch.move.y - this.touch.move.y0) / 60;
      want.addScaledVector(r, THREE.MathUtils.clamp(dx, -1, 1)).addScaledVector(f, -THREE.MathUtils.clamp(dy, -1, 1));
    }
    if (want.lengthSq() > 1) want.normalize();
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? 3.2 : 1.5;
    this.vel.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * 8));
    const p = this.camera.position;
    const next = this.feet.clone().addScaledVector(this.vel, dt);
    const res = this.world.resolveMove(this.feet, next);
    this.feet.copy(res);
    p.x = res.x; p.z = res.z;
    const bob = Math.sin(performance.now() * 0.009) * 0.012 * Math.min(1, this.vel.length());
    p.y = THREE.MathUtils.lerp(p.y, res.y + this.eye + bob, 1 - Math.exp(-dt * 12));
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
}
