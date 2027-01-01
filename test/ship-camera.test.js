// The ship's camera views (#108, camera views slice C; feature request #78): the outside views
// tuned for an 80 m × 20 m hull in the harbor and at the four docks (#108); a few poses
// alongside the quay also let the quay and terminal guards run. Every
// threshold here is a literal number written for the harbor as it is drawn (js/view/harbor.js:
// the quay deck's top at 1.2 m with its painted edge strip up to 1.4 m, the terminal 14 m high,
// the lighthouse 25.2 m, the berths), not read from the implementation's constants, so retuning
// the offsets cannot move the goalposts. The poses are projected with the real vendored Three.js
// camera (60° vertical field of view, 16:9 and 4:3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { hullAfloat } from './support/ship-hull.js';

register('./support/three-hook.js', import.meta.url);

const THREE = await import('three');
const { VIEWS, cameraPose, defaultView } = await import('../js/core/camera.js');
const { SHIP } = await import('../js/vehicles/ship/index.js');
const { SHIP_PADS } = await import('../js/world/ship-pads.js');
const { HARBOR_SPAWN, WATER_LEVEL, WORLD } = await import('../js/world/terrain.js');

/** @typedef {import('../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../types/contracts.js').Vec3} Vec3 */

const DEG = Math.PI / 180;
/** The straight west coast's waterline (m, x), as drawn. */
const SHORE_X = -10048.5;
/** The hull's own half-extents (m): 80 m long, 20 m wide, keel at -4 m, mast top at 25 m. */
const HULL = { halfBeam: 10, halfLength: 40, keel: -4, mast: 25 };

/** @param {Vec3} pos @param {number} heading @returns {BaseVehicleState} */
const at = (pos, heading) => ({ pos, heading, pitch: 0, bank: 0, speed: 0, onGround: true, tick: 0 });

/**
 * The camera a pose gives, as the view sets it up: position, up, lookAt(target), 60° vertical.
 * @param {import('../types/contracts.js').CameraPose} p
 * @param {number} aspect
 */
function poseCamera(p, aspect) {
  const c = new THREE.PerspectiveCamera(60, aspect, 0.3, 30000);
  c.position.set(p.pos.x, p.pos.y, -p.pos.z);
  c.up.set(p.up.x, p.up.y, -p.up.z);
  c.lookAt(p.target.x, p.target.y, -p.target.z);
  c.updateMatrixWorld();
  c.updateProjectionMatrix();
  return c;
}

/**
 * Where the hull sits in a view: the origin's height down the picture (0 top, 1 bottom) and
 * the largest |ndc| any hull corner reaches on each axis, with the camera's own projection.
 * @param {string} view
 * @param {BaseVehicleState} s
 * @param {number} aspect
 */
function framing(view, s, aspect) {
  const c = poseCamera(cameraPose(/** @type {any} */ (view), s, SHIP, WORLD), aspect);
  /** @param {number} x @param {number} y @param {number} z */
  const project = (x, y, z) => new THREE.Vector3(x, y, -z).project(c);
  const o = project(s.pos.x, s.pos.y, s.pos.z);
  let maxX = 0;
  let maxY = 0;
  let lowest = 0;
  let highest = 1;
  let minNx = Infinity;
  let maxNx = -Infinity;
  const cos = Math.cos(s.heading);
  const sin = Math.sin(s.heading);
  for (const lx of [-HULL.halfBeam, HULL.halfBeam]) {
    for (const ly of [HULL.keel, HULL.mast]) {
      for (const lz of [-HULL.halfLength, HULL.halfLength]) {
        // local x right, nose along -z; heading clockwise from north (sim x east, z north)
        const q = project(s.pos.x + lx * cos - lz * sin, s.pos.y + ly, s.pos.z - lx * sin - lz * cos);
        maxX = Math.max(maxX, Math.abs(q.x));
        maxY = Math.max(maxY, Math.abs(q.y));
        lowest = Math.max(lowest, (1 - q.y) / 2);
        highest = Math.min(highest, (1 - q.y) / 2);
        minNx = Math.min(minNx, q.x);
        maxNx = Math.max(maxNx, q.x);
      }
    }
  }
  // width and height of the hull's bounding box, as fractions of the picture's width and height
  return { originDown: (1 - o.y) / 2, maxX, maxY, lowest, highest, wide: (maxNx - minNx) / 2, tall: lowest - highest };
}

/**
 * The ship alongside the quay, afloat: bow north and bow south with the hull 1 m off the
 * waterline (centre 11 m off) at three places along it, and two poses 22 m off, a little off
 * the line of the quay (heading 195 and 165 degrees), from which an outside camera reaches the
 * quay deck (chase, from z -5650) and the terminal (side, from z -5550). No dock or harbor
 * spawn pose reaches either (BY_LIGHTHOUSE, below, reaches the lighthouse). Every one is checked
 * afloat in the test below.
 * @type {{ label: string, s: BaseVehicleState }[]}
 */
const QUAYSIDE = [
  ...[-5500, -5650, -5400].flatMap((z) => [0, Math.PI].map((h) => ({
    label: `quayside z ${z} hdg ${h.toFixed(2)}`, s: at({ x: SHORE_X - 11, y: WATER_LEVEL, z }, h),
  }))),
  { label: 'quayside z -5650 hdg 195deg', s: at({ x: SHORE_X - 22, y: WATER_LEVEL, z: -5650 }, 195 * DEG) },
  { label: 'quayside z -5550 hdg 165deg', s: at({ x: SHORE_X - 22, y: WATER_LEVEL, z: -5550 }, 165 * DEG) },
];

/**
 * 17 m off the quay, heading 345 degrees: the lighthouse stands where the chase camera would (#161).
 * Afloat by the ship's own eight hull points, but a corner of the full 80 m x 20 m box, where the
 * bow and stern taper, reaches over land, so it is not one of PLACES.
 * @type {{ label: string, s: BaseVehicleState }}
 */
const BY_LIGHTHOUSE = { label: 'quayside z -5546 hdg 345deg', s: at({ x: SHORE_X - 17, y: WATER_LEVEL, z: -5546 }, 345 * DEG) };

/** The one QUAYSIDE pose whose side camera has the lighthouse between it and the ship. */
const ABEAM_OF_LIGHTHOUSE = 'quayside z -5650 hdg 3.14';

/** Every place the ship is judged: the harbor spawn and each dock, both ways along the quay, and alongside the quay. */
const PLACES = [
  { label: 'harbor spawn', s: at(HARBOR_SPAWN.pos, HARBOR_SPAWN.heading) },
  ...SHIP_PADS.flatMap((pad) => [0, Math.PI].map((h) => ({
    label: `dock ${pad.landmarkId} hdg ${h.toFixed(2)}`, s: at(pad.dockPos, pad.dockHeading + h),
  }))),
  ...QUAYSIDE,
];

test('every judged place is afloat: all nine hull points are on water', () => {
  for (const { label, s } of PLACES) {
    // The 80 m x 20 m hull's corners and mid points, written out: local x right, z along the
    // nose (-z is the bow), rotated by the heading as in framing() (heading clockwise from north).
    const cos = Math.cos(s.heading);
    const sin = Math.sin(s.heading);
    for (const [lx, lz] of /** @type {[number, number][]} */ ([[-10, -40], [0, -40], [10, -40], [-10, 0], [0, 0], [10, 0], [-10, 40], [0, 40], [10, 40]])) {
      const x = s.pos.x + lx * cos - lz * sin;
      const z = s.pos.z - lx * sin - lz * cos;
      assert.ok(WORLD.isWater(x, z), `${label}: hull point (${lx}, ${lz}) at x ${x.toFixed(1)}, z ${z.toFixed(1)} is not on water`);
    }
  }
});

test('the lighthouse pose is afloat: all eight of the ship\'s hull points are on water', () => {
  assert.ok(hullAfloat(WORLD, BY_LIGHTHOUSE.s));
});

test('the ship starts in the chase view', () => {
  assert.equal(defaultView('ship'), 'chase');
});

test('chase: the hull sits in the lower third of the picture, whole, at every dock, the harbor and alongside the quay', () => {
  for (const aspect of [16 / 9, 4 / 3]) {
    for (const { label, s } of [...PLACES, BY_LIGHTHOUSE]) {
      const f = framing('chase', s, aspect);
      assert.ok(f.originDown >= 0.68 && f.originDown <= 0.80, `${label} @${aspect.toFixed(2)}: hull origin ${(f.originDown * 100).toFixed(0)}% down, want 68..80%`);
      assert.ok(f.maxX <= 0.6, `${label}: the hull's width fills at most 60% of the half-width (${f.maxX.toFixed(2)})`);
      assert.ok(f.maxY <= 0.95, `${label}: the whole hull, mast and keel inside the picture (${f.maxY.toFixed(2)})`);
    }
  }
});

test('chase: the hull is a clear shape, not a speck: its mast-to-keel height is at least 20% of the picture', () => {
  for (const { label, s } of [...PLACES, BY_LIGHTHOUSE]) {
    const f = framing('chase', s, 16 / 9);
    assert.ok(f.lowest - f.highest >= 0.2, `${label}: ${(100 * (f.lowest - f.highest)).toFixed(0)}% of the picture`);
  }
});

test('side and top-down keep the whole hull in the picture at every dock, the harbor and alongside the quay, at 16:9 and 4:3', () => {
  let abeam = 0;
  for (const view of ['side', 'top-down']) {
    for (const aspect of [16 / 9, 4 / 3]) {
      for (const { label, s } of PLACES) {
        // Bow south 11 m off the quay with the lighthouse straight abeam, the side camera stands
        // between the hull and the tower, too near for the whole hull (owner decision, #161); what
        // it must do there is in test/camera-lighthouse.test.js.
        if (view === 'side' && label === ABEAM_OF_LIGHTHOUSE) { abeam++; continue; }
        const f = framing(view, s, aspect);
        assert.ok(f.maxX <= 0.95 && f.maxY <= 0.95, `${view} ${label} @${aspect.toFixed(2)}: hull inside the picture (${f.maxX.toFixed(2)}, ${f.maxY.toFixed(2)})`);
      }
    }
  }
  assert.equal(abeam, 2, 'one pose is left out, once per aspect');
});

test('side and top-down: the hull is a clear shape, its longer picture side at least 25% of that side of the picture', () => {
  for (const view of ['side', 'top-down']) {
    for (const aspect of [16 / 9, 4 / 3]) {
      for (const { label, s } of PLACES) {
        const f = framing(view, s, aspect);
        const longer = Math.max(f.wide, f.tall);
        assert.ok(longer >= 0.25, `${view} ${label} @${aspect.toFixed(2)}: ${(100 * longer).toFixed(0)}% of the picture, want at least 25%`);
      }
    }
  }
});

test('docked bow south, the side camera is inland of the waterline, 80..110 m east of it and 15..25 m above the water', () => {
  for (const pad of SHIP_PADS) {
    const p = cameraPose('side', at(pad.dockPos, Math.PI), SHIP, WORLD);
    const east = p.pos.x - SHORE_X;
    assert.ok(east >= 80 && east <= 110, `${pad.landmarkId}: ${east.toFixed(1)} m inland of the waterline`);
    const up = p.pos.y - WATER_LEVEL;
    assert.ok(up >= 15 && up <= 25, `${pad.landmarkId}: ${up.toFixed(1)} m up`);
    assert.ok(Math.abs(p.pos.z - pad.dockPos.z) < 2, `${pad.landmarkId}: abeam of the ship`);
  }
});

test('docked bow north, the side camera is out over the water, off the quay', () => {
  for (const pad of SHIP_PADS) {
    const p = cameraPose('side', at(pad.dockPos, 0), SHIP, WORLD);
    assert.ok(p.pos.x < SHORE_X - 80, `${pad.landmarkId}: ${(SHORE_X - p.pos.x).toFixed(0)} m off the waterline`);
  }
});

test('no outside camera at a dock, the harbor or alongside the quay is inside the quay, a berth, the terminal or a landmark pad', () => {
  // How often each guard's branch ran: a guard that never runs proves nothing.
  const ran = { deck: 0, terminal: 0, lighthouse: 0 };
  /** @param {{ x: number; z: number }} p */
  const besideLighthouse = (p) => p.x >= SHORE_X + 4 && p.x <= SHORE_X + 12 && Math.abs(p.z - (-5500 - 150)) <= 4;
  for (const view of VIEWS) {
    if (view === 'cockpit') continue;
    for (const { label, s } of [...PLACES, BY_LIGHTHOUSE]) {
      const p = cameraPose(view, s, SHIP, WORLD).pos;
      const onQuayStrip = p.x >= SHORE_X && p.x <= SHORE_X + 45 && Math.abs(p.z + 5500) <= 160;
      const onBerth = p.x >= SHORE_X && p.x <= SHORE_X + 25 && SHIP_PADS.some((pad) => Math.abs(p.z - pad.dockPos.z) <= 55);
      // The deck is 1.2 m high and its painted edge strip 1.4 m: clear the higher, by 1 m.
      if (onQuayStrip || onBerth) ran.deck++;
      if (onQuayStrip || onBerth) assert.ok(p.y >= 1.4 + 1, `${view} ${label}: ${p.y.toFixed(1)} m is inside or on the deck (edge strip top 1.4 m)`);
      const inTerminal = p.x >= SHORE_X + 58 && p.x <= SHORE_X + 97 && Math.abs(p.z + 5500) <= 52;
      if (inTerminal) ran.terminal++;
      if (inTerminal) assert.ok(p.y >= 14 + 1, `${view} ${label}: inside the terminal (14 m)`);
      // The lighthouse (a 6 m square tower, top at 25.2 m, 5 to 11 m inland of the waterline, 150 m
      // south of the quay's middle): the camera is neither in it nor within 1 m of it below its top.
      // The camera pulls in before it gets there (#161), so the guard counts the poses whose plain
      // orbit spot (chase: 110 m behind at 12 degrees, so 107.6 m on the map) is in or beside the tower.
      const nearLighthouse = besideLighthouse(p);
      const behind = { x: s.pos.x - 107.6 * Math.sin(s.heading), z: s.pos.z - 107.6 * Math.cos(s.heading) };
      if (view === 'chase' && besideLighthouse(behind)) ran.lighthouse++;
      if (nearLighthouse) assert.ok(p.y >= 25.2 + 1, `${view} ${label}: ${p.y.toFixed(1)} m is inside or beside the lighthouse (top 25.2 m)`);
      // The landmark stands 248 m inland of the waterline: the camera never gets within 100 m of it.
      for (const pad of SHIP_PADS) {
        assert.ok(Math.hypot(p.x - pad.pos.x, p.z - pad.pos.z) >= 100, `${view} ${label}: within 100 m of the ${pad.landmarkId} model`);
      }
      // And always clear of the ground and the sea.
      assert.ok(p.y >= Math.max(WORLD.heightAt(p.x, p.z), WATER_LEVEL) + 1 - 1e-9, `${view} ${label}: above the ground`);
    }
  }
  assert.ok(ran.deck > 0, 'the deck guard ran for at least one pose');
  assert.ok(ran.terminal > 0, 'the terminal guard ran for at least one pose');
  assert.ok(ran.lighthouse > 0, 'the lighthouse guard ran for at least one pose');
});
