// guidance.js — the ship's co-pilot script (#70, ship slice 4). Pure data and predicates.
// Mission: leave the dock (castOff, leaveHarbor), sail to the target landmark's dock
// (turnToTarget, sailToTarget), dock (slowDown, lineUp, dock, stop). Free sail: the undock
// steps, then silent. Every step has a real `done`: the undock steps read the ship, the sail
// and dock steps read the mission's target, which must be a ship pad's landmark (`SHIP_PADS`,
// js/world/ship-pads.js, #69); a null mission or a landmark without a ship pad never advances
// them. A bump on the undock and sail steps resets in place (checkpoint `none`); on the dock
// steps it goes round: back to the start of the dock's approach (`dock-approach`). Sailing
// off the approach on `dock` or `stop` is a go-around too (`back` → lineUp).

import { arrow, targetPos } from '../../core/mission.js';
import { distanceToShore } from '../../world/terrain.js';
import {
  DOCK_TUNING, dockArrowTarget, dockFrame, dockedAt, inBerth, nearAnyDock, onDockApproach,
} from './docking.js';

/** @typedef {import('../../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */
/** @typedef {import('../../../types/contracts.js').StringKey} StringKey */
/** @typedef {import('../../../types/contracts.js').Vec3} Vec3 */
/** @typedef {import('../../../types/contracts.js').GuidanceStep<ShipState>} ShipStep */
/** @typedef {import('../../../types/contracts.js').GuidanceScript<ShipState>} ShipScript */
/** @typedef {import('./docking.js').ShipDock} ShipDock */

const HINT_AFTER_S = 6;
const DEG = Math.PI / 180;

/** Undock thresholds, provisional like TUNING and tuned in playtest. */
export const UNDOCK_TUNING = Object.freeze({
  castOffThrottle: 0.2, // castOff is done at or above this throttle
  clearShore: 300,      // m from the shore: leaveHarbor is done this far out
});

/** Sail thresholds. */
export const SHIP_CRUISE_TUNING = Object.freeze({
  turnToTargetDeg: 20,  // turnToTarget is done with the arrow within this of ahead
});

/** Docking-step thresholds (the contact itself is DOCK_TUNING in docking.js). */
export const DOCKING_TUNING = Object.freeze({
  lineUpAcrossMax: 20,      // m from the approach line
  lineUpHeadingMaxDeg: 15,  // ° from the approach heading
  stopSpeed: 0.5,           // m/s in the berth counts as stopped
});

/**
 * The dock for a landmark, or null when the ship does not visit it.
 * @param {readonly ShipDock[]} pads
 * @param {LandmarkId} id
 * @returns {ShipDock | null}
 */
function dockFor(pads, id) {
  return pads.find((p) => p.landmarkId === id) ?? null;
}

/**
 * Where the ship's arrow points for a mission (#70), for `missionArrow`'s third argument:
 * the target landmark's dock approach, then along it into the dock (`dockArrowTarget`). A
 * target without a ship pad falls back to the mission's own target.
 * @param {readonly ShipDock[]} pads
 * @returns {(mission: MissionState, s: BaseVehicleState) => Vec3}
 */
export function createShipArrowTarget(pads) {
  return (mission, s) => {
    const pad = dockFor(pads, mission.target);
    return pad === null ? targetPos(mission) : dockArrowTarget(s, pad);
  };
}

/**
 * @param {string} id
 * @param {ShipStep['phase']} phase
 * @param {ShipStep['checkpoint']} checkpoint
 * @param {StringKey} promptKey
 * @param {StringKey} hintKey
 * @param {ShipStep['done']} done
 * @param {{ wrong?: NonNullable<ShipStep['wrong']>; back?: NonNullable<ShipStep['back']> }} [extra]
 * @returns {ShipStep}
 */
function step(id, phase, checkpoint, promptKey, hintKey, done, extra = {}) {
  return { id, phase, icon: id, promptKey, hintKey, hintAfterS: HINT_AFTER_S, checkpoint, done, ...extra };
}

/**
 * The ship's guidance script for these docks.
 * @param {readonly ShipDock[]} pads
 * @returns {ShipScript}
 */
export function createShipGuidance(pads) {
  /**
   * The mission's dock, or null (no mission, or a landmark the ship does not visit).
   * @param {MissionState | null} m
   * @returns {ShipDock | null}
   */
  const target = (m) => (m === null ? null : dockFor(pads, m.target));

  /**
   * Go-around: off every dock's approach and out of every berth, back to lineUp. The engine
   * ignores it on steps at or before lineUp.
   * @param {ShipState} s
   * @returns {string | null}
   */
  const goAround = (s) => (nearAnyDock(s, pads) ? null : 'lineUp');

  const castOff = step('castOff', 'takeoff', 'none', 'cp_ship_castOff', 'cp_ship_castOff_hint',
    (s) => s.throttle >= UNDOCK_TUNING.castOffThrottle);
  const leaveHarbor = step('leaveHarbor', 'takeoff', 'none', 'cp_ship_leaveHarbor', 'cp_ship_leaveHarbor_hint',
    (s) => distanceToShore(s.pos.x, s.pos.z) >= UNDOCK_TUNING.clearShore);

  const sail = [
    step('turnToTarget', 'cruise', 'none', 'cp_ship_turnToTarget', 'cp_ship_turnToTarget_hint', (s, m) => {
      const pad = target(m);
      return pad !== null && Math.abs(arrow(s, dockArrowTarget(s, pad))) <= SHIP_CRUISE_TUNING.turnToTargetDeg;
    }),
    step('sailToTarget', 'cruise', 'none', 'cp_ship_sailToTarget', 'cp_ship_sailToTarget_hint', (s, m) => {
      const pad = target(m);
      return pad !== null && (onDockApproach(s, pad) || inBerth(s, pad));
    }),
  ];

  const dock = [
    step('slowDown', 'landing', 'dock-approach', 'cp_ship_slowDown', 'cp_ship_slowDown_hint',
      (s, m) => target(m) !== null && s.speed <= DOCK_TUNING.softSpeedMax),
    // Done on the approach line, lined up, short of the berth; or (catching up) already docked.
    step('lineUp', 'landing', 'dock-approach', 'cp_ship_lineUp', 'cp_ship_lineUp_hint', (s, m) => {
      const pad = target(m);
      if (pad === null) return false;
      if (dockedAt(s, pad)) return true;
      const f = dockFrame(s.pos, s.heading, pad);
      return onDockApproach(s, pad) && f.along > DOCK_TUNING.berthRadius
        && Math.abs(f.across) <= DOCKING_TUNING.lineUpAcrossMax
        && Math.abs(f.headingErr) <= DOCKING_TUNING.lineUpHeadingMaxDeg * DEG;
    }),
    step('dock', 'landing', 'dock-approach', 'cp_ship_dock', 'cp_ship_dock_hint', (s, m) => {
      const pad = target(m);
      return pad !== null && dockedAt(s, pad);
    }, {
      // Faster than a soft dock: say so, never fail. Coming in like this is a hard bump.
      wrong: (s) => (s.speed > DOCK_TUNING.softSpeedMax ? 'cp_ship_tooFast' : null),
      back: goAround,
    }),
    step('stop', 'landing', 'dock-approach', 'cp_ship_stop', 'cp_ship_stop_hint', (s, m) => {
      const pad = target(m);
      return pad !== null && inBerth(s, pad) && s.speed <= DOCKING_TUNING.stopSpeed;
    }, { back: goAround }),
  ];

  return { mission: [castOff, leaveHarbor, ...sail, ...dock], free: [castOff, leaveHarbor] };
}
