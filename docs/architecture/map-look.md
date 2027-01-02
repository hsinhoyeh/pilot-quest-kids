# Design: map look (a painted, soft-satellite ground)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Stack:** unchanged from [`kid-pilot-sim.md`](kid-pilot-sim.md): static ES modules on GitHub Pages, no build step, JavaScript (ES2022) with JSDoc and `.d.ts` contracts checked by `tsc --noEmit` (strict, `checkJs`, two configs), Three.js r170 vendored, `node --test`, Playwright e2e, no runtime network after load.
**PRD:** [`docs/product/map-look.md`](../product/map-look.md) (accepted by the owner 2027-01-01, merged as `8073d41`). Its stories 1 to 5 and its Decided table are binding.
**Extends:** [`kid-pilot-sim.md`](kid-pilot-sim.md) (components 5 and 9) and follows the guard-suite style of [`vehicle-models.md`](vehicle-models.md). This doc adds to those designs and does not replace any part of them. The sentences that change are listed under "Docs and README impact".

## Problem

From the plane the ground is 16,384 flat-coloured cells, each 187.5 m across (`js/view/terrain-mesh.js`), with no texture at all. The owner called it "too ugly" and wants it to look like a satellite view. The world is made up (a 24 km square of sine hills with 8 landmarks 3 to 9 km apart), so real imagery cannot cover it without seams. The owner chose a painted, "soft satellite" ground over the whole map first, with real photo patches under the landmarks later (#55). Two hard constraints come with it: the ground must stay steady (no shimmer or crawl, owner requirement, see #219), and the tablet must not get slower (60,000-triangle budget and quality tiers kept, a tested size budget per tier).

## Requirements the design is held to

| Source | Requirement | Where it lands |
|--------|-------------|----------------|
| Story 1 | The whole 24 km map drawn from a painted picture: fields, forests, roads, towns, sand, turquoise shallows to deep sea | One map-wide texture painted at load by a pure painter (`js/view/ground-paint.js`) and mapped onto the existing terrain mesh through new UVs |
| Story 1 | Soft satellite: realistic colours, smooth and tidy, not noisy | A fixed palette in the painter, low-frequency shapes only (parcels ≥ 150 m, anti-aliased edges, no per-texel noise), smooth vertex normals instead of flat facets |
| Story 1 | Same picture on every load; no request to another site | The painter is a pure function of the world data with fixed integer hashes (no `Math.random`, no `Date`); nothing is fetched. A pinned SHA-256 of the painted bytes in CI |
| Story 1 | Hills, rock and snow follow the ground height | The painter colours by the same height grid the mesh is built from, with today's band thresholds (60, 180, 280, 340 m) moved into one shared constant |
| Story 2 | Roads linking home and the landmarks, visible from cruise; one painted river; small flat towns near the landmarks; nothing covers the runway or a pad | Pure layout functions (`js/world/ground-layout.js`) with keep-out zones; the painter stamps the protected zones last, so nothing can cover them by construction, and the layout tests prove the clearances |
| Story 2 | The river is only a picture | Layout data only. `heightAt`, `isWater` and `WATER_LEVEL` are not touched; the pinned `heightAt` checksum in `test/ship-pads.test.js` and every water test stay green unedited |
| Story 3 | Finer detail near the ground, in the high tier; the runway keeps its markings and stands out | A small tiling detail texture blended in by distance (high tier only); the runway geometry stays, with asphalt painted under it |
| Story 4 | No shimmer, flicker or crawl from far away or at a low angle, in both tiers | Mipmaps + trilinear + anisotropic filtering; every coplanar pair removed or polygon-offset; the coast made colour-agnostic to the depth test; low tier's picture is the high tier's first mip, so the tier switch does not shift the far picture. An e2e "steady far ground" check and a tablet row |
| Story 5 | A stated size budget per tier, tested in CI; triangle budget and tiers kept | `TIERS` gains `groundMap`, `groundDetail`, `anisotropy`; `test/ground-budget.test.js` pins texture bytes per tier, work counts and a wall-clock guard; the terrain geometry is pinned bit for bit, so the 60,000 test holds unedited |
| Later phase (#55) | Real photo patches about 2 km across under each landmark, after the tablet fps run (#3) | A clean seam: eight `PATCH_SLOTS` (one per landmark, 2 km squares) in the layout, kept free of towns and the river; not built |

## Design

### The idea in one paragraph

At load, one pure function paints the map. `heightGrid(world)` samples `heightAt` once on the 513 × 513 grid (46.875 m) that the terrain mesh already uses for its coastal cells, so the mesh and the painter read the very same numbers. `groundLayout(world)` returns the roads, the river, the towns, the keep-out zones and the patch slots as plain data. `paintGround(grid, layout, 2048)` turns those into an RGBA byte array, 11.72 m per texel. The view hands the bytes to three.js as a mipmapped, anisotropically filtered `DataTexture`, the terrain mesh gains UVs and smooth normals and drops its per-cell colours, and the water plane samples the same texture so the shallows are turquoise and the coast looks the same whichever surface wins the depth test. In the high tier a small tiling detail texture adds close-up texture within a few hundred metres of the camera. The low tier uses a 1024 picture made by averaging the 2048 one (exactly its first mip level). Nothing is downloaded, nothing is committed as a binary, and the geometry, the physics and the water map do not change.

```mermaid
flowchart LR
  subgraph Core["Pure (tsconfig.core: no DOM, no three; node --test)"]
    T["world/terrain.js<br/>heightAt, isWater, RUNWAY, HARBOR<br/>(unchanged)"]
    L["world/landmarks.js, ship-pads.js<br/>(unchanged)"]
    HG["world/height-grid.js<br/>heightGrid(world) → 513² Float64Array"]
    GL["world/ground-layout.js<br/>groundLayout(world): roads, river, towns,<br/>keepOuts, PATCH_SLOTS"]
    GP["view/ground-paint.js (pure)<br/>paintGround(grid, layout, size) → GroundImage<br/>downsample2x, paintChunks"]
    GD["view/ground-detail.js (pure)<br/>paintDetail(256) → tiling RGBA"]
    T --> HG
    T --> GL
    L --> GL
    HG --> GP
    GL --> GP
  end
  subgraph View["View (three.js)"]
    GC["view/ground-cache.js<br/>warmGround(schedule) / groundImage(tier)"]
    TM["view/terrain-mesh.js<br/>same positions + uv + grid normals"]
    GM["view/ground-material.js<br/>map + detail, mipmaps, anisotropy"]
    W["view/water.js<br/>samples the map; crests fade in the shallows"]
    RW["terrain-mesh.js buildRunwayMesh,<br/>landing-aids.js: polygonOffset decals"]
    ST["view/stage.js<br/>setTier → map size, detail, anisotropy"]
  end
  GP --> GC --> GM
  GD --> GM
  HG --> TM
  GM --> TM
  GM --> W
  ST --> GM
  MAIN["app/main.js<br/>warmGround() while the start screen shows"] --> GC
```

### Decision 1: the picture is painted in the browser at load, not committed as an image

**Recommended: generated at load by a pure, deterministic painter, prewarmed while the start screen shows.**

| | Painted at load (chosen) | Painted once by a repo tool, committed as an image |
|---|---|---|
| Added download | about 8 KB gzipped of new JS (four small modules) | a 2048² soft-satellite JPEG is roughly 300 to 700 KB, a PNG 1 to 3 MB; plus a 1024 copy for the low tier |
| Payload budget (`kid-pilot-sim.md`: ≤ 400 KB gzipped in total; today 304 KB) | stays about 312 KB | over budget with the high-tier image alone |
| First-load CPU | painting 2048²: measured 1.1 s cold on an Apple M4 in Node for a prototype (0.43 s for the 263k `heightAt` calls of the grid, 0.7 s for the texels); a tablet is estimated at 2 to 3 times that. Hidden by painting while the child is on the start screen (see below) | JPEG decode of 2048² is about 50 to 100 ms |
| Staying in sync with `heightAt`, the landmarks and the harbor | always, by construction | needs a regenerate-and-compare test in CI and a hand-written PNG encoder (no dependency allowed), and a stale image is a silent defect |
| Reviewable | the layout and palette are code with tests | a binary diff |

The committed image is cheaper at run time but breaks the recorded payload budget, adds a second source of truth for the world's shape, and brings binary review. The painted map costs CPU once, and that cost can be hidden. The P1 photo patches (#55) *will* be committed images, but they are eight small textures under a separate, later budget set by the tablet fps run (#3), not the whole ground.

**Hiding the paint cost.** `app/main.js` calls `warmGround(schedule)` as soon as the start screen is shown. It runs the painter as a generator (`paintChunks`) in slices of about 8 ms through an injected `setTimeout` scheduler, so the start screen stays responsive. A child spends several seconds choosing a vehicle and a mode, which is longer than the paint on the tablet. When the flight starts, `groundImage(tier)` finishes whatever rows are left synchronously. A `?mode=` link that skips the start screen (every e2e test) pays the whole paint synchronously at view init, which is deterministic. The chunked result is byte-identical to the one-shot result (tested). Because the paint finishes before the first flight frame, it never lands inside the 3 s tier measurement (`quality.js`) and cannot push a device into the low tier.

**A Web Worker was considered and rejected for the MVP:** the paint would run off the main thread, but the texture would arrive at an unknown frame, which makes the e2e and the first frames non-deterministic, and a worker is a second module graph fetched after load (the existing "no request after load" promise would need an exception). The start-screen prewarm gets the same benefit with none of that. If the tablet pass shows a visible wait after the start screen, a worker is the next step, behind the same `groundImage` seam.

### Decision 2: texture layout, filtering, UVs and shading

**Map-wide texture.** One RGBA8 `DataTexture` covering the 24 km square exactly.

| Tier | `groundMap` (texels per side) | metres per texel | GPU bytes incl. mips (×4/3) | Detail texture | `anisotropy` (capped by the device's max) |
|------|------|------|------|------|------|
| high | 2048 | 11.72 | 22,369,621 (21.3 MiB) | 256² RGBA, 349,525 bytes | 8 |
| low | 1024 | 23.44 | 5,592,405 (5.3 MiB) | none | 4 |

- Texel (k, r) covers x = −12000 + (k + ½)·m, z = −12000 + (r + ½)·m (sim axes; row 0 is the **south** edge, as `DataTexture` uploads with `flipY = false`). UV on the mesh is u = (x + H) / 2H, v = (z + H) / 2H with H = 12,000 m; in three.js axes v = (H − z₃) / 2H. This is written once in `ground-paint.js` as `texelCentre(k, r, size)` and used by both the painter and the tests.
- `wrapS = wrapT = ClampToEdgeWrapping`. The border texels are deep sea (the ground at ±12 km is sea floor), so clamping carries deep sea out to the horizon with no seam on the 96 km water plane.
- `generateMipmaps = true`, `minFilter = LinearMipmapLinearFilter` (trilinear), `magFilter = LinearFilter`, `anisotropy = min(TIERS[tier].anisotropy, renderer.capabilities.getMaxAnisotropy())`, `colorSpace = SRGBColorSpace`.
- **The low tier's texture is `downsample2x(high)`**, a 2 × 2 box average, which is what the GPU builds as mip level 1. When the tier drops from high to low after 3 s, the far picture (drawn from mip 1 and below) is the same texels; only the near ground softens. This removes the "picture shifts once after start" candidate from #219 as far as the ground goes. A forced `?tier=low` still paints 2048 and downsamples, so both tiers show the same map.
- **Channel use.** RGB is the colour (sRGB). A is a "surface weight": on land it is the forest weight (0 fields, 1 forest), which picks the detail pattern; on sea texels it is the shallowness (1 at the waterline, 0 at 10 m below it). The wave crests do not read it: they are weighted by the water's own sea mask (decision 4, #333).

**Detail texture (story 3, high tier only).** `paintDetail(256)` paints a seamlessly tiling 256² RGBA texture (periodic value noise, so the edges match): R is a field pattern (furrows and grass speckle), G a canopy pattern (tree clumps). Each channel has a mean of exactly 0.5 so the far-field average colour is unchanged. The ground material samples it at two scales (one tile per 48 m and one per 7 × 48 m, rotated, to break visible repetition), picks R or G by the map's alpha, and multiplies the colour by `1 + 0.35·(d − 0.5)·fade`, where `fade = 1 − smoothstep(120 m, 450 m, viewDistance)`. The fade ends well before the detail's own mips turn into a flat grey, so it never sparkles. It is sampled relative to a camera-following origin snapped to the tile size (the trick `water.js` uses with `TILE`), so the coordinates stay small on a tablet GPU far from the origin. Mipmaps, trilinear and the same anisotropy apply. Sea texels (shallowness > 0) get no detail.

**UVs on the terrain mesh, geometry unchanged.** `buildTerrainMesh` keeps exactly today's positions, winding, coastal split and triangle count (32,768 plus the coastal cells' extra triangles). It adds a `uv` attribute computed from each vertex's x and z, and a `normal` attribute computed from the height grid by central differences at each vertex, so shared vertices get the same normal. The `color` attribute is removed. A pinned SHA-256 of the position array recorded on `8073d41` proves the geometry did not move (so the waterline raycast tests in `view-harbor.test.js`, the camera-above-ground tests and the budget all hold unedited).

**Flat shading and per-cell colours go.** `flatShading: true` and `vertexColors: true` are dropped. The per-cell patchwork is what "big flat-coloured triangles" refers to, and faceted lighting fights a painted picture (a facet boundary draws a crease through a field). Smooth grid normals give soft hills, which is what "soft satellite" asks for. The material is `MeshLambertMaterial({ map })` with the detail blend added through `onBeforeCompile`, the same technique `water.js` already uses, so three's lighting, fog and the shared sun keep working.

### Decision 3: the layout of roads, the river, towns and coast bands

All layout is pure data in `js/world/ground-layout.js` (core tsconfig: no DOM, no three), computed once from `WORLD`, `LANDMARKS`, `RUNWAY`, `HARBOR` and `SHIP_PADS`. None of it feeds back into `heightAt`, `isWater` or any vehicle.

**Keep-out zones** (`KEEP_OUTS`, typed shapes with a margin):

| Zone | Shape | Keeps out |
|------|-------|-----------|
| Runway | the runway rectangle + 60 m | roads, river, towns, forest |
| Home field | circle 400 m round the runway centre (the `HOME_FLAT` zone) | river, towns, forest; one access road may enter to an apron point 150 m east of the runway's midpoint, never onto the rectangle above |
| Landmark pads | circle `PAD_RADIUS` + 20 m = 320 m round each landmark | roads end on the circle; river, towns, forest never inside |
| Harbor | the quay's box from `js/view/harbor.js` + 40 m | river, towns; the harbor road ends at the quay's landward side |
| Ship pads | circle `SHIP_PAD_RADIUS` (150 m) + 20 m round each ship pad | roads, river, towns |
| Docks and the sea | `isWater` | roads and towns never on water; the river ends at the sea |

**Roads.** A minimum spanning tree over ten nodes (home, the eight landmarks, the harbor), by straight-line distance, gives nine edges and about 49 km of road (measured on today's world: home–Taipei 101, Taipei 101–Sydney, home–Eiffel, Eiffel–Big Ben, Eiffel–Great Wall, Big Ben–Liberty, Liberty–harbor, home–Pyramids, Pyramids–Fuji). A spanning tree reads like a real network, not a star of eight spokes from the runway. Each edge becomes a gentle polyline: its end points are moved onto the keep-out circles (pad edge, apron point, quay back), one to four bend points per road, authored in the layout data (picked once by an offline search against today's world, because a load-time search would cost paint-time budget, and held to these rules by the layout tests), keep the road below the rock band (280 m) and off the keep-outs, and the polyline is smoothed by two rounds of Chaikin corner cutting. Road width is 24 m (about two texels in the high tier, so the road survives the first mip and stays visible from cruise, story 2), painted with anti-aliased edges. Where a road crosses the river it is painted over it (a bridge).

**River.** One hand-authored polyline in the layout data (a child needs a river that reads well, not a simulated one), widening from 20 m at the source to 60 m at the mouth, smoothed by Chaikin. Proposed route (checked against today's world): from the northern hills at (300, 7500) (the point near (500, 9000) first proposed is flat ground at 0 m, and the source must be above 60 m and 2.3 km or more from the Great Wall) east to (2000, 8500) and (5000, 7500), south to (5500, 2000), south-east to (8000, 0) and out to the east coast at (11000, 500). It stays at least 2.3 km from every landmark, never rises above 115 m of ground (below the forest-to-rock bands), and crosses the Taipei 101–Sydney road once (a bridge a child can spot). Its last point is on water and it reaches the coast through the sand band, so it reads as flowing into the sea. It is only a picture: `isWater` is false all along it on land, tested.

**Towns.** One town per landmark, on that landmark's road, at the polyline point 2.0 km before the pad edge, moved along the road (by at most 500 m either way) until its disc is clear of the keep-outs and its patch slot. Radius 250 to 380 m (seeded per landmark), ground within 60 m (meadow). Painted flat: a beige base, a street grid rotated to the road's direction, block roofs in four muted greys and terracottas, a green park texel block. "Follow the road through the town to the landmark" is the story a child can fly.

**Patch slots (the P1 seam, not built).** `PATCH_SLOTS`: one 2 km square (half-size 1,000 m) centred on each landmark, axis-aligned, with the landmark id. Towns are placed wholly outside every slot (town centre ≥ 1.8 km from the landmark; 1.8 − 0.38 > 1.414, the slot's half-diagonal), the river is ≥ 2.3 km from every landmark, and roads may cross a slot (a real photo will have its own roads). In P1 the ground material gains one patch sampler per slot (or one `DataArrayTexture`), blended over the painted map with a 150 m edge fade, and a `GroundPatch { slotId, src, credit }` list fills in; nothing else moves. This design only ships the slot data and the tests that keep them clear.

**Fields, forests and height bands.** The base layer is a jittered-grid Voronoi parcel map (one seed point per 300 m cell, jittered by an integer hash), so parcels are 150 to 450 m patches, each given one of six field colours (greens, wheat, ploughed brown) by hash. Forest weight is a low-frequency value noise (1.2 km scale) plus a bias that grows with height between 60 and 180 m (today's dark-green hill band), thresholded with a soft edge. Above that, the shared `BANDS` constant (60, 180, 280, 340 m) blends to rock-olive, rock and snow with soft 15 m transitions, so the painted bands match where the old mesh put them.

**Coast bands** come from the same height grid, bilinearly sampled:

| Height (metres) | Painted |
|------|------|
| ≥ 0 | land layers above |
| −1 to 0 | sand (the beach: today's sand strip, full sand below −0.25, blending to land by 0; blending to the water over ±0.15 m round −1). Not up to 0.5 m: about 15 % of the inland ground is exactly 0 m (the meadows where the hills clamp, the home field and the pads), which a band reaching 0.5 m would paint as beach |
| −1 to −4 | turquoise shallows, fading with depth |
| −4 to −10 | blend to sea blue |
| < −10 | deep sea (today's `SEA_COLOR` family) |

**Protected zones are painted last**, from the world's own `KEEP_OUTS` (not from the layout passed to the painter). The painter's last pass paints the home field's 400 m circle as mown grass and then the roads again inside that circle only (so the access road shows, and no town, river or forest does), then the runway's keep-out rectangle (the runway + 60 m) as mown grass again, then the runway rectangle asphalt (the runway mesh's grey), each pad's 320 m keep-out disc as a plain light plaza-grass so the landmark stands out, and the harbor quay box as concrete. So no river, town or forest can ever cover them, and no road can cover the runway, its keep-out, a pad or the quay, whatever the layout does; the layout tests prove the clearances independently.

### Decision 4: depth precision and the steady ground

Reading the code, the ground has three coplanar or near-coplanar pairs, and at near 0.3 m / far 30,000 m a 24-bit depth buffer resolves about Δz ≈ z² / (near · 2²⁴): 5 cm at 500 m, 0.2 m at 1 km, 1.8 m at 3 km.

1. **Runway decals.** The runway strip is 5 cm above the ground, the marks 10 cm, the outline and the aim blocks 12 cm. Past about 500 m (the whole final approach) these fight the ground and each other. **Fix:** `polygonOffset` on every decal material, layered (strip `factor −1, units −2`; marks, outline and aim blocks `factor −2, units −4`). Polygon offset is in depth-buffer steps, not metres, so it holds at every distance and costs nothing. The painted asphalt under the runway means that even a lost pixel shows the same grey.
2. **The coast.** The water plane at −1 m meets terrain that slopes only about 0.7 cm per metre there (the sea blend), so the terrain is within one depth step of the water over a band tens of metres wide when seen from a few kilometres. **Fix: colour agreement.** The water material samples the same map texture by world x, z (the 96 km plane gets UVs from the same formula; clamp-to-edge carries deep sea outward), and the painter paints the underwater texels with the water's own look (turquoise shallows to deep blue). Where the depth test cannot decide between seabed and water, both give the same colour, so nothing flickers. Near the shore the terrain is almost flat, so its smooth normal and the water's (0, 1, 0) light the same. The high tier's wave crests fade to nothing in the shallows so they do not mark the ambiguous band. **Crests never over land (#333):** the same depth limit lets the plane win over flat land 1 m above it from about 2 km out, where it shows the ground's colour; the crests there must be zero, and the map alpha is the forest weight on land (0 on fields), so the crests are weighted by a sea mask instead: one R8 texel per height-grid point (513², linear, no mipmaps, clamp-to-edge), round(255 · min(1, depth / 10 m)) below the water and 0 within two grid points of any point at or above it. Every terrain triangle's corners are grid points, so a triangle reaching the water level only samples zeros (`test/water-crest.test.js` checks this on the mesh). It is built from the kept height grid: nothing downloaded. This also makes the shallows visible at all: the water plane is opaque today, so a turquoise seabed alone would never be seen.
3. **The field patchwork.** Per-cell flat colour with flat facets changes abruptly at every triangle edge; at a grazing angle these edges alias. **Fix:** gone with decision 2 (mipmapped texture, smooth normals).

**Near and far stay at 0.3 m and 30,000 m.** With the coplanar pairs removed, what remains are steep intersections (landmarks, the harbor, hills against hills), which do not fight at these ranges. Raising near would help every outside view, but the propeller plane's nose is 0.5 m in front of its cockpit eye (measured over every model's mesh in Node), so a global near above 0.5 clips a cockpit, and a per-view near changes the projection whenever the view button is pressed, for a gain no remaining surface needs. If the tablet pass still sees distant shimmer after slice G4, a per-view near (0.3 in the cockpit, 1.0 outside) is the next step and is a two-line change in `scene.js`.

**Rejected for depth:** `logarithmicDepthBuffer: true` writes `gl_FragDepth` in every fragment shader, which turns off early depth rejection and hidden-surface removal on the tablet's tile-based GPU (the biggest per-pixel cost we could add) and needs the log-depth chunks in the custom water and ground shaders; reversed-Z needs `EXT_clip_control`, which Safari's WebGL does not offer, and a three.js release newer than the vendored r170.

**Interaction with the landing aids and water:** the glide-path hoops float in the air and the runway outline is a decal (fix 1 covers it). The water keeps its depth writes, so the underwater part of a ship's hull stays hidden. The harbor boxes stand on land and intersect it steeply.

**Texture aliasing is the other half of shimmer.** Mipmaps and trilinear filtering stop the map from sparkling when minified; anisotropic filtering keeps the low-angle view (the runway ahead on approach, the horizon at cruise) sharp without switching to a shimmering mip; the painter draws nothing narrower than two texels and anti-aliases every edge; the detail texture fades out before it can alias.

### Components

There are seven components. The first is the contract slice; the others build on it.

1. **Ground contract** (`types/contracts.d.ts`, `types/view.d.ts`). Compile-time only:

   ```ts
   // ---- map look (docs/architecture/map-look.md) -------------------------------------------
   export interface HeightGrid { readonly n: number; readonly step: number; readonly heights: Float64Array } // n = 513, row 0 north (the mesh's order)
   export type KeepOutKind = 'runway' | 'home' | 'pad' | 'harbor' | 'ship-pad';
   export type KeepOut =
     | { readonly kind: KeepOutKind; readonly shape: 'circle'; readonly x: number; readonly z: number; readonly r: number }
     | { readonly kind: KeepOutKind; readonly shape: 'rect'; readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };
   export interface Road { readonly from: string; readonly to: string; readonly points: readonly (readonly [number, number])[]; readonly width: number }
   export interface River { readonly points: readonly (readonly [number, number])[]; readonly widthStart: number; readonly widthEnd: number }
   export interface Town { readonly landmarkId: LandmarkId; readonly x: number; readonly z: number; readonly r: number; readonly angle: number }
   export interface PatchSlot { readonly landmarkId: LandmarkId; readonly x: number; readonly z: number; readonly halfSize: number }
   export interface GroundLayout {
     readonly roads: readonly Road[]; readonly river: River; readonly towns: readonly Town[];
     readonly keepOuts: readonly KeepOut[]; readonly patchSlots: readonly PatchSlot[];
   }
   export interface GroundImage { readonly size: number; readonly metresPerTexel: number; readonly data: Uint8Array } // RGBA8, row 0 south
   ```

   `TierConfig` (`js/view/quality.js`) gains `groundMap: number`, `groundDetail: boolean`, `anisotropy: number`. `TestSnapshot` gains `ground: { mapSize: number; detail: boolean; anisotropy: number } | null` and `TestApi` gains `readPixels(x, y, w, h): number[]`, implemented by a new dev-only `View.readPixels` that re-renders the last frame and reads the canvas synchronously (so the buffer is never cleared between render and read).

2. **Height grid** (`js/world/height-grid.js`, pure). `heightGrid(world)` samples `world.heightAt` at every point of the 513 × 513 grid, in the mesh's exact order and formula (`(k / 4)·cell − H`, `H − (r / 4)·cell`), so its values are the same doubles `terrain-mesh.js` asks for today. The terrain mesh reads its `sample(k, r)` from it instead of calling `heightAt` itself, which is why the position fingerprint stays identical. `sampleGrid(grid, x, z)` is the bilinear lookup the painter uses. 263,169 `heightAt` calls in all, counted in a test.

3. **Ground layout** (`js/world/ground-layout.js`, pure). `groundLayout(world)` returns the `GroundLayout` of decision 3; `KEEP_OUTS`, `PATCH_SLOTS` and the river's control points are exported data. Helpers `clearOf(keepOuts, x, z, margin)` and `distanceToPolyline(points, x, z)` are exported for the tests. Deterministic: the only randomness is an integer hash of fixed seeds.

4. **Painter** (`js/view/ground-paint.js` and `js/view/ground-detail.js`, pure; both added to `tsconfig.core.json`'s `include`, so the "no DOM, no three" gate applies to them too, and to the import-scan test's list). `paintGround(grid, layout, size) → GroundImage`, `paintChunks(grid, layout, size)` (a generator yielding after each band of 64 rows and each feature pass, finishing with the same bytes), `downsample2x(image)`, `texelCentre(k, r, size)`, the palette, and `BANDS` (moved here from `terrain-mesh.js`). `paintDetail(size)` for the tiling detail texture. Layers, in order: parcels and fields, forest, height bands, coast bands, river, roads, towns, protected zones. Features are stamped over their own bounding boxes (cost proportional to their length and area, not to texels × features).

5. **Ground cache** (`js/view/ground-cache.js`). `warmGround(schedule)` starts `paintChunks` for the 2048 map in ~8 ms slices through the injected scheduler (the app passes `setTimeout`; tests pass a fake); `groundImage(tier)` returns the 2048 image or its `downsample2x`, finishing the paint synchronously first if needed. Idempotent, one paint per page.

6. **Ground material and meshes** (`js/view/ground-material.js`, `terrain-mesh.js`, `water.js`, `landing-aids.js`, `stage.js`). `buildGroundMaterial(image, detail, tier)` makes the textured Lambert material (decision 2); `buildTerrainMesh(world, grid, material)` adds UVs and grid normals; `buildWater(world, map, grid)` adds UVs and samples the map, with the crests weighted by the sea mask built from `grid`; decals get their polygon offsets; `stage.setTier(tier)` swaps the map size, the detail on or off and the anisotropy, disposing the texture it replaces.

7. **App wiring** (`js/app/main.js`). One call to `warmGround((fn) => setTimeout(fn, 0))` after `showStart()`. Nothing else in the app changes.

### Data flow

Page load → start screen shows → `warmGround` paints the 2048 map in slices while the child chooses → flight starts → `createView().init` → `buildStage` calls `heightGrid` (cached), `groundImage('high')` (finishes any rows left), `paintDetail(256)` → terrain and water get the material → first frame. After 3 s the tier may drop to low: `stage.setTier('low')` uploads `downsample2x` of the map, turns the detail off, lowers the anisotropy and disposes the 2048 texture. **Failure paths:** the painter has no I/O and no failure mode beyond a bug; a bug that throws during `warmGround` is caught and retried synchronously at `init`, where a throw fails the flight start exactly as a broken mesh does today (and every e2e catches it as a console error). There is no network fallback to go wrong. WebGL context loss re-uploads the textures from the kept `DataTexture` data, as three.js does for any data texture.

### Deployment shape

Unchanged. The new files live under `js/`, which `deploy.yml` already copies to `_site`; no new asset folder, no new workflow step, and `pages.test.js` needs no change. No new dependency (the painter uses only `Math` and typed arrays).

## Language choices

| Component | Language | Why this one | Type gate in CI |
|-----------|----------|--------------|-----------------|
| Ground contract (`types/*.d.ts`) | TypeScript declarations | The single source of truth for every seam, as today | `tsc -p tsconfig.core.json --noEmit` and `tsc -p tsconfig.json --noEmit` |
| Height grid, layout, painter, detail painter | JavaScript ES2022 + JSDoc | Pure core under the binding no-build rule; runs untransformed in the browser and in `node --test`; typed arrays are fast enough (measured above) | `tsc -p tsconfig.core.json --noEmit` (no DOM, no three) |
| Ground cache, material, meshes, app wiring | JavaScript ES2022 + JSDoc | Adapters; three.js types from pinned `@types/three` | `tsc -p tsconfig.json --noEmit` |

No new language, runtime library, asset type or build step. GLSL appears only as the few lines added through `onBeforeCompile`, as `water.js` already does; it is exercised by the one high-tier e2e test (§6; a shader compile error is a console error there).

## Contracts

| Boundary | Contract | Runtime check |
|----------|----------|---------------|
| World ↔ grid | `heightGrid(world): HeightGrid` over `WorldQuery.heightAt` (unchanged) | the grid equals `heightAt` at sampled points exactly; the mesh position fingerprint |
| World ↔ layout | `groundLayout(world): GroundLayout` | the layout clearance tests (keep-outs, water, patch slots) |
| Layout + grid ↔ painter | `paintGround(grid, layout, size): GroundImage`, texel centre formula `texelCentre` | pinned SHA-256 of the 2048 and 1024 bytes; colour-class tests at known world spots |
| Painter ↔ view | `GroundImage` (RGBA8, row 0 south, A = forest weight on land, shallowness on sea) → `DataTexture` | `data.length === size² × 4`; the e2e known-spot colours (which would catch a flipped row order) |
| Tiers ↔ view | `TierConfig.groundMap`, `groundDetail`, `anisotropy` | the budget test's literals |
| App ↔ view (test only) | `TestSnapshot.ground`, `TestApi.readPixels` | e2e only; installed only with `?test=1` |
| P1 seam | `PatchSlot` (data now), `GroundPatch { slotId, src, credit }` (declared in P1, not now) | the slot clearance tests |

## Test strategy

Every new test is written red first: the PR shows it failing (against the code before the change, or against a deliberate one-line perturbation for a guard that is green from day one) and then passing. Oracles never come from the code under test: expected values are literals or fixtures under `test/support/`, recorded independently. Timing is never the primary assertion; work is counted, and a generous wall-clock guard only catches a large regression (the pattern `ship-reset-budget.test.js` set).

### 1. Geometry unchanged (`test/ground-mesh.test.js`)
- `the terrain mesh's positions are bit-identical to 8073d41`: SHA-256 of the `position` array equals a literal recorded on `8073d41` by a one-off script (`tools/record-terrain-fingerprint.mjs`, the command named in the fixture header). Red-first: a scratch commit that changes `COAST_PROBE` fails it.
- `triangle count is unchanged`: the literal count recorded on `8073d41`.
- `every vertex has a uv inside [0, 1] matching (x + H) / 2H and (H − z₃) / 2H` (within 1e-6) and `a unit normal`; `normals agree at shared vertices` (the same position gives the same normal within 1e-6, including across coastal T-edges).
- `the mesh has no color attribute, and its material is not flat-shaded and has a map`.
- `heightGrid equals heightAt at 1,000 seeded grid points exactly` and `heightGrid makes exactly 263,169 heightAt calls` (a counting `WorldQuery`).
- The existing `view-harbor.test.js` waterline tests, `camera-pose.test.js` and the scene budget in `view-budget.test.js` run unedited.

### 2. Layout (`test/ground-layout.test.js`, pure)
- `roads form a spanning tree over home, the eight landmarks and the harbor` (9 roads, every node reached, the edge list equal to a literal).
- `no road, river or town point is inside a keep-out`: every polyline sampled every 5 m, with its half width, against the runway rectangle + 60 m, pad circles (320 m), ship-pad circles (170 m), the harbor box + 40 m; the home access road only outside the runway rectangle.
- `each road ends on its pad's edge circle` (within 5 m of 320 m from the landmark) and `the harbor road ends at the quay's landward side`.
- `no road or town on water` (`isWater` false at every sample); `roads stay below 280 m of ground`.
- `the river starts on land above 60 m, ends on water, is at least 2.3 km from every landmark, and isWater is false along it on land` (a picture only).
- `one town per landmark, on its road, at least 1.8 km from the landmark and wholly outside every patch slot`, `town ground within 60 m`.
- `patch slots: one 2 km square per landmark, inside the map, not overlapping each other, the runway zone, the harbor or a ship pad`.
- `the layout is deterministic` (deep-equal across two calls) and `heightAt's pinned checksum is unchanged` (the existing `ship-pads.test.js` checksum, asserted again here so this file fails on its own).

### 3. Painter (`test/ground-paint.test.js`, pure)
- `deterministic`: SHA-256 of `paintGround(grid, layout, 2048).data` equals a literal fixture (recorded when G3 landed, then pinned), once for the fixture layout and once for the real `groundLayout(WORLD)` (G6), each with its 1024 downsample. These are regression pins, not proofs of the picture: the property tests below check that. Two runs equal; `paintChunks` drained equals the one-shot bytes.
- `texelCentre` table (corners, centre, a landmark) and `downsample2x` equals a 2 × 2 box average on a hand-made 4 × 4 image.
- **Colour classes at known world spots**, with classes defined by literal RGB boxes in the test (not the palette): runway centre → asphalt; each pad centre → plaza; home field 300 m east of the runway → grass; the world corner (−11900, −11900) → deep sea; a point 20 m inland of the west-coast waterline → sand; 300 m out to sea there → turquoise; a point on the river halfway along → river blue; each town centre → town; a road midpoint → road grey. Rock and snow have no world spot: the highest ground is 231 m (`heightAt` on a 25 m grid), below the rock (280 m) and snow (340 m) thresholds, so the rock-olive, rock and snow bands (and the coast bands) are also checked on a synthetic height grid that rises linearly from −30 m to 420 m.
- `protected zones win`: paint with a fixture layout whose road runs straight across the runway and a pad; those texels are still asphalt and plaza.
- `bands follow height`: over 2,000 seeded land texels, the painted band class agrees with `sampleGrid` height against `BANDS` (outside the 15 m blends).
- `no feature narrower than two texels` (road and river widths ≥ 2 × metres per texel in the high tier).
- `alpha channel`: land texels carry the forest weight (forest spots > 0.7, fields < 0.2), sea texels the shallowness (1 at the waterline, 0 past 10 m deep).
- `detail texture tiles seamlessly` (row 0 continues row 255 within the same tolerance as any adjacent rows) and `has a mean of 0.5 ± 0.01 per channel`.

### 4. Budgets (`test/ground-budget.test.js`, extends `test/view-budget.test.js` style)
- `tiers: groundMap 2048 high / 1024 low, detail on only in high, anisotropy 8 / 4` (literals) and `GPU bytes per tier`: `groundMap² × 4 × 4/3` ≤ 22,369,621 (high) and ≤ 5,592,405 (low); detail ≤ 349,525 bytes.
- `paint work`: `heightAt` calls exactly 263,169; value-noise evaluations ≤ 3 per texel (a counting hook passed in as an option).
- `paint time guard`: after one warm-up, the median of three `paintGround(…, 2048)` runs ≤ 2,000 ms in Node on the CI runner (the design target is ≤ 700 ms on an M4-class CPU; the guard only catches a large regression).
- `payload budget` (new, `test/payload-budget.test.js`): the gzipped size of every file the deploy whitelist ships (`index.html`, `css/`, `js/`, `assets/`, `vendor/`) is ≤ 400 KB, the budget `kid-pilot-sim.md` already states (today 304 KB).
- The existing `scene budget (every model id × both tiers) ≤ 60,000` holds unedited.

### 5. View wiring (`test/ground-view.test.js`, real three.js in Node, no WebGL)
- `the terrain and the water share one map texture, with mipmaps, trilinear min filter, clamp-to-edge and sRGB`.
- `setTier('low')` gives a 1024 map equal to `downsample2x` of the 2048, detail off, anisotropy 4, and disposes the 2048 texture; `setTier('high')` the reverse.
- `decals are polygon-offset`: every material under `runway` and `runway-outline` has `polygonOffset` true with a negative factor; the strip's is smaller in magnitude than the marks'.
- `the water samples the map`: the water plane has UVs matching the terrain's formula at four probe points, both tier materials have the map, and the wave shader's crest term is multiplied by the sea mask (string check on the injected chunk, the way `view-harbor.test.js` checks the wave material today; since #333 `water-crest.test.js` checks the mask is zero under every terrain triangle that reaches the water level).
- `ground cache`: with a fake scheduler, `warmGround` runs in slices of at most 64 rows, `groundImage` after a partial warm finishes with the same bytes as a cold call, and two calls paint once.
- `trademarks.test.js`'s "no mesh uses a texture" stays scoped to vehicle models (it is not widened to the stage).

### 6. E2E (`e2e/ground.spec.js`, Playwright, screenshots per step, both tiers, both projects)

**Which tier the browser tests fly (#267, owner decision: smaller map in CI only).** CI renders in software (SwiftShader), where the 2048² map and the high tier about doubled the e2e job. The app is unchanged. Every spec takes `test` from `e2e/support/test.js`, which adds the app's own `?tier=low` to any link that names no tier, so the browser tests draw the 1024² map. One test alone asks for `?tier=high`. `test/e2e-tier.test.js` holds both rules.

| Browser tests | What they prove | What they do not |
|---|---|---|
| `the full 2048 map (high tier), from the start screen` (`ground.spec.js`, both projects) | The 2048² map, detail texture and anisotropy reach the screen from the start screen's prewarm path; the high tier's ground and water shaders compile (no console error); the ground beside the runway has more fine variation than in the low tier; no request to another origin | The ship, dashboard, harbor or non-default models in the high tier |
| Every other e2e test (low tier) | Its own flow (missions, views, models, dashboard, harbor, start screen) with the 1024² map; `ground.spec.js` also checks a link with no tier draws it | Anything only the high tier draws (2048² map, detail texture, wave crests, 30 clouds, far fog, pixel ratio above 1) |

No browser test leaves the tier to the app's frame-time measurement; `chooseTier` and the tier swap are held in Node (`view-budget.test.js`, `ground-view.test.js`).
- `the ground has a map`: `snapshot().ground` is `{ mapSize: 2048, detail: true, anisotropy: ≥ 1 }` with `?tier=high` and `{ 1024, false, … }` with `?tier=low`.
- `known spots render their colour` (low tier, both projects): the page starts on the runway, and from the cockpit the runway beside its centre line and the home field are read; then the golden pilot takes off, the view is switched to top-down, and the plane flies level at 400 m to within 90 m of a road's midpoint, a town's centre, the river's midpoint, a forest, and a beach and the shallow sea off the west coast. At each spot the world point is projected through the snapshot's `rendered` matrices to a canvas pixel, a screenshot is taken, and the mean of the 5 × 5 block of `readPixels` there must fall in the spot's colour class: literal RGB boxes in the spec (tarmac, mown field, forest, road, town, river blue, sand, shallow sea), loose enough for the light and the soft edges of a 1024 map. Each reading must be in its own box and in no box outside its group (tarmac; field; forest; built, which is the road and the town; water, which is the river and the shallow sea; sand). The road and the town are one group because both are pale grey, so the test does not tell a road from a town; it tells built ground from tarmac, field, forest, water and sand. The boxes were set from the readings of the local software renderer; CI's run is the check that they hold there. The high tier is not flown here (§6, "Which tier the browser tests fly"); the painter's own colour classes at these spots are tested in Node at 2048 (§3).
- **`steady far ground`**: level cruise at 500 m heading toward the coast, cockpit view; two frames one fixed step (1/60 s, about 0.8 m of travel, a fifth of a pixel at 2 km) apart; over the screen rows that show ground 1.5 km or more away (the rows between the projected 1.5 km line and the horizon), the share of pixels whose luma changes by more than 48/255 is ≤ 1 %. The same check on the final approach (runway 2 to 4 km ahead) covers the decals. Red-first: run against the pre-change ground (flat cells, no polygon offset) and record its share on the PR. Known limit: SwiftShader's depth buffer and rasteriser are not the tablet's and barely fight, and the soft painted map changes too little between neighbouring texels to flip, so on CI this guards the coast's colour agreement between water and seabed (a water tinted over the map goes over 1 % at cruise) and is a smoke check on the approach; it cannot see decal fights or texture sparkle. The §5 tests prove the decal offsets and the water wiring, and the tablet row checks the flicker.
- `no console error and no request to another origin` in both tiers (§6, "Which tier the browser tests fly"), which also catches a shader compile error.
- The existing specs (`harbor`, `models`, `views`, `mission`) run unedited.

### Mocked vs real

As in [`kid-pilot-sim.md`](kid-pilot-sim.md): the world, the grid, the layout and the painter are real in Node; three.js geometry, materials and textures are real in Node (no WebGL); the scheduler is a fake in the cache test and `setTimeout` in the app; e2e runs real WebGL in SwiftShader. "Looks like a satellite view", "does not flicker" on the real GPU, the paint time and the fps tier on the tablet are not testable in CI and go to the tablet pass.

## Delivery slices

Each slice is one issue and one green PR. "Blocked by" lists only real edges. Needs-verification slices get a row on the next release's verification ticket for the owner's batched tablet pass.

| # | Slice | Story | Size | Model | Needs verification (tablet) | Blocked by | Acceptance criterion |
|---|-------|-------|------|-------|------------------------------|------------|----------------------|
| G0 | **Ground contract and guards** *(contract first)*: the types in `contracts.d.ts` / `view.d.ts`; `height-grid.js` (real) with the terrain mesh reading from it; stubs with the final signatures: `groundLayout` returning the real `KEEP_OUTS` and `PATCH_SLOTS` with empty roads/towns and a two-point river, `paintGround` painting today's height colours per texel, `paintChunks`, `downsample2x`, `paintDetail` returning flat grey; `TIERS` ground fields; `tsconfig.core` includes; the pinned position fingerprint and triangle count (recorded on `8073d41`); the payload budget test; `TestSnapshot.ground` and `readPixels` declared (returning null / empty until G1) | 1, 5 | M | opus (the mesh must stay bit-identical) | no | none | CI green; the position fingerprint equals the `8073d41` literal; `heightGrid` makes exactly 263,169 calls; the payload test passes at today's 304 KB; no visible change |
| G1 | **Textured ground, walking skeleton**: `ground-material.js`, UVs and grid normals on the terrain, colours and flat shading removed, mipmaps / trilinear / anisotropy per tier, `ground-cache.js` with the start-screen prewarm in `main.js`, `setTier` swapping to `downsample2x`, `snapshot().ground`, `readPixels`; painted by G0's stub painter, so the ground shows today's bands as a smooth texture | 1, 4, 5 | M | opus (render pipeline and tier swap) | yes: load time from tapping fly to the first frame, with and without the start screen; the tier the tablet picks is not lower than before | G0 | §1 and §5 green; the `ground has a map` e2e (low tier, a link naming no tier) and the one full-map test (high tier, `?tier=high`) green; the pre-existing specs unedited and green |
| G2 | **Layout**: the spanning-tree roads with bends and Chaikin, the river route, towns on the roads, the keep-out helpers | 2 | M | sonnet | no | G0 | §2 green; `heightAt`'s checksum and every water and ship-pad test unedited |
| G3 | **Soft-satellite painter**: parcels, forests, height bands, coast bands, river / road / town stamping (tested against a fixture layout, so it does not wait for G2), protected zones last, the alpha channel, the pinned bytes hash | 1, 2 | L | opus (the look and the paint-time budget) | yes: "the ground looks like a satellite view from a plane" | G0 | §3 and §4 green, paint-time guard included |
| G4 | **Steady ground**: polygon offsets on the runway decals; the water samples the map (UVs, both tiers) with the crest fade in the shallows; the `steady far ground` e2e with its red-first share recorded on the PR | 4 | M | opus (depth and shader) | yes: "the ground does not flicker", in both tiers, at cruise and on final approach | G1 | the §5 decal and water tests, and the `steady far ground` e2e green in the low tier (#267); both tiers' water wiring and crest fade are covered by the §5 tests |
| G5 | **Close-up detail (high tier)**: `paintDetail` real, the two-scale blend with the distance fade in the ground shader, the camera-snapped origin | 3 | S | sonnet | yes: the ground near the runway and on final approach looks detailed, not blurred, and does not sparkle | G1 | the detail tests in §3 and §5 green; `snapshot().ground.detail` true only in high; no console error in both tiers |
| G6 | **Map e2e and docs fan-in**: `known spots render their colour` in `e2e/ground.spec.js` with screenshots per step; README "The world" paragraph; the `kid-pilot-sim.md` sentences below | 1, 2 | M | sonnet | yes: the batched tablet pass of the whole look (this row carries the "satellite view" check for the release) | G2, G3 (and G1 through G0 → G1) | the `known spots render their colour` e2e green in the low tier, in both projects (tablet and desktop); the pinned SHA-256 of the real paint in `test/ground-paint.test.js`; README and design doc match the shipped behaviour |

**Parallelism.** G0 first (hours to a day). Then G1, G2 and G3 run in parallel: G2 and G3 replace stubs behind G0's signatures, and G1 draws whatever the painter returns. G4 and G5 start when G1 merges and run in parallel with each other and with G2 and G3. G6 fans in.

**Critical path: `G0 → G1 → G4`**, and the equally long `G0 → G1 → G6`, `G0 → G2 → G6`, `G0 → G3 → G6`, `G0 → G1 → G5`: three links each. Each edge is real:
- **G0 → everything:** the types, the shared height grid and the pinned geometry fingerprint are what every other slice is written and checked against; without them G1 would change the mesh unguarded and G2 / G3 would invent their own data shapes.
- **G1 → G4, G5:** both change the ground or water material and the texture objects G1 creates (G4 samples the map on the water; G5 adds to the ground shader); neither exists before G1.
- **G1, G2, G3 → G6:** the e2e checks real roads, towns and the river (G2, G3) drawn on the real textured ground (G1).

**Which slices gate the owner's tablet checks** (all rows go on the next release's verification ticket and are checked in one pass once G1 to G6 are released):
- "The ground looks like a satellite view from a plane": **G3, G6** (and G5 for close up).
- "The ground does not flicker", both tiers: **G4** (with G1's mipmaps and anisotropy).
- "The tier the app picks is not lower than before" and the load time: **G1** (texture memory and the paint) and **G5** (the extra shader cost in high).
- #219 is re-checked in the same pass; anything not caused by the ground stays in #219.

**Later phase, not in this sprint.** P1 real patches (#55): one slice after the tablet fps run (#3) sets the byte budget: a `tools/` bake script with recorded sources, `GroundPatch` entries for the `PATCH_SLOTS`, a patch sampler blended with a 150 m edge fade, a credits line, and a per-patch size test. It is blocked only by G1 and #3 and adds no chain to this sprint.

**P1 as built (#55, sprint #231).** The owner lifted the #3 block on 2027-01-02 and set the budget: 8 patches, 256 x 256 WebP, at most 20 KB each and 160 KB in total, loaded after the start screen appears, tested in `test/patch-budget.test.js`; the 400 KB first-load test leaves `assets/patches` out for that reason. The ground material takes the `DataArrayTexture` option: one sampler of 8 layers in `PATCH_SLOTS` order, a per-slot on flag, the nearest slot weighed as `patchWeight` in `js/world/ground-patches.js` (the 150 m fade), blended before the detail and only above the waterline (decision 4's coast), in both tiers: the low tier uploads each layer at 128² (`downsample2x`, the 256² layer's first mip, as the low map is the high map's), and the 256² layers are kept for the swap back. `js/view/patch-cache.js` loads the patches from the page's origin once the first screen (the start screen, or the flight on a link that skips it) has been drawn. `tools/bake-patches.mjs` bakes them from local files, refuses any licence outside the owner's list, and writes the manifest `js/world/patch-sources.js` (`PatchRecord`; `GroundPatch { slotId, src, credit }` is derived from it). The eight patches are Copernicus Sentinel-2 L2A scenes, fetched as `docs/patches-download-plan.md` records. A placeholder patch (the tool's `--placeholders`) is drawn only under `?test=1`, is never credited, and a test run on master fails while one is left.

**The water mask (#351, sprint #231).** The real photos include water the made-up world does not have (the Statue of Liberty patch is about 90% harbour water over a slot that is about 91% game land; Sydney, the Thames and the Seine on a smaller scale). The owner decided on 2027-01-02 that only the photo's land shows over game land. Each patch with water carries a mask in its WebP alpha channel (0 photo water, 255 photo land, a 3 x 3 soft edge), made by `tools/water-mask.mjs` from the committed patch's own pixels (method `colour-smooth-v1`: dark, blue-enough, smooth seeds in large bodies, grown to the shore, small enclosed land such as boats filled; per-landmark settings tuned by looking at each patch) and spliced into the file as a lossless `ALPH` chunk without re-encoding the colour (`node tools/bake-patches.mjs --mask`; a new bake does the same step). Patches without water (Taipei 101, the pyramids, Mount Fuji, the Great Wall) have method `none` and no alpha. The manifest records each mask's method, settings and water share. `decodePatch` premultiplies each layer's colour by its alpha in linear light, the shader multiplies the patch weight by the alpha after the 150 m fade and the waterline rule, and divides the colour back out before the mix, inside the same `PATCH_NEAR` branch; the low tier's 128² layers carry the mask as the 2 x 2 average with the colour. The eight patches with their masks take 119.4 KB of the 160 KB imagery budget.

## Deviations from the default stack

None beyond those recorded in [`kid-pilot-sim.md`](kid-pilot-sim.md) (D1 to D8). The project's accepted stack applies: no backend and no protobuf (the only contracts are the in-process types above, in `types/*.d.ts`), JavaScript with JSDoc checked by `tsc` in strict mode instead of `.ts` files, no React or Tailwind, Docker for dev and CI only, Three.js as the one runtime library, ES modules with an import map, Playwright. There is no new runtime input, so D5 (hand-written parsers) gains nothing.

## Rejected alternatives

- **A committed image made by a repo tool** (decision 1): breaks the 400 KB payload budget with the high-tier image alone, adds a second source of truth for the world's shape that can go stale, and puts a binary in review. Reconsidered only if the tablet pass shows the paint itself is too slow even behind the start screen, and then as a worker first.
- **Painting on the GPU at load** (a fragment shader rendering the map into a render target): milliseconds instead of a second, but the layout and colours would live in GLSL, which `node --test` cannot run, so every colour-class and clearance test would need WebGL; and the bytes could differ between GPUs, which breaks the pinned hash and "the same picture on every load".
- **Roads and the river as draped 3D ribbons**: crisper edges up close, but each ribbon lies on the ground and fights it in the depth buffer (the very shimmer the owner wants gone), needs a draping pass over the hills, and spends triangles from the 60,000 budget.
- **More terrain vertices for a finer colour patchwork** (vertex colours at a smaller cell): the triangle budget cannot afford it (halving the cell quadruples 32,768 triangles), and per-vertex colour still cannot draw a road.
- **Clipmaps or virtual texturing for unlimited close-up resolution**: the right tool for a real satellite world, far more code than a 24 km made-up world needs; the detail texture gives the close-up story at a fraction of the cost.
- **Logarithmic or reversed depth** (decision 4): per-fragment depth writes are the worst cost on a tile-based tablet GPU; reversed-Z is not available in Safari's WebGL or in the vendored r170.

## What would change at 10x

- **A world ten times the area (about 76 km square):** one map texture cannot hold it at a useful texel size (2048 would be 37 m per texel); the map becomes a handful of tiles chosen by the camera, painted lazily, and the paint moves to a worker. The layout, the painter and the patch slots keep their contracts.
- **Ten times the landmarks:** the spanning tree and towns still scale (the layout is O(n²) in nodes, trivial at 80); the P1 patch samplers would need a `DataArrayTexture` instead of one sampler per slot.
- **A sailable river (out of scope):** it would change `isWater`, the water plane and the ship tests, and it is a PRD change first.

## Docs and README impact

- **`README.md`** (G6): a short "The world" paragraph: the painted map, roads linking the landmarks, the river (a picture: the ship cannot sail it), towns near the landmarks, and that the map is drawn by the app itself with nothing downloaded.
- **`docs/architecture/kid-pilot-sim.md`** (G6): component 9's "Low-poly flat-shaded terrain mesh built from `heightAt`" becomes "terrain mesh built from `heightAt` through the shared height grid, textured with the painted ground map (see `map-look.md`)"; the quality-tiers line adds the ground map size, the detail texture and the anisotropy; the harbor paragraph's water sentence adds that the water samples the ground map for its shallows; component 5's water bullet keeps "the height below which the terrain mesh already colours sea" reworded to "paints sea"; the Test strategy's view-budget bullet gains the ground budget tests.
- **`docs/product/map-look.md`** is not edited by this design.

## Decided by the owner

All three questions this design raised were answered by the owner on 2027-01-01 (chat), each with the proposed default:

1. **Smooth hills instead of the low-poly facets:** yes, smooth shading (decision 2). The ground's shape and heights are unchanged.
2. **River route:** as proposed in decision 3: from the northern hills east and south to the east coast, crossing the Taipei 101 to Sydney road once. It is only a picture.
3. **The one-time wait when the start screen is skipped** (a shared `?mode=` link paints the map at flight start, estimated 1.5 to 3 s on the tablet): accepted; it is measured in the tablet pass, and painting in a worker is the follow-up if it shows.
