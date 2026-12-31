// model-bounds.js — the size of every model's mesh box, written out as literals. This is the one
// oracle the in-frame e2e (e2e/models.spec.js) and test/model-bounds.test.js share: it is NOT
// read from the app's camera data, so a wrong declared bound or a wrong camera offset fails
// against it. The numbers come from the design (docs/architecture/vehicle-models.md) and the
// meshes (js/view/aircraft-mesh.js, js/view/ship-mesh.js, js/view/models/).
//
// Frame (metres, the model's own, as the e2e reads the world): `right` of the centreline, `up`
// from the waterline or the wheels, `ahead` of the centre along the heading. Each is [min, max].
// The box plane is not centred: its nose is 5 m ahead of the origin and its tail 4.1 m behind.
// `bow` is the length of a ship's pointed bow (null for an airplane): the hull narrows in a
// straight line to a point over that length at the front.
//
// `first` is the view a flight starts in and `cycle` the views the view button then shows, in order.

/**
 * @typedef {object} ModelBounds
 * @property {'airplane' | 'ship'} vehicle
 * @property {readonly [number, number]} right
 * @property {readonly [number, number]} up
 * @property {readonly [number, number]} ahead
 * @property {number | null} bow
 * @property {'cockpit' | 'chase'} first
 * @property {readonly string[]} cycle
 */

/** @param {number} lo @param {number} hi @returns {readonly [number, number]} */
const span = (lo, hi) => Object.freeze(/** @type {[number, number]} */ ([lo, hi]));

const AIRPLANE_VIEWS = Object.freeze(['chase', 'side', 'top-down', 'cockpit']);
const SHIP_VIEWS = Object.freeze(['side', 'top-down', 'cockpit', 'chase']);

/** @type {Readonly<Record<string, Readonly<ModelBounds>>>} */
export const MODEL_BOUNDS = Object.freeze({
  // The little plane: 10 m wing span, nose 5 m ahead, tail 4.1 m behind, wheels at 0, fin top 3.3 m.
  airplane: Object.freeze({ vehicle: 'airplane', right: span(-5, 5), up: span(0, 3.3), ahead: span(-4.1, 5), bow: null, first: 'cockpit', cycle: AIRPLANE_VIEWS }),
  // The A350-1000: 16 m long, 16 m across the wings, wheels at 0, fin top at 7 m.
  'a350-1000': Object.freeze({ vehicle: 'airplane', right: span(-8, 8), up: span(0, 7), ahead: span(-8, 8), bow: null, first: 'cockpit', cycle: AIRPLANE_VIEWS }),
  // The A380: 20 m long, 20 m across the wings, wheels at 0, fin top at 9 m.
  a380: Object.freeze({ vehicle: 'airplane', right: span(-10, 10), up: span(0, 9), ahead: span(-10, 10), bow: null, first: 'cockpit', cycle: AIRPLANE_VIEWS }),
  // The propeller plane: 11 m wing span, spinner tip 4.5 m ahead, tail 4 m behind, wheels at 0, fin top 2.9 m.
  prop: Object.freeze({ vehicle: 'airplane', right: span(-5.5, 5.5), up: span(0, 2.9), ahead: span(-4, 4.5), bow: null, first: 'cockpit', cycle: AIRPLANE_VIEWS }),
  // The 747: 18 m long, 18 m across the wings, wheels at 0, fin top at 8 m.
  b747: Object.freeze({ vehicle: 'airplane', right: span(-9, 9), up: span(0, 8), ahead: span(-9, 9), bow: null, first: 'cockpit', cycle: AIRPLANE_VIEWS }),
  // The cruise ship: 80 m x 20 m, 16 m pointed bow, keel 4 m down, mast top 25 m up.
  ship: Object.freeze({ vehicle: 'ship', right: span(-10, 10), up: span(-4, 25), ahead: span(-40, 40), bow: 16, first: 'chase', cycle: SHIP_VIEWS }),
  // The ferry: 60 m x 16 m, 10 m pointed bow, keel 3 m down, mast top 22 m up.
  ferry: Object.freeze({ vehicle: 'ship', right: span(-8, 8), up: span(-3, 22), ahead: span(-30, 30), bow: 10, first: 'chase', cycle: SHIP_VIEWS }),
  // The container ship: 76 m x 18 m, 12 m pointed bow, keel 3.5 m down, mast top 24 m up.
  container: Object.freeze({ vehicle: 'ship', right: span(-9, 9), up: span(-3.5, 24), ahead: span(-38, 38), bow: 12, first: 'chase', cycle: SHIP_VIEWS }),
  // The tugboat: 30 m x 12 m, 7 m pointed bow, keel 2.5 m down, mast top 13 m up.
  tug: Object.freeze({ vehicle: 'ship', right: span(-6, 6), up: span(-2.5, 13), ahead: span(-15, 15), bow: 7, first: 'chase', cycle: SHIP_VIEWS }),
  // The tall ship: 72 m x 16 m, 12 m pointed bow, keel 3 m down, main mast top 31 m up.
  tallship: Object.freeze({ vehicle: 'ship', right: span(-8, 8), up: span(-3, 31), ahead: span(-36, 36), bow: 12, first: 'chase', cycle: SHIP_VIEWS }),
});
