// a380-mesh.js — the A380's mesh (#148). View code; may import three.
// A stylised double-deck four-engine jumbo, not to scale: a fuselage taller than it is wide (two
// decks, a row of windows for each) with a tapered nose and tail cone, low swept wings with two
// engines under each, a swept tailplane and a tall fin. About 20 m long and 20 m across. The nose
// points along local -z and the wheels sit at local y = 0, as on the box plane. Flat-shaded
// Lambert materials in the livery's colours plus two neutral greys; no texture, image or text, so
// the mesh cannot carry a logo or a name.

import * as THREE from 'three';

/** Neutral greys beside the livery: the engines' fan faces and the landing gear. */
const FAN_GREY = 0x4a525c;
const GEAR_GREY = 0x9aa3ad;

const FUSELAGE_Y = 2.7;    // the fuselage's centre line
const FUSELAGE_R = 1.15;   // its half width
const TALL = 1.45;         // its half height over its half width: two decks
const SEGMENTS = 16;

/** @param {number} color */
const paint = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/**
 * A tube along z from `z0` to `z1` (z0 < z1), radius r0 at z0 and r1 at z1, stretched `tall` times
 * in height.
 * @param {number} r0 @param {number} r1 @param {number} z0 @param {number} z1
 * @param {number} color @param {number} tall @param {boolean} [open] leave the end caps off
 */
function tube(r0, r1, z0, z1, color, tall, open = false) {
  // CylinderGeometry runs along y with radiusTop at +y; turned +90° about x, +y becomes +z.
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, SEGMENTS, 1, open);
  g.rotateX(Math.PI / 2);
  g.scale(1, tall, 1);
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
 * The fuselage's half width at a height `dy` above its centre line (an ellipse of half width R and
 * half height TALL·R), plus a little so a stripe drawn there sits on the skin.
 * @param {number} dy
 */
const sideAt = (dy) => FUSELAGE_R * Math.sqrt(1 - (dy / (TALL * FUSELAGE_R)) ** 2) + 0.03;

/**
 * A row of windows (or a stripe) on both sides of the fuselage, `dy` above its centre line.
 * @param {string} name @param {number} dy @param {number} h @param {number} z0 @param {number} z1
 * @param {number} color
 */
function row(name, dy, h, z0, z1, color) {
  const g = new THREE.Group();
  g.name = name;
  for (const side of [-1, 1]) g.add(box(0.06, h, z1 - z0, color, side * sideAt(dy), FUSELAGE_Y + dy, (z0 + z1) / 2));
  return g;
}

/**
 * One engine: a nacelle in the trim colour with a grey fan face at its front, hung under the wing
 * with its back end at `z`.
 * @param {string} name @param {number} x @param {number} z @param {number} trim
 */
function engine(name, x, z, trim) {
  const g = new THREE.Group();
  g.name = name;
  const r = 0.65;
  g.add(tube(r, 0.48, -2.6, 0, trim, 1));
  const fan = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, SEGMENTS), paint(FAN_GREY));
  fan.rotation.y = Math.PI; // face forward (-z)
  fan.position.z = -2.61;
  g.add(fan);
  g.position.set(x, 0.95, z);
  return g;
}

/** The wing's leading edge runs from (1.1, -3.2) at the root to (10, 2.6) at the tip. @param {number} x */
const leadingEdgeZ = (x) => -3.2 + ((Math.abs(x) - 1.1) / 8.9) * 5.8;

/**
 * The A380 in a livery's colours.
 * @param {import('../../../types/contracts.js').Livery} livery
 * @returns {THREE.Object3D}
 */
export function buildA380Mesh(livery) {
  const { body, trim, accent, window: glass } = livery.colors;
  const plane = new THREE.Group();
  plane.name = 'a380';

  // Fuselage: a tall tube, a tapered nose in front and a tail cone behind, all on one centre line.
  const fuselage = new THREE.Group();
  fuselage.name = 'fuselage';
  fuselage.add(tube(FUSELAGE_R, FUSELAGE_R, -6.8, 6, body, TALL, true));
  fuselage.add(tube(0.4, FUSELAGE_R, -10, -6.8, body, TALL));
  fuselage.add(tube(FUSELAGE_R, 0.4, 6, 10, body, TALL));
  fuselage.position.y = FUSELAGE_Y;
  plane.add(fuselage);

  // Two decks: a row of windows for each, a night-blue cheat line under them, the cockpit windows.
  plane.add(row('windows-upper', 0.75, 0.18, -6, 5, glass));
  plane.add(row('windows-lower', -0.35, 0.18, -6.5, 5.5, glass));
  plane.add(row('cheat-line', -0.85, 0.25, -6.8, 6, trim));
  plane.add(box(1.2, 0.3, 0.6, glass, 0, FUSELAGE_Y + 0.6, -8.6));

  // Low swept wings, the narrower tip farther back, and two engines under each.
  for (const [side, s] of /** @type {const} */ ([['left', -1], ['right', 1]])) {
    const wing = plate([[s * 1.1, -3.2], [s * 10, 2.6], [s * 10, 3.8], [s * 1.1, 1.6]], 0.3, body);
    wing.name = `wing-${side}`;
    wing.position.y = 1.5;
    plane.add(wing);
    for (const [where, x] of /** @type {const} */ ([['inner', 3.8], ['outer', 6.8]])) {
      plane.add(engine(`engine-${side}-${where}`, s * x, leadingEdgeZ(x) + 1.0, trim));
    }
  }

  // The tail: a swept tailplane and a tall swept fin in the trim colour with a yellow moon disc.
  for (const s of [-1, 1]) {
    const tp = plate([[s * 0.6, 6.4], [s * 4.6, 8.6], [s * 4.6, 9.4], [s * 0.6, 9.2]], 0.2, body);
    tp.position.y = 3.0;
    plane.add(tp);
  }
  const tail = fin([[6.0, 3.8], [9.8, 3.8], [9.9, 9.0], [8.6, 9.0]], 0.25, trim);
  tail.name = 'fin';
  plane.add(tail);
  for (const side of [-1, 1]) {
    const moon = new THREE.Mesh(new THREE.CircleGeometry(0.7, SEGMENTS), paint(accent));
    moon.rotation.y = side * Math.PI / 2;
    moon.position.set(side * 0.14, 6.6, 8.6);
    plane.add(moon);
  }

  // Landing gear: a nose leg, two body legs and two wing legs, wheels on the ground.
  plane.add(box(0.35, 1.1, 0.45, GEAR_GREY, 0, 0.55, -7));
  for (const s of [-1, 1]) {
    plane.add(box(0.5, 1.1, 0.9, GEAR_GREY, s * 1.1, 0.55, 0.8));
    plane.add(box(0.5, 1.5, 0.9, GEAR_GREY, s * 2.6, 0.75, 0.2));
  }

  return plane;
}
