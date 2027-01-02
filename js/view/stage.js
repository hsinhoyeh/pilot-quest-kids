// stage.js — everything the scene draws for one vehicle, built without a renderer so the
// triangle budget test counts exactly what the scene adds (#69). View code; may import three.
// The world (terrain, water, runway, landmarks, clouds) is shared by every vehicle; the
// vehicle's modelId picks its mesh and camera (vehicle-models.js), and the ship's stage adds
// the harbor and the ship pads' landmark models.
// Map look G1 (#233): the terrain draws the painted ground map (ground-cache.js), built from the
// one kept height grid, and setTier swaps the map to the tier's size.
// Map look G4 (#236): the water draws the terrain's map too, and follows it through the swap.
// #333: the water's crest mask is built from the same kept height grid.
// #55: the terrain draws the landmark photo patches once the patch cache has them.

import { LANDMARKS } from '../world/landmarks.js';
import { SHIP_PADS } from '../world/ship-pads.js';
import { HARBOR, RUNWAY } from '../world/terrain.js';
import { groundGrid, groundImage } from './ground-cache.js';
import { paintDetail } from './ground-detail.js';
import { DETAIL_SIZE, buildGroundMaterial } from './ground-material.js';
import { buildHarbor } from './harbor.js';
import { PATCHES } from './patch-cache.js';
import { buildGlidePathMarker, buildRunwayOutline } from './landing-aids.js';
import { buildLandmarks, buildShipPadLandmarks } from './landmark-models.js';
import { TIERS } from './quality.js';
import { buildClouds } from './sky.js';
import { buildRunwayMesh, buildTerrainMesh } from './terrain-mesh.js';
import { vehicleModel } from './vehicle-models.js';
import { buildWater } from './water.js';

/** @typedef {import('../../types/contracts.js').Tier} Tier */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * @typedef {object} Stage
 * @property {readonly import('three').Object3D[]} objects the world scenery, added to the scene as is
 * @property {import('three').Object3D} vehicle the vehicle mesh, nose along local -z
 * @property {Readonly<{ x: number; y: number; z: number }>} eye the camera in the vehicle's frame
 * @property {import('three').InstancedMesh} clouds
 * @property {import('three').Object3D} glidePath
 * @property {import('./water.js').Water} water
 * @property {(tier: Tier) => void} setTier the tier's cloud count, water and ground map
 * @property {(eye: import('three').Vector3) => void} updateGround moves the ground detail's origin to the camera
 * @property {() => import('./ground-material.js').GroundInfo} ground the ground map's size, detail texture and anisotropy shown
 * @property {() => number} patches how many landmark photo patches the ground draws
 */

/**
 * The texture the ground material shows now (set from its first tier on).
 * @param {import('./ground-material.js').GroundMaterial} ground
 * @returns {import('three').Texture}
 */
function groundMap(ground) {
  const map = ground.material.map;
  if (!map) throw new Error('stage: the ground material has no map');
  return map;
}

/**
 * The stage starts in the high tier's look.
 * @param {WorldQuery} world
 * @param {string} modelId the vehicle module's modelId
 * @param {number} [maxAnisotropy] the device's maximum anisotropy; no cap when left out
 * @param {import('./patch-cache.js').PatchCache} [patches] where the photo patches come from; the page's one cache when left out
 * @returns {Stage}
 */
export function buildStage(world, modelId, maxAnisotropy = Infinity, patches = PATCHES) {
  const model = vehicleModel(modelId);
  const ground = buildGroundMaterial(groundImage('high', world), paintDetail(DETAIL_SIZE), 'high', maxAnisotropy);
  const clouds = buildClouds(world);
  const glidePath = buildGlidePathMarker(world);
  const water = buildWater(world, groundMap(ground), groundGrid(world));
  const objects = [
    buildTerrainMesh(world, groundGrid(world), ground.material), water.object, buildRunwayMesh(RUNWAY), buildRunwayOutline(RUNWAY),
    glidePath, buildLandmarks(LANDMARKS, world), clouds,
  ];
  patches.subscribe((layers) => ground.setPatches(layers));
  if (model.harbor) objects.push(buildHarbor(HARBOR, SHIP_PADS), buildShipPadLandmarks(SHIP_PADS, world));
  return {
    objects, vehicle: model.build(), eye: model.eye, clouds, glidePath, water,
    setTier(tier) {
      clouds.count = TIERS[tier].clouds;
      water.setWaves(TIERS[tier].waves);
      ground.setTier(groundImage(tier, world), tier);
      water.setMap(groundMap(ground));
    },
    updateGround: ground.update,
    ground: ground.info,
    patches: ground.patches,
  };
}
