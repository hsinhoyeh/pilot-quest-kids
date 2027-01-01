// height-grid.js — the ground heights on one shared grid, so the terrain mesh and the ground
// painter read the very same numbers (map look design, component 2). Pure.
// Axes: x east, z north (metres). Column k runs east from x = -H, row r runs south from the
// north edge z = +H, the order the terrain mesh lays its vertices out in.

/** @typedef {import('../../types/contracts.js').HeightGrid} HeightGrid */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/** The terrain mesh's cells per side (js/view/terrain-mesh.js SEGMENTS). */
const SEGMENTS = 128;
/** Grid points per cell side: the terrain mesh's coastal sub-cells (terrain-mesh.js COAST_SPLIT). */
const SPLIT = 4;

/**
 * `world.heightAt` at every point of the (SEGMENTS · SPLIT + 1)² grid: 513 × 513 points,
 * 46.875 m apart in the 24 km world, point (k, r) at x = (k / 4)·cell - H, z = H - (r / 4)·cell
 * with cell = 2H / 128, the formula the terrain mesh asked heightAt with, so the values are the
 * same doubles. One heightAt call per point.
 * @param {WorldQuery} world
 * @returns {HeightGrid}
 */
export function heightGrid(world) {
  const H = world.halfSize;
  const cell = (2 * H) / SEGMENTS;
  const n = SEGMENTS * SPLIT + 1;
  const heights = new Float64Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let k = 0; k < n; k++) heights[k + n * r] = world.heightAt((k / SPLIT) * cell - H, H - (r / SPLIT) * cell);
  }
  return { n, step: cell / SPLIT, heights };
}

/**
 * The grid's height at (x, z), bilinear between the four surrounding points; outside the grid
 * the nearest edge is used.
 * @param {HeightGrid} grid
 * @param {number} x metres east
 * @param {number} z metres north
 * @returns {number}
 */
export function sampleGrid(grid, x, z) {
  const { n, step, heights } = grid;
  const H = ((n - 1) * step) / 2;
  const fk = Math.min(n - 1, Math.max(0, (x + H) / step));
  const fr = Math.min(n - 1, Math.max(0, (H - z) / step));
  const k = Math.min(n - 2, Math.floor(fk));
  const r = Math.min(n - 2, Math.floor(fr));
  const t = fk - k;
  const u = fr - r;
  const at = (/** @type {number} */ i) => /** @type {number} */ (heights[i]);
  const north = at(k + n * r) * (1 - t) + at(k + 1 + n * r) * t;
  const south = at(k + n * (r + 1)) * (1 - t) + at(k + 1 + n * (r + 1)) * t;
  return north * (1 - u) + south * u;
}
