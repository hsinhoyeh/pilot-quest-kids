# Design: cockpit dashboard (radar and dials in the inside view)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Stack:** unchanged from [`kid-pilot-sim.md`](kid-pilot-sim.md), the project's accepted stack: static ES modules on GitHub Pages from `master`, no build step, JavaScript (ES2022) with JSDoc and `.d.ts` contracts checked by `tsc --noEmit` (strict, `checkJs`, two configs: `tsconfig.core.json` without DOM or three, `tsconfig.json` with both), Three.js r170 vendored, `node --test`, Playwright e2e, no runtime network after load.
**PRD:** [`docs/product/cockpit-dashboard.md`](../product/cockpit-dashboard.md) (accepted by the owner 2027-01-01, merged as `9895644`). Its stories 1 to 6 and its Decided table are binding.
**Extends:** [`kid-pilot-sim.md`](kid-pilot-sim.md) (components 1, 9 and the HUD), [`vehicle-models.md`](vehicle-models.md) (every model of a vehicle gets the same panel) and keeps clear of [`map-look.md`](map-look.md) (sprint #231). This doc adds to those designs and replaces no part of them. The sentences that change elsewhere are listed under "Docs and README impact".

## Problem

In the inside view (the plane's cockpit, the ship's bridge) the child sees the window, two bar gauges at the bottom left and the target card's arrow. Nothing says how far the target is, where home is, or which way the vehicle points, and nothing looks like a cockpit. The owner asked for "a radar dashboard on the inside view to guide our direction, heights and something more real". The PRD fixes the shape: one flat panel along the bottom, in the inside view only, with a heading-up radar, a compass and round dials (altimeter and speed for the plane, speed for the ship) in metres and km/h, keeping today's green, yellow and red zones. It must not hide the runway on final or the dock while docking, must not cover the controls, and must cost the 3D scene nothing.

## Requirements the design is held to

| Source | Requirement | Where it lands |
|--------|-------------|----------------|
| Story 1 | Round heading-up radar, vehicle at the centre; the current target highlighted, home and other landmarks plainer; a far target pinned to the rim in its true direction; free fly highlights nothing | Pure `radarContacts` in `js/core/instruments.js`: each mark in the vehicle's frame, scaled to the radar's range, the highlighted mark and the "always" marks clamped to the rim; drawn in SVG by `js/ui/dashboard.js` (decisions 2 and 3) |
| Story 1 | "The radar agrees with the world": a test places the vehicle and a landmark at known spots | `test/instruments.test.js` tables with literal positions and expected radar coordinates, plus agreement with `arrow()` from `js/core/mission.js` |
| Story 2 | A compass with N, E, S, W that moves as I turn, matching the heading at known headings | Pure `compassReading` (heading in degrees, the nearest of 8 points); a compass card that turns by `-heading` |
| Story 3 | Round dials with needle and big number, metres and km/h, today's zones from the same rules | Pure `dialReading` reads the module's own `gauges(state, phase)` (the call the HUD makes today), so the live zone is the same value; the coloured arcs are sampled from the same function (decision 2) |
| Story 4 | One flat panel along the bottom, cockpit view only; other views keep today's gauges; switching shows or hides it at once and nothing else moves | `#dashboard` in `index.html`; `#flight[data-view]` set by `main.js` on every view change; CSS hides `#hud` in the cockpit and `#dashboard` elsewhere (decision 5) |
| Story 4 | Does not hide the runway on final or the dock when docking; controls, target card, view button and co-pilot bubble reachable | A reserved bottom band of at most 25 % of the viewport height (`PANEL_BAND_FRACTION`), placed between the throttle column and the control pad; the in-frame tests prove the runway and the dock project above the band (decision 4) |
| Story 4 | Bilingual labels (EN, zh-TW with zhuyin); accessible name and value for each instrument | Labels through `i18n.set`; `role="meter"` dials with `aria-valuetext`, `role="img"` radar and compass with a spoken summary; updates throttled (decision 6) |
| Story 5 | Bridge: radar with the target dock highlighted, harbor and other docks plainer, the coastline; compass; speed dial; no altimeter; every ship model the same | `SHIP_DASHBOARD` spec on every ship module (`createShip` passes it); coastline from the shoreline `terrain.js` already samples once for `distanceToShore` (decision 3) |
| Story 6 | No triangles added to the 3D scene; 60,000 budget unchanged | Nothing under `js/view/**` changes; the panel is DOM and SVG over the canvas. `test/view-budget.test.js` and `test/view-harbor.test.js` stay unedited and green |
| Story 6 | Redraws only when a reading changes enough to show, tested by counting | Every instrument has a quantised key; the adapter skips an instrument whose key is unchanged and counts the redraws it does (`stats()`, `snapshot().dashboard.redraws`) |
| Later phases | Artificial horizon, vertical speed, throttle indicator, radar zoom, a 3D panel | Seams only, not built: the `DialKind` union and the ordered `dials` list, `rangeM` becoming a list, and `DashboardReadings` being renderer-agnostic (see "Seams for the later phases") |

## Design

### The idea in one paragraph

Each vehicle module declares a `dashboard` spec: the radar range, the marks it shows (landmarks and the home runway for the plane; docks and the harbor for the ship), which mark the mission highlights, and the dials it has. Each frame, in the cockpit view only, the composition root asks a pure function, `createInstruments(spec, module.gauges).read(state, phase, mission, shore)`, for `DashboardReadings`: the heading, the radar contacts in the vehicle's frame (already scaled, rim-clamped and quantised), the coastline segments in range, and the dial readings (value in km/h or metres, needle angle, zone, zone arcs). Every instrument in the readings carries a short integer key. The DOM adapter, `js/ui/dashboard.js`, built once per flight as inline SVG, compares keys and touches only the instruments whose key changed: a `transform` on a needle or a compass card, a text node, a path `d`. The 3D scene is untouched. CSS keeps the panel inside a band of at most 25 % of the screen height, between the throttle column and the control pad, and the camera tests prove the runway on final and the dock on approach project above that band.

```mermaid
flowchart LR
  subgraph Core["Pure (tsconfig.core: no DOM, no three; node --test)"]
    SPEC["vehicles/airplane/dashboard.js<br/>vehicles/ship/dashboard.js<br/>DashboardSpec data + highlight(mission)"]
    INS["core/instruments.js<br/>createInstruments(spec, gauges).read(...)<br/>radarContacts, compassReading, dialReading,<br/>zoneBands, coastInRange, keys"]
    G["vehicles/*/gauges.js<br/>(unchanged zone rules)"]
    T["world/terrain.js<br/>+ shoreSegments() (read-only view)"]
    W["world/landmarks.js, ship-pads.js,<br/>core/mission.js (unchanged)"]
  end
  subgraph Shell["DOM (tsconfig.json)"]
    MAIN["app/main.js<br/>view → #flight[data-view]<br/>draw(): readings only in cockpit"]
    UI["ui/dashboard.js<br/>attachDashboard → render(readings), stats()"]
    HOOK["app/test-hook.js<br/>snapshot().dashboard"]
    CSS["index.html: #dashboard, band CSS"]
  end
  SPEC --> W
  INS --> G
  MAIN --> INS
  MAIN --> UI
  MAIN --> T
  HOOK -.-> MAIN
  UI --> CSS
```

### Decision 1: SVG in the DOM, not a 2D canvas, for the radar and the dials

**Chosen: inline SVG, built once per flight, updated by attribute writes only when an instrument's quantised key changes.**

| | SVG (chosen) | 2D canvas |
|---|---|---|
| Crispness at device pixel ratio 2 to 3 | Vector; the browser rasterises at the real DPR, no code | A backing store sized `cssSize × dpr`, re-sized on rotation and zoom, and every stroke re-drawn after a resize; blurry when forgotten |
| Cost per update on a tablet | Only the changed attributes: one `transform` for the compass card, one per needle, one text node per big number, one path `d` and a handful of `cx/cy` for the radar. The panel is `contain: strict`, so layout and paint stay inside it | Clear and redraw the whole instrument every time anything in it changes, including the static face (rings, ticks, zone arcs, labels), unless a second cached layer is added |
| Redraw throttling | Per instrument and per element: a key per instrument; the static face is never touched again | Per instrument at best; static parts re-drawn or composited from an offscreen canvas |
| Accessibility | The instrument's own element carries `role`, `aria-label`, `aria-value*`; text is real text | A canvas is one opaque image; a parallel hidden DOM is needed for every value anyway |
| Testability in Node | The adapter only creates elements and sets attributes, so the fake-DOM style of `test/copilot-bubble.test.js` works and redraws can be counted | Needs a canvas mock, and a draw call count says little about what is shown |
| Bilingual text | Labels are HTML, so `i18n.set` adds the zhuyin ruby exactly as everywhere else | Text drawn by hand; no ruby |

The canvas only wins with hundreds of moving items. The radar draws at most 9 marks on the plane (8 landmarks and home) and 5 marks plus about 30 to 80 coast segments on the ship; the dials move two to four elements each. The expected steady cost is a few attribute writes per frame while turning and none in straight and level flight at a steady speed. WebGL compositing is the same for both: either is one overlay over the canvas, like the HUD today.

### Decision 2: a pure instruments core, separate from drawing

**Where:** `js/core/instruments.js`, under `tsconfig.core.json` (no DOM, no three), next to `mission.js` and `camera.js`. Vehicle data lives with the vehicle: `js/vehicles/airplane/dashboard.js` and `js/vehicles/ship/dashboard.js` export `AIRPLANE_DASHBOARD` and `SHIP_DASHBOARD`, and each module exposes its spec as `VehicleModule.dashboard` (optional, like `cameraOffsets`; a vehicle without one, the future rocket, keeps today's HUD in every view).

**Contract** (added to `types/contracts.d.ts` in slice D0; the file stays the source of truth):

```ts
// ---- cockpit dashboard (docs/architecture/cockpit-dashboard.md) ----
export type GaugeKind = GaugeReading['kind'];           // 'speed' | 'altitude'
export type DialKind = GaugeKind;                        // later: | 'vs' | 'attitude' | 'throttle'
export type InstrumentKind = 'radar' | 'compass' | DialKind;
export type RadarMarkKind = 'landmark' | 'runway' | 'dock' | 'harbor';

export interface RadarMark {
  readonly id: string;                  // unique in the spec: a LandmarkId, 'home', 'dock:<LandmarkId>', 'harbor'
  readonly kind: RadarMarkKind;
  readonly pos: Vec3;                   // world position (sim axes)
  readonly nameKey: StringKey;          // spoken in the radar's accessible summary
  readonly headingRad?: number;         // runway and dock: drawn as a bar along this heading
  readonly lengthM?: number;            // its length in metres (drawn at least 6 px)
}
export interface DialSpec {
  readonly kind: DialKind;
  readonly unit: 'km/h' | 'm';
  readonly numberStep: number;          // the big number is rounded to this (shown units)
  readonly tickStep: number;            // labelled ticks; the dial's max is the gauge max rounded up to it
}
export interface DashboardSpec {
  readonly rangeM: number;              // the radar's rim, metres (later: a list for zoom)
  readonly ringM: number;               // one inner range ring
  readonly marks: readonly RadarMark[];
  readonly always: readonly string[];   // mark ids pinned to the rim when out of range even if not highlighted (home, harbor)
  readonly coast: boolean;              // draw the shoreline
  readonly dials: readonly DialSpec[];  // left to right after the radar and the compass
  highlight(mission: MissionState | null): string | null;  // the mark id to highlight; null in free fly
}

export interface RadarContact {
  readonly id: string; readonly kind: RadarMarkKind;
  readonly x: number; readonly y: number;  // radar units: rim = 1; x right of the nose, y ahead
  readonly distanceM: number; readonly bearingDeg: number; // bearing relative to the nose, -180..180
  readonly pinned: boolean; readonly highlighted: boolean;
  readonly barDeg?: number; readonly barLen?: number;      // a bar's angle on the radar (heading-up) and length in radar units
}
export interface ZoneBand { readonly from: number; readonly to: number; readonly zone: Zone } // shown units
export interface DialReading {
  readonly kind: DialKind; readonly unit: 'km/h' | 'm';
  readonly value: number;      // shown units, rounded to numberStep
  readonly max: number;        // shown units
  readonly angleDeg: number;   // needle: -135 at 0, +135 at max, quantised to 1°
  readonly zone: Zone;         // the live GaugeReading.zone, unchanged
  readonly bands: readonly ZoneBand[];
}
export interface DashboardReadings {
  readonly headingDeg: number;               // 0..359, integer
  readonly point: 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';
  readonly contacts: readonly RadarContact[];
  readonly coast: readonly number[];         // flat [ax, ay, bx, by, ...] in radar units, quantised
  readonly dials: readonly DialReading[];
  readonly keys: Readonly<Record<InstrumentKind, string>>; // redraw keys, one per instrument present
}

// VehicleModule gains:  readonly dashboard?: DashboardSpec;
```

**Functions** (all pure, deterministic, no allocation beyond the returned readings):

- `createInstruments(spec, gauges) → { read(state, phase, mission, shore): DashboardReadings }`. `gauges` is the module's own `gauges` function. The only state inside is a memo of zone bands per `(phase)`, a cache of a pure function, so `read` is still a function of its arguments.
- `radarContacts(spec, state, highlightId) → RadarContact[]`. For mark position `p` and vehicle `s` (x east, z north, heading clockwise from north): `dx = p.x − s.x`, `dz = p.z − s.z`; `right = dx·cos h − dz·sin h`; `ahead = dx·sin h + dz·cos h`; radar `x = right / rangeM`, `y = ahead / rangeM`. With `r = hypot(x, y)`: `r ≤ 1` is drawn to scale; `r > 1` is drawn at `(x, y)·RIM / r` with `pinned: true` when the mark is the highlighted one or in `always`, and dropped otherwise. `RIM = 0.92`, so a pinned dot sits just inside the bezel. `bearingDeg = atan2(right, ahead)` in degrees, the same formula as `arrow()` in `mission.js`. Coordinates are quantised to 1/128 of the radius.
- `compassReading(state) → { headingDeg, point }`: heading to the nearest whole degree in 0..359; `point` the nearest of 8 (22.5° sectors).
- `dialReading(dial, gauge, bands) → DialReading`: `value = round(gauge.value × k / numberStep) × numberStep` with `k = 3.6` for km/h and 1 for metres; `max = ceil(gauge.max × k / tickStep) × tickStep`; `angleDeg = round(−135 + 270 · clamp(gauge.value × k / max, 0, 1))`; `zone = gauge.zone`.
- `zoneBands(gauges, state, phase, kind, max) → ZoneBand[]`: samples the module's own `gauges` at 200 evenly spaced values from 0 to `max` with a probe state (`{ ...state, speed: v }` for speed, `{ ...state, pos: { ...state.pos, y: h } }` for altitude), reads the zone of that kind, and merges runs into bands. The boundaries are exact to 0.5 % of the dial. No threshold is copied, so a retuned zone rule moves the arc by itself. The arcs depend only on the phase, so they are recomputed about three times per flight.
- `coastInRange(shore, state, rangeM) → number[]`: the shoreline segments whose bounding box meets the radar square, turned into radar units, quantised to 1/128. The circular clip is done by an SVG `clipPath`, not in the core.
- Keys: `radar` = heading degree + every contact's quantised `x,y,highlighted,pinned` + the coast's length and checksum; `compass` = heading degree; each dial = `value|angleDeg|zone|bands`. Keys are short strings of integers.

**Why this shape.** Every number the PRD asks to test (where the landmark is drawn, the compass at known headings, the dial at known readings and zones) is a return value of a pure function, tested in Node with literals and no DOM. The adapter does no maths beyond multiplying radar units by its pixel radius. The dial's zone is literally `GaugeReading.zone`, so the co-pilot's "wait for green" and the dial cannot disagree.

### Decision 3: radar range, scale and what is drawn, per vehicle

| | Plane (`AIRPLANE_DASHBOARD`) | Ship (`SHIP_DASHBOARD`) |
|---|---|---|
| Range (rim) | **8 km**, one ring at 4 km | **1.5 km**, one ring at 750 m |
| Why | Landmarks sit 5.0 to 9.7 km from home and 4.5 to 6.7 km from their nearest neighbour (measured from `LANDMARKS`). At 8 km, from home five of the eight landmarks are on scale and the rest are pinned in their true direction; from any landmark one to four others and usually home are on scale. A plane at 60 to 90 m/s crosses the 4 km ring in about a minute, so the picture moves visibly but calmly | The four docks are 350 to 800 m apart along 1.55 km of coast, the harbor spawn is 150 m off the quay, and a docking approach is a 250 m line. At 1.5 km the whole harbor coast fits, neighbouring docks are 17 to 38 px apart on the tablet's 142 px radar, and the 250 m approach is 12 px. At 16 m/s the ship crosses the ring in under a minute |
| Marks | 8 landmarks (`LANDMARKS`, dots) and `home`, the runway, as a bar 1,200 m long along heading 0 (so the child also sees which way it lies) | 4 docks (`SHIP_PADS`, `dock:<id>`, short bars along the quay at `dockPos`) and `harbor` (the quay, `HARBOR.quay`) |
| Highlighted (`highlight`) | `mission.target` while heading to the landmark; `home` once `mission.heading === 'home'`; null in free fly | `dock:<mission.target>` when the target has a ship pad; null in free sail |
| Always pinned when out of range | `home` | `harbor` |
| Coastline | no (the plane never pays for the shoreline sample) | yes |
| Dials | altimeter (m, number step 10, ticks every 500, max 1,500), speed (km/h, number step 5, ticks every 50: 350 km/h for the 90 m/s models, 400 for the 100 m/s ones) | speed (km/h, number step 1, ticks every 10: 60 km/h for 16 m/s, 70 for the 18 m/s models) |

**Heading-up.** The vehicle glyph is fixed at the centre pointing up; the contacts are computed in the vehicle's frame, so the picture turns as the vehicle turns. Bars (`runway`, `dock`) get `barDeg = markHeading − vehicleHeading`. No north marker on the radar: the compass next to it carries north.

**Highlighted target and the arrow.** The radar highlights the mission's place (the landmark, the runway, the dock) as the PRD says; the target card's arrow keeps leading to the approach corridor or the dock's approach start (#60, #70), and the co-pilot keeps its prompts. The two agree on the landmark leg exactly; on the home leg the arrow may point at the corridor's far end while the runway bar is highlighted, which shows the child both where home is and which way to go. The assumption "the card and its arrow stay" stands (PRD).

**Coastline, cheaply.** `terrain.js` already samples the shoreline once, by marching squares on a 50 m grid of the coastal band, for `distanceToShore` (a `Float64Array` of segments, warmed at ship spawn by `warmShore()`). Slice D0 adds one export, `shoreSegments(): Float64Array`, returning that same array (sampling it on first use, like `distanceToShore`). No new sampling and no new `isWater` calls: the ship has already paid for it at spawn, outside the frame loop. Per radar update, `coastInRange` scans the segments (about 1,700 over the whole coast, an estimate; D0 pins the real count in a test) with a bounding-box test and keeps the 30 to 80 near the harbor; that is well under 0.1 ms. Only when the radar key changes does the adapter rebuild one path `d` attribute.

### Decision 4: layout, sizes and the reserved bottom band

Today's bottom of the flight screen: the HUD gauges at the bottom left, the co-pilot bubble at the bottom centre, the 3 × 72 px control pad at the bottom right (228 px square, 16 px in), the 80 px throttle column on the left from 96 px below the top to 72 px above the bottom. The panel fits in the gap between the throttle column and the pad, so no control moves and none is covered.

- **Band.** `--panel-band: min(25vh, 184px)` (`PANEL_BAND_FRACTION = 0.25`, exported from `instruments.js` for the tests). The panel is `position: fixed; bottom: 8px; height: calc(var(--panel-band) - 8px); left: 108px; right: 256px;` with its instruments centred in a row. It can never be taller than 25 % of the viewport, by construction of the CSS.
- **Instrument size.** Square instruments of side `S = panel height − 12 px padding − 22 px label`; labels are hidden visually below 480 px of viewport height (phones in landscape), keeping their accessible names, and `S` grows by the label's height there.

| Screen (CSS px) | Band | Panel height | S | Row width needed (plane, 4 instruments) | Space between throttle and pad |
|---|---|---|---|---|---|
| Tablet landscape 1024 × 768 (e2e `tablet`) | 184 (24.0 %) | 176 | 142 | 604 | 660 |
| iPad 9th gen landscape 1080 × 810 | 184 (22.7 %) | 176 | 142 | 604 | 716 |
| Desktop 1280 × 720 (e2e `desktop`) | 180 (25 %) | 172 | 138 | 588 | 916 |
| Phone landscape 844 × 390 | 97 (25 %) | 89 | 77 | 338 | 480 |
| Phone portrait 390 × 844 | see below | | | | |

- **Portrait phones.** The gap between the throttle and the pad is 26 px, so in portrait (`(orientation: portrait)`) the panel moves up to sit just above the pad (`bottom: 252px`) and its instruments shrink to fit the width (about 60 px each, without printed labels below 600 px of width, where they would be cut off). The in-frame promise is made and tested for landscape screens only, as the views already are ("made for a landscape screen", `kid-pilot-sim.md` component 9).
- **HUD gauges.** Hidden in the cockpit view (`#flight[data-view="cockpit"] #hud { display: none }`), shown unchanged in every other view. The dials replace them there, with the same zones.
- **Target card, view button, sun button, toggles.** All at the top; untouched.
- **Co-pilot bubble.** Today it sits at the bottom centre, where the panel goes. To keep "nothing else on screen moves" when switching views, its position is fixed once for every view: `bottom: calc(var(--panel-band) + 8px)`, just above the band. This is the one visible change outside the cockpit view (see the owner question).
- **What the camera tests know.** The band is a fraction of the viewport height, and the camera's vertical field of view is fixed at 60° (`js/view/scene.js`), so the band's top edge is the same angle below the view axis on every screen: `atan(0.5 · tan 30°) = 16.1°`. A point is above the band when its normalised device `y > −1 + 2 · 0.25 = −0.5`. This is aspect-independent, so one Node test covers all landscape sizes for the vertical check; the horizontal check (`|x| ≤ 1`) runs at the three aspects in the table (4:3, 16:9, 844:390).
- **Measured margin.** A scratch run of the golden landing pilot (`test/support/golden-pilot.js`, seeds 1 to 3, every airplane model, from the approach spawn until 300 m before the aim point) puts the aim point at most 3.6° below the cockpit axis and the runway's far end at most 2.4° below it (pitch −4.7° to 0°), far above the 16.1° band edge. For the ship, the dock point at the water sits above the band edge while the bridge eye is at least `eye height / tan 15°` from it: 69 m for the cruise ship, 62 m for the ferry, 77 m for the container ship (its bridge is aft, 22 m behind the centre), 34 m for the tug and 37 m for the tall ship; inside that distance the ship's own bow already hides most of the water ahead. So the promise is: **the dock stays above the panel from the start of its 250 m approach until the ship's centre is 100 m from it**, and **the runway's aim point and far end stay above the panel on the glide path from the corridor's far end (6 km) to 300 m before the aim point**.

### Decision 5: how the app knows it is in the inside view

The view already lives in the composition root (`let view` in `startFlight`, changed only by `cycleView`). The design adds:

- `main.js` sets `#flight[data-view]` to the view at flight start and in `cycleView`. CSS alone shows and hides the panel and the HUD, so the switch is one attribute write in the same task as the tap or the `V` key, and nothing else reflows (the panel is `position: fixed` and `contain: strict`).
- `draw()` computes readings and calls `dashboard.render(readings)` only when `view === 'cockpit'` and the module has a `dashboard` spec. `renderHud` keeps running in every view: CSS hides the HUD in the cockpit, and the existing e2e specs read its zones there (#245; an unchanged HUD costs no DOM work). In `cycleView`, when the new view is the cockpit, the panel is rendered once synchronously before the attribute flips, so it never shows a stale picture for a frame.
- "Inside view" is the `'cockpit'` camera view for both vehicles: for the ship it is the bridge eye (`SHIP_CAMERA.cockpit`). The ship starts in chase (#108), so the child sees the panel after tapping the view button to "Inside".
- The test hook's `snapshot()` gains `dashboard: { shown: boolean; redraws: Readonly<Partial<Record<InstrumentKind, number>>>; readings: DashboardReadings | null }`.

### Decision 6: i18n and accessibility

- **Strings** (new keys in `strings.js`, `EN` and `ZH_TW`, parity checked by `tsc`): `dash_panel` (Instruments / 儀表), `dash_radar` (Radar / 雷達), `dash_compass` (Compass / 指南針), `dash_speed` (Speed / 速度), `dash_altitude` (Height / 高度), `unit_kmh` (km/h / 公里/小時), `unit_m` (m / 公尺), the 8 points (`dir_n` … `dir_nw`: N, NE … / 北, 東北 …), the 8 relative directions for the radar summary (`rel_ahead`, `rel_aheadRight`, `rel_right`, `rel_behindRight`, `rel_behind`, `rel_behindLeft`, `rel_left`, `rel_aheadLeft`: 前方, 右前方 …), and the templates `dash_radar_value` ("{name}, {km} km, {dir}"), `dash_radar_free` ("Landmarks around you"), `dash_dial_value` ("{value} {unit}, {zone}"), `zone_green`, `zone_yellow`, `zone_red`. Every new Han character gets its zhuyin in `zhuyin.js` (`test/i18n.test.js` checks coverage).
- **Zhuyin.** Each instrument's name label under it is HTML set by `i18n.set`, so it gets ruby in zh-TW like every other label. Glyphs inside the SVG faces are numbers and the compass card's four cardinal characters (N E S W, or 北 東 南 西); they carry no ruby, because at 10 to 14 px a ruby column cannot be read and would clutter the card. The compass's big readout of the nearest point (for example 東北) is an HTML element over the card and does get ruby.
- **Roles and values.** `#dashboard` is `role="group"` with `aria-label` `dash_panel`. Each dial is `role="meter"` with `aria-label` (Speed / Height), `aria-valuemin="0"`, `aria-valuemax` the dial max, `aria-valuenow` the shown number and `aria-valuetext` from `dash_dial_value` (for example "120 km/h, green"), the same pattern as the HUD meters. The compass is `role="img"` with `aria-label` "Compass: north-east, 45°". The radar is `role="img"` with `aria-label` from `dash_radar_value` for the highlighted contact (name, whole kilometres, relative direction), or `dash_radar_free` in free fly.
- **Throttling the spoken values.** No `aria-live` on the panel: the co-pilot bubble stays the one live region, so a screen reader is not flooded. The accessible values change only when the shown value changes (the big number, the 8-point heading, the whole kilometre and the 8-way direction of the target), which is much coarser than the visual keys.

### Components

1. **Contract and specs** (`types/contracts.d.ts`; `js/vehicles/airplane/dashboard.js`, `js/vehicles/ship/dashboard.js`; one field in `js/vehicles/airplane/index.js` and `js/vehicles/ship/index.js`, so every model of the vehicle gets the same spec; `shoreSegments()` in `js/world/terrain.js`). Data, plus the two `highlight` functions.
2. **Instruments core** (`js/core/instruments.js`). Decision 2. Pure, core tsconfig.
3. **Panel adapter** (`js/ui/dashboard.js`). `attachDashboard(root, spec, i18n) → { render(readings): void; stats(): Readonly<Partial<Record<InstrumentKind, number>>> }`. Builds the SVG for the radar (bezel, ring, clip path, coast path, contact group, vehicle glyph), the compass card, and one dial per `DialSpec` (face, ticks and labels, zone arcs, needle, hub, big number), plus the HTML labels. `render` compares each instrument's key with the last drawn one, updates only what changed, and counts each instrument it redraws. It never reads layout (no `getBoundingClientRect`), so it never forces a reflow. It imports no three.
4. **Shell wiring** (`js/app/main.js`, `index.html`, `js/app/test-hook.js`). `#dashboard` element and its CSS (band, placement, portrait rule, label hiding, the bubble's bottom, hiding `#hud` in the cockpit); `data-view`; the readings in `draw()`; `snapshot().dashboard`.

### Data flow

Flight start → `main.js` reads `module.dashboard`; if present, `attachDashboard(#dashboard, spec, i18n)` and `createInstruments(spec, module.gauges)`; for a spec with `coast`, `shore = shoreSegments()` (already sampled by the ship's spawn). Each `draw()`: if `view === 'cockpit'`, `readings = instruments.read(state, phase, mission, shore)` → `dashboard.render(readings)` (which touches only changed instruments); else `renderHud(...)` as today. Readings use the same `state` the HUD and the target card use (the latest fixed step, not the interpolated camera state), so the panel, the card's arrow and the co-pilot agree on every frame. **Failure paths:** the core has no I/O; a vehicle without a spec keeps today's HUD in the cockpit; an unknown highlight id highlights nothing (tested); a `NaN` state cannot reach the panel because the flight core's fuzz tests already keep state finite, and the core clamps needle angles and rim distances anyway.

### Seams for the later phases (not built)

- **More dials** (artificial horizon, vertical speed, throttle position): a new member of `DialKind`, a reader for it in `instruments.js` (attitude reads `pitch`/`bank`, vertical speed reads `PlaneState.vs`, throttle reads `throttle`), an entry in the spec's `dials`, and a face in the adapter. The layout grows by one square; the band table above shows a fifth 142 px instrument still fits between the throttle and the pad on the tablet (754 px needed, 660 available at 1024 px; at `S` = 120 px five fit in 644 px, so a fifth dial comes with a size rule).
- **Radar zoom**: `rangeM` becomes `ranges: readonly number[]` with the first the default, and `read` takes the chosen index. Nothing else in the contact maths changes.
- **A 3D panel**: `DashboardReadings` is renderer-agnostic; a three.js panel would be a second adapter consuming the same readings (and would then count against the triangle budget).

## Language choices

| Component | Language | Why this one | Type gate in CI |
|-----------|----------|--------------|-----------------|
| Contract types (`types/contracts.d.ts`) | TypeScript declarations | The project's single source of truth for seams | `tsc -p tsconfig.core.json` and `tsc -p tsconfig.json` |
| Instruments core, dashboard specs, `shoreSegments` | JavaScript ES2022 + JSDoc | Pure core, loaded unchanged by the browser and `node --test` (no build, Q4) | `tsc -p tsconfig.core.json` (strict, `checkJs`, no DOM lib, no three) |
| Panel adapter, shell wiring, CSS | JavaScript ES2022 + JSDoc; CSS in `index.html` | DOM adapter, same rules as `js/ui/**` | `tsc -p tsconfig.json` |
| Tests and e2e | JavaScript ESM on Node 22 | Same toolchain as the code under test | `tsc -p tsconfig.json` |

No new language, library or runtime input.

## Contracts

| Boundary | Contract | Runtime check |
|----------|----------|---------------|
| Vehicle and dashboard | `VehicleModule.dashboard?: DashboardSpec` | compile time, plus the conformance test over every registry entry and model: mark ids unique, `always` and every possible `highlight` result name a mark, `rangeM > ringM > 0`, every dial kind is a kind the module's `gauges` returns, and the plane's spec has the altimeter while the ship's does not |
| Core and panel adapter | `DashboardReadings` | compile time; the adapter never writes back |
| World and radar | `shoreSegments(): Float64Array` (read-only by convention; the adapter never sees it, only `coastInRange` does) | a test that it is the same segments `distanceToShore` uses (same length and checksum) and that calling it after `warmShore()` samples nothing again (`shoreSampleCount()` stays 1) |
| App and test hook | `TestSnapshot.dashboard` | compile time (the e2e is type-checked) |

## Test strategy

Every new test is written red first (the PR shows it failing against the stub, or against a one-line perturbation for a guard that is green from the start). Oracles never come from the code under test: expected positions, headings and zones are literals worked out by hand or taken from the fixed zone tables.

### 1. Instruments core (`test/instruments.test.js`, pure, table-driven)

- `radar: a landmark at a known spot is drawn where it should be`: a fixed spec with range 8,000 m. Rows (vehicle at (0, 0), heading, mark) → expected `(x, y)` to 1/128 and `pinned`: heading 0 and a mark at (0, 4000) → (0, 0.5); heading 0 and (4000, 0) → (0.5, 0); heading 90° and (4000, 0) → (0, 0.5) (dead ahead); heading 180° and (0, 4000) → (0, −0.5) (behind); heading 45° and (2828.4, 2828.4) → (0, 0.5); vehicle at (3000, 4000) (Taipei 101) and home → 5 km at the true bearing.
- `radar: a target out of range is pinned to the rim in its true direction`: the highlighted mark at 20 km at bearings 0, 90, −135 → `r = 0.92` and `atan2(x, y)` equal to the bearing within 1/128; a non-highlighted, non-`always` mark out of range is absent; `home` out of range is pinned.
- `radar agrees with the target card's arrow`: 300 seeded vehicle poses; the highlighted contact's `bearingDeg` equals `arrow(state, pos)` from `mission.js` within 0.5°.
- `radar: free fly highlights nothing`; `the plane highlights the landmark, then home`; `the ship highlights the target's dock; an inland target highlights nothing`; `an unknown highlight id highlights nothing`.
- `radar: bars turn with the heading`: the runway's `barDeg` at headings 0, 90, 180, 270.
- `coast: a straight test shore at x = −500 m with the vehicle heading north is a vertical line at x = −500/rangeM`; segments beyond the radar square are dropped; `shoreSegments()` returns the shared sample.
- `compass at known headings`: 0 → 0 'n'; 44.6° → 45 'ne'; 90 → 'e'; 181 → 's'; 359.6 → 0 'n'; −90 (wrapped) → 270 'w'.
- `dial values and zones at known readings` (real modules, literal thresholds): plane on takeoff at 0, 19.9, 20, 39.9, 40 m/s → zones red, red, yellow, yellow, green (20 = half of the 40 m/s rotate speed), shown 0, 70, 70, 145, 145 km/h; landing at 50 and 55.1 m/s → green, red; altitude 1,299, 1,300, 1,450 m → green, yellow, red; ship leaving the harbor at 8 and 12.1 m/s → green, red; docking at 3 and 5.1 m/s → green, red. Each row also asserts `zone === gauges(...)[i].zone`.
- `dial needle`: 0 → −135°, max → +135°, half → 0°, above max clamped.
- `zone bands agree with the zone rules`: for every model and phase, 500 seeded values: the band containing the value has the zone `gauges` returns, except within 0.5 % of a boundary.
- `keys: an unchanged state gives identical keys; a change below the quantum gives identical keys; a change of one quantum changes exactly that instrument's key`.
- `read is pure`: frozen inputs, same output twice.

### 2. Panel adapter (`test/dashboard-ui.test.js`, fake DOM in the style of `test/copilot-bubble.test.js`, real i18n)

- `builds one radar, one compass and the spec's dials, in order` (plane: 4 instruments; ship: 3, no altimeter).
- `redraw counting: the same readings twice redraw nothing; a compass-only change redraws only the compass`; `the static faces are built once per flight`.
- `labels go through i18n: zh-TW labels carry zhuyin ruby`; `every dial has role meter with valuemin, valuemax, valuenow and valuetext; the radar and compass have role img and a label`.
- `the adapter imports no three and no core file beyond types` (import scan).

### 3. Contracts and budgets (`test/contracts.test.js`, existing files unedited)

- The conformance rows of the Contracts table, over every registry entry and every model.
- `test/view-budget.test.js` and `test/view-harbor.test.js` unedited and green: the 60,000-triangle budget is untouched because no `js/view/**` file changes. A new guard in `test/contracts.test.js`: no file under `js/view/` imports `instruments.js` or `dashboard.js`.

### 4. Panel band in frame (`test/cockpit-band.test.js`, Node, real vendored three for the projection, like `test/camera-pose.test.js`)

- `the runway stays above the panel on final`: for every airplane model, the golden landing pilot's states (seeds 1 to 3) from the approach spawn to 300 m before the aim point, plus a synthetic envelope (on the glide path every 100 m from 6,000 to 300 m, lateral 0 and ±50 m, heading error ±10°, pitch −6° to +4°, bank ±10°): the aim point and the runway's far end, projected with a real `PerspectiveCamera(60, aspect)` at the cockpit pose, have NDC `y > −0.5` (the 25 % band read from a literal in the test, not from the implementation) and `|x| ≤ 1` at aspects 4:3, 16:9 and 844:390.
- `the dock stays above the panel on its approach`: for every ship model, the scripted ship child's docking runs at all four pads (seeds 1 to 3) plus the approach lines (both ends of the quay), while the ship's centre is between 250 m and 100 m from the dock: the dock point projects with NDC `y > −0.5` on every one of these states, and with `|x| ≤ 1` on the approach lines and on the docking-run states where the ship has turned towards the dock (heading within 45° of the approach). While it is still turning the dock may be off one side of the screen; every run must have states within the 45°.
- `the CSS band is 25vh`: reads `index.html` and checks the `--panel-band` expression (a string guard, so CSS and tests cannot drift silently).

### 5. E2E (`e2e/dashboard.spec.js`, Playwright, screenshots at every step, projects `tablet` and `desktop`; low tier only, as only `ground.spec.js` may ask for the high one (`map-look.md` §6, #267) and the panel is DOM, the same in both)

- `plane cockpit: the panel shows with radar, compass, altimeter and speed; the HUD bars are hidden; switching to chase hides the panel and shows the HUD; no other element moves` (bounding boxes of the target card, view button, sun button, co-pilot bubble and every control equal before and after each switch).
- `ship bridge: switch to Inside, the panel shows radar, compass and speed, no altimeter; every ship model the same` (the five ship models via `?model=`).
- `the radar agrees with the flight`: on a mission, `snapshot().dashboard.readings` has the target highlighted, and its bearing agrees with the target card arrow's rotation within the card's 2° step; after the fly-by, `home` is highlighted.
- `the dials read the flight`: the speed dial's `aria-valuenow` equals `round(speed × 3.6 / 5) × 5` and its `aria-valuetext` names the same zone as the HUD rules at that moment (red standing, green at rotate speed).
- `no redraw for an unchanged state`: `advance(0)` twice leaves `snapshot().dashboard.redraws` unchanged.
- `the panel fits`: the panel's top is at or below 75 % of the viewport height, and its box overlaps no control, the target card, the view button, the sun button or the co-pilot bubble; repeated in a phone landscape viewport (844 × 390) and a screenshot in portrait (390 × 844), which is not asserted in frame.
- `on final the runway is above the panel in the real browser`: the golden pilot flies to 1 km before the aim point in the cockpit; the aim point projected with `snapshot().rendered` is above the panel's top edge in pixels.
- `zh-TW labels with zhuyin`, `no console error`, `no request to another origin`.

### Mocked vs real

As in `kid-pilot-sim.md`: the core, the specs, the zone rules, the world and the shoreline are real in Node; three is real in Node for the projection test; the DOM is a fake in the adapter test and real in e2e; the clock is the manual test clock. "Guides me", "feels real" and "the tier the tablet picks is not lower" are not testable in CI and go to the owner's tablet pass.

## Delivery slices

Each slice is one issue and one green PR. "Blocked by" lists only real edges. **#231 overlap** names the files a slice shares with the in-flight map-look sprint (#231: G0 #232 / PR #239, G1 #233, G6 #238), so the PM can order them; no slice touches `js/view/**`.

| # | Slice | Stories | Size | Model | Tablet check | Blocked by | #231 overlap | Acceptance criterion |
|---|-------|---------|------|-------|--------------|------------|--------------|----------------------|
| D0 | **Dashboard contract** *(contract first)*: the types in `contracts.d.ts` and `VehicleModule.dashboard`; `AIRPLANE_DASHBOARD` and `SHIP_DASHBOARD` (real data and `highlight`) wired into both module factories; `shoreSegments()` in `terrain.js`; `instruments.js` with the final signatures returning neutral readings (heading 0, no contacts, needles at 0, green, fixed keys) and `PANEL_BAND_FRACTION`; the new strings with zhuyin; `TestSnapshot.dashboard` declared (null until D2); the conformance tests | 1–5 | S | opus (the contract every other slice builds on) | no | none | **yes**: `types/contracts.d.ts` and `js/app/test-hook.js` (G0 #232 adds the ground types, `TestSnapshot.ground` and `readPixels`). Additive on both sides; land after #232 or rebase | CI green; conformance, `shoreSegments` and i18n coverage tests pass; no visible change |
| D1 | **Instruments core**: radar contacts with rim pinning, coast clipping, compass, dial readings, zone bands, keys; all of test §1 | 1, 2, 3, 5, 6 | M | sonnet | no | D0 | no | §1 green with literal oracles |
| D2 | **Panel walking skeleton**: `js/ui/dashboard.js` (SVG build once, keyed updates, redraw counts, a11y), `#dashboard` and the band CSS in `index.html` (placement, portrait rule, label hiding, the bubble's new bottom, `#hud` hidden in the cockpit), `data-view` and the readings in `main.js`, `snapshot().dashboard`; test §2 and the first e2e cases (show/hide, nothing moves, the panel fits, both vehicles, both tiers). Built against D0's stub readings, so it does not wait for D1 | 4, 5, 6 | L | opus (layout on every screen, accessibility) | **yes**: the look on the tablet, "feels like a real cockpit / bridge", nothing covered, the tier the tablet picks is not lower than before | D0 | **yes**: `js/app/main.js` (G1 #233 adds one `warmGround` call) and `js/app/test-hook.js` (G1 fills `snapshot().ground` and `readPixels`). Different lines; land after #233 or rebase | §2 green; the D2 e2e cases green in both projects and tiers with screenshots; existing specs unedited and green |
| D3 | **Panel band in frame**: `test/cockpit-band.test.js` (§4): the runway on final and the dock on approach above the 25 % band, every model, three aspects; the CSS string guard | 4 | S | sonnet | no | D0 | no | §4 green; if a model fails, the fix (camera eye or band) is in this PR and named |
| D4 | **Dashboard e2e and docs fan-in**: the rest of `e2e/dashboard.spec.js` (radar agrees with the flight, dials read the flight, no redraw for an unchanged state, the runway above the panel on final in the browser, phone landscape and portrait, zh-TW); README "In the cockpit" paragraph; the `kid-pilot-sim.md` sentences below | 1–6 | M | sonnet | **yes**: the batched tablet pass: "the radar shows me where to go and where home is" (plane and ship), "feels real" | D1, D2 | **yes**: `README.md` and `docs/architecture/kid-pilot-sim.md` (G6 #238 edits both). Different paragraphs; land after #238 or rebase | the whole spec green in both projects and tiers; README and design doc match the shipped behaviour |

**Parallelism.** D0 first (a few hours). Then D1, D2 and D3 run in parallel: D1 fills the stubbed core, D2 draws whatever the core returns, D3 needs only the band constant and the camera. D4 fans in.

**Critical path: `D0 → D2 → D4`** (and the equally long `D0 → D1 → D4`): three links. Each edge is real:
- **D0 → D1, D2, D3:** the types, the specs and the band constant are what the core, the adapter and the band test are written and type-checked against; without them each would invent its own shapes.
- **D2 → D4:** the e2e drives the real panel in the page.
- **D1 → D4:** "the radar agrees with the flight" and "the dials read the flight" need the real readings, not the stub.

**Ordering against #231.** D1 and D3 can run any time after D0. If both sprints run at once, the least churn is: D0 after #232 (G0) merges, D2 after #233 (G1) merges, D4 after #238 (G6) merges. Each overlap is additive on different lines, so a rebase is also cheap; none is a design conflict.

**Tablet rows** (on the next release's verification ticket, checked in one pass once D2 and D4 are released): D2 (look, "feels real", nothing covered, tier not lower), D4 ("guides me" on the plane and the ship). D0, D1 and D3 are proven in CI.

## Deviations from the default stack

None beyond those recorded in [`kid-pilot-sim.md`](kid-pilot-sim.md) (D1 to D8), which is the project's accepted stack: no backend and no protobuf (the only contracts are in-process types in `types/contracts.d.ts`), JavaScript with JSDoc checked by `tsc` in strict mode instead of `.ts` files, no React or Tailwind (vanilla DOM and SVG, CSS in `index.html`), Docker for dev and CI only, Three.js as the one runtime library (not used by this feature), ES modules with an import map, Playwright. No new runtime input, so D5 (hand-written parsers) gains nothing.

## Rejected alternatives

- **A 2D canvas for the radar and dials** (decision 1): needs its own device-pixel-ratio backing store and resize handling to stay crisp, repaints whole instruments on any change, is opaque to assistive tech (a parallel DOM would be needed for the accessible values anyway), cannot use the zhuyin ruby, and is harder to test in Node. It only pays off with hundreds of moving items; the radar has at most a few dozen.
- **Drawing the panel in the 3D scene** (an orthographic HUD scene in three, or the P2 modelled panel now): adds triangles and draw calls to the 60,000 budget the PRD freezes, puts the work in `js/view/**` where sprint #231 is changing the ground rendering, and makes bilingual text with zhuyin far harder. It stays the P2 3D panel, as a second adapter over the same readings.
- **CSS-only dials** (conic gradients and rotated `div`s): crisp and cheap for the dials, but the radar needs vector paths (the coastline, bars), so it would be two drawing technologies instead of one.
- **Rebuilding each instrument's markup on change** (`innerHTML` or `replaceChildren`, as `hud.js` does for two small bars): fine for two bars, but for four SVG instruments at up to 60 changes a second while turning it churns elements and garbage; attribute writes on elements built once cost a fraction of it.
- **The instruments maths inside `js/ui/dashboard.js`**: not under the core's no-DOM type gate, and every radar or dial test would need a DOM.
- **Copying the zone thresholds into the dial** (hard-coded arcs): two sources for one rule; a retuned threshold would leave the arc wrong while the co-pilot's "green" moved. Sampling the module's own `gauges` keeps one source.
- **An auto-scaling radar** (range chosen to fit the target): the picture's scale would change under the child's eyes, so "closer" would not look closer. A fixed range per vehicle with rim pinning, and a zoom button later, is easier to read.
- **A new coastline sample from `isWater` for the radar**: the shoreline is already sampled once for `distanceToShore`; a second grid would cost another cold sample and could disagree with the shore the ship bumps into.

## What would change at 10x

- **Ten times the landmarks:** the radar would crowd at 8 km; the zoom seam (a list of ranges) and drawing only the nearest few non-highlighted marks would be the answer. The contact maths is linear in marks and stays trivial.
- **Ten times the coastline** (a bigger world): the per-update scan of every segment would be replaced by a coarse grid index of segments built once; `coastInRange` keeps its signature.
- **More instruments:** the panel becomes two rows or a second page on phones; the readings contract does not change.

## Docs and README impact

- **`README.md`** (D4): a short "In the cockpit" paragraph: in the Inside view the panel shows the radar (where the target and home are), the compass and the dials (height in metres, speed in km/h, with the green/yellow/red zones), on the plane and the ship.
- **`docs/architecture/kid-pilot-sim.md`** (D4): component 9's UI bullet adds "in the cockpit view, the instrument panel (radar, compass, dials) replaces the HUD bars; see `cockpit-dashboard.md`"; component 1's contract excerpt notes `VehicleModule.dashboard`; the Test strategy's view and shell bullet adds `e2e/dashboard.spec.js` and `test/cockpit-band.test.js`.
- **`docs/product/cockpit-dashboard.md`** is not edited by this design.

## Decided by the owner

1. **The co-pilot bubble moves up, in every view, to sit just above the panel's band** (about 100 to 180 px higher than today), so nothing jumps when switching views: answered yes by the owner on 2027-01-01 (chat).
2. **Order:** the dashboard sprint runs after the painted-ground sprint (#231): D0 lands after #232, D2 after #233 and D4 after #238, the slices that touch the same files (owner, 2027-01-01, chat).
