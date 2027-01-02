// flight-events.js — a small typed emitter for what happens in a flight (docs/architecture/
// building-crash.md, decision 4). The main loop emits each fixed step's events; the crash moment
// and, later, the sound subscribe by type without touching the step pipeline.

/** @typedef {import('../../types/contracts.js').SimEvent} SimEvent */

/**
 * @typedef {object} FlightEvents
 * @property {<T extends SimEvent['type']>(type: T, fn: (event: Extract<SimEvent, { readonly type: T }>) => void) => void} on
 *   calls `fn` with every later event of that type
 * @property {(events: readonly SimEvent[]) => void} emit tells the listeners, event by event, in the order they subscribed
 */

/** @returns {FlightEvents} */
export function createFlightEvents() {
  /** @type {{ readonly type: SimEvent['type']; readonly fn: (event: SimEvent) => void }[]} */
  const listeners = [];
  return {
    on(type, fn) {
      listeners.push({ type, fn: /** @type {(event: SimEvent) => void} */ (fn) });
    },
    emit(events) {
      for (const e of events) for (const l of listeners) if (l.type === e.type) l.fn(e);
    },
  };
}
