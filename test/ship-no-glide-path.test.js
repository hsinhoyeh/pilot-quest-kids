// The ship never shows the glide-path hoops (#130). The ship fits the 60,000 triangle budget
// only because those hoops stay hidden (60,216 with them shown), so a stepped ship state must
// never count as "in the approach corridor": it is always onGround, whatever the world says.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SHIP } from '../js/vehicles/ship/index.js';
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

test('a ship stepped inside the corridor stays onGround, so the hoops never show', () => {
  let s = inCorridor(true);
  for (let i = 0; i < 300; i++) {
    const r = ship.step(s, { ...NEUTRAL_INPUT, throttle: 1 }, { world: SEA, dt: DT });
    s = r.state;
    assert.equal(s.onGround, true, `tick ${s.tick}`);
    assert.equal(inApproachCorridor(s), false, `tick ${s.tick}`);
  }
  assert.ok(s.pos.z > -3400, 'the ship moved north within the corridor');
});

test('the real world has no water in the corridor, so a real ship never gets there', () => {
  let water = 0;
  for (let z = -6400; z < -400; z += 25) {
    for (let x = -600; x <= 600; x += 25) if (WORLD.isWater(x, z)) water++;
  }
  assert.equal(water, 0);
});
