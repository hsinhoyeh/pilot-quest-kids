// hud.js — flight HUD: gauges with green, yellow and red zones. DOM.
// A gauge is a bar that fills with the reading and takes its colour from the zone, so a child
// can follow "wait for green" without reading. The target card and the sun icon draw
// themselves (target-card.js, sun-button.js); the arrow they show is theirs, not the HUD's.

/** @typedef {import('../../types/contracts.js').GaugeReading} GaugeReading */

/** Last readings drawn into each root, so an unchanged HUD costs no DOM work. */
const drawn = new WeakMap();

/** Fill and value are redrawn only when the rounded fill (percent) or the zone changes. */
const fillPercent = (/** @type {GaugeReading} */ g) => Math.round(Math.min(Math.max(g.value / g.max, 0), 1) * 100);

/**
 * @param {HTMLElement} root
 * @param {readonly GaugeReading[]} gauges
 * @param {number | null} arrow bearing to the target in degrees, or null in free fly (not drawn here)
 * @returns {void}
 */
export function renderHud(root, gauges, arrow) {
  void arrow;
  const signature = gauges.map((g) => `${g.kind}:${g.zone}:${fillPercent(g)}`).join('|');
  if (drawn.get(root) === signature) return;
  drawn.set(root, signature);

  const doc = root.ownerDocument;
  const meters = gauges.map((g) => {
    const meter = doc.createElement('div');
    meter.className = `gauge gauge-${g.kind} gauge-${g.zone}`;
    meter.setAttribute('role', 'meter');
    meter.setAttribute('aria-valuemin', '0');
    meter.setAttribute('aria-valuemax', String(g.max));
    meter.setAttribute('aria-valuenow', String(Math.round(g.value)));
    const fill = doc.createElement('div');
    fill.className = 'gauge-fill';
    fill.style.width = `${fillPercent(g)}%`;
    meter.replaceChildren(fill);
    return meter;
  });
  root.replaceChildren(...meters);
}
