// ground-cache.js — the painted ground map, painted once per page and kept (map look design,
// decision 1 and component 5). No three, no DOM: the scheduler is injected.
// warmGround paints while the start screen shows, in scheduled tasks: the first task builds the
// whole height grid in one go, and each later task paints one band of at most 64 rows (or runs one
// feature pass). groundImage finishes whatever is left synchronously when the flight starts. A `?mode=` link that skips the start
// screen pays the whole paint in groundImage at view init. The height grid is kept here too, so
// the terrain mesh and the painter read one grid, built once.

import { groundLayout } from '../world/ground-layout.js';
import { heightGrid } from '../world/height-grid.js';
import { WORLD } from '../world/terrain.js';
import { downsample2x, paintChunks } from './ground-paint.js';
import { TIERS } from './quality.js';

/** @typedef {import('../../types/contracts.js').GroundImage} GroundImage */
/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */
/** @typedef {import('../../types/contracts.js').Tier} Tier */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * @typedef {object} Entry
 * @property {HeightGrid | null} grid
 * @property {Generator<undefined, GroundImage, void> | null} paint the paint under way
 * @property {GroundImage | null} high the finished TIERS.high.groundMap picture
 * @property {GroundImage | null} low downsample2x of high (the low tier's map, the high map's first mip)
 * @property {boolean} warming a warmGround task chain is scheduled
 */

/** One entry per world (the app has one: WORLD). */
const cache = /** @type {WeakMap<WorldQuery, Entry>} */ (new WeakMap());

/**
 * @param {WorldQuery} world
 * @returns {Entry}
 */
function entry(world) {
  let e = cache.get(world);
  if (!e) {
    e = { grid: null, paint: null, high: null, low: null, warming: false };
    cache.set(world, e);
  }
  return e;
}

/**
 * The world's height grid (js/world/height-grid.js), built on the first call and kept.
 * @param {WorldQuery} [world]
 * @returns {HeightGrid}
 */
export function groundGrid(world = WORLD) {
  const e = entry(world);
  return (e.grid ??= heightGrid(world));
}

/**
 * @param {Entry} e
 * @param {WorldQuery} world
 * @returns {Generator<undefined, GroundImage, void>}
 */
function paint(e, world) {
  return (e.paint ??= paintChunks(groundGrid(world), groundLayout(world), TIERS.high.groundMap));
}

/**
 * Starts painting the world's map in scheduled tasks: the first task builds the height grid,
 * each later one runs one step of paintChunks (one band of at most 64 rows, or one feature pass),
 * then schedules the next. Does nothing while a chain is scheduled or once the map is painted.
 * A throw ends the chain quietly; groundImage then paints from scratch and throws for real.
 * @param {(task: () => void) => void} schedule e.g. `(fn) => setTimeout(fn, 0)`
 * @param {WorldQuery} [world]
 * @returns {void}
 */
export function warmGround(schedule, world = WORLD) {
  const e = entry(world);
  if (e.warming || e.high) return;
  e.warming = true;
  const task = () => {
    if (e.high) { e.warming = false; return; }
    try {
      if (!e.grid) groundGrid(world);
      else {
        const step = paint(e, world).next();
        if (step.done) {
          e.high = step.value;
          e.paint = null;
          e.warming = false;
          return;
        }
      }
    } catch {
      e.paint = null;
      e.warming = false;
      return;
    }
    schedule(task);
  };
  schedule(task);
}

/**
 * The tier's map: the TIERS.high.groundMap picture, or for the low tier its downsample2x.
 * Finishes the paint synchronously first if warmGround has not; each picture is made once.
 * @param {Tier} tier
 * @param {WorldQuery} [world]
 * @returns {GroundImage}
 */
export function groundImage(tier, world = WORLD) {
  const e = entry(world);
  if (!e.high) {
    const gen = paint(e, world);
    e.paint = null; // a throw below leaves nothing half done behind
    for (;;) {
      const step = gen.next();
      if (step.done) { e.high = step.value; break; }
    }
  }
  if (tier === 'high') return e.high;
  return (e.low ??= downsample2x(e.high));
}
