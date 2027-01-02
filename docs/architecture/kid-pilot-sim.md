# Design: Pilot Quest Kids 小小飛行員 (kid pilot simulator)

**Date:** 2026-12-27
**Status:** proposed
**Stack:** static ES modules on GitHub Pages, no build step. JavaScript (ES2022) typed with JSDoc and `.d.ts` contracts, checked by TypeScript 5.x `tsc --noEmit` in strict `checkJs` mode. Three.js (one pinned, vendored release) for 3D, plain CSS, Node 22 LTS `node --test`, Playwright for e2e. Docker for dev and CI only.
**PRD:** [`docs/product/kid-pilot-sim.md`](../product/kid-pilot-sim.md). Stories S1–S7, the Decided table and the Open questions are binding.
**Sibling reference:** `cube-quest-kids`: static, no build, `i18n.js` + `zhuyin.js`, `node --test`, deployed to Pages from `master`.

## Problem

Kids aged 6–9 want to fly a plane themselves: take off, see the world and the sun out of the window, find a famous place, and land. Real simulators are too complex and too easy to crash. The PRD fixes the product shape: one airplane (with the vehicle pluggable), arcade handling with a co-pilot, a stylized 3D world with 6–8 landmarks and a moving sun, zh-TW (with zhuyin) and English, and stamps kept in `localStorage`. It all runs as a static site with no network after first load. The design has to hit 30 fps on a 3-year-old tablet, keep the flight model testable without a browser, and leave room for ship and rocket as their own modules later.

## Requirements the design is held to

| Source | Requirement | Where it lands |
|--------|-------------|----------------|
| Q4, S1, S4 | Static, no build step, no accounts, no tracking, no network after first load, no API keys | Pages serves the source files as they are. Every asset loads at start. Persistence uses `localStorage` only |
| Q4 | Three.js vendored locally, the **only** runtime library | `vendor/three/`, imported only from `js/view/**` |
| Q1 | Vehicle is a pluggable module | `VehicleModule` contract plus a registry. Airplane is the only module that can spawn |
| Q2, S2, S3, S6 | Arcade model with assist, no stall or spin, releasing controls levels the plane, "bump, try again" instead of game over | Pure `airplane.step`, which emits `bump` events. The app answers a bump with `resetAfterBump` |
| S3, S5, S6 | Step-by-step co-pilot that repeats with a hint and never fails | A generic co-pilot state machine running a script that each vehicle supplies |
| S4 | Sky, terrain, clouds, sun with a day cycle and presets, 6–8 landmarks | `world/` (pure: terrain heights, landmark data, sun math) plus `view/` (Three.js meshes) |
| S7 | Passport stamps that a child can never lose; zh-TW with zhuyin plus English | `save.js` (parse, merge only, back up before overwrite); i18n ported from the sibling |
| Metric | ≥ 30 fps sustained on a mid-range tablet | Spike first (Slice 0), triangle budgets tested in CI, automatic quality tier |

## Design

A modular monolith in the browser with three rings. The **pure core** has no DOM, no Three.js, no clock and no randomness without a seed. Around it sit the **adapters**: input, view, storage and DOM UI. The **composition root** owns the loop and wires everything together. Everything in the core runs under `node --test` unchanged.

```mermaid
flowchart TB
  subgraph Shell["App shell (DOM, composition root)"]
    MAIN["app/main.js<br/>loop + fixed-step accumulator"]
    UI["ui/ screens, HUD, passport, co-pilot bubble"]
    HOOK["app/test-hook.js<br/>(?test=1 only)"]
  end

  subgraph Adapters["Adapters (side effects at the edge)"]
    IN["input/ keyboard.js, touch.js"]
    VIEW["view/ Three.js scene, sky, terrain mesh,<br/>landmark models, aircraft mesh, quality tier"]
    STORE["app/storage.js<br/>localStorage port"]
    I18N["i18n/ i18n.js (DOM binding)"]
  end

  subgraph Core["Pure core (no DOM, no three; node --test)"]
    CONTRACTS["types/contracts.d.ts"]
    REG["vehicles/registry.js"]
    AIR["vehicles/airplane/<br/>dynamics + guidance script + gauges"]
    COP["core/copilot.js<br/>guidance state machine"]
    MIS["core/mission.js<br/>target, arrow, fly-by, stamp award"]
    WORLD["world/ terrain.js, landmarks.js, sun.js"]
    STEP["core/clock.js<br/>accumulate, lerpState"]
    SAVE["core/save.js<br/>parseSave, addStamp"]
    MAP["core/input-map.js<br/>keys/buttons to ControlInput"]
    STR["i18n/strings.js, zhuyin.js"]
  end

  VENDOR[("vendor/three<br/>three.module.min.js")]

  MAIN --> IN --> MAP
  MAIN --> STEP
  MAIN --> REG --> AIR
  AIR --> WORLD
  MAIN --> COP --> AIR
  MAIN --> MIS --> WORLD
  MAIN --> SAVE
  MAIN --> STORE
  MAIN --> VIEW --> VENDOR
  VIEW --> WORLD
  MAIN --> UI --> I18N --> STR
  HOOK -.-> MAIN
  CONTRACTS -. types .- Core
```

### Components

There are nine components. They are listed in dependency order.

1. **Contracts** (`types/contracts.d.ts`). These are TypeScript interfaces and string-literal unions for every seam: `VehicleModule`, `ControlInput`, `SimEvent`, `WorldQuery`, `GuidanceScript`, `MissionState`, `SaveV1`, `StringKey`, `FrameModel` and `View`. The browser never loads this file. It exists only for `tsc`, so it costs nothing at runtime and needs no build.
2. **Flight core + vehicles** (`js/vehicles/registry.js`, `js/vehicles/airplane/{dynamics,guidance,gauges,index}.js`, `js/core/clock.js`).
   - Arcade dynamics run on a fixed timestep (`DT = 1/60 s`).
   - `step(state, input, ctx) → { state, events }` is pure and never mutates its arguments. It is deterministic bit for bit (no `Math.random`, no `Date`).
   - **Model** (provisional numbers, all in one `TUNING` table and tuned in playtest):
     - Speed moves toward `throttle × vMax`, minus drag, minus `g·sin(pitch)`.
     - Climb rate is `speed·sin(pitch)`.
     - Yaw rate is `kTurn·g·tan(bank)/speed`. There is no sideslip.
     - Pitch is limited to ±15° and bank to ±30°.
     - Liftoff happens only when `speed ≥ vRotate` (40 m/s) and pitch input is up.
   - **No stall:** in the air, speed never falls below `vMinAir` (32 m/s). If speed nears that floor, the nose lowers gently by itself. There is no spin state at all.
   - **Level assist:** when pitch or bank input is near zero, that angle decays to 0 with a time constant of about 0.8 s (S2: releasing the controls levels the plane).
   - **Soft limits:**
     - Above the 1,500 m ceiling, the nose lowers.
     - Inside the edge zone near the world edge, assist banks the plane back toward the center. There is no wall and no failure.
       - The zone is `edgeZone(speed)`: the larger of 1 km (`edgeMargin`) and `(1 + √½)·R` plus the straight run while the bank rolls from one full bank to the other plus 100 m (`edgeSpare`), where `R = speed²/(kTurn·g·tan(maxBank))` is the radius of the full-bank turn. It is exactly 1 km up to about 88 m/s, 1,462 m at 110 m/s and 2,285 m at 141 m/s (about the top speed of a sustained dive, 140.8 m/s).
       - While the plane is in the zone and still heads away from the center, its speed does not grow (throttle or a dive cannot add speed), so the turn back stays inside the zone it started from. Once it points inward again, the throttle works as anywhere else.
       - The zone test has no hysteresis. Because the zone grows with speed, a plane near the zone's boundary can drop in and out of it on consecutive ticks, tens of times in one long dive along the edge, so its speed gain can stutter. Hysteresis (#104) is a follow-up only if that stutter is visible on the tablet.
   - **Roll-out** (#271, owner decision 2027-01-01): on the ground the heading eases back to the runway direction by itself, whichever way along the runway is nearer, with a 1 s time constant (`rolloutTau`) and at most 10°/s (`rolloutRateDeg`). There is no ground steering: bank input does nothing. It turns the heading only; it does not steer back to the centreline. A takeoff roll starts along the runway, so it does not turn. A landing up to 10° off (the `lineUp` limit) drifts about 8 m sideways, so from near the centreline it stays on the 45 m strip; a landing far off the runway direction can still roll off the side (`bump{off-runway}`).
   - **Ground contact** is classified in one pure function, `classifyContact`:

     | Contact | Result |
     |---------|--------|
     | On the runway, gear down, sink rate ≤ 3 m/s, speed ≤ 55 m/s | `touchdown{soft}` |
     | Sink rate too high | `bump{hard-landing}` |
     | Gear up | `bump{gear-up}` |
     | Off the runway or terrain | `bump{off-runway \| terrain}` |

     The ground the airplane touches is `max(heightAt, WATER_LEVEL)` (#82): over the sea it bumps at the drawn water plane (−1 m), not at the −12 m sea floor under it, so a nose-down plane is never seen below the water before its bump. Ship, guidance and the landing and takeoff scripts do not read this contact height.

   - `resetAfterBump(state, checkpoint, world, mission)` returns a calm checkpoint state. `stepFlight` passes the flight's mission (null in free fly); only a checkpoint that depends on the target reads it (the ship's `dock-approach`, #70), and the airplane ignores it. It is keyed by the checkpoint of the step the co-pilot rewound to (`bumpCheckpoint` in `copilot.js`), not by the bump reason, so the plane and the co-pilot always agree (#34). A takeoff bump (`runway-start`) returns to the runway start, whatever its reason: a gear-up or hard contact right after liftoff included. A landing bump (`approach-start`) returns to the start of the approach. A bump on a step with no checkpoint (`none`: the cruise steps, or a finished script) leaves the co-pilot on its step, with one exception (#64): a `hard-landing` or `gear-up` bump on or beside the runway while on `headHome` (a landing from the north, say) moves the co-pilot to `slowDown`, through the step's `onBump` hook, so the plane restarts at the approach start like any landing bump. On or beside the runway (along its length and at most `runwaySideMargin`, 10 m, past a side edge, asked through `world.runwayAt`: rolling off the side edge after a landing, or a hard landing on it) the plane goes back on the ground at the runway start, level, heading down the runway, speed 0, as for `runway-start`; a ground bump never lifts it into the air (#46). The co-pilot then has no new line on a finished script, so the bump card ("Bump! Try again.") stays up for the rest of the flight: the bubble is redrawn only from co-pilot lines, and a finished script has none; on a cruise step it repeats that step's prompt. The mission state is not touched, and the child takes off again from the runway start, so a mission in progress goes on, with one exception: when the stamp is already won while the co-pilot is still on `headHome` (a soft touchdown after the fly-by from outside the approach corridor, for example from the north end heading south), the reset stops the plane at the runway start, `flightOver` holds, and the main loop ends the flight on the bump step (the old rule put the plane back up at 430 m and the flight went on) (`test/ground-bump.test.js`). Anywhere else the plane stays where it was, facing the same way, airborne again at `max(heightAt + recoverHeight, world.maxHeight + recoverMargin)`: 300 m above the ground there, but never below `world.maxHeight` plus 50 m (no ground is higher than `maxHeight`), so a level plane reset at the foot of a ridge cannot fly into the slope and bump twice (#40). `WorldQuery.maxHeight` carries that cap. The plane is level, gear down and slow.
   - **Vehicle registry:** `[{ id: 'airplane', available: true }, { id: 'ship', available: true }, { id: 'rocket', available: false }]`. Only available modules can spawn. The start screen reads `available` to show "coming soon" (S1). An unavailable entry may already carry a module, so the conformance test checks it before it can spawn: the ship (`js/vehicles/ship/`) did, from its contract slice (#67) through its dynamics (#68) and guidance (#70), and has been available since its flow worked end to end (#72: the golden test and the e2e dock and stamp). The test-only override `?test=1&ship=1` (`testRegistry`, #71) that switched it on before then still does nothing without `?test=1`, proven on a registry fixture with the ship off. Each available entry also lists its `models` (`RegistryEntry.models`; vehicle models, [`vehicle-models.md`](vehicle-models.md) component 3): the airplane the little plane `airplane`, the `a350-1000`, the `a380`, the `prop` and the `b747`, the ship the cruise ship `ship`, the `ferry`, the `container` ship, the `tug` and the `tallship`, the default first, and `module` is the default model's module. `resolveModel` and `spawnVehicle(…, modelId)` pick a model, and an unknown or unavailable id gives the vehicle's default; `findModel` returns null for one, and the `?model=` reader (`startFlags`, `js/app/flags.js`) then falls back to the default airplane; the models change the feel, the views and the look, never the guidance steps or the thresholds the co-pilot reads (the design's "feel only" guards).
   - **Ship dynamics** (`js/vehicles/ship/dynamics.js`, #68): pure and fixed-step like the airplane. Throttle sets a target speed of `throttle × vMax` (16 m/s) that the ship approaches with an 8 s lag, with no reverse. The rudder reads the left/right axis (`ControlInput.bank`, control kind `rudder`), moves at 1.5 per second and centres when released; the turn rate is at most 6°/s at full speed and a quarter of that when stopped (a bow thruster). The wave bob (`waveAt`) is a pure function of time and position: ±0.3 m, ±1° pitch, ±1.5° roll. Nothing fails: when a step would put any of eight hull points on land, by the exact `isWater` test (never `distanceToShore`, which can over-report by up to `SHORE_TOLERANCE`), the ship stays where its hull was afloat, stopped, and emits `bump{shore}`; a pier is any land `isWater` reports. `resetAfterBump` keys on the checkpoint (#34): `none` keeps the ship where it was, moved the least distance to open water (sea all round the hull plus 40 m, at least `SHORE_TOLERANCE`) and turned toward a clear run of at least 200 m; any other checkpoint is the ship's home, `world.harborSpawn`. The reset runs inside the frame loop, so the search for open water is bounded by work, not time (#77): it looks out to 3 km and makes at most 16,000 `isWater` queries (`TUNING.searchQueries`), and it starts a candidate spot only while the most one spot can cost (1,641 queries) is still left, so it may give up as much as 1,640 queries short of the budget. A spot whose search would need more than the queries left after reserving that worst case is not found, and the ship goes home, as it does when there is no open water within 3 km. Where it finds a spot, it is the same spot and heading as the unbounded search of #68. Within 800 m of the world edge an assist turns the bow back. `spawn` calls `warmShore()`, so the shoreline is sampled at ship selection, outside the frame loop.
   - **Ship guidance** (`js/vehicles/ship/{guidance,docking,gauges}.js`, #70): the ship docks at the ship pads (`SHIP_PADS`, `js/world/ship-pads.js`, #69). Mission script: `castOff` (throttle ≥ 0.2), `leaveHarbor` (300 m from the shore), `turnToTarget` (arrow within 20°), `sailToTarget` (on the target dock's approach), then the docking steps `slowDown` (≤ 3 m/s), `lineUp` (within 20 m and 15° of the approach line), `dock` (a soft dock at the target) and `stop` (≤ 0.5 m/s in the berth). Free sail is the two undock steps. The undock and sail steps have checkpoint `none` (reset in place); the docking steps `dock-approach`, which resets the ship at the start of the **mission's target** dock's approach (the dock the docking steps read), facing in, so the ship and the co-pilot agree (#34). `stepFlight` passes the mission to `resetAfterBump` for this: the real docks stand 350 to 400 m apart and an approach counts out to 400 m, so the dock nearest the bump can be a neighbour's. With no target dock (no mission, or a landmark the ship does not visit) it is the nearest dock. The steps `dock` and `stop` go back to `lineUp` (go-around) once the ship is off every approach and out of every berth. A dock's approach is a 250 m line into the dock: bow in along the dock heading; alongside (the landmark beside the dock, as on the harbor coast) from the nearer end of the quay, 10° off the quay's line from the sea side, so the ship needs no U-turn and its line clears the other berths. Coming within 30 m of a dock is a berth contact, judged on the step it happens: at or below 3 m/s and within 20° of the dock heading (alongside, of either way along the quay) it is soft and emits `docked{at}`; otherwise it is a gentle `bump{dock}` that stops the ship where it was. The arrow (`missionArrow(mission, state, shipArrowTarget)`) points at the approach start, then 100 m ahead along the approach line, then at the dock. A ship mission picks its target with `pickTarget(stamps, SHIP_ORDER)` (the ship pads' landmarks). Speed zones: leaving the harbor green ≤ 8, yellow ≤ 12 m/s; at sea green; docking green ≤ 3 (a soft dock), yellow ≤ 5 m/s.
3. **Co-pilot** (`js/core/copilot.js`). A generic, data-driven state machine with no airplane knowledge.
   - Each vehicle supplies a `GuidanceScript`: an ordered list of steps. Each step has `id`, `phase`, `promptKey`, `hintKey`, `icon`, a `done(state, mission)` predicate, an optional `wrong(state, input)` detector, an optional `back(state, input)` hook, an optional `onBump(state, events)` hook, `hintAfterS`, and a `checkpoint`.
   - `copilotStep(cs, vehicleState, input, events, mission) → { copilot, lines }`.
   - **Waiting:** past `hintAfterS`, the prompt repeats with its hint. `hintLevel` is capped at 2. There is no failure transition anywhere in the machine; a test checks this property.
   - **Wrong action:** the `wrong` detector gives a corrective hint, for example pulling up before the green zone.
   - **Bump:** the machine rewinds to the step's checkpoint and repeats the prompt. The composition root then resets the vehicle with `resetAfterBump(state, bumpCheckpoint(cs, script), world)`.
   - **Bump hook (#64):** on the tick of a bump the current step's `onBump` may name another step, earlier or later; the machine then rewinds to that step's checkpoint run instead. An id that is not in the script is ignored. Only the airplane's `headHome` has one.
   - **Go-around (S6):** throttle above 0.8 while climbing in the landing phase goes back to `lineUp`. The landing script supplies it as the `back` hook; anything but an earlier step is ignored.
   - **Airplane scripts:**

     | Mode | Steps |
     |------|-------|
     | Mission | takeoff: `throttleUp → reachGreen → pullUp → gearUp`; cruise: `turnToTarget → flyToTarget → flyby → headHome`; landing: `slowDown → gearDown → flaps → lineUp → descend → touchdown → stop` |
     | Free fly | takeoff steps only, then silent |
   - **Airplane cruise steps** (`CRUISE` in `js/vehicles/airplane/guidance.js`, #58, #60, #65). The checks read the mission state, and the thresholds sit in the exported `CRUISE_TUNING` table in the same file, provisional like `TUNING` and tuned in playtest: `{ turnToTargetDeg: 20, flyToTargetRadii: 3 }`.
     - `turnToTarget` is done with the target card's arrow within `turnToTargetDeg` (20°) of straight ahead.
     - `flyToTarget` is done within `flyToTargetRadii` (3) landmark radii of the target, measured on the ground plane.
     - `flyby` is done when `mission.flownBy` is set.
     - `headHome` is done when the plane has flown by and is inside the approach corridor (airborne, before the aim point, within the corridor's length and half width, heading within 45° of the landing direction), so the landing steps and their `approach-start` checkpoint begin on the tick the glide path marker shows.
     - **Catch-up rule:** once the fly-by has happened, the earlier cruise steps (`turnToTarget`, `flyToTarget`, `flyby`) count as done whatever the plane is doing. A child who flew by early is never held on a stale prompt: the machine moves through them one step per tick, with praise for each.
     - **No mission:** with a null mission no cruise step is ever done, so the machine stays on its cruise step.
     - **Home arrow** (`arrowTarget` in `js/core/mission.js`, #60, #65). After the fly-by the target card's arrow points at the far end of the approach corridor (on the extended runway centreline, `corridorLength` before the aim point) until the plane is on the approach, then at the runway. The plane is on the approach inside the corridor (`inApproachCorridor`: airborne, before the aim point, within `APPROACH.corridorLength` (6,000 m) and `APPROACH.corridorHalfWidth` (600 m), heading within `APPROACH.corridorHeadingDeg` (45°) of the landing direction), or above or on the runway strip between the aim point and the runway's north end and no wider than the runway width. The strip clause has no heading, airborne or height test, so a plane already crossing the strip, even from the north or on the ground, is pointed at the runway without joining the corridor (the same corner as #64). A plane over the field but off the strip is not lined up and keeps being led to the corridor. Landing is one way only, from the south, so the arrow leads a child coming in from a fly-by to the corridor first. The glide-path marker follows `inApproachCorridor` alone, so it also shows before the fly-by and in free fly whenever the plane is in the corridor.

4. **Mission** (`js/core/mission.js`). Pure functions:
   - `pickTarget(stamps, ORDER)` returns the first landmark without a stamp. If every landmark has a stamp, it returns the next one in a loop; that still celebrates but adds no new stamp.
   - `arrow(state, targetPos)` returns the bearing relative to the heading.
   - `missionStep` emits `flyby` once, inside the landmark's radius and below `flybyAltMax`, then switches the target to the home runway.
   - `stampAward(mission, events)` returns a `LandmarkId` once per flight (never once `awarded` is set, never in free fly): for the airplane only after a soft touchdown that follows a fly-by; for the ship (#72) on `docked{at}` with `at` equal to the mission's target. The ship fires `docked` on every soft berth entry at any ship pad, so a dock at another pad, a dock in free sail and a second dock at the target award nothing. The ship never flies by (it is always `onGround`), so a ship mission has no fly-by celebration.
   - `flightOver(module, state)` (`app/flight.js`, #72) says when a flight with a stamp ends and the passport opens: the airplane on the ground at or below its stop speed (5 m/s), the ship at or below its stop step's speed (0.5 m/s, in the berth after the soft dock).
   - Free fly creates no `MissionState` at all, so it has no goal and no failure (S5).
5. **World model** (`js/world/terrain.js`, `landmarks.js`, `sun.js`). All pure, and used by both the core and the view, so the physics ground and the drawn ground cannot disagree.
   - **Terrain** (`terrain.js`):
     - `heightAt(x, z)` is an analytic sum of sines, flattened on the runway and the landmark pads, with ocean at the edges.
     - `runwayAt(x, z)` reports whether a point is on the runway.
     - The world is a 24 km square. The home runway sits in the center: 1,200 m × 45 m.
     - Water (#67): `isWater(x, z)` is `heightAt < WATER_LEVEL` (−1 m, the height below which the terrain mesh already paints sea), so dry land at 0 m stays dry and the airplane's ground is unchanged. (The airplane's contact over the sea is the water plane, not the sea floor, see #82.) `distanceToShore(x, z)` is the distance to that waterline, from water or land, within `SHORE_TOLERANCE` (40 m; a couple of metres along curving coast, up to about 35 m where the square sea's (+x, −z) corner meets flat land and a 50 m cell cuts the corner off): marching squares over a 50 m grid of the coastal band, sampled once on first use so the airplane never pays for it. The harbor (`HARBOR`) is a quay on the straight meadow coast in the west (x ≈ −10,048 m, z = −5,500 m); `HARBOR_SPAWN` (also `WORLD.harborSpawn`) is 150 m off it, on the water surface, stopped, bow west to the open sea.
     - Ship pads (#69, owner decision 2026-12-28): every landmark pad is 2.4 to 6.4 km inland, so `js/world/ship-pads.js` adds ship-only coastal pads for the coastal four (Sydney, Liberty, Big Ben, and Taipei harbour standing in for Taipei 101) on the flat meadow beside the harbor, x = −9,800 m, z = −6,300 / −5,900 / −5,100 / −4,750 m. Each has `pos` (where the same landmark model stands, on ground within 0.5 m of flat out to 150 m), `dockPos` (25 m off the waterline, the whole hull afloat) and `dockHeading` (0, the quay's line running north-south: a soft dock counts within 20° of it or of its reverse, so bow north or bow south, with the ship sailing in from the nearer end of the quay). Data only: `heightAt` is unchanged. One passport stamp per landmark id across vehicles.
   - **Landmarks** (`landmarks.js`) are data: `id`, `nameKey`, `factKey`, `pos`, `radius`, `flybyAltMax`, and `icon` (a hand-made SVG under `assets/landmarks/`). There are 8 entries by default; see the open decisions.
   - **Sun** (`sun.js`):
     - `sunAt(hours)` returns the sun direction, the sky top and horizon colors, the light color and intensity, and the ambient light.
     - `advanceClock(hours, dt)` runs about a 6-minute day, from 06:00 to 18:30. It then wraps through a 10 s twilight cross-fade, so the sky never gets darker than dusk; night is P1.
     - The sun icon jumps to presets: morning 07:00, noon 12:00, sunset 18:00 (S4).
6. **Input** (`js/core/input-map.js` pure, `js/input/{keyboard,touch}.js` DOM adapters). The adapters only record raw pressed state. The pure map turns it into `ControlInput { throttle 0..1, pitch -1..1, bank -1..1, flaps, gear }`.
   - **Touch:** a vertical throttle slider (absolute), four big hold buttons (up, down, left, right), and flaps and gear toggles. Every target is at least 64 px, above the 48 px minimum. "Up" means nose up; nothing is inverted for kids. A held button ramps to ±1 over 0.3 s and returns to 0 on release.
   - **Keyboard fallback:** arrows or WASD for pitch and bank, `+`/`-` or PageUp/PageDown for throttle, `F` for flaps, `G` for gear.
   - **Merging:** the larger magnitude wins per axis.
7. **Persistence** (`js/core/save.js` pure, `js/app/storage.js` port).
   - **Key and shape:** the key `pqk_save` holds `SaveV1 { v: 1, lang: Lang | null, stamps: string[] }`.
   - **Parsing:** `parseSave(raw: string | null) → { save, recovered }` never throws.
   - **Unknown stamp ids are kept.** This is the "can't lose a stamp" rule: a renamed landmark never erases a stamp.
   - **Backups:** if the raw value is unreadable (corrupt, a future version, bad fields), `loadSave` copies it into a rolling set of 3 backup keys, newest first (`pqk_save_bak`, `pqk_save_bak2`, `pqk_save_bak3`), before the first write. A value already in the set is not added again, so reloading never pushes copies out. The newest unreadable copy is always kept; when all 3 slots are full the oldest copy is the one dropped, so a child's stamps survive up to 3 distinct corruptions in a row. If a backup write only reaches memory (storage full or blocked), the unreadable `pqk_save` is not overwritten on disk and the session is served from memory, so that sentence holds across a reload. The run stops at the first write that only reached memory, so the ring never loses more than a full rotation would drop, and the slots the run has not reached keep their copies. If `pqk_save_bak3` is the refusing slot the ring is unchanged; if a newer slot refuses, the copies already written have each moved down one slot, which can leave a duplicate such as [A,A,B]. The oldest copy is gone, as in a full rotation, and the unreadable value is still in `pqk_save`. **Progress from such a memory-only session is not kept:** the stamps and the language choice earned in it are gone on reload, and this repeats every session for as long as storage keeps refusing the backup write. This is the deliberate trade-off: the only alternative is to overwrite `pqk_save`, which would destroy the only copy of the older stamps.
   - **Failed reads:** if reading a key throws, it is unreadable, not empty. For the rest of the session that key is held in memory and never written to storage, so a later `writeSave` cannot overwrite stamps that could not be read.
   - **Adding stamps:** `addStamp` is a set union. It is idempotent and never removes anything.
   - **Blocked storage:** if `localStorage` throws, the port falls back to memory and the game keeps working, the same way as the sibling.
8. **i18n** (`js/i18n/strings.js`, `zhuyin.js` pure; `js/i18n/i18n.js` DOM binding). This is the sibling's approach ported to ES modules:
   - It keeps the same `t(key, vars)`, `{var}` interpolation, fallback to `en`, and `set(el, key)` adding zhuyin ruby in zh-TW.
   - `zhuyin.js` copies the sibling's engine and extends the `CHARS` dictionary with flight words (飛, 機, 跑, 道, 降, 落, 油, 門…).
   - **Key parity is checked at compile time:** `EN` is declared `/** @satisfies {Record<string,string>} */`. `ZH_TW` is typed `Record<keyof typeof EN, string>`, so a missing zh-TW key fails `tsc`, not only a test. `StringKey = keyof typeof EN` types every `promptKey` in the guidance scripts.
   - Language is stored inside `SaveV1`, not under its own key. The last chosen vehicle and model are the exceptions: the vehicle lives under its own key `pqk_vehicle` (a raw `VehicleId`) and each vehicle's model under `pqk_model_airplane` and `pqk_model_ship` (a raw model id, [`vehicle-models.md`](vehicle-models.md) component 4), so none of them can touch the stamp save. `loadVehicle` ignores its key unless the registry still offers that vehicle, and `loadModel` ignores a stored id unless the vehicle's entry lists it as an available model (else the default).
9. **View and app shell** (`js/view/**`, `js/ui/**`, `js/app/main.js`).
   - **View:** `view/` is the only code that imports `three`. It implements `View { init(canvas, world, vehicleId), render(frame, alpha), setTier(tier), dispose() }`.
   - **Scene contents:**
     - Terrain mesh built from `heightAt` through the shared height grid, textured with the painted ground map (see [`map-look.md`](map-look.md)).
     - About 30 instanced cloud puffs, fog, a sky dome with the sun disc, and a hemisphere plus directional light. There are no shadows in the low tier.
     - Procedural landmark models built from Three.js primitives, hand-made and license-free per the PRD. Each model has a budget of ≤ 2,000 triangles and the whole scene ≤ 60,000.
     - An aircraft mesh, a runway outline, and a glide path marker (S6).
   - **Camera:** four views (cockpit, chase, side, top-down), picked with the view button or the `V` key; a flight starts in its vehicle's `defaultView`. The scene draws from the frame's camera pose (below); the cockpit pose is the eye riding in the vehicle.
   - **Camera views (#78, slice A #106):** a pure `cameraPose(view, vehicleState, vehicleModule, world)` in `js/core/camera.js` for `VIEWS` = cockpit, chase, side, top-down, from the module's `cameraOffsets` (declared next to its `modelId`; a module without them gets `DEFAULT_CAMERA_OFFSETS`). The cockpit pose is today's eye riding in the vehicle (`COCKPIT_EYE` and `BRIDGE_EYE` now read from the offsets); the outside views follow the heading, look at a point just above the vehicle, sit farther out than its mesh bounds and climb over the ground and the water (≥ `CAMERA_CLEARANCE`). When the harbor lighthouse (`js/world/lighthouse.js`) would come between the ship and its chase or side camera, the camera pulls in towards the ship until the tower is behind it and slides back after (`clearOfLighthouse`, which `followCamera` applies to the shown camera too; owner decision, #161). `defaultView`: cockpit for the airplane, chase for the ship (#108).
   - **View button and the shown camera (#107, slice B):** `ui/view-button.js` (icon and the view's name, ≥ 48 px, beside the sun icon, always available) and the `V` key (`viewKeyDown` in `input-map.js`, ignored by `mapInput`) cycle `nextView` in `js/core/camera-follow.js`. The view lives in the composition root, kept for the flight and reset to `defaultView` on a new one; the fixed steps never read it, so the flight, the co-pilot, the HUD and the mission are the same in every view. Each frame `followCamera` turns `cameraPose` of the interpolated state into the shown camera: its place relative to the vehicle, in the heading frame, eases at `FOLLOW_RATE` (15 m/s, 0.25 m a tick) so the outside views' 5° climbs over steep hills do not jerk the picture, and it is lifted to the floor if the ease would sink it. The cockpit, the first frame, a view change and a bump reset show the exact pose. The pose travels to the view in `FrameModel.camera`; the camera is no longer a child of the vehicle group. The views are made for a landscape screen; a portrait phone's side view cuts off the nose and the tail.
   - **Quality tiers:** `quality.js` has a pure `chooseTier(frameTimesMs)` that measures the first 3 s. The low tier caps pixel ratio at 1, halves the clouds and brings the fog closer. It also draws a 1024² ground map with no detail texture and anisotropy 4, where the high tier draws 2048², the detail texture and anisotropy 8 (`TIERS[tier].groundMap`, `groundDetail`, `anisotropy`).
   - **Harbor world (#69):** `stage.js` builds everything the scene draws for one vehicle, so the budget test counts exactly that. The flying module's `modelId` (the model's id: `airplane`, `a350-1000`, `a380`, `prop`, `b747`, `ship`, `ferry`, `container`, `tug` or `tallship`) picks its mesh and camera (`vehicle-models.js`: the box plane with the cockpit eye, the A350-1000, the A380, the propeller plane, the 747, the ferry, the container ship, the tugboat and the tall ship with the eye of their own spec's camera, the low-poly cruise ship with the bridge eye) and whether the harbor is drawn (the cruise ship, the ferry, the container ship, the tugboat and the tall ship: yes); an unknown id throws. Water is one plane at `WATER_LEVEL` (−1 m) over the world and the open sea, so the drawn waterline is where the terrain dips under −1 m, the line `isWater` uses (within 25 m along the harbor coast, tested by raycasting the terrain mesh). The high tier adds moving wave crests in the Lambert shader (lighting and fog kept, so the shared sun lights the water); the low tier draws a flat plane (`TIERS[tier].waves`). Both draw the terrain's painted ground map, untinted, so the water shows the painted shallows and deep sea and, where the depth buffer cannot tell the seabed from the surface, both give the same colour; the crests fade out in the shallows and are never drawn over land, weighted by a sea mask from the height grid ([`map-look.md`](map-look.md), decision 4). The ship's stage adds the harbor quay, a berth per ship pad and the four ship pads' landmark models.
   - **UI:** `ui/` holds the start screen, the flight HUD (speed and altitude gauges with green, yellow and red zones, the target card with picture and arrow, the co-pilot bubble, the sun icon), the fly-by celebration and the passport. In the cockpit view, the instrument panel (radar, compass, dials; `ui/dashboard.js`) replaces the HUD bars; see [`cockpit-dashboard.md`](cockpit-dashboard.md).
   - **Main loop** (`app/main.js`), on each `requestAnimationFrame`:
     1. Read the input.
     2. `accumulate(acc, frameDt)` gives N fixed steps, capped at 5 per frame so a slow tablet slows down instead of spiralling.
     3. For each step, run `vehicle.step`, then `copilotStep`, then `missionStep`.
     4. Apply any bump reset.
     5. On a stamp award, save.
     6. Build the `FrameModel`, call `view.render`, and render the HUD (and, in the cockpit view, the instrument panel).

     The loop pauses on `visibilitychange` and clamps `frameDt` to 0.1 s.
   - **Test hook:** `app/test-hook.js` is installed only with `?test=1`. It switches the clock to manual (`advance(seconds)` runs fixed steps and renders once) and exposes `snapshot()` and `setPilot(fn)` for e2e. A child never sees it, and it has no effect without the flag.

### Data flow and failure paths

- **Happy path:**
  1. The start screen leads to `registry.spawn('airplane', HOME_RUNWAY)` and the copilot and mission states are created.
  2. The loop runs (as above).
  3. `touchdown{soft}` arrives after `flyby` (the ship: `docked{at}` at the mission's target), so `stampAward` returns an id.
  4. `addStamp` updates the save and `storage.write` persists it.
  5. The celebration plays, then, once `flightOver` says the vehicle has stopped, the passport shows the new stamp.
- **Bump** (hard landing, gear up, off runway, terrain): the core emits `bump`. The co-pilot rewinds to the checkpoint, then `resetAfterBump` puts the vehicle at that same checkpoint, and the UI shows a 1.5 s "bump, try again" with a hint. There is no game-over state in any machine, and tests check this.
- **WebGL unavailable:** a friendly bilingual "this device can't show the 3D sky" screen with the passport still reachable. There is no alternative renderer in MVP unless the spike's decision rule (Slice 0) selects one.
- **WebGL context lost:** pause, rebuild the scene on `webglcontextrestored`, and keep the sim state.
- **Storage blocked or corrupt:** use memory, or back up and recover (component 7).
- **No network after first load:** every module, the vendored Three.js, the SVG icons and the CSS are same-origin and requested at startup. Nothing loads lazily. An e2e test blocks the network after load and asserts that no request is attempted. A service worker for offline *reload* is not required by the PRD and is left out.

### Deployment shape

- **Production:** GitHub Pages, deployed from `master` by `.github/workflows/deploy.yml`. It copies the whitelist `index.html css js vendor assets .nojekyll` into `_site`, the same pattern as the sibling. `node_modules`, `types/`, `test/`, `e2e/`, `spike/` and `tools/` never ship.
- **Modules:** native ES modules. An import map in `index.html` maps `"three"` to `./vendor/three/three.module.min.js`. The pinned release is recorded in `vendor/three/VERSION`, with its MIT `LICENSE` next to it.
- **Payload budget:** ≤ 400 KB gzipped in total. Three.js is about 170 KB of that.
- **Docker** is for dev and CI parity only. It is not a deployable. There is one image and three compose services:
  - `Dockerfile` is `FROM mcr.microsoft.com/playwright:<pinned tag matching @playwright/test>`, which includes Node and headless browsers, followed by `npm ci`.
  - `compose.yaml` defines the services:

    | Service | Command | Purpose |
    |---------|---------|---------|
    | `serve` | `node tools/serve.mjs` | port 8000, source mounted read-only; ~30 lines of Node built-ins, no `http-server` dependency |
    | `check` | `npm run check` | `tsc -p tsconfig.core.json && tsc -p tsconfig.json && node --test test/` |
    | `e2e` | `npx playwright test` | depends on `serve` |

  - CI runs the `e2e` service as one parallel job per Playwright project (`tablet`, `desktop`), each with `--project=<name>`, and the deploy waits for both.

  - There are no secrets and no env config: the app has none. `python3 -m http.server` still works without Docker, as in the sibling README.
- **Dev-only npm dependencies:** `typescript`, `@types/three` (pinned to the vendored release) and `@playwright/test`. `package.json` is `"private": true, "type": "module"`, with a committed `package-lock.json`. There are no runtime dependencies in it, because Three.js is vendored, not installed.

### Repository layout

```
index.html                 import map, screens, <canvas>
css/style.css, css/zhuyin.css
vendor/three/              three.module.min.js, LICENSE, VERSION
assets/landmarks/*.svg     hand-made target pictures
js/core/                   clock.js copilot.js mission.js save.js input-map.js
js/vehicles/               registry.js airplane/{dynamics,guidance,gauges,index}.js
js/world/                  terrain.js landmarks.js sun.js
js/i18n/                   strings.js zhuyin.js i18n.js
js/input/                  keyboard.js touch.js
js/view/                   scene.js sky.js terrain-mesh.js landmark-models.js aircraft-mesh.js quality.js
js/ui/                     screens.js hud.js passport.js copilot-bubble.js
js/app/                    main.js storage.js test-hook.js
types/contracts.d.ts       interfaces only; tsc-only
test/*.test.js             node --test (pure core + view budgets)
e2e/*.spec.js              Playwright
spike/                     Slice 0 perf spike (not deployed)
tools/serve.mjs
tsconfig.json, tsconfig.core.json, package.json, Dockerfile, compose.yaml
```

### Decision: no-build JavaScript checked by `tsc`, not TypeScript with a build step

**Chosen: plain ES-module JavaScript with JSDoc types and `.d.ts` contracts, checked by `tsc --noEmit` with `strict`, `checkJs`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.**

- PRD Q4 is binding and says "no build step". Pages serves exactly the files in the repo, which matches the sibling. The code a parent or maintainer debugs in devtools is the code that was written.
- The skill's real bar is "CI can reject a wrong type before it ships". `tsc` checking JSDoc meets that bar with the same compiler and the same strict flags. The type check is a CI gate that fails like a red test.
- **Purity is enforced by types, not by convention.** `tsconfig.core.json` covers `js/core`, `js/vehicles`, `js/world`, and `js/i18n/{strings,zhuyin}.js`. It has `"lib": ["ES2022"]` (no `DOM`) and `"types": []` (no `three`). Any `document`, `window` or `three` use in the core fails to compile. `tsconfig.json` adds `DOM` and `@types/three` for the adapters.
- **Containment against type erosion:** a test greps `js/**` and fails on `@ts-nocheck`, `@ts-ignore`, or `@type {any}` in exported declarations. `@ts-expect-error` is allowed only with a reason comment.
- **Cost accepted:** JSDoc is wordier than `.ts`. At the expected 3–4k lines this is acceptable. Contracts live in a real `.d.ts`, so the interfaces themselves are plain TypeScript.
- **What would flip it:** see the 10x section. If the owner later drops Q4, renaming `.js` to `.ts` and adding esbuild is a mechanical change, because the strict config is already in place.

### Decision: Three.js perf spike and fallback rule (Slice 0)

Q4 already accepts the trade: breaking the sibling's "no third-party library" rule for one vendored library. The open risk is **frame rate**, not policy. The cheapest spike that answers it is one throwaway page, `spike/three.html`, timeboxed to one day:

- **Contents:** the pinned vendored Three.js.
  - A 128×128-segment flat-shaded height-field terrain.
  - 8 placeholder landmark meshes of about 2,000 triangles each.
  - 30 instanced clouds, fog, a sky dome, hemisphere and directional light.
  - The `sunAt` color animation.
  - A scripted camera flying a 60 s loop at cruise speed with bank and pitch.
- **Measurement:** an in-page meter logs median fps and the 5th-percentile fps over the 60 s loop. It shows them on screen, so a photo of the device screen is the evidence. It runs twice: in the `high` config (pixel ratio min(devicePixelRatio, 1.5)) and in the `low` config (pixel ratio 1, 15 clouds, nearer fog).
- **Device:** a physical mid-range tablet about 3 years old, for example an iPad 9th gen or an equivalent Android tablet, in Safari or Chrome. The spike page is served over the LAN with `tools/serve.mjs` or from a Pages preview.
- **Decision rule**, recorded in this doc's status when known:
  1. If `high` reaches median ≥ 30 and p5 ≥ 24, adopt Three.js with `high` as the default and keep `chooseTier` as insurance.
  2. Otherwise, if `low` passes the same thresholds, adopt Three.js with automatic tiering, `low` by default on touch devices, and tighten the triangle budget test to the measured headroom.
  3. Otherwise, build `spike/canvas2d.html`, a pseudo-3D horizon: rotated sky and ground gradient, sun disc, landmark billboards scaled by distance, half a day of work. If it passes, re-scope S4 to billboard landmarks and take that back to the owner as a PRD change, because the "3D world" value is reduced. If it also fails, the device class is out of reach and the owner chooses a newer target device.
- **Why the fallback is built only if needed:** the PRD suggests prototyping a CSS or Canvas fallback alongside Three.js. A fallback that meets 30 fps does not tell us whether Three.js does, so building both up front only adds work. The fallback is built only if the decision rule calls for it.

## Language choices

| Component | Language | Why this one | Type gate in CI |
|-----------|----------|--------------|-----------------|
| Contracts (`types/*.d.ts`) | TypeScript (declarations only) | Interfaces are the single source of truth for every seam; no emit | `tsc -p tsconfig.core.json --noEmit` |
| Flight core, vehicles, co-pilot, mission, world, save, input-map, i18n data | JavaScript ES2022 + JSDoc, checked as TypeScript | Browser-only code under binding Q4 "no build step"; pure and loaded by both the browser and `node --test` with no transform | `tsc -p tsconfig.core.json --noEmit` (strict, `checkJs`, no DOM lib) |
| View, input adapters, UI, app shell | JavaScript ES2022 + JSDoc, checked as TypeScript | Same reason; Three.js types come from pinned `@types/three` | `tsc -p tsconfig.json --noEmit` (strict, `checkJs`, DOM + three) |
| Tests, e2e, `tools/serve.mjs` | JavaScript ESM + JSDoc on Node 22 LTS | Same toolchain as the code under test; `node --test` keeps the sibling convention with zero dependencies | included in `tsconfig.json` |
| Dockerfile / compose / workflows | YAML / Dockerfile | Infrastructure, not code | `docker compose config` in CI |

There is one programming language and checker: TypeScript's compiler over JS and `.d.ts`. There is no Go and no Python, because there is no service and no data pipeline.

## Contracts

There are no network or service boundaries, so there is no protobuf, gRPC or OpenAPI. The boundaries that exist are in-process module seams plus two runtime inputs, `localStorage` and the URL query. The single source of truth is `types/contracts.d.ts`. Nothing is generated and nothing is hand-copied: implementations annotate `/** @type {import('../types/contracts').VehicleModule<PlaneState>} */`, so drift fails `tsc`.

```ts
// types/contracts.d.ts — v1 (excerpt; the file is the source of truth)
export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };
export type VehicleId = 'airplane' | 'ship' | 'rocket';
export type Lang = 'zh-tw' | 'en';
export type LandmarkId = 'taipei101' | 'eiffel' | 'pyramids' | 'liberty'
                       | 'fuji' | 'greatwall' | 'sydney' | 'bigben';      // final list: open decision
export type StringKey = keyof typeof import('../js/i18n/strings.js').EN;

export type ControlKind = 'throttle' | 'pitch' | 'bank' | 'flaps' | 'gear' | 'rudder'; // rudder: the ship (#68), on the bank axis
export interface ControlInput {
  readonly throttle: number;  // 0..1, absolute (slider)
  readonly pitch: number;     // -1..1, + = nose up
  readonly bank: number;      // -1..1, + = right
  readonly flaps: boolean;
  readonly gear: boolean;     // true = down
}

/** What every vehicle exposes to mission, view and HUD. */
export interface BaseVehicleState {
  readonly pos: Vec3; readonly heading: number; readonly pitch: number; readonly bank: number;
  readonly speed: number; readonly onGround: boolean; readonly tick: number;
}
export interface PlaneState extends BaseVehicleState {
  readonly vs: number; readonly throttle: number; readonly flaps: boolean; readonly gear: boolean;
}
export interface ShipState extends BaseVehicleState {  // #68
  readonly throttle: number; readonly rudder: number;   // commanded 0..1; rudder now -1..1, + = right
}

export type BumpReason = 'off-runway' | 'hard-landing' | 'gear-up' | 'terrain' | 'shore' | 'dock'; // shore: a ship's hull on land (#68); dock: a hard berth contact (#70)
export type SimEvent =
  | { readonly type: 'liftoff' }
  | { readonly type: 'touchdown'; readonly soft: true }
  | { readonly type: 'docked'; readonly at: LandmarkId }   // a soft berth contact at a ship pad (#70)
  | { readonly type: 'bump'; readonly reason: BumpReason };

export interface WorldQuery {
  heightAt(x: number, z: number): number;
  runwayAt(x: number, z: number): { readonly along: number; readonly across: number } | null;
  readonly halfSize: number;
  readonly maxHeight: number; // no ground is higher than this (an upper bound, not the real maximum); a cruise reset clears it (#40)
  isWater(x: number, z: number): boolean;          // ground below the water level (#67)
  distanceToShore(x: number, z: number): number;   // metres to the waterline, from water or land (#67)
  readonly harborSpawn: SpawnPoint;                // where a ship starts: afloat off the quay (#67)
}
export interface StepContext { readonly world: WorldQuery; readonly dt: number }
export interface SpawnPoint { readonly pos: Vec3; readonly heading: number; readonly airborne: boolean; readonly speed?: number }

export type Zone = 'green' | 'yellow' | 'red';
export interface GaugeReading { readonly kind: 'speed' | 'altitude'; readonly value: number; readonly max: number; readonly zone: Zone }

export type Phase = 'takeoff' | 'cruise' | 'landing' | 'done';
/** Where a bump puts the vehicle back. 'none' (cruise, or a finished script): it stays where it is (the airplane lifted clear), except an airplane on or beside the runway, which goes back on the ground at the runway start (#46). */
export type Checkpoint = 'runway-start' | 'approach-start' | 'dock-approach' | 'none'; // dock-approach: the ship's docking steps (#70)
export interface GuidanceStep<S extends BaseVehicleState> {
  readonly id: string; readonly phase: Phase; readonly icon: string;
  readonly promptKey: StringKey; readonly hintKey: StringKey; readonly hintAfterS: number;
  done(s: S, m: MissionState | null): boolean;
  wrong?(s: S, input: ControlInput): StringKey | null;
  /**
   * Backward-transition hook (go-around, #23): the id of an earlier step to go back to, or
   * null to stay. Checked after a bump and before `done`. An id that is not an earlier step
   * in the same script is ignored, so the hook can never move the machine forward or fail it.
   */
  back?(s: S, input: ControlInput): string | null;
  /**
   * Bump hook (#64), called on the tick of a bump with the state at the contact: the id of the
   * step whose checkpoint run the machine goes to instead of this one's, or null for the usual
   * rewind. It may be a later step. An id that is not in the script is ignored.
   */
  onBump?(s: S, events: readonly SimEvent[]): string | null;
  readonly checkpoint: Checkpoint;
}
export interface GuidanceScript<S extends BaseVehicleState> {
  readonly mission: readonly GuidanceStep<S>[];
  readonly free: readonly GuidanceStep<S>[];
}

/** The pluggable vehicle. Ship and rocket implement this in P1. */
export interface VehicleModule<S extends BaseVehicleState = BaseVehicleState> {
  readonly id: VehicleId;
  readonly controls: readonly ControlKind[];
  spawn(at: SpawnPoint): S;
  step(s: S, input: ControlInput, ctx: StepContext): { readonly state: S; readonly events: readonly SimEvent[] };
  /**
   * A calm state after a bump, at `checkpoint`: the checkpoint of the step the co-pilot
   * rewound to (`bumpCheckpoint` in js/core/copilot.js), not the bump reason, so a takeoff
   * bump and a landing bump with the same reason go to different places (#34).
   */
  resetAfterBump(s: S, checkpoint: Checkpoint, world: WorldQuery, mission?: MissionState | null): S; // mission: for a target-dependent checkpoint (the ship's dock-approach, #70); the airplane ignores it
  gauges(s: S, phase: Phase): readonly GaugeReading[];
  readonly guidance: GuidanceScript<S>;
  readonly modelId: string;           // view picks the mesh builder by this id
  readonly cameraOffsets?: CameraOffsets; // per-view camera offsets (#106); missing → DEFAULT_CAMERA_OFFSETS
  readonly dashboard?: DashboardSpec; // the cockpit panel (cockpit-dashboard.md); missing → the HUD in every view
}
export interface RegistryEntry {
  readonly id: VehicleId; readonly available: boolean; readonly module?: VehicleModule;
  readonly models?: readonly ModelEntry[]; // vehicle models: [0] is the default, module === models[0].module (see vehicle-models.md)
}

export interface CopilotState {
  readonly mode: 'mission' | 'free'; readonly stepIndex: number;
  readonly enteredTick: number; readonly hintLevel: 0 | 1 | 2;
}
export interface CopilotLine { readonly key: StringKey; readonly vars?: Readonly<Record<string, string>>; readonly kind: 'prompt' | 'hint' | 'praise' }

export interface MissionState {
  readonly target: LandmarkId; readonly flownBy: boolean;
  readonly heading: 'landmark' | 'home'; readonly awarded: LandmarkId | null;
}

export interface SaveV1 { readonly v: 1; readonly lang: Lang | null; readonly stamps: readonly string[] }
export interface StoragePort { read(key: string): string | null; write(key: string, value: string): void }

export interface SkyState { readonly sunDir: Vec3; readonly skyTop: number; readonly skyHorizon: number; readonly sunColor: number; readonly sunIntensity: number; readonly ambient: number }
export interface FrameModel {
  readonly vehicle: BaseVehicleState; readonly prev: BaseVehicleState;
  readonly sky: SkyState; readonly arrow: number | null; readonly glidePath: boolean;
  readonly camera: CameraPose;        // the shown camera of the current view (#107)
}
export type Tier = 'high' | 'low';
export interface View {
  init(canvas: HTMLCanvasElement, world: WorldQuery, modelId: string): void;
  render(frame: FrameModel, alpha: number): void;
  setTier(t: Tier): void;
  dispose(): void;
}
```

| Boundary | Contract | Runtime check |
|----------|----------|---------------|
| Core and every vehicle | `VehicleModule<S>` | compile time, plus a contract-conformance test that runs over **every** registry entry, so a future ship or rocket is checked automatically |
| Core and view | `FrameModel`, `View` | compile time only; the view never writes core state |
| Input adapters and core | `ControlInput` (values clamped by `input-map`) | compile time plus unit tests |
| `localStorage` and app | `SaveV1`, key `pqk_save`, versioned by the `v` field. Also key `pqk_vehicle`: a raw `VehicleId` string, accepted by `loadVehicle` only if an available registry entry has that id, never backed up; and keys `pqk_model_airplane` and `pqk_model_ship`: a raw model id each, accepted by `loadModel` only if that vehicle's entry lists it as available, never backed up | **parsed, not cast**: hand-written `parseSave(unknown)` with JSDoc type predicates (`@returns {x is ...}`); see Deviations for why not zod |
| URL query and app | five keys, read from `URLSearchParams(win.location.search)`: `mode` and `model` through one pure reader, `startFlags(params, registry)` (`app/flags.js`, called by `app/main.js`: only `mission` or `free` skip the start screen, anything else shows it; `model` only together with a valid `mode`, naming an available model id, whose vehicle then flies it; an unknown, empty or unavailable id is the default airplane; the reader takes no storage port, so a link never changes the remembered choice; it works without `test=1`), and the three keys below, each read where it is used with no shared parser: `test` (`app/test-hook.js` `testHookWanted`, only `1`, and only when a flight starts, installs the e2e hook and a manual clock (no animation frames; nothing moves until the test advances it), for automated tests only), `ship` (`app/test-hook.js` `testRegistry`, only `1` and only together with `test=1`, marks the ship available, which the real registry already does, so it is a no-op today), `tier` (`app/main.js` through `view/quality.js` `tierFlag`, only `high` or `low` forces the render tier, anything else measures). The language is not a query key: it is the saved one or the browser's | each reader accepts only its known values and falls back to the default for anything else; `startFlags` has a table test (`test/model-choice.test.js`); there is no `parseFlags` function and no table test of the whole query |
| i18n data and UI | `StringKey`, key parity `Record<keyof typeof EN, string>` | compile time plus tests (zhuyin coverage, reading length). This is first-party code, so it is not parsed at runtime |

Versioning: a breaking change to `SaveV1` adds `SaveV2` and a pure migrator `v1 → v2` with a table test. `parseSave` never drops `stamps`.

## Test strategy

Runner: **`node --test`**, the sibling convention, with zero dependencies, ESM, Node 22. Tests are table driven: `for (const c of CASES) test(c.name, () => …)`. There are no mocks inside the pure core; real modules call real modules. Randomness comes only from a seeded LCG copied from the sibling's `rng(seed)`. **CI gate**, in order: `tsc -p tsconfig.core.json` → `tsc -p tsconfig.json` → `node --test test/` → Playwright e2e. Any red step blocks merge and deploy.

### Per component

**1. Contracts** (`test/contracts.test.js`)
- `registry: airplane and ship are available; rocket is listed and not spawnable`
- `every registry vehicle with a module satisfies the VehicleModule contract`: runs over every registry entry that carries a module, available or not (the ship, #67/#68), each spawned at its own home (the runway start, the harbor spawn). Spawn then 600 steps of neutral input gives finite state. `gauges` returns speed and altitude. The guidance script has a non-empty `mission` list and every `promptKey` exists in the strings.
- `core purity: no file under js/core, js/vehicles, js/world imports three, DOM or a path outside the core`: an import-scan test, in addition to the `tsconfig.core` lib gate.
- `no type escape hatches: no @ts-nocheck, @ts-ignore or exported any in js/`

**2. Flight core** (`test/airplane.test.js`, `test/clock.test.js`)
- `full throttle on the runway reaches rotate speed within 20 s`
- `liftoff table`: (speed, pitch input) → liftoff or not. Rows: 30/up = no, 40/neutral = no, 40/up = yes, 60/up = yes.
- `releasing the controls levels the plane within 3 s`: table of initial pitch +15, -15 and bank +30, -30.
- `no stall: idle throttle and full nose-up for 60 s keeps speed ≥ vMinAir and lowers the nose`
- `bank turns the heading the same way, and the turn rate grows with bank`: table.
- `classifyContact table`: (sink rate, gear, on runway, speed) → `touchdown{soft}`, `bump{hard-landing}`, `bump{gear-up}`, `bump{off-runway}` or `bump{terrain}`.
- `rolling off the runway edge emits bump off-runway`
- Roll-out (#271, `test/rollout.test.js`): every airplane model, landed softly 3° to 10° off the runway direction from the south and from the north, eases back to within 0.1° and slows to 5 m/s on the strip's width with no bump; `the turn back … is gentle` (at most 10°/s, never past the runway direction); bank input changes nothing on the ground; the takeoff roll keeps heading and x exactly 0.
- `over the sea a nose-down plane bumps at the drawn water (-1 m), never below it`, `over land the contact is still the ground, not the water plane (-1 m)` and `contact on the coast slope: …` (#82, `test/contact.test.js`): a nose-down plane over the flat −12 m floor bumps at −1 m with no step below it, dry land is still touched at the ground height, and a table down the coast slope (dry ground at about −0.5 m touches the ground; sea at about −2.4, −5.8 and −12 m touches −1 m), each row pinning the ground depth under the contact point.
- `resetAfterBump returns a level, slow, gear-down plane at the right checkpoint`: table by checkpoint (`runway-start`, `approach-start`, `none`).
- `resetAfterBump none` on or beside the runway (#46, `test/ground-bump.test.js`): rolled off either side edge, a hard landing on it, and the 10 m margin on both sides → on the ground at the runway start (x 0, y 0, z -550), heading 0, speed 0; just past the margin, past either end and in the hills it stays the airborne cruise reset, and so does a world with no runway. `seeded side-edge bump after landing`: 12 seeded badly crabbed rollouts (50° to 70° off, too far for #271 to keep on the runway) through `stepFlight`, in free fly with the script finished and on a mission's `flyToTarget` step, each roll off the side edge (`bump{off-runway}`), some by the east edge and some by the west (`the seeded side-edge rollouts leave by both the east and the west edge`), and end on the ground at the runway start (the old rule put them at y = 430 m); the co-pilot stays finished (no new line) or repeats its cruise prompt, the mission is unchanged, and full throttle with the nose up then lifts off with no second bump. `stamp won on headHome, then a side-edge bump`: the award comes with the co-pilot still on `headHome`, then the bump resets to the runway start at speed 0, and `flightOver` is true on that step.
- `bump reset by checkpoint`: a takeoff-phase gear-up or hard-landing bump returns to the runway start, a landing-phase bump to the approach start, and a cruise terrain bump leaves the plane in place, lifted clear (sim, co-pilot and reset run together). `cruise bump on a ridge`: a reset at the foot of a ridge rising past 300 m is not followed by a second bump.
- `world edge: holding a heading outward turns the plane back inside the bounds, with no event`: table of headings at the edges and a corner.
- `world edge: a fast plane flying at the edge is turned back inside the bounds, with no event` (#51): table of 110, 120, 130 and 140 m/s, east, north and into the north-east corner.
- `world edge: dive to 130 m/s toward the north-east corner, then let go: stays inside the bounds, with no event`
- `world edge: while the assist turns the plane back, a dive holds its speed instead of speeding up` (dive hold)
- `world edge: in the zone at cruise, heading back toward the centre, full throttle still speeds the plane up` (throttle inward)
- `world edge: a slow plane that enters the zone and then dives into the corner does not cross 12,000 m` (slow dive)
- `world edge: the turn-back margin is the fixed edgeMargin at cruise and grows with speed past it` (edge zone)
- `world edge: no assist well inside the bounds`
- `fuzz: 300 seeded fast flights at the world edge stay inside 12,000 m and inside every limit` (edge fuzz)
- `ceiling: full climb never exceeds ceiling + 50 m`
- `deterministic: the same seeded input stream gives identical state after 36,000 steps` (10 simulated minutes)
- `step does not mutate its arguments` (`Object.freeze` deep on the inputs)
- `fuzz: 500 seeded random input sequences stay finite and inside the pitch, bank, altitude and speed limits`
- `accumulate: floor(frame/DT) steps, the remainder carried, capped at 5 steps, a long frame clamped`
- `lerpState interpolates heading across ±π`

**3. Co-pilot** (`test/copilot.test.js`). It is tested with **both** a fake 3-step script (engine behavior) and the real airplane script.
- `engine: a step advances only when its done predicate holds`
- `engine: waiting past hintAfterS repeats the prompt as a hint and caps hintLevel at 2`
- `engine: no transition anywhere leads to failure`: enumerates every step × every event.
- `engine: bump rewinds to the step's checkpoint and repeats its prompt`
- `takeoff script: throttleUp → reachGreen → pullUp → gearUp over scripted states`: table of state snapshots → expected step ids.
- `takeoff script: pulling up before the green zone gives the wait-for-green hint`
- `landing script: slowDown → gearDown → flaps → lineUp → descend → touchdown`
- `go-around: throttle up while climbing in the landing phase returns to lineUp`
- `free mode: after gearUp there are no more prompts and no failure`

**4. Mission** (`test/mission.test.js`)
- `pickTarget: the first unstamped landmark in ORDER, looping when all are stamped`
- `arrow bearing table: target ahead, left, right, behind → 0, -90, +90, 180 (±1°)`
- `fly-by fires once inside the radius and below the max altitude, then targets home`
- `stampAward only after a soft touchdown that follows a fly-by, and null in free mode`

**5. World** (`test/world.test.js`)
- `terrain: the runway and every landmark pad are flat (±0.1 m)`
- `terrain: heightAt is deterministic, finite and within [-20, 400] m over a 1 km grid`
- `runwayAt: true on the centerline and inside the edges, null 1 m outside`
- `landmarks: 6–8 entries, unique ids, inside the bounds, at least 2 km apart and from home, each with a name and a fact in both languages`
- `sunAt table: 07:00 low in the east, 12:00 highest, 18:00 low in the west`
- `sky colors are continuous across the day wrap (no channel jumps more than 8/255 per second)`
- `sky never darker than the dusk floor`
- `sun presets jump to 07:00, 12:00 and 18:00`
- Water, shore and harbor (`test/water.test.js`, #67): `isWater` table and `isWater is exactly "ground below the water level"`; `distanceToShore` table across the straight harbor coast, and `distanceToShore agrees with isWater` (no crossing inside it, a crossing just past it); the harbor spawn is afloat, stopped, near the quay, with 1.5 km of open water ahead, far from the runway and every pad
- Ship pads (`test/ship-pads.test.js`, #69): the coastal four, flat dry pads within 400 m of the water, docks afloat beside the shore, a grid search by sea from the harbor spawn to every dock, clear of the runway and every airplane pad, and a pinned `heightAt` checksum over the airplane's pads and runway. Harbor view (`test/view-harbor.test.js`): mesh by `modelId`, the ship's hull matching the dynamics, water at `WATER_LEVEL`, the drawn waterline against `isWater`, the harbor on land, the ship pads' models, and ≤ 60,000 triangles for each vehicle in both tiers. `e2e/harbor.spec.js`: the ship in both tiers renders and sails with no console error and no request to another origin.
- Ship (`test/ship.test.js`, #68): registered, and available since #72; speed-response and turning tables, rudder rate, wave bob, a 36,000-step seeded determinism run, the shore and pier bump table (a pier through a test `isWater`), contact by `isWater` and not `distanceToShore`, and reset by checkpoint. `test/ship-reset-budget.test.js` (#77): a reset in place makes at most 16,000 world queries, counted and never timed, in worlds with no reachable open water (rocks, walls, the sea 2 km away) and goes home there; a world that answers by its own query count lands a worst-case spot on exactly 16,000 queries and, one query later, gives up at 14,360 instead; and on 300 seeded spots of the real coast and in fake worlds where the search fits, it picks the same pose as a frozen copy of the #68 search (`test/support/ship-reset-reference.js`). `test/ship-fuzz.test.js`: random helm with garbage values never leaves the world, never puts the hull on land, and afterwards, steering out to sea, always reaches open water within 120 s at 16 m/s (longer in proportion for a slower ship, #257). `test/ship-warmup.test.js`: the ship's spawn samples the shoreline once, and the first `distanceToShore` call in the loop does not
- Ship guidance (`test/ship-guidance.test.js`, #70, fake coast and docks): table-driven step tests, go-around, approach geometry and the arrow, the docking contact table (soft dock, hard by speed, hard by angle), bump and reset by checkpoint through `stepFlight`, a no-failure property over random states and a random helm, and the gauge zones. `test/ship-docking-flight.test.js` (real world and ship pads): every approach is open water and clears the other berths, the dock-approach reset is afloat, a dock-approach reset on the way into a target goes to the target's approach start even where a neighbour's dock is nearer (Big Ben at the probe point (-10070, -4805), Sydney 300 m out on its north approach) and the child then docks with no second bump, a scripted child following only the prompts and the HUD arrow docks softly at all four ship pads for seeds 1-3, and a child who comes in too fast bumps, goes round and then docks softly

**6. Input** (`test/input-map.test.js`)
- `keyboard map table: keys → ControlInput`
- `a held button ramps to ±1 over 0.3 s and returns to 0 on release`
- `merge: the larger magnitude wins per axis; the throttle slider is absolute; output is clamped`
- `toggles: flaps and gear flip once per press, not per frame held`

**7. Persistence** (`test/save.test.js`, with a fake `StoragePort` as an in-memory Map)
- `parseSave table`: null, `""`, `"{garbage"`, `{}`, valid v1, v1 with unknown stamp ids, `{v: 2}` from the future, stamps not an array → a safe `SaveV1` and the right `recovered` flag. Unknown ids are kept.
- `addStamp is idempotent and never removes a stamp` (property: for any sequence, the stamps only grow)
- `a corrupt raw save is copied to pqk_save_bak before the first write`
- `the backups are a rolling set of 3`, `backups are written oldest slot first`, `a write cut short after two copies keeps every copy and the next load collapses the duplicate`, `when the backup only reached memory the unreadable save stays on disk across a reload`, `the backup run stops at the first write that only reached memory, so the ring never loses more than a full rotation would drop`
- `storage that throws on read or write → an in-memory save, and the game continues`
- `vehicle choice`: a remembered available vehicle comes back through a fresh port; unknown, unavailable or garbage values are ignored; the key is `pqk_vehicle` and the stamp save is untouched

**8. i18n** (`test/i18n.test.js`). The first two are ported from the sibling's test.
- `both languages have the same keys` (the runtime check, in addition to compile time)
- `every Chinese character in the strings has zhuyin`
- `reading level: co-pilot prompts are ≤ 8 words in English and ≤ 12 Han characters in zh-TW`. The PRD assumption is made executable. An explicit allowlist covers the landmark facts.
- `t() interpolates {vars} and falls back to en, then to the key`

**9. View and shell**
- *Unit tests* (`test/view-budget.test.js`): these import the real vendored Three.js in Node, which works for geometry without a DOM. There is no mock.
  - `each landmark model ≤ 2,000 triangles, and terrain + landmarks + clouds ≤ 60,000`
  - `every LandmarkId has a model builder and an SVG icon`
  - `chooseTier: high at a 20 ms median, low above 33 ms`
  - The ground budget tests (`test/ground-budget.test.js`, `test/payload-budget.test.js`): the ground map size, detail and anisotropy per tier, the GPU bytes of the map and the detail texture, the paint's `heightAt` and noise work and a generous paint-time guard, and the gzipped payload of every shipped file (at most 400 KB).
- *E2E* (`e2e/*.spec.js`, Playwright, headless Chromium with SwiftShader WebGL, against `tools/serve.mjs`). Every step takes a screenshot, in the shape `/qa-e2e-test` reuses. The tests fly the low tier (the 1024² ground map) except one full-map test, `map-look.md` §6 (#267). The cockpit panel has `e2e/dashboard.spec.js` (it shows in the cockpit only and covers nothing; the radar agrees with the flight and the dials read it; the runway is above it on final) and, in Node, `test/cockpit-band.test.js` (the runway on final and the dock on approach stay above the panel's band).
  - **`happy path mission: start → airplane → mission → touch takeoff → cruise → fly-by → landing → stamp on passport after reload`**. Real taps on the start screen (zh-TW default). Takeoff uses the **real touch controls**: drag the throttle slider, hold the up button, tap gear, with the manual clock moved forward via the hook. This proves the input → sim → co-pilot → HUD wiring. Cruise and landing hand over to the **golden pilot** (`test/support/golden-pilot.js`, the same closed-loop controller the Node mission test uses) through `setPilot`. Then the test checks the fly-by celebration text, the soft touchdown and the stamp screen, reloads the page, and checks the stamp on the passport (real `localStorage`).
  - **`happy path ship: start → ship → mission → cast off → sail from the harbor → dock → stamp on passport after reload`** (`e2e/ship.spec.js`, #72). The ship card from the real registry; the cast-off with the real throttle slider; then the scripted ship child through `setPilot`. The co-pilot bubble's zh-TW prompt and the HUD speed gauge (role, reading, zone) are checked on the page at each step, not only the snapshot (#59); then the stamp on the passport once the ship has stopped in the berth, again after a reload, with no console error and no request to another origin.
  - **`pick the A350-1000, fly the mission to a stamp…`, `pick the ship and the ferry, sail to a dock for a stamp…`** (`e2e/models.spec.js`, vehicle models M5, #147). The same flows as the two happy paths above, started from a real non-default model card: `#flight[data-model]` and the snapshot's `modelId` name the model, the co-pilot bubble, HUD and target card are asserted at each step, and the remembered choice (`pqk_model_airplane`, `pqk_model_ship`) is read after a reload, with the airplane keeping its own model when the ferry is the ship's. The same file checks the model cards (≥ 48 px, a picture, a label, zhuyin ruby) and, for the A350-1000 and the ferry in every view, that the model's box (literal sizes in the test) is in frame in the page's real three camera (the snapshot's `rendered` matrices), with no console error and no request to another origin in both tiers.
  - `free fly starts in one tap and shows no target arrow`
  - `no network after first load`: block all routes after `load`, run for 30 simulated seconds, assert zero attempted requests (S1, S4).
  - `touch targets ≥ 48 px and every control has an icon and a label` (bounding boxes)
  - `language toggle: English text, and zhuyin ruby present in zh-TW`
- *Cross-core integration in Node* (`test/mission-golden.test.js`): `golden pilot completes takeoff → fly-by → soft landing → stamp award within 10 simulated minutes, deterministic across 3 seeds`. This test proves "finishable" before any browser runs.
- *Ship golden test* (`test/ship-golden.test.js`, #72): the scripted child (`test/support/ship-child.js`, shared with the docking flight test and the ship e2e), reading only the co-pilot's step and the HUD arrow, sails from the harbor spawn through the composition root's step order (`stepFlight`, `stepMission`, `saveStamp`, `flightOver`): undock, sail, a soft dock at the target and one stamp saved through the storage port, within 10 simulated minutes, for seeds 1-3 and every ship pad as the target (picked by `pickTarget` from the stamps already saved). Also: deterministic per seed, one stamp per landmark across vehicles, and the stamp rule (no stamp in free sail, none at a non-target pad, none on a second dock at the target after a dock-approach reset).

### Mocked vs real

| Thing | In unit tests | In e2e |
|-------|---------------|--------|
| Flight core, co-pilot, mission, world, i18n | real | real |
| Three.js | real (geometry in Node) | real, WebGL via SwiftShader |
| Clock | fixed `DT` steps | manual clock via `?test=1` hook (deterministic, no wall-clock sleeps) |
| Pilot input | scripted `ControlInput` streams | real touch/keyboard events for start and takeoff; golden pilot for cruise and landing |
| `localStorage` | fake `StoragePort` (Map) | real browser storage, including a reload |
| Network | n/a | real server, then blocked after load |
| Frame rate | not testable in CI; triangle budgets are the proxy | not asserted (SwiftShader is not a tablet); proven on a device in Slice 0 and in playtest |

## Delivery slices

Each slice is one future issue and one green PR. "After" lists only real dependencies.

| # | Slice | Story | After | Acceptance criterion |
|---|-------|-------|-------|----------------------|
| 0 | **Perf spike**: `spike/three.html`, fps meter, run on the target tablet, decision recorded in this doc | perf metric | none (parallel to 1) | Median and p5 fps for `high` and `low` recorded with a photo of the device screen; decision rule applied |
| 1 | **Contracts** *(contract-first)*: `types/contracts.d.ts`, both tsconfigs, `package.json` with lockfile, stubs for every module returning neutral values, registry, `strings.js` key skeleton with zhuyin port, `landmarks.js` data (ids and positions), `Dockerfile` and `compose.yaml`, `test.yml` running `tsc`×2 and `node --test` | all | none | `docker compose run check` and CI are green; contract-conformance, core-purity and no-escape-hatch tests pass against the stubs |
| 2 | **Pages deploy pipeline**: `deploy.yml` (whitelist copy, gated on the check job), `.nojekyll`, placeholder `index.html` with the import map loading vendored Three.js; one-time repo-scoped API call to enable Pages with the workflow build type (a new repo's first deploy fails without it) | S1 (static, no accounts) | 1 | Push to `master` publishes; the Pages URL loads with no console errors and no non-same-origin request |
| 3 | **Walking skeleton**: flat terrain, runway, box plane, cockpit camera, keyboard throttle and pitch, real `airplane.step` ground roll and liftoff, fixed-step loop | S3 core, S4 minimal | 1 | Locally and on Pages: throttle up, pull up, and the ground falls away; `airplane.test.js` liftoff and determinism tests pass |
| 4 | **Start screen**: vehicle cards (ship and rocket "coming soon", disabled), Mission and Free fly buttons, language toggle saved in `SaveV1` | S1 | 1 | One tap from mode to flight screen (stub flight OK); e2e `free fly starts in one tap` passes with a stub |
| 5 | **Co-pilot engine**: generic state machine, hints, checkpoints, no-failure property, co-pilot bubble UI | S3, S6 engine | 1 | Engine tests pass with a fake 3-step script |
| 6 | **Persistence + passport + full bilingual strings**: `save.js`, `storage.js`, passport screen, all zh-TW and English strings with zhuyin coverage | S7 | 1 | `save.test.js` and `i18n.test.js` pass; passport renders stamps from a seeded save |
| 7 | **Cockpit controls**: touch slider, hold buttons, flaps and gear toggles, keyboard fallback, level assist, no stall, ceiling and world-edge assist | S2 | 3 | Input-map and no-stall/level tests pass; e2e touch-target test passes |
| 8 | **Guided takeoff**: airplane takeoff script, gauges with zones, bump on going off the runway with reset | S3 | 3, 5 | Takeoff script and bump tests pass; a child-path manual check on Pages |
| 9 | **World and sun**: height-field terrain, 8 landmark models, clouds, sky dome, `sunAt` day cycle, sun-icon presets, quality tiers | S4 | 3 | World, sun and view-budget tests pass; spike thresholds hold on the device with the real scene |
| 10 | **Cruise and landmark**: mission module, target card with picture and arrow, fly-by celebration and fact, free fly without a mission | S5 | 3 | Mission tests pass; fly-by fires in a seeded Node run |
| 11 | **Guided landing**: landing script, glide path marker and runway outline, `classifyContact`, soft and hard touchdown, go-around, landing golden pilot (spawned on approach) | S6 | 3, 5 | Landing-script, contact-table and go-around tests pass; the golden pilot lands softly from approach in 3 seeds |
| 12 | **Happy-path mission e2e + full-mission golden test**: stamp award wiring and `e2e/mission.spec.js` with screenshots | S1–S7 | 4, 6, 7, 8, 9, 10, 11 | The `happy path mission` e2e and `mission-golden.test.js` pass in CI, and the e2e job gates `deploy.yml` |

**Parallelism.** After Slice 1 merges, slices 2, 3, 4, 5 and 6 can all start at once, and Slice 0 runs from day one. After Slice 3, slices 7, 9 and 10 run in parallel, and 8 and 11 also need 5 (already in flight).

**Longest remaining chain: `1 Contracts → 3 Walking skeleton → 11 Guided landing → 12 Happy-path e2e`** (3 links). Each edge is real:
- **1 → 3:** the skeleton implements `VehicleModule` and `StepContext` and runs inside the type gate the contract slice sets up. Without them, it would invent its own shapes.
- **3 → 11:** touchdown classification and approach spawns extend the same `dynamics.js` state model and ground-contact code that the skeleton creates (ground roll, `onGround`, terrain query). Landing cannot be written before an airborne plane exists.
- **11 → 12:** the happy path ends in a soft landing, which awards the stamp. The e2e and the full-mission golden test cannot pass until landing works. Slice 12 is a fan-in of every story, but only this edge sits on the critical path, because 11 is the longest predecessor.

Slice 0 is not on the chain. Only its outcome can change Slice 9 (tier defaults or billboard landmarks), and it finishes long before Slice 9 starts.

## Deviations from the default stack

| # | Deviation | Justification | Containment |
|---|-----------|---------------|-------------|
| D1 | **No backend, so no protobuf/gRPC/grpc-gateway** | Client-only static app: no accounts, no network after load, no tracking (PRD Q4, out of scope). There is no service boundary to describe | Seams are typed by `types/contracts.d.ts` and checked by `tsc`. If a backend ever appears (P2 parent view with cloud sync is explicitly out of scope today), it starts with a `.proto` per the default stack |
| D2 | **Plain JS (ESM) + JSDoc instead of `.ts` source** | Binding Q4 "no build step"; matches the sibling; Pages serves the source as-is | The same `tsc` strict gate in CI (`checkJs`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`); contracts in real `.d.ts`; a test bans `@ts-nocheck`, `@ts-ignore` and exported `any` |
| D3 | **No Next.js/React/Tailwind**: vanilla DOM UI, plain CSS, Three.js canvas | No server rendering or routing to use; a canvas game loop gains nothing from React reconciliation; Tailwind needs a build or a CDN (network) | UI is limited to `js/ui/**` and fewer than 6 screens; `css/style.css` plus the sibling's `zhuyin.css` |
| D4 | **Docker for dev and CI only, not the deployable** | The deployable is static files on GitHub Pages; a container adds nothing in production | One dev `Dockerfile` (Playwright base) and three compose services; the deploy workflow does not use Docker |
| D5 | **No zod: hand-written typed parsers** | Q4 allows exactly one vendored runtime library (Three.js), and there is no build step to bundle zod from npm | Only two runtime inputs (`localStorage` and the URL query), Each `localStorage` key has one parser: `parseSave` for `pqk_save`, `loadVehicle` for `pqk_vehicle` and `loadModel` for `pqk_model_airplane` and `pqk_model_ship`. The query has one shared reader for `mode` and `model`, `startFlags`; `test`, `ship` and `tier` are read where they are used (the Contracts row), and each reader accepts only its known values. `parseSave`, `loadVehicle` and `loadModel` have table tests of malformed inputs, and `startFlags` a flag table; `tierFlag` is tested in `test/view-budget.test.js`, `testRegistry` in `test/test-registry.test.js`, and `?mode=` with `?test=1` runs through `test/view-main-loop.test.js`. i18n data is first-party code, checked at compile time and in tests. See the open decisions |
| D6 | **A third-party runtime library (Three.js), against the sibling's "none" rule** | Owner-accepted in Q4: a convincing 3D world is the core value | Vendored and pinned with its license; `import 'three'` is allowed only in `js/view/**`, enforced by `tsconfig.core` (no three types) and the import-scan test |
| D7 | **ES modules + import map instead of the sibling's IIFE globals** | Current Three.js releases ship as ES modules only; ESM also lets `node --test` import core files directly | Everything is ESM, so module styles are not mixed; the `zhuyin.js` engine is ported unchanged except for its export line |
| D8 | **Playwright e2e in CI** | No equivalent exists in the sibling; needed to prove the happy path with screenshots | A dev dependency only, run in the pinned Playwright image |

## Rejected alternatives

- **Plain Canvas 2D or CSS 3D, no library.**
  - CSS 3D works in the sibling for one cube of 162 squares. A world needs a depth-buffered, perspective-correct ground plane, lighting that changes with the sun, and hundreds of polygons. Hundreds of transformed DOM nodes stutter on iPad Safari.
  - A hand-written WebGL or Canvas rasterizer would be more code to own than vendoring Three.js, and slower to make look good.
  - It stays as the measured fallback in Slice 0's decision rule, not the plan.
- **Babylon.js, PlayCanvas, or Cesium/real-map globes.**
  - Babylon.js is several times larger than Three.js and brings engine features (physics, GUI, inspector) we don't use. PlayCanvas is built around its hosted editor.
  - Cesium and other real-map approaches need streamed tiles, network and API tokens. The PRD rules them out (S4, out of scope: no real map data) and they break "no network after first load".
- **Next.js (or a Vite) SPA with TypeScript.** It needs a build step (against Q4) and a Node deploy toolchain. Next.js server features would go unused on Pages. React adds a second rendering model next to the Three.js frame loop, with no benefit for a handful of screens.
- **TypeScript source plus esbuild.** It gives the same type safety as D2, but adds a build to deploy and diverges from the sibling. It is the planned move at 10x (below), not now.
- **A physics engine (cannon-es, Rapier).** Our "no stall, gentle bump, level when released" rules are easier to guarantee in a ~200-line arcade model than by taming a rigid-body solver. It would also be a second runtime library.
- **Vitest instead of `node --test`.** It adds a dependency and its config for features we don't need. Table-driven tests are a plain `for` loop.

## What would change at 10x

- **10x landmarks and regions (P1):** the analytic terrain and procedural models stop scaling. We would need chunked terrain with LOD, modeled assets (glTF plus the vendored `GLTFLoader`, a second file of the same library) and on-demand loading. That conflicts with "everything at startup", so we would need a service worker to keep the offline promise.
- **10x code size (about 30k lines) or more contributors:** JSDoc becomes the bottleneck. Move to `.ts` source with esbuild in the deploy workflow; the strict `tsc` gate carries over unchanged. Reopen Q4 with the owner first.
- **More vehicles:** no structural change. Ship and rocket add a module, a guidance script and a mesh builder; the registry conformance test covers them automatically. A rocket "orbit" may need a different `WorldQuery` (a sphere). The contract allows that because `step` receives `ctx.world`.
- **10x players:** no change. The site is static on a CDN, and there is no server, state or cost that grows with users.
- **Voice co-pilot (P1):** `speechSynthesis` behind a `Speaker` port next to `CopilotLine`. Each line already carries a `StringKey`, so it needs no new data.

## Open decisions for the owner

Each decision has a default. The default applies unless the owner says otherwise before Slice 1 merges.

1. **zod vs hand-written parsers (D5).** Default: hand-written parsers, keeping Three.js as the only library. Alternative: also vendor `zod/mini` (one ESM file, a few KB) for the two runtime inputs.
2. **Spike device and who runs it (Slice 0).** Default: a 3-year-old iPad (9th gen class) in Safari, run by the owner. This needs a physical device; CI cannot measure it.
3. **Free fly start.** Default: start on the runway with takeoff prompts only, then silent. A soft landing there gives praise but no stamp. Alternative: start in the air over home.
4. **Final landmark list (PRD open question).** Default: Taipei 101, Eiffel Tower, Pyramids, Statue of Liberty, Mt. Fuji, Great Wall, Sydney Opera House, Big Ben. All are procedural low-poly with hand-made SVG icons.
5. **Day cycle.** Default: a 6-minute day that loops through a short twilight and never reaches night. Night stays P1 with weather.
