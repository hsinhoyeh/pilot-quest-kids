// The ship vehicle module. Dynamics (#68, ship slice 2) are in dynamics.js: slow throttle,
// slow rudder, gentle wave bob, a gentle bump at the shore or a pier. It stays
// `available: false` in the registry until the ship flow works end to end (#72).
// Controls are throttle and rudder; the rudder reads the left/right axis (ControlInput.bank).
// STUB until #70: replace the placeholder mission step with the ship's guidance script.

import { resetShipAfterBump, shipGauges, spawnShip, stepShip } from './dynamics.js';

/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').GuidanceStep<ShipState>} ShipStep */

/** @type {ShipStep} */
const PLACEHOLDER = {
  id: 'throttleUp', phase: 'takeoff', icon: 'throttleUp',
  promptKey: 'cp_throttleUp', hintKey: 'cp_throttleUp_hint', hintAfterS: 6,
  checkpoint: 'none',
  done: () => false,
};

/** @type {import('../../../types/contracts.js').VehicleModule<ShipState>} */
export const SHIP = {
  id: 'ship',
  controls: ['throttle', 'rudder'],
  spawn: spawnShip,
  step: stepShip,
  resetAfterBump: resetShipAfterBump,
  gauges: shipGauges,
  guidance: { mission: [PLACEHOLDER], free: [] },
  modelId: 'ship',
};
