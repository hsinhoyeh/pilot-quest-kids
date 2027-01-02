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
// #55 (the P1 seam): the landmark photo patches, one DataArrayTexture of 8 layers of 256² (one per
// PATCH_SLOTS slot, row 0 south), blended over the painted map before the detail: the shader finds
// the nearest slot (the larger of the two offsets), weighs it as patchWeight does (1 inside, a
// 150 m smoothstep fade to the slot's edge, 0 outside; js/world/ground-patches.js) times the
// slot's on flag, and mixes the patch in; nothing below the waterline, so the coast keeps the
// map's colour. #351: the weight is also multiplied by the patch's alpha, its water mask (0 where
// the photo shows water, 255 photo land; tools/water-mask.mjs), so only the photo's land shows
// over the game's land and the painted ground shows through the photo's water; the layers' colour
// comes premultiplied by that alpha (js/view/patch-cache.js) and is divided back out before the
// mix. Both tiers draw the patches. The low tier uploads each layer at 128² (the 2 x 2 box
// average, downsample2x, of all four channels, the mask included: the 256² layer's first mip, as its
// map is the high map's first mip); the 256² layers are kept, so the swap back to high uploads them
// again.
// The vertex shader marks vertices within PATCH_NEAR of a switched-on slot; everywhere else the
// fragment shader skips the slot loop and the patch fetch.

import * as THREE from 'three';
import { PATCH_SLOTS } from '../world/ground-layout.js';
import { PATCH_FADE, PATCH_TEXELS } from '../world/ground-patches.js';
import { WATER_LEVEL } from '../world/terrain.js';
import { downsample2x } from './ground-paint.js';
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
/**
 * Metres round a patch slot within which a vertex is marked as near it (#55, B5): the fragment
 * shader does the patch work only where the interpolated mark is above 0. At least the diagonal of
 * the largest terrain triangle's cell (24 km / 128 x sqrt 2 = 265 m), so every triangle that
 * reaches into a slot has all three corners marked and draws exactly as without the gate.
 */
export const PATCH_NEAR = 300;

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
 * @property {(layers: readonly (Uint8Array<ArrayBuffer> | null)[]) => void} setPatches draws the patch layers (one per PATCH_SLOTS slot, 256² RGBA, row 0 south, alpha the water mask and the colour premultiplied by it as decodePatch gives them; null: no patch there), disposing the patch texture it replaces
 * @property {() => number} patches how many patch slots draw a patch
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
  /** @type {THREE.DataArrayTexture | null} */
  let patchTex = null;
  /** @type {readonly (Uint8Array<ArrayBuffer> | null)[]} the 256² layers as given, one per slot */
  let patchLayers = [];
  const uniforms = {
    uDetail: { value: /** @type {THREE.Texture | null} */ (null) }, uDetailOn: { value: 0 }, uDetailOrigin: { value: new THREE.Vector2() },
    uPatches: { value: /** @type {THREE.DataArrayTexture | null} */ (null) },
    uPatchOn: { value: new Float32Array(PATCH_SLOTS.length) },
    uPatchSlot: { value: PATCH_SLOTS.map((s) => new THREE.Vector3(s.x, s.z, s.halfSize)) }, // x, z north, half-size
  };
  const slots = PATCH_SLOTS.length;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform vec2 uDetailOrigin;
varying vec2 vDetailXZ;
varying float vDetailY;
varying vec2 vPatchXZ;
uniform float uPatchOn[${slots}];
uniform vec3 uPatchSlot[${slots}];
varying float vPatchNear;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 detailWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDetailXZ = detailWorld.xz - uDetailOrigin;
        vDetailY = detailWorld.y;
        vPatchXZ = vec2(detailWorld.x, -detailWorld.z); // drawn z is south: back to x east, z north
        vPatchNear = 0.0;
        for (int i = 0; i < ${slots}; i++) {
          vec3 s = uPatchSlot[i];
          vec2 d = vPatchXZ - s.xy;
          if (uPatchOn[i] > 0.5 && max(abs(d.x), abs(d.y)) <= s.z + ${PATCH_NEAR.toFixed(1)}) vPatchNear = 1.0;
        }
      }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uDetail;
uniform float uDetailOn;
varying vec2 vDetailXZ;
varying float vDetailY;
uniform sampler2DArray uPatches;
uniform float uPatchOn[${slots}];
uniform vec3 uPatchSlot[${slots}];
varying vec2 vPatchXZ;
varying float vPatchNear;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      if (vPatchNear > 0.0) {
        // Only triangles with a corner within PATCH_NEAR of a switched-on slot get here; the rest
        // of the ground skips the loop and the fetch (their patch weight is 0 everywhere).
        // The nearest slot, by the larger of the two offsets; slots never touch, so the texture
        // coordinates only jump where every weight is 0.
        float patchD = 1e20;
        float patchW = 0.0;
        vec2 patchUv = vec2(0.5);
        float patchLayer = 0.0;
        for (int i = 0; i < ${slots}; i++) {
          vec3 s = uPatchSlot[i];
          vec2 d = vPatchXZ - s.xy;
          float m = max(abs(d.x), abs(d.y));
          if (m < patchD) {
            patchD = m;
            patchW = uPatchOn[i] * (1.0 - smoothstep(s.z - ${PATCH_FADE.toFixed(1)}, s.z, m));
            patchUv = clamp((d + s.z) / (2.0 * s.z), 0.0, 1.0);
            patchLayer = float(i);
          }
        }
        patchW *= smoothstep(${WATER_LEVEL.toFixed(1)}, ${(WATER_LEVEL + 2).toFixed(1)}, vDetailY);
        vec4 patchColor = texture(uPatches, vec3(patchUv, patchLayer));
        // #351: alpha is the photo's land share (0 where the photo shows water), so the painted
        // ground shows through photo water; the colour is stored premultiplied by it.
        patchW *= patchColor.a;
        patchColor.rgb /= max(patchColor.a, ${(1 / 255).toFixed(6)});
        diffuseColor.rgb = mix(diffuseColor.rgb, patchColor.rgb, patchW);
      }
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

  /**
   * (Re)builds the patch texture from patchLayers at the shown tier's size: 256² in the high tier,
   * halved with the map (downsample2x) in the low tier. Disposes the texture it replaces.
   */
  const uploadPatches = () => {
    patchTex?.dispose();
    patchTex = null;
    if (patchLayers.some((l) => l) && shown) {
      const n = (PATCH_TEXELS * TIERS[shown].groundMap) / TIERS.high.groundMap;
      const bytes = n * n * 4;
      const data = new Uint8Array(bytes * slots);
      for (const [i, l] of patchLayers.entries()) {
        if (!l) continue;
        data.set(n === PATCH_TEXELS ? l : downsample2x({ size: PATCH_TEXELS, metresPerTexel: 1, data: l }).data, i * bytes);
      }
      const tex = new THREE.DataArrayTexture(data, n, n, slots);
      tex.format = THREE.RGBAFormat;
      tex.type = THREE.UnsignedByteType;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = anisotropy;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = false;
      tex.needsUpdate = true;
      patchTex = tex;
    }
    uniforms.uPatches.value = patchTex;
    for (let i = 0; i < slots; i++) uniforms.uPatchOn.value[i] = patchLayers[i] ? 1 : 0;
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
    uploadPatches();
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
    setPatches(layers) {
      if (layers.length !== slots) throw new Error(`ground material: ${slots} patch layers expected (one per slot), got ${layers.length}`);
      const bytes = PATCH_TEXELS * PATCH_TEXELS * 4;
      for (const [i, l] of layers.entries()) {
        if (l && l.length !== bytes) throw new Error(`ground material: patch layer ${i} has ${l.length} bytes, expected ${bytes} (256² RGBA)`);
      }
      patchLayers = [...layers];
      uploadPatches();
    },
    patches: () => uniforms.uPatchOn.value.reduce((n, on) => n + (on > 0 ? 1 : 0), 0),
  };
}
