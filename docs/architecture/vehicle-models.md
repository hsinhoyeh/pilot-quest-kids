# Design: vehicle models (choose an aircraft or a ship model)

**Date:** 2026-12-29
**Status:** accepted (owner, 2026-12-29)
**Stack:** unchanged from [`kid-pilot-sim.md`](kid-pilot-sim.md): static ES modules on GitHub Pages, no build step, JavaScript (ES2022) with JSDoc and `.d.ts` contracts checked by `tsc --noEmit` (strict, `checkJs`), Three.js r170 vendored, `node --test`, Playwright e2e.
**PRD:** [`docs/product/vehicle-models.md`](../product/vehicle-models.md) (PR #140). Its Decided table (D1 to D4, Q1 to Q4) is binding.
**Extends:** [`kid-pilot-sim.md`](kid-pilot-sim.md). This doc adds to that design and does not replace any part of it. The sections of that doc that change are listed under "Docs and README impact".

## Problem

A child picks the airplane or the ship and always gets the same one. The owner wants several aircraft (A350-1000, A380, Boeing 747, a small propeller plane) and several ships (container ship, ferry, tall sailing ship, tugboat or speedboat), each with its own look and feel, chosen on the start screen and remembered. The first release ships one new model of each vehicle (Q1: the A350-1000 and the ferry). The hard constraints are the ones the existing design already enforces: the fixed-step cores stay pure and deterministic, the default airplane and cruise ship behave exactly as today (the golden runs are unchanged), a model may change the feel but never whether a child can finish (Q3), the scene stays within the 60,000-triangle budget, and no real airline name or logo appears anywhere (D2, Q4).

## Requirements the design is held to

| Source | Requirement | Where it lands |
|--------|-------------|----------------|
| Story 1 | A vehicle module offers several models without changes to the flight, co-pilot, camera or save code | Each registry entry lists `models`; each model resolves to a complete `VehicleModule`, so everything downstream of `spawnVehicle` is unchanged |
| Story 1 | The default model keeps today's behaviour exactly | The default model's module **is** today's `AIRPLANE` / `SHIP` object (same identity), built from the same `TUNING` table, and a pinned fingerprint recorded on `9143a89` proves the golden runs are unchanged (the airplane's roll-out was re-recorded on purpose for #271) |
| Story 1 | Unknown model id → default | `resolveModel(entry, id)` and `loadModel` fall back to the entry's default; table tests |
| Story 2 | Model cards after the vehicle cards, ≥ 48 px, zh-TW with zhuyin plus English, a picture, default preselected | `renderStart` adds a `.model-cards` row; labels go through `i18n.set` (zhuyin ruby); a hand-made SVG per model under `assets/models/` |
| Story 2 | Remembered under its own key, never in the stamp save; unknown → default | Keys `pqk_model_airplane` and `pqk_model_ship`, raw model ids, read by `loadModel`, never backed up |
| Stories 3, 4 | Own speed, climb and turn feel; same guided steps; golden flow green | Per-model **feel** overrides only (typed so a threshold cannot be overridden); the guard suite runs every model through the golden flow with the default-tuned pilot |
| Stories 3, 4 | Triangle budget under the scene budget at both tiers | Per-model mesh caps written into the budget test, and the scene budget test loops over every model id and both tiers |
| Story 5, D2, Q4 | Fictional airlines, no real airline name or logo; a "not affiliated" note in the README and the about text | `Livery` data with fictional names; a denylist scan test; the note in the README and in a new start-screen about line |
| Q3 | Feel only, never harder to finish | Co-pilot thresholds, gauge zones, contact limits and docking limits stay module-wide and fixed; the guard suite below |

## Design

### The idea in one paragraph

A **model** is data (`ModelSpec`) plus the `VehicleModule` built from it. Each vehicle directory gets a `models.js` with its specs and a factory that turns a spec into a module: `createAirplane(spec)` and `createShip(pads, spec)`. The factories build the dynamics and the gauges from the spec's tuning by closing over one merged tuning table (`{ ...TUNING, ...spec.feel }`), so the fixed-step functions keep their signatures `step(s, input, ctx)` and stay pure. The registry entry carries every model's module, built once at import. `spawnVehicle(id, at, registry, modelId)` returns the module of the chosen model, and from then on the composition root, `stepFlight`, the co-pilot, the mission, the camera, the follow camera, the HUD and the view see an ordinary `VehicleModule`, whose `modelId` and `cameraOffsets` now name the model. Nothing downstream reads a model id except the view's mesh lookup, which already keys on `modelId`.

```mermaid
flowchart LR
  subgraph Core["Pure core (tsconfig.core: no DOM, no three)"]
    SPEC["vehicles/airplane/models.js<br/>vehicles/ship/models.js<br/>ModelSpec: id, labelKey, card, feel, hull, camera, livery"]
    FAC["createAirplane(spec)<br/>createShip(pads, spec)<br/>dynamics + gauges closed over the merged tuning"]
    REG["vehicles/registry.js<br/>entry.models[] = { spec, module }<br/>resolveModel, findModel, spawnVehicle(…, modelId)"]
    SPEC --> FAC --> REG
  end
  subgraph Shell["App shell and adapters"]
    MAIN["app/main.js<br/>start screen → spawnVehicle(vehicle, spawn, registry, model)"]
    STORE["app/storage.js<br/>loadModel / rememberModel<br/>pqk_model_airplane, pqk_model_ship"]
    UI["ui/screens.js<br/>vehicle cards + model cards row"]
    VIEW["view/vehicle-models.js<br/>Record&lt;ModelId, VehicleModel&gt;<br/>mesh builder per model, livery colours"]
  end
  REG --> MAIN
  STORE --> MAIN
  MAIN --> UI
  MAIN -->|module.modelId| VIEW
  MAIN -->|VehicleModule, unchanged contract| FLIGHT["stepFlight, copilot, mission,<br/>cameraPose, followCamera, HUD"]
```

### Components

There are seven components. The first is the contract slice; the others build on it.

1. **Model contract** (`types/contracts.d.ts`). New types, all compile-time only:

   ```ts
   // Model ids are unique across vehicles, so a model id alone names its vehicle (the ?model= flag).
   // The default model's id is its vehicle's id: today's modelId values stay as they are.
   export type AirplaneModelId = 'airplane' | 'a350-1000' | 'a380' | 'prop' | 'b747';   // #148 added 'a380', #150 'prop', #149 'b747'
   export type ShipModelId = 'ship' | 'ferry' | 'container' | 'tug' | 'tallship'; // #151 added 'container', #153 'tug', #152 'tallship'
   export type ModelId = AirplaneModelId | ShipModelId;

   /** The tuning keys a model may change: how it feels, never when a step is done (Q3). */
   export interface PlaneFeel {
     readonly vMax: number; readonly speedTau: number;
     readonly pitchRateDeg: number; readonly bankRateDeg: number; readonly kTurn: number;
   }
   export interface ShipFeel {
     readonly vMax: number; readonly speedTau: number; readonly maxTurnDeg: number;
     readonly steerFloor: number; readonly rudderRate: number; readonly heelMaxDeg: number;
   }
   /** A ship's hull, half sizes in metres; never larger than the default ship's (40 × 10). */
   export interface Hull { readonly halfLength: number; readonly halfBeam: number }

   /** Fictional paint (D2, Q2): one fixed livery per model; null for a model with no operator. */
   export interface Livery {
     readonly nameKey: StringKey;  // the made-up airline, ferry line or shipping line, zh-TW and English
     readonly colors: { readonly body: number; readonly trim: number; readonly accent: number; readonly window: number };
   }

   export interface ModelSpec<Id extends ModelId = ModelId, Feel = PlaneFeel | ShipFeel> {
     readonly id: Id;
     readonly vehicle: VehicleId;
     readonly available: boolean;         // false: built and conformance-tested, not on the start screen yet
     readonly labelKey: StringKey;        // the card label: "A350-1000", "渡輪 Ferry" …
     readonly card: string;               // hand-made SVG under assets/models/
     readonly feel: Readonly<Partial<Feel>>;  // overrides of the feel keys only; {} for the default
     readonly hull?: Hull;                // ships only; missing → the default hull
     readonly camera: CameraOffsets;      // this model's views and mesh bounds
     readonly livery: Livery | null;
   }
   export interface ModelEntry { readonly spec: ModelSpec; readonly module: VehicleModule }

   // RegistryEntry gains the list; `module` stays and is always models[0].module, the default.
   export interface RegistryEntry {
     readonly id: VehicleId; readonly available: boolean; readonly module?: VehicleModule;
     readonly models?: readonly ModelEntry[];   // [0] is the default model
   }
   ```

   `VehicleModule` itself does not change: its `modelId: string` and `cameraOffsets?` already carry what the view and the camera need. The view's mesh table is typed `Readonly<Record<ModelId, VehicleModel>>`, so adding a `ModelId` without a mesh fails `tsc`, not a test.

2. **Per-model dynamics and gauges** (`js/vehicles/airplane/{dynamics,gauges,index,models}.js`, `js/vehicles/ship/{dynamics,gauges,camera,index,models}.js`).
   - Today `stepPlane`, `edgeZone`, `resetAfterBump` and `planeGauges` read the module-level `TUNING`; the ship's `stepShip`, `hullPoints`, the reset search (`SPOT_QUERIES`) and `shipGauges` read the ship's `TUNING`. Each file gains a factory, `createPlaneDynamics(tuning)` / `createShipDynamics(tuning)`, that returns the same functions closed over a `tuning` argument. The function bodies are today's bodies with `TUNING.` read from the argument; nothing else in them changes. The existing exports stay, as the factory applied to `TUNING` itself (`export const { step: stepPlane, … } = createPlaneDynamics(TUNING)`), so every existing import and test keeps working.
   - `createAirplane(spec)` merges `{ ...TUNING, ...spec.feel }` once, freezes it, and builds the module. For the default spec (`feel: {}`) the module is built from `TUNING` itself, not a copy, and `AIRPLANE = createAirplane(AIRLINER)`. `createShip(pads, spec)` does the same with the ship's `TUNING` plus `spec.hull`; `SHIP = createShip(SHIP_PADS, CRUISE_SHIP)`. Tests that build a ship for their own fake docks keep calling `createShip(pads)`; the spec defaults to the cruise ship.
   - **Why this keeps determinism:** a closure reads the same IEEE-754 numbers as the module constant, and the expressions are unchanged, so each step computes bit for bit what it computes today. No state gains a field, `StepContext` is unchanged, and no model data enters a step at run time except through the frozen table. The pinned fingerprint test (below) is the proof, not this argument.
   - **What a model may not change (Q3, "feel only").** The thresholds the co-pilot, the gauge zones, the contact classifier and the docking contact read stay module-wide constants, outside `PlaneFeel` / `ShipFeel`: `vRotate`, `vMinAir`, `maxPitchDeg`, `maxBankDeg`, `softSinkMax`, `softSpeedMax`, `ceiling`, the recover heights and speeds, the edge margins, the roll-out easing (`rolloutTau`, `rolloutRateDeg`, #271), `TAKEOFF_TUNING`, `CRUISE_TUNING`, `LANDING_TUNING`, `GAUGE_TUNING`, `UNDOCK_TUNING`, `SHIP_CRUISE_TUNING`, `DOCKING_TUNING`, `DOCK_TUNING`, `SHIP_GAUGE_TUNING`, and the ship's reset budget `searchQueries`. A spec is declared with `/** @satisfies {ModelSpec<'a350-1000', PlaneFeel>} */`, but `tsc` rejects an extra key as an excess property (TS2353) only in a bare object literal, such as `feel: { vRotate: 35 }`. It is not the guard: `feel: Object.freeze({ vMax: 90, vRotate: 35 })`, as the specs freeze their objects, the same object held in a variable first, and a frozen `hull` with an extra key all compile. The guards that hold are at runtime: the allowlists in `test/models.test.js` (the feel keys and the two `Hull` sizes), and `createShip`, which takes only the `HULL_KEYS` from a hull. `createShip` and `createAirplane` merge `spec.feel` unfiltered, so for `feel` the test allowlist is the only guard. The ship's hull may shrink, never grow (the `Hull` rule), so a smaller ferry is afloat in every berth and reset spot the cruise ship's tests already cover; the guard suite runs the docking and reset tests on the ferry anyway.
   - The gauge's `max` is the model's `vMax` (the factory's tuning); its zones read only the fixed thresholds.
   - The guidance script is built once per vehicle and shared by all its models: `AIRPLANE_GUIDANCE` as today, and for the ship one `createShipGuidance(SHIP_PADS)` passed to every `createShip` call (today each `createShip` call builds its own). One script per vehicle is what makes "same guided steps" a property the tests can check by identity.
   - **MVP numbers** (provisional, like `TUNING`, tuned in playtest within the guard):

     | Model | Feel overrides | Hull | Mesh target |
     |-------|----------------|------|-------------|
     | `airplane` (default, today's box plane) | none | n/a | today's 60 triangles |
     | `a350-1000` | `vMax 100`, `speedTau 24` (heavier: slower to speed up and slow down), `pitchRateDeg 8`, `bankRateDeg 36`, `kTurn 2.6` (wider, calmer turns) | n/a | twin-engine wide-body, about 16 m long and 16 m span (stylised, not to scale), ≤ 1,200 triangles |
     | `a380` (#148, tuned from the A350-1000) | `vMax 100`, `speedTau 26`, `pitchRateDeg 7`, `bankRateDeg 32` (slower to roll in), `kTurn 2.55` (a little wider: 2.5 carried the plane past the world edge from the corner start of the world-edge property) | n/a | double-deck four-engine jumbo, about 20 m long and 20 m span, fin top 9 m (stylised, not to scale), ≤ 1,200 triangles (716; worst scene 59,084 on the high tier) |
     | `prop` (P1, #150) | `vMax 75` (gentler top speed), `speedTau 12` (quicker to speed up and slow down: rotate speed in about 9.2 s, `12·ln(75/35)`, and a short roll-out), `pitchRateDeg 8`, `bankRateDeg 30`, `kTurn 2.2` (gentler roll, wider turns) | n/a | high-wing single-engine plane with one propeller, about 8.5 m long and 11 m span, ≤ 1,200 triangles |
     | `b747` (#149, tuned from the A380) | `vMax 100` (the A380's), `speedTau 25`, `pitchRateDeg 7.5`, `bankRateDeg 34`, `kTurn 2.7` (a little livelier than the A380: faster to speed up, pitch and roll in, and a tighter turn; still slower to speed up than the default; from the corner start of the world-edge property it gets to 11,935 m of the 12,000 m edge) | n/a | four-engine jumbo with a hump over the front of a round fuselage, about 18 m long and 18 m span, fin top 8 m (stylised, not to scale), ≤ 1,200 triangles (876; worst scene 59,244 on the high tier) |
     | `ship` (default, today's cruise ship) | none | 40 × 10 (today's) | today's 220 triangles |
     | `ferry` | `vMax 18`, `speedTau 6` (quick), `maxTurnDeg 7`, `steerFloor 0.2` (tuned in M2, #190: 8 / 0.3 bumped the scripted child at liberty and bigben), `rudderRate 2`, `heelMaxDeg 3` | 30 × 8 | short high-sided car ferry, ≤ 2,000 triangles |
     | `container` (P1, #151) | `speedTau 10` (slower to gather and lose way than the cruise ship's 8), `maxTurnDeg 5.6` (wider turns at full speed than the cruise ship's 6; 5 until #227, when the scripted child met the shore at liberty and bigben in 17 of seeds 1 to 40), `steerFloor 0.29` (stopped, 1.62 °/s against the cruise ship's 1.5), `heelMaxDeg 1` (less heel); top speed stays the cruise ship's 16 m/s, because 14 and 15 m/s met the shore too rarely for the ship fuzz's not-vacuous floors | 38 × 9 (shorter and narrower than the cruise ship's 40 × 10, owner decision on #216) | stylised kid container ship, 55 boxes stacked two or three high in seven bays, bridge aft, ≤ 2,000 triangles (912; scene 56,300 on the high tier) |
     | `tug` (P1, #153) | `maxTurnDeg 8` (faster at full speed: 8 against 6 °/s, a tighter circle), `steerFloor 0.15` (1.2 °/s stopped, against 1.5; 0.2 until #226, when the scripted child had to go round at two docks in seed 25), `rudderRate 2` (centre to full in 0.5 s); `vMax` stays 16, the cruise ship's: every lower top speed tried (11 to 15) left a seed of `test/ship-fuzz.test.js` without a shore bump on this hull, and faster turning at docking speed made the scripted child come into some berths too steeply | 15 × 6 | small stout tugboat with a wheelhouse forward, one funnel and a towing deck aft, ≤ 2,000 triangles (316; scene 55,704 / 54,504 on the high / low tier); views the cruise ship's scaled by 0.6, so every outside view keeps 60 m from it |
     | `tallship` (P1, #152) | `speedTau 10` (slower to gather and lose way than the cruise ship's 8), `steerFloor 0.3` (stopped, 1.8 °/s against the cruise ship's 1.5), `rudderRate 1.2` (a gentler rudder than the cruise ship's 1.5), `heelMaxDeg 3` (leans more than the cruise ship's 2); top speed 16 m/s and the full-speed turn 6 °/s stay the cruise ship's. The sails are only drawn: no wind, no tacking, no drift (owner, #216) | 36 × 8 (shorter and narrower than the cruise ship's 40 × 10, the owner's ceiling on #216) | stylised kid tall ship: three masts with three square sails each, a bowsprit and a jib, the helm on a quarterdeck aft, main mast top 31 m, ≤ 2,000 triangles (433; scene 55,821 on the high tier) |

     Full throttle reaches rotate speed in about 12.3 s on the A350-1000 (`24·ln(100/60)`) against about 11.8 s on today's plane (`20·ln(90/50)`); the guard's 20 s limit still applies. The A380 takes about 13.3 s (`26·ln(100/60)`), the 747 about 12.8 s (`25·ln(100/60)`).

3. **Model registry** (`js/vehicles/registry.js`).
   - Each available entry carries `models: [{ spec, module }, …]`, the default first. The real registry builds every model's module at import: there are at most ten (five per vehicle with P1), each a few closures, and an eager list is what the conformance test iterates.
   - `resolveModel(entry, modelId?) → ModelEntry`: the entry's model with that id if it exists **and** is available, else `models[0]`. It returns the same object every time, so `resolveModel(airplaneEntry, 'airplane').module === AIRPLANE`.
   - `findModel(registry, modelId) → { vehicle, model } | null`: the vehicle that owns an available model id (ids are unique across vehicles). Used by the `?model=` flag.
   - `spawnVehicle(id, at, registry = REGISTRY, modelId?)`: as today, plus the model; with no `modelId` it spawns the default, so every existing caller is unchanged.
   - P1 models land with `available: false` first, as the ship did (#67 to #72): the conformance, budget, camera and golden guard tests cover them before a card shows.

4. **Model choice: persistence and flags** (`js/app/storage.js`, `js/app/main.js`).
   - Keys: `pqk_model_airplane` and `pqk_model_ship` (in general `pqk_model_<VehicleId>`), each holding a raw model id, the `pqk_vehicle` precedent (#92, #114). Per-vehicle keys mean switching the vehicle shows that vehicle's last model, with no JSON to parse and no corrupt-map case.
   - `loadModel(port, entry) → ModelId`: the stored id if `resolveModel` finds it among the entry's available models, else the default. It never writes, so an unknown stored id stays on disk until the child taps a card (harmless, and it never touches the stamps).
   - `rememberModel(port, vehicle, modelId)`: one raw write. Never backed up: losing it only means the default comes back.
   - Neither key is in `SaveV1`, and neither function reads or writes `pqk_save`.
   - **Restore rules on the start screen:** the vehicle comes from `loadVehicle` as today; its model row preselects `loadModel(port, entry)`; tapping another vehicle card shows that vehicle's row with its own remembered model; the language toggle redraws with both choices kept in memory; the passport's Back reload restores both from storage.
   - **Flags:** `?mode=mission|free` without `model` still starts the default airplane and ignores storage, exactly as today, so the existing e2e specs stay independent of storage. New `?model=<ModelId>` together with `?mode=` starts that model's vehicle with that model (`findModel`), so `?mode=mission&model=ferry` starts a ship mission with the ferry. An unknown or unavailable `model` falls back to the default airplane, as a missing one does. A flag never writes `pqk_model_*`: a shared link must not change the child's remembered choice. Like `?mode`, it works without `?test=1` (shared links). `main.js` reads `?mode` ad hoc today (`params.get('mode')`); both flags move into one pure reader, `startFlags(params, registry) → { mode, vehicle, model } | null` in `js/app/flags.js`, so the flag table is unit-tested without a DOM.
   - **Test hook:** `snapshot()` gains `modelId` (the flying module's `modelId`), and `#flight` gains `data-model`, so an e2e asserts which model is flying on the page and in the sim.

5. **Start-screen model cards** (`js/ui/screens.js`, inline CSS in `index.html`, `assets/models/*.svg`).
   - `StartOptions` gains `chosenModels?: Partial<Record<VehicleId, ModelId>>` (the remembered model of each vehicle; a missing, unknown or unavailable id means that vehicle's default), `onSelectModel?(vehicle: VehicleId, model: ModelId)` and passes the model to `onStart(mode, vehicle, model)`.
   - Under the vehicle cards, a `.model-cards` row with one `button.model-card` per available model of the selected vehicle, in registry order. Each card: the model's SVG (`<img alt="">`, the text label carries the meaning), the label through `i18n.set` (zhuyin ruby in zh-TW), and, for a model with a livery, the fictional operator's name below it. `data-model` and `aria-pressed` as on the vehicle cards; the row is a `role="group"` labelled by a "choose your model" string. The default is pressed on first draw.
   - Size: cards are drawn at least 96 px tall and 120 px wide; the e2e checks ≥ 48 px both ways for every card, as `start.spec.js` does for the buttons.
   - A vehicle with only one available model shows no row (nothing to choose).
   - Unavailable models are not shown at all (no "coming soon" model cards; see the owner decisions).
   - Changing the vehicle redraws only the row. The view button, the `V` key and the passport are untouched: they never read the model.
   - The about line: a small `start-about` paragraph at the foot of the start screen with `about_notAffiliated` (component 7).

6. **Per-model meshes, liveries, budget and camera** (`js/view/vehicle-models.js`, `js/view/models/*.js`, `js/vehicles/*/models.js` camera blocks).
   - `VEHICLE_MODELS: Readonly<Record<ModelId, VehicleModel>>`. The `airplane` and `ship` entries stay as they are. New entries: `a350-1000` (`buildA350Mesh(livery)`, `harbor: false`) and `ferry` (`buildFerryMesh(livery)`, `harbor: true`, so the ship stage still adds the harbor and the ship pads). A model's `eye` is its spec's `camera.cockpit`, as `COCKPIT_EYE` is today.
   - Meshes are built from three.js primitives with flat-shaded Lambert materials in the livery's colours. No textures, no images and no text on a mesh, so a mesh cannot carry a logo or a real name; the only names on a mesh are `Object3D.name` values (`'aircraft'`, `'a350-1000'`, `'ferry'` …), which the trademark scan reads.
   - **Triangle budget**, measured on `9143a89` with the real vendored three.js in Node (the same count as `test/view-harbor.test.js`):

     | Stage | Tier | Scenery without the vehicle | Today's vehicle mesh | Total today | Room for a vehicle mesh under 60,000 |
     |-------|------|----------------------------|----------------------|-------------|--------------------------------------|
     | airplane (glide-path hoops shown) | high | 58,368 | 60 | 58,428 | 1,632 |
     | airplane | low | 57,168 | 60 | 57,228 | 2,832 |
     | ship | high | 55,388 | 220 | 55,608 | 4,612 |
     | ship | low | 54,188 | 220 | 54,408 | 5,812 |

     The worst tier is high (twice the clouds). Caps per vehicle kind, the same mesh in both tiers (no per-tier model detail, because the headroom does not need it): **aircraft ≤ 1,200 triangles** (leaves 432 of slack in the worst frame for later scenery) and **ships ≤ 2,000** (the existing `MODEL_BUDGET`, leaving 2,612). The A380 and 747 in P1 fit 1,200 as low-poly shapes; if the scenery grows past 58,800 the aircraft cap is the first thing to break, and the budget test is what makes that visible.
   - **Camera** (`js/core/camera.js` contract unchanged): each spec declares its full `CameraOffsets` (cockpit eye, chase, side, top-down orbits, and the mesh `bounds`). `cameraPose` and `followCamera` read them from `module.cameraOffsets`, which the factory sets from the spec, so no camera code changes. The default specs point at today's `AIRPLANE_CAMERA` and `SHIP_CAMERA` objects. The ferry's bounds derive from its hull (`±halfBeam`, `±halfLength`) as the cruise ship's do from `TUNING`. `defaultView(module.id)` keys on the vehicle, so a model starts in its vehicle's default view (cockpit for aircraft, chase for ships).

7. **Fictional liveries and the trademark guard** (`js/vehicles/*/models.js`, `js/i18n/strings.js`, `README.md`).
   - MVP liveries (names proposed by the designer per the PRD assumption, owner reviews on the tablet): the A350-1000 flies for **"Cloud Bunny Air 雲朵兔航空"** (white body, sky-blue trim, a pink accent on the tail as a plain shape); the ferry sails for **"Bubble Ferry 泡泡渡輪"** (white hull, sea-green trim, a yellow funnel band). The A380 (#148) flies for **"Moon Whale Air 月亮鯨航空"** (moon-white body, night-blue trim and fin, a yellow moon disc on the tail as a plain shape). The 747 (#149) flies for **"Pudding Hippo Air 布丁河馬航空"** (pudding-cream body, hippo-lavender trim and fin, a mint disc on the tail as a plain shape, plum windows). The container ship (#151) sails for **"Crayon Turtle Cargo 蠟筆龜貨運"** (purple hull, cream bridge, yellow rail, funnel band and lifeboats, dark windows); its boxes are painted in a fixed palette of plain crayon colours (red, orange, green, blue, pink), with no text and no logo on any box. The tugboat (#153) works for **"Pumpkin Tugs 南瓜拖船"** (pumpkin-orange hull, leaf-green trim, a cream wheelhouse, navy windows). The tall ship (#152) sails for **"Pancake Otter Sailing 鬆餅水獺帆船"** (warm brown hull, a butter-yellow stripe, cream sails, dark brown masts and yards); its sails are plain shapes with no text and no logo, and no name of a real tall ship or sail-training ship is used (`test/models-tallship.test.js`). The default plane and the cruise ship keep their colours and have no operator (`livery: null`). Before the slice merges, the implementer searches that no real airline, ferry line, shipping line or boat company uses the name and records the search on the PR.
   - Card labels (`labelKey`): `model_airplane` ("Little plane" / "小飛機"), `model_a350` ("A350-1000" in both languages), `model_a380` ("A380" in both languages), `model_prop` ("Propeller plane" / "螺旋槳飛機"), `model_b747` ("747" in both languages), `model_ship` ("Cruise ship" / "郵輪"), `model_ferry` ("Ferry" / "渡輪"), `model_container` ("Container ship" / "貨櫃船"), `model_tug` ("Tugboat" / "拖船"), `model_tallship` ("Tall ship" / "大帆船"). Every Han character gets zhuyin (the existing `i18n.test.js` check covers new keys automatically).
   - Q4: aircraft names are plain model labels. Manufacturer names may appear only inside `model_*` label strings and the not-affiliated note. Nothing anywhere names a real airline, ferry operator, shipping line, boat company or sailing ship company, or draws a logo.
   - The note: `about_notAffiliated` (zh-TW and English), shown on the start screen, and the same sentence in the README: the aircraft names are descriptive labels, the airlines, ferry lines, shipping lines, boat companies and sailing ship companies are made up, and the app is not affiliated with any aircraft maker, airline, ferry operator, shipping line, boat company or sailing ship company (shipping lines added with the container ship, #151, boat companies with the tugboat, #153, and sailing ship companies with the tall ship, #152).

### Data flow

1. Start screen: `chosen = loadVehicle(port, registry)`; `model = loadModel(port, entryOf(chosen))`; the row shows that vehicle's available models with `model` pressed.
2. Tap a model card: `rememberModel(port, vehicle, id)`; tap Mission or Free fly: `onStart(mode, vehicle, model)`.
3. `startFlight` calls `spawnVehicle(vehicle, spawnOf(vehicle), registry, model)`; `scene.init(canvas, WORLD, module.modelId)` picks the model's mesh; the loop runs exactly as today with that module.
4. A stamp is a stamp per landmark, whichever model won it (the existing "one stamp per landmark across vehicles" rule extends to models). The passport does not show the model.

Failure paths: an unknown or unavailable stored model, or an unknown `?model=`, gives the default model; a model id the view has no mesh for cannot compile (the `Record<ModelId, …>` type) and, if forced, `vehicleModel` still throws as today rather than drawing another vehicle.

## Language choices

| Component | Language | Why this one | Type gate in CI |
|-----------|----------|--------------|-----------------|
| Model contract (`types/contracts.d.ts`) | TypeScript declarations | The single source of truth for every seam, as today | `tsc -p tsconfig.core.json --noEmit` |
| Model specs, factories, registry, `loadModel` logic | JavaScript ES2022 + JSDoc | Pure core under the binding no-build rule; runs in the browser and `node --test` untransformed | `tsc -p tsconfig.core.json --noEmit` (no DOM, no three) for `js/vehicles/**`; `tsc -p tsconfig.json` for `js/app/storage.js` |
| Model cards, meshes | JavaScript ES2022 + JSDoc | Adapters; three.js types from pinned `@types/three` | `tsc -p tsconfig.json --noEmit` |
| Card art | SVG (hand-made) | Same as the landmark icons: static, license-free, no build | the file-existence test |

No new language, runtime library or build step.

## Contracts

| Boundary | Contract | Runtime check |
|----------|----------|---------------|
| Vehicle directory ↔ registry | `ModelSpec`, `ModelEntry`, `RegistryEntry.models` | compile time for the spec's shape (`@satisfies` rejects an extra `feel` or `hull` key only in a bare object literal) plus, at test time, the conformance test over every model of every entry and the "feel only" allowlists |
| Registry ↔ composition root | `resolveModel`, `findModel`, `spawnVehicle(…, modelId?)` returning a `VehicleModule` | compile time plus table tests |
| Core ↔ view | `VehicleModule.modelId` (now a `ModelId` value) → `VEHICLE_MODELS: Record<ModelId, VehicleModel>` | compile-time exhaustiveness plus the mesh tests |
| `localStorage` ↔ app | keys `pqk_model_<VehicleId>`, raw `ModelId` strings | parsed, not cast: `loadModel` accepts only an id the entry offers as available; table test of garbage values |
| URL query ↔ app | `?mode` and the new `?model`, read by `startFlags(params, registry)` (`js/app/flags.js`); `test`, `ship` and `tier` keep their readers | `findModel` accepts only an available id; anything else is the default airplane |
| i18n | `labelKey`, `Livery.nameKey`, `about_notAffiliated` are `StringKey`s | key parity at compile time; zhuyin coverage test |

## Test strategy

Every new test is written red first: the PR shows it failing (against the code before the change, or against a deliberate one-line perturbation for a guard that is green from day one) and then passing. Test oracles never come from the code under test: expected values are literals or fixtures under `test/support/`, recorded independently.

### 1. Model contract and registry (`test/models.test.js`, `test/contracts.test.js`)
- `the default model's module is today's module`: `resolveModel(airplaneEntry, 'airplane').module === AIRPLANE`, the same for the ship, and `entry.module === entry.models[0].module` for every entry with models.
- `resolveModel table`: (known available id, known unavailable id, unknown id, undefined, `'__proto__'`, a ship id asked of the airplane entry) → the expected model; the fallback is always `models[0]`.
- `findModel table`: every available id → its vehicle; unknown and unavailable ids → null.
- `model ids are unique across vehicles, and every default model's id is its vehicle's id`.
- `conformance over every model`: the existing `VehicleModule` conformance test widens from every registry entry to every `ModelEntry` of every entry (available or not): spawn, 600 neutral steps finite, gauges, guidance script, prompt keys.
- `feel only`: every spec's `feel` keys are a subset of a literal allowlist written in the test (`['vMax','speedTau','pitchRateDeg','bankRateDeg','kTurn']` and the ship's six), every value finite and inside a literal range table in the test (aircraft `vMax` 70 to 110, so rotate speed is always reachable; ship `vMax` 10 to 20), and every ship `hull` no larger than 40 × 10. The type check rejects an extra key only in a bare object literal, so this test is what rejects one in a frozen or stored object, as well as checking the values.
- `every feel key reaches the built module` (`test/models-feel-keys.test.js`): for each key of `PlaneFeel` and `ShipFeel`, one case builds the default spec with that key changed and measures a behaviour only that key moves, against a number worked out in the test; the key lists come from `test/support/feel-keys.js`, the allowlist the "feel only" test uses, which `tsc` checks against `PlaneFeel` and `ShipFeel`, and a test fails if a key on that list has no case. One more case pins that the hull's half length changes the reset search's per-spot reserve.
- `the guidance, gauge thresholds and docking limits are the same object for every model of a vehicle`: `module.guidance` is shared across a vehicle's models (strict identity), so no model has its own co-pilot.

### 2. Default unchanged: the pinned fingerprint (`test/models-fingerprint.test.js`)
- Fixture `test/support/golden-fingerprint.js`, recorded by running today's `mission-golden` seeds 1 to 3 and `ship-golden` seed 1 at each of the four pads on commit `9143a89`, before any refactor: per run, the tick of the award and the final state (`pos`, `heading`, `speed`, `tick`) serialised with full precision. The fixture header names the commit and the command that produced it. The airplane runs were recorded again on purpose for #271 (the roll-out eases back to the runway direction): only the final x, z and heading moved. The ship runs and the widened fixture below did not move.
- `the default airplane and ship fly the golden runs exactly as recorded`: rerun the same runs through `AIRPLANE` / `SHIP` and compare with `assert.deepStrictEqual` (exact doubles, no tolerance).
- Red-first evidence: the PR shows the test failing with `kTurn` set to `3 + 1e-12` in a scratch commit, then green.
- Widened (#187, `test/models-fuzz-fingerprint.test.js`): fixture `test/support/fuzz-fingerprint.js`, also recorded on `9143a89` (by `tools/record-fuzz-fingerprint.mjs`). Seeded random-input runs from the runway, the harbor and places the golden runs never reach (the world edge, above the ceiling, near the stall floor, low over the hills, the approach), with the bumps and resets they run into, each pinned by a SHA-256 of every step's record (the whole vehicle state, events, co-pilot state and lines, mission, gauges in every phase, camera pose in every view) plus its final state; and boundary probes that bisect, to adjacent doubles, where the takeoff gauge, the `gearUp` and `descend` steps, the airplane and ship edge assists and the hard landing flip, plus one edge-assist step and one cruise reset.
- Limit of the widened fingerprint: two fixes that landed after `9143a89` change the airplane on purpose, contact over the sea at the drawn water (#82) and a no-checkpoint bump on or beside the runway resetting on the runway (#46), so behaviour they touch cannot be pinned against `9143a89`. The scenarios were chosen to stay out of both paths; the test passing on today's tree is what shows each run's records equal the ones `9143a89` produced.

### 3. Every model finishes: the "never harder" guard (`test/models-golden.test.js`, `test/models-feel.test.js`)
- `every airplane model: the default-tuned golden pilot completes takeoff → fly-by → soft landing → stamp within 10 simulated minutes, seeds 1-3, with no bump and the lowest airborne speed ≥ vMinAir + 5`. The pilot is `test/support/golden-pilot.js` unchanged: its gains are tuned for today's plane and it does not read the model. A model it cannot finish is by definition harder than the default, and the test rejects the model's tuning, not the pilot. The oracle is the award event and the literal limits, never the model's numbers.
- `every ship model: the scripted child (test/support/ship-child.js, which reads only the co-pilot step and the HUD arrow) docks softly at all four ship pads for seeds 1-3 within 10 simulated minutes`, and `a child who comes in too fast bumps, goes round and docks softly`, both from `ship-docking-flight.test.js`, now looped over the ship models.
- `every model, bit for bit`: the same seed gives the same run twice; seeds differ.
- Per-model property tables (`models-feel.test.js`), the airplane and ship property tests looped over every model with literal limits: full throttle reaches rotate speed within 20 s; releasing the controls levels the plane within 3 s; no stall over 60 s of idle nose-up; ceiling never exceeded by more than 50 m; the world-edge assist turns back with no event; 100 seeded fuzz input streams stay finite and inside the limits. Ship: the speed and turn tables' signs and orders (faster with more throttle, turn rate grows with speed, stopped turn rate above zero); `test/ship-fuzz.test.js` and `test/ship-reset-budget.test.js` (at most 16,000 `isWater` queries per reset in place) looped over the ship models. Each fuzz run lasts 15,000 steps, times 16 / top speed for a model slower than 16 m/s, so a slower model has the time to meet the shore in every seed (#223); probes at 8, 11 and 14 m/s and on small hulls, not shipped, hold it to that.
- `the model is the only difference`: for each model, a run of `stepFlight` with that model and one with the default share the co-pilot's step sequence ids for the takeoff phase (the same prompts, in the same order).

### 4. Persistence and flags (`test/save.test.js`, new `test/model-choice.test.js`)
- `model choice`: a remembered available model comes back through a fresh port, per vehicle independently; unknown, unavailable, empty, garbage and another vehicle's model id give the default; the keys are exactly `pqk_model_airplane` and `pqk_model_ship` (literal strings in the test); `pqk_save` is byte-identical before and after `rememberModel`, and `loadModel` performs no write (a counting fake port).
- `?model= flag table`: (`mode=mission&model=ferry` → ship + ferry; `mode=free&model=a350-1000` → airplane + A350; `mode=mission` → airplane + default; `mode=mission&model=bogus` → airplane + default; `model=ferry` without `mode` → the start screen) through `startFlags`, which takes no storage port and so cannot write.

### 5. Start screen (`test/start-screen.test.js`, fake DOM, real i18n)
- With a registry fixture of two models per vehicle (written in the test, so the slice can land before the real models): the row shows the selected vehicle's models in order, the default pressed; tapping a model card presses it, calls `onSelectModel` and `onStart` gets the model; tapping the other vehicle redraws the row with that vehicle's models and its `chosenModels` entry; a one-model vehicle shows no row; unavailable models are absent; every card has `data-model`, an `img` with `alt=""` and a label set through `i18n.set` (zhuyin ruby in zh-TW).
- `the about line shows the not-affiliated note in both languages`.

### 6. Meshes, budget and camera (`test/view-harbor.test.js`, `test/view-budget.test.js`, `test/camera-pose.test.js`, `test/ship-camera.test.js`)
- `every ModelId has a mesh builder and a card SVG` (a literal list of the shipped ids in the test, plus `VEHICLE_MODELS` keys equal to the registry's model ids).
- `per-model mesh cap`: every aircraft mesh ≤ 1,200 triangles and every ship mesh ≤ 2,000; the caps are literals in the test.
- `scene budget (every model id × both tiers) ≤ 60,000`: the existing loop over `['airplane', 'ship']` becomes a loop over every model id, with the glide-path hoops shown for aircraft models.
- `ship models: the mesh's waterline box matches the model's hull (within 0.5 m), bow along -z, waterline at y = 0`, the existing cruise-ship test looped over ship models, with the hull sizes taken from a literal fixture `test/support/model-hulls.js`, not from the spec.
- `the declared camera bounds contain the mesh` (existing test, now every model, with three's `Box3` over the real mesh) and `every view keeps every corner of the bounds within FRAME_HALF_ANGLE_DEG, outside the bounds and above the ground and the water at every grid pose` (existing `camera-pose` tests, looped over every model's module).
- `liveries paint the mesh`: the A350's and the ferry's materials use exactly their livery's colours (no colour outside the livery and a neutral grey list), so the paint on the card and the paint in the air agree.

### 7. Trademark guard (`test/trademarks.test.js`)
- Fixture `test/support/trademarks.js`: a denylist of real airline names and brands (for example EVA Air, China Airlines, Starlux, Cathay, Singapore Airlines, Emirates, Qatar, Lufthansa, Air France, KLM, British Airways, Qantas, ANA, JAL, Delta, United, American Airlines, Southwest, Ryanair, easyJet), real ferry and cruise operators (for example Stena, P&O, DFDS, Carnival, Royal Caribbean, Princess Cruises, Star Cruises, Tallink, Viking Line), and the words "logo" and "livery of" next to any of them. Case-insensitive, whole-word, zh-TW names included (長榮, 華航, 星宇, 國泰).
- `no real airline or operator name in the repo's shipped files`: scans every file the deploy whitelist ships (`index.html`, `css/`, `js/`, `assets/`) and `README.md`, every string value in `EN` and `ZH_TW`, and every `Object3D.name` in every model's mesh.
- `manufacturer names appear only in model labels and the note`: "Airbus", "Boeing", "空中巴士", "波音" occur only in `model_*` and `about_notAffiliated` strings and in the README's note.
- `every livery name is not on the denylist` and `no mesh uses a texture or an image` (a traversal asserting every material's `map` is null).
- `the README and the about text carry the not-affiliated note` (both languages; the README sentence matched literally inside its section, the way `readme-controls.test.js` reads the Controls section).

### 8. E2E (`e2e/models.spec.js`, Playwright, screenshots per step)
- `pick the A350-1000 on the start screen, fly the mission to a stamp, reload: the A350-1000 card is still pressed`. Real taps on the vehicle and model cards; `snapshot().modelId === 'a350-1000'` and `#flight[data-model="a350-1000"]`; then the golden pilot through `setPilot` to the stamp on the passport.
- `pick the ship and the ferry, dock to a stamp, reload: the ferry is remembered; switching to the airplane shows its own remembered model`.
- `model cards are ≥ 48 px, have a picture and a label; zhuyin ruby in zh-TW`.
- `every model in every view keeps its whole mesh in frame` (`?test=1&mode=mission&model=<id>`): cycle the four views and project the bounds' corners (from the literal fixture `test/support/model-bounds.js`) through the real three camera's `rendered` matrices, as `e2e/ship-views.spec.js` does today; every corner inside normalised device coordinates.
- `no console error and no request to another origin` for each model, in the low tier (the e2e default, #267; `map-look.md` §6), as `e2e/harbor.spec.js` does for the ship.

### Mocked vs real

As in [`kid-pilot-sim.md`](kid-pilot-sim.md): the cores, co-pilot, mission and three.js geometry are real; storage is a fake port in Node and real `localStorage` in e2e; the start-screen unit test uses the existing tiny fake DOM. Frame rate and "can a child tell the models apart" are not testable in CI and go to the tablet pass.

## Delivery slices

Each slice is one issue and one green PR. "Blocked by" lists only real edges. Needs-verification slices get a row on the next release's verification ticket for the owner's batched tablet pass.

| # | Slice | Story | Size | Model | Needs verification (tablet) | Blocked by | Acceptance criterion |
|---|-------|-------|------|-------|------------------------------|------------|----------------------|
| M0 | **Model contract** *(contract first)*: the types in `contracts.d.ts`; `createPlaneDynamics` / `createShipDynamics` / gauge factories with today's exports kept; `createAirplane(spec)`, `createShip(pads, spec)`; `models.js` with the two default specs only; `RegistryEntry.models`, `resolveModel`, `findModel`, `spawnVehicle(…, modelId?)`; `VEHICLE_MODELS` typed `Record<ModelId, …>`; the pinned fingerprint fixture and test; the guard suites (§1, §3, §6 budget and camera loops) written over "every model", running on the two defaults; `snapshot().modelId` and `#flight[data-model]` | 1 | M | opus (determinism-critical refactor of both cores) | no | none | CI green; `resolveModel(…,'airplane').module === AIRPLANE`; the fingerprint test equals the values recorded on `9143a89`, with its red-first run on the PR; every existing test passes unedited except the loops widened from vehicles to models |
| M1 | **A350-1000**: spec (feel, camera, livery "Cloud Bunny Air"), `buildA350Mesh`, card SVG, `model_a350` and livery strings with zhuyin; `available: true` | 3 | M | opus (feel tuning has to stay inside the default-pilot guard) | yes: look, feel, and that a child finishes takeoff, fly-by and landing unaided | M0 | The M0 guard suites are green for `a350-1000` (default-tuned golden pilot, seeds 1-3, no bump; property tables; mesh ≤ 1,200; scene ≤ 60,000 both tiers; bounds contain the mesh; in frame in every view); the name search recorded on the PR |
| M2 | **Ferry**: spec (feel, hull 30 × 8, camera from the hull, livery "Bubble Ferry"), `buildFerryMesh`, card SVG, strings; `available: true` | 4 | M | opus (hull change touches the reset budget and docking) | yes: look, feel, and that a child docks unaided | M0 | The M0 guard suites are green for `ferry` (scripted child docks softly at all four pads, seeds 1-3; go-around; fuzz; reset ≤ 16,000 queries; mesh ≤ 2,000 and matches the hull; scene ≤ 60,000 both tiers; in frame in every view) |
| M3 | **Model cards and choice**: the `.model-cards` row, `StartOptions` and `onStart(mode, vehicle, model)`, `loadModel` / `rememberModel`, the `?model=` flag, `main.js` wiring, CSS, the README "Model cards" and flag rows | 2 | M | sonnet | yes: card size and legibility, a child can pick | M0 | `start-screen.test.js` with the two-model fixture, `model-choice.test.js` and the flag table are green; with only the default models the real start screen is unchanged (no row) |
| M4 | **Trademark guard and note**: the denylist fixture and `trademarks.test.js`; `about_notAffiliated` strings and the start-screen about line; the README note | 5 | S | sonnet | no (the owner reviews the names during M1/M2's tablet rows) | none | `trademarks.test.js` green on master and red on a scratch commit that adds "EVA Air" to a string; the note in the README and on the start screen in both languages |
| M5 | **Model e2e and docs fan-in**: `e2e/models.spec.js` (§8), the in-frame e2e per model, the README "Models" section, the `kid-pilot-sim.md` updates listed below | 2, 3, 4 | M | sonnet | yes: the batched tablet pass of the whole flow | M1, M2, M3 | `e2e/models.spec.js` green in CI with screenshots per step; README and design doc sentences match the shipped behaviour |

**Parallelism.** M0 and M4 start at once (M4 scans whatever strings exist, so it has no edge). After M0 merges, M1, M2 and M3 run in parallel: M3 tests its row against a two-model registry fixture, so it does not wait for the real models. M5 fans in.

**Critical path: `M0 → M1 → M5`** (and the equally long `M0 → M2 → M5`, `M0 → M3 → M5`): three links. Each edge is real:
- **M0 → M1, M2, M3:** the models are `ModelSpec`s built by the factories and listed in `RegistryEntry.models`, and the cards read that list; without M0 each would invent its own shape, and the guard suites that prove "feel only" live in M0.
- **M1, M2, M3 → M5:** the e2e taps a real non-default model card and flies it to a stamp, which needs both a real model and the cards; the README's Models section describes what M1 to M3 shipped.

P1 models (A380, 747, propeller plane, container ship, tall ship, tug) are each one slice blocked only by M0, landing with `available: false` and the guard suites green, then flipped to available; they add no chain.

## Deviations from the default stack

None beyond those recorded in [`kid-pilot-sim.md`](kid-pilot-sim.md) (D1 to D8: no backend and no protobuf, JS with JSDoc instead of `.ts`, no React or Tailwind, Docker for dev only, hand-written parsers instead of zod, Three.js as the one runtime library, ESM with an import map, Playwright). The new runtime input (`pqk_model_<VehicleId>`) gets a hand-written parser (`loadModel`) under D5, with its table test.

## Rejected alternatives

- **Each model as its own registry entry** (`{ id: 'a350', … }` next to `airplane` and `ship`). It would widen `VehicleId`, and the code that branches on the vehicle (`flightOver` on `module.id === 'ship'`, `defaultView(module.id)`, the spawn point, the mission order `SHIP_ORDER`, `pqk_vehicle`, the start screen's vehicle row) would all need to learn that `a350` is an airplane. A model is a variant of a vehicle, not a vehicle; keeping it inside the entry leaves all of that untouched.
- **Tuning passed at run time** (a `tuning` field on `StepContext` or on the vehicle state). It changes the step signature of both cores and every caller and test, and puts model data in the hot path where a wrong table could reach the default flight. Closing the factory over a frozen table keeps the signatures and makes the default module literally today's object.
- **One JSON key for every vehicle's model** (`pqk_model = {"airplane":"a350-1000"}`). It needs a JSON parser, a corrupt-value path and a decision about backups, for a value whose loss costs nothing. Two raw keys follow the `pqk_vehicle` precedent with no new failure mode.
- **Per-tier model detail (LOD).** The worst frame leaves 1,632 triangles for an aircraft and 4,612 for a ship; a single mesh under the caps fits both tiers, so a second mesh per model would be cost with no benefit today.

## What would change at 10x

- **Ten times the models (about 100):** eager module construction and a single card row stop fitting; build modules lazily in `resolveModel` (still cached, still identity for the default) and page or group the cards. The contract does not change.
- **Ten times the scenery:** the aircraft cap (1,200) breaks first; the answer is per-tier model detail or cutting scenery, decided against the budget test's numbers.
- **Per-model difficulty (PRD P2):** would move thresholds into the spec and needs per-model co-pilot thresholds; it would replace the "feel only" guard with a per-model finishability target and is a PRD change first.

## Docs and README impact

- **`README.md`** (M3, M4, M5): a "Model cards" paragraph under "Start screen" (the second row, default preselected, remembered per vehicle); the `?model=` rows in "Skipping the start screen" (and the sentence "The ship is only reachable from the start screen" replaced, since `?mode=mission&model=ship` reaches it); "Saved data" gains the model choice; a "Models" section listing the shipped models with one line of feel each; the not-affiliated note in both languages.
- **`docs/architecture/kid-pilot-sim.md`** (M5): component 2's registry paragraph gains `models` and points here; component 7 and the Contracts table gain the `pqk_model_<VehicleId>` keys; component 8's "the last chosen vehicle is the one exception" becomes "the last chosen vehicle and model are the exceptions"; component 9's harbor paragraph says the mesh is picked by the model's `modelId`; the URL query row gains `model`.
- **`docs/product/vehicle-models.md`** is not edited by this design.

## Decided by the owner

All four were answered on 2026-12-29 and accepted as proposed.

1. **Fictional names.** "Cloud Bunny Air 雲朵兔航空" for the A350-1000 and "Bubble Ferry 泡泡渡輪" for the ferry, each checked against real operators by a search recorded on its PR.
2. **Models not yet available.** Hidden from the start screen (no "coming soon" model cards).
3. **Default model card labels.** "Little plane 小飛機" for today's box plane and "Cruise ship 郵輪" for today's ship.
4. **`?model=` without `?test=1`.** Allowed, like `?mode=` (shared links); it never changes the remembered choice.
