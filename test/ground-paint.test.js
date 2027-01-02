// The soft-satellite ground painter (map look design, slice G3; Test strategy §3). Colour classes
// are literal RGB boxes written here, not read from the painter's palette; world spots come from
// the world's constants, the height grid and the hand-written layouts in support/ground-fixture.js.
// The one exception is the pinned SHA-256: a regression pin recorded from this painter when G3
// landed, which proves only that the bytes did not change since.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { downsample2x, paintChunks, paintGround, texelCentre } from '../js/view/ground-paint.js';
import { groundLayout, KEEP_OUTS } from '../js/world/ground-layout.js';
import { heightGrid, sampleGrid } from '../js/world/height-grid.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import { HALF_SIZE, RUNWAY, WORLD } from '../js/world/terrain.js';
import { BARE_LAYOUT, CROSSING_LAYOUT, FIXTURE_LAYOUT, FIXTURE_ROAD_SPOTS } from './support/ground-fixture.js';
import { rng } from './support/rng.js';

/** @typedef {import('../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../types/contracts.js').GroundLayout} GroundLayout */
/** @typedef {import('../types/contracts.js').HeightGrid} HeightGrid */
/** @typedef {readonly [number, number, number, number]} Rgba */

// ---- colour classes: literal RGB boxes --------------------------------------------------------

/**
 * @param {number} lo
 * @param {number} hi
 * @returns {(v: number) => boolean}
 */
const within = (lo, hi) => (v) => v >= lo && v <= hi;
/**
 * A box of ± tol round a literal colour.
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @param {number} tol
 * @returns {(c: Rgba) => boolean}
 */
const near = (r, g, b, tol) => (c) => Math.abs(c[0] - r) <= tol && Math.abs(c[1] - g) <= tol && Math.abs(c[2] - b) <= tol;
/** @param {Rgba} c */
const spread = (c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);

/** @type {Record<string, (c: Rgba) => boolean>} */
const CLASS = {
  asphalt: (c) => c.slice(0, 3).every(within(60, 100)) && c[2] - c[0] >= 0 && c[2] - c[0] <= 25,
  plaza: (c) => within(165, 195)(c[0]) && within(195, 222)(c[1]) && within(125, 155)(c[2]),
  grass: (c) => within(120, 150)(c[0]) && within(160, 192)(c[1]) && within(75, 105)(c[2]),
  concrete: (c) => c.slice(0, 3).every(within(172, 205)) && spread(c) <= 15,
  deepSea: (c) => within(15, 45)(c[0]) && within(70, 110)(c[1]) && within(120, 160)(c[2]),
  sand: (c) => within(215, 245)(c[0]) && within(198, 226)(c[1]) && within(140, 172)(c[2]),
  turquoise: (c) => within(40, 110)(c[0]) && within(145, 210)(c[1]) && within(160, 205)(c[2]) && c[1] - c[0] >= 60,
  river: (c) => within(60, 90)(c[0]) && within(120, 150)(c[1]) && within(150, 182)(c[2]),
  town: (c) => within(200, 228)(c[0]) && within(192, 215)(c[1]) && within(175, 200)(c[2]),
  road: (c) => c.slice(0, 3).every(within(140, 172)) && spread(c) <= 14,
  rockOlive: near(138, 126, 96, 8),
  rock: near(149, 138, 124, 8),
  snow: (c) => c.slice(0, 3).every(within(230, 255)),
  // Dense forest only: a box tight enough that only texels at least about 3/4 forest fall in it.
  forest: (c) => within(40, 62)(c[0]) && within(72, 98)(c[1]) && within(30, 56)(c[2]),
};

// ---- helpers ----------------------------------------------------------------------------------

/**
 * The texel (RGBA) whose square holds world point (x, z): row 0 is the south edge.
 * @param {GroundImage} img
 * @param {number} x
 * @param {number} z
 * @returns {Rgba}
 */
function at(img, x, z) {
  const m = (2 * HALF_SIZE) / img.size;
  const k = Math.floor((x + HALF_SIZE) / m);
  const r = Math.floor((z + HALF_SIZE) / m);
  const o = 4 * (k + img.size * r);
  const d = img.data;
  return /** @type {Rgba} */ ([d[o], d[o + 1], d[o + 2], d[o + 3]]);
}

/**
 * Asserts the texel at (x, z) is in a colour class.
 * @param {GroundImage} img
 * @param {keyof typeof CLASS} cls
 * @param {number} x
 * @param {number} z
 * @param {string} what
 */
function assertClass(img, cls, x, z, what) {
  const c = at(img, x, z);
  assert.ok(CLASS[cls]?.(c), `${what} at (${x.toFixed(0)}, ${z.toFixed(0)}): rgb(${c.slice(0, 3).join(', ')}) is not ${cls}`);
}

/**
 * Asserts some texel whose centre is within one texel of (x, z) is in a colour class: for a
 * feature about two texels wide, the texel holding (x, z) may sit on its anti-aliased edge.
 * @param {GroundImage} img
 * @param {keyof typeof CLASS} cls
 * @param {number} x
 * @param {number} z
 * @param {string} what
 */
function assertClassNear(img, cls, x, z, what) {
  const m = (2 * HALF_SIZE) / img.size;
  const seen = texelsIn(img, [x - m, z - m, x + m, z + m], (tx, tz) => (tx - x) ** 2 + (tz - z) ** 2 <= m * m);
  assert.ok(seen.some(([, , c]) => CLASS[cls]?.(c)), `${what} near (${x.toFixed(0)}, ${z.toFixed(0)}): no ${cls} texel in ${seen.map(([, , c]) => `rgb(${c.slice(0, 3).join(', ')})`).join(' ')}`);
}

/**
 * Every texel of the image whose centre satisfies `inside`, as [x, z, rgba].
 * @param {GroundImage} img
 * @param {[number, number, number, number]} box x0, z0, x1, z1 to scan
 * @param {(x: number, z: number) => boolean} inside
 * @returns {[number, number, Rgba][]}
 */
function texelsIn(img, box, inside) {
  const m = (2 * HALF_SIZE) / img.size;
  /** @type {[number, number, Rgba][]} */
  const out = [];
  const k0 = Math.max(0, Math.floor((box[0] + HALF_SIZE) / m));
  const k1 = Math.min(img.size - 1, Math.floor((box[2] + HALF_SIZE) / m));
  const r0 = Math.max(0, Math.floor((box[1] + HALF_SIZE) / m));
  const r1 = Math.min(img.size - 1, Math.floor((box[3] + HALF_SIZE) / m));
  for (let r = r0; r <= r1; r++) {
    for (let k = k0; k <= k1; k++) {
      const [x, z] = texelCentre(k, r, img.size);
      if (inside(x, z)) out.push([x, z, at(img, x, z)]);
    }
  }
  return out;
}

/**
 * A synthetic height grid in the real grid's shape whose height rises linearly eastward from
 * -30 m at x = -12 km to 420 m at x = +12 km (the same at every z), so a wanted height is at a
 * known x.
 * @returns {{ grid: HeightGrid, xAt: (h: number) => number }}
 */
function rampGrid() {
  const n = 513;
  const step = 46.875;
  const heights = new Float64Array(n * n);
  const f = (/** @type {number} */ x) => -30 + ((x + 12000) * 450) / 24000;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) heights[k + n * r] = f(k * step - 12000);
  return { grid: { n, step, heights }, xAt: (h) => ((h + 30) * 24000) / 450 - 12000 };
}

const sha = (/** @type {Uint8Array} */ d) => createHash('sha256').update(d).digest('hex');

const grid = heightGrid(WORLD);
const M = 24000 / 2048; // metres per texel in the high tier
const fixture = paintGround(grid, FIXTURE_LAYOUT, 2048);
const real = paintGround(grid, groundLayout(WORLD), 2048);

// ---- deterministic ----------------------------------------------------------------------------

// Regression pin, recorded from this painter on the commit that landed G3 (map look slice G3):
// it proves the bytes have not changed since, not that they are right. The property tests below
// are what check the picture. Re-record only for an intended change of the look, and say so.
const PINNED_2048 = '13c539f91d034b347368d33f2fed73fa0193036ac3c959a4af8b0692bfe56407';
const PINNED_1024 = 'e2b63b195bc93fb1c9bd375cb7434a3048e4bf273fb0089c95a1533451caa3cb';

test('deterministic: the 2048 fixture paint and its 1024 downsample match their pinned SHA-256', () => {
  assert.equal(sha(fixture.data), PINNED_2048);
  assert.equal(sha(downsample2x(fixture).data), PINNED_1024);
});

// The same pin on the real world: paintGround(heightGrid(WORLD), groundLayout(WORLD), 2048) with
// the layout merged in G2 (#234). Also a regression pin, not a proof of the picture: the property
// tests around it (colour classes at known spots, the bands, the alpha channel, the layout's own
// tests) are what say the picture is right. Re-record only for an intended change of the map
// (its layout, the painter or the height grid) and say so in the change.
const REAL_PINNED_2048 = '8b9fb54dd52f17cbf9877d92d47bfa3b1a214936710f4e0154873737affa5dd4';
const REAL_PINNED_1024 = '42c213c2fc5cbf470a66788a58334c2c0adcd5a477e701a75b4053fe52a01bc6';

test('deterministic: the real world\'s 2048 paint and its 1024 downsample match their pinned SHA-256', () => {
  assert.equal(sha(real.data), REAL_PINNED_2048);
  assert.equal(sha(downsample2x(real).data), REAL_PINNED_1024);
});

// The places the browser test `known spots render their colour` (e2e/ground.spec.js) flies over,
// on the real layout at 2048: the painted map has the colours that test expects at each of them
// (the e2e reads the rendered, lit colours at 1024 with its own looser boxes).
test('the real world paints the e2e\'s known spots: road, town, river, forest, beach and shallows', () => {
  const layout = groundLayout(WORLD);
  const road = /** @type {NonNullable<typeof layout.roads[number]>} */ (layout.roads[0]);
  const [rx = 0, rz = 0] = /** @type {readonly [number, number]} */ (road.points[Math.floor(road.points.length / 2)]);
  const town = /** @type {NonNullable<typeof layout.towns[number]>} */ (layout.towns.find((t) => t.landmarkId === 'taipei101'));
  const [vx = 0, vz = 0] = /** @type {readonly [number, number]} */ (layout.river.points[Math.floor(layout.river.points.length / 2)]);
  let xw = -HALF_SIZE;
  while (sampleGrid(grid, xw, -4200) < -1) xw += 1;
  assertClassNear(real, 'road', rx, rz, 'road 0 midpoint');
  assertClass(real, 'town', town.x, town.z, 'Taipei 101 town centre');
  assertClassNear(real, 'river', vx, vz, 'river midpoint');
  assertClass(real, 'forest', -5443, -1879, 'the forest spot');
  assert.ok(at(real, -5443, -1879)[3] > 0.7 * 255, 'the forest spot has a forest weight above 0.7');
  assertClass(real, 'sand', xw + 20, -4200, 'beach');
  assertClass(real, 'turquoise', xw - 300, -4200, 'shallows');
});

test('deterministic: paintChunks drained at 2048 gives the same bytes as paintGround', () => {
  const gen = paintChunks(grid, FIXTURE_LAYOUT, 2048);
  let step = gen.next();
  let yields = 0;
  while (!step.done) {
    yields++;
    step = gen.next();
  }
  assert.ok(yields >= 2048 / 64, `${yields} yields`);
  assert.equal(sha(step.value.data), sha(fixture.data));
});

// ---- colour classes at known world spots ------------------------------------------------------

test('known spots: the runway centre is asphalt, each pad centre plaza, the home field grass', () => {
  assertClass(fixture, 'asphalt', 0, 0, 'runway centre');
  assertClass(fixture, 'asphalt', 0, 500, 'runway north end');
  for (const l of LANDMARKS) assertClass(fixture, 'plaza', l.pos.x, l.pos.z, `${l.id} pad centre`);
  assertClass(fixture, 'grass', 300, 0, 'home field 300 m east of the runway');
  assertClass(fixture, 'grass', -250, -200, 'home field south-west');
});

test('known spots: the world corner is deep sea; on the west coast sand 20 m inland, turquoise 300 m out', () => {
  assertClass(fixture, 'deepSea', -11900, -11900, 'world corner');
  assertClass(fixture, 'deepSea', 11900, 11900, 'world corner');
  // The west-coast waterline at z = -4,200 (the harbor's straight meadow coast, north of the quay),
  // found from the grid: the first x where the ground reaches the water surface (-1 m).
  const z = -4200;
  let xw = -HALF_SIZE;
  while (sampleGrid(grid, xw, z) < -1) xw += 1;
  assert.ok(xw > -10300 && xw < -9800, `waterline at x = ${xw}`);
  const hSand = sampleGrid(grid, xw + 20, z);
  const hSea = sampleGrid(grid, xw - 300, z);
  assert.ok(hSand > -1 && hSand < -0.3, `20 m inland is beach height: ${hSand}`);
  assert.ok(hSea < -2 && hSea > -4.5, `300 m out is shallow: ${hSea}`);
  assertClass(fixture, 'sand', xw + 20, z, 'beach');
  assertClass(fixture, 'turquoise', xw - 300, z, 'shallows');
});

test('known spots: the river halfway along is river blue, each town centre town, each road spot road grey', () => {
  const pts = FIXTURE_LAYOUT.river.points;
  /** @type {number[]} */
  const lengths = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = /** @type {readonly [number, number]} */ (pts[i - 1]);
    const [bx, bz] = /** @type {readonly [number, number]} */ (pts[i]);
    lengths.push(Math.sqrt((bx - ax) ** 2 + (bz - az) ** 2));
  }
  let left = lengths.reduce((a, b) => a + b) / 2;
  let i = 0;
  while (left > /** @type {number} */ (lengths[i])) left -= /** @type {number} */ (lengths[i++]);
  const [ax, az] = /** @type {readonly [number, number]} */ (pts[i]);
  const [bx, bz] = /** @type {readonly [number, number]} */ (pts[i + 1]);
  const t = left / /** @type {number} */ (lengths[i]);
  const mid = [ax + (bx - ax) * t, az + (bz - az) * t];
  assert.ok(sampleGrid(grid, mid[0] ?? 0, mid[1] ?? 0) > 0, 'the river midpoint is on land');
  assertClassNear(fixture, 'river', mid[0] ?? 0, mid[1] ?? 0, 'river halfway');
  for (const town of FIXTURE_LAYOUT.towns) assertClass(fixture, 'town', town.x, town.z, `${town.landmarkId} town centre`);
  for (const [x, z] of FIXTURE_ROAD_SPOTS) assertClassNear(fixture, 'road', x, z, 'road');
});

test('known spots: a road over the river is painted road (a bridge)', () => {
  const layout = {
    ...FIXTURE_LAYOUT,
    roads: [{ from: 'a', to: 'b', width: 24, points: /** @type {[number, number][]} */ ([[4500, 5000], [6500, 5000]]) }],
  };
  // The river's (5000, 7500) → (5500, 2000) leg crosses z = 5000 at x = 5227.
  const img = paintGround(grid, layout, 2048);
  assertClassNear(img, 'road', 5227, 5000, 'the bridge');
  assertClassNear(img, 'river', 5227 + 0.0909 * 300, 5000 - 300, 'the river south of the bridge');
});

// ---- height and coast bands -------------------------------------------------------------------

test('bands on a synthetic ramp: deep sea, turquoise, sand, then rock-olive, rock and snow by height', () => {
  const { grid: ramp, xAt } = rampGrid();
  const img = paintGround(ramp, BARE_LAYOUT, 1024);
  const z = -11000; // clear of every protected zone
  /** @type {[number, keyof typeof CLASS][]} */
  const table = [[-20, 'deepSea'], [-12, 'deepSea'], [-2.5, 'turquoise'], [-1.6, 'turquoise'], [-0.6, 'sand'], [230, 'rockOlive'], [260, 'rockOlive'], [310, 'rock'], [330, 'rock'], [360, 'snow'], [410, 'snow']];
  for (const [h, cls] of table) assertClass(img, cls, xAt(h), z, `height ${h} m`);
});

test('bands follow height: over 2,000 seeded land texels, rock-olive exactly where the ground is above 180 m', () => {
  const img = paintGround(grid, BARE_LAYOUT, 1024);
  const next = rng(235);
  let above = 0;
  let below = 0;
  for (let tries = 0; above + below < 2000; tries++) {
    assert.ok(tries < 200000, 'enough land texels');
    const x = -9500 + 19000 * next();
    const z = -9500 + 19000 * next();
    const h = sampleGrid(grid, x, z);
    if (h < 1 || Math.abs(h - 180) < 7.5) continue;
    if (KEEP_OUTS.some((k) => (k.shape === 'circle' ? (x - k.x) ** 2 + (z - k.z) ** 2 < (k.r + 50) ** 2 : x > k.x0 - 50 && x < k.x1 + 50 && z > k.z0 - 50 && z < k.z1 + 50))) continue;
    // Bands are painted at texel centres: judge by the height there.
    const m = 24000 / 1024;
    const xc = -HALF_SIZE + (Math.floor((x + HALF_SIZE) / m) + 0.5) * m;
    const zc = -HALF_SIZE + (Math.floor((z + HALF_SIZE) / m) + 0.5) * m;
    const hc = sampleGrid(grid, xc, zc);
    if (Math.abs(hc - 180) < 7.5) continue;
    const c = at(img, x, z);
    const olive = /** @type {(c: Rgba) => boolean} */ (CLASS.rockOlive)(c);
    if (hc > 180) {
      above++;
      assert.ok(olive, `(${x.toFixed(0)}, ${z.toFixed(0)}) at ${hc.toFixed(1)} m: rgb(${c.slice(0, 3).join(', ')}) is not rock-olive`);
    } else {
      below++;
      assert.ok(!olive && c[1] >= c[2] + 15, `(${x.toFixed(0)}, ${z.toFixed(0)}) at ${hc.toFixed(1)} m: rgb(${c.slice(0, 3).join(', ')}) is not field or forest`);
    }
  }
  assert.ok(above >= 20, `${above} texels above 180 m`);
});

// ---- the alpha channel ------------------------------------------------------------------------

test('alpha on land is the forest weight: dense forest above 0.7; under 0.2 looks like a field, above 0.7 like forest', () => {
  const img = paintGround(grid, BARE_LAYOUT, 1024);
  const luma = (/** @type {Rgba} */ c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  let forests = 0;
  let fields = 0;
  let dense = 0;
  // Land below the rock-olive band's blend, off the beach and clear of the protected zones.
  const land = (/** @type {number} */ x, /** @type {number} */ z) => {
    const h = sampleGrid(grid, x, z);
    return h > 1 && h < 170 && !KEEP_OUTS.some((k) => (k.shape === 'circle' ? (x - k.x) ** 2 + (z - k.z) ** 2 < (k.r + 50) ** 2 : x > k.x0 - 50 && x < k.x1 + 50 && z > k.z0 - 50 && z < k.z1 + 50));
  };
  for (const [x, z, c] of texelsIn(img, [-9000, -9000, 9000, 9000], land)) {
    const where = `(${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')}) alpha ${c[3]}`;
    if (/** @type {(c: Rgba) => boolean} */ (CLASS.forest)(c)) {
      dense++;
      assert.ok(c[3] > 0.7 * 255, `dense forest ${where}`);
    }
    if (c[3] < 0.2 * 255) {
      fields++;
      // The darkest field colour (ploughed brown) is luma 121; a fifth of forest (luma 71), a
      // darker parcel and a hedge line take it no lower than about 104.
      assert.ok(luma(c) >= 90 && !CLASS.forest?.(c), `a field texel looks like forest: ${where}`);
    } else if (c[3] > 0.7 * 255) {
      forests++;
      // Forest is luma 71 and dark green; three tenths of the brightest field (wheat, luma 176
      // in its brightest parcels) take it to about 103.
      assert.ok(luma(c) < 110 && c[1] > c[0] && c[1] > c[2], `a forest texel looks like a field: ${where}`);
    }
  }
  assert.ok(forests > 1000 && fields > 1000 && dense > 1000, `${forests} forest, ${dense} dense forest and ${fields} field texels`);
});

test('alpha on sea is the shallowness: 1 at the waterline, falling linearly to 0 at 10 m below it', () => {
  const { grid: ramp, xAt } = rampGrid();
  const img = paintGround(ramp, BARE_LAYOUT, 2048);
  const z = -11000;
  // A 2048 texel spans 0.22 m of the ramp's height, so allow 0.11 m (3/255) plus rounding.
  for (const depth of [0.2, 1, 2.5, 5, 7.5, 9.5]) {
    const a = at(img, xAt(-1 - depth), z)[3];
    const want = 255 * (1 - depth / 10);
    assert.ok(Math.abs(a - want) <= 5, `${depth} m below the waterline: alpha ${a}, want ${want.toFixed(1)}`);
  }
  for (const h of [-11.5, -15, -25]) assert.equal(at(img, xAt(h), z)[3], 0, `${h} m`);
});

// ---- features ---------------------------------------------------------------------------------

test('no feature narrower than two texels: a 4 m road and a 4 m river are painted two texels wide', () => {
  const { grid: ramp } = rampGrid();
  // Rows 250 and 300 of the 2048 map lie at texel centres; x 1,200 to 2,600 is the rock-olive band.
  const zRoad = texelCentre(0, 250, 2048)[1];
  const zRiver = texelCentre(0, 300, 2048)[1];
  const layout = {
    ...BARE_LAYOUT,
    roads: [{ from: 'a', to: 'b', width: 4, points: /** @type {[number, number][]} */ ([[1200, zRoad], [2600, zRoad]]) }],
    river: { points: /** @type {[number, number][]} */ ([[1200, zRiver], [2600, zRiver]]), widthStart: 4, widthEnd: 4 },
  };
  const img = paintGround(ramp, layout, 2048);
  assertClass(img, 'road', 1900, zRoad, 'road centre row');
  assertClass(img, 'river', 1900, zRiver, 'river centre row');
  for (const dz of [-M, M]) {
    // Rock-olive's blue is 96; road grey's 148, river blue's 168: half covered is between.
    const road = at(img, 1900, zRoad + dz);
    assert.ok(road[2] >= 112 && road[2] <= 132, `the road's neighbour row is half road: rgb(${road.slice(0, 3).join(', ')})`);
    const river = at(img, 1900, zRiver + dz);
    assert.ok(river[2] >= 122 && river[2] <= 142, `the river's neighbour row is half river: rgb(${river.slice(0, 3).join(', ')})`);
  }
  for (const dz of [-2 * M, 2 * M]) {
    assertClass(img, 'rockOlive', 1900, zRoad + dz, 'two rows off the road');
    assertClass(img, 'rockOlive', 1900, zRiver + dz, 'two rows off the river');
  }
});

test('feature stamping visits only each feature\'s bounding box', () => {
  /** @type {{ noise: number, stamped: number }} */
  const bare = { noise: 0, stamped: 0 };
  paintGround(grid, BARE_LAYOUT, 1024, { work: bare });
  /** @type {{ noise: number, stamped: number }} */
  const withRoad = { noise: 0, stamped: 0 };
  const L = 3000;
  const w = 24;
  const layout = {
    ...BARE_LAYOUT,
    roads: [{ from: 'a', to: 'b', width: w, points: /** @type {[number, number][]} */ ([[-4000, 6000], [-4000 + L, 6000]]) }],
  };
  paintGround(grid, layout, 1024, { work: withRoad });
  const m = 24000 / 1024;
  // An axis-aligned road's box, widened by its half width (at least a texel) and a texel of edge.
  const half = Math.max(w / 2, m) + m;
  const bound = ((L + 2 * half) / m + 2) * ((2 * half) / m + 2);
  const extra = withRoad.stamped - bare.stamped;
  assert.ok(extra > 0 && extra <= bound, `the road stamped ${extra} texels; its box holds ${bound.toFixed(0)}`);
  assert.ok(bare.stamped < 0.05 * 1024 * 1024, `the protected zones and the sea river stamped ${bare.stamped} texels`);
});

// ---- protected zones --------------------------------------------------------------------------

/**
 * Asserts the runway, every pad, the harbor quay and (away from roads) the home field are painted
 * as themselves, judging texels at least one texel inside each zone.
 * @param {GroundImage} img
 * @param {GroundLayout} layout
 * @param {string} name
 */
function assertProtected(img, layout, name) {
  const m = (2 * HALF_SIZE) / img.size;
  const hw = RUNWAY.width / 2 - m;
  const hl = RUNWAY.length / 2 - m;
  const runway = texelsIn(img, [-hw, -hl, hw, hl], (x, z) => Math.abs(x) <= hw && Math.abs(z) <= hl);
  assert.ok(runway.length > 0);
  for (const [x, z, c] of runway) assert.ok(CLASS.asphalt?.(c), `${name}: runway (${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')})`);
  for (const l of LANDMARKS) {
    const r = 320 - m;
    const pad = texelsIn(img, [l.pos.x - r, l.pos.z - r, l.pos.x + r, l.pos.z + r], (x, z) => (x - l.pos.x) ** 2 + (z - l.pos.z) ** 2 <= r * r);
    for (const [x, z, c] of pad) assert.ok(CLASS.plaza?.(c), `${name}: ${l.id} pad (${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')})`);
  }
  const harbor = KEEP_OUTS.find((k) => k.kind === 'harbor');
  assert.ok(harbor && harbor.shape === 'rect');
  if (harbor?.shape !== 'rect') return;
  const quay = /** @type {[number, number, number, number]} */ ([harbor.x0 + 40 + m, harbor.z0 + 40 + m, harbor.x1 - 40 - m, harbor.z1 - 40 - m]);
  for (const [x, z, c] of texelsIn(img, quay, () => true)) assert.ok(CLASS.concrete?.(c), `${name}: quay (${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')})`);
  // The runway's keep-out margin (the runway rectangle + 60 m): grass, whatever road crosses it.
  const kx = 82.5 - m;
  const kz = 660 - m;
  const margin = texelsIn(img, [-kx, -kz, kx, kz], (x, z) => Math.abs(x) <= kx && Math.abs(z) <= kz && (Math.abs(x) > RUNWAY.width / 2 + m || Math.abs(z) > RUNWAY.length / 2 + m));
  assert.ok(margin.length > 100);
  for (const [x, z, c] of margin) assert.ok(CLASS.grass?.(c), `${name}: runway keep-out margin (${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')})`);
  // The home field: grass everywhere round the runway's keep-out, except under a road (one
  // access road may enter it).
  const clearOfRoads = (/** @type {number} */ x, /** @type {number} */ z) => layout.roads.every((road) => {
    for (let i = 1; i < road.points.length; i++) {
      const [ax, az] = /** @type {readonly [number, number]} */ (road.points[i - 1]);
      const [bx, bz] = /** @type {readonly [number, number]} */ (road.points[i]);
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      if ((x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2 < (road.width / 2 + 3 * m) ** 2) return false;
    }
    return true;
  });
  const r = 400 - m;
  const home = texelsIn(img, [-r, -r, r, r], (x, z) => x * x + z * z <= r * r && (Math.abs(x) > 82.5 + m || Math.abs(z) > 660 + m) && clearOfRoads(x, z));
  assert.ok(home.length > 100);
  for (const [x, z, c] of home) assert.ok(CLASS.grass?.(c), `${name}: home field (${x.toFixed(0)}, ${z.toFixed(0)}) rgb(${c.slice(0, 3).join(', ')})`);
}

test('protected zones win: roads, a river and towns laid across them leave the runway, pads, quay and home field', () => {
  assertProtected(paintGround(grid, CROSSING_LAYOUT, 2048), CROSSING_LAYOUT, 'crossing layout');
});

test('protected zones: the real layout and the fixture layout leave the runway, pads, quay and home field', () => {
  assertProtected(fixture, FIXTURE_LAYOUT, 'fixture layout');
  const real = groundLayout(WORLD);
  assertProtected(paintGround(grid, real, 2048), real, 'groundLayout(WORLD)');
});

test('the home field keeps a road that enters it (the access road); the runway and its keep-out never do', () => {
  const img = paintGround(grid, CROSSING_LAYOUT, 2048);
  // CROSSING_LAYOUT's first road runs along z = 0 from x = -500 to 500, through the home field.
  assertClass(img, 'road', 250, 0, 'the road in the home field');
  for (const x of [50, -50]) assertClass(img, 'grass', x, 0, "the road stops at the runway's keep-out");
  assertClass(img, 'asphalt', 0, 0, 'the runway under the road');
});
