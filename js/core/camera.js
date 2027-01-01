// camera.js — where the camera sits for each view (#106, camera views slice A; feature
// request #78). Pure: no three, no DOM. The view (slice B, #107) sets its camera from the pose:
// position, up, then lookAt(target), in three's axes (x, y, -z).
//
// cockpit  today's camera exactly: the vehicle's eye (`cameraOffsets.cockpit`, the airplane's
//          cockpit or the ship's bridge) riding in the vehicle, turning with heading, pitch and
//          bank, as js/view/scene.js parents it to the vehicle group.
// chase    behind and above, the vehicle in the lower part of the picture.
// side     off the vehicle's left side, a little above.
// top-down straight above, looking down, the nose up the screen.
//
// The outside views follow the heading only (they do not pitch or roll with the vehicle) and
// always look at a point just above the vehicle, so it stays in frame. Each sits on a sphere
// round the vehicle's origin larger than its mesh bounds, so it is never inside the mesh. If
// that point is under the ground or the water (plus CAMERA_CLEARANCE), the camera climbs the
// sphere in ELEVATION_STEP_DEG steps up to MAX_ORBIT_ELEVATION_DEG, keeping its distance; if it
// is still too low there, it is lifted straight up to the floor.
//
// The harbor lighthouse is as tall as the ship's chase and side cameras are high. When it would
// come between the ship and one of them, that camera pulls in towards the ship until the tower is
// behind it, and slides back once the tower is out of the way (owner, #161): `clearOfLighthouse`.
//
// Axes: x east, y up, z north (metres); heading radians clockwise from north. Offsets are in
// the mesh's local frame: x right, y up, the nose along -z (three's forward).

import { LIGHTHOUSE } from '../world/lighthouse.js';
import { WATER_LEVEL } from '../world/terrain.js';

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').CameraOffsets} CameraOffsets */
/** @typedef {import('../../types/contracts.js').CameraPose} CameraPose */
/** @typedef {import('../../types/contracts.js').CameraView} CameraView */
/** @typedef {import('../../types/contracts.js').OrbitOffset} OrbitOffset */
/** @typedef {import('../../types/contracts.js').Vec3} Vec3 */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('../../types/contracts.js').VehicleModule} VehicleModule */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * What the camera reads of a vehicle module: its offsets and, for the harbor lighthouse, its id.
 * @typedef {Pick<VehicleModule, 'cameraOffsets'> & Partial<Pick<VehicleModule, 'id'>>} ViewedVehicle
 */

/** The views, in the order the view button cycles them. */
export const VIEWS = /** @type {readonly CameraView[]} */ (Object.freeze(['cockpit', 'chase', 'side', 'top-down']));

/** Metres an outside camera always keeps above the ground and the water surface. */
export const CAMERA_CLEARANCE = 1;
/**
 * Every corner of the vehicle's bounds lies within this angle of an outside view's axis: inside
 * the view's 60° vertical field of view, and its horizontal one on any landscape screen.
 */
export const FRAME_HALF_ANGLE_DEG = 28;
/** How far an outside camera climbs its sphere per try, when its spot is under the ground. */
export const ELEVATION_STEP_DEG = 5;
/** The highest it climbs before lifting straight up; below vertical so world up stays usable. */
export const MAX_ORBIT_ELEVATION_DEG = 80;
/** Nearest a camera comes to the lighthouse's middle (m): round its corners, plus the clearance. */
const LIGHTHOUSE_KEEP_OFF = Math.SQRT2 * (LIGHTHOUSE.half + CAMERA_CLEARANCE);
/**
 * How much farther out (m) a camera may sit per radian the lighthouse stands clear of its line to
 * the ship: it starts pulling in a few degrees before the tower reaches the line, so the move takes
 * several frames instead of one cut. Lower starts sooner and pulls in where nothing is in the way.
 */
const LIGHTHOUSE_EASE = 900;
/** Nearer than this to looking straight down, "up" on the screen is the nose, not the sky. */
const NOSE_UP_WITHIN_DEG = 10;

const DEG = Math.PI / 180;

/**
 * Offsets for a vehicle that declares none (the rocket, when it gets a module): sized for a
 * small vehicle like the airplane, eye 2 m above its origin.
 * @type {Readonly<CameraOffsets>}
 */
export const DEFAULT_CAMERA_OFFSETS = Object.freeze({
  cockpit: Object.freeze({ x: 0, y: 2, z: 0 }),
  chase: Object.freeze({ distance: 22, azimuthDeg: 180, elevationDeg: 12, lookUp: 4 }),
  side: Object.freeze({ distance: 20, azimuthDeg: -90, elevationDeg: 8, lookUp: 1.5 }),
  topDown: Object.freeze({ distance: 60, azimuthDeg: 180, elevationDeg: 90, lookUp: 0 }),
  bounds: Object.freeze({ min: Object.freeze({ x: -5, y: 0, z: -5 }), max: Object.freeze({ x: 5, y: 5, z: 5 }) }),
});

/**
 * The vehicle's camera offsets, or DEFAULT_CAMERA_OFFSETS when its module declares none.
 * @param {Pick<VehicleModule, 'cameraOffsets'>} vehicleModule
 * @returns {CameraOffsets}
 */
export function cameraOffsetsOf(vehicleModule) {
  return vehicleModule.cameraOffsets ?? DEFAULT_CAMERA_OFFSETS;
}

/**
 * The view a flight starts in (owner decision on #108): chase for the ship, the cockpit for
 * the airplane and any vehicle not decided yet.
 * @param {VehicleId} vehicleId
 * @returns {CameraView}
 */
export function defaultView(vehicleId) {
  return vehicleId === 'ship' ? 'chase' : 'cockpit';
}

/**
 * The radius of the smallest sphere round the local origin that holds the bounds.
 * @param {CameraOffsets['bounds']} bounds
 * @returns {number}
 */
export function boundsRadius(bounds) {
  const { min, max } = bounds;
  return Math.hypot(
    Math.max(Math.abs(min.x), Math.abs(max.x)),
    Math.max(Math.abs(min.y), Math.abs(max.y)),
    Math.max(Math.abs(min.z), Math.abs(max.z)),
  );
}

/**
 * A vector in the vehicle's local frame turned into the world (sim axes), the way three turns
 * a child of the vehicle group: Euler order YXZ with (pitch, -heading, -bank), z flipped.
 * @param {Vec3} v
 * @param {BaseVehicleState} s
 * @returns {Vec3}
 */
function localToWorldDir(v, s) {
  const cb = Math.cos(-s.bank);
  const sb = Math.sin(-s.bank);
  const x1 = v.x * cb - v.y * sb;
  const y1 = v.x * sb + v.y * cb;
  const z1 = v.z;
  const cp = Math.cos(s.pitch);
  const sp = Math.sin(s.pitch);
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const ch = Math.cos(-s.heading);
  const sh = Math.sin(-s.heading);
  const x3 = x1 * ch + z2 * sh;
  const z3 = -x1 * sh + z2 * ch;
  return { x: x3, y: y2, z: -z3 };
}

/**
 * A world point (sim axes) in the vehicle's local frame: the inverse of riding in the vehicle.
 * @param {Vec3} p
 * @param {BaseVehicleState} s
 * @returns {Vec3}
 */
export function toLocal(p, s) {
  // Into three's axes, relative to the vehicle, then undo Ry(-heading), Rx(pitch), Rz(-bank).
  const x0 = p.x - s.pos.x;
  const y0 = p.y - s.pos.y;
  const z0 = -(p.z - s.pos.z);
  const ch = Math.cos(s.heading);
  const sh = Math.sin(s.heading);
  const x1 = x0 * ch + z0 * sh;
  const z1 = -x0 * sh + z0 * ch;
  const cp = Math.cos(-s.pitch);
  const sp = Math.sin(-s.pitch);
  const y2 = y0 * cp - z1 * sp;
  const z2 = y0 * sp + z1 * cp;
  const cb = Math.cos(s.bank);
  const sb = Math.sin(s.bank);
  return { x: x1 * cb - y2 * sb, y: x1 * sb + y2 * cb, z: z2 };
}

/**
 * The lowest a camera may sit at (x, z): the ground or the water surface, plus the clearance.
 * @param {WorldQuery} world
 * @param {number} x
 * @param {number} z
 * @returns {number}
 */
function floorAt(world, x, z) {
  return Math.max(world.heightAt(x, z), WATER_LEVEL) + CAMERA_CLEARANCE;
}

/**
 * An outside camera kept clear of the harbor lighthouse: where it is, or pulled in along its line
 * to the target until the tower is behind it. The tower counts as a circle on the map with no top,
 * since every ship's chase and side line of sight passes below its lamp. Only the ship's chase
 * and side views: the harbor is not drawn in the airplane's world, and top-down looks from above.
 * Pulling in twice changes nothing more.
 * @param {CameraView} view
 * @param {ViewedVehicle} vehicleModule
 * @param {Vec3} pos the camera
 * @param {Vec3} target what it looks at, over the ship's middle
 * @returns {Vec3}
 */
export function clearOfLighthouse(view, vehicleModule, pos, target) {
  if (vehicleModule.id !== 'ship' || (view !== 'chase' && view !== 'side')) return pos;
  const cx = pos.x - target.x;
  const cz = pos.z - target.z;
  const lx = LIGHTHOUSE.x - target.x;
  const lz = LIGHTHOUSE.z - target.z;
  const away = Math.hypot(cx, cz);
  const toTower = Math.hypot(lx, lz);
  const between = Math.abs(Math.atan2(cx * lz - cz * lx, cx * lx + cz * lz));
  const tower = Math.asin(Math.min(1, LIGHTHOUSE_KEEP_OFF / toTower)); // half the angle it fills
  const farthest = toTower - LIGHTHOUSE_KEEP_OFF + LIGHTHOUSE_EASE * Math.max(0, between - tower);
  if (away <= farthest) return pos;
  const k = farthest / away;
  return { x: target.x + k * cx, y: target.y + k * (pos.y - target.y), z: target.z + k * cz };
}

/**
 * Today's camera: the eye riding in the vehicle, looking along its nose, up through its roof.
 * @param {BaseVehicleState} s
 * @param {Vec3} eye
 * @returns {CameraPose}
 */
function cockpitPose(s, eye) {
  const e = localToWorldDir(eye, s);
  const pos = { x: s.pos.x + e.x, y: s.pos.y + e.y, z: s.pos.z + e.z };
  const f = localToWorldDir({ x: 0, y: 0, z: -1 }, s);
  return {
    pos,
    target: { x: pos.x + f.x, y: pos.y + f.y, z: pos.z + f.z },
    up: localToWorldDir({ x: 0, y: 1, z: 0 }, s),
  };
}

/**
 * An outside view on its sphere round the vehicle, climbing over the ground if it must, and
 * pulled in from the lighthouse.
 * @param {CameraView} view
 * @param {ViewedVehicle} vehicleModule
 * @param {BaseVehicleState} s
 * @param {OrbitOffset} o
 * @param {WorldQuery} world
 * @returns {CameraPose}
 */
function orbitPose(view, vehicleModule, s, o, world) {
  const az = s.heading + o.azimuthDeg * DEG;
  /** @param {number} elevDeg */
  const at = (elevDeg) => {
    const horiz = elevDeg >= 90 ? 0 : o.distance * Math.cos(elevDeg * DEG);
    return {
      x: s.pos.x + horiz * Math.sin(az),
      y: s.pos.y + o.distance * Math.sin(Math.min(elevDeg, 90) * DEG),
      z: s.pos.z + horiz * Math.cos(az),
    };
  };
  let elev = o.elevationDeg;
  let pos = at(elev);
  while (pos.y < floorAt(world, pos.x, pos.z) && elev < MAX_ORBIT_ELEVATION_DEG) {
    elev = Math.min(elev + ELEVATION_STEP_DEG, MAX_ORBIT_ELEVATION_DEG);
    pos = at(elev);
  }
  const floor = floorAt(world, pos.x, pos.z);
  if (pos.y < floor) pos = { x: pos.x, y: floor, z: pos.z };

  const target = { x: s.pos.x, y: s.pos.y + o.lookUp, z: s.pos.z };
  pos = clearOfLighthouse(view, vehicleModule, pos, target);
  const fx = target.x - pos.x;
  const fy = target.y - pos.y;
  const fz = target.z - pos.z;
  const fromDownDeg = Math.acos(Math.min(1, Math.max(-1, -fy / Math.hypot(fx, fy, fz)))) / DEG;
  const up = fromDownDeg < NOSE_UP_WITHIN_DEG
    ? { x: Math.sin(s.heading), y: 0, z: Math.cos(s.heading) }
    : { x: 0, y: 1, z: 0 };
  return { pos, target, up };
}

/**
 * Where the camera sits for a view, for one vehicle state. Pure and deterministic: the same
 * view, state, offsets and world give the same pose.
 * @param {CameraView} view
 * @param {BaseVehicleState} vehicleState
 * @param {ViewedVehicle} vehicleModule any vehicle module; one without
 *   `cameraOffsets` gets DEFAULT_CAMERA_OFFSETS
 * @param {WorldQuery} world
 * @returns {CameraPose}
 */
export function cameraPose(view, vehicleState, vehicleModule, world) {
  const o = cameraOffsetsOf(vehicleModule);
  switch (view) {
    case 'cockpit': return cockpitPose(vehicleState, o.cockpit);
    case 'chase': return orbitPose(view, vehicleModule, vehicleState, o.chase, world);
    case 'side': return orbitPose(view, vehicleModule, vehicleState, o.side, world);
    case 'top-down': return orbitPose(view, vehicleModule, vehicleState, o.topDown, world);
    default: throw new Error(`unknown camera view: ${String(view)}`);
  }
}
