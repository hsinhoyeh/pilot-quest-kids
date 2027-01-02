# Design: building crash (hitting a landmark or a harbor building)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Stack:** unchanged from [`kid-pilot-sim.md`](kid-pilot-sim.md), the project's accepted stack: static ES modules on GitHub Pages from `master`, no build step, JavaScript (ES2022) with JSDoc and `.d.ts` contracts checked by `tsc --noEmit` (strict, `checkJs`, two configs: `tsconfig.core.json` without DOM or three, `tsconfig.json` with both), Three.js r170 vendored, `node --test`, Playwright e2e, no runtime network after load.
**PRD:** [`docs/product/building-crash.md`](../product/building-crash.md) (accepted by the owner 2027-01-01, merged as `eb9e5b6`). Its stories, Decided table and assumptions are binding.
**Extends:** [`kid-pilot-sim.md`](kid-pilot-sim.md) (components 2, 3, 5 and 9: the fixed-step cores, `resetAfterBump`, the world query, the co-pilot, the mission and fly-by, the golden pilots) and [`vehicle-models.md`](vehicle-models.md) (every model's own size, the guard suites, the default-unchanged fingerprints). It keeps clear of [`map-look.md`](map-look.md) (sprint #231) and [`cockpit-dashboard.md`](cockpit-dashboard.md) (sprint #242) where it can, and marks every file it shares with them. This doc adds to those designs and replaces no part of them.
**Next PRDs it leaves a seam for:** [`sound-effects.md`](../product/sound-effects.md) (the crash sound) and [`submarine.md`](../product/submarine.md) (the sub's treasures reuse this collision as a gentle bump).

## Problem

Nothing in the world is solid except the ground and the shore. The plane flies through Taipei 101, the Eiffel Tower and every other landmark model, and a ship's hull can swing into the lighthouse. The owner asked for a crash (2027-01-01), and #38 records the same gap from the fly-by side: the fly-by ceiling is 300 m, Taipei 101 is 312 m and the Eiffel Tower 296 m, so a fly-by can pass through a model. The first PRD forbids a game over, so a crash has to be a short cartoon moment followed by a gentle restart that keeps the mission. The design has to add collision without changing a single recorded step of today's default runs, and without tunnelling at the plane's top speed.

## Requirements the design is held to

| Source | Requirement | Where it lands |
|--------|-------------|----------------|
| Story 1 | The eight landmark models, the terminal and the lighthouse are solid; touching crashes, clear does not; tested per model just inside and just outside | Plain-data solids in `js/world/buildings.js`, checked against the drawn meshes by a two-sided guard (decision 1); `test/building-touch.test.js` per building and vehicle model |
| Story 1 | Every airplane and ship model, each with its own size | The vehicle's body is its model's declared mesh box, `cameraOffsets.bounds`, turned by heading, pitch and bank (decision 2) |
| Story 1 | The ground, runway, water and docks behave as today | Collision is a stage in `stepFlight` after the vehicle step, and only on a step with no bump; the vehicle cores are not edited (decision 3) |
| Story 2 | Shake, puff of smoke and stars at the hit point, a bilingual "oops" naming what was hit, a sound hook | `js/view/crash-puff.js`, a pure `crashMoment` in `js/app/crash-moment.js`, one string per building with zhuyin, a `crash` `SimEvent` on a flight-events emitter (decision 4) |
| Story 2 | Restart a fixed distance back, facing the current target; plane airborne at a safe height and speed, ship on open water; mission, stamps and target kept | `VehicleModule.restartAfterCrash` per vehicle (decision 3); the mission is not touched |
| Story 2 | Never restarting inside another building, the ground or the shore | By construction plus `test/crash-restart.test.js` (fuzz over every building, every model, many crash poses) |
| Story 3, #38 | The fly-by is possible at every landmark without touching the model, as easy as today; scripted pilot finishes with no crash | Fly-by data unchanged, proven by geometry per landmark and by the golden pilot at every landmark (decision 5) |
| vehicle-models.md | Default-unchanged fingerprints stay byte-identical | Measured clearance of every recorded run from every building; probes never call `stepFlight` (decision 3) |
| kid-pilot-sim.md | 30 fps budget, ≤ 60,000 triangles, no network | ≤ 200 triangles for the puff, built once; per-step collision work counted, not timed (decision 2) |
| Later phases | P1 near-miss warning, P2 town buildings: a seam, not built | The collision module is generic over a list of collidables (see "Seams") |

## What the models look like (measured)

Measured on `eb9e5b6` by building the real meshes in Node with the vendored three.js (the same way `test/view-budget.test.js` does), in sim axes, relative to the pad centre on the ground (every pad is flat at 0 m):

| Building | Drawn parts | Top (m) | Farthest from centre (m) | Notes |
|----------|-------------|---------|--------------------------|-------|
| Taipei 101 | 11 | 312.0 | 40.0 | podium, 8 flared square sections, top, a 2 m spire from 262 m |
| Eiffel Tower | 9 | 296.0 | 55.8 | 4 legs leaning inward (an arch about 56 m wide at the ground), 2 platforms, 2 square shafts, spire |
| Pyramids | 3 | 140.0 | 361.5 | three square pyramids, the far corner of the second one 361.5 m out |
| Statue of Liberty | 15 | 205.6 | 55.0 | pedestal, robe, body, head, crown spikes, arm, torch |
| Mt. Fuji | 2 | 241.0 | 320.0 | a 16-sided cone and a snow cap |
| Great Wall | 14 | 56.0 | 304.4 | 5 towers with roofs, 4 yawed wall sections |
| Sydney Opera House | 7 | 110.0 | 145.3 | podium and 6 scaled quarter-sphere shells |
| Big Ben | 12 | 246.0 | 28.3 | tower, belfry with clock faces, roof, spire |
| Harbor terminal | 2 | 14.0 | | a box 35 × 12 × 100 m with a roof, 60 to 97 m inland of the waterline |
| Lighthouse | 4 | 25.2 | | a 6 m square tower, 5 to 11 m inland of the waterline at the quay's south end (z −5,653 to −5,647) |

The ship's stage also draws the four ship-pad landmark models (Sydney, Liberty, Big Ben, Taipei 101) 250 m inland (x = −9,800), and the plane's stage draws no harbor at all (`VEHICLE_MODELS[id].harbor` is false for every aircraft).

## Design

### The idea in one paragraph

The world layer gains **buildings as plain data**: each building is a short list of convex solids (oriented boxes and N-sided vertical frusta, matching the drawn parts), a bounding cylinder for a cheap first check, a name and its "oops" string key. A pure **collision module** tests the vehicle's body, its model's declared mesh box turned by its attitude, against those solids once per fixed step. `stepFlight`, which already runs the vehicle step, the co-pilot and the bump reset in one place, gains one branch: on a step with no bump, a hit becomes a `crash` event, the co-pilot keeps its step and says the building's "oops" line, and the vehicle's own `restartAfterCrash` puts it a fixed distance back, facing the target. The mission is never touched. The composition root then holds the frozen crash pose for a moment while the view shakes the camera and plays a puff of smoke and stars at the hit point, and the crash event goes out on a small emitter the sound work will subscribe to.

```mermaid
flowchart TB
  subgraph Core["Pure core (tsconfig.core: no DOM, no three)"]
    BLD["world/buildings.js<br/>BUILDINGS data, buildingsFor(vehicle)<br/>(lazy, memoised)"]
    WQ["world/terrain.js WORLD<br/>+ buildings: buildingsFor"]
    COL["core/collide.js<br/>bodyOf(bounds, state), firstHit(buildings, body)<br/>broad phase + face-normal SAT"]
    RP["vehicles/airplane/crash.js<br/>vehicles/ship/crash.js<br/>restartAfterCrash"]
    CP["core/copilot.js<br/>+ copilotAfterCrash"]
    BLD --> WQ
  end
  subgraph App["App (pure step order + shell)"]
    FL["app/flight.js stepFlight<br/>step → (bump? existing path) : crash check → restart"]
    CM["app/crash-moment.js<br/>hold, shake, puff timing (pure)"]
    FE["app/flight-events.js<br/>on(type, fn), emit(events)"]
    MAIN["app/main.js<br/>hold frames, bubble, emit"]
  end
  subgraph View["View (three)"]
    PUFF["view/crash-puff.js<br/>≤ 200 triangles, built once"]
    SC["view/scene.js + stage.js<br/>FrameModel.crash → puff"]
  end
  WQ --> FL
  COL --> FL
  RP --> FL
  CP --> FL
  FL --> MAIN
  CM --> MAIN
  MAIN --> FE
  FE -. "sound PRD subscribes 'crash'" .-> SOUND["(later) sound"]
  MAIN -->|FrameModel.crash, shaken camera| SC --> PUFF
```

### Decision 1: the collision data

**Where:** `js/world/buildings.js`, under `tsconfig.core.json`. It imports `LANDMARKS`, `SHIP_PADS` and `HARBOR`, never three or view code. `WORLD` (in `terrain.js`) gains one member, `buildings: buildingsFor`. `buildingsFor` is a function declaration that builds and freezes its lists on first call, so the import cycle it closes (`terrain.js` → `buildings.js` → `ship-pads.js` → `terrain.js`) never reads a binding before it is initialised: ESM initialises function declarations before any module body runs.

**Shape of the data** (contract slice C0; `types/contracts.d.ts` stays the source of truth):

```ts
/** What a crash can name: a landmark (inland or on a ship pad) or a harbor building. */
export type BuildingName = LandmarkId | 'terminal' | 'lighthouse';

/** A convex solid in sim axes (x east, y up, z north), metres, relative to the building's ground centre. */
export type Solid =
  | { readonly kind: 'box'; readonly c: Vec3; readonly half: Vec3;
      readonly rot?: { readonly x: number; readonly y: number; readonly z: number } } // Euler XYZ, radians, sim axes
  | { readonly kind: 'frustum'; readonly c: Vec3;          // base centre
      readonly h: number; readonly r0: number; readonly r1: number; // circumradius at base and top; r1 0 = cone
      readonly sides: number; readonly yaw: number;         // N-gon placed as three's CylinderGeometry places it
      readonly tilt?: { readonly x: number; readonly z: number } };

export interface Building {
  readonly id: string;                 // unique: 'taipei101', 'pad-taipei101', 'lighthouse' …
  readonly name: BuildingName;         // what the "oops" line names
  readonly crashKey: StringKey;        // crash_taipei101 … crash_lighthouse
  readonly pos: Vec3;                  // ground centre in the world
  readonly bound: { readonly r: number; readonly top: number }; // vertical cylinder round every solid
  readonly solids: readonly Solid[];
}

export interface WorldQuery {
  // … unchanged members …
  /** The solid buildings a vehicle can hit: exactly what its stage draws. Missing: nothing is solid (test fakes). */
  buildings?(vehicle: VehicleId): readonly Building[];
}
```

**Which buildings each vehicle gets: solid exactly where drawn.** `buildingsFor('airplane')` is the eight landmarks. `buildingsFor('ship')` is the eight landmarks, the terminal, the lighthouse and the four ship-pad models (the same solids moved to the pad). `buildingsFor('rocket')` is empty. A view test pins the rule against the stage: for every model id, `VEHICLE_MODELS[id].harbor` is true exactly when its vehicle's list holds the terminal, the lighthouse and the pad models. The plane's world draws no harbor today, so it has nothing there to hit (owner question 1). Test fakes of `WorldQuery` do not declare `buildings`, so every existing test that flies in a fake world is untouched.

**How closely the solids follow the drawn model.** Each drawn part becomes the same convex solid, with the same numbers: the drawn parts are already boxes and N-sided frusta (three's `CylinderGeometry` / `ConeGeometry` with 4, 6, 10 or 16 sides, placed with `rotateY`), so the solid is the part itself, not an approximation. The exceptions are the curved or decorative parts, each enclosed by the fewest convex solids that contain it:

| Building | Solids | Tolerance T (solid beyond the drawn surface, at most) | Approximated parts |
|----------|--------|------------------------------------------------------|--------------------|
| Taipei 101 | 11 (the 8 flared sections each their own square frustum) | 0.5 m | none |
| Eiffel Tower | 9 (the 4 legs as tilted boxes, so the arch between them stays open) | 0.5 m | the 6-sided spire as its own frustum |
| Pyramids | 3 square frusta with r1 = 0 | 0.5 m | none |
| Statue of Liberty | 9 | 4 m | head (a 10-sided frustum pair round the sphere), the 7 crown spikes (one ring frustum), arm and torch (tilted boxes round the cylinder and cone) |
| Mt. Fuji | 2 16-sided frusta | 0.5 m | none |
| Great Wall | 14 | 0.5 m | none |
| Sydney Opera House | 13 (podium box, then per shell a box up to 41 % of its height and a frustum tangent to the dome at 45° above) | 8 m | the 6 quarter-sphere shells |
| Big Ben | 4 (belfry grown to half 21 m to hold the clock faces and hands) | 1 m | clock faces and hands |
| Terminal | 2 boxes (hall and roof) | 0.5 m | none |
| Lighthouse | 1 box 6 × 24 × 6 m from 1.2 m | 0.5 m | none |

**They cannot drift: the two-sided guard.** `test/building-shapes.test.js` builds the real drawn meshes in Node (`LANDMARK_BUILDERS`, `buildHarbor`, placed exactly as `buildLandmarks`, `buildShipPadLandmarks` and the stage place them, three's z flipped to sim z) and checks, per building:
- **no pass-through**: every drawn vertex is inside the building's solids, within 0.25 m;
- **no phantom**: every corner of every solid is within the table's T of the drawn surface (point-to-triangle distance over the real mesh);
- the bounding cylinder holds every solid; the pad copies equal the landmark's solids moved to the pad.

This is the pattern `ground-layout.js` already uses for the quay's box ("as `js/view/harbor.js` draws it"): the numbers live twice, and a test that reads both makes a change on one side alone fail CI. A model re-shaped in the view without its solids fails "no pass-through"; a solid left behind fails "no phantom".

### Decision 2: the test (vehicle body, per-step check, cost)

**The body is the model's own mesh box.** Every registry module already declares `cameraOffsets.bounds`, "a box round everything the mesh draws" in the mesh's frame (x right, y up, nose along −z), and `test/model-bounds.test.js` already proves the box contains the real mesh of every model. `bodyOf(bounds, state)` turns it into an oriented box in sim axes with the view's exact transform (`scene.js`: position `pos`, Euler order YXZ, rotation `(pitch, −heading, −bank)`, z flipped). So the A380's body is 20 × 9 × 20 m banked with the plane, the tug's 12 × 15.5 × 30 m, and a `test/collide-body.test.js` case compares the eight corners with three's `matrixWorld` for a table of poses, so the body cannot drift from where the mesh is drawn either.

**The test is a face-normal separating-axis test, per fixed step, in the core.** `js/core/collide.js` (core tsconfig):
- `compile(building)`: once per building at first use, each solid becomes its vertices, face normals and offsets (pure arithmetic from the data; a box has 8 vertices and 6 faces, a 16-sided frustum 32 and 18).
- `firstHit(buildings, body, count?) → { building, solid, at } | null`:
  1. **broad phase**: skip a building when the horizontal distance from its centre to the body's centre is more than `bound.r` plus the body's half diagonal, or the body's lowest point is above `bound.top`;
  2. skip a solid whose axis-aligned box misses the body's;
  3. **narrow phase**: the body and the solid are separated if they do not overlap when projected on any face normal of the solid or any of the body's three axes. If none separates them, it is a hit. `at` is the body's centre clamped into the solid's box, a point on or in the building next to the vehicle, where the puff goes.
- The edge-by-edge axes of a full SAT are left out on purpose: without them the test is exact off every face (where the just-outside tests probe) and can report a hit slightly early near an edge or corner of the building, at most by the body's half diagonal and in practice a few metres. For a child that reads as a cushion, never as a pass-through.

**No tunnelling: the step bound.** The plane moves exactly along its nose (no sideslip: `x += sin h · v cos θ · dt`, `y += v sin θ · dt`), so in one step it moves along its body's longest axis. At the top speed of a sustained dive, 140.8 m/s (`kid-pilot-sim.md` component 2), that is 2.35 m per step. To pass through a solid in one step it would have to move farther than its body's length along the nose (at least 8.5 m, the propeller plane) plus the solid's thinnest width (at least 2.6 m, the Eiffel spire): 11.1 m. A ship moves at most 20 m/s, 0.33 m per step. So a discrete test on every fixed step cannot tunnel, and no swept test is needed. The 5-steps-per-frame cap does not matter, because every fixed step is tested. `test/collide.test.js` pins the bound from the data (`maxStepMove < minBodyLength + minSolidWidth`, computed from every model and every solid), so a faster vehicle or a thinner spire later fails the test rather than tunnelling quietly; `test/crash-flight.test.js` also flies every aircraft model at 141 m/s into the two thinnest spires from 24 bearings and sees a crash every time.

**Cost per step (budget counted, never timed,** as the ship reset budget #77 does). Far from every building the check is one horizontal distance per building: 8 for the plane, 14 for the ship. Inside a bounding cylinder it tests at most that building's solids (14, the Great Wall) on at most 21 axes each, each axis a handful of multiply-adds plus up to 32 vertex projections. The budget, asserted with the optional `count` argument in `test/collide.test.js`: at most 14 broad-phase checks per step, plus at most 14 × 21 = 294 axis tests for a building whose cylinder the body is inside. The cylinders stand far enough apart that even the cruise ship's body is never inside two at once (the closest pair, the lighthouse and the terminal, are 165 m apart). That is well under a microsecond of arithmetic per axis, tens of microseconds in the worst step, against a 16.7 ms frame.

### Decision 3: the crash in the step pipeline, the restart and the default-unchanged proof

**Where the crash is found: a stage in `stepFlight`, not inside the vehicle steps.** `stepFlight` (`js/app/flight.js`) keeps its signature. After `module.step`:
1. If the step emitted a `bump`, the existing bump path runs exactly as today, and no building check is made. The ground, the runway, the shore and the docks therefore keep their behaviour and their precedence: on a step where a ship's hull touches land and its box touches the lighthouse, it is the shore bump.
2. Otherwise, if the world declares `buildings`, the module declares `cameraOffsets` and `restartAfterCrash`, and `firstHit(world.buildings(module.id), bodyOf(bounds, out.state))` finds a building, the step is a **crash**:
   - events: the vehicle's events plus `{ type: 'crash', what: building.name, at }`;
   - co-pilot: `copilotAfterCrash(copilot, module.guidance, tick)` (new, in `copilot.js`): the same step, its wait timer restarted (hint level 0, no wrong hint), and the lines `[{ key: building.crashKey, kind: 'hint' }, prompt of the current step]` (only the "oops" line once the script is finished). There is no rewind: a crash is not keyed by the checkpoint, because the restart is not;
   - state: `module.restartAfterCrash(out.state, hit, ctx.world, mission)`;
   - input: `NEUTRAL_INPUT` (the held controls are let go, as after a bump);
   - the return gains `crash: { hit, pose }`, where `pose` is the state entering the step (the last pose clear of the building), for the view's frozen moment. `bumped` stays false.
3. The mission is never passed anywhere it could change. `stepMission` then runs on the restarted state as it does after a bump; the restart is outside every fly-by ring and above every ceiling (below), so it cannot fly by or dock on its own.

The new `SimEvent` member is `{ readonly type: 'crash'; readonly what: BuildingName; readonly at: Vec3 }`. `copilotStep` reacts only to `bump`, `stampAward` only to `docked` and `touchdown`, so nothing else reads it. `VehicleModule` gains `restartAfterCrash?(s: S, hit: CrashHit, world: WorldQuery, mission?: MissionState | null): S`, optional like `cameraOffsets`; the conformance test requires it on every registry module, and a module without it (the rocket) simply has no building collision.

**Restart pose rules.** Both vehicles start from the same two numbers: the building's centre `C` and the direction `b` from `C` to the vehicle's centre on the ground plane (the side it came from; the reverse of the heading when the centres coincide).

*Airplane* (`js/vehicles/airplane/crash.js`, closed over the model's tuning like the dynamics):
- position: `C + b · (bound.r + 500 m)`, so 528 m from Taipei 101's axis and 862 m from the Pyramids' centre: always outside the 400 m fly-by ring;
- height: `max(heightAt + recoverHeight, maxHeight + recoverMargin)`, today's cruise-reset rule (#40): at least 430 m, 118 m above the tallest building (312 m) and at least 50 m above any hill, so a level plane cannot hit anything whichever way it turns;
- speed and attitude: `recoverSpeed` (46 m/s), level, gear down, as the cruise reset;
- heading: toward the target card's arrow target, `arrowTarget(mission, state)` (the landmark, the far end of the approach corridor, or the runway); in free fly, away from the building (`b`);
- world edge: the point must lie at least `edgeZone(recoverSpeed) + 200 m` (1.2 km) inside the edge, so the edge assist does not bank at once; if it does not, `b` is turned toward the world centre in 15° steps, alternating sides, and the first point that passes is taken. Every building stands within 8.6 km of the centre, so some candidate always passes (tested).

*Ship* (`js/vehicles/ship/crash.js`):
- start point: `C + b · (bound.r + 150 m)`; from there the existing bounded open-water search (`openPose`, exported from the ship dynamics factory, unchanged inside, at most 16,000 `isWater` queries, #77) moves it the least distance to open water (sea all round the hull plus 40 m) and picks a heading with a clear run;
- heading: toward the ship's arrow target (`shipArrowTarget`) when that heading also has a clear run of at least 200 m, else the search's heading; in free sail, the search's heading;
- the pose must also be more than 60 m from every dock, so a restart can never count as a soft dock; a failing candidate turns `b` in 30° steps as for the plane; if nothing is found the ship goes home (`world.harborSpawn`), as a bump reset does;
- stopped, rudder centred, throttle idle.

*Both* are checked against every building and the ground or shore by the same `firstHit` and `isWater` in `test/crash-restart.test.js`; the airplane's is safe by construction (height), the ship's by the 40 m open-water margin (the lighthouse is 5 m inland, so any restart is at least 45 m from it).

**The mission, the stamps and the target are kept** because `stepFlight` never returns a changed mission and the restart only moves the vehicle. A crash after the fly-by keeps `flownBy`, and the plane restarts facing the corridor.

**Why the default-unchanged fingerprints stay byte-identical** (`test/models-fingerprint.test.js` and `test/models-fuzz-fingerprint.test.js`, fixtures recorded on `9143a89`, the golden airplane runs again on #271, run unedited):
1. **The vehicle cores are not edited.** `dynamics.js` gains only an export of the ship's existing `openPose`; no expression in any step function changes. The boundary probes call `plane.step` and `ship.step` directly, never `stepFlight`, so they cannot see a building at all.
2. **No recorded run comes near a building.** Measured on `eb9e5b6` with a conservative stand-in (the body as a sphere of its mesh box's half diagonal, every drawn part as its axis-aligned box, so anything the real test can hit, this stand-in hits first): the three `mission-golden` seeds (all to Taipei 101) stay at least 186 m clear, the four `ship-golden` runs at least 90 m, and the nine fuzz scenarios at least 164 m (the closest is the harbor ship to the terminal; the plane runs at least 935 m). So the crash branch never runs, and every recorded step returns exactly what it returns today.
3. **The hashed record does not change shape.** The fuzz record hashes named fields (`input`, `state`, `events`, `copilot`, `lines`, `bumped`, `held`, mission, gauges, camera); `stepFlight`'s new `crash` field is not one of them, and `events` gains a `crash` only on a crash step. `cameraPose` does not read buildings (#161 is not fixed here).
The fingerprint fixtures are not re-recorded. If a later shape change moved a solid into a recorded path, those tests fail, which is the point.

Every existing reset is also already clear of every building (cruise reset at ≥ 430 m, runway start, approach start in the corridor with no building, the ship's open-water reset), pinned by a table in `test/crash-restart.test.js`, so a bump reset can never land inside a building and then crash.

### Decision 4: the cartoon crash

**The moment, in the shell.** The sim does not pause on its own: `stepFlight` restarts the vehicle on the crash step, like a bump. The composition root shows the crash first. A pure reducer in `js/app/crash-moment.js` (app tsconfig, no DOM) owns the timing:
- `startCrash(crash) → moment`, `advanceCrash(moment, dt) → moment | null`, with `CRASH_HOLD_S = 1.2`;
- `crashShake(t) → Vec3`, a deterministic camera offset (sums of sines at fixed frequencies, no `Math.random`), 0.8 m at the start in the outside views and 0.15 m in the cockpit, decaying to 0 by 0.5 s;
- `puffAt(t) → { scale, opacity, spin }` for the view.

`main.js`, while a moment is active, runs no fixed steps (the accumulator's time is spent on the moment, so the manual test clock's `advance` consumes it the same way), draws the frozen `crash.pose` with the shaken camera, and passes `FrameModel.crash = { at, t }`. When the moment ends it shows the restarted state with an exact camera cut (`follow = null`, as after a bump). The co-pilot bubble shows the "oops" line and then, after `BUMP_SHOW_S` (1.5 s), the repeated prompt, exactly as the bump card works today.

**The puff, in the view.** `js/view/crash-puff.js` builds one group once per stage: six low-poly puffs (`IcosahedronGeometry`, detail 0, 20 triangles each) and five flat five-pointed stars (8 triangles each), 160 triangles, unlit `MeshBasicMaterial` (grey-white puffs, yellow stars) with opacity. It is hidden until `FrameModel.crash` is set, then placed at `at`, scaled and faded by `puffAt(t)`, stars spinning. No textures, no images, no new files to load. The stage adds it (`stage.js`, one line) so `test/view-budget.test.js` counts it: the worst scene today is 59,244 triangles (the 747 on the high tier), so 160 more leaves 596 under 60,000. A new case caps the puff at 200.

**The "oops" line.** One string per building name, so the line needs no run-time interpolation and stays a typed `StringKey` with zhuyin checked by the existing `i18n.test.js`: `crash_taipei101` "Oops! We hit Taipei 101!" / "哎呀！撞到台北101了！", `crash_eiffel`, `crash_pyramids`, `crash_liberty`, `crash_fuji` ("Oops! We hit Mt. Fuji!" / "哎呀！撞到富士山了！"), `crash_greatwall`, `crash_sydney`, `crash_bigben`, `crash_terminal` ("Oops! We hit the harbor building!" / "哎呀！撞到碼頭大樓了！"), `crash_lighthouse` ("Oops! We hit the lighthouse!" / "哎呀！撞到燈塔了！"). Each is within the reading-level limits (at most 7 English words, at most 10 Han characters). New characters (哎, 呀, 撞, 燈 …) get zhuyin in `zhuyin.js`. The ship-pad models use their landmark's line.

**The sound hook.** `js/app/flight-events.js`: `createFlightEvents() → { on(type, fn), emit(events) }`, typed over `SimEvent['type']`. `main.js` emits every fixed step's `flight.events` (today's `liftoff`, `touchdown`, `docked`, `bump`, and now `crash`) and subscribes the crash moment to `'crash'`. The sound PRD adds `on('crash', playCrash)` (and whatever else it wants) in its own module without touching the step pipeline. The crash sound is not built here.

### Decision 5: #38, the fly-by against each model

**Recommended fix: keep the fly-by data (ceiling 300 m, ring 400 m) and close #38 by proof.** The fly-by fires on the first step the plane is inside the 400 m ring and below 300 m. The zone is a cylinder down to the ground, so the ceiling never forces a path through a model; what matters is that the ring is entered before the model is touched. Measured: the farthest part of any model from its centre is 361.5 m (the second pyramid's corner), so along any straight path the ring is entered at least 38.5 m before the drawn model, 28.5 m before it after the largest body (the A380's 10 m half length), which is twelve steps at the top speed. So every fly-by happens before any contact, from every direction and height, for every model, and a crash after it keeps `flownBy` (the restart then faces the way home). Nothing about the fly-by gets harder, and nothing changes in the golden pilot's path.

**Proven with the scripted pilot.** On `eb9e5b6` the golden pilot (`missionPilot`, unchanged) flown to every landmark, seeds 1 to 3, with every airplane model (120 runs), finished every mission with a stamp and no bump, and never came near a model: the closest passes are Mt. Fuji (at least 80 m sideways from the cone, measured exactly at the plane's height, with the propeller plane's wider turn), the Pyramids (at least 19 m, the conservative stand-in; the pilot holds 140 m or more there, above every pyramid's apex of 140 m or less) and the rest at least 136 m. Its fly-bys fire at 141 to 228 m of height, right at the 400 m ring.

**Tests** (both in the pipeline slice, because they need the real solids and the real crash branch):
- `test/flyby-clear.test.js`, per landmark: for every bearing in 5° steps, every height from 20 to 300 m in 20 m steps and every aircraft body, a level straight line toward the centre reaches the fly-by zone at least 25 m before `firstHit` reports the model (the 25 m is a literal, not read from the data); plus "the fly-by data is unchanged" (ceiling 300, ring 400, the literals).
- `test/crash-golden.test.js`: every airplane model × every landmark × seeds 1 to 3: the golden pilot completes takeoff → fly-by → soft landing → stamp within 10 simulated minutes with no `crash` event; and every ship model × every ship pad × seeds 1 to 3 docks with no `crash` event (the ship runs were measured at least 90 m clear of the lighthouse).

**Rejected fixes.** Raising the ceiling above each model (Taipei 362 m, Eiffel 346 m) would let a child count a fly-by over the top, but the golden pilot flies at `flybyAltMax − 80` m near its target, so its Taipei runs (all three fingerprint seeds) would fly 60 m higher and the pinned fingerprint would change; it would also lead a child to 282 m beside a 312 m tower. Lowering the ceiling separates nothing (the zone already reaches the ground) and makes the fly-by harder. Widening the ring (say 500 m) is not needed by the measurement and moves the `flyToTarget` step's threshold (3 radii) for every landmark.

### Decision 6: the ship and the harbor

- **What a ship can reach.** Not the inland landmarks, not the ship-pad models (250 m inland) and not the terminal (60 m inland): a hull's 8 sampled points must stay on water, and the box corners between them overhang land by at most 8.4 m (measured over every heading for every ship model: cruise ship 8.4 m, container ship 7.5 m, tall ship 7.0 m, ferry 6.6 m, tug 4.2 m). The **lighthouse**, 5 to 11 m inland at the quay's south end, **is** reachable by that overhang, by every model but the tug, when the ship swings a box corner over the quay at its foot.
- **It replaces no shore bump.** A lighthouse crash can only happen on a step where all 8 hull points are afloat, where no shore bump fires today. On a step where both apply, the shore bump wins (the bump path runs first and skips the building check). So every shore bump keeps today's behaviour, and the ship fingerprints (harbor fuzz run, four golden runs) are unchanged.
- The solid is the body's box against the tower. The box's bow corners stand a little ahead of the drawn pointed bow (up to the bow's length), so a bow-corner contact can count a few metres before the drawn bow touches: accepted, documented, and only reachable at the quay's south end.
- **#161 (the chase and side cameras inside the lighthouse) is not fixed here.** It needs an owner decision on what the camera does near a tall structure. This design makes the fix cheaper: the lighthouse is now a solid in the world layer, so `cameraPose` could read `world.buildings` to rise over it. That stays #161's work.

### Seams (built as a seam, not as a feature)

- **Sound (next PRD):** the `crash` `SimEvent` and `flight-events.js` (decision 4). No audio code here.
- **Submarine (after sound):** `collide.js` is generic over `{ bound, solids }` collidables and never reads a building's name or line. The sub's treasures are collidables of their own; the sub maps a hit to its gentle bump, and its `restartAfterCrash` (or none) is its own choice.
- **P1 near-miss warning:** a later pure `clearanceAhead(collidables, body, seconds)` in `collide.js` over the same broad phase and solids; the co-pilot would read it through a `wrong` detector. Nothing in the data has to change.
- **P2 town buildings:** more `Building` entries in `buildingsFor`, drawn by the view from the same shapes, with the same two-sided guard. At more than about 100 buildings the broad phase becomes a uniform grid (see 10x).

### Data flow

1. Flight start: as today. The first `stepFlight` call with `WORLD` compiles the vehicle's buildings once (at most 14 buildings, about 105 solids; no `isWater`, no allocation after that).
2. Each fixed step: vehicle step → if no bump, `firstHit` → a hit: crash event, `copilotAfterCrash`, `restartAfterCrash`, held input let go → `stepMission` on the restarted state.
3. `main.js`: a `crash` in the events starts the moment (1.2 s of frozen pose, shake, puff), emits the events, shows the "oops" line; then the restarted vehicle with a camera cut; the child carries on with the same mission.
4. **Failure paths:** there is no I/O and no randomness. A restart search that finds nothing sends the ship home and the plane to the centre-ward candidate (tested never to happen in the real world). A module without a body or a restart has no collision, so a future vehicle cannot crash by accident before it opts in.

## Language choices

| Component | Language | Why this one | Type gate in CI |
|-----------|----------|--------------|-----------------|
| Contract (`types/contracts.d.ts`) | TypeScript declarations | The single source of truth for every seam, as today | `tsc -p tsconfig.core.json` and `tsc -p tsconfig.json` |
| Buildings data, collision, restarts, co-pilot and `stepFlight` changes, strings | JavaScript ES2022 + JSDoc | Pure core under the binding no-build rule; runs in the browser and `node --test` untransformed | `tsc -p tsconfig.core.json --noEmit` (no DOM, no three) for `js/world`, `js/core`, `js/vehicles`, `js/i18n/{strings,zhuyin}.js`; `tsc -p tsconfig.json` for `js/app` |
| Crash moment, flight events, puff, main loop wiring | JavaScript ES2022 + JSDoc | Adapters and shell; three.js types from pinned `@types/three` | `tsc -p tsconfig.json --noEmit` |

No new language, runtime library, asset or build step.

## Contracts

| Boundary | Contract | Runtime check |
|----------|----------|---------------|
| World data ↔ collision | `Building`, `Solid`, `BuildingName`, `WorldQuery.buildings?` | compile time; the two-sided drawn-vs-solid guard; the stage-rule test |
| Vehicle model ↔ collision | `cameraOffsets.bounds` (existing) turned by `bodyOf` with the view's transform | `test/model-bounds.test.js` (existing: box holds the mesh) plus the body-vs-`matrixWorld` table |
| Vehicle ↔ pipeline | `VehicleModule.restartAfterCrash?`, `CrashHit { building, solid, at }` | conformance over every registry model (present, returns a finite state clear of every building) |
| Pipeline ↔ co-pilot, mission, shell | `SimEvent` `crash` member; `stepFlight` return gains `crash: { hit, pose } \| null`; `copilotAfterCrash` | compile time; `test/crash-flight.test.js` |
| Core ↔ view | `FrameModel.crash?: { at: Vec3; t: number } \| null` (optional, so every existing caller compiles) | compile time; `test/crash-effect.test.js` |
| Shell ↔ sound (later) | `createFlightEvents().on(type, fn)` over `SimEvent['type']` | `test/crash-effect.test.js` emitter cases |
| Test hook | `TestSnapshot.crash: { what: BuildingName; at: Vec3; tick: number; holding: boolean } \| null` (the last crash) | e2e |
| i18n | `crash_*` keys, `Building.crashKey: StringKey` | key parity at compile time; zhuyin and reading-level tests |

## Test strategy

Every new test is written red first (against the code before the change, or a one-line perturbation for a guard that is green from day one, shown on the PR). Oracles are literals or fixtures under `test/support/`, never read back from the code under test.

### 1. Building shapes (`test/building-shapes.test.js`, three in Node)
- `every drawn vertex of <building> is inside its solids (0.25 m)`: the 8 landmarks, the terminal, the lighthouse.
- `every corner of <building>'s solids is within T of the drawn surface`, T from a literal table in the test (the table in decision 1).
- `every solid is inside its building's bounding cylinder`; `the pad buildings are their landmark's solids moved to the pad`.
- `solid exactly where drawn`: for every model id, `VEHICLE_MODELS[id].harbor` ⇔ the vehicle's list holds the terminal, the lighthouse and the four pad buildings; the plane's list is exactly the 8 landmark ids.
- `buildingsFor returns the same frozen list on every call, and WORLD.buildings is buildingsFor`.

### 2. Collision (`test/collide.test.js`, `test/collide-body.test.js`)
- `SAT table`: box-box (separated by a face, touching, overlapping, rotated 45°), box-frustum (beside a face, above the apex, inside), each with the literal answer.
- `exact off a face`: a body moved along a face normal flips from hit to clear between depth +0.01 and −0.01 m.
- `conservative near an edge, never a miss`: 2,000 seeded body poses against each real solid: whenever a dense point sampling of the body finds a point inside the solid, `firstHit` reports a hit.
- `the body is where the mesh is drawn` (`collide-body`, three): for every model and a table of headings, pitches and banks, `bodyOf`'s corners equal three's `matrixWorld` applied to the bounds corners, within 1e-9.
- `no tunnelling: the step bound` from the data, and `budget`: with `count`, at most 14 broad-phase checks and 294 axis tests per call, over a grid of bodies across the world and inside every bounding cylinder.

### 3. Touching and clear, per building and vehicle model (`test/building-touch.test.js`)
- For every building × every vehicle model (10) × each exposed face of each solid (a face whose outward probe point is not inside another solid) × two body headings (face-on, edge-on): the body 0.5 m into the drawn surface → a hit naming that building; the body T + 0.5 m clear → no hit. This is the PRD's "just inside and just outside", with each model's own size.

### 4. Restart (`test/crash-restart.test.js`)
- `plane restart table`: the distance from the building's axis is `bound.r + 500`, the height `max(heightAt + 300, 430)`, speed 46, level, gear down, heading toward `arrowTarget` (landmark, corridor far end, runway) or away from the building in free fly; literals for Taipei 101 from three sides.
- `ship restart`: afloat with the 40 m margin, more than 60 m from every dock, heading toward the arrow target when the clear run allows, home when the world has no open water (a fake world), at most 16,000 `isWater` queries (counted).
- `restart validity fuzz`: 2,000 seeded crash poses round every building the vehicle can meet (every model, both vehicles, free and mission, before and after the fly-by): the restart is inside the world by the edge rule, clear of every building by `firstHit`, above the ground by at least 300 m (plane) or afloat with its margin (ship), and outside every fly-by ring above every ceiling.
- `every existing reset is clear of every building`: the runway start, the approach start, the cruise reset over a grid and the ship's open-water reset.

### 5. The pipeline (`test/crash-flight.test.js`, `test/flyby-clear.test.js`, `test/crash-golden.test.js`)
- `a crash`: a plane flown into Taipei 101 through `stepFlight`: one `crash` event naming `taipei101` with `at` on the tower, `bumped` false, the co-pilot on the same step with the lines `[crash_taipei101, prompt]`, the restart as in §4, the held input let go, the mission object unchanged (same `flownBy`, `target`, `awarded`).
- `a bump wins over a crash on the same step`: a ship whose hull touches land while its box touches the lighthouse gets `bump{shore}` and today's reset; a plane touching the ground inside a footprint gets today's ground bump.
- `the stamp is kept`: a crash after the fly-by keeps `flownBy`, and the flight goes on to a soft landing and the stamp.
- `no tunnelling at top speed`: every aircraft model at 141 m/s into the Eiffel and Taipei spires from 24 bearings: a crash every time.
- `a world without buildings never crashes` (a fake `WorldQuery`), and `a module without restartAfterCrash never crashes`.
- `flyby-clear` and `crash-golden` as in decision 5.
- **Default unchanged:** `test/models-fingerprint.test.js` and `test/models-fuzz-fingerprint.test.js` run unedited and green with the buildings on; so do `mission-golden`, `models-golden`, `ship-golden`, `ship-docking-flight` and every other existing test. The slice records on its PR that the whole suite passed without an edited expectation.

### 6. The cartoon effect (`test/crash-effect.test.js`; `test/view-budget.test.js` existing loop)
- `crash moment`: holds 1.2 s of fixed steps (72 ticks), the shake is deterministic, at most 0.8 m outside and 0.15 m in the cockpit, and 0 from 0.5 s; the puff scale and opacity are monotonic and end at 0.
- `puff mesh`: at most 200 triangles, no texture or image (the trademark test's traversal), hidden until a crash; `scene budget (every model × both tiers) ≤ 60,000` with the puff in the stage (existing test, unedited).
- `flight events`: `on('crash')` gets every crash event once, in order, and nothing else; no listener is fine.
- `strings`: every `Building.crashKey` exists in both languages, every Han character has zhuyin, within the reading level (existing tests cover the keys automatically).
- `main loop` (C6, because it needs C4's real crash: `test/view-main-loop.test.js` style, real `main.js` with the stub scene, a `?mode=free&test=1` flight steered into Taipei 101): after the crash the loop runs no fixed steps for 1.2 s, the frames carry `crash`, then the restarted state with an exact camera; the bubble shows the "oops" line, then the prompt.

### 7. E2E (`e2e/crash.spec.js`, Playwright, a screenshot at every step)
- `a plane crash is a cartoon moment and the mission carries on` (`?test=1&mode=mission`, the low tier: the e2e default, #267): the golden pilot takes off; a small pilot through `setPilot` flies at 150 m straight at Taipei 101; screenshots before impact, during the moment (puff visible, `snapshot().crash.holding`), the bubble's zh-TW "oops" text with zhuyin ruby, and after the restart (airborne, at least 430 m, the target card's arrow within 20° of ahead); then the golden pilot finishes the fly-by, the landing and the stamp on the passport. No console error, no request to another origin.

### Mocked vs real
As in `kid-pilot-sim.md`: the world, the buildings, the collision, the cores, the co-pilot and the mission are real in Node; three is real in Node for the shape and body guards and the budget; the DOM is the stub scene in the loop test and real in e2e; the clock is fixed steps or the manual test clock. "The crash is fun, not scary, and I carry on" is not testable in CI and goes to the owner's tablet pass.

## Delivery slices

Each slice is one issue and one green PR. "Blocked by" lists only real edges. Tablet rows go on the next release's verification ticket for the owner's batched pass. **Overlap** names the files a slice shares with the in-flight sprints: map look #231 (G1 #233, G4 #236, G6 #238) and cockpit dashboard #242 (D0 #243, D2 #245, D4 #247), so the PM can order them. Every shared edit is additive and on different lines; land after the named slice or rebase.

| # | Slice | Story | Size | Model | Tablet check | Blocked by | Overlap with #231 / #242 | Acceptance criterion |
|---|-------|-------|------|-------|--------------|------------|--------------------------|----------------------|
| C0 | **Crash contract** *(contract first)*: the types (`BuildingName`, `Solid`, `Building`, `CrashHit`, the `crash` `SimEvent`, `WorldQuery.buildings?`, `VehicleModule.restartAfterCrash?`, `FrameModel.crash?`, `TestSnapshot.crash`); `buildings.js` with `buildingsFor` returning empty lists and `WORLD.buildings` wired; `collide.js` with final signatures (`firstHit` → null); `vehicles/*/crash.js` stubs wired into both module factories (restart = today's `'none'` reset); `copilotAfterCrash`; `stepFlight`'s `crash: null`; `flight-events.js` (real, it is small); the 10 `crash_*` strings with zhuyin; conformance cases | 1, 2 | S | opus (the contract every slice builds on) | no | none | **yes**: `types/contracts.d.ts`, `js/i18n/strings.js`, `js/i18n/zhuyin.js`, `js/vehicles/airplane/index.js`, `js/vehicles/ship/index.js` (D0 #243); `js/app/test-hook.js` (G1 #233, D0 #243, D2 #245); `js/world/terrain.js` one line (D0 #243 adds `shoreSegments`) | CI green; conformance and i18n tests pass; every existing test unedited; no visible change |
| C1 | **Building shapes**: the real solids of the 8 landmarks, the terminal, the lighthouse and the pad copies; bounding cylinders; `buildingsFor` per vehicle; test §1 | 1 | M | opus (geometry fitted to the drawn parts) | no | C0 | no (`js/world/buildings.js` only) | §1 green: no pass-through, no phantom within the T table, solid exactly where drawn |
| C2 | **Collision geometry**: `compile`, `bodyOf` with the view's transform, broad phase, face-normal SAT, `at`, the work counter; test §2 on fixture solids | 1 | M | opus (exactness off faces, the transform) | no | C0 | no (`js/core/collide.js` only) | §2 green, including the step bound and the 14 / 294 budget |
| C3 | **Restart poses**: airplane and ship `restartAfterCrash` (the ship's `openPose` exported unchanged), the edge and dock rules; test §4 against fixture buildings and, once C1 is in, `WORLD.buildings` | 2 | M | sonnet | no | C0 | no (`js/vehicles/*/crash.js`, one export in `ship/dynamics.js`) | §4 green, fuzz included; the fingerprint tests unedited and green |
| C4 | **Crash in the flight**: `stepFlight`'s crash branch, `copilotAfterCrash` lines, the `crash` event; tests §3 and §5: just inside / just outside per building × model, no tunnelling at top speed, bump precedence, stamps kept, `flyby-clear` and `crash-golden` (closes #38) | 1, 2, 3 | M | opus (determinism: the default-unchanged proof) | no | C1, C2, C3 | no (`js/app/flight.js`, `js/core/copilot.js`) | §3 and §5 green; both fingerprint tests and every existing test pass unedited, recorded on the PR; #38 closed by the PR |
| C5 | **Cartoon moment**: `crash-moment.js`, `crash-puff.js` in the stage, the puff driven from `FrameModel.crash` in `scene.js`, the shaken camera, the hold and the bubble in `main.js`, the emitter wired, `snapshot().crash`; test §6 except the main-loop case. Built against C0's types and stub (the pure moment, the puff and the emitter are tested on their own), so it does not wait for C4 | 2 | M | opus (render, loop timing) | **yes**: the shake and puff read as a cartoon, not a crash; nothing flickers; the tier the tablet picks is not lower | C0 | **yes**: `js/app/main.js` (G1 #233, D2 #245), `js/app/test-hook.js` (G1 #233, D2 #245), `js/view/stage.js` one line (G1 #233), `js/view/scene.js` (G4 #236 may touch near/far) | §6 (but the main-loop case) green; scene ≤ 60,000 for every model and tier with the puff; the existing specs unedited and green |
| C6 | **Crash e2e and docs fan-in**: `e2e/crash.spec.js` (§7) with screenshots; the main-loop case of §6; README "Bumps and crashes" paragraph; the `kid-pilot-sim.md` sentences below | 1, 2, 3 | M | sonnet | **yes**: the batched tablet pass: "the crash is fun, not scary, and I carry on" (plane into a landmark; ship into the lighthouse) | C4, C5 | **yes**: `README.md` and `docs/architecture/kid-pilot-sim.md` (G6 #238, D4 #247); different paragraphs | the spec and the main-loop case green, both tiers, with screenshots; README and design doc match the shipped behaviour |

**Parallelism.** C0 first (a few hours). Then C1, C2, C3 and C5 run in parallel: C1 and C2 are data and geometry with their own guards, C3 tests its restarts against fixture buildings, C5 draws whatever crash the loop test hands it. C4 fans in the core; C6 fans in everything.

**Longest chain: `C0 → C1 → C4 → C6`** (and the equally long `C0 → C2 → C4 → C6`, `C0 → C3 → C4 → C6`): three links. Each edge is real:
- **C0 → C1, C2, C3, C5:** the types, the stubs and the wiring are what each is written and type-checked against; without them each would invent its own shapes, and the stubs keep every slice's PR free of visible change until C4.
- **C1, C2, C3 → C4:** the just-inside / just-outside tests need the real solids (C1) and the real hit test (C2); the pipeline's restart tests need the real restarts (C3); `flyby-clear` and `crash-golden` need all three.
- **C4, C5 → C6:** the e2e flies a real crash through the real loop and shows the real puff.

## Deviations from the default stack

None beyond those recorded in [`kid-pilot-sim.md`](kid-pilot-sim.md) (D1 to D8), which is the project's accepted stack: no backend and no protobuf (the only contracts are in-process types in `types/contracts.d.ts`), JavaScript with JSDoc checked by `tsc` in strict mode instead of `.ts` files, no React or Tailwind, Docker for dev and CI only, Three.js as the one runtime library (used here only for the puff), ES modules with an import map, Playwright. No new runtime input, so D5 (hand-written parsers) gains nothing.

## Rejected alternatives

- **The check inside each vehicle's step** (`stepPlane`, `stepShip`). It edits both fixed-step cores, the fingerprint-critical code, and duplicates the test in two places, with a third copy for the sub. As a stage in `stepFlight` it is one place, reads the body every module already declares, and leaves the cores and the boundary probes untouched by construction.
- **A crash as a new `BumpReason` through `resetAfterBump`.** `resetAfterBump` is keyed by the co-pilot's checkpoint (#34): a crash on a takeoff step would go to the runway start and one on a landing step to the approach start, against the PRD's "restart a fixed distance back from the building, airborne". Bending `resetAfterBump` to also read the reason would touch the code both fingerprints pin.
- **The vehicle as a sphere (or a point with dilated buildings).** A sphere round the cruise ship's 80 × 20 m box has a 44 m radius: the ship would crash 30 m abeam of the lighthouse. For the planes a sphere over-reaches up and down by several metres. The declared mesh box is already each model's own size and already tested to hold its mesh.
- **One set of part numbers shared by the view and the world** (the view builds its meshes from `buildings.js`). It is the purest single source, but it refactors `landmark-models.js` and `harbor.js` under a byte-identical-mesh requirement for no visible gain, and it ties decorative parts (crown spikes, clock hands) to physics. The two-sided guard gives the same "cannot drift" with no view refactor, the way `ground-layout.js` already mirrors the quay.
- **A swept (continuous) test.** The step bound leaves a factor of almost five (2.35 m per step against 11.1 m), so a swept box test would cost more, be harder to test, and buy nothing. It becomes necessary only for a much faster vehicle, and the step-bound test will say so.
- **A full SAT with edge-by-edge axes, or GJK.** Exact everywhere, but several times the code and the axes. The face-normal test is exact where the PRD's "just outside" is measured and errs only toward an early crash near an edge, never a pass-through.
- **Restarting instantly with no frozen moment.** It is simpler, but the restart faces the target, so when the target is elsewhere the child never sees the puff; the PRD's journey is shake and puff, then the restart.

## What would change at 10x

- **Ten times the buildings (P2 towns, about 100 or more):** the per-building broad phase becomes a uniform grid over the world (cells of 500 m), built once in `buildingsFor`; `firstHit`'s contract and the per-step budget test stay. The triangle budget, not collision, is then the limit.
- **A much faster vehicle (a rocket):** the step-bound test fails first; the answer is sub-stepping the check (test the body at k points along the step) before a swept test.
- **Curved models (domes, arches) drawn as many parts:** the T table grows; a convex decomposition tool in `tools/` could emit the solids, still checked by the same two-sided guard.

## Docs and README impact

- **`README.md`** (C6): a short "Bumps and crashes" paragraph: buildings are solid; a crash is a shake, a puff and an "oops", then a restart nearby facing the target, with the mission kept. **Overlap** with G6 #238 and D4 #247 (different paragraphs).
- **`docs/architecture/kid-pilot-sim.md`** (C6): component 2 gains one sentence after `resetAfterBump` ("a building crash is not a bump: see `building-crash.md`"); component 5's landmarks bullet gains "each has solids in `js/world/buildings.js`"; the data-flow "Bump" bullet gains the crash path; the Contracts excerpt gains the `crash` `SimEvent` and `WorldQuery.buildings?`; the Test strategy gains the new test files. **Overlap** with G6 #238 and D4 #247.
- **#38** is closed by C4's PR. **#161** is not fixed; C6 adds a comment on #161 that the lighthouse is now a world solid its fix can read.

## Decided by the owner

1. **The plane's world and the harbor:** solid exactly where drawn (owner, 2027-01-01, chat). The plane's stage does not draw the harbor, so the plane has nothing there to hit; drawing the terminal and lighthouse in the plane's world (under 100 triangles, which would make them solid through the same rule) is a follow-up issue, not this work.
2. **Order:** the crash sprint runs after the painted-ground sprint (#231) and the cockpit dashboard sprint (#242); C0, C5 and C6 land after the slices they share files with (owner, 2027-01-01, chat).
