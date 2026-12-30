// The keys a model may override, per vehicle: the one allowlist test/models.test.js ("feel only")
// and test/models-feel-keys.test.js (one case per key) both read. Each is a Record over the
// interface's keys, so `tsc` fails when PlaneFeel or ShipFeel gains a key that is not listed here
// (a missing property) or when a key listed here is not in the interface (an excess property).

/** @type {Record<keyof import('../../types/contracts.js').PlaneFeel, true>} */
const PLANE = { vMax: true, speedTau: true, pitchRateDeg: true, bankRateDeg: true, kTurn: true };
/** @type {Record<keyof import('../../types/contracts.js').ShipFeel, true>} */
const SHIP = { vMax: true, speedTau: true, maxTurnDeg: true, steerFloor: true, rudderRate: true, heelMaxDeg: true };

export const FEEL_KEYS = /** @type {const} */ ({
  airplane: /** @type {readonly string[]} */ (Object.keys(PLANE)),
  ship: /** @type {readonly string[]} */ (Object.keys(SHIP)),
});
