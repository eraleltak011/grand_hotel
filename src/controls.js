// Three camera modes: reference composition, orbit overview, first-person walk (desktop + touch).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { D } from './dims.js';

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

// walkable ground height
export function groundHeight(x, z, y) {
  const s = D.stair;
  const onGallery = y > 3.2 && (x < D.vL + 0.25 || x > D.vR - 0.25 || z < D.vB + 0.25);
  if (x > s.x0 + 0.15 && x < s.x1 - 0.15 && z < s.zStart + 0.2 && z > s.zEnd - 0.1) {
    const t = THREE.MathUtils.clamp((s.zStart - z) / (s.zStart - s.zEnd), 0, 1);
    return t * D.G;
  }
  if (onGallery) return D.G;
  return 0;
}

export class CameraRig {
  constructor(camera, dom, arch) {
    this.camera = camera; this.dom = dom; this.arch = arch;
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
      if (this.mode === 'walk' && !this.isTouch && document.pointerLockElement !== this.dom) this.dom.requestPointerLock?.();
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
        else if (!left && !this.touch.look) this.touch.look = { id: t.identifier, x: t.clientX, y: t.clientY };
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
        if (this.touch.look && t.identifier === this.touch.look.id) this.touch.look = null;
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
    this.camera.position.set(...v.pos);
    this.setFov(v.fov || 58);
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(...v.target);
    this.orbit.target.set(...v.target);
  }

  setMode(mode) {
    this.mode = mode;
    this.orbit.enabled = mode === 'orbit';
    if (document.pointerLockElement) document.exitPointerLock();
    if (mode === 'ref') this.setView('ref');
    if (mode === 'orbit') { this.setView('overview'); this.setFov(55); this.orbit.update(); }
    if (mode === 'walk') {
      // start from current position at eye height, facing current direction
      const p = this.camera.position;
      const d = new THREE.Vector3(); this.camera.getWorldDirection(d);
      this.yaw = Math.atan2(-d.x, -d.z); this.pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
      const gy = groundHeight(p.x, p.z, p.y);
      if (Math.abs(p.y - gy - this.eye) > 1.5) { p.set(-2.5, this.eye, 9.5); this.yaw = -0.15; this.pitch = 0.08; }
      this.setFov(62);
    }
  }

  collide(p) {
    const r = 0.28;
    p.x = THREE.MathUtils.clamp(p.x, D.xL + 0.5, D.xR - 0.5);
    p.z = THREE.MathUtils.clamp(p.z, D.zB + 0.5, D.zF - 0.5);
    const feet = p.y - this.eye;
    for (const c of this.arch.colliders) {
      if (c.y0 !== undefined && (feet > c.y1 || feet + 1.7 < c.y0)) continue;
      if (p.x > c.x0 - r && p.x < c.x1 + r && p.z > c.z0 - r && p.z < c.z1 + r) {
        const dx0 = p.x - (c.x0 - r), dx1 = c.x1 + r - p.x, dz0 = p.z - (c.z0 - r), dz1 = c.z1 + r - p.z;
        const m = Math.min(dx0, dx1, dz0, dz1);
        if (m === dx0) p.x = c.x0 - r; else if (m === dx1) p.x = c.x1 + r; else if (m === dz0) p.z = c.z0 - r; else p.z = c.z1 + r;
      }
    }
    // gallery edge: cannot fall into the void
    if (feet > 3.2) {
      const s = D.stair;
      const onStairTop = p.x > s.x0 && p.x < s.x1 && p.z > D.vB - 0.4;
      if (!onStairTop) {
        const inVoid = p.x > D.vL + 0.35 && p.x < D.vR - 0.35 && p.z > D.vB + 0.35;
        if (inVoid) {
          const dl = p.x - (D.vL + 0.35), dr = D.vR - 0.35 - p.x, db = p.z - (D.vB + 0.35);
          const m = Math.min(dl, dr, db);
          if (m === dl) p.x = D.vL + 0.35; else if (m === dr) p.x = D.vR - 0.35; else p.z = D.vB + 0.35;
        }
      }
    } else {
      // stair side walls when on the ground floor beside the stair
      const s = D.stair;
      if (p.z < s.zStart - 0.9 && p.z > s.zEnd && feet < 1) {
        if (p.x > s.x0 - 0.3 && p.x < s.x0 + 0.1) p.x = s.x0 - 0.3;
        if (p.x < s.x1 + 0.3 && p.x > s.x1 - 0.1) p.x = s.x1 + 0.3;
      }
    }
  }

  update(dt) {
    if (this.mode === 'orbit') {
      this.orbit.update();
      const p = this.camera.position;
      p.x = THREE.MathUtils.clamp(p.x, D.xL + 0.6, D.xR - 0.6);
      p.z = THREE.MathUtils.clamp(p.z, D.zB + 0.6, D.zF - 0.6);
      p.y = THREE.MathUtils.clamp(p.y, 0.4, D.C - 0.9);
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
    p.addScaledVector(this.vel, dt);
    this.collide(p);
    const gy = groundHeight(p.x, p.z, p.y - this.eye + 0.5);
    const bob = Math.sin(performance.now() * 0.009) * 0.012 * Math.min(1, this.vel.length());
    p.y = THREE.MathUtils.lerp(p.y, gy + this.eye + bob, 1 - Math.exp(-dt * 12));
    this.camera.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
  }
}
