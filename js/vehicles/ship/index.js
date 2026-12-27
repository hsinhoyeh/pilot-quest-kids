// The ship vehicle module (#67, ship slice 1): a stub that returns neutral values, so the
// registry and the conformance test cover the ship before it can sail. It stays
// `available: false` in the registry.
// STUB until #68: replace spawn/step/resetAfterBump/gauges with the real ship dynamics.
// STUB until #70: replace the placeholder mission step with the ship's guidance script.

/** @typedef {import('../../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../../types/contracts.js').GuidanceStep<BaseVehicleState>} ShipStep */

/** @type {ShipStep} */
const PLACEHOLDER = {
  id: 'throttleUp', phase: 'takeoff', icon: 'throttleUp',
  promptKey: 'cp_throttleUp', hintKey: 'cp_throttleUp_hint', hintAfterS: 6,
  checkpoint: 'none',
  done: () => false,
};

/** @type {import('../../../types/contracts.js').VehicleModule<BaseVehicleState>} */
export const SHIP = {
  id: 'ship',
  controls: ['throttle'],
  spawn: (at) => ({
    pos: at.pos, heading: at.heading, pitch: 0, bank: 0, speed: 0, onGround: true, tick: 0,
  }),
  step: (s) => ({ state: { ...s, tick: s.tick + 1 }, events: [] }),
  resetAfterBump: (s) => ({ ...s, pitch: 0, bank: 0, speed: 0 }),
  gauges: () => [
    { kind: 'speed', value: 0, max: 1, zone: 'green' },
    { kind: 'altitude', value: 0, max: 1, zone: 'green' },
  ],
  guidance: { mission: [PLACEHOLDER], free: [] },
  modelId: 'ship',
};
