// water.js — the sea surface (#69, ship slice 3). View code; may import three.
// One flat plane at WATER_LEVEL (-1 m) over the world and the open sea around it, so the drawn
// waterline is where the terrain mesh dips under -1 m. `isWater` uses the same level on
// heightAt; the mesh follows heightAt more finely at the coast (terrain-mesh.js), and
// test/view-harbor.test.js pins how closely the two agree: the drawn waterline within 25 m of
// the isWater shore along the west coast (z -9000..-2000), and every sea sample reachable from
// the harbor spawn drawn under the water, except within 25 m of the shore, where the ground may
// break the surface by at most 1.5 m. The plane costs two triangles in either tier.
// Map look G4 (#236, design decision 4): the water draws the terrain's own ground map (the same
// texture object, untinted, through UVs from the terrain's formula), so the painted sea gives
// the water its colour: turquoise shallows to deep blue, and deep sea out to the horizon by
// clamp-to-edge. Where the seabed is so close under the surface that the depth buffer cannot
// tell the two apart, both draw the same painted colour, so a pixel either surface wins looks alike.
// High tier: moving wave crests, a few lines added to the Lambert shader (it keeps three's
// lighting and fog, so the shared sun and day cycle light the water like the ground); the
// crests fade out in the shallows (the map's alpha on sea texels), so they do not mark the
// band where seabed and water meet. Low tier: the stock material with the same map.
// Sim axes x east, y up, z north are drawn as three.js (x, y, -z), as in scene.js.

import * as THREE from 'three';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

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
 * @property {(map: THREE.Texture) => void} setMap draws `map` (the terrain's ground map) in both tiers' materials
 */

/**
 * @param {WorldQuery} world
 * @param {THREE.Texture} map the terrain's ground map (ground-material.js); setMap follows a tier swap
 * @returns {Water}
 */
export function buildWater(world, map) {
  const size = world.halfSize * 8; // out past the fog, like the old open-sea strips
  const geo = new THREE.PlaneGeometry(size, size);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, WATER_LEVEL, 0);
  // The terrain's UVs (terrain-mesh.js): u = (x + H) / 2H, v = (H - z3) / 2H. The plane is four
  // times the world across, so its UVs run from -1.5 to 2.5 and clamp-to-edge carries the map's
  // deep-sea border out to the plane's edge.
  const H = world.halfSize;
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + H) / (2 * H), (H - pos.getZ(i)) / (2 * H));
  uv.needsUpdate = true;
  // White, like the terrain's material: the map alone gives the colour, so seabed and water agree.
  const flat = new THREE.MeshLambertMaterial({ map });
  flat.userData['waves'] = false;
  const wavy = new THREE.MeshLambertMaterial({ map });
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
        // The map's alpha on sea texels is the shallowness: 1 at the waterline, 0 from 10 m deep.
        float shallow = texture2D( map, vMapUv ).a;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.93, 1.0), 0.45 * crest * near * ( 1.0 - shallow ));
      }`);
  };
  const mesh = new THREE.Mesh(geo, wavy);
  mesh.name = 'water';
  return {
    object: mesh,
    setWaves(waves) {
      mesh.material = waves ? wavy : flat;
    },
    setMap(next) {
      flat.map = next;
      wavy.map = next;
    },
    update(seconds, eye) {
      uniforms.uTime.value = seconds;
      uniforms.uOrigin.value.set(Math.round(eye.x / TILE) * TILE, Math.round(eye.z / TILE) * TILE);
    },
  };
}
