// PBR material library. Scanned CC0 textures (Poly Haven) + GPU-baked procedural sets.
import * as THREE from 'three';
import { ProcTex, leafTexture } from './proctex.js';

const loader = new THREE.TextureLoader();
export function loadTex(url, srgb, aniso) {
  return new Promise((res, rej) => {
    loader.load(url, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      res(t);
    }, undefined, rej);
  });
}
export async function scanSet(name, aniso) {
  const base = `${import.meta.env.BASE_URL}tex/${name}`;
  const [map, normalMap, arm] = await Promise.all([
    loadTex(`${base}_diff.jpg`, true, aniso),
    loadTex(`${base}_nor.jpg`, false, aniso),
    loadTex(`${base}_arm.jpg`, false, aniso),
  ]);
  return { map, normalMap, arm };
}

export async function createMaterials(renderer, quality) {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const hi = quality === 'high';
  const S = hi ? 2048 : 1024;
  const [wood, cherry, walnut, plaster, jacq, carpetScan, leather] = await Promise.all([
    scanSet('dark_wood', aniso), scanSet('lacquered_cherry_wood', aniso), scanSet('american_walnut_veneer', aniso),
    scanSet('plastered_wall_04', aniso), scanSet('floral_jacquard', aniso), scanSet('dirty_carpet', aniso), scanSet('brown_leather', aniso),
  ]);
  const pt = new ProcTex(renderer);
  const P = {
    floor: pt.bake('floorMarble', { w: S, normalStrength: 6, seed: 3 }),
    green: pt.bake('greenMarble', { w: hi ? 1024 : 512, normalStrength: 2, seed: 7 }),
    rug: pt.bake('rug', { w: Math.round(S * 0.8), h: S, size: [10.4, 13.0], normalStrength: 5 }),
    runner: pt.bake('runner', { w: 512, h: 512, size: [2.1, 1.0], normalStrength: 4 }),
    damask: pt.bake('damask', { w: 1024, input: jacq.map, normalStrength: 3 }),
    porcelain: pt.bake('porcelain', { w: 1024, normalStrength: 1, maps: ['map'] }),
    tiffany: pt.bake('tiffany', { w: 1024, h: 512, normalStrength: 3, seed: 2 }),
    fuji: pt.bake('fuji', { w: hi ? 2048 : 1024, h: hi ? 1024 : 512, normalStrength: 2, maps: ['map', 'normalMap'] }),
    brass: pt.bake('brass', { w: 512, metal: 1, normalStrength: 1, maps: ['map', 'armMap'] }),
    stone: pt.bake('stone', { w: 512, normalStrength: 6 }),
    moss: pt.bake('moss', { w: 1024, normalStrength: 4 }),
    gravel: pt.bake('gravel', { w: 1024, normalStrength: 6 }),
  };

  const M = {};
  const std = (name, o) => { const m = new THREE.MeshStandardMaterial(o); m.name = name; M[name] = m; return m; };
  const phy = (name, o) => { const m = new THREE.MeshPhysicalMaterial(o); m.name = name; M[name] = m; return m; };

  // ---- woods (varnished, deep red-brown) ----
  const woodOpts = (set, color, cc = 0.55, ccr = 0.2, ns = 0.6) => ({
    map: set.map, normalMap: set.normalMap, normalScale: new THREE.Vector2(ns, ns),
    roughnessMap: set.arm, aoMap: set.arm, aoMapIntensity: 0.6, roughness: 0.95, metalness: 0,
    color, clearcoat: cc, clearcoatRoughness: ccr, side: THREE.DoubleSide,
  });
  phy('wood', woodOpts(wood, new THREE.Color(0.26, 0.15, 0.10)));
  phy('woodDark', woodOpts(wood, new THREE.Color(0.15, 0.085, 0.06), 0.6, 0.18));
  phy('woodPanel', woodOpts(walnut, new THREE.Color(0.40, 0.22, 0.13), 0.45, 0.25, 0.4));
  phy('woodFurniture', woodOpts(cherry, new THREE.Color(1.0, 0.72, 0.6), 0.8, 0.12));
  phy('woodRail', woodOpts(cherry, new THREE.Color(0.75, 0.5, 0.4), 0.9, 0.1));

  // ---- stone ----
  phy('floorMarble', {
    map: P.floor.map, normalMap: P.floor.normalMap, normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: P.floor.armMap, aoMap: P.floor.armMap, roughness: 1, metalness: 0,
    clearcoat: 0.0, envMapIntensity: 0.9,
  });
  phy('marbleTop', {
    map: P.floor.map, normalMap: P.floor.normalMap, normalScale: new THREE.Vector2(0.2, 0.2),
    roughnessMap: P.floor.armMap, roughness: 1, color: new THREE.Color(0.95, 0.93, 0.9), clearcoat: 0.6, clearcoatRoughness: 0.08,
  });
  phy('greenMarble', {
    map: P.green.map, normalMap: P.green.normalMap, normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: P.green.armMap, roughness: 1, clearcoat: 0.7, clearcoatRoughness: 0.06,
  });
  phy('stepMarble', {
    map: P.floor.map, normalMap: P.floor.normalMap, normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: P.floor.armMap, roughness: 1.4, color: new THREE.Color(0.93, 0.91, 0.88),
  });

  // ---- plaster ----
  std('plaster', {
    map: plaster.map, normalMap: plaster.normalMap, normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: plaster.arm, aoMap: plaster.arm, color: new THREE.Color(0.78, 0.68, 0.54), roughness: 1,
  });
  std('corridorGlow', {
    map: plaster.map, color: new THREE.Color(1.0, 0.85, 0.65), roughness: 1, emissive: new THREE.Color(1.0, 0.62, 0.32), emissiveIntensity: 0.55, emissiveMap: plaster.map,
  });
  std('ceilingPanel', {
    map: plaster.map, normalMap: plaster.normalMap, normalScale: new THREE.Vector2(0.3, 0.3),
    roughnessMap: plaster.arm, color: new THREE.Color(0.85, 0.76, 0.62), roughness: 1,
  });

  // ---- metals ----
  const brassC = new THREE.Color(0.80, 0.58, 0.28);
  std('brass', { map: P.brass.map, roughnessMap: P.brass.armMap, metalnessMap: P.brass.armMap, color: brassC, metalness: 1, roughness: 1 });
  std('brassDark', { map: P.brass.map, roughnessMap: P.brass.armMap, color: new THREE.Color(0.45, 0.31, 0.15), metalness: 1, roughness: 1.4 });
  std('gold', { map: P.brass.map, roughnessMap: P.brass.armMap, color: new THREE.Color(0.85, 0.62, 0.30), metalness: 1, roughness: 1.3 });
  std('iron', { color: new THREE.Color(0.03, 0.028, 0.025), metalness: 0.6, roughness: 0.45 });
  std('chrome', { color: new THREE.Color(0.9, 0.9, 0.9), metalness: 1, roughness: 0.12 });

  // ---- glass & emissive ----
  const warm = new THREE.Color(1.0, 0.70, 0.40);
  std('lanternGlass', { color: new THREE.Color(0.95, 0.85, 0.7), emissive: warm, emissiveIntensity: 1.35, roughness: 0.35, metalness: 0, side: THREE.DoubleSide });
  M.lanternGlass.userData.castShadow = false;
  std('globeGlass', { color: new THREE.Color(0.95, 0.9, 0.8), emissive: new THREE.Color(1.0, 0.78, 0.5), emissiveIntensity: 2.2, roughness: 0.25 });
  M.globeGlass.userData.castShadow = false;
  std('shadeFabric', { color: new THREE.Color(0.85, 0.74, 0.56), emissive: new THREE.Color(1.0, 0.66, 0.36), emissiveIntensity: 0.8, roughness: 0.9, side: THREE.DoubleSide });
  std('bulb', { color: 0xffffff, emissive: new THREE.Color(1.0, 0.8, 0.55), emissiveIntensity: 7, roughness: 0.2 });
  M.bulb.userData.castShadow = false;
  phy('glassClear', {
    color: new THREE.Color(0.9, 0.95, 0.93), metalness: 0, roughness: 0.03, transparent: true, opacity: 0.22, depthWrite: false,
    ior: 1.5, specularIntensity: 1, envMapIntensity: 1.6,
  });
  M.glassClear.userData.castShadow = false;
  phy('crystal', {
    color: new THREE.Color(1, 0.97, 0.92), metalness: 0, roughness: 0.02, transparent: true, opacity: 0.28,
    ior: 1.6, envMapIntensity: 1.4, iridescence: 0.25, iridescenceIOR: 1.6, depthWrite: false,
  });
  M.crystal.userData.castShadow = false;
  phy('windowGlass', {
    color: 0xffffff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.08, envMapIntensity: 0.6, depthWrite: false,
  });
  M.windowGlass.userData.castShadow = false;
  M.water = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.02, 0.05, 0.04), roughness: 0.03, metalness: 0, name: 'water' });

  // ---- textiles ----
  phy('rug', {
    map: P.rug.map, normalMap: P.rug.normalMap, normalScale: new THREE.Vector2(1, 1), roughness: 0.95,
    sheen: 1, sheenColor: new THREE.Color(0.55, 0.16, 0.14), sheenRoughness: 0.5, envMapIntensity: 0.6,
  });
  phy('runner', {
    map: P.runner.map, normalMap: P.runner.normalMap, roughness: 0.95, side: THREE.DoubleSide,
    sheen: 1, sheenColor: new THREE.Color(0.7, 0.2, 0.18), sheenRoughness: 0.45, envMapIntensity: 0.6,
  });
  phy('damask', {
    map: P.damask.map, normalMap: P.damask.normalMap, normalScale: new THREE.Vector2(0.7, 0.7), roughnessMap: P.damask.armMap, roughness: 1,
    sheen: 0.7, sheenColor: new THREE.Color(0.85, 0.8, 0.7), sheenRoughness: 0.5,
  });
  phy('velvetPlum', {
    color: new THREE.Color(0.18, 0.05, 0.08), normalMap: jacq.normalMap, normalScale: new THREE.Vector2(0.3, 0.3), roughness: 0.85,
    sheen: 1, sheenColor: new THREE.Color(0.6, 0.35, 0.45), sheenRoughness: 0.35,
  });
  phy('carpetPlain', {
    color: new THREE.Color(0.12, 0.012, 0.018), normalMap: carpetScan.normalMap, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.95,
    sheen: 1, sheenColor: new THREE.Color(0.6, 0.18, 0.15), sheenRoughness: 0.5, envMapIntensity: 0.5,
  });
  phy('leather', { map: leather.map, normalMap: leather.normalMap, roughnessMap: leather.arm, roughness: 0.8, color: new THREE.Color(0.55, 0.28, 0.18), clearcoat: 0.3, clearcoatRoughness: 0.4 });
  phy('linen', { color: new THREE.Color(0.85, 0.82, 0.76), roughness: 0.9, sheen: 0.5, sheenColor: new THREE.Color(1, 1, 1) });

  // ---- decorative ----
  phy('porcelain', { map: P.porcelain.map, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 });
  std('tiffany', {
    map: P.tiffany.map, normalMap: P.tiffany.normalMap, roughnessMap: P.tiffany.armMap, roughness: 1,
    emissiveMap: P.tiffany.map, emissive: new THREE.Color(1, 0.9, 0.8), emissiveIntensity: 0.9, side: THREE.DoubleSide,
  });
  std('painting', { map: P.fuji.map, normalMap: P.fuji.normalMap, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.6 });
  phy('lacquerBlack', { color: new THREE.Color(0.012, 0.010, 0.009), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  std('paper', { color: new THREE.Color(0.86, 0.83, 0.76), roughness: 0.92 });
  std('paperAged', { color: new THREE.Color(0.80, 0.72, 0.58), roughness: 0.92 });
  std('clockFace', { color: new THREE.Color(0.88, 0.85, 0.78), roughness: 0.4 });
  std('blackPaint', { color: new THREE.Color(0.02, 0.02, 0.02), roughness: 0.5 });
  std('dial', { color: new THREE.Color(0.05, 0.04, 0.03), roughness: 0.5 });

  // ---- flowers ----
  phy('lilyPetal', { color: new THREE.Color(0.95, 0.94, 0.90), roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(1, 1, 0.95), side: THREE.DoubleSide, transmission: 0, thickness: 0.002 });
  std('blossom', { color: new THREE.Color(0.92, 0.66, 0.72), roughness: 0.7, side: THREE.DoubleSide });
  std('stem', { color: new THREE.Color(0.12, 0.25, 0.06), roughness: 0.6 });
  std('leafGreen', { color: new THREE.Color(0.06, 0.20, 0.04), roughness: 0.5, side: THREE.DoubleSide });
  std('twig', { color: new THREE.Color(0.12, 0.07, 0.05), roughness: 0.85 });
  std('stamen', { color: new THREE.Color(0.6, 0.25, 0.05), roughness: 0.8 });

  // ---- garden ----
  std('stone', { map: P.stone.map, normalMap: P.stone.normalMap, roughness: 0.9 });
  std('moss', { map: P.moss.map, normalMap: P.moss.normalMap, roughness: 0.95 });
  std('gravel', { map: P.gravel.map, normalMap: P.gravel.normalMap, roughness: 0.95 });
  std('bark', { map: wood.map, normalMap: wood.normalMap, normalScale: new THREE.Vector2(2, 2), color: new THREE.Color(0.25, 0.2, 0.17), roughness: 0.95 });
  const mkLeaf = (name, tex) => {
    const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75, name });
    m.userData.depth = new THREE.MeshDepthMaterial({ map: tex, alphaTest: 0.5, depthPacking: THREE.RGBADepthPacking });
    M[name] = m;
  };
  mkLeaf('mapleLeaf', leafTexture('maple'));
  mkLeaf('pineTuft', leafTexture('pine'));
  mkLeaf('shrubLeaf', leafTexture('shrub'));
  std('roofTile', { color: new THREE.Color(0.06, 0.065, 0.07), roughness: 0.55, metalness: 0.2 });
  std('shoji', { color: new THREE.Color(0.9, 0.86, 0.76), roughness: 0.9, emissive: new THREE.Color(0.9, 0.7, 0.45), emissiveIntensity: 0.15 });

  return { M, P, scans: { wood, cherry, walnut, plaster, jacq, carpetScan, leather } };
}
