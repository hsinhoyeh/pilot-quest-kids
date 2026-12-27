// landmark-models.js — procedural low-poly landmark models. View code; may import three.
// Each model is built from Three.js primitives (hand-made and license-free, per the PRD),
// merged into one vertex-coloured mesh so a landmark costs one draw call. Budgets
// (design doc, component 9): ≤ 2,000 triangles per model; test/view-budget.test.js
// counts them. Sizes are stylised, not real: big enough to spot from a few km away.
// Models stand on y = 0 in their own frame; the landmark pad under them is flat.

import * as THREE from 'three';

/** @typedef {import('../../types/contracts.js').Landmark} Landmark */
/** @typedef {import('../../types/contracts.js').LandmarkId} LandmarkId */
/** @typedef {import('../../types/contracts.js').WorldQuery} WorldQuery */

/**
 * One primitive of a model: a geometry, its colour, and where it sits.
 * @typedef {{ geo: THREE.BufferGeometry; color: number }} Part
 */

/**
 * @param {THREE.BufferGeometry} geo
 * @param {number} color
 * @param {{ x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; sx?: number; sy?: number; sz?: number }} [at]
 * @returns {Part}
 */
function part(geo, color, at = {}) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(at.x ?? 0, at.y ?? 0, at.z ?? 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0)),
    new THREE.Vector3(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1),
  );
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(m);
  return { geo: g, color };
}

/**
 * Merges parts into one non-indexed geometry with per-vertex colours.
 * @param {readonly Part[]} parts
 * @returns {THREE.BufferGeometry}
 */
function merge(parts) {
  const count = parts.reduce((n, p) => n + p.geo.getAttribute('position').count, 0);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  let off = 0;
  for (const p of parts) {
    const src = p.geo.getAttribute('position');
    c.setHex(p.color);
    for (let i = 0; i < src.count; i++) {
      pos.set([src.getX(i), src.getY(i), src.getZ(i)], (off + i) * 3);
      col.set([c.r, c.g, c.b], (off + i) * 3);
    }
    off += src.count;
    p.geo.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

/** A square frustum (4-sided cylinder turned to face the axes), base at y = 0 of its own. */
const square = (/** @type {number} */ top, /** @type {number} */ bottom, /** @type {number} */ h) =>
  new THREE.CylinderGeometry(top, bottom, h, 4, 1).rotateY(Math.PI / 4).translate(0, h / 2, 0);
const box = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ d) =>
  new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
const cone = (/** @type {number} */ r, /** @type {number} */ h, /** @type {number} */ sides) =>
  new THREE.ConeGeometry(r, h, sides).translate(0, h / 2, 0);
const cyl = (/** @type {number} */ r, /** @type {number} */ h, /** @type {number} */ sides) =>
  new THREE.CylinderGeometry(r, r, h, sides).translate(0, h / 2, 0);

/** Taipei 101: eight flared green-glass sections stacked on a podium, with a spire. */
function taipei101() {
  const glass = 0x4fa39a;
  const parts = [part(square(36, 40, 50), glass)];
  for (let i = 0; i < 8; i++) parts.push(part(square(30, 22, 24), glass, { y: 50 + i * 24 }));
  parts.push(part(square(14, 18, 20), glass, { y: 242 }));
  parts.push(part(cyl(2, 50, 6), 0xd9d9d9, { y: 262 }));
  return parts;
}

/** Eiffel Tower: four splayed legs, two platforms and a tapering bronze shaft. */
function eiffel() {
  const iron = 0x8b6a45;
  /** @type {Part[]} */
  const parts = [];
  for (const [sx, sz] of /** @type {const} */ ([[1, 1], [1, -1], [-1, 1], [-1, -1]])) {
    parts.push(part(box(12, 95, 12), iron, { x: sx * 34, y: 3.5, z: sz * 34, rx: sz * -0.3, rz: sx * 0.3 }));
  }
  parts.push(part(box(78, 6, 78), iron, { y: 80 }));
  parts.push(part(square(16, 32, 80), iron, { y: 86 }));
  parts.push(part(box(40, 5, 40), iron, { y: 166 }));
  parts.push(part(square(3, 14, 100), iron, { y: 171 }));
  parts.push(part(cyl(1.5, 25, 6), iron, { y: 271 }));
  return parts;
}

/** The Pyramids of Giza: three square pyramids of falling size. */
function pyramids() {
  const sand = 0xe2bd6b;
  return [
    part(cone(150, 140, 4), sand, { ry: Math.PI / 4 }),
    part(cone(120, 115, 4), 0xd6ae5c, { x: -190, z: 150, ry: Math.PI / 4 }),
    part(cone(70, 65, 4), sand, { x: 170, z: 190, ry: Math.PI / 4 }),
  ];
}

/** Statue of Liberty: stone pedestal, green robed figure, crown, raised torch. */
function liberty() {
  const green = 0x6dbb9c;
  const stone = 0xc9b99a;
  const parts = [
    part(square(40, 55, 30), stone),
    part(square(26, 32, 60), stone, { y: 30 }),
    part(cone(22, 90, 10), green, { y: 90 }),
    part(cyl(14, 30, 10), green, { y: 120 }),
    part(new THREE.SphereGeometry(11, 10, 8).translate(0, 158, 0), green),
    part(cyl(3.5, 55, 6), green, { x: 12, y: 140, rz: -0.25 }),
    part(cone(6, 14, 6), 0xffc83d, { x: 26, y: 192, rz: -0.25 }),
    part(cyl(7, 5, 8), 0xffc83d, { x: 25, y: 188 }),
  ];
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * 0.35;
    parts.push(part(cone(2, 14, 4), green, { x: Math.sin(a) * 10, y: 163, z: -Math.cos(a) * 6, rx: -0.6 * Math.cos(a), rz: -0.6 * Math.sin(a) }));
  }
  return parts;
}

/** Mt. Fuji: a blue-violet cone with a snow cap. */
function fuji() {
  return [
    part(cone(320, 240, 16), 0x6b74b0),
    part(cone(108, 81, 16), 0xffffff, { y: 160 }),
  ];
}

/** The Great Wall: zig-zag wall sections joined by watchtowers, across the pad. */
function greatwall() {
  const brick = 0xb2946a;
  const pts = /** @type {const} */ ([[-280, -60], [-140, 70], [0, -40], [140, 80], [280, -50]]);
  /** @type {Part[]} */
  const parts = [];
  for (let i = 0; i < pts.length; i++) {
    const at = pts[i];
    if (!at) continue;
    const [x, z] = at;
    parts.push(part(box(30, 42, 30), 0x9c7f58, { x, z }));
    parts.push(part(cone(20, 14, 4), 0x8a3b2e, { x, y: 42, z, ry: Math.PI / 4 }));
    const next = pts[i + 1];
    if (!next) continue;
    const dx = next[0] - x;
    const dz = next[1] - z;
    parts.push(part(box(Math.hypot(dx, dz), 26, 16), brick, { x: x + dx / 2, z: z + dz / 2, ry: -Math.atan2(dz, dx) }));
  }
  return parts;
}

/** Sydney Opera House: a podium with rows of white sail shells. */
function sydney() {
  const white = 0xf7f5ee;
  /** A quarter-sphere shell, open side facing +x before rotation. */
  const shell = (/** @type {number} */ r) => new THREE.SphereGeometry(r, 10, 6, 0, Math.PI, 0, Math.PI / 2);
  const parts = [part(box(260, 14, 130), 0xd99b62)];
  const sails = [
    { x: -80, z: -28, r: 60 }, { x: -20, z: -28, r: 52 }, { x: 30, z: -28, r: 40 },
    { x: -60, z: 32, r: 48 }, { x: -10, z: 32, r: 40 }, { x: 30, z: 32, r: 32 },
  ];
  for (const s of sails) parts.push(part(shell(s.r), white, { x: s.x, y: 14, z: s.z, ry: Math.PI / 2, sx: 0.55, sy: 1.6 }));
  return parts;
}

/** Big Ben: a tall stone clock tower with clock faces and a pointed roof. */
function bigben() {
  const stone = 0xcaa56c;
  const parts = [
    part(box(34, 140, 34), stone),
    part(box(40, 36, 40), stone, { y: 140 }),
    part(square(14, 26, 50), 0x3d4b60, { y: 176 }),
    part(cyl(1.5, 20, 6), 0xd4af37, { y: 226 }),
  ];
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    parts.push(part(new THREE.CircleGeometry(14, 16), 0xfdfbf2, { x: Math.sin(a) * 20.2, y: 158, z: Math.cos(a) * 20.2, ry: a }));
    parts.push(part(box(2, 11, 0.6), 0x222222, { x: Math.sin(a) * 20.6, y: 157, z: Math.cos(a) * 20.6, ry: a }));
  }
  return parts;
}

/** Every landmark's builder, keyed by its id; tsc fails if an id has no builder. */
/** @type {Readonly<Record<LandmarkId, () => Part[]>>} */
export const LANDMARK_BUILDERS = { taipei101, eiffel, pyramids, liberty, fuji, greatwall, sydney, bigben };

/** @returns {THREE.MeshLambertMaterial} flat-shaded, coloured per vertex */
const landmarkMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/**
 * @param {LandmarkId} id
 * @param {THREE.Material} [material] shared by every landmark when built together
 * @returns {THREE.Mesh}
 */
export function buildLandmarkModel(id, material = landmarkMaterial()) {
  const mesh = new THREE.Mesh(merge(LANDMARK_BUILDERS[id]()), material);
  mesh.name = `model-${id}`;
  return mesh;
}

/**
 * Every landmark model, placed on its pad. Sim axes (x east, z north) are drawn as
 * three.js (x, y, -z), as in scene.js.
 * @param {readonly Landmark[]} landmarks
 * @param {WorldQuery} world
 * @returns {THREE.Group}
 */
export function buildLandmarks(landmarks, world) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const material = landmarkMaterial();
  for (const lm of landmarks) {
    const node = new THREE.Group();
    node.name = `landmark-${lm.id}`;
    node.position.set(lm.pos.x, world.heightAt(lm.pos.x, lm.pos.z), -lm.pos.z);
    node.add(buildLandmarkModel(lm.id, material));
    group.add(node);
  }
  return group;
}

/**
 * The ship pads' landmark models (#69): the same models, standing on the ship-only coastal
 * pads beside the harbor. One shared material, like buildLandmarks.
 * @param {readonly import('../world/ship-pads.js').ShipPad[]} pads
 * @param {WorldQuery} world
 * @returns {THREE.Group} named 'ship-pads', a `shippad-<id>` node per pad
 */
export function buildShipPadLandmarks(pads, world) {
  const group = new THREE.Group();
  group.name = 'ship-pads';
  const material = landmarkMaterial();
  for (const p of pads) {
    const node = new THREE.Group();
    node.name = `shippad-${p.landmarkId}`;
    node.position.set(p.pos.x, world.heightAt(p.pos.x, p.pos.z), -p.pos.z);
    node.add(buildLandmarkModel(p.landmarkId, material));
    group.add(node);
  }
  return group;
}
