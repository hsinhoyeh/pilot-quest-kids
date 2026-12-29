// a350-mesh.js — the A350-1000's mesh (vehicle models, M1). View code; may import three.
// A stylised twin-engine long-haul jet, not to scale: a round fuselage with a tapered nose and
// tail cone, low swept wings with one big engine under each, a swept tailplane and a tall fin.
// About 16 m long and 16 m across. The nose points along local -z and the wheels sit at local
// y = 0, as on the box plane. Flat-shaded Lambert materials in the livery's colours plus two
// neutral greys; no texture, image or text, so the mesh cannot carry a logo or a name.

import * as THREE from 'three';

/** Neutral greys beside the livery: the engines' fan faces and the landing gear. */
const FAN_GREY = 0x4a525c;
const GEAR_GREY = 0x9aa3ad;

const FUSELAGE_Y = 2.3;   // the fuselage's centre line
const FUSELAGE_R = 1.0;
const SEGMENTS = 16;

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
 * One engine: a nacelle in the trim colour with a grey fan face at its front, hung under the wing.
 * @param {string} name @param {number} x @param {number} trim
 */
function engine(name, x, trim) {
  const g = new THREE.Group();
  g.name = name;
  const r = 0.75;
  g.add(tube(r, 0.55, -2.6, 0, trim));
  const fan = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, SEGMENTS), paint(FAN_GREY));
  fan.rotation.y = Math.PI; // face forward (-z)
  fan.position.z = -2.61;
  g.add(fan);
  g.position.set(x, 1.0, 0);
  return g;
}

/**
 * The A350-1000 in a livery's colours.
 * @param {import('../../../types/contracts.js').Livery} livery
 * @returns {THREE.Object3D}
 */
export function buildA350Mesh(livery) {
  const { body, trim, accent, window: glass } = livery.colors;
  const plane = new THREE.Group();
  plane.name = 'a350-1000';

  // Fuselage: a long tube, a tapered nose in front and a tail cone behind, all on one centre line.
  const fuselage = new THREE.Group();
  fuselage.name = 'fuselage';
  fuselage.add(tube(FUSELAGE_R, FUSELAGE_R, -5.5, 5, body, true));
  fuselage.add(tube(0.35, FUSELAGE_R, -8, -5.5, body));
  fuselage.add(tube(FUSELAGE_R, 0.35, 5, 8, body));
  fuselage.position.y = FUSELAGE_Y;
  plane.add(fuselage);

  // A sky-blue cheat line and a row of windows along each side, and the cockpit windows.
  for (const side of [-1, 1]) {
    plane.add(box(0.06, 0.25, 10.5, trim, side * (FUSELAGE_R + 0.01), FUSELAGE_Y - 0.25, -0.25));
    plane.add(box(0.06, 0.18, 9.0, glass, side * (FUSELAGE_R + 0.01), FUSELAGE_Y + 0.3, -0.5));
  }
  plane.add(box(1.0, 0.25, 0.5, glass, 0, FUSELAGE_Y + 0.55, -6.2));

  // Low swept wings: the root chord at the fuselage side, the narrower tip 3 m farther back.
  for (const [name, s] of /** @type {const} */ ([['wing-left', -1], ['wing-right', 1]])) {
    const wing = plate([[s * 0.9, -2.5], [s * 8, 2.2], [s * 8, 3.2], [s * 0.9, 1.0]], 0.25, body);
    wing.name = name;
    wing.position.y = 1.6;
    plane.add(wing);
    plane.add(engine(s < 0 ? 'engine-left' : 'engine-right', s * 3.2, trim));
  }

  // The tail: a swept tailplane and a tall swept fin in the trim colour with a pink accent disc.
  for (const s of [-1, 1]) {
    const tp = plate([[s * 0.5, 5.2], [s * 3.4, 6.9], [s * 3.4, 7.6], [s * 0.5, 7.4]], 0.18, body);
    tp.position.y = 2.7;
    plane.add(tp);
  }
  const tail = fin([[5.0, 2.6], [7.9, 2.6], [8.0, 7.0], [7.0, 7.0]], 0.22, trim);
  tail.name = 'fin';
  plane.add(tail);
  for (const side of [-1, 1]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, SEGMENTS), paint(accent));
    disc.rotation.y = side * Math.PI / 2;
    disc.position.set(side * 0.12, 5.4, 7.1);
    plane.add(disc);
  }

  // Landing gear: a nose leg and two main legs, wheels on the ground.
  plane.add(box(0.3, 1.4, 0.4, GEAR_GREY, 0, 0.7, -5.5));
  for (const s of [-1, 1]) plane.add(box(0.5, 1.4, 0.8, GEAR_GREY, s * 1.3, 0.7, 0.6));

  return plane;
}
