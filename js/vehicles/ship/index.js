// The ship vehicle module. Dynamics (#68, ship slice 2) are in dynamics.js: slow throttle,
// slow rudder, gentle wave bob, a gentle bump at the shore or a pier. Guidance (#70, ship
// slice 4): the co-pilot's script in guidance.js, the docks and their contact in docking.js,
// the gauge zones in gauges.js. The registry offers it since the ship flow works end to end
// (#72: a soft dock at the target stamps). Controls are throttle and rudder; the rudder reads the
// left/right axis (ControlInput.bank).
//
// The ship docks at the ship pads (js/world/ship-pads.js, #69). One step is the dynamics'
// step, then the berth contact: coming into a dock's berth softly is a `docked` event, too
// fast or too steep a gentle `bump{dock}` that stops the ship where it was. The reset keys on
// the co-pilot's checkpoint (#34): `dock-approach` is the approach start of the mission's
// target dock, the dock the co-pilot's docking steps read.

import { SHIP_PADS } from '../../world/ship-pads.js';
import { resetShipAfterBump, spawnShip, stepShip } from './dynamics.js';
import { berthContact, resetAtDockApproach } from './docking.js';
import { SHIP_CAMERA } from './camera.js';
import { shipGauges } from './gauges.js';
import { createShipArrowTarget, createShipGuidance } from './guidance.js';

/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').VehicleModule<ShipState>} ShipModule */
/** @typedef {import('./docking.js').ShipDock} ShipDock */

/**
 * The ship module for a set of docks (the real one is SHIP; tests pass their own).
 * @param {readonly ShipDock[]} pads
 * @returns {ShipModule}
 */
export function createShip(pads) {
  return {
    id: 'ship',
    controls: ['throttle', 'rudder'],
    spawn: spawnShip,
    step(s, input, ctx) {
      const out = stepShip(s, input, ctx);
      if (out.events.length > 0) return out; // a shore bump: the hull met land first
      const contact = berthContact(s, out.state, pads);
      if (contact === null) return out;
      if (contact.soft) return { state: out.state, events: [{ type: 'docked', at: contact.pad.landmarkId }] };
      // A hard bump, gentle like the shore's: the ship stays where it was, outside the berth, stopped.
      return {
        state: { ...out.state, pos: { x: s.pos.x, y: out.state.pos.y, z: s.pos.z }, heading: s.heading, speed: 0, rudder: 0 },
        events: [{ type: 'bump', reason: 'dock' }],
      };
    },
    resetAfterBump(s, checkpoint, world, mission = null) {
      const atDock = checkpoint === 'dock-approach' ? resetAtDockApproach(s, pads, mission?.target ?? null) : null;
      return atDock ?? resetShipAfterBump(s, checkpoint, world);
    },
    gauges: shipGauges,
    guidance: createShipGuidance(pads),
    modelId: 'ship',
    cameraOffsets: SHIP_CAMERA,
  };
}

/** The ship, docking at the ship pads. */
export const SHIP = createShip(SHIP_PADS);

/** The landmarks a ship mission offers, in order (`pickTarget(stamps, SHIP_ORDER)`). */
export const SHIP_ORDER = SHIP_PADS.map((p) => p.landmarkId);

/** Where the ship's HUD arrow points: `missionArrow(mission, state, shipArrowTarget)`. */
export const shipArrowTarget = createShipArrowTarget(SHIP_PADS);
