// camera-follow.js — the camera the screen shows (#107, camera views slice B; feature request
// #78). Pure: no three, no DOM. `cameraPose` (camera.js) says where each view's camera sits;
// over steep hills its outside views climb in whole ELEVATION_STEP_DEG steps, which jerks the
// picture (1.74 m in one tick flying low downhill, the judgment on PR #110). The shown camera
// eases toward the pose instead: its place relative to the vehicle, in the vehicle's heading
// frame, moves at most FOLLOW_RATE m/s, so moving and turning never lag it, only the climbs
// are smoothed. It never sinks under the ground or the water (it is lifted to the floor), and it
// never eases through the harbor lighthouse: it pulls in at once with `clearOfLighthouse` (#161)
// and only the slide back out is eased.
// The cockpit, the first frame and a view change show the exact pose; the composition root
// passes a null follow to snap (it does so on a bump reset too).

import { CAMERA_CLEARANCE, VIEWS, cameraPose, clearOfLighthouse } from './camera.js';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').CameraPose} CameraPose */
/** @typedef {import('../../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */
/** @typedef {import('./camera.js').ViewedVehicle} ViewedVehicle */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * What the shown camera carries from one frame to the next: its view, and where it sits
 * relative to the vehicle in the heading frame (x right, y up, z ahead; metres).
 * @typedef {{ readonly view: CameraView; readonly rel: Vec3 }} CameraFollow
 */

/** The fastest (m/s) the shown camera moves relative to the vehicle while it eases. */
export const FOLLOW_RATE = 15;

/**
 * The view after `view` on the button: cockpit → chase → side → top-down → cockpit.
 * @param {CameraView} view
 * @returns {CameraView}
 */
export function nextView(view) {
  const i = VIEWS.indexOf(view);
  return /** @type {CameraView} */ (VIEWS[(i + 1) % VIEWS.length]);
}

/**
 * A world offset (sim axes) in the heading frame: x right, y up, z ahead.
 * @param {Vec3} d
 * @param {number} heading
 * @returns {Vec3}
 */
function toHeadingFrame(d, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return { x: d.x * c - d.z * s, y: d.y, z: d.x * s + d.z * c };
}

/**
 * @param {Vec3} r
 * @param {number} heading
 * @returns {Vec3}
 */
function fromHeadingFrame(r, heading) {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return { x: r.x * c + r.z * s, y: r.y, z: -r.x * s + r.z * c };
}

/**
 * The shown camera for this frame. Pure: it reads the vehicle state and never changes it.
 * @param {CameraFollow | null} follow last frame's, or null to show the exact pose (first frame, bump reset)
 * @param {CameraView} view
 * @param {BaseVehicleState} s the vehicle as drawn this frame
 * @param {ViewedVehicle} vehicleModule
 * @param {WorldQuery} world
 * @param {number} dt seconds since the last frame
 * @returns {{ readonly follow: CameraFollow; readonly pose: CameraPose }}
 */
export function followCamera(follow, view, s, vehicleModule, world, dt) {
  const goal = cameraPose(view, s, vehicleModule, world);
  const goalRel = toHeadingFrame({ x: goal.pos.x - s.pos.x, y: goal.pos.y - s.pos.y, z: goal.pos.z - s.pos.z }, s.heading);
  if (follow === null || follow.view !== view || view === 'cockpit') return { follow: { view, rel: goalRel }, pose: goal };

  const d = { x: goalRel.x - follow.rel.x, y: goalRel.y - follow.rel.y, z: goalRel.z - follow.rel.z };
  const len = Math.hypot(d.x, d.y, d.z);
  const k = len <= FOLLOW_RATE * dt ? 1 : (FOLLOW_RATE * dt) / len;
  const rel = { x: follow.rel.x + k * d.x, y: follow.rel.y + k * d.y, z: follow.rel.z + k * d.z };
  const off = fromHeadingFrame(rel, s.heading);
  const pos = { x: s.pos.x + off.x, y: s.pos.y + off.y, z: s.pos.z + off.z };
  const floor = Math.max(world.heightAt(pos.x, pos.z), WATER_LEVEL) + CAMERA_CLEARANCE;
  const lifted = pos.y < floor ? { x: pos.x, y: floor, z: pos.z } : pos;
  const shown = clearOfLighthouse(view, vehicleModule, lifted, goal.target);
  const shownRel = shown === pos ? rel : toHeadingFrame({ x: shown.x - s.pos.x, y: shown.y - s.pos.y, z: shown.z - s.pos.z }, s.heading);
  return { follow: { view, rel: shownRel }, pose: { pos: shown, target: goal.target, up: goal.up } };
}
