// instruments.js — what the cockpit panel shows, as plain readings (cockpit dashboard design,
// decision 2). Pure: js/ui/dashboard.js draws the readings and does no maths of its own.
//
// STUB until #244 (cockpit D1): the signatures are final, the readings neutral (heading 0, no
// contacts, no coast, needles at 0, green, fixed keys). Only a dial's `max` is real already: it
// belongs to the dial's face, not to the reading.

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

/**
 * The marks the radar shows, in the vehicle's frame, heading up.
 * @param {DashboardSpec} spec
 * @param {BaseVehicleState} state
 * @param {string | null} highlightId an id that names no mark highlights nothing
 * @returns {readonly RadarContact[]}
 */
export function radarContacts(spec, state, highlightId) {
  return [];
}

/**
 * The heading as a whole degree in 0..359, and the nearest of the 8 compass points.
 * @param {BaseVehicleState} state
 * @returns {Pick<DashboardReadings, 'headingDeg' | 'point'>}
 */
export function compassReading(state) {
  return { headingDeg: 0, point: 'n' };
}

/**
 * One dial from the module's own gauge, in the dial's shown units. The zone is the gauge's.
 * @param {DialSpec} dial
 * @param {GaugeReading} gauge
 * @param {readonly ZoneBand[]} bands
 * @returns {DialReading}
 */
export function dialReading(dial, gauge, bands) {
  return { kind: dial.kind, unit: dial.unit, value: 0, max: dialMax(dial, gauge), angleDeg: NEEDLE_MIN_DEG, zone: 'green', bands };
}

/**
 * The gauge's max in shown units, rounded up to a labelled tick.
 * @param {DialSpec} dial
 * @param {GaugeReading} gauge
 * @returns {number}
 */
function dialMax(dial, gauge) {
  const k = dial.unit === 'km/h' ? 3.6 : 1;
  return Math.ceil((gauge.max * k) / dial.tickStep) * dial.tickStep;
}

/**
 * A dial's coloured arcs, from the module's own zone rules.
 * @template {BaseVehicleState} S
 * @param {(s: S, phase: Phase) => readonly GaugeReading[]} gauges
 * @param {S} state
 * @param {Phase} phase
 * @param {DialKind} kind
 * @param {number} max the dial's max, in shown units
 * @returns {readonly ZoneBand[]}
 */
export function zoneBands(gauges, state, phase, kind, max) {
  return [{ from: 0, to: max, zone: 'green' }];
}

/**
 * The shoreline segments in the radar's square, in radar units.
 * @param {Float64Array} shore flat [ax, az, bx, bz, ...] in world metres (`shoreSegments`); never written to
 * @param {BaseVehicleState} state
 * @param {number} rangeM
 * @returns {readonly number[]} flat [ax, ay, bx, by, ...]
 */
export function coastInRange(shore, state, rangeM) {
  return [];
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
  return {
    read(state, phase, mission, shore) {
      const readings = gauges(state, phase);
      /** @type {DialReading[]} */
      const dials = [];
      /** @type {Partial<Record<InstrumentKind, string>>} */
      const keys = { radar: '0', compass: '0' };
      for (const dial of spec.dials) {
        const gauge = readings.find((g) => g.kind === dial.kind);
        if (gauge === undefined) continue; // the contract test rules it out
        dials.push(dialReading(dial, gauge, zoneBands(gauges, state, phase, dial.kind, dialMax(dial, gauge))));
        keys[dial.kind] = '0';
      }
      return {
        ...compassReading(state),
        contacts: radarContacts(spec, state, spec.highlight(mission)),
        coast: shore === null ? [] : coastInRange(shore, state, spec.rangeM),
        dials,
        keys,
      };
    },
  };
}
