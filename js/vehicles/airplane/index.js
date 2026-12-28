// The airplane vehicle module: the only one that can spawn in the MVP.

import { resetAfterBump, spawnPlane, stepPlane } from './dynamics.js';
import { planeGauges } from './gauges.js';
import { AIRPLANE_GUIDANCE } from './guidance.js';
import { AIRPLANE_CAMERA } from './camera.js';

/** @typedef {import('../../../types/contracts.js').PlaneState} PlaneState */

/** @type {import('../../../types/contracts.js').VehicleModule<PlaneState>} */
export const AIRPLANE = {
  id: 'airplane',
  controls: ['throttle', 'pitch', 'bank', 'flaps', 'gear'],
  spawn: spawnPlane,
  step: stepPlane,
  resetAfterBump,
  gauges: planeGauges,
  guidance: AIRPLANE_GUIDANCE,
  modelId: 'airplane',
  cameraOffsets: AIRPLANE_CAMERA,
};
