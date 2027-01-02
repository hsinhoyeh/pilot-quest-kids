// test-hook.js — the e2e hook, installed only with ?test=1 (design doc, component 9): the
// flight runs on a manual clock (`advance(seconds)` runs fixed steps and renders once), and
// `snapshot()` and `setPilot(fn)` let a test read the sim and hand the stick to a pilot
// function (the golden pilot). A child never sees it; without the flag nothing is installed.

/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */

/**
 * A pilot: the input for the next fixed step, from the vehicle, the co-pilot's current step
 * id ('end' once the script is finished) and the mission (null in free fly).
 * @typedef {(s: BaseVehicleState, stepId: string, mission: MissionState | null) => ControlInput} TestPilot
 */

/**
 * @typedef {object} TestSnapshot
 * @property {BaseVehicleState} vehicle
 * @property {string} modelId the flying module's modelId: which model is in the air (vehicle models)
 * @property {string} stepId the co-pilot's current step ('end' once finished)
 * @property {string} phase the current step's phase ('done' once finished)
 * @property {MissionState | null} mission
 * @property {number} seconds simulated seconds since the flight started
 * @property {import('../../types/contracts.js').CameraView} view the camera view on screen (#107)
 * @property {import('../../types/contracts.js').CameraPose | null} camera the pose last drawn, null before the first frame
 * @property {{ readonly projection: readonly number[]; readonly worldInverse: readonly number[] } | null} rendered the three camera's matrices after the last render (column-major; three's axes, z = -north)
 * @property {{ readonly mapSize: number; readonly detail: boolean; readonly anisotropy: number } | null} ground the ground map drawn (View.ground): texels per side, whether the detail texture is attached, the anisotropy
 * @property {number | null} patches how many landmark photo patches the ground draws (View.patches, #55); null before the view is up
 * @property {{ readonly shown: boolean; readonly redraws: Readonly<Partial<Record<import('../../types/contracts.js').InstrumentKind, number>>>; readonly readings: import('../../types/contracts.js').DashboardReadings | null } | null} dashboard the cockpit panel (cockpit dashboard design): whether it is on screen, how often each instrument was redrawn, and the readings drawn (null while it is hidden); null for a vehicle without one
 * @property {{ readonly what: import('../../types/contracts.js').BuildingName; readonly at: import('../../types/contracts.js').Vec3; readonly tick: number; readonly holding: boolean } | null} crash the last building crash (building-crash.md): what was hit, where, on which tick, and whether the cartoon moment is still on screen; null before the first. STUB until #265: always null
 */

/**
 * @typedef {object} TestApi
 * @property {(seconds: number) => void} advance runs `seconds` of fixed steps, then renders once
 * @property {() => TestSnapshot} snapshot
 * @property {(pilot: TestPilot | null) => void} setPilot null hands the stick back to the controls
 * @property {(x: number, y: number, w: number, h: number) => number[]} readPixels RGBA bytes of a canvas block, top row first (View.readPixels)
 */

/**
 * Whether this page asked for the hook (`?test=1`).
 * @param {URLSearchParams} params
 * @returns {boolean}
 */
export function testHookWanted(params) {
  return params.get('test') === '1';
}

/**
 * Puts `api` on `win.pqk` when the page asked for it.
 * @param {Window} win
 * @param {URLSearchParams} params
 * @param {TestApi} api
 * @returns {boolean} whether the hook was installed
 */
export function installTestHook(win, params, api) {
  if (!testHookWanted(params)) return false;
  /** @type {Window & { pqk?: TestApi }} */ (win).pqk = api;
  return true;
}

/**
 * The registry for this page: with `?test=1&ship=1` the ship is switched on, so a test could
 * reach the ship card and flight before the real registry offered it (#71; the real one does
 * since #72). Without the test flag the registry is returned untouched, so normal play never
 * sees the override.
 * @param {URLSearchParams} params
 * @param {readonly import('../../types/contracts.js').RegistryEntry[]} registry
 * @returns {readonly import('../../types/contracts.js').RegistryEntry[]}
 */
export function testRegistry(params, registry) {
  if (!testHookWanted(params) || params.get('ship') !== '1') return registry;
  return registry.map((e) => (e.id === 'ship' ? { ...e, available: true } : e));
}
