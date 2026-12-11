// Post-processing chain: MSAA HDR render -> GTAO -> subtle bloom -> ACES output -> grade/vignette.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uVignette: { value: 0.28 }, uTime: { value: 0 }, uGrain: { value: 0.018 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uTime; uniform float uGrain;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      // gentle warm split-tone: lift shadows toward umber, keep highlights clean
      float l = dot(c.rgb, vec3(0.2126,0.7152,0.0722));
      c.rgb = mix(c.rgb, c.rgb*vec3(1.03,0.99,0.93), smoothstep(0.6,0.0,l)*0.6);
      vec2 d = vUv-0.5; d.x *= 1.3;
      c.rgb *= 1.0 - uVignette*smoothstep(0.25, 0.85, length(d));
      c.rgb += (h(vUv*1000.0+uTime)-0.5)*uGrain;
      gl_FragColor = c;
    }`,
};

// Depth pre-pass: lay down depth with a trivial shader so the expensive lit pass shades each
// pixel once (merged architectural batches defeat front-to-back sorting otherwise).
// Depth pre-pass: lay down depth for opaque geometry with colour writes off, then shade with
// LessEqual so each pixel runs the expensive physical shader (lights, shadows, LTC) about once.
const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false });
const depthMatDS = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
export function renderWithPrepass(renderer, scene, camera) {
  const hidden = [];
  const swapped = [];
  scene.traverseVisible((o) => {
    if (!(o.isMesh)) return;
    const m = o.material;
    // vertex-displaced surfaces (the sea) must not be pre-depthed with an undisplaced depth material
    if (Array.isArray(m) || m.transparent || m.alphaTest > 0 || !m.depthWrite || o.userData.noPrepass) { o.visible = false; hidden.push(o); }
    else { swapped.push([o, m]); o.material = m.side === THREE.DoubleSide ? depthMatDS : depthMat; }
  });
  const bg = scene.background; scene.background = null;
  const ac = renderer.autoClear; renderer.autoClear = false;
  renderer.render(scene, camera);
  scene.background = bg;
  for (const o of hidden) o.visible = true;
  for (const [o, m] of swapped) o.material = m;
  renderer.render(scene, camera);
  renderer.autoClear = ac;
}

class PrepassRenderPass extends RenderPass {
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderWithPrepass(renderer, this.scene, this.camera);
    if (this.onDepth) this.onDepth(readBuffer.depthTexture);
  }
}

const AA_SAMPLES = { msaa4: 4, msaa2: 2, smaa: 0, smaa2: 2, none: 0 };

/**
 * aa: 'smaa' (default) = no MSAA on the HDR target + SMAA on the tone-mapped image. Measured on the
 * lobby view (M4, 1600x900): MSAA 4x 41.7 ms -> SMAA 27.3 ms with edges that are hard to tell apart.
 */
export function createComposer(renderer, scene, camera, quality, { aa = 'smaa' } = {}) {
  const hi = quality === 'high';
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: AA_SAMPLES[aa] ?? 0 });
  // the main pass keeps its (resolved) depth so GTAO can reuse it instead of redrawing the scene
  if (hi) { rt.depthTexture = new THREE.DepthTexture(size.x, size.y); rt.depthTexture.type = THREE.UnsignedIntType; }
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new PrepassRenderPass(scene, camera);
  composer.addPass(renderPass);
  let gtao = null;
  if (hi) {
    // AO at half resolution: its normal/depth pre-render redraws the whole scene, so this halves the
    // dominant cost of the pass; the denoised AO is soft anyway and is bilinearly upsampled in the blend.
    gtao = new GTAOPass(scene, camera, Math.round(size.x / 2), Math.round(size.y / 2));
    const gtaoSetSize = gtao.setSize.bind(gtao);
    gtao.setSize = (w, h) => gtaoSetSize(Math.round(w / 2), Math.round(h / 2));
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 0.85;
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.4, thickness: 1.2, scale: 1.0, samples: 16, distanceFallOff: 1.0 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    // G-buffer = the main pass's depth (normals reconstructed from depth): saves a full scene
    // redraw with MeshNormalMaterial (~240 draw calls / 5 M triangles in the lobby view)
    gtao.setGBuffer(rt.depthTexture);
    renderPass.onDepth = (d) => {
      if (!d || gtao.gtaoMaterial.uniforms.tDepth.value === d) return;
      gtao.gtaoMaterial.uniforms.tDepth.value = d;
      gtao.pdMaterial.uniforms.tDepth.value = d;
      gtao.depthRenderMaterial.uniforms.tDepth.value = d;
    };
    composer.addPass(gtao);
  }
  // bloom only for genuinely bright sources (lamp bulbs, the sun disc): a high threshold keeps a
  // sunlit window from veiling the whole room
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.1, 0.3, 4.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // anti-aliasing: MSAA on the HDR target, optionally SMAA on the tone-mapped image
  const smaa = new SMAAPass(size.x, size.y);
  smaa.enabled = aa.startsWith('smaa');
  composer.addPass(smaa);
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);
  const setAA = (mode) => {
    const samples = AA_SAMPLES[mode];
    if (samples === undefined) return;
    for (const t of [composer.renderTarget1, composer.renderTarget2]) if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    smaa.enabled = mode.startsWith('smaa');
  };
  return {
    composer, gtao, bloom, grade, renderPass, smaa, setAA,
    setCamera(cam) { renderPass.camera = cam; if (gtao) gtao.camera = cam; },
    setSize(w, h) { composer.setSize(w, h); },
  };
}
