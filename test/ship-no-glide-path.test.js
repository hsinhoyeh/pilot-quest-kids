// The ship never shows the glide-path hoops (#130). The ship fits the 60,000 triangle budget
// only because those hoops stay hidden (60,216 in the high tier with them shown, 55,608 hidden), so a stepped ship state must
// never count as "in the approach corridor": it is always onGround, whatever the world says.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP } from '../js/vehicles/ship/index.js';
import { TUNING } from '../js/vehicles/ship/dynamics.js';
import { WORLD } from '../js/world/terrain.js';
import { inApproachCorridor } from '../js/world/approach.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';

/** @typedef {import('../types/contracts.js').ShipState} ShipState */

const ship = /** @type {import('../types/contracts.js').VehicleModule<ShipState>} */ (SHIP);

/** A world that is open sea everywhere, so the ship can sail where the real world has land. */
const SEA = { ...WORLD, isWater: () => true, distanceToShore: () => 5000 };

/**
 * A ship 3,000 m south of the runway's aim point on the centreline, facing the runway, with the
 * flag under test. Literals: the corridor is 6,000 m long, 600 m each side, 45 degrees of heading.
 * @param {boolean} onGround
 * @returns {ShipState}
 */
function inCorridor(onGround) {
  return { pos: { x: 0, y: -1, z: -3400 }, heading: 0, pitch: 0, bank: 0, speed: 5, onGround, tick: 0, throttle: 0, rudder: 0 };
}

test('control: the marker shows for an airborne state at that pose and not for a grounded one', () => {
  assert.equal(inApproachCorridor(inCorridor(false)), true);
  assert.equal(inApproachCorridor(inCorridor(true)), false);
});

test('control: the corridor edges, 600 m either side and from 401 m to 6,400 m south of the runway start', () => {
  const at = (/** @type {number} */ x, /** @type {number} */ z) => inApproachCorridor({ ...inCorridor(false), pos: { x, y: -1, z } });
  for (const [x = 0, z = 0] of [[-600, -3400], [600, -3400], [0, -6400], [0, -401]]) assert.equal(at(x, z), true, `${x} ${z}`);
  for (const [x = 0, z = 0] of [[-601, -3400], [601, -3400], [0, -6401], [0, -400]]) assert.equal(at(x, z), false, `${x} ${z}`);
});

test('a ship stepped inside the corridor stays onGround at any speed and rudder, so the hoops never show', () => {
  for (const bank of [0, 0.5]) {
    /** @type {ShipState} */
    let s = { ...inCorridor(true), speed: TUNING.vMax };
    for (let i = 0; i < 300; i++) {
      s = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1, bank }, { world: SEA, dt: DT }).state;
      assert.equal(s.onGround, true, `bank ${bank} tick ${s.tick}`);
      assert.equal(inApproachCorridor(s), false, `bank ${bank} tick ${s.tick}`);
    }
    assert.ok(s.pos.z > -3400, `bank ${bank}: the ship moved north`);
  }
});

test('the real world has no water in the corridor, so a real ship never gets there', () => {
  let water = 0;
  for (let z = -6400; z < -400; z += 25) {
    for (let x = -600; x <= 600; x += 25) if (WORLD.isWater(x, z)) water++;
  }
  assert.equal(water, 0);
});
