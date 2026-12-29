// The drawn terrain height at a sim (x, z), read off a terrain mesh's triangles through a
// bucket grid. Shared by view-harbor.test.js and view-harbor-reverse.test.js (#129), so the
// ray-cast check in view-harbor.test.js ('the triangle lookup reads the same drawn height as a
// ray down onto the mesh') covers the lookup both files rely on.

/** Bucket size in metres: a triangle is listed in every bucket its bounding box touches. */
const BUCKET = 125;

/**
 * @typedef {object} TerrainGeometry
 * @property {{ count: number, getX: (i: number) => number, getY: (i: number) => number, getZ: (i: number) => number }} position
 */

/**
 * Builds the lookup over a non-indexed triangle mesh (three triangle corners per three
 * vertices), the way buildTerrainMesh lays it out. Sim axes: x east, z north; three.js draws
 * north as -z.
 * @param {{ geometry: { getAttribute: (name: 'position') => TerrainGeometry['position'] } }} terrain
 * @param {number} halfSize half the world side, in metres
 * @returns {(x: number, z: number) => number} the drawn height, in metres; fails if no triangle lies under (x, z)
 */
export function drawnHeightOf(terrain, halfSize) {
  const pos = terrain.geometry.getAttribute('position');
  const H = halfSize;
  const nb = Math.ceil((2 * H) / BUCKET);
  /** @type {number[][]} */
  const buckets = Array.from({ length: nb * nb }, () => []);
  /** @type {(v: number) => number} */
  const bucketOf = (v) => Math.min(nb - 1, Math.max(0, Math.floor((v + H) / BUCKET)));
  // Per triangle corner: [x, z, y] in sim axes.
  const tri = new Float64Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) tri.set([pos.getX(v), -pos.getZ(v), pos.getY(v)], v * 3);
  for (let t = 0; t < pos.count / 3; t++) {
    const o = t * 9;
    const xs = [tri[o], tri[o + 3], tri[o + 6]].map(Number);
    const zs = [tri[o + 1], tri[o + 4], tri[o + 7]].map(Number);
    for (let i = bucketOf(Math.min(...xs)); i <= bucketOf(Math.max(...xs)); i++) {
      for (let j = bucketOf(Math.min(...zs)); j <= bucketOf(Math.max(...zs)); j++) buckets[i + nb * j]?.push(o);
    }
  }
  return (x, z) => {
    for (const o of buckets[bucketOf(x) + nb * bucketOf(z)] ?? []) {
      const [ax, az, ay, bx, bz, by, cx, cz, cy] = /** @type {[number, number, number, number, number, number, number, number, number]} */ (Array.from(tri.subarray(o, o + 9)));
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
      const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * ay + l2 * by + l3 * cy;
    }
    throw new Error(`no terrain triangle under (${x}, ${z})`);
  };
}
