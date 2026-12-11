// Time of day: one object drives the sun light, the sky model and the haze so that every window
// sees the same outdoor world. Only 'afternoon' is tuned; the others are wired for later phases.
import * as THREE from 'three';

const dir = (azDeg, elDeg) => {
  // azimuth measured from north (-z) towards east (+x); the sea lies to the west (az 270)
  const az = THREE.MathUtils.degToRad(azDeg), el = THREE.MathUtils.degToRad(elDeg);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
};

export const PRESETS = {
  // clear late-October afternoon (≈15:30): low sun over the bay, west-south-west
  afternoon: { sun: dir(250.2, 19.2), sunColor: new THREE.Color(1.0, 0.78, 0.55), sunIntensity: 9.5, turbidity: 2.8, rayleigh: 1.7, mie: 0.0032, mieG: 0.76, clouds: 0.22, skyScale: 1.0, tuned: true },
  morning: { sun: dir(115, 14), sunColor: new THREE.Color(1.0, 0.82, 0.62), sunIntensity: 7.5, turbidity: 2.6, rayleigh: 1.4, mie: 0.004, mieG: 0.8, clouds: 0.18, skyScale: 1.0 },
  dusk: { sun: dir(262, 2.5), sunColor: new THREE.Color(1.0, 0.5, 0.22), sunIntensity: 3.2, turbidity: 5, rayleigh: 2.6, mie: 0.006, mieG: 0.86, clouds: 0.3, skyScale: 1.0 },
  night: { sun: dir(262, -14), sunColor: new THREE.Color(0.5, 0.6, 0.9), sunIntensity: 0.0, turbidity: 2, rayleigh: 0.6, mie: 0.002, mieG: 0.7, clouds: 0.1, skyScale: 0.02 },
};

export class TimeOfDay {
  constructor(name = 'afternoon') {
    this.listeners = [];
    this.set(name);
  }
  set(name) {
    this.name = name;
    this.p = PRESETS[name];
    this.sunDir = this.p.sun.clone();
    for (const f of this.listeners) f(this);
  }
  onChange(f) { this.listeners.push(f); f(this); }
}
