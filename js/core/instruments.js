// instruments.js — what the cockpit panel shows, as plain readings (cockpit dashboard design,
// decision 2). Pure: js/ui/dashboard.js draws the readings and does no maths of its own.
//
/** @typedef {import('../../types/contracts.js').BaseVehicleState} BaseVehicleState */
/** @typedef {import('../../types/contracts.js').DashboardReadings} DashboardReadings */
/** @typedef {import('../../types/contracts.js').DashboardSpec} DashboardSpec */
/** @typedef {import('../../types/contracts.js').DialKind} DialKind */
/** @typedef {import('../../types/contracts.js').DialReading} DialReading */
/** @typedef {import('../../types/contracts.js').DialSpec} DialSpec */
/** @typedef {import('../../types/contracts.js').GaugeReading} GaugeReading */
/** @typedef {import('../../types/contracts.js').InstrumentKind} InstrumentKind */
/** @typedef {import('../../types/contracts.js').MissionState} MissionState */
/** @typedef {import('../../types/contracts.js').Phase} Phase */
/** @typedef {import('../../types/contracts.js').RadarContact} RadarContact */
/** @typedef {import('../../types/contracts.js').ZoneBand} ZoneBand */

/** The panel's band: at most this fraction of the viewport height, along the bottom. */
export const PANEL_BAND_FRACTION = 0.25;

/** The needle's angle at 0, in degrees (+135 at the dial's max). */
const NEEDLE_MIN_DEG = -135;
const NEEDLE_SWEEP_DEG = 270;

/** Where a pinned mark sits, in radar units: just inside the bezel. */
const RIM = 0.92;

/** Radar coordinates are whole steps of 1/QUANTA of the radius. */
const QUANTA = 128;

/** How many values of a dial `zoneBands` asks the zone rule about. */
const BAND_SAMPLES = 200;

/** @type {readonly DashboardReadings['point'][]} clockwise from north, 45° each */
const POINTS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** @param {number} v @returns {number} `v` to the nearest radar step (never -0) */
const quantise = (v) => Math.round(v * QUANTA) / QUANTA + 0;

/** @param {number} deg @returns {number} the same angle in -180..180 */
const wrapDeg = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** @param {DialSpec['unit']} unit @returns {number} shown units per sim unit (m/s or m) */
const unitFactor = (unit) => (unit === 'km/h' ? 3.6 : 1);

/**
 * A world point in the vehicle's frame, in radar units: x right of the nose, y ahead.
 * @param {BaseVehicleState} state
 * @param {number} worldX
 * @param {number} worldZ
 * @param {number} rangeM
 * @returns {[number, number]} not yet quantised
 */
function toRadar(state, worldX, worldZ, rangeM) {
  const dx = worldX - state.pos.x;
  const dz = worldZ - state.pos.z;
  const cos = Math.cos(state.heading);
  const sin = Math.sin(state.heading);
  return [(dx * cos - dz * sin) / rangeM, (dx * sin + dz * cos) / rangeM];
}

/**
 * The marks the radar shows, in the vehicle's frame, heading up. A mark out of range is pinned
 * to the rim in its true direction if it is highlighted or in `always`, and left out otherwise.
 * @param {DashboardSpec} spec
 * @param {BaseVehicleState} state
 * @param {string | null} highlightId an id that names no mark highlights nothing
 * @returns {readonly RadarContact[]}
 */
export function radarContacts(spec, state, highlightId) {
  /** @type {RadarContact[]} */
  const contacts = [];
  for (const mark of spec.marks) {
    let [x, y] = toRadar(state, mark.pos.x, mark.pos.z, spec.rangeM);
    const r = Math.hypot(x, y);
    const highlighted = mark.id === highlightId;
    const pinned = r > 1;
    if (pinned) {
      if (!highlighted && !spec.always.includes(mark.id)) continue;
      x *= RIM / r;
      y *= RIM / r;
    }
    contacts.push({
      id: mark.id,
      kind: mark.kind,
      x: quantise(x),
      y: quantise(y),
      distanceM: r * spec.rangeM,
      bearingDeg: (Math.atan2(x, y) * 180) / Math.PI,
      pinned,
      highlighted,
      // Only a mark with a heading and a length is a bar.
      ...(mark.headingRad === undefined || mark.lengthM === undefined ? {} : {
        barDeg: Math.round(wrapDeg(((mark.headingRad - state.heading) * 180) / Math.PI)) + 0,
        barLen: mark.lengthM / spec.rangeM,
      }),
    });
  }
  return contacts;
}

/**
 * The heading as a whole degree in 0..359, and the nearest of the 8 compass points.
 * @param {BaseVehicleState} state
 * @returns {Pick<DashboardReadings, 'headingDeg' | 'point'>}
 */
export function compassReading(state) {
  const headingDeg = ((Math.round((state.heading * 180) / Math.PI) % 360) + 360) % 360;
  return { headingDeg, point: /** @type {DashboardReadings['point']} */ (POINTS[Math.round(headingDeg / 45) % 8]) };
}

/**
 * One dial from the module's own gauge, in the dial's shown units. The zone is the gauge's.
 * @param {DialSpec} dial
 * @param {GaugeReading} gauge
 * @param {readonly ZoneBand[]} bands
 * @returns {DialReading}
 */
export function dialReading(dial, gauge, bands) {
  const shown = gauge.value * unitFactor(dial.unit);
  const max = dialMax(dial, gauge);
  const swept = Math.min(1, Math.max(0, shown / max));
  return {
    kind: dial.kind,
    unit: dial.unit,
    value: Math.round(shown / dial.numberStep) * dial.numberStep + 0,
    max,
    angleDeg: Math.round(NEEDLE_MIN_DEG + NEEDLE_SWEEP_DEG * swept) + 0,
    zone: gauge.zone,
    bands,
  };
}

/**
 * The gauge's max in shown units, rounded up to a labelled tick.
 * @param {DialSpec} dial
 * @param {GaugeReading} gauge
 * @returns {number}
 */
function dialMax(dial, gauge) {
  const k = unitFactor(dial.unit);
  return Math.ceil((gauge.max * k) / dial.tickStep) * dial.tickStep;
}

/**
 * A dial's coloured arcs, from the module's own zone rules: they are asked at evenly spaced
 * values from 0 to `max` and equal neighbours merged, so no threshold is copied here. A boundary
 * lies halfway between the two samples that disagree.
 * @template {BaseVehicleState} S
 * @param {(s: S, phase: Phase) => readonly GaugeReading[]} gauges
 * @param {S} state
 * @param {Phase} phase
 * @param {DialKind} kind
 * @param {number} max the dial's max, in shown units
 * @returns {readonly ZoneBand[]}
 */
export function zoneBands(gauges, state, phase, kind, max) {
  const k = unitFactor(kind === 'speed' ? 'km/h' : 'm');
  const step = max / (BAND_SAMPLES - 1);
  /** @type {{ from: number, to: number, zone: GaugeReading['zone'] }[]} */
  const bands = [];
  for (let i = 0; i < BAND_SAMPLES; i++) {
    const v = (i * step) / k;
    const probe = kind === 'speed' ? { ...state, speed: v } : { ...state, pos: { ...state.pos, y: v } };
    const zone = gauges(probe, phase).find((g) => g.kind === kind)?.zone;
    if (zone === undefined) return []; // the module has no such gauge
    const last = bands.at(-1);
    if (last === undefined) bands.push({ from: 0, to: max, zone });
    else if (last.zone !== zone) {
      last.to = (i - 0.5) * step;
      bands.push({ from: last.to, to: max, zone });
    }
  }
  return bands;
}

/**
 * The shoreline segments that meet the radar's square, in radar units. A segment may reach past
 * the square; the adapter clips to the circle.
 * @param {Float64Array} shore flat [ax, az, bx, bz, ...] in world metres (`shoreSegments`); never written to
 * @param {BaseVehicleState} state
 * @param {number} rangeM
 * @returns {readonly number[]} flat [ax, ay, bx, by, ...]
 */
export function coastInRange(shore, state, rangeM) {
  /** @type {number[]} */
  const out = [];
  for (let i = 0; i < shore.length; i += 4) {
    const [ax, ay] = toRadar(state, /** @type {number} */ (shore[i]), /** @type {number} */ (shore[i + 1]), rangeM);
    const [bx, by] = toRadar(state, /** @type {number} */ (shore[i + 2]), /** @type {number} */ (shore[i + 3]), rangeM);
    if (Math.min(ax, bx) > 1 || Math.max(ax, bx) < -1 || Math.min(ay, by) > 1 || Math.max(ay, by) < -1) continue;
    out.push(quantise(ax), quantise(ay), quantise(bx), quantise(by));
  }
  return out;
}

/**
 * The radar's redraw key: everything it draws, as whole numbers. The coast is its length and a
 * checksum, so the key stays short.
 * @param {number} headingDeg
 * @param {readonly RadarContact[]} contacts
 * @param {readonly number[]} coast
 * @returns {string}
 */
function radarKey(headingDeg, contacts, coast) {
  const marks = contacts.map((c) =>
    `${c.id},${c.x * QUANTA},${c.y * QUANTA},${Number(c.highlighted)},${Number(c.pinned)},${c.barDeg ?? ''}`);
  let sum = 0;
  for (const v of coast) sum = (Math.imul(sum, 31) + v * QUANTA) | 0;
  return `${headingDeg};${marks.join(';')};${coast.length},${sum}`;
}

/**
 * The panel's instruments for one flight. `gauges` is the vehicle module's own.
 * @template {BaseVehicleState} S
 * @param {DashboardSpec} spec
 * @param {(s: S, phase: Phase) => readonly GaugeReading[]} gauges
 * @returns {{ read(state: S, phase: Phase, mission: MissionState | null, shore: Float64Array | null): DashboardReadings }}
 *   `shore` is null for a spec with no coast
 */
export function createInstruments(spec, gauges) {
  // The arcs depend only on the phase, so each dial's are sampled once per phase.
  /** @type {Map<string, readonly ZoneBand[]>} */
  const memo = new Map();
  return {
    read(state, phase, mission, shore) {
      const readings = gauges(state, phase);
      const compass = compassReading(state);
      const contacts = radarContacts(spec, state, spec.highlight(mission));
      const coast = shore === null ? [] : coastInRange(shore, state, spec.rangeM);
      /** @type {DialReading[]} */
      const dials = [];
      /** @type {Partial<Record<InstrumentKind, string>>} */
      const keys = { radar: radarKey(compass.headingDeg, contacts, coast), compass: `${compass.headingDeg}` };
      for (const dial of spec.dials) {
        const gauge = readings.find((g) => g.kind === dial.kind);
        if (gauge === undefined) continue; // the contract test rules it out
        let bands = memo.get(`${phase}|${dial.kind}`);
        if (bands === undefined) {
          bands = zoneBands(gauges, state, phase, dial.kind, dialMax(dial, gauge));
          memo.set(`${phase}|${dial.kind}`, bands);
        }
        const reading = dialReading(dial, gauge, bands);
        dials.push(reading);
        const arcs = bands.map((b) => `${Math.round(b.to)}${b.zone}`).join();
        keys[dial.kind] = `${reading.value}|${reading.angleDeg}|${reading.zone}|${arcs}`;
      }
      return { ...compass, contacts, coast, dials, keys };
    },
  };
}
