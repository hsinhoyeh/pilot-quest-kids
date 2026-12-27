// sky.js — sky dome with the sun disc, cloud puffs and the open sea around the world.
// View code; may import three. Sim axes x east, y up, z north are drawn as three.js
// (x, y, -z), as in scene.js.

import * as THREE from 'three';
import { TIERS } from './quality.js';

/** @typedef {import('../../types/contracts.js').SkyState} SkyState */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** Dome radius: inside the camera's far plane, beyond the fog. */
const DOME_RADIUS = 20000;
/** Sea level of the open water outside the terrain square: the terrain's sea floor. */
const SEA_LEVEL = -12;
/** The colour of open water, shared with the terrain's sea floor so the coast is seamless. */
export const SEA_COLOR = 0x3f8fd2;

const VERTEX = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Gradient from horizon to top, plus a sun disc with a soft glow, all in one pass:
// the sun costs no geometry. Uniform colours are linear (three's colour management);
// colorspace_fragment converts the output back to sRGB like the built-in materials do.
const FRAGMENT = `
uniform vec3 top;
uniform vec3 horizon;
uniform vec3 sunColor;
uniform vec3 sunDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(horizon, top, clamp(d.y * 1.6, 0.0, 1.0));
  float s = dot(d, sunDir);
  col += sunColor * 0.35 * pow(max(s, 0.0), 64.0);
  col = mix(col, vec3(1.0, 0.98, 0.9), smoothstep(0.9990, 0.9995, s));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * The sky dome. Call `update` each frame with the sky state and the camera's world
 * position; the dome follows the camera so the horizon never comes closer.
 * @returns {{ readonly object: THREE.Mesh; update(sky: SkyState, eye: THREE.Vector3): void }}
 */
export function buildSky() {
  const uniforms = {
    top: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    sunColor: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(DOME_RADIUS, 24, 12), mat);
  dome.name = 'sky';
  dome.renderOrder = -1; // drawn first; everything else draws over it
  dome.frustumCulled = false;
  return {
    object: dome,
    update(sky, eye) {
      uniforms.top.value.setHex(sky.skyTop);
      uniforms.horizon.value.setHex(sky.skyHorizon);
      uniforms.sunColor.value.setHex(sky.sunColor);
      uniforms.sunDir.value.set(sky.sunDir.x, sky.sunDir.y, -sky.sunDir.z).normalize();
      dome.position.copy(eye);
    },
  };
}

/**
 * Deterministic pseudo-random in [0, 1) for cloud k, so the sky is the same every load.
 * @param {number} k
 * @param {number} salt
 * @returns {number}
 */
function hash01(k, salt) {
  return (Math.imul(k * 2654435761 + salt * 40503, 0x5bd1e995) >>> 0) / 4294967296;
}

/**
 * Instanced cloud puffs over the land, at cruise height. The mesh holds the high tier's
 * count; the low tier draws the first half (`count`).
 * @param {WorldQuery} world
 * @returns {THREE.InstancedMesh}
 */
export function buildClouds(world) {
  const n = TIERS.high.clouds;
  const clouds = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x8a8a8a, flatShading: true }),
    n,
  );
  clouds.name = 'clouds';
  const m = new THREE.Object3D();
  const spread = world.halfSize * 0.8;
  for (let k = 0; k < n; k++) {
    m.position.set(
      (hash01(k, 1) * 2 - 1) * spread,
      550 + hash01(k, 2) * 450,
      (hash01(k, 3) * 2 - 1) * spread,
    );
    m.rotation.set(0, hash01(k, 4) * Math.PI, 0);
    m.scale.set(180 + hash01(k, 5) * 160, 50 + hash01(k, 6) * 40, 120 + hash01(k, 7) * 100);
    m.updateMatrix();
    clouds.setMatrixAt(k, m.matrix);
  }
  clouds.frustumCulled = false; // instances are spread over the whole world
  return clouds;
}

/**
 * Open water around the terrain square, out past the fog, so the world ends in sea
 * instead of an edge. Four strips that do not overlap the terrain (no z-fighting).
 * @param {WorldQuery} world
 * @returns {THREE.Mesh}
 */
export function buildSea(world) {
  const inner = world.halfSize;
  const outer = inner * 4;
  const strips = [
    { x: 0, z: -(inner + outer) / 2, w: 2 * outer, d: outer - inner },
    { x: 0, z: (inner + outer) / 2, w: 2 * outer, d: outer - inner },
    { x: -(inner + outer) / 2, z: 0, w: outer - inner, d: 2 * inner },
    { x: (inner + outer) / 2, z: 0, w: outer - inner, d: 2 * inner },
  ];
  const pos = [];
  for (const s of strips) {
    const x0 = s.x - s.w / 2;
    const x1 = s.x + s.w / 2;
    const z0 = s.z - s.d / 2;
    const z1 = s.z + s.d / 2;
    pos.push(x0, SEA_LEVEL, z0, x0, SEA_LEVEL, z1, x1, SEA_LEVEL, z1, x0, SEA_LEVEL, z0, x1, SEA_LEVEL, z1, x1, SEA_LEVEL, z0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const sea = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: SEA_COLOR }));
  sea.name = 'sea';
  return sea;
}
