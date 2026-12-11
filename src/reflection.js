// Planar reflection for the polished marble floor. A mirrored camera renders the lobby at
// reduced resolution with an oblique clip plane; the floor's physical material samples it
// (roughness-dependent mip blur, normal-map distortion, Fresnel weighting).
import * as THREE from 'three';
import { renderWithPrepass } from './postfx.js';

export class FloorReflection {
  constructor(renderer, scene, floor, material, { scale = 0.4, strength = 1.0 } = {}) {
    this.renderer = renderer; this.scene = scene; this.floor = floor;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(Math.round(size.x * scale), Math.round(size.y * scale), {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    this.cam = new THREE.PerspectiveCamera();
    this.texMat = new THREE.Matrix4();
    this.uniforms = { tReflect: { value: this.rt.texture }, uTexMat: { value: this.texMat }, uReflStrength: { value: strength } };
    material.envMapIntensity = 0.35;
    material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uTexMat;\nvarying vec4 vReflUv;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvReflUv = uTexMat * (modelMatrix * vec4(transformed, 1.0));');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tReflect;\nuniform float uReflStrength;\nvarying vec4 vReflUv;')
        .replace('#include <opaque_fragment>', `
          {
            vec2 ruv = vReflUv.xy / vReflUv.w + normal.xy * 0.012;
            float lod = clamp(roughnessFactor * 9.0 - 0.3, 0.0, 6.0);
            vec3 refl = textureLod(tReflect, ruv, lod).rgb;
            float NdV = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            float F = 0.045 + 0.955 * pow(1.0 - NdV, 5.0);
            float gloss = pow(1.0 - clamp(roughnessFactor, 0.0, 1.0), 2.0);
            outgoingLight += refl * F * gloss * uReflStrength;
          }
          #include <opaque_fragment>`);
    };
    material.needsUpdate = true;
    this._n = new THREE.Vector3(0, 1, 0);
    this._p = new THREE.Vector3(0, 0.0005, 0);
    this._plane = new THREE.Plane();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._rot = new THREE.Matrix4();
    this._look = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this.frame = 0;
  }

  setSize(w, h) { this.rt.setSize(Math.round(w * this.scale), Math.round(h * this.scale)); this._lastKey = null; }

  update(camera) {
    const { _n: n, _p: p, cam } = this;
    camera.updateMatrixWorld();
    // The lobby is static, so a mirror render stays geometrically valid as long as the floor samples
    // it with the texture matrix of the camera that produced it. Re-render only when the view
    // changed, and then at most every other frame (halves the cost while walking/orbiting).
    this._frame = (this._frame || 0) + 1;
    const key = camera.matrixWorld.elements.join(',') + camera.projectionMatrix.elements[0];
    if (this._lastKey === key) return;
    if (this._lastKey && this._frame % 2 === 1) return;
    this._lastKey = key;
    const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    this._view.subVectors(p, camPos);
    if (this._view.dot(n) > 0) return;
    this._view.reflect(n).negate().add(p);
    this._rot.extractRotation(camera.matrixWorld);
    this._look.set(0, 0, -1).applyMatrix4(this._rot).add(camPos);
    this._target.subVectors(p, this._look).reflect(n).negate().add(p);
    cam.position.copy(this._view);
    cam.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    cam.lookAt(this._target);
    cam.near = camera.near; cam.far = camera.far;
    cam.updateMatrixWorld();
    cam.projectionMatrix.copy(camera.projectionMatrix);
    this.texMat.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.texMat.multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // oblique near plane = floor plane
    this._plane.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(cam.matrixWorldInverse);
    this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = cam.projectionMatrix.elements;
    const q = this._q;
    q.x = (Math.sign(this._clip.x) + pm[8]) / pm[0];
    q.y = (Math.sign(this._clip.y) + pm[9]) / pm[5];
    q.z = -1.0;
    q.w = (1.0 + pm[10]) / pm[14];
    this._clip.multiplyScalar(2.0 / this._clip.dot(q));
    pm[2] = this._clip.x; pm[6] = this._clip.y; pm[10] = this._clip.z + 1.0; pm[14] = this._clip.w;

    const r = this.renderer;
    const prevRT = r.getRenderTarget();
    const prevXr = r.xr.enabled;
    r.xr.enabled = false;
    this.floor.visible = false;
    r.setRenderTarget(this.rt);
    r.clear();
    renderWithPrepass(r, this.scene, cam);
    this.floor.visible = true;
    r.xr.enabled = prevXr;
    r.setRenderTarget(prevRT);
  }
}
