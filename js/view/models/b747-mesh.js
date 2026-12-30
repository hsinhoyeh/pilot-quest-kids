// b747-mesh.js — the 747's mesh (#149). View code; may import three.
// A stylised four-engine jumbo, not to scale: a round fuselage with a tapered nose and tail cone,
// a hump over the front of the fuselage (the upper deck, with its own short row of windows and the
// flight deck windows at its front), low swept wings with two engines under each, a swept
// tailplane and a tall fin. About 18 m long and 18 m across. The nose points along local -z and
// the wheels sit at local y = 0, as on the box plane. Flat-shaded Lambert materials in the
// livery's colours plus two neutral greys; no texture, image or text, so the mesh cannot carry a
// logo or a name.

import * as THREE from 'three';

/** Neutral greys beside the livery: the engines' fan faces and the landing gear. */
const FAN_GREY = 0x4a525c;
const GEAR_GREY = 0x9aa3ad;

const FUSELAGE_Y = 2.4;    // the fuselage's centre line
const FUSELAGE_R = 1.05;   // its radius (round: one deck)
const HUMP_Y = 3.35;       // the hump's centre line
const HUMP_R = 0.8;        // its radius: its top is 0.65 m over the fuselage's
const SEGMENTS = 16;

/** @param {number} color */
const paint = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

/**
 * A round tube along z from `z0` to `z1` (z0 < z1), radius r0 at z0 and r1 at z1.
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
 * A row of windows (or a stripe) on both sides of a round tube of radius `r` centred at height
 * `cy`, `dy` above that centre line, a little off the skin so it shows.
 * @param {string} name @param {number} r @param {number} cy @param {number} dy @param {number} h
 * @param {number} z0 @param {number} z1 @param {number} color
 */
function row(name, r, cy, dy, h, z0, z1, color) {
  const g = new THREE.Group();
  g.name = name;
  const side = Math.sqrt(r * r - dy * dy) + 0.03;
  for (const s of [-1, 1]) g.add(box(0.06, h, z1 - z0, color, s * side, cy + dy, (z0 + z1) / 2));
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
  const r = 0.58;
  g.add(tube(r, 0.42, -2.3, 0, trim));
  const fan = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, SEGMENTS), paint(FAN_GREY));
  fan.rotation.y = Math.PI; // face forward (-z)
  fan.position.z = -2.31;
  g.add(fan);
  g.position.set(x, 0.85, z);
  return g;
}

/** The wing's leading edge runs from (1.0, -2.8) at the root to (9, 2.4) at the tip. @param {number} x */
const leadingEdgeZ = (x) => -2.8 + ((Math.abs(x) - 1.0) / 8) * 5.2;

/**
 * The 747 in a livery's colours.
 * @param {import('../../../types/contracts.js').Livery} livery
 * @returns {THREE.Object3D}
 */
export function buildB747Mesh(livery) {
  const { body, trim, accent, window: glass } = livery.colors;
  const plane = new THREE.Group();
  plane.name = 'b747';

  // Fuselage: a round tube, a tapered nose in front and a tail cone behind, all on one centre line.
  const fuselage = new THREE.Group();
  fuselage.name = 'fuselage';
  fuselage.add(tube(FUSELAGE_R, FUSELAGE_R, -6.2, 5.4, body, true));
  fuselage.add(tube(0.35, FUSELAGE_R, -9, -6.2, body));
  fuselage.add(tube(FUSELAGE_R, 0.35, 5.4, 9, body));
  fuselage.position.y = FUSELAGE_Y;
  plane.add(fuselage);

  // The hump: the upper deck over the front of the fuselage, rounded off in front over the nose and
  // faired into the fuselage's top behind.
  const hump = new THREE.Group();
  hump.name = 'hump';
  hump.add(tube(HUMP_R, HUMP_R, -6.6, -1.6, body, true));
  hump.add(tube(0.3, HUMP_R, -7.8, -6.6, body));
  hump.add(tube(HUMP_R, 0.25, -1.6, 0.6, body));
  hump.position.y = HUMP_Y;
  plane.add(hump);

  // Windows: a short row on the hump, a long row on the main deck, a lavender cheat line under it,
  // and the flight deck windows at the front of the hump.
  plane.add(row('windows-upper', HUMP_R, HUMP_Y, 0.05, 0.16, -6.2, -2.4, glass));
  plane.add(row('windows-lower', FUSELAGE_R, FUSELAGE_Y, 0.15, 0.18, -5.8, 5.0, glass));
  plane.add(row('cheat-line', FUSELAGE_R, FUSELAGE_Y, -0.35, 0.25, -6.2, 5.4, trim));
  plane.add(box(0.9, 0.26, 0.5, glass, 0, HUMP_Y + 0.2, -7.3));

  // Low swept wings, the narrower tip farther back, and two engines under each.
  for (const [side, s] of /** @type {const} */ ([['left', -1], ['right', 1]])) {
    const wing = plate([[s * 1.0, -2.8], [s * 9, 2.4], [s * 9, 3.5], [s * 1.0, 1.6]], 0.28, body);
    wing.name = `wing-${side}`;
    wing.position.y = 1.4;
    plane.add(wing);
    for (const [where, x] of /** @type {const} */ ([['inner', 3.4], ['outer', 6.2]])) {
      plane.add(engine(`engine-${side}-${where}`, s * x, leadingEdgeZ(x) + 0.9, trim));
    }
  }

  // The tail: a swept tailplane and a tall swept fin in the trim colour with a mint disc.
  for (const s of [-1, 1]) {
    const tp = plate([[s * 0.5, 6.0], [s * 4.2, 8.0], [s * 4.2, 8.7], [s * 0.5, 8.6]], 0.2, body);
    tp.position.y = 2.6;
    plane.add(tp);
  }
  const tail = fin([[5.6, 3.3], [8.9, 2.85], [8.9, 8.0], [7.8, 8.0]], 0.24, trim);
  tail.name = 'fin';
  plane.add(tail);
  for (const side of [-1, 1]) {
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.6, SEGMENTS), paint(accent));
    dot.rotation.y = side * Math.PI / 2;
    dot.position.set(side * 0.13, 6.0, 8.0);
    plane.add(dot);
  }

  // Landing gear: a nose leg, two body legs and two wing legs, wheels on the ground.
  plane.add(box(0.32, 1.5, 0.42, GEAR_GREY, 0, 0.75, -6.6));
  for (const s of [-1, 1]) {
    plane.add(box(0.45, 1.35, 0.85, GEAR_GREY, s * 1.0, 0.675, 0.8));
    plane.add(box(0.45, 1.4, 0.85, GEAR_GREY, s * 2.4, 0.7, 0.2));
  }

  return plane;
}
