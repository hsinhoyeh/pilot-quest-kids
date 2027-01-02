// World model (design doc, Test strategy §5): terrain, runway, landmarks and the sun.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { HALF_SIZE, PAD_RADIUS, RUNWAY, WORLD, heightAt, runwayAt } from '../js/world/terrain.js';
import { LANDMARKS } from '../js/world/landmarks.js';
import {
  DAY_SECONDS, DUSK_FLOOR, SUN_PRESETS, advanceClock, nextSunPreset, sunAt,
} from '../js/world/sun.js';
import { EN, ZH_TW } from '../js/i18n/strings.js';

const HALF_L = RUNWAY.length / 2;
const HALF_W = RUNWAY.width / 2;

// ---- runway ---------------------------------------------------------------

const RUNWAY_CASES = [
  { name: 'centre', x: 0, z: 0, on: { along: HALF_L, across: 0 } },
  { name: 'start threshold on the centreline', x: 0, z: -HALF_L, on: { along: 0, across: 0 } },
  { name: 'far threshold on the centreline', x: 0, z: HALF_L, on: { along: RUNWAY.length, across: 0 } },
  { name: 'right edge', x: HALF_W, z: 100, on: { along: HALF_L + 100, across: HALF_W } },
  { name: 'left edge', x: -HALF_W, z: -100, on: { along: HALF_L - 100, across: -HALF_W } },
  { name: '1 m right of the edge', x: HALF_W + 1, z: 0, on: null },
  { name: '1 m left of the edge', x: -HALF_W - 1, z: 0, on: null },
  { name: '1 m before the start', x: 0, z: -HALF_L - 1, on: null },
  { name: '1 m past the end', x: 0, z: HALF_L + 1, on: null },
];
for (const c of RUNWAY_CASES) {
  test(`runwayAt: ${c.name} → ${c.on ? 'on' : 'null'}`, () => {
    assert.deepEqual(runwayAt(c.x, c.z), c.on);
  });
}

// ---- terrain --------------------------------------------------------------

test('terrain: the runway is flat (±0.1 m)', () => {
  for (let z = -HALF_L; z <= HALF_L; z += 25) {
    for (const x of [-HALF_W, 0, HALF_W]) assert.ok(Math.abs(heightAt(x, z)) <= 0.1, `(${x}, ${z})`);
  }
});

test('terrain: every landmark pad is flat (±0.1 m) out to the pad radius', () => {
  for (const lm of LANDMARKS) {
    const ref = heightAt(lm.pos.x, lm.pos.z);
    for (let r = 0; r <= PAD_RADIUS; r += PAD_RADIUS / 4) {
      for (let a = 0; a < 2 * Math.PI; a += Math.PI / 8) {
        const h = heightAt(lm.pos.x + r * Math.cos(a), lm.pos.z + r * Math.sin(a));
        assert.ok(Math.abs(h - ref) <= 0.1, `${lm.id}: ${h.toFixed(2)} vs ${ref.toFixed(2)} at r=${r}`);
      }
    }
  }
});

test('terrain: heightAt is deterministic, finite and within [-20, 400] m over a 1 km grid', () => {
  let min = Infinity;
  let max = -Infinity;
  for (let x = -HALF_SIZE; x <= HALF_SIZE; x += 1000) {
    for (let z = -HALF_SIZE; z <= HALF_SIZE; z += 1000) {
      const h = heightAt(x, z);
      assert.ok(Number.isFinite(h), `finite at (${x}, ${z})`);
      assert.equal(heightAt(x, z), h, `deterministic at (${x}, ${z})`);
      assert.ok(h >= -20 && h <= 400, `${h} at (${x}, ${z})`);
      min = Math.min(min, h);
      max = Math.max(max, h);
    }
  }
  assert.ok(max >= 100, `there are hills (max ${max.toFixed(0)} m)`);
  assert.ok(min < 0, `there is ocean (min ${min.toFixed(0)} m)`);
});

// A cruise reset clears the ground by staying above maxHeight (#40), so no spot may exceed it.
// A 25 m grid is far finer than the shortest hill wavelength (about 2.3 km).
test('terrain: no ground is higher than WORLD.maxHeight (25 m grid over the whole world)', () => {
  let top = { h: -Infinity, x: 0, z: 0 };
  for (let x = -HALF_SIZE; x <= HALF_SIZE; x += 25) {
    for (let z = -HALF_SIZE; z <= HALF_SIZE; z += 25) {
      const h = WORLD.heightAt(x, z);
      if (!(h <= top.h)) top = { h, x, z }; // a NaN is kept, so it fails below
    }
  }
  assert.ok(top.h <= WORLD.maxHeight, `${top.h} m at (${top.x}, ${top.z}) is above maxHeight ${WORLD.maxHeight} m`);
});

test('terrain: ocean at the edges of the world', () => {
  for (let t = -HALF_SIZE; t <= HALF_SIZE; t += 500) {
    for (const [x, z] of [[t, HALF_SIZE], [t, -HALF_SIZE], [HALF_SIZE, t], [-HALF_SIZE, t]]) {
      assert.ok(heightAt(/** @type {number} */ (x), /** @type {number} */ (z)) < 0, `sea at (${x}, ${z})`);
    }
  }
});

// ---- landmarks ------------------------------------------------------------

test('landmarks: 6–8 entries, unique ids, inside the bounds, at least 2 km apart and from home, each with a name and a fact in both languages', () => {
  assert.ok(LANDMARKS.length >= 6 && LANDMARKS.length <= 8, `${LANDMARKS.length} landmarks`);
  assert.equal(new Set(LANDMARKS.map((l) => l.id)).size, LANDMARKS.length, 'unique ids');
  for (const lm of LANDMARKS) {
    assert.ok(Math.abs(lm.pos.x) < HALF_SIZE - 1500 && Math.abs(lm.pos.z) < HALF_SIZE - 1500, `${lm.id} inside the land`);
    assert.ok(Math.hypot(lm.pos.x, lm.pos.z) >= 2000, `${lm.id} at least 2 km from home`);
    for (const other of LANDMARKS) {
      if (other === lm) continue;
      const d = Math.hypot(lm.pos.x - other.pos.x, lm.pos.z - other.pos.z);
      assert.ok(d >= 2000, `${lm.id}–${other.id} ${d.toFixed(0)} m apart`);
    }
    for (const key of [lm.nameKey, lm.factKey]) {
      assert.ok(EN[key].length > 0, `${key} in EN`);
      assert.ok(ZH_TW[key].length > 0, `${key} in ZH_TW`);
    }
  }
});

// ---- sun ------------------------------------------------------------------

/** @param {number} hex */
const channels = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
/** @param {number} hex */
const luma = (hex) => {
  const [r = 0, g = 0, b = 0] = channels(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** @param {import('../types/contracts.js').Vec3} v */
const azimuthDeg = (v) => (Math.atan2(v.x, v.z) * 180) / Math.PI; // 0 north, +90 east, -90 west

const SUN_CASES = [
  { name: '07:00 low in the east', hours: 7, low: true, side: 'east' },
  { name: '12:00 highest', hours: 12, low: false, side: 'south' },
  { name: '18:00 low in the west', hours: 18, low: true, side: 'west' },
];
for (const c of SUN_CASES) {
  test(`sunAt table: ${c.name}`, () => {
    const { sunDir } = sunAt(c.hours);
    assert.ok(Math.abs(Math.hypot(sunDir.x, sunDir.y, sunDir.z) - 1) < 1e-9, 'unit vector');
    if (c.low) assert.ok(sunDir.y >= 0 && sunDir.y < 0.35, `low: y=${sunDir.y.toFixed(2)}`);
    const az = azimuthDeg(sunDir);
    if (c.side === 'east') assert.ok(az > 45 && az < 135, `east: azimuth ${az.toFixed(0)}°`);
    if (c.side === 'west') assert.ok(az < -45 && az > -135, `west: azimuth ${az.toFixed(0)}°`);
  });
}

test('sunAt: 12:00 is the highest sun of the day', () => {
  const noon = sunAt(12).sunDir.y;
  for (let h = 6; h <= 18.5; h += 0.25) assert.ok(sunAt(h).sunDir.y <= noon + 1e-12, `${h}h`);
});

// The cockpit camera has a 60° vertical FOV and no tilt, so in level flight the view
// reaches 30° above the nose. With the sun disc's ~3° radius and a little margin, a
// preset sun must sit at most 25° up to be in view when the plane heads toward it.
for (const [name, hours] of Object.entries(SUN_PRESETS)) {
  test(`sunAt: the ${name} preset sun is in the level-flight view (0 < elevation <= 25°)`, () => {
    const { sunDir } = sunAt(hours);
    const elevation = (Math.asin(sunDir.y) * 180) / Math.PI;
    assert.ok(elevation > 0 && elevation <= 25, `${hours}:00 elevation ${elevation.toFixed(1)}°`);
  });
}

test('advanceClock: about a 6-minute day from 06:00 to 18:30, then wraps back to 06:00', () => {
  assert.equal(DAY_SECONDS, 360);
  let h = 6;
  const dt = 0.25;
  /** @type {number[]} */
  const trace = [];
  for (let t = 0; t < DAY_SECONDS; t += dt) {
    h = advanceClock(h, dt);
    trace.push(h);
  }
  assert.ok(Math.abs(h - 6) < 1e-6, `back at 06:00 after one cycle, got ${h}`);
  const reached = Math.max(...trace.filter((x) => x >= 6 && x <= 18.5));
  assert.ok(reached > 18.4, `the day reaches 18:30 (max ${reached.toFixed(2)})`);
  // The daylight part is most of the cycle: 06:00 → 18:30 takes 350 s.
  let s = 6;
  let secs = 0;
  while (s < 18.5 - 1e-9) { s = advanceClock(s, 1); secs++; }
  assert.ok(secs >= 345 && secs <= 352, `06:00 → 18:30 in ${secs} s`);
});

test('advanceClock: always returns a time of day in [0, 24)', () => {
  let h = 6;
  for (let i = 0; i < 2000; i++) {
    h = advanceClock(h, 0.37);
    assert.ok(h >= 0 && h < 24, `${h}`);
  }
});

test('sky colors are continuous across the day wrap (no channel jumps more than 8/255 per second)', () => {
  const dt = 0.1;
  let h = 17; // straight through dusk, the twilight cross-fade and dawn
  let prev = sunAt(h);
  for (let t = 0; t < DAY_SECONDS + 60; t += dt) {
    h = advanceClock(h, dt);
    const next = sunAt(h);
    for (const k of /** @type {const} */ (['skyTop', 'skyHorizon', 'sunColor'])) {
      const a = channels(prev[k]);
      const b = channels(next[k]);
      for (let i = 0; i < 3; i++) {
        const jump = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
        assert.ok(jump <= 8 * dt + 1, `${k} channel ${i} jumps ${jump} at ${h.toFixed(3)}h`);
      }
    }
    assert.ok(Math.abs(next.sunIntensity - prev.sunIntensity) <= 0.05 * dt + 1e-9, `intensity at ${h.toFixed(3)}h`);
    assert.ok(Math.abs(next.ambient - prev.ambient) <= 0.05 * dt + 1e-9, `ambient at ${h.toFixed(3)}h`);
    prev = next;
  }
});

test('sky never darker than the dusk floor', () => {
  for (let h = 0; h < 24; h += 0.05) {
    const s = sunAt(h);
    assert.ok(luma(s.skyTop) >= luma(DUSK_FLOOR.skyTop) - 1e-9, `sky top at ${h.toFixed(2)}h`);
    assert.ok(luma(s.skyHorizon) >= luma(DUSK_FLOOR.skyHorizon) - 1e-9, `horizon at ${h.toFixed(2)}h`);
    assert.ok(s.sunIntensity >= DUSK_FLOOR.sunIntensity - 1e-9, `intensity at ${h.toFixed(2)}h`);
    assert.ok(s.ambient >= DUSK_FLOOR.ambient - 1e-9, `ambient at ${h.toFixed(2)}h`);
  }
});

test('sun presets jump to 07:00, 12:00 and 18:00', () => {
  assert.deepEqual({ ...SUN_PRESETS }, { morning: 7, noon: 12, sunset: 18 });
});

const PRESET_CASES = [
  { from: 6, to: 7 },
  { from: 7, to: 12 },
  { from: 9.5, to: 12 },
  { from: 12, to: 18 },
  { from: 15, to: 18 },
  { from: 18, to: 7 },
  { from: 18.4, to: 7 },
  { from: 2, to: 7 },
];
for (const c of PRESET_CASES) {
  test(`nextSunPreset: a tap at ${c.from}h jumps to ${c.to}:00`, () => {
    assert.equal(nextSunPreset(c.from), c.to);
  });
}
