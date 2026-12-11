// Physical sky (Preetham model with procedural clouds, three/addons Sky) driven by TimeOfDay, plus a
// sky-only PMREM used for outdoor lighting, sea reflections and the haze colour.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

export class SkyDome {
  constructor(renderer) {
    this.renderer = renderer;
    this.sky = new Sky();
    this.sky.scale.setScalar(40000);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    const u = this.sky.material.uniforms;
    u.uSkyScale = { value: 1.0 };
    this.sky.material.onBeforeCompile = (sh) => {
      sh.uniforms.uSkyScale = u.uSkyScale;
      sh.fragmentShader = sh.fragmentShader
        .replace('uniform float time;', 'uniform float time;\nuniform float uSkyScale;')
        // below the horizon (only ever seen by reflections & the env map): a darkened mirror of the
        // low sky, standing in for the sea surface instead of Preetham's black lower hemisphere
        .replace('vec3 direction = normalize( vWorldPosition - cameraPosition );', `vec3 direction = normalize( vWorldPosition - cameraPosition );
          float belowHz = step( direction.y, 0.0 );
          direction.y = mix( direction.y, max( -direction.y * 0.25, 0.004 ), belowHz );`)
        .replace('gl_FragColor = vec4( texColor, 1.0 );', 'texColor *= mix( 1.0, 0.22, belowHz );\n// the solar disc is clamped: its true radiance only feeds the bloom veil; the sun light itself is the DirectionalLight\ntexColor = min( texColor, vec3( 16.0 ) );\ngl_FragColor = vec4( texColor, 1.0 );')
        .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * uSkyScale, 1.0 );');
      if (!sh.fragmentShader.includes('belowHz')) console.warn('sky patch failed');
    };
    // the sky dome follows the camera so it is never clipped
    this.sky.onBeforeRender = (r, s, cam) => { this.sky.position.copy(cam.position); this.sky.updateMatrixWorld(); };
    this.envRT = null;
  }

  apply(tod) {
    const p = tod.p, u = this.sky.material.uniforms;
    u.turbidity.value = p.turbidity;
    u.rayleigh.value = p.rayleigh;
    u.mieCoefficient.value = p.mie;
    u.mieDirectionalG.value = p.mieG;
    u.cloudCoverage.value = p.clouds;
    u.cloudDensity.value = 0.55;
    u.cloudElevation.value = 0.55;
    u.cloudScale.value = 0.00018;
    u.sunPosition.value.copy(tod.sunDir);
    u.uSkyScale.value = this.scale * p.skyScale;
  }

  /** Sky-only environment (PMREM). */
  bakeEnv(size = 256) {
    const scene = new THREE.Scene();
    const s = this.sky.clone();
    s.material = this.sky.material;
    s.onBeforeRender = () => {};
    s.position.set(0, 0, 0);
    s.scale.setScalar(1000);
    scene.add(s);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const rt = pmrem.fromScene(scene, 0, 0.1, 2000, { size });
    pmrem.dispose();
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    return rt.texture;
  }
}
