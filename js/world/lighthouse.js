// lighthouse.js — where the harbor lighthouse stands (#161), for the core: js/view/harbor.js
// draws it, and the ship's outside cameras must never go inside it. The numbers live twice; a
// test (test/camera-lighthouse.test.js) compares them with the drawn tower, so neither side can
// move alone. Buildings as solids (docs/architecture/building-crash.md) will carry the same box.

import { HARBOR } from './terrain.js';

/** The tower's middle on the ground and its half width (m): a 6 m square, its sides along the axes. */
export const LIGHTHOUSE = Object.freeze({ x: HARBOR.quay.x + 8, z: HARBOR.quay.z - 150, half: 3 });
