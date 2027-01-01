// terrain-fingerprint.js — the pinned fingerprint of the terrain mesh's geometry (map look design,
// Test strategy §1). RECORDED ON COMMIT 8073d41, before the map look, by:
//
//   mkdir /tmp/pqk-8073d41 && git archive 8073d41 | tar -x -C /tmp/pqk-8073d41
//   node tools/record-terrain-fingerprint.mjs /tmp/pqk-8073d41
//
// Literals, never recomputed: test/ground-mesh.test.js compares today's mesh with these exactly.
// Do not edit by hand; a change here is a change of the ground's shape.

/** SHA-256 (hex) of the bytes of `buildTerrainMesh(WORLD)`'s position array (Float32, little-endian). */
export const TERRAIN_POSITION_SHA256 = '3d7c8b600b6dd7f1955c4783aec443ad10f311a7779e1c68b3469f4523701e5f';
/** Triangles in `buildTerrainMesh(WORLD)`. */
export const TERRAIN_TRIANGLES = 49508;
