// docking.js — where a ship docks and how its contact with a berth is judged (#70). Pure.
//
// Each ship pad (`SHIP_PADS` in js/world/ship-pads.js, #69) names a dock: the ship's centre
// when it is docked (`dockPos`) and its heading there (`dockHeading`). Before the dock lies its
// approach: a straight line the ship sails in on, `approachDist` long from the approach start,
// in a corridor either side of it. A ship that docks bow in (the landmark ahead) comes in
// along the dock heading. A ship that moors alongside (the landmark beside it, as on the
// harbor coast) comes in from either end of the quay, whichever is nearer, `approachAngleDeg`
// off the quay's line from the sea side, so its approach stays clear of the berths of the
// docks along the same quay and needs no U-turn. Coming into the berth (a circle of
// `berthRadius` round the dock) is a contact: soft at or below `softSpeedMax` and within
// `softAngleDeg` of the dock heading (alongside, of either way along the quay), otherwise a
// hard bump. A hard bump is gentle and never a
// failure: the ship stops, and the co-pilot sends it round again from the approach start.
//
// Axes as in dynamics.js: x east, z north, heading radians clockwise from north (0 sails +z).

import { WATER_LEVEL } from '../../world/terrain.js';

/** @typedef {import('../../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../../types/contracts.js').ShipState} ShipState */

/**
 * What the ship needs from a ship pad (#69 owns the data, `ShipPad` in js/world/ship-pads.js):
 * the landmark it stands for, where its model stands (`pos`, on land), and the dock beside it.
 * @typedef {{ readonly landmarkId: LandmarkId; readonly pos: { readonly x: number; readonly z: number }; readonly dockPos: { readonly x: number; readonly z: number }; readonly dockHeading: number }} ShipDock
 */

/** Docking numbers, provisional like the dynamics' TUNING and tuned in playtest. */
export const DOCK_TUNING = Object.freeze({
  berthRadius: 30,       // m round the dock: coming inside is a contact
  softSpeedMax: 3,       // m/s: a contact at or below this is soft (the speed gauge's green on the docking steps)
  softAngleDeg: 20,      // ° off the dock heading a soft contact allows
  approachDist: 250,     // m from the approach start to the dock
  approachAngleDeg: 10,  // ° the approach to an alongside dock comes in off the dock heading, from the sea side
  joinMargin: 150,       // m past the approach start that still counts as on the approach
  corridorHalfWidth: 150, // m either side of the approach line
  leadDist: 100,         // m ahead along the approach line that the arrow points at
});

const DEG = Math.PI / 180;

/**
 * @param {number} a radians
 * @returns {number} the same angle in (-π, π]
 */
export function wrapAngle(a) {
  let w = a % (2 * Math.PI);
  if (w > Math.PI) w -= 2 * Math.PI;
  if (w <= -Math.PI) w += 2 * Math.PI;
  return w;
}

/**
 * Whether the ship moors alongside this dock (the landmark more beside it than ahead).
 * @param {ShipDock} pad
 * @returns {number} +1 with the land to starboard, -1 to port, 0 for a bow-in dock
 */
function alongsideSide(pad) {
  const fx = Math.sin(pad.dockHeading);
  const fz = Math.cos(pad.dockHeading);
  const dx = pad.pos.x - pad.dockPos.x;
  const dz = pad.pos.z - pad.dockPos.z;
  const ahead = dx * fx + dz * fz;
  const side = dx * fz - dz * fx;
  return Math.abs(side) <= Math.abs(ahead) ? 0 : Math.sign(side);
}

/**
 * The headings a ship can sail in on to this dock. Bow in: the dock heading. Alongside: from
 * either end of the quay, `approachAngleDeg` off the dock heading (or its reverse), turned
 * toward the land so the ship comes in from the sea side; a ship may moor bow either way.
 * @param {ShipDock} pad
 * @returns {readonly number[]}
 */
export function approachHeadings(pad) {
  const side = alongsideSide(pad);
  if (side === 0) return [pad.dockHeading];
  const a = DOCK_TUNING.approachAngleDeg * DEG;
  return [wrapAngle(pad.dockHeading + side * a), wrapAngle(pad.dockHeading + Math.PI - side * a)];
}

/**
 * The point on the approach line with heading `h`, `along` metres before the dock.
 * @param {ShipDock} pad
 * @param {number} h
 * @param {number} along
 * @returns {{ readonly x: number; readonly y: number; readonly z: number }}
 */
function onApproachLine(pad, h, along) {
  return { x: pad.dockPos.x - Math.sin(h) * along, y: 0, z: pad.dockPos.z - Math.cos(h) * along };
}

/**
 * The approach heading for a ship at `pos`: of the dock's approaches, the one whose start is
 * nearest. Position only, so it is the same answer for the arrow, the co-pilot and the reset.
 * @param {ShipDock} pad
 * @param {{ readonly x: number; readonly z: number }} pos
 * @returns {number}
 */
export function approachHeading(pad, pos) {
  let best = pad.dockHeading;
  let bestD = Infinity;
  for (const h of approachHeadings(pad)) {
    const p = onApproachLine(pad, h, DOCK_TUNING.approachDist);
    const d = Math.hypot(pos.x - p.x, pos.z - p.z);
    if (d < bestD) { best = h; bestD = d; }
  }
  return best;
}

/**
 * A ship's place relative to the dock's approach (the one `approachHeading` picks for it):
 * `along` metres before the dock on the approach line (positive on the approach side),
 * `across` metres to the right of that line (facing the dock), `dist` the straight distance
 * to the dock, and `headingErr` the ship's heading off the approach heading (radians, -π..π).
 * @param {{ readonly x: number; readonly z: number }} pos
 * @param {number} heading
 * @param {ShipDock} pad
 * @returns {{ readonly along: number; readonly across: number; readonly dist: number; readonly headingErr: number }}
 */
export function dockFrame(pos, heading, pad) {
  const h = approachHeading(pad, pos);
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  const dx = pos.x - pad.dockPos.x;
  const dz = pos.z - pad.dockPos.z;
  return {
    along: -(dx * fx + dz * fz),
    across: dx * fz - dz * fx,
    dist: Math.hypot(dx, dz),
    headingErr: wrapAngle(heading - h),
  };
}

/**
 * Where the dock's approach for a ship at `pos` starts: `approachDist` before the dock.
 * @param {ShipDock} pad
 * @param {{ readonly x: number; readonly z: number }} pos
 * @returns {{ readonly x: number; readonly y: number; readonly z: number }}
 */
export function dockApproachStart(pad, pos) {
  return onApproachLine(pad, approachHeading(pad, pos), DOCK_TUNING.approachDist);
}

/**
 * Whether the ship is on the dock's approach: in front of the dock, no further out than the
 * approach start plus `joinMargin`, and within `corridorHalfWidth` of the approach line.
 * Position only: a ship that is in the corridor facing the wrong way is still on it, and
 * the arrow turns it round.
 * @param {BaseVehicleState} s
 * @param {ShipDock} pad
 * @returns {boolean}
 */
export function onDockApproach(s, pad) {
  const f = dockFrame(s.pos, s.heading, pad);
  return f.along > 0 && f.along <= DOCK_TUNING.approachDist + DOCK_TUNING.joinMargin
    && Math.abs(f.across) <= DOCK_TUNING.corridorHalfWidth;
}

/**
 * Whether the ship's centre is in the dock's berth.
 * @param {BaseVehicleState} s
 * @param {ShipDock} pad
 * @returns {boolean}
 */
export function inBerth(s, pad) {
  return dockFrame(s.pos, s.heading, pad).dist <= DOCK_TUNING.berthRadius;
}

/**
 * Whether a contact at this state is soft: slow enough and within `softAngleDeg` of the dock
 * heading (the heading the ship moors at, not the approach's), or of its reverse alongside.
 * @param {BaseVehicleState} s
 * @param {ShipDock} pad
 * @returns {boolean}
 */
export function softContact(s, pad) {
  const max = DOCK_TUNING.softAngleDeg * DEG;
  const err = Math.abs(wrapAngle(s.heading - pad.dockHeading));
  return s.speed <= DOCK_TUNING.softSpeedMax && (err <= max || (alongsideSide(pad) !== 0 && Math.PI - err <= max));
}

/**
 * Docked softly at this dock: in the berth, slow and lined up.
 * @param {BaseVehicleState} s
 * @param {ShipDock} pad
 * @returns {boolean}
 */
export function dockedAt(s, pad) {
  return inBerth(s, pad) && softContact(s, pad);
}

/**
 * Where the arrow points for this dock (#70): at the approach start until the ship is on the
 * approach; then at the point `leadDist` ahead of the ship along the approach line, so a ship
 * that follows it joins the line and comes in along it; in the last `leadDist`, and in the
 * berth, at the dock itself.
 * @param {BaseVehicleState} s
 * @param {ShipDock} pad
 * @returns {{ readonly x: number; readonly y: number; readonly z: number }}
 */
export function dockArrowTarget(s, pad) {
  const h = approachHeading(pad, s.pos);
  const f = dockFrame(s.pos, s.heading, pad);
  if (f.dist <= DOCK_TUNING.berthRadius) return onApproachLine(pad, h, 0);
  if (!onDockApproach(s, pad)) return onApproachLine(pad, h, DOCK_TUNING.approachDist);
  return onApproachLine(pad, h, Math.max(0, f.along - DOCK_TUNING.leadDist));
}

/**
 * The dock nearest to (x, z), or null when there are none.
 * @param {{ readonly x: number; readonly z: number }} pos
 * @param {readonly ShipDock[]} pads
 * @returns {ShipDock | null}
 */
export function nearestDock(pos, pads) {
  /** @type {ShipDock | null} */
  let best = null;
  let bestD = Infinity;
  for (const p of pads) {
    const d = Math.hypot(pos.x - p.dockPos.x, pos.z - p.dockPos.z);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/**
 * The contact a step from `prev` to `next` makes with a berth: the ship's centre came inside
 * a dock's berth on this step. Soft or hard by `softContact` on the new state; null when the
 * step entered no berth.
 * @param {BaseVehicleState} prev
 * @param {BaseVehicleState} next
 * @param {readonly ShipDock[]} pads
 * @returns {{ readonly pad: ShipDock; readonly soft: boolean } | null}
 */
export function berthContact(prev, next, pads) {
  for (const pad of pads) {
    if (inBerth(next, pad) && !inBerth(prev, pad)) return { pad, soft: softContact(next, pad) };
  }
  return null;
}

/**
 * Whether the ship is on any dock's approach or in any berth.
 * @param {BaseVehicleState} s
 * @param {readonly ShipDock[]} pads
 * @returns {boolean}
 */
export function nearAnyDock(s, pads) {
  return pads.some((p) => onDockApproach(s, p) || inBerth(s, p));
}

/**
 * The calm ship the `dock-approach` checkpoint puts back: at the approach start (the nearer
 * one) of the target's dock, on the approach heading, stopped, throttle idle, rudder
 * centred, level. The target is the mission's, the dock the co-pilot's docking steps read
 * (#34): the real docks stand closer together than an approach is long, so the dock nearest
 * the bump can be a neighbour's. With no target dock (no mission, or a landmark the ship does
 * not visit) it is the dock nearest to where it bumped. Null when there are no docks.
 * @param {ShipState} s
 * @param {readonly ShipDock[]} pads
 * @param {LandmarkId | null} [target]
 * @returns {ShipState | null}
 */
export function resetAtDockApproach(s, pads, target = null) {
  const pad = pads.find((p) => p.landmarkId === target) ?? nearestDock(s.pos, pads);
  if (pad === null) return null;
  const at = dockApproachStart(pad, s.pos);
  return {
    ...s, pos: { x: at.x, y: WATER_LEVEL, z: at.z }, heading: approachHeading(pad, s.pos),
    pitch: 0, bank: 0, speed: 0, throttle: 0, rudder: 0, onGround: true,
  };
}
