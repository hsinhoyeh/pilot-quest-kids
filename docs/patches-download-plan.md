# Download plan: landmark photo patches (#55)

**Status:** proposal, waiting for the owner's approval. Nothing in this plan has been downloaded or queried. Every catalogue entry below comes from knowledge of the public catalogues, not from looking them up, so each one is marked **unverified** until the approved run checks it.
**Date:** 2027-01-02
**Decision it follows:** docs/product/map-look.md, Decided (owner, 2027-01-02): open imagery baked into the repo; Copernicus Sentinel-2 first, Landsat 8/9 as the fallback, NAIP allowed for the Statue of Liberty, EOX Sentinel-2 cloudless only as its CC BY 4.0 2016 mosaic.
**Budget it must fit:** 8 patches, 256 x 256 WebP, at most 20 KB each and 160 KB in total (test/patch-budget.test.js).

## What the approved run would do

1. **Find a scene per landmark (catalogue query, needs approval).** Send one STAC search per landmark to Earth Search (`POST https://earth-search.aws.element84.com/v1/search`, collection `sentinel-2-l2a`, a point at the landmark, `eo:cloud_cover < 5`, a summer window for the landmark's hemisphere). Each answer is a JSON list of about 10 to 50 KB. Pick the least cloudy scene whose 2 km square round the landmark is clear, and record its id.
2. **Read only the 2 km window (the imagery download, needs approval).** The scene's `visual` asset (`TCI.tif`, true colour, 10 m, 8-bit RGB) is a cloud-optimised GeoTIFF, so GDAL can read just the blocks round the landmark with HTTP range requests instead of fetching the whole 100 to 250 MB file:
   `gdalwarp -t_srs EPSG:4326 -te <west> <south> <east> <north> -ts 512 512 -r lanczos /vsicurl/<TCI.tif URL> <landmark>-4326.png`
   with the bounds a little larger than the 2 km square (the bake tool crops the exact square). GDAL is not in this repo or its Docker image; the run needs it installed on the machine that runs it.
3. **Check the terms.** Open the provider's terms page (below), confirm the licence and the credit line, and write that day into the job file's `termsCheckedOn`. The bake tool refuses a check older than 30 days.
4. **Bake.** One job file per landmark (format in the header of `tools/bake-patches.mjs`), then `node tools/bake-patches.mjs jobs/*.json`. It refuses any licence not in the owner's list, crops, resamples to 256 x 256, encodes WebP under 20 KB, writes `assets/patches/<landmark>.webp` and the manifest `js/world/patch-sources.js`, which replaces the placeholders.

## Per landmark (primary: Sentinel-2 L2A)

For every row below:
- **Source:** Copernicus Sentinel-2 L2A, the `visual` (TCI) asset, from the Earth Search catalogue of the AWS Open Data bucket `sentinel-cogs` (us-west-2).
- **URL pattern:** `https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/<zone>/<band>/<square>/<year>/<month>/<scene id>/TCI.tif`. The scene id (for example `S2B_31UDQ_20240612_0_L2A`) comes from step 1, so no row names a scene yet.
- **Expected download:** about 1 to 10 MB per landmark with the windowed read of step 2 (a few internal blocks plus the file header; an estimate, **unverified**). The whole `TCI.tif` is about 100 to 250 MB and is not needed. All 8 landmarks together: under 100 MB of range reads, plus about 8 small STAC answers.
- **Licence:** Copernicus Sentinel data, free, full and open, under the Legal Notice on the use of Copernicus Sentinel Data and Service Information (terms page: `https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice`, **unverified** URL).
- **Credit line (manifest, README, start screen):** `Contains modified Copernicus Sentinel data <acquisition year>`.

The centres are the landmarks' well-known coordinates; the MGRS tiles were worked out from them with the standard UTM/MGRS formulas. Both are **unverified** against the catalogue.

| Landmark | Centre (lat, lon) | Sentinel-2 tile (MGRS) | Season to search | Notes |
|----------|-------------------|------------------------|------------------|-------|
| Taipei 101 (`taipei101`) | 25.0340 N, 121.5645 E | 51RUH | Oct to Dec (fewer clouds than the summer monsoon) | Often cloudy; EOX 2016 below is the cloud-free fallback |
| Eiffel Tower (`eiffel`) | 48.8584 N, 2.2945 E | 31UDQ | Jun to Sep | |
| Pyramids of Giza (`pyramids`) | 29.9792 N, 31.1342 E | 36RUU | any month | Clear most of the year |
| Statue of Liberty (`liberty`) | 40.6892 N, 74.0445 W | 18TWL | Jun to Sep | Mostly water round the island; NAIP option below |
| Mt. Fuji (`fuji`) | 35.3606 N, 138.7274 E | 54STE | Nov to Feb (clear, snow cap) | Near the UTM 53/54 boundary: a zone 53 tile may cover it too |
| Great Wall (`greatwall`) | 40.3597 N, 116.0200 E (Badaling) | 50TMK | Sep to Oct | Which section is a choice: Badaling proposed; Mutianyu is 40.4319 N, 116.5704 E |
| Sydney Opera House (`sydney`) | 33.8568 S, 151.2153 E | 56HLH | Dec to Mar (southern summer) | Mostly harbour water round it |
| Big Ben (`bigben`) | 51.5007 N, 0.1246 W | 30UXC | May to Sep | Often cloudy; EOX 2016 below is the cloud-free fallback |

## Alternatives (only if the primary does not work for a landmark)

Each alternative is also warped to a north-up EPSG:4326 PNG with gdalwarp before baking, as in step 2.

| Option | For | Source and URL | Expected download | Licence and credit line | Unverified |
|--------|-----|----------------|-------------------|-------------------------|------------|
| Landsat 8/9 Collection 2 Level-2 | any landmark, if no clear Sentinel-2 scene | USGS EarthExplorer (`https://earthexplorer.usgs.gov/`, needs a free USGS login) or the AWS bucket `usgs-landsat` (requester pays: downloads are billed to the requester's AWS account). WRS-2 path/row: Taipei 117/043, Paris 199/026, Giza 176/039, New York 014/032, Fuji 108/035, Badaling 123/032, Sydney 089/083, London 201/024 | a 2 km window of the red, green and blue bands: about 1 to 5 MB per landmark with a windowed read (a full scene is about 1 GB) | public domain (USGS); `Landsat 9 image courtesy of the U.S. Geological Survey` (or `Landsat 8`) | the path/rows, the bucket's requester-pays status |
| USDA NAIP | `liberty` only | the NAIP quarter-quad tile covering 40.6892 N, 74.0445 W (New York or New Jersey, 2022 or newer, 0.6 m), found by a STAC search of collection `naip` on Microsoft Planetary Computer (`https://planetarycomputer.microsoft.com/api/stac/v1`) | a 2 km window at 0.6 m is about 3,300 px square: about 5 to 20 MB with a windowed read | public domain (USDA); `NAIP imagery courtesy of the USDA Farm Production and Conservation Business Center` | the tile id, the year, Planetary Computer's access terms |
| EOX Sentinel-2 cloudless 2016 | any landmark that stays cloudy (Taipei 101, Big Ben) | the 2016 layer of EOX's WMTS, `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg`, zoom 14 (about 7 to 9 m per pixel at these latitudes); never a later year's layer | about 4 to 9 JPEG tiles of 256 px, about 20 to 40 KB each: 0.1 to 0.4 MB per landmark | CC BY 4.0 for the 2016 mosaic only; `Sentinel-2 cloudless 2016 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016), CC BY 4.0` | the layer name for 2016, the zoom, the tile service's own access terms (the data licence and the service's terms may differ) |

## What to approve

- Step 1: 8 STAC searches to Earth Search (JSON only, about 10 to 50 KB each).
- Step 2: 8 windowed reads of the chosen scenes' `TCI.tif` (about 1 to 10 MB each, under 100 MB in total), with GDAL installed on the machine that runs them.
- Optional, per landmark, only if its primary fails: the Landsat, NAIP or EOX 2016 row above, with its size.
- The choice of Great Wall section (Badaling proposed).
