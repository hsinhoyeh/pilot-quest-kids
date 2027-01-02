// ground-material.js — the terrain's material: smooth Lambert shading with the painted ground
// map (map look design, decision 2 and component 6). View code; may import three.
// The map is one RGBA8 DataTexture over the whole 24 km world, uploaded as painted (row 0 is the
// south edge, flipY off), mipmapped, trilinear, clamp-to-edge, sRGB, with the tier's anisotropy
// capped by the device. The tier swap changes the texture, never the material.
// The high tier also keeps the tiling detail texture (paintDetail), and the shader blends it in
// (map look G5, #237): two scales (one tile per 48 m and one per 336 m, rotated) picked by the map's
// alpha (the forest weight: 0 the field pattern, 1 the canopy pattern), multiplied into the colour
// as 1 + 0.35 (d - 0.5) within 450 m of the camera, fading out from 120 m. The detail's
// coordinates are relative to an origin snapped to 1680 m around the camera (a whole number of both
// tiles, so the snap never shows) and stay small on a tablet GPU far from the world origin.
// Sea texels (below the waterline) get no detail. The low tier switches it off by one uniform.

import * as THREE from 'three';
import { WATER_LEVEL } from '../world/terrain.js';
import { TIERS } from './quality.js';

/** @typedef {import('../../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../../types/contracts.js').Tier} Tier */

/** Texels per side of the tiling detail texture (design, decision 2: 256² RGBA). */
export const DETAIL_SIZE = 256;

/** The detail's fine scale: metres per tile. */
const FINE = 48;
/** The coarse scale: 7 fine tiles per tile. */
const COARSE = 7 * FINE;
/**
 * The detail origin snaps to this many metres: 5 coarse tiles, a whole number of fine tiles (35),
 * and the coarse sampling is rotated by the integer matrix (3 -4; 4 3) / 5, so moving the origin by
 * one snap step moves both sets of texture coordinates by whole tiles.
 */
const SNAP = 5 * COARSE;
/** The blend fades out between these view distances (metres). */
const FADE_NEAR = 120;
const FADE_FAR = 450;

/**
 * What the ground shows, as the test hook reports it (TestSnapshot.ground).
 * @typedef {{ mapSize: number; detail: boolean; anisotropy: number }} GroundInfo
 */

/**
 * @typedef {object} GroundMaterial
 * @property {THREE.MeshLambertMaterial} material the terrain's material; the same object in every tier
 * @property {() => THREE.DataTexture | null} detail the detail texture (high tier), null in the low tier
 * @property {(image: GroundImage, tier: Tier) => void} setTier shows `image` (the tier's map) with the tier's detail and anisotropy, disposing the textures it replaces; nothing changes for the tier already shown
 * @property {(eye: THREE.Vector3) => void} update moves the detail origin to the snap cell around the camera (drawn coordinates)
 * @property {() => GroundInfo} info
 */

/**
 * A mipmapped, trilinear RGBA8 texture of `data`, uploaded as is (flipY off).
 * @param {Uint8Array<ArrayBuffer>} data size² × 4 bytes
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
 * @param {Uint8Array<ArrayBuffer>} detail the DETAIL_SIZE² RGBA detail texture (paintDetail), kept for the high tier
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
  const uniforms = { uDetail: { value: /** @type {THREE.Texture | null} */ (null) }, uDetailOn: { value: 0 }, uDetailOrigin: { value: new THREE.Vector2() } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uDetailOrigin;\nvarying vec2 vDetailXZ;\nvarying float vDetailY;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 detailWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDetailXZ = detailWorld.xz - uDetailOrigin;
        vDetailY = detailWorld.y;
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetail;\nuniform float uDetailOn;\nvarying vec2 vDetailXZ;\nvarying float vDetailY;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (uDetailOn > 0.5) {
        float fade = 1.0 - smoothstep(${FADE_NEAR.toFixed(1)}, ${FADE_FAR.toFixed(1)}, length(vViewPosition));
        fade *= smoothstep(${WATER_LEVEL.toFixed(1)}, ${(WATER_LEVEL + 2).toFixed(1)}, vDetailY);
        if (fade > 0.0) {
          float canopy = sampledDiffuseColor.a;
          vec2 fine = vDetailXZ / ${FINE.toFixed(1)};
          vec2 coarse = vec2(3.0 * vDetailXZ.x - 4.0 * vDetailXZ.y, 4.0 * vDetailXZ.x + 3.0 * vDetailXZ.y) / (5.0 * ${COARSE.toFixed(1)});
          vec4 a = texture2D(uDetail, fine);
          vec4 b = texture2D(uDetail, coarse);
          float d = 0.5 * (mix(a.r, a.g, canopy) + mix(b.r, b.g, canopy));
          diffuseColor.rgb *= 1.0 + 0.35 * (d - 0.5) * fade;
        }
      }`);
  };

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
    uniforms.uDetail.value = detailTex;
    uniforms.uDetailOn.value = detailTex ? 1 : 0;
    mapSize = img.size;
    shown = t;
  };
  setTier(image, tier);
  return {
    material,
    detail: () => detailTex,
    setTier,
    update(eye) {
      uniforms.uDetailOrigin.value.set(Math.round(eye.x / SNAP) * SNAP, Math.round(eye.z / SNAP) * SNAP);
    },
    info: () => ({ mapSize, detail: detailTex !== null, anisotropy }),
  };
}
