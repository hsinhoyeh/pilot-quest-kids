// patch-sources.js — the landmark photo patches' sources (#55), written by tools/bake-patches.mjs:
// rerun the tool rather than editing this file. One record per patch slot, in PATCH_SLOTS order.
// A record with placeholder: true is a locally made stand-in, not a photo: the app draws it only in
// the dev mode (?test=1) and never credits it, and test/patch-sources.test.js fails on master while
// one is left.

/** @typedef {import('../../types/contracts.js').PatchRecord} PatchRecord */

/** @type {readonly PatchRecord[]} */
const RECORDS = [
  {
    "landmarkId": "taipei101",
    "src": "assets/patches/taipei101.webp",
    "placeholder": true,
    "world": {
      "x0": 2000,
      "z0": 3000,
      "x1": 4000,
      "z1": 5000
    },
    "source": null
  },
  {
    "landmarkId": "eiffel",
    "src": "assets/patches/eiffel.webp",
    "placeholder": true,
    "world": {
      "x0": -5500,
      "z0": 2500,
      "x1": -3500,
      "z1": 4500
    },
    "source": null
  },
  {
    "landmarkId": "pyramids",
    "src": "assets/patches/pyramids.webp",
    "placeholder": true,
    "world": {
      "x0": 5500,
      "z0": -3500,
      "x1": 7500,
      "z1": -1500
    },
    "source": null
  },
  {
    "landmarkId": "liberty",
    "src": "assets/patches/liberty.webp",
    "placeholder": true,
    "world": {
      "x0": -7000,
      "z0": -4000,
      "x1": -5000,
      "z1": -2000
    },
    "source": null
  },
  {
    "landmarkId": "fuji",
    "src": "assets/patches/fuji.webp",
    "placeholder": true,
    "world": {
      "x0": 500,
      "z0": -8000,
      "x1": 2500,
      "z1": -6000
    },
    "source": null
  },
  {
    "landmarkId": "greatwall",
    "src": "assets/patches/greatwall.webp",
    "placeholder": true,
    "world": {
      "x0": -3000,
      "z0": 7000,
      "x1": -1000,
      "z1": 9000
    },
    "source": null
  },
  {
    "landmarkId": "sydney",
    "src": "assets/patches/sydney.webp",
    "placeholder": true,
    "world": {
      "x0": 7000,
      "z0": 4500,
      "x1": 9000,
      "z1": 6500
    },
    "source": null
  },
  {
    "landmarkId": "bigben",
    "src": "assets/patches/bigben.webp",
    "placeholder": true,
    "world": {
      "x0": -9500,
      "z0": 500,
      "x1": -7500,
      "z1": 2500
    },
    "source": null
  }
];

export const PATCH_SOURCES = Object.freeze(RECORDS);
