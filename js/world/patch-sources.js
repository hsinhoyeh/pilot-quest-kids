// patch-sources.js — the landmark photo patches' sources (#55), written by tools/bake-patches.mjs:
// rerun the tool rather than editing this file. One record per patch slot, in PATCH_SLOTS order.
// A record with placeholder: true is a locally made stand-in, not a photo: the app draws it only in
// the dev mode (?test=1) and never credits it, and test/patch-sources.test.js fails on master while
// one is left. Each record's mask says how the water mask in its file's alpha was made (#351,
// tools/water-mask.mjs): 0 photo water, 255 photo land; method 'none': no alpha, all land.

/** @typedef {import('../../types/contracts.js').PatchRecord} PatchRecord */

/** @type {readonly PatchRecord[]} */
const RECORDS = [
  {
    "landmarkId": "taipei101",
    "src": "assets/patches/taipei101.webp",
    "placeholder": false,
    "world": {
      "x0": 2000,
      "z0": 3000,
      "x1": 4000,
      "z1": 5000
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2A_51RUH_20250114_0_L2A",
      "date": "2025-01-14",
      "cloudCover": 0.006855,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2025",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/51/R/UH/2025/1/S2A_51RUH_20250114_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 121.55459138636829,
        "south": 25.02497256280304,
        "east": 121.5744086136317,
        "north": 25.043027437196958
      }
    },
    "mask": {
      "method": "none",
      "waterShare": 0
    }
  },
  {
    "landmarkId": "eiffel",
    "src": "assets/patches/eiffel.webp",
    "placeholder": false,
    "world": {
      "x0": -5500,
      "z0": 2500,
      "x1": -3500,
      "z1": 4500
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2B_31UDQ_20260812_0_L2A",
      "date": "2026-08-12",
      "cloudCover": 0.001662,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/31/U/DQ/2026/8/S2B_31UDQ_20260812_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 2.280872121667867,
        "south": 48.849407759692404,
        "east": 2.3081278783321335,
        "north": 48.8673922403076
      }
    },
    "mask": {
      "method": "colour-smooth-v1",
      "params": {
        "lumMin": 0,
        "lumMax": 45,
        "blueRed": 0.95,
        "smoothMax": 10,
        "minArea": 60,
        "grow": 3,
        "holeMax": 40
      },
      "waterShare": 5
    }
  },
  {
    "landmarkId": "pyramids",
    "src": "assets/patches/pyramids.webp",
    "placeholder": false,
    "world": {
      "x0": 5500,
      "z0": -3500,
      "x1": 7500,
      "z1": -1500
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2C_36RUU_20260904_0_L2A",
      "date": "2026-09-04",
      "cloudCover": 0.000687,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/36/R/UU/2026/9/S2C_36RUU_20260904_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 31.123837992404198,
        "south": 29.970178971490046,
        "east": 31.144562007595802,
        "north": 29.98822102850995
      }
    },
    "mask": {
      "method": "none",
      "waterShare": 0
    }
  },
  {
    "landmarkId": "liberty",
    "src": "assets/patches/liberty.webp",
    "placeholder": false,
    "world": {
      "x0": -7000,
      "z0": -4000,
      "x1": -5000,
      "z1": -2000
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2C_18TWL_20261006_0_L2A",
      "date": "2026-10-06",
      "cloudCover": 0.004113,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/18/T/WL/2026/10/S2C_18TWL_20261006_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": -74.05633023760477,
        "south": 40.680194877793696,
        "east": -74.03266976239523,
        "north": 40.6982051222063
      }
    },
    "mask": {
      "method": "colour-smooth-v1",
      "params": {
        "lumMin": 0,
        "lumMax": 48,
        "blueRed": 0.95,
        "smoothMax": 4,
        "minArea": 400,
        "grow": 4,
        "holeMax": 200
      },
      "waterShare": 89.4
    }
  },
  {
    "landmarkId": "fuji",
    "src": "assets/patches/fuji.webp",
    "placeholder": false,
    "world": {
      "x0": 500,
      "z0": -8000,
      "x1": 2500,
      "z1": -6000
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2B_54STE_20251107_0_L2A",
      "date": "2025-11-07",
      "cloudCover": 0.190793,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2025",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/54/S/TE/2025/11/S2B_54STE_20251107_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 138.71639719037523,
        "south": 35.351586703703255,
        "east": 138.73840280962474,
        "north": 35.36961329629674
      }
    },
    "mask": {
      "method": "none",
      "waterShare": 0
    }
  },
  {
    "landmarkId": "greatwall",
    "src": "assets/patches/greatwall.webp",
    "placeholder": false,
    "world": {
      "x0": -3000,
      "z0": 7000,
      "x1": -1000,
      "z1": 9000
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2C_50TMK_20261008_0_L2A",
      "date": "2026-10-08",
      "cloudCover": 0.002532,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/50/T/MK/2026/10/S2C_50TMK_20261008_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 116.0082275522627,
        "south": 40.350694362653755,
        "east": 116.0317724477373,
        "north": 40.36870563734624
      }
    },
    "mask": {
      "method": "none",
      "waterShare": 0
    }
  },
  {
    "landmarkId": "sydney",
    "src": "assets/patches/sydney.webp",
    "placeholder": false,
    "world": {
      "x0": 7000,
      "z0": 4500,
      "x1": 9000,
      "z1": 6500
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2B_56HLH_20260920_0_L2A",
      "date": "2026-09-20",
      "cloudCover": 0.003174,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/56/H/LH/2026/9/S2B_56HLH_20260920_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": 151.20449380626698,
        "south": -33.86581552195028,
        "east": 151.22610619373305,
        "north": -33.84778447804972
      }
    },
    "mask": {
      "method": "colour-smooth-v1",
      "params": {
        "lumMin": 0,
        "lumMax": 32,
        "blueRed": 1.3,
        "smoothMax": 5,
        "minArea": 400,
        "grow": 2,
        "holeMax": 200
      },
      "waterShare": 52.4
    }
  },
  {
    "landmarkId": "bigben",
    "src": "assets/patches/bigben.webp",
    "placeholder": false,
    "world": {
      "x0": -9500,
      "z0": 500,
      "x1": -7500,
      "z1": 2500
    },
    "source": {
      "provider": "Copernicus Sentinel-2 (ESA), via the Earth Search catalogue (Element 84) on AWS Open Data",
      "product": "sentinel-2-l2a (visual, TCI.tif)",
      "sceneId": "S2C_30UXC_20260525_0_L2A",
      "date": "2026-05-25",
      "cloudCover": 0.001928,
      "licence": "copernicus-sentinel",
      "attribution": "Contains modified Copernicus Sentinel data 2026",
      "url": "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/30/U/XC/2026/5/S2C_30UXC_20260525_0_L2A/TCI.tif",
      "termsUrl": "https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice",
      "termsCheckedOn": "2027-01-02",
      "bounds": {
        "west": -0.1390010351297609,
        "south": 51.491711869674376,
        "east": -0.11019896487023911,
        "north": 51.50968813032563
      }
    },
    "mask": {
      "method": "colour-smooth-v1",
      "params": {
        "lumMin": 50,
        "lumMax": 95,
        "blueRed": 0.6,
        "smoothMax": 6,
        "minArea": 400,
        "grow": 2,
        "holeMax": 80
      },
      "waterShare": 12
    }
  }
];

export const PATCH_SOURCES = Object.freeze(RECORDS);
