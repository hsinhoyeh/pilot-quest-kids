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
import { createShipCrash } from './crash.js';
import { SHIP_DASHBOARD } from './dashboard.js';
import { TUNING, createShipDynamics, resetShipAfterBump, spawnShip, stepShip } from './dynamics.js';
import { berthContact, resetAtDockApproach } from './docking.js';
import { createShipGauges, shipGauges } from './gauges.js';
import { createShipArrowTarget, createShipGuidance } from './guidance.js';
import { CRUISE_SHIP, SHIP_SPECS } from './models.js';

/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').VehicleModule<ShipState>} ShipModule */
/** @typedef {import('./docking.js').ShipDock} ShipDock */

/**
 * The keys createShip takes from a spec's hull: its sizes, nothing else. Anything else smuggled
 * into a hull object (an edge margin, the reset budget) never reaches the ship's tuning.
 * @type {readonly (keyof import('../../../types/contracts.js').Hull)[]}
 */
const HULL_KEYS = Object.freeze(['halfLength', 'halfBeam']);

/** @type {readonly import('../../../types/contracts.js').ControlKind[]} */
const CONTROLS = Object.freeze(['throttle', 'rudder']);

/**
 * The ship module for a set of docks and a model spec (the real one is SHIP; tests pass their own
 * docks and keep the cruise ship). The tuning is TUNING with the spec's feel and the hull's two
 * sizes (HULL_KEYS) on top, merged once and frozen; a spec with neither gets today's functions,
 * closed over TUNING itself.
 * Every model of the real ship shares one guidance script (SHIP_GUIDANCE); a call with no script
 * builds its own for its docks, as before.
 * @param {readonly ShipDock[]} pads
 * @param {import('./models.js').ShipSpec} [spec] defaults to the cruise ship
 * @param {import('../../../types/contracts.js').GuidanceScript<ShipState>} [guidance] defaults to a script for `pads`
 * @returns {ShipModule}
 */
export function createShip(pads, spec = CRUISE_SHIP, guidance = createShipGuidance(pads)) {
  const plain = Object.keys(spec.feel).length === 0 && spec.hull === undefined;
  const hull = spec.hull ?? TUNING;
  const sizes = Object.fromEntries(HULL_KEYS.map((k) => [k, hull[k]]));
  const tuning = plain ? TUNING : Object.freeze({ ...TUNING, ...spec.feel, ...sizes });
  const dynamics = plain ? { step: stepShip, resetAfterBump: resetShipAfterBump } : createShipDynamics(tuning);
  return {
    id: 'ship',
    controls: CONTROLS,
    spawn: spawnShip,
    step(s, input, ctx) {
      const out = dynamics.step(s, input, ctx);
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
      return atDock ?? dynamics.resetAfterBump(s, checkpoint, world);
    },
    restartAfterCrash: createShipCrash(tuning, pads),
    gauges: plain ? shipGauges : createShipGauges(tuning),
    guidance,
    modelId: spec.id,
    cameraOffsets: spec.camera,
    dashboard: SHIP_DASHBOARD,
  };
}

/** The ship's one co-pilot script, shared by every ship model. */
export const SHIP_GUIDANCE = createShipGuidance(SHIP_PADS);

/** The ship, docking at the ship pads: the default model, today's cruise ship. */
export const SHIP = createShip(SHIP_PADS, CRUISE_SHIP, SHIP_GUIDANCE);

/** @type {readonly import('../../../types/contracts.js').ModelEntry[]} every ship model, the default (SHIP) first */
export const SHIP_MODELS = SHIP_SPECS.map((spec) => ({ spec, module: spec === CRUISE_SHIP ? SHIP : createShip(SHIP_PADS, spec, SHIP_GUIDANCE) }));

/** The landmarks a ship mission offers, in order (`pickTarget(stamps, SHIP_ORDER)`). */
export const SHIP_ORDER = SHIP_PADS.map((p) => p.landmarkId);

/** Where the ship's HUD arrow points: `missionArrow(mission, state, shipArrowTarget)`. */
export const shipArrowTarget = createShipArrowTarget(SHIP_PADS);
