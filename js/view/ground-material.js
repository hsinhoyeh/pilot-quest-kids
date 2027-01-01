// ground-material.js — the terrain's material: smooth Lambert shading with the painted ground
// map (map look design, decision 2 and component 6). View code; may import three.
// The map is one RGBA8 DataTexture over the whole 24 km world, uploaded as painted (row 0 is the
// south edge, flipY off), mipmapped, trilinear, clamp-to-edge, sRGB, with the tier's anisotropy
// capped by the device. The tier swap changes the texture, never the material.
// The high tier also keeps the tiling detail texture (paintDetail) beside the material;
// #237 (map look G5) blends it into the ground shader. Until then nothing samples it, so three
// never uploads it.

import * as THREE from 'three';
import { TIERS } from './quality.js';

/** @typedef {import('../../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../../types/contracts.js').Tier} Tier */

/** Texels per side of the tiling detail texture (design, decision 2: 256² RGBA). */
export const DETAIL_SIZE = 256;

/**
 * What the ground shows, as the test hook reports it (TestSnapshot.ground).
 * @typedef {{ mapSize: number; detail: boolean; anisotropy: number }} GroundInfo
 */

/**
 * @typedef {object} GroundMaterial
 * @property {THREE.MeshLambertMaterial} material the terrain's material; the same object in every tier
 * @property {() => THREE.DataTexture | null} detail the detail texture (high tier), null in the low tier
 * @property {(image: GroundImage, tier: Tier) => void} setTier shows `image` (the tier's map) with the tier's detail and anisotropy, disposing the textures it replaces; nothing changes for the tier already shown
 * @property {() => GroundInfo} info
 */

/**
 * A mipmapped, trilinear RGBA8 texture of `data`, uploaded as is (flipY off).
 * @param {Uint8Array} data size² × 4 bytes
 * @param {number} size texels per side
 * @param {number} anisotropy
 * @param {THREE.Wrapping} wrap
 * @returns {THREE.DataTexture}
 */
function texture(data, size, anisotropy, wrap) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.anisotropy = anisotropy;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The textured ground material for `tier`.
 * @param {GroundImage} image the tier's map: TIERS[tier].groundMap texels per side
 * @param {Uint8Array} detail the DETAIL_SIZE² RGBA detail texture (paintDetail), kept for the high tier
 * @param {Tier} tier
 * @param {number} [maxAnisotropy] the device's maximum (renderer.capabilities.getMaxAnisotropy()); no cap when left out
 * @returns {GroundMaterial}
 */
export function buildGroundMaterial(image, detail, tier, maxAnisotropy = Infinity) {
  const material = new THREE.MeshLambertMaterial();
  /** @type {Tier | null} */
  let shown = null;
  /** @type {THREE.DataTexture | null} */
  let detailTex = null;
  let anisotropy = 1;
  let mapSize = 0;

  /** @type {GroundMaterial['setTier']} */
  const setTier = (img, t) => {
    if (t === shown) return;
    const cfg = TIERS[t];
    if (img.size !== cfg.groundMap) throw new Error(`ground material: the ${t} tier's map is ${cfg.groundMap}² texels, got ${img.size}²`);
    anisotropy = Math.max(1, Math.min(cfg.anisotropy, maxAnisotropy));
    const map = texture(img.data, img.size, anisotropy, THREE.ClampToEdgeWrapping);
    map.colorSpace = THREE.SRGBColorSpace;
    material.map?.dispose();
    material.map = map;
    detailTex?.dispose();
    detailTex = cfg.groundDetail ? texture(detail, DETAIL_SIZE, anisotropy, THREE.RepeatWrapping) : null;
    mapSize = img.size;
    shown = t;
  };
  setTier(image, tier);
  return {
    material,
    detail: () => detailTex,
    setTier,
    info: () => ({ mapSize, detail: detailTex !== null, anisotropy }),
  };
}
