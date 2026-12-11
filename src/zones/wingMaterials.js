// Materials of the guest wing (corridor & rooms), loaded once when the wing is first needed.
// Photo-scanned CC0 sets (Poly Haven) for walls, linen, towels, tiles and parquet; the corridor
// carpet is baked procedurally (same generator as the lobby stair runner, re-proportioned).
import * as THREE from 'three';
import { scanSet } from '../materials.js';
import { ProcTex } from '../proctex.js';

let cache = null;

export function wingMaterials(renderer, M, quality) {
  if (cache) return cache;
  cache = build(renderer, M, quality);
  return cache;
}

function rep(set, u, v = u) { for (const t of Object.values(set)) if (t && t.isTexture) t.repeat.set(u, v); return set; }
function cloneSet(set) { const o = {}; for (const [k, t] of Object.entries(set)) o[k] = t.clone(); return o; }

async function build(renderer, M, quality) {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const hi = quality === 'high';
  const [paint, linen, towel, velvet, marbleT, whiteT, parquet] = await Promise.all([
    scanSet('painted_plaster_wall', aniso), scanSet('rough_linen', aniso), scanSet('waffle_pique_cotton', aniso),
    scanSet('velour_velvet', aniso), scanSet('marble_tiles', aniso),
    scanSet('long_white_tiles', aniso), scanSet('herringbone_parquet', aniso),
  ]);
  const pt = new ProcTex(renderer);
  const corr = pt.bake('runner', { w: hi ? 1024 : 512, h: hi ? 512 : 256, size: [2.4, 1.0], normalStrength: 4 });
  for (const t of Object.values(corr)) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; }
  const W = {};
  const std = (name, o) => { W[name] = new THREE.MeshStandardMaterial({ name, ...o }); return W[name]; };
  const phy = (name, o) => { W[name] = new THREE.MeshPhysicalMaterial({ name, ...o }); return W[name]; };
  // walls: painted plaster, warm ivory; roughness from the scan (eggshell paint)
  // albedo from colour only (the scan's stains read as dirt at room scale); the scan gives relief & sheen
  std('paint', { normalMap: paint.normalMap, normalScale: new THREE.Vector2(0.45, 0.45), roughnessMap: paint.arm, color: new THREE.Color(0.8, 0.7, 0.54), roughness: 0.95 });
  std('paintCeiling', { normalMap: paint.normalMap, normalScale: new THREE.Vector2(0.25, 0.25), color: new THREE.Color(0.86, 0.82, 0.74), roughness: 0.95 });
  // corridor carpet (wall to wall, border along both walls; 1 uv = 2.4 x 1.0 m)
  std('corridorCarpet', { map: corr.map, normalMap: corr.normalMap, roughnessMap: corr.armMap, roughness: 1, color: new THREE.Color(1.15, 1.05, 1.05) });
  // guest-room carpet: low pile, muted rose-beige (linen scan as pile structure)
  const lc = cloneSet(linen); rep(lc, 5, 5);
  for (const t of Object.values(lc)) t.needsUpdate = true;
  std('roomCarpet', { map: lc.map, normalMap: lc.normalMap, normalScale: new THREE.Vector2(1.4, 1.4), roughnessMap: lc.arm, color: new THREE.Color(0.52, 0.36, 0.26), roughness: 1 });
  // bed linen & towels
  phy('linen', { map: linen.map, normalMap: linen.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), roughnessMap: linen.arm, color: new THREE.Color(1.0, 0.99, 0.96), roughness: 1, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(1, 1, 1) });
  phy('duvet', { map: linen.map, normalMap: linen.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughnessMap: linen.arm, color: new THREE.Color(1.0, 0.985, 0.95), roughness: 1, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new THREE.Color(1, 1, 1) });
  phy('towel', { map: towel.map, normalMap: towel.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughnessMap: towel.arm, color: new THREE.Color(1.0, 0.99, 0.97), roughness: 1, sheen: 0.6, sheenRoughness: 0.8, sheenColor: new THREE.Color(1, 1, 1) });
  // upholstery & drapes
  phy('velvet', { map: velvet.map, normalMap: velvet.normalMap, roughnessMap: velvet.arm, color: new THREE.Color(0.28, 0.065, 0.055), roughness: 1, sheen: 1, sheenRoughness: 0.45, sheenColor: new THREE.Color(0.45, 0.2, 0.16) });
  phy('drape', { map: linen.map, normalMap: velvet.normalMap, roughnessMap: velvet.arm, color: new THREE.Color(0.72, 0.55, 0.3), roughness: 1, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new THREE.Color(1.0, 0.9, 0.7), side: THREE.DoubleSide });
  const lace = laceTexture();
  lace.anisotropy = aniso;
  std('lace', { alphaMap: lace, color: new THREE.Color(1.0, 0.98, 0.94), transparent: true, opacity: 1.0, roughness: 0.9, side: THREE.DoubleSide, depthWrite: false });
  W.lace.userData.castShadow = false;
  // bathroom
  phy('tileWall', { map: whiteT.map, normalMap: whiteT.normalMap, roughnessMap: whiteT.arm, color: new THREE.Color(0.95, 0.94, 0.9), roughness: 0.8, clearcoat: 0.6, clearcoatRoughness: 0.12 });
  const ft = cloneSet(whiteT); for (const t of Object.values(ft)) { t.repeat.set(2, 2); t.needsUpdate = true; }
  phy('tileFloor', { map: ft.map, normalMap: ft.normalMap, roughnessMap: ft.arm, roughness: 1, color: new THREE.Color(0.62, 0.72, 0.7), clearcoat: 0.3, clearcoatRoughness: 0.2 });
  void marbleT;
  phy('porcelain', { color: new THREE.Color(0.94, 0.93, 0.9), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.04 });
  phy('curtainVinyl', { color: new THREE.Color(0.93, 0.93, 0.9), roughness: 0.45, transmission: 0, sheen: 0.2, side: THREE.DoubleSide });
  std('mirror', { color: new THREE.Color(0.92, 0.92, 0.9), metalness: 1, roughness: 0.025 });
  // entry hall parquet
  std('parquet', { map: parquet.map, normalMap: parquet.normalMap, roughnessMap: parquet.arm, color: new THREE.Color(0.8, 0.62, 0.5), roughness: 1 });
  phy('screen', { color: new THREE.Color(0.01, 0.012, 0.014), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02 });
  std('bakelite', { color: new THREE.Color(0.02, 0.018, 0.016), roughness: 0.22 });
  std('exitSign', { color: new THREE.Color(0.05, 0.35, 0.12), emissive: new THREE.Color(0.1, 0.9, 0.35), emissiveIntensity: 1.4, roughness: 0.4 });
  std('redPaint', { color: new THREE.Color(0.42, 0.02, 0.015), roughness: 0.38, metalness: 0.1 });
  std('grille', { color: new THREE.Color(0.86, 0.84, 0.8), roughness: 0.5, metalness: 0.3 });
  std('paperLight', { color: new THREE.Color(0.95, 0.9, 0.8), emissive: new THREE.Color(1.0, 0.75, 0.48), emissiveIntensity: 1.1, roughness: 0.9, side: THREE.DoubleSide });
  W.paperLight.userData.castShadow = false;
  for (const m of Object.values(W)) m.userData.zoneOwned = false; // shared by all wing zones
  return W;
}

/** machine-lace curtain: repeating floral net with a scalloped hem (alpha) */
function laceTexture() {
  // sheer voile ground (continuous, ~40 % opaque) with a fine net and small woven sprigs
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = 'rgb(105,105,105)'; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
  for (let y = 0; y < 512; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  for (let x = 0; x < 512; x += 4) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
  g.fillStyle = 'rgba(235,235,235,0.9)';
  for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) {
    const cx = 64 + i * 128 + (k % 2 ? 64 : 0), cy = 64 + k * 128;
    for (let p = 0; p < 6; p++) { const a = p / 6 * Math.PI * 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 7, 3, a, 0, Math.PI * 2); g.fill(); }
    g.beginPath(); g.arc(cx, cy, 3.5, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
