// prop-mesh.js — the small propeller plane's mesh (#150). View code; may import three.
// A stylised high-wing single-engine plane, not to scale: a short round fuselage with a cowling
// and one two-blade propeller at the nose, a straight wing on top held by two struts, a small
// tailplane and fin, and fixed landing gear with wheels. About 8.5 m long and 11 m across. The
// nose points along local -z and the wheels sit at local y = 0, as on the box plane. Flat-shaded
// Lambert materials in the livery's colours plus two neutral greys; no texture, image or text, so
// the mesh cannot carry a logo or a name.

import * as THREE from 'three';

/** Neutral greys beside the livery: the propeller blades and wheels, and the gear legs. */
const DARK_GREY = 0x4a525c;
const GEAR_GREY = 0x9aa3ad;

const FUSELAGE_Y = 1.4;   // the fuselage's centre line
const FUSELAGE_R = 0.65;
const WING_Y = FUSELAGE_Y + FUSELAGE_R; // the wing's underside sits on the fuselage's top
const SEGMENTS = 12;

/** @param {number} color */
const paint = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/**
 * A tube along z from `z0` to `z1` (z0 < z1), radius r0 at z0 and r1 at z1.
 * @param {number} r0 @param {number} r1 @param {number} z0 @param {number} z1
 * @param {number} color @param {boolean} [open] leave the end caps off
 */
function tube(r0, r1, z0, z1, color, open = false) {
  // CylinderGeometry runs along y with radiusTop at +y; turned +90° about x, +y becomes +z.
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, SEGMENTS, 1, open);
  g.rotateX(Math.PI / 2);
  const mesh = new THREE.Mesh(g, paint(color));
  mesh.position.z = (z0 + z1) / 2;
  return mesh;
}

/**
 * A flat plate in the x-z plane from an outline of (x, z) points, `thick` metres thick upward.
 * @param {ReadonlyArray<readonly [number, number]>} outline
 * @param {number} thick @param {number} color
 */
function plate(outline, thick, color) {
  // The shape is drawn in x-y with y = -z; turned -90° about x, (x, y, 0) lands on (x, 0, -y)
  // and the extrusion depth points up.
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, paint(color));
}

/**
 * A flat plate standing upright in the y-z plane from an outline of (z, y) points, centred on x = 0.
 * @param {ReadonlyArray<readonly [number, number]>} outline
 * @param {number} thick @param {number} color
 */
function fin(outline, thick, color) {
  // Drawn in x-y with x = z; turned -90° about y, (x, y, d) lands on (-d, y, x).
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateY(-Math.PI / 2);
  g.translate(thick / 2, 0, 0);
  return new THREE.Mesh(g, paint(color));
}

/**
 * @param {number} w @param {number} h @param {number} d @param {number} color
 * @param {number} x @param {number} y @param {number} z
 */
function box(w, h, d, color, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint(color));
  mesh.position.set(x, y, z);
  return mesh;
}

/**
 * A wheel on the ground at (x, z): a short cylinder turned to roll along z.
 * @param {number} x @param {number} z
 */
function wheel(x, z) {
  const r = 0.25;
  const g = new THREE.CylinderGeometry(r, r, 0.18, 8);
  g.rotateZ(Math.PI / 2);
  const mesh = new THREE.Mesh(g, paint(DARK_GREY));
  mesh.position.set(x, r, z);
  return mesh;
}

/**
 * The propeller plane in a livery's colours.
 * @param {import('../../../types/contracts.js').Livery} livery
 * @returns {THREE.Object3D}
 */
export function buildPropMesh(livery) {
  const { body, trim, accent, window: glass } = livery.colors;
  const plane = new THREE.Group();
  plane.name = 'prop';

  // Fuselage: a green cowling in front, the cabin tube, and a tail cone behind, on one centre line.
  const fuselage = new THREE.Group();
  fuselage.name = 'fuselage';
  fuselage.add(tube(0.45, FUSELAGE_R, -4.2, -3.0, trim));
  fuselage.add(tube(FUSELAGE_R, FUSELAGE_R, -3.0, 0.8, body, true));
  fuselage.add(tube(FUSELAGE_R, 0.2, 0.8, 4.0, body));
  fuselage.position.y = FUSELAGE_Y;
  plane.add(fuselage);

  // One two-blade propeller on a spinner, in front of the cowling.
  const propeller = new THREE.Group();
  propeller.name = 'propeller';
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.3, SEGMENTS), paint(trim));
  spinner.rotation.x = -Math.PI / 2; // the cone's tip along -z
  spinner.position.z = -4.35;
  propeller.add(spinner);
  propeller.add(box(0.2, 2.2, 0.06, DARK_GREY, 0, 0, -4.25));
  propeller.position.y = FUSELAGE_Y;
  plane.add(propeller);

  // A green stripe and the cabin windows along each side, and the windscreen.
  for (const side of [-1, 1]) {
    plane.add(box(0.05, 0.18, 6.5, trim, side * (FUSELAGE_R + 0.01), FUSELAGE_Y - 0.2, -0.2));
    plane.add(box(0.05, 0.3, 1.6, glass, side * (FUSELAGE_R + 0.01), FUSELAGE_Y + 0.3, -1.6));
  }
  plane.add(box(0.8, 0.3, 0.1, glass, 0, FUSELAGE_Y + 0.45, -2.75));

  // A straight high wing on top of the cabin, green tips, and a strut on each side below it.
  for (const [name, s] of /** @type {const} */ ([['wing-left', -1], ['wing-right', 1]])) {
    const wing = plate([[s * 0.4, -1.2], [s * 5.5, -1.2], [s * 5.5, 0.3], [s * 0.4, 0.3]], 0.15, body);
    wing.name = name;
    wing.position.y = WING_Y;
    plane.add(wing);
    plane.add(box(0.5, 0.16, 1.5, trim, s * 5.25, WING_Y + 0.08, -0.45));
    // From the fuselage's lower side (0.6 m out, 1.1 m up) to the wing's underside (2.6 m out).
    const strut = box(0.06, 2.2, 0.12, trim, s * 1.6, (FUSELAGE_Y - 0.3 + WING_Y) / 2, -0.5);
    strut.rotation.z = -s * Math.atan2(2.0, WING_Y - (FUSELAGE_Y - 0.3));
    plane.add(strut);
  }

  // The tail: a small tailplane and a green fin with a white seed-puff disc on each side.
  const tailplane = plate([[-1.8, 3.0], [1.8, 3.0], [1.8, 3.9], [-1.8, 3.9]], 0.1, body);
  tailplane.position.y = FUSELAGE_Y;
  plane.add(tailplane);
  const tail = fin([[2.6, 1.6], [4.0, 1.6], [4.0, 2.9], [3.4, 2.9]], 0.12, trim);
  tail.name = 'fin';
  plane.add(tail);
  for (const side of [-1, 1]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.28, SEGMENTS), paint(accent));
    disc.rotation.y = side * Math.PI / 2;
    disc.position.set(side * 0.07, 2.3, 3.55);
    plane.add(disc);
  }

  // Fixed landing gear: a nose leg and two main legs, each on a wheel.
  plane.add(box(0.12, 0.6, 0.12, GEAR_GREY, 0, 0.55, -3.0));
  plane.add(wheel(0, -3.0));
  for (const s of [-1, 1]) {
    plane.add(box(0.12, 0.7, 0.12, GEAR_GREY, s * 0.9, 0.6, -0.6));
    plane.add(wheel(s * 0.9, -0.6));
  }

  return plane;
}
