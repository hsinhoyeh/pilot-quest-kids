# Download record: landmark photo patches (#55)

**Status:** done on 2027-01-02. The owner approved the plan on 2027-01-02 (recorded on #55): 8 catalogue searches, then one 2 km window per landmark from a public Sentinel-2 true-colour file, under about 100 MB in total. Landsat 8/9 was allowed as a fallback only if it needed no login, account or payment; it was not needed. NAIP and EOX cloudless were not approved for this round and were not used. The Great Wall patch shows Badaling.
**Water mask (#351):** the water mask in each patch's alpha was made later from the committed 256 x 256 patches themselves (`node tools/bake-patches.mjs --mask`); nothing was downloaded for it.
**Sources:** this round used only Sentinel-2. NAIP (Statue of Liberty only) and the EOX Sentinel-2 cloudless 2016 mosaic remain allowed by the standing decision (docs/product/map-look.md, Decided); the "not approved" above applied only to this round of downloads (owner, recorded on #55).
**Decision it follows:** docs/product/map-look.md, Decided (owner, 2027-01-02).
**Budget it fits:** 8 patches, 256 x 256 WebP, at most 20 KB each and 160 KB in total (test/patch-budget.test.js).

## What was run

1. **Catalogue searches.** One STAC search per landmark: `POST https://earth-search.aws.element84.com/v1/search` with collection `sentinel-2-l2a`, a point at the landmark, scenes from 2024 to 2026 with `eo:cloud_cover < 3`, sorted by cloud cover, at most 30 results. The server ignored the request's field filter, so each answer was a full item list: 135 to 574 KB, 3.9 MB for all 8.
2. **Scene choice.** For each landmark a person picked a recent, near-cloudless scene in a good season, looked at its 2 km crop, and checked that it was clear over the landmark and north up. Mt. Fuji's first pick (2026-12-02) was replaced: a full snow cover left the summit a flat white. The November 2025 scene shows the crater under early snow.
3. **Window reads.** The plan named GDAL, but `brew install gdal` failed on the build machine: Homebrew's `/usr/local/libexec` is not writable, and fixing that needs `sudo`, which was not approved. `tools/fetch-sentinel-window.mjs` does the same job instead. It is a build-machine helper; the app never loads it.
   - It reads the file header and only the internal 1024 x 1024 tiles that cover the window, with HTTP range requests, unsigned, no credentials.
   - It resamples the window onto a north-up lon/lat grid (2.2 km square, 512 px) and writes a PNG.
   - One run per landmark, for example: `node tools/fetch-sentinel-window.mjs <TCI.tif URL> 48.8584 2.2945 eiffel.png`.
   - The downloaded data was kept in a scratch folder outside the repo and deleted afterwards.
4. **Terms.** The Copernicus legal notice (`https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice`, a 2-page PDF) was read on 2027-01-02. It grants free, full and open access, including reproduction, distribution and modification. For modified data it asks for the notice "Contains modified Copernicus Sentinel data [Year]".
5. **Bake.** One job file per landmark, then `node tools/bake-patches.mjs <jobs>`. The tool checked the licence, the credit line and the date of the terms check, cropped the exact 2 km square, resampled it to 256 x 256, encoded WebP under 20 KB, and wrote `assets/patches/` and `js/world/patch-sources.js`.

To reproduce: run the same searches, take the scene's `visual` asset URL from the manifest (`source.url`), run step 3 with the landmark's centre, and write a job file (format in the header of `tools/bake-patches.mjs`) with the PNG's bounds as printed by step 3.

## Per landmark

Every file is `https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/<zone>/<band>/<square>/<year>/<month>/<scene id>/TCI.tif`; the manifest has each exact URL. Licence: Copernicus Sentinel data, free, full and open. "Cloud" is the whole scene's cloud cover as the catalogue reports it. "Read" is the bytes the window read downloaded.

| Landmark | Centre (lat, lon) | Scene | Acquired | Cloud % | Tiles read | Read | Patch |
|----------|-------------------|-------|----------|---------|------------|------|-------|
| Taipei 101 (`taipei101`) | 25.0340 N, 121.5645 E | S2A_51RUH_20250114_0_L2A | 2025-01-14 | 0.007 | 2 | 4.9 MB | 17.1 KB |
| Eiffel Tower (`eiffel`) | 48.8584 N, 2.2945 E | S2B_31UDQ_20260812_0_L2A | 2026-08-12 | 0.002 | 1 | 2.8 MB | 18.3 KB |
| Pyramids of Giza (`pyramids`) | 29.9792 N, 31.1342 E | S2C_36RUU_20260904_0_L2A | 2026-09-04 | 0.001 | 4 | 9.3 MB | 16.1 KB |
| Statue of Liberty (`liberty`) | 40.6892 N, 74.0445 W | S2C_18TWL_20261006_0_L2A | 2026-10-06 | 0.004 | 1 | 2.2 MB | 3.7 KB |
| Mt. Fuji (`fuji`) | 35.3606 N, 138.7274 E | S2B_54STE_20251107_0_L2A | 2025-11-07 | 0.191 | 1 | 1.9 MB | 16.5 KB |
| Great Wall, Badaling (`greatwall`) | 40.3597 N, 116.0200 E | S2C_50TMK_20261008_0_L2A | 2026-10-08 | 0.003 | 1 | 2.2 MB | 11.3 KB |
| Sydney Opera House (`sydney`) | 33.8568 S, 151.2153 E | S2B_56HLH_20260920_0_L2A | 2026-09-20 | 0.003 | 1 | 2.5 MB | 13.1 KB |
| Big Ben (`bigben`) | 51.5007 N, 0.1246 W | S2C_30UXC_20260525_0_L2A | 2026-05-25 | 0.002 | 1 | 2.7 MB | 17.1 KB |

**Total downloaded:** 28.4 MB of window reads for the 8 scenes used, plus 1.9 MB for the replaced Fuji scene, 3.9 MB of catalogue answers, a 64 KB header probe and the 113 KB terms PDF: about 34.4 MB. The patches add up to 113.2 KB.

## The same windows with GDAL (not run)

These commands were **not run**: GDAL could not be installed on the build machine. They are what `tools/fetch-sentinel-window.mjs` does: a north-up EPSG:4326 window 2.2 km square round the landmark (`cropBounds(centre, 1100)` in `tools/bake-patches.mjs`), 512 x 512 pixels, bilinear. Each file's `<TCI.tif URL>` is its record's `source.url` in `js/world/patch-sources.js`. gdalwarp cannot write PNG directly, so it writes a GeoTIFF and gdal_translate turns it into the PNG:

```sh
gdalwarp -t_srs EPSG:4326 -te <west> <south> <east> <north> -ts 512 512 -r bilinear /vsicurl/<TCI.tif URL> <landmark>.tif
gdal_translate -of PNG <landmark>.tif <landmark>.png
```

| Landmark | `-te` west south east north |
|----------|-----------------------------|
| `taipei101` | 121.553601 25.024070 121.575399 25.043930 |
| `eiffel` | 2.279509 48.848509 2.309491 48.868291 |
| `pyramids` | 31.122802 29.969277 31.145598 29.989123 |
| `liberty` | -74.057513 40.679294 -74.031487 40.699106 |
| `fuji` | 138.715297 35.350685 138.739503 35.370515 |
| `greatwall` | 116.007050 40.349794 116.032950 40.369606 |
| `sydney` | 151.203413 -33.866717 151.227187 -33.846883 |
| `bigben` | -0.140441 51.490813 -0.108759 51.510587 |

The job file's `inputBounds` are the same four numbers. GDAL's resampling kernel and edge handling may differ slightly from the script's, so the PNGs, and the baked patches, would be close but not byte-identical.
