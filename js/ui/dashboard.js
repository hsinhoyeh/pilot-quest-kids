// dashboard.js — the cockpit panel (cockpit dashboard design, decision 1): radar, compass and
// dials as inline SVG over the 3D view. DOM. Every element is built once per flight; `render`
// writes attributes only on the instruments whose redraw key changed, and never reads layout.
// What to show comes from js/core/instruments.js; here radar units only become picture units.

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').DashboardReadings} DashboardReadings */
/** @typedef {import('../../types/contracts.js').DashboardSpec} DashboardSpec */
/** @typedef {import('../../types/contracts.js').DialReading} DialReading */
/** @typedef {import('../../types/contracts.js').DialSpec} DialSpec */
/** @typedef {import('../../types/contracts.js').InstrumentKind} InstrumentKind */
/** @typedef {import('../../types/contracts.js').RadarMark} RadarMark */
/** @typedef {import('../../types/contracts.js').StringKey} StringKey */
/** @typedef {import('../../types/contracts.js').Zone} Zone */
/** @typedef {Pick<ReturnType<typeof createI18n>, 't' | 'set'>} I18n */
/** @typedef {{ draw(r: DashboardReadings): void; speak(r: DashboardReadings): void }} Instrument draw: only when the key changed; speak: on every render */

const SVG = 'http://www.w3.org/2000/svg';

// Picture units: every face is 100 × 100 with the centre at (0, 0).
/** The radar's rim (1 in radar units). */
const RADAR_R = 46;
/** A bar is at least this long: 6 px on a phone's 77 px face. */
const MIN_BAR = 8;
/** The zone arcs' radius. */
const ARC_R = 42;
/** The needle turns from -135° at 0 to +135° at the dial's max, clockwise from the top. */
const NEEDLE_MIN_DEG = -135;
const NEEDLE_SWEEP_DEG = 270;

const POINTS = /** @type {const} */ (['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);
/** Directions from the nose, clockwise, 45° each. @type {readonly StringKey[]} */
const DIRECTIONS = ['rel_ahead', 'rel_aheadRight', 'rel_right', 'rel_behindRight', 'rel_behind', 'rel_behindLeft', 'rel_left', 'rel_aheadLeft'];
/** @type {readonly Zone[]} */
const ZONES = ['green', 'yellow', 'red'];
/** @type {Readonly<Record<InstrumentKind, StringKey>>} */
const NAME = { radar: 'dash_radar', compass: 'dash_compass', speed: 'dash_speed', altitude: 'dash_altitude' };
/** @type {Readonly<Record<DialSpec['unit'], StringKey>>} */
const UNIT = { 'km/h': 'unit_kmh', m: 'unit_m' };

/** A tenth of a unit is under a fifth of a pixel. */
const round = (/** @type {number} */ v) => Math.round(v * 10) / 10 + 0;

/** @param {number} deg clockwise from the top @param {number} r @returns {[number, number]} */
const polar = (deg, r) => {
  const a = (deg * Math.PI) / 180;
  return [round(r * Math.sin(a)), round(-r * Math.cos(a))];
};

/** @param {number} value @param {number} max @returns {number} the needle's angle at `value` */
const dialDeg = (value, max) => NEEDLE_MIN_DEG + (NEEDLE_SWEEP_DEG * value) / max;

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {Readonly<Record<string, string | number>>} attrs
 * @param {readonly Element[]} [children]
 * @returns {SVGElement}
 */
function svg(doc, tag, attrs, children = []) {
  const el = /** @type {SVGElement} */ (doc.createElementNS(SVG, tag));
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
}

/**
 * @param {Document} doc
 * @param {string} tag
 * @param {string} className
 * @returns {HTMLElement}
 */
function html(doc, tag, className) {
  const el = doc.createElement(tag);
  el.className = className;
  return el;
}

/** The picture of one instrument. @param {Document} doc @param {readonly Element[]} children */
const picture = (doc, children) => svg(doc, 'svg', { viewBox: '-50 -50 100 100', 'aria-hidden': 'true' }, [
  svg(doc, 'circle', { class: 'dash-bezel', r: 48 }), ...children,
]);

/**
 * @param {HTMLElement} face
 * @param {DashboardSpec} spec
 * @param {I18n} i18n
 * @returns {Instrument}
 */
function buildRadar(face, spec, i18n) {
  const doc = face.ownerDocument;
  const coast = svg(doc, 'path', { class: 'dash-coast', d: '', 'clip-path': 'url(#dash-radar-clip)' });
  const target = svg(doc, 'circle', { class: 'dash-target', r: 6, visibility: 'hidden' });
  const marks = new Map(spec.marks.map((m) => [m.id, buildMark(doc, m, spec.rangeM)]));
  const names = new Map(spec.marks.map((m) => [m.id, m.nameKey]));
  face.setAttribute('role', 'img');
  face.replaceChildren(picture(doc, [
    svg(doc, 'clipPath', { id: 'dash-radar-clip' }, [svg(doc, 'circle', { r: RADAR_R })]),
    svg(doc, 'circle', { class: 'dash-ring', r: RADAR_R }),
    svg(doc, 'circle', { class: 'dash-ring', r: round((RADAR_R * spec.ringM) / spec.rangeM) }),
    coast,
    ...marks.values(),
    target,
    svg(doc, 'path', { class: 'dash-vehicle', d: 'M0 -6L4 5L0 3L-4 5Z' }),
  ]));
  let spoken = '';
  return {
    draw({ contacts, coast: c }) {
      let d = '';
      for (let i = 0; i + 3 < c.length; i += 4) {
        const [ax, ay, bx, by] = c.slice(i, i + 4).map((v, k) => round((k % 2 ? -v : v) * RADAR_R));
        d += `M${ax} ${ay}L${bx} ${by}`;
      }
      coast.setAttribute('d', d);
      const shown = new Map(contacts.map((k) => [k.id, k]));
      let ring = 'hidden';
      for (const [id, el] of marks) {
        const k = shown.get(id);
        el.setAttribute('visibility', k ? 'visible' : 'hidden');
        if (!k) continue;
        const at = `translate(${round(k.x * RADAR_R)} ${round(-k.y * RADAR_R)})`;
        el.setAttribute('transform', k.barDeg === undefined ? at : `${at} rotate(${k.barDeg})`);
        el.setAttribute('data-highlighted', String(k.highlighted));
        if (k.highlighted) {
          ring = 'visible';
          target.setAttribute('transform', at);
        }
      }
      target.setAttribute('visibility', ring);
    },
    speak({ contacts }) {
      // Not behind the redraw key: a pinned mark stays put on the rim while its distance changes.
      const k = contacts.find((c) => c.highlighted);
      const km = k ? Math.round(k.distanceM / 1000) : 0;
      const dir = k ? ((Math.round(k.bearingDeg / 45) % 8) + 8) % 8 : 0;
      const say = k ? `${k.id}|${km}|${dir}` : 'free';
      if (say === spoken) return;
      spoken = say;
      const nameKey = k && names.get(k.id);
      face.setAttribute('aria-label', nameKey
        ? i18n.t('dash_radar_value', { name: i18n.t(nameKey), km: String(km), dir: i18n.t(DIRECTIONS[dir] ?? 'rel_ahead') })
        : i18n.t('dash_radar_free'));
    },
  };
}

/** @param {Document} doc @param {RadarMark} mark @param {number} rangeM @returns {SVGElement} */
function buildMark(doc, mark, rangeM) {
  const attrs = { class: `dash-mark dash-mark-${mark.kind}`, 'data-mark': mark.id, visibility: 'hidden' };
  if (mark.headingRad !== undefined && mark.lengthM !== undefined) {
    const half = round(Math.max(MIN_BAR, (mark.lengthM / rangeM) * RADAR_R) / 2);
    return svg(doc, 'path', { ...attrs, d: `M0 ${-half}V${half}` });
  }
  if (mark.kind === 'harbor') return svg(doc, 'path', { ...attrs, d: 'M-3.5 -3.5H3.5V3.5H-3.5Z' });
  return svg(doc, 'circle', { ...attrs, r: 2.6 });
}

/**
 * @param {HTMLElement} face
 * @param {I18n} i18n
 * @returns {Instrument}
 */
function buildCompass(face, i18n) {
  const doc = face.ownerDocument;
  const ticks = [];
  for (let deg = 0; deg < 360; deg += 30) {
    if (deg % 90) ticks.push(svg(doc, 'path', { class: 'dash-tick', d: 'M0 -42V-36', transform: `rotate(${deg})` }));
  }
  const letters = /** @type {const} */ (['dir_n', 'dir_e', 'dir_s', 'dir_w']).map((key, i) => {
    const el = svg(doc, 'text', { class: i === 0 ? 'dash-cardinal dash-north' : 'dash-cardinal', y: -29, transform: `rotate(${i * 90})` });
    el.textContent = i18n.t(key);
    return el;
  });
  const card = svg(doc, 'g', { class: 'dash-card' }, [...ticks, ...letters]);
  const point = html(doc, 'span', 'dash-point');
  face.setAttribute('role', 'img');
  face.replaceChildren(picture(doc, [card, svg(doc, 'path', { class: 'dash-lubber', d: 'M0 -40L-4 -48H4Z' })]), point);
  /** @type {DashboardReadings['point'] | null} */
  let shown = null;
  return {
    draw(r) {
      card.setAttribute('transform', `rotate(${-r.headingDeg})`);
      if (r.point === shown) return;
      shown = r.point;
      const dir = /** @type {const} */ (`dir_${r.point}`);
      i18n.set(point, dir);
      // Spoken as coarsely as it reads: the point and its own bearing, not every degree.
      const deg = String(POINTS.indexOf(r.point) * 45);
      face.setAttribute('aria-label', i18n.t('dash_compass_value', { name: i18n.t('dash_compass'), dir: i18n.t(dir), deg }));
    },
    speak() {},
  };
}

/**
 * @param {HTMLElement} face
 * @param {DialSpec} dial
 * @param {I18n} i18n
 * @returns {Instrument}
 */
function buildDial(face, dial, i18n) {
  const doc = face.ownerDocument;
  const arcs = ZONES.map((zone) => ({ zone, el: svg(doc, 'path', { class: `dash-arc dash-arc-${zone}`, d: '' }) }));
  const scale = svg(doc, 'g', {});
  const needle = svg(doc, 'path', { class: 'dash-needle', d: 'M-2 6L0 -37L2 6Z' });
  const number = svg(doc, 'text', { class: 'dash-number', y: 38 });
  face.setAttribute('role', 'meter');
  face.setAttribute('aria-label', i18n.t(NAME[dial.kind]));
  face.setAttribute('aria-valuemin', '0');
  face.replaceChildren(picture(doc, [...arcs.map((a) => a.el), scale, needle, svg(doc, 'circle', { class: 'dash-hub', r: 5 }), number]));
  let max = 0; // the scale is the model's: built with the first reading, then left alone
  /** @type {DialReading['bands'] | null} */
  let bands = null;
  let spoken = '';
  return {
    draw(r) {
      const reading = r.dials.find((d) => d.kind === dial.kind);
      if (!reading) return;
      if (reading.max !== max) {
        max = reading.max;
        scale.replaceChildren(...buildScale(doc, dial, max));
        face.setAttribute('aria-valuemax', String(max));
      }
      if (reading.bands !== bands) {
        bands = reading.bands;
        for (const { zone, el } of arcs) el.setAttribute('d', bands.filter((b) => b.zone === zone).map((b) => arcPath(b.from, b.to, max)).join(''));
      }
      needle.setAttribute('transform', `rotate(${reading.angleDeg})`);
      const say = `${reading.value}|${reading.zone}`;
      if (say === spoken) return;
      spoken = say;
      const value = String(reading.value);
      number.textContent = value;
      face.setAttribute('data-zone', reading.zone);
      face.setAttribute('aria-valuenow', value);
      face.setAttribute('aria-valuetext', i18n.t('dash_dial_value', { value, unit: i18n.t(UNIT[reading.unit]), zone: i18n.t(`zone_${reading.zone}`) }));
    },
    speak() {},
  };
}

/** The labelled ticks from 0 to `max`. @param {Document} doc @param {DialSpec} dial @param {number} max */
function buildScale(doc, dial, max) {
  const out = [];
  for (let v = 0; v <= max; v += dial.tickStep) {
    const deg = dialDeg(v, max);
    const [x, y] = polar(deg, 29);
    const label = svg(doc, 'text', { class: 'dash-tick-label', x, y });
    label.textContent = String(v);
    out.push(svg(doc, 'path', { class: 'dash-tick', d: 'M0 -45V-37', transform: `rotate(${round(deg)})` }), label);
  }
  return out;
}

/** @param {number} from @param {number} to @param {number} max @returns {string} */
function arcPath(from, to, max) {
  const [a, b] = [dialDeg(from, max), dialDeg(to, max)];
  return `M${polar(a, ARC_R).join(' ')}A${ARC_R} ${ARC_R} 0 ${b - a > 180 ? 1 : 0} 1 ${polar(b, ARC_R).join(' ')}`;
}

/**
 * Builds the panel in `root` for one flight: the radar, the compass, then the spec's dials.
 * @param {HTMLElement} root
 * @param {DashboardSpec} spec
 * @param {I18n} [i18n] defaults to English
 * @returns {{ render(readings: DashboardReadings): void; stats(): Readonly<Partial<Record<InstrumentKind, number>>> }}
 *   `stats` counts how often each instrument was redrawn
 */
export function attachDashboard(root, spec, i18n = createI18n('en')) {
  const doc = root.ownerDocument;
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', i18n.t('dash_panel'));
  /** @type {HTMLElement[]} */
  const boxes = [];
  /**
   * @param {InstrumentKind} kind
   * @param {(face: HTMLElement) => Instrument} build
   * @param {StringKey} [unit]
   */
  const add = (kind, build, unit) => {
    const face = html(doc, 'div', 'dash-face');
    const label = html(doc, 'div', 'dash-label');
    label.setAttribute('aria-hidden', 'true'); // the face carries the name
    const name = html(doc, 'span', 'dash-name');
    i18n.set(name, NAME[kind]);
    label.append(name);
    if (unit) {
      const el = html(doc, 'span', 'dash-unit');
      i18n.set(el, unit);
      label.append(el);
    }
    const box = html(doc, 'div', 'dash-instrument');
    box.setAttribute('data-instrument', kind);
    box.append(face, label);
    boxes.push(box);
    return { kind, ...build(face), key: /** @type {string | undefined} */ (undefined), redraws: 0 };
  };
  const instruments = [
    add('radar', (face) => buildRadar(face, spec, i18n)),
    add('compass', (face) => buildCompass(face, i18n)),
    ...spec.dials.map((dial) => add(dial.kind, (face) => buildDial(face, dial, i18n), UNIT[dial.unit])),
  ];
  root.replaceChildren(...boxes);
  return {
    render(readings) {
      for (const it of instruments) {
        it.speak(readings);
        const key = readings.keys[it.kind];
        if (key === undefined || key === it.key) continue;
        it.key = key;
        it.redraws++;
        it.draw(readings);
      }
    },
    stats: () => Object.fromEntries(instruments.map((it) => [it.kind, it.redraws])),
  };
}
