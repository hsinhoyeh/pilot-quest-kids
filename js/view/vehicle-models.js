// vehicle-models.js — the view's mesh builder per vehicle modelId (contracts: VehicleModule.
// modelId, "view picks the mesh builder by this id"). View code. Each entry gives the mesh, the
// camera's place in it, and whether its scenery includes the harbor and the ship pads (#69).

import { COCKPIT_EYE, buildAircraftMesh } from './aircraft-mesh.js';
import { BRIDGE_EYE, buildShipMesh } from './ship-mesh.js';
import { buildA350Mesh } from './models/a350-mesh.js';
import { buildA380Mesh } from './models/a380-mesh.js';
import { buildB747Mesh } from './models/b747-mesh.js';
import { A350_1000, A380, B747, PROP } from '../vehicles/airplane/models.js';
import { buildPropMesh } from './models/prop-mesh.js';
import { buildFerryMesh } from './models/ferry-mesh.js';
import { buildContainerMesh } from './models/container-mesh.js';
import { buildTugMesh } from './models/tug-mesh.js';
import { buildTallShipMesh } from './models/tallship-mesh.js';
import { CONTAINER_SHIP, FERRY, TALL_SHIP, TUG } from '../vehicles/ship/models.js';

/**
 * @typedef {object} VehicleModel
 * @property {() => import('three').Object3D} build the vehicle mesh, nose along local -z
 * @property {Readonly<{ x: number; y: number; z: number }>} eye the camera, in the mesh's local frame
 * @property {boolean} harbor whether the stage adds the harbor and the ship pads' landmarks
 */

/**
 * One entry per model id (vehicle models, component 6): typed by ModelId, so a model id with no
 * mesh fails tsc.
 * @type {Readonly<Record<import('../../types/contracts.js').ModelId, Readonly<VehicleModel>>>}
 */
export const VEHICLE_MODELS = Object.freeze({
  airplane: Object.freeze({ build: buildAircraftMesh, eye: COCKPIT_EYE, harbor: false }),
  'a350-1000': Object.freeze({ build: () => buildA350Mesh(A350_1000.livery), eye: A350_1000.camera.cockpit, harbor: false }),
  a380: Object.freeze({ build: () => buildA380Mesh(A380.livery), eye: A380.camera.cockpit, harbor: false }),
  prop: Object.freeze({ build: () => buildPropMesh(PROP.livery), eye: PROP.camera.cockpit, harbor: false }),
  b747: Object.freeze({ build: () => buildB747Mesh(B747.livery), eye: B747.camera.cockpit, harbor: false }),
  ship: Object.freeze({ build: buildShipMesh, eye: BRIDGE_EYE, harbor: true }),
  ferry: Object.freeze({ build: () => buildFerryMesh(FERRY.livery), eye: FERRY.camera.cockpit, harbor: true }),
  container: Object.freeze({ build: () => buildContainerMesh(CONTAINER_SHIP.livery), eye: CONTAINER_SHIP.camera.cockpit, harbor: true }),
  tug: Object.freeze({ build: () => buildTugMesh(TUG.livery), eye: TUG.camera.cockpit, harbor: true }),
  tallship: Object.freeze({ build: () => buildTallShipMesh(TALL_SHIP.livery), eye: TALL_SHIP.camera.cockpit, harbor: true }),
});

/**
 * The model for a vehicle's modelId. An unknown id is a programming error: it throws rather
 * than drawing some other vehicle.
 * @param {string} modelId
 * @returns {Readonly<VehicleModel>}
 */
export function vehicleModel(modelId) {
  const model = Object.hasOwn(VEHICLE_MODELS, modelId) ? VEHICLE_MODELS[/** @type {import('../../types/contracts.js').ModelId} */ (modelId)] : undefined;
  if (!model) throw new Error(`view: no mesh for modelId "${modelId}"`);
  return model;
}
