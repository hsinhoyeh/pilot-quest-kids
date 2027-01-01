// Home arrow (#60): on the home leg the target card's arrow leads onto the one-way approach.
// Until the plane is on the approach it points at the corridor's far end (on the extended
// centreline, APPROACH.corridorLength before the aim point); once on it (in the corridor, or
// above or on the runway strip from the aim point to the north end), at the runway. So a
// child coming in from a fly-by is led to the corridor first. A scripted child that steers
// by nothing but that arrow must reach the corridor from every landmark, so the co-pilot's
// landing prompts show in every mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { AIRPLANE } from '../js/vehicles/airplane/index.js';
import { TUNING } from '../js/vehicles/airplane/dynamics.js';
import { createCopilot } from '../js/core/copilot.js';
import { DT } from '../js/core/clock.js';
import { APPROACH_FAR_END, HOME_POS, arrow, createMission, missionArrow } from '../js/core/mission.js';
import { stepFlight } from '../js/app/flight.js';
import { APPROACH, approachFrame, approachStart, inApproachCorridor } from '../js/world/approach.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import { RUNWAY, WORLD } from '../js/world/terrain.js';
import { landingPilot } from './support/golden-pilot.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').ControlInput} ControlInput */
/** @typedef {import('../types/contracts.js').CopilotLine} CopilotLine */
/** @typedef {import('../types/contracts.js').CopilotState} CopilotState */
/** @typedef {import('../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../types/contracts.js').PlaneState} PlaneState */

const DEG = Math.PI / 180;
const CTX = { world: WORLD, dt: DT };
const SCRIPT = AIRPLANE.guidance;
const AIM_Z = approachStart(WORLD).pos.z + APPROACH.startDistance;

/** @param {string} id */
function indexOf(id) {
  const i = SCRIPT.mission.findIndex((s) => s.id === id);
  assert.ok(i >= 0, `mission script has step ${id}`);
  return i;
}
/** @param {CopilotState} cs */
const stepId = (cs) => SCRIPT.mission[cs.stepIndex]?.id ?? 'end';

/**
 * @param {import('../types/contracts.js').LandmarkId} target
 * @returns {MissionState}
 */
const homebound = (target) => ({ ...createMission(target), flownBy: true, heading: 'home' });

/**
 * An airborne plane at (x, z) with `heading`, 300 m above the ground.
 * @param {number} x
 * @param {number} z
 * @param {number} heading radians
 * @returns {PlaneState}
 */
function air(x, z, heading) {
  return { ...AIRPLANE.spawn({ pos: { x, y: WORLD.heightAt(x, z) + 300, z }, heading, airborne: true, speed: 55 }), gear: false };
}

// ── Where the arrow points ────────────────────────────────────────────────────────────────

test('home arrow: the far end of the approach corridor is on the extended centreline, corridorLength before the aim point', () => {
  assert.deepEqual(APPROACH_FAR_END, { x: 0, y: 0, z: AIM_Z - APPROACH.corridorLength });
  assert.equal(approachFrame(APPROACH_FAR_END, 0).toAim, APPROACH.corridorLength);
  assert.equal(approachFrame(APPROACH_FAR_END, 0).across, 0);
});

const POINT_CASES = [
  { name: 'outbound: the landmark, wherever the plane is', s: air(0, AIM_Z - 3000, 0), m: createMission('taipei101'), want: 'landmark' },
  { name: 'home, north of the runway: the corridor far end', s: air(2000, 4000, Math.PI), m: homebound('taipei101'), want: 'far' },
  { name: 'home, beside the corridor: the corridor far end', s: air(APPROACH.corridorHalfWidth + 50, AIM_Z - 3000, 0), m: homebound('eiffel'), want: 'far' },
  { name: 'home, on the centreline but facing away: the corridor far end', s: air(0, AIM_Z - 3000, Math.PI), m: homebound('fuji'), want: 'far' },
  { name: 'home, past the corridor far end: the corridor far end', s: air(300, AIM_Z - APPROACH.corridorLength - 500, 0), m: homebound('fuji'), want: 'far' },
  { name: 'home, in the corridor: the runway', s: air(0, AIM_Z - 3000, 0), m: homebound('taipei101'), want: 'runway' },
  { name: 'home, corridor edge angled in: the runway', s: air(-400, AIM_Z - APPROACH.corridorLength + 10, 30 * DEG), m: homebound('liberty'), want: 'runway' },
  { name: 'home, over the runway past the aim point: still the runway', s: air(5, AIM_Z + 300, 0), m: homebound('taipei101'), want: 'runway' },
  // Between the aim point and the runway middle, where the runway is ahead and the far end
  // behind. Past the middle both are behind the plane, so a row there could not tell them apart.
  { name: 'home, rolling out on the runway: still the runway', s: { ...air(0, AIM_Z + 200, 0), onGround: true }, m: homebound('taipei101'), want: 'runway' },
  // B1: over the field but not lined up on the runway, the child must be led to the corridor,
  // or it circles the runway middle.
  { name: 'home, over the field off the runway: the corridor far end', s: air(300, AIM_Z + 300, 0), m: homebound('taipei101'), want: 'far' },
  // The runway-strip clause's bounds: half the runway width either side, the north end of the runway.
  { name: 'home, over the strip just inside its east edge: the runway', s: air(RUNWAY.width / 2 - 2, AIM_Z + 300, 0), m: homebound('taipei101'), want: 'runway' },
  { name: 'home, over the strip just inside its west edge: the runway', s: air(-(RUNWAY.width / 2 - 2), AIM_Z + 300, 0), m: homebound('taipei101'), want: 'runway' },
  { name: 'home, just outside the strip\'s east edge: the corridor far end', s: air(RUNWAY.width / 2 + 2, AIM_Z + 300, 0), m: homebound('taipei101'), want: 'far' },
  { name: 'home, just outside the strip\'s west edge: the corridor far end', s: air(-(RUNWAY.width / 2 + 2), AIM_Z + 300, 0), m: homebound('taipei101'), want: 'far' },
  { name: 'home, over the strip just short of the runway\'s north end: the runway', s: air(20, AIM_Z + RUNWAY.length - APPROACH.aimAlong - 10, 0), m: homebound('taipei101'), want: 'runway' },
  { name: 'home, just past the runway\'s north end, near the centreline: the corridor far end', s: air(20, AIM_Z + RUNWAY.length - APPROACH.aimAlong + 10, 0), m: homebound('taipei101'), want: 'far' },
];
for (const c of POINT_CASES) {
  test(`home arrow: ${c.name}`, () => {
    const lm = LANDMARKS.find((l) => l.id === c.m.target);
    assert.ok(lm);
    const at = { landmark: lm.pos, far: APPROACH_FAR_END, runway: HOME_POS }[c.want];
    assert.ok(at);
    if (c.want !== 'landmark') {
      // The row pins a choice only where the two home targets give different arrows.
      const gap = Math.abs(arrow(c.s, APPROACH_FAR_END) - arrow(c.s, HOME_POS));
      assert.ok(gap > 1, `far end and runway arrows differ here (by ${gap.toFixed(2)}°)`);
    }
    assert.equal(missionArrow(c.m, c.s), arrow(c.s, at));
  });
}

test('home arrow: free fly still has no arrow', () => {
  assert.equal(missionArrow(null, air(0, 0, 0)), null);
});

// ── A child following only the arrow home, in the real sim ────────────────────────────────

/**
 * @param {number} a
 * @returns {number}
 */
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 */
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/**
 * Highest ground within 1500 m ahead on `heading`.
 * @param {PlaneState} s
 * @param {number} heading
 */
function groundAhead(s, heading) {
  let top = WORLD.heightAt(s.pos.x, s.pos.z);
  for (let d = 100; d <= 1500; d += 100) {
    top = Math.max(top, WORLD.heightAt(s.pos.x + Math.sin(heading) * d, s.pos.z + Math.cos(heading) * d));
  }
  return top;
}

/**
 * The arrow-only child for one seed: turns toward wherever the arrow points (bank up to 25°),
 * holds a height above the ground ahead and a cruise speed. It knows nothing about the
 * runway, the approach or the mission state: only the arrow, in degrees. Once the co-pilot
 * talks about landing, it does what the prompts say (landingPilot's speed, gear and flaps)
 * but keeps steering by the arrow.
 * @param {number} seed
 * @returns {(s: PlaneState, stepId: string, arrowDeg: number | null) => ControlInput}
 */
function arrowChild(seed) {
  const rand = rng(seed);
  rand();
  const speed = 56 + 6 * rand();
  const clearance = 150 + 100 * rand();
  return (s, id, arrowDeg) => {
    const heading = s.heading + (arrowDeg ?? 0) * DEG;
    const bankWanted = clamp(1.5 * wrap(heading - s.heading), -25 * DEG, 25 * DEG);
    const bank = clamp((bankWanted - s.bank) / (TUNING.bankRateDeg * DEG * 0.3), -1, 1);
    if (id !== 'headHome') return { ...landingPilot(s, id), bank };
    const vs = clamp(0.1 * (groundAhead(s, heading) + clearance - s.pos.y), -6, 8);
    const pitchWanted = Math.asin(clamp(vs / Math.max(s.speed, 1), -1, 1));
    const pitch = clamp((pitchWanted - s.pitch) / (TUNING.pitchRateDeg * DEG * 0.25), -1, 1);
    const throttle = clamp(speed / TUNING.vMax + 0.05 * (speed - s.speed) + Math.sin(s.pitch), 0, 0.75);
    return { throttle, pitch, bank, flaps: false, gear: false };
  };
}

const PROMPTS = ['cp_slowDown', 'cp_gearDown', 'cp_flaps', 'cp_lineUp'];

for (const lm of LANDMARKS) {
  for (const seed of [1, 2, 3]) {
    test(`arrow-only child, home from ${lm.id} (seed ${seed}): reaches the approach corridor and gets the landing prompts`, () => {
      const pilot = arrowChild(seed);
      const mission = homebound(lm.id);
      // Just past the fly-by, facing away from home (seeds turn it up to ±40° more).
      const away = Math.atan2(lm.pos.x, lm.pos.z) + (seed - 2) * 40 * DEG;
      let s = air(lm.pos.x, lm.pos.z, away);
      /** @type {CopilotState} */
      let cs = { ...createCopilot('mission', 0), stepIndex: indexOf('headHome') };
      /** @type {string[]} */
      const said = [];
      /** @type {number | null} */
      let corridorAt = null;
      for (let i = 0; i < 600 / DT && !PROMPTS.every((k) => said.includes(k)); i++) {
        const out = stepFlight(AIRPLANE, s, cs, pilot(s, stepId(cs), missionArrow(mission, s)), CTX, mission);
        assert.equal(out.bumped, false, `no bump (${stepId(cs)} at ${(i * DT).toFixed(0)} s)`);
        s = /** @type {PlaneState} */ (out.state);
        cs = out.copilot;
        said.push(...out.lines.map((l) => l.key));
        if (corridorAt === null && inApproachCorridor(s)) corridorAt = i * DT;
      }
      const f = approachFrame(s.pos, s.heading);
      const where = `ended at x=${s.pos.x.toFixed(0)}, toAim=${f.toAim.toFixed(0)}, on ${stepId(cs)}`;
      assert.notEqual(corridorAt, null, `reached the approach corridor within 600 s (${where})`);
      for (const k of PROMPTS) assert.ok(said.includes(k), `the co-pilot said ${k} (${where})`);
      assert.ok(f.toAim > -RUNWAY.length, `still short of the runway's far end (${where})`);
    });
  }
}

// B1: a child who is north of the field when it turns for home (an overshoot, a go-around past
// the north end, or a home leg on a slightly different line) must still be led to the
// corridor, not into circles over the runway middle.
const NORTH_STARTS = [
  { x: 0, z: 900, heading: 0, why: 'just overflew the runway northbound' },
  ...[-500, -300, 300, 500].flatMap((x) => [900, 2000].flatMap((z) => [0, Math.PI].map((heading) => ({ x, z, heading, why: 'north of the field' })))),
  ...[-1000, 1000].flatMap((x) => [0, Math.PI].map((heading) => ({ x, z: 5000, heading, why: '5 km north, off the line' }))),
];
for (const p of NORTH_STARTS) {
  for (const seed of [1, 2, 3]) {
    const facing = p.heading === 0 ? 'N' : 'S';
    test(`arrow-only child, home from x=${p.x} z=${p.z} facing ${facing}, ${p.why} (seed ${seed}): reaches the approach corridor within 600 s`, () => {
      const pilot = arrowChild(seed);
      const mission = homebound('taipei101');
      let s = air(p.x, p.z, p.heading);
      /** @type {CopilotState} */
      let cs = { ...createCopilot('mission', 0), stepIndex: indexOf('headHome') };
      let reached = false;
      for (let i = 0; i < 600 / DT && !reached; i++) {
        const out = stepFlight(AIRPLANE, s, cs, pilot(s, stepId(cs), missionArrow(mission, s)), CTX, mission);
        assert.equal(out.bumped, false, `no bump (${stepId(cs)} at ${(i * DT).toFixed(0)} s)`);
        s = /** @type {PlaneState} */ (out.state);
        cs = out.copilot;
        reached = inApproachCorridor(s);
      }
      const f = approachFrame(s.pos, s.heading);
      assert.ok(reached, `reached the approach corridor within 600 s (ended at x=${s.pos.x.toFixed(0)}, toAim=${f.toAim.toFixed(0)})`);
    });
  }
}
