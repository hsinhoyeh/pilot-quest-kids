// Mission (design doc, Test strategy §4): target choice, arrow, fly-by and stamp award,
// plus a seeded Node run where the real airplane flies through a landmark.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  arrow, createMission, flybyLandmark, missionArrow, missionStep, pickTarget, stampAward, targetPos,
} from '../js/core/mission.js';
import { stepMission } from '../js/app/flight.js';
import { DT } from '../js/core/clock.js';
import { NEUTRAL_INPUT } from '../js/core/input-map.js';
import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { LANDMARKS, ORDER } from '../js/world/landmarks.js';
import { WORLD } from '../js/world/terrain.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').SimEvent} SimEvent */

const DEG = Math.PI / 180;
const TAIPEI = LANDMARKS[0];
assert.ok(TAIPEI);

/**
 * @param {Partial<BaseVehicleState>} [over]
 * @returns {BaseVehicleState}
 */
function plane(over = {}) {
  return { pos: { x: 0, y: 100, z: 0 }, heading: 0, pitch: 0, bank: 0, speed: 60, onGround: false, tick: 0, ...over };
}

test('pickTarget: the first unstamped landmark in ORDER, looping when all are stamped', () => {
  assert.equal(pickTarget([], ORDER), ORDER[0]);
  assert.equal(pickTarget([ORDER[0] ?? ''], ORDER), ORDER[1]);
  assert.equal(pickTarget([ORDER[1] ?? ''], ORDER), ORDER[0], 'skips only stamped ones');
  assert.equal(pickTarget(['not-a-landmark'], ORDER), ORDER[0], 'unknown stamps are ignored');
  assert.equal(pickTarget([...ORDER], ORDER), ORDER[ORDER.length % ORDER.length], 'all stamped: loops');
  const next = pickTarget([...ORDER, 'extra'], ORDER);
  assert.ok(ORDER.includes(next), 'looping still returns a real landmark');
  assert.equal(pickTarget([], []), 'taipei101', 'empty order has a safe default');
});

test('arrow bearing table: target ahead, left, right, behind → 0, -90, +90, 180 (±1°)', () => {
  const s = plane();
  const table = [
    [{ x: 0, y: 0, z: 1000 }, 0],
    [{ x: -1000, y: 0, z: 0 }, -90],
    [{ x: 1000, y: 0, z: 0 }, 90],
    [{ x: 0, y: 0, z: -1000 }, 180],
  ];
  for (const [target, want] of table) {
    const got = arrow(s, /** @type {any} */ (target));
    assert.ok(Math.abs(got - /** @type {number} */ (want)) <= 1, `${JSON.stringify(target)}: ${got} vs ${want}`);
  }
});

test('arrow: follows the heading and stays within -180..180', () => {
  const east = { x: 1000, y: 0, z: 0 };
  assert.ok(Math.abs(arrow(plane({ heading: 90 * DEG }), east)) <= 1, 'facing east, east is ahead');
  assert.ok(Math.abs(arrow(plane({ heading: 180 * DEG }), east) - -90) <= 1, 'facing south, east is on the left');
  for (let h = -720; h <= 720; h += 37) {
    const a = arrow(plane({ heading: h * DEG }), { x: 300, y: 0, z: -800 });
    assert.ok(a >= -180 && a <= 180, `heading ${h}: ${a}`);
  }
});

test('fly-by fires once inside the radius and below the max altitude, then targets home', () => {
  const m0 = createMission('taipei101');
  const at = (/** @type {number} */ dx, /** @type {number} */ y) =>
    plane({ pos: { x: TAIPEI.pos.x + dx, y, z: TAIPEI.pos.z } });

  assert.equal(missionStep(m0, at(TAIPEI.radius + 1, 50)), m0, 'outside the radius: nothing');
  assert.equal(missionStep(m0, at(0, TAIPEI.flybyAltMax + 1)), m0, 'too high: nothing');
  assert.equal(missionStep(m0, plane({ ...at(0, 0), onGround: true })), m0, 'on the ground: nothing');

  const m1 = missionStep(m0, at(TAIPEI.radius - 1, TAIPEI.flybyAltMax));
  assert.deepEqual(m1, { target: 'taipei101', flownBy: true, heading: 'home', awarded: null });
  assert.equal(missionStep(m1, at(0, 50)), m1, 'fires only once');
  assert.deepEqual(targetPos(m1), { x: 0, y: 0, z: 0 }, 'now the arrow points home');
  assert.deepEqual(targetPos(m0), TAIPEI.pos);
  assert.equal(m0.flownBy, false, 'input is not mutated');
});

test('flybyLandmark: names the landmark on the step the fly-by fires, never otherwise', () => {
  const m0 = createMission('eiffel');
  const m1 = { ...m0, flownBy: true, heading: /** @type {const} */ ('home') };
  assert.equal(flybyLandmark(m0, m1)?.id, 'eiffel');
  assert.equal(flybyLandmark(m1, m1), null);
  assert.equal(flybyLandmark(m0, m0), null);
  assert.equal(flybyLandmark(null, null), null, 'free fly has no fly-by');
});

test('stampAward only after a soft touchdown that follows a fly-by, and null in free mode', () => {
  const down = /** @type {SimEvent[]} */ ([{ type: 'touchdown', soft: true }]);
  const bump = /** @type {SimEvent[]} */ ([{ type: 'bump', reason: 'hard-landing' }]);
  const m0 = createMission('fuji');
  const m1 = { ...m0, flownBy: true, heading: /** @type {const} */ ('home') };
  assert.equal(stampAward(m1, down), 'fuji');
  assert.equal(stampAward(m0, down), null, 'no fly-by yet');
  assert.equal(stampAward(m1, []), null, 'no touchdown');
  assert.equal(stampAward(m1, bump), null, 'a bump is not a touchdown');
  assert.equal(stampAward(null, down), null, 'free fly');
  assert.equal(stampAward({ ...m1, awarded: 'fuji' }, down), null, 'awarded once');
});

test('after the stamp is awarded the mission never re-arms: no second fly-by, no second award (#132)', () => {
  const fuji = LANDMARKS.find((l) => l.id === 'fuji');
  assert.ok(fuji);
  const over = plane({ pos: { x: fuji.pos.x, y: fuji.pos.y + 50, z: fuji.pos.z } });
  const far = plane({ pos: { x: 9000, y: 500, z: 9000 } });
  const grounded = plane({ pos: { x: 0, y: 0, z: 0 }, onGround: true, speed: 0 });
  const down = /** @type {SimEvent[]} */ ([{ type: 'touchdown', soft: true }]);
  const done = /** @type {import('../types/contracts.js').MissionState} */ ({ target: 'fuji', flownBy: true, heading: 'home', awarded: 'fuji' });

  // missionStep leaves an awarded mission untouched (same object) wherever the plane is.
  for (const state of [over, far, grounded]) assert.equal(missionStep(done, state), done);

  // The whole flow: fly-by, soft touchdown (the one award), then everything again.
  const fresh = createMission('fuji');
  const a = stepMission(fresh, over, []);
  assert.equal(a.flyby?.id, 'fuji');
  assert.equal(a.award, null);
  const b = stepMission(a.mission, grounded, down);
  assert.equal(b.award, 'fuji');
  assert.deepEqual(b.mission, done);
  /** @type {[BaseVehicleState, SimEvent[]][]} */
  const rest = [[far, []], [over, []], [over, down], [grounded, down], [far, down]];
  for (const [state, events] of rest) {
    const again = stepMission(b.mission, state, events);
    assert.equal(again.flyby, null);
    assert.equal(again.award, null);
    assert.deepEqual(again.mission, done);
  }
});

test('free fly: no mission means no arrow, no fly-by and no award', () => {
  assert.equal(missionArrow(null, plane()), null);
  assert.equal(missionArrow(createMission('taipei101'), plane()) === null, false);
});

test('seeded run: the real airplane flies through a landmark and the fly-by fires once', () => {
  const rand = rng(20270102);
  for (let run = 0; run < 3; run++) {
    const id = ORDER[Math.floor(rand() * ORDER.length)];
    const lm = LANDMARKS.find((l) => l.id === id);
    assert.ok(lm && id);
    // Start 1.5-2.5 km out on a seeded bearing, aimed at a point inside the radius, at
    // 270 m: above the highest hill (about 231 m) and below the fly-by ceiling (300 m).
    const out = 1500 + rand() * 1000;
    const angle = rand() * 2 * Math.PI;
    const aimX = lm.pos.x + (rand() - 0.5) * lm.radius;
    const aimZ = lm.pos.z + (rand() - 0.5) * lm.radius;
    const start = { x: lm.pos.x + Math.sin(angle) * out, y: 270, z: lm.pos.z + Math.cos(angle) * out };
    const heading = Math.atan2(aimX - start.x, aimZ - start.z);

    let s = /** @type {import('../types/contracts.js').PlaneState} */ (
      AIRPLANE.spawn({ pos: start, heading, airborne: true, speed: 60 }));
    let m = createMission(id);
    let fires = 0;
    let bestAlt = Infinity;
    // Run the full 90 s, past the fly-by, so a second fire would be counted.
    for (let i = 0; i < 90 / DT; i++) {
      s = AIRPLANE.step(s, { ...NEUTRAL_INPUT, throttle: 0.7 }, { world: WORLD, dt: DT }).state;
      const next = missionStep(m, s);
      if (flybyLandmark(m, next)) fires++;
      m = next;
      bestAlt = Math.min(bestAlt, s.pos.y);
    }
    assert.equal(fires, 1, `run ${run} (${id}): fly-by fired exactly once`);
    assert.ok(m.flownBy, `run ${run} (${id}): fly-by registered`);
    assert.equal(m.heading, 'home');
    assert.ok(bestAlt <= lm.flybyAltMax + lm.pos.y);
  }
});
