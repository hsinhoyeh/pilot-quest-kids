// water.js — the sea surface (#69, ship slice 3). View code; may import three.
// One flat plane at WATER_LEVEL (-1 m) over the world and the open sea around it, so the drawn
// waterline is where the terrain mesh dips under -1 m. `isWater` uses the same level on
// heightAt; the mesh follows heightAt more finely at the coast (terrain-mesh.js), and
// test/view-harbor.test.js pins how closely the two agree: the drawn waterline within 25 m of
// the isWater shore along the west coast (z -9000..-2000), and every sea sample reachable from
// the harbor spawn drawn under the water, except within 25 m of the shore, where the ground may
// break the surface by at most 1.5 m. The plane costs two triangles in either tier.
// High tier: moving wave crests, a few lines added to the Lambert shader (it keeps three's
// lighting and fog, so the shared sun and day cycle light the water like the ground). Low
// tier: a flat tinted plane with the stock material.
// Sim axes x east, y up, z north are drawn as three.js (x, y, -z), as in scene.js.

import * as THREE from 'three';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** The water's tint: a touch greener than the sea floor so the shallows read as water. */
export const WATER_COLOR = 0x2f86c8;
/**
 * The wave pattern repeats every TILE metres in x and z (both wave vectors are whole multiples
 * of 2π / TILE), so the shader can work relative to a camera-following origin snapped to TILE
 * without a seam: small numbers keep the phase precise on a tablet GPU far from the origin.
 */
const TILE = 160;

/**
 * @typedef {object} Water
 * @property {THREE.Mesh} object the plane, named 'water'
 * @property {(waves: boolean) => void} setWaves high tier on, low tier off (TIERS[tier].waves)
 * @property {(seconds: number, eye: THREE.Vector3) => void} update the wave clock and the camera
 */

/**
 * @param {WorldQuery} world
 * @returns {Water}
 */
export function buildWater(world) {
  const size = world.halfSize * 8; // out past the fog, like the old open-sea strips
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, WATER_LEVEL, 0);
  const flat = new THREE.MeshLambertMaterial({ color: WATER_COLOR });
  flat.userData['waves'] = false;
  const wavy = new THREE.MeshLambertMaterial({ color: WATER_COLOR });
  wavy.userData['waves'] = true;
  const uniforms = { uTime: { value: 0 }, uOrigin: { value: new THREE.Vector2() } };
  wavy.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uOrigin;\nvarying vec2 vWaterXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterXZ = (modelMatrix * vec4(transformed, 1.0)).xz - uOrigin;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWaterXZ;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float k = 6.2831853 / ${TILE.toFixed(1)};
        float bend = 0.9 * sin(k * dot(vWaterXZ, vec2(-1.0, 3.0)) + uTime * 0.6);
        float a = sin(k * dot(vWaterXZ, vec2(4.0, 1.0)) + uTime * 1.3 + bend);
        float b = sin(k * dot(vWaterXZ, vec2(-2.0, 5.0)) + uTime * 1.7);
        float crest = smoothstep(0.7, 1.0, a) * (0.6 + 0.4 * b);
        float near = 1.0 - smoothstep(300.0, 2500.0, length(vViewPosition));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.93, 1.0), 0.45 * crest * near);
      }`);
  };
  const mesh = new THREE.Mesh(geo, wavy);
  mesh.name = 'water';
  return {
    object: mesh,
    setWaves(waves) {
      mesh.material = waves ? wavy : flat;
    },
    update(seconds, eye) {
      uniforms.uTime.value = seconds;
      uniforms.uOrigin.value.set(Math.round(eye.x / TILE) * TILE, Math.round(eye.z / TILE) * TILE);
    },
  };
}
