// The painted ground's layout (map look design, Test strategy §2, slice G2): roads, the river,
// towns, patch slots and the keep-out clearances. Expected values are literals from the design.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { KEEP_OUTS, PATCH_SLOTS, clearOf, distanceToPolyline, groundLayout } from '../js/world/ground-layout.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import { HARBOR, RUNWAY, WATER_LEVEL, WORLD, heightAt, isWater } from '../js/world/terrain.js';

/** @typedef {import('../types/contracts.js').KeepOut} KeepOut */
/** @typedef {readonly [number, number]} Point */

const layout = groundLayout(WORLD);

/** The design's nine edges, measured on today's world (decision 3), outward from home. */
const EDGES = [
  'home-taipei101', 'taipei101-sydney', 'home-eiffel', 'eiffel-bigben', 'eiffel-greatwall',
  'bigben-liberty', 'liberty-harbor', 'home-pyramids', 'pyramids-fuji',
];

/**
 * @param {string} id
 * @returns {{ x: number; z: number }}
 */
function landmark(id) {
  const l = LANDMARKS.find((m) => m.id === id);
  assert.ok(l, id);
  return l.pos;
}

/**
 * @param {string} from
 * @param {string} to
 */
function road(from, to) {
  const r = layout.roads.find((q) => q.from === from && q.to === to);
  assert.ok(r, `${from}-${to}`);
  return r;
}

/**
 * A polyline sampled every `step` metres (ends included), with the unit normal of its segment.
 * @param {readonly Point[]} points
 * @param {number} [step]
 */
function sample(points, step = 5) {
  /** @type {{ x: number; z: number; nx: number; nz: number; s: number }[]} */
  const out = [];
  let s = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, az] = /** @type {Point} */ (points[i]);
    const [bx, bz] = /** @type {Point} */ (points[i + 1]);
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / step));
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, nx: -(bz - az) / len, nz: (bx - ax) / len, s: s + len * t });
    }
    s += len;
  }
  return out;
}

/**
 * The samples of a stroke: the centreline and both edges.
 * @param {readonly Point[]} points
 * @param {number} halfWidth
 */
function stroke(points, halfWidth) {
  return sample(points).flatMap((p) => [-halfWidth, 0, halfWidth].map((o) => ({ x: p.x + p.nx * o, z: p.z + p.nz * o })));
}

/**
 * @param {import('../types/contracts.js').KeepOutKind[]} kinds
 */
const zones = (...kinds) => KEEP_OUTS.filter((k) => kinds.includes(k.kind));

test('clearOf: outside every zone by at least the margin', () => {
  const circle = /** @type {KeepOut} */ ({ kind: 'pad', shape: 'circle', x: 0, z: 0, r: 100 });
  const rect = /** @type {KeepOut} */ ({ kind: 'harbor', shape: 'rect', x0: 0, z0: 0, x1: 10, z1: 20 });
  assert.equal(clearOf([circle], 111, 0, 10), true);
  assert.equal(clearOf([circle], 109, 0, 10), false);
  assert.equal(clearOf([circle], 50, 0, 0), false);
  assert.equal(clearOf([rect], 13, 24, 5), true, 'corner distance 5');
  assert.equal(clearOf([rect], 13, 23, 5), false);
  assert.equal(clearOf([rect], 5, 5, 0), false);
});

test('distanceToPolyline: the nearest segment, ends included', () => {
  /** @type {Point[]} */
  const line = [[0, 0], [10, 0], [10, 10]];
  assert.equal(distanceToPolyline(line, 5, 3), 3);
  assert.equal(distanceToPolyline(line, 14, 5), 4);
  assert.equal(distanceToPolyline(line, -3, -4), 5);
});

test('roads form a spanning tree over home, the eight landmarks and the harbor', () => {
  assert.deepEqual(layout.roads.map((r) => `${r.from}-${r.to}`).sort(), [...EDGES].sort());
  const reached = new Set(['home']);
  for (let i = 0; i < layout.roads.length; i++) {
    for (const r of layout.roads) if (reached.has(r.from) || reached.has(r.to)) reached.add(r.from).add(r.to);
  }
  assert.equal(reached.size, 10);
  for (const r of layout.roads) assert.equal(r.width, 24);
});

test('roads are gentle polylines: no corner sharper than 60°', () => {
  for (const r of layout.roads) {
    for (let i = 1; i + 1 < r.points.length; i++) {
      const [a, b, c] = /** @type {[Point, Point, Point]} */ ([r.points[i - 1], r.points[i], r.points[i + 1]]);
      const turn = Math.abs(Math.atan2(
        (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]),
        (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]),
      ));
      assert.ok(turn <= Math.PI / 3, `${r.from}-${r.to} turns ${(turn * 180) / Math.PI}° at ${b}`);
    }
  }
});

test('no road is inside the runway, a pad, the harbor or a ship pad, at its full width', () => {
  const ko = zones('runway', 'pad', 'harbor', 'ship-pad');
  for (const r of layout.roads) {
    for (const p of stroke(r.points, r.width / 2)) {
      assert.ok(clearOf(ko, p.x, p.z, 0), `${r.from}-${r.to} at (${p.x}, ${p.z})`);
    }
  }
});

test('only one straight access road enters the home field, to the apron 150 m east of the runway', () => {
  const home = zones('home');
  for (const r of layout.roads) {
    const inside = stroke(r.points, r.width / 2).filter((p) => !clearOf(home, p.x, p.z, 0));
    if (r.from !== 'home') {
      assert.equal(inside.length, 0, `${r.from}-${r.to} enters the home field`);
      continue;
    }
    assert.deepEqual(r.points[0], [150, 0], 'starts at the apron');
    for (const p of inside) {
      assert.ok(Math.abs(p.z) <= r.width / 2 && p.x >= 150 - 1e-9, `off the access road at (${p.x}, ${p.z})`);
      assert.ok(p.x > RUNWAY.width / 2 + 60, 'never onto the runway zone');
    }
  }
});

test("each road ends on its pad's edge circle, and starts on it when it leaves a landmark", () => {
  for (const r of layout.roads) {
    for (const [id, point] of /** @type {const} */ ([[r.from, r.points[0]], [r.to, r.points.at(-1)]])) {
      if (id === 'home' || id === 'harbor') continue;
      const c = landmark(id);
      const [x, z] = /** @type {Point} */ (point);
      assert.ok(Math.abs(Math.hypot(x - c.x, z - c.z) - 320) <= 5, `${r.from}-${r.to} at ${id}: ${Math.hypot(x - c.x, z - c.z)}`);
    }
  }
});

test("the harbor road ends at the quay's landward side", () => {
  const quay = zones('harbor')[0];
  assert.ok(quay && quay.shape === 'rect');
  const [x, z] = /** @type {Point} */ (road('liberty', 'harbor').points.at(-1));
  assert.ok(x >= quay.x1 && x <= quay.x1 + 5, `x ${x}, landward edge ${quay.x1}`);
  assert.ok(Math.abs(z - HARBOR.quay.z) <= 5, `z ${z}`);
});

test('no road is on water, and every road stays below 280 m of ground', () => {
  for (const r of layout.roads) {
    for (const p of stroke(r.points, r.width / 2)) {
      assert.equal(isWater(p.x, p.z), false, `${r.from}-${r.to} wet at (${p.x}, ${p.z})`);
      assert.ok(heightAt(p.x, p.z) < 280, `${r.from}-${r.to} at ${heightAt(p.x, p.z)} m`);
    }
  }
});

test('the river widens from 20 m to 60 m, from above 60 m of ground down to the sea', () => {
  const { points, widthStart, widthEnd } = layout.river;
  assert.equal(widthStart, 20);
  assert.equal(widthEnd, 60);
  assert.deepEqual(points[0], [300, 7500]);
  assert.deepEqual(points.at(-1), [11000, 500]);
  assert.ok(heightAt(300, 7500) > 60, `source at ${heightAt(300, 7500)} m`);
  assert.equal(isWater(11000, 500), true, 'the mouth is in the sea');
  for (const p of sample(points)) assert.ok(heightAt(p.x, p.z) <= 115, `river at ${heightAt(p.x, p.z)} m (${p.x}, ${p.z})`);
});

test('the river is a picture: on land it is not water, and it reaches the sea once', () => {
  const heights = sample(layout.river.points).map((p) => heightAt(p.x, p.z));
  const wet = heights.findIndex((h) => h < WATER_LEVEL);
  assert.ok(wet > 0);
  assert.ok(heights.slice(wet).every((h) => h < WATER_LEVEL), 'once in the sea it stays there');
  for (const p of sample(layout.river.points).slice(0, wet)) {
    assert.equal(isWater(p.x, p.z), false, `river on land is water at (${p.x}, ${p.z})`);
  }
});

test('the river is at least 2.3 km from every landmark and clear of the keep-outs and patch slots', () => {
  for (const l of LANDMARKS) {
    const d = distanceToPolyline(layout.river.points, l.pos.x, l.pos.z);
    assert.ok(d >= 2300, `${l.id}: ${d}`);
  }
  for (const p of stroke(layout.river.points, layout.river.widthEnd / 2)) {
    assert.ok(clearOf(KEEP_OUTS, p.x, p.z, 0), `river at (${p.x}, ${p.z})`);
  }
});

test('the river crosses the Taipei 101 to Sydney road once, and no other road', () => {
  const river = layout.river.points;
  /** @type {(a: Point, b: Point, c: Point) => number} */
  const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (const r of layout.roads) {
    let crossings = 0;
    for (let i = 0; i + 1 < r.points.length; i++) {
      for (let j = 0; j + 1 < river.length; j++) {
        const [a, b, c, d] = /** @type {[Point, Point, Point, Point]} */ ([r.points[i], r.points[i + 1], river[j], river[j + 1]]);
        if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) crossings++;
      }
    }
    assert.equal(crossings, r.from === 'taipei101' && r.to === 'sydney' ? 1 : 0, `${r.from}-${r.to}`);
  }
});

test('one town per landmark, on its road, 1.8 km or more out and wholly outside every patch slot', () => {
  assert.deepEqual(layout.towns.map((t) => t.landmarkId).sort(), LANDMARKS.map((l) => l.id).sort());
  for (const t of layout.towns) {
    const c = landmark(t.landmarkId);
    assert.ok(t.r >= 250 && t.r <= 380, `${t.landmarkId}: r ${t.r}`);
    assert.ok(Math.hypot(t.x - c.x, t.z - c.z) >= 1800, t.landmarkId);
    // Its road is the one that leads to it from home.
    const r = layout.roads.find((q) => q.to === t.landmarkId);
    assert.ok(r, t.landmarkId);
    assert.ok(distanceToPolyline(r.points, t.x, t.z) < 1, `${t.landmarkId}: off its road`);
    // 2.0 km before the pad edge, moved at most 500 m either way.
    const along = sample(r.points);
    const total = /** @type {{ s: number }} */ (along.at(-1)).s;
    const near = along.reduce((a, b) => (Math.hypot(b.x - t.x, b.z - t.z) < Math.hypot(a.x - t.x, a.z - t.z) ? b : a));
    assert.ok(Math.abs(total - near.s - 2000) <= 505, `${t.landmarkId}: ${total - near.s} m before the pad`);
    // The street grid follows the road: angle in radians from +x (east) towards +z (north), the
    // direction of travel along the road (Town.angle in types/contracts.d.ts).
    const len = Math.hypot(near.nx, near.nz);
    const dir = /** @type {const} */ ([near.nz / len, -near.nx / len]);
    assert.ok(Math.abs(Math.cos(t.angle) * dir[1] - Math.sin(t.angle) * dir[0]) < 0.2, `${t.landmarkId}: angle ${t.angle}`);
    assert.ok(Math.cos(t.angle) * dir[0] + Math.sin(t.angle) * dir[1] > 0.9, `${t.landmarkId}: angle ${t.angle} points against the road`);
    for (const s of PATCH_SLOTS) {
      const d = Math.hypot(Math.max(0, Math.abs(t.x - s.x) - s.halfSize), Math.max(0, Math.abs(t.z - s.z) - s.halfSize));
      assert.ok(d > t.r, `${t.landmarkId} town reaches the ${s.landmarkId} patch slot`);
    }
  }
});

test('a town angle is atan2(dz, dx) along its road, worked out by hand for the pyramids town', () => {
  // The home to pyramids road runs through (3773.6, -1287.14) and then (4440.95, -1568.03) on its
  // way out, and the pyramids town (x 4348.9) lies between them. dx = 667.35, dz = -280.89, so
  // the angle is atan2(-280.89, 667.35) = -atan(0.42091) = -0.3984 rad (east and a little south).
  // The old heading-from-north convention gave atan2(667.35, -280.89) = 1.9692 here.
  const road = layout.roads.find((r) => r.to === 'pyramids');
  assert.ok(road);
  const i = road.points.findIndex((p) => Math.abs(p[0] - 3773.6003) < 0.01);
  assert.ok(i >= 0 && Math.abs(/** @type {Point} */ (road.points[i + 1])[0] - 4440.9506) < 0.01, 'the road passes through the two points');
  const town = layout.towns.find((t) => t.landmarkId === 'pyramids');
  assert.ok(town);
  assert.ok(town.x > 3773.6 && town.x < 4440.95, 'the town lies between them');
  assert.ok(Math.abs(town.angle - -0.3984) < 0.001, `angle ${town.angle}`);
});

test('no town is in a keep-out, on water, over the river or above 60 m of ground', () => {
  for (const t of layout.towns) {
    assert.ok(clearOf(KEEP_OUTS, t.x, t.z, t.r), `${t.landmarkId} town in a keep-out`);
    assert.ok(distanceToPolyline(layout.river.points, t.x, t.z) > t.r + 30, `${t.landmarkId} town on the river`);
    for (let dx = -t.r; dx <= t.r; dx += 10) {
      for (let dz = -t.r; dz <= t.r; dz += 10) {
        if (Math.hypot(dx, dz) > t.r) continue;
        assert.equal(isWater(t.x + dx, t.z + dz), false);
        assert.ok(heightAt(t.x + dx, t.z + dz) <= 60, `${t.landmarkId} town at ${heightAt(t.x + dx, t.z + dz)} m`);
      }
    }
  }
});

test('patch slots: one 2 km square per landmark, inside the map, clear of each other, the runway, the harbor and ship pads', () => {
  assert.equal(layout.patchSlots.length, 8);
  layout.patchSlots.forEach((s, i) => {
    assert.ok(Math.abs(s.x) + s.halfSize <= 12000 && Math.abs(s.z) + s.halfSize <= 12000);
    for (const o of layout.patchSlots.slice(i + 1)) {
      assert.ok(Math.max(Math.abs(s.x - o.x), Math.abs(s.z - o.z)) >= 2000, `${s.landmarkId} overlaps ${o.landmarkId}`);
    }
    for (const k of zones('runway', 'harbor', 'ship-pad')) {
      const [x0, z0, x1, z1] = k.shape === 'rect' ? [k.x0, k.z0, k.x1, k.z1] : [k.x - k.r, k.z - k.r, k.x + k.r, k.z + k.r];
      assert.ok(x1 <= s.x - 1000 || x0 >= s.x + 1000 || z1 <= s.z - 1000 || z0 >= s.z + 1000, `${s.landmarkId} covers ${k.kind}`);
    }
  });
});

test('the layout is deterministic', () => {
  assert.deepEqual(groundLayout(WORLD), layout);
});

// The same grid and literal as test/ship-pads.test.js, so this file fails on its own if the
// layout ever reached back into the ground.
test("heightAt's pinned checksum is unchanged", () => {
  let sum = 0;
  let n = 0;
  /** @type {(x: number, z: number) => void} */
  const add = (x, z) => {
    sum = (sum * 31 + Math.round(heightAt(x, z) * 1000) + n) % 1000000007;
    n++;
  };
  for (const lm of LANDMARKS) {
    for (let dx = -1000; dx <= 1000; dx += 50) for (let dz = -1000; dz <= 1000; dz += 50) add(lm.pos.x + dx, lm.pos.z + dz);
  }
  for (let x = -RUNWAY.width - 400; x <= RUNWAY.width + 400; x += 25) {
    for (let z = -RUNWAY.length / 2 - 3000; z <= RUNWAY.length / 2 + 3000; z += 50) add(x, z);
  }
  assert.equal(sum, 492563986);
});
