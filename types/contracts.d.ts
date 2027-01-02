// types/contracts.d.ts — v1. The single source of truth for every module seam.
// The browser never loads this file; it exists only for `tsc --noEmit`.
// Implementations annotate against these types, so drift fails the type gate.
// See docs/architecture/kid-pilot-sim.md, "Contracts".

export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };
export type VehicleId = 'airplane' | 'ship' | 'rocket';
export type Lang = 'zh-tw' | 'en';
export type LandmarkId = 'taipei101' | 'eiffel' | 'pyramids' | 'liberty'
                       | 'fuji' | 'greatwall' | 'sydney' | 'bigben';
export type StringKey = keyof typeof import('../js/i18n/strings.js').EN;

// 'rudder' is the ship's left/right axis; it travels in ControlInput.bank (-1 left .. +1 right).
export type ControlKind = 'throttle' | 'pitch' | 'bank' | 'rudder' | 'flaps' | 'gear';
export interface ControlInput {
  readonly throttle: number;  // 0..1, absolute (slider)
  readonly pitch: number;     // -1..1, + = nose up
  readonly bank: number;      // -1..1, + = right; the ship's rudder (#68)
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
/** The ship (#68): `throttle` is the commanded 0..1, `rudder` the rudder's current -1..1 (+ = right). */
export interface ShipState extends BaseVehicleState {
  readonly throttle: number; readonly rudder: number;
}

/**
 * 'shore' (#68): a ship's hull touched land, the shore or a pier.
 * 'dock' (#70): a ship came into a berth too fast or at too steep an angle (a hard bump, gentle).
 */
export type BumpReason = 'off-runway' | 'hard-landing' | 'gear-up' | 'terrain' | 'shore' | 'dock';
export type SimEvent =
  | { readonly type: 'liftoff' }
  | { readonly type: 'touchdown'; readonly soft: true }
  /** A ship came into the berth of a ship pad softly (#70): `at` is the pad's landmark. */
  | { readonly type: 'docked'; readonly at: LandmarkId }
  | { readonly type: 'bump'; readonly reason: BumpReason }
  /** The vehicle hit a solid building (building-crash.md): what it was, and a point on it next to the vehicle. */
  | { readonly type: 'crash'; readonly what: BuildingName; readonly at: Vec3 };

// ---- building crash (docs/architecture/building-crash.md) ----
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

/** A vehicle touching a building: the solid it hit, and a point on or in the building next to the vehicle. */
export interface CrashHit { readonly building: Building; readonly solid: Solid; readonly at: Vec3 }

export interface WorldQuery {
  heightAt(x: number, z: number): number;
  runwayAt(x: number, z: number): { readonly along: number; readonly across: number } | null;
  readonly halfSize: number;
  /** No ground is higher than this, in metres: a safe upper bound, not the real maximum. Lets a reset clear every hill, not just the one under the plane. */
  readonly maxHeight: number;
  /** True where the ground lies below the water surface: open sea a ship can sail on (#67). */
  isWater(x: number, z: number): boolean;
  /** Metres to the nearest shore (the waterline), from the water or from land (#67). */
  distanceToShore(x: number, z: number): number;
  /** Where a ship starts: afloat at the harbor quay, stopped, facing out to sea (#67). */
  readonly harborSpawn: SpawnPoint;
  /** The solid buildings a vehicle can hit: exactly what its stage draws. Missing: nothing is solid (test fakes). */
  buildings?(vehicle: VehicleId): readonly Building[];
}
export interface StepContext { readonly world: WorldQuery; readonly dt: number }
export interface SpawnPoint { readonly pos: Vec3; readonly heading: number; readonly airborne: boolean; readonly speed?: number }

/** A landmark is data (design doc, component 5). `icon` is a path under assets/landmarks/. */
export interface Landmark {
  readonly id: LandmarkId;
  readonly nameKey: StringKey;
  readonly factKey: StringKey;
  readonly pos: Vec3;
  readonly radius: number;
  readonly flybyAltMax: number;
  readonly icon: string;
}

export type Zone = 'green' | 'yellow' | 'red';
export interface GaugeReading { readonly kind: 'speed' | 'altitude'; readonly value: number; readonly max: number; readonly zone: Zone }

export type Phase = 'takeoff' | 'cruise' | 'landing' | 'done';
/**
 * Where a bump puts the vehicle back. 'none' (cruise, or a finished script): it stays where it is (the airplane lifted clear),
 * except an airplane on or beside the runway, which goes back on the ground at the runway start (#46).
 * 'dock-approach' (#70): the ship's docking steps; back to the start of the mission's target dock's approach.
 */
export type Checkpoint = 'runway-start' | 'approach-start' | 'dock-approach' | 'none';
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
   * bump and a landing bump with the same reason go to different places (#34). `mission` is
   * the flight's mission (null in free fly), so a checkpoint that depends on the target goes
   * where the co-pilot's steps point: the ship's `dock-approach` is the approach start of the
   * mission's target dock (#70). A vehicle whose checkpoints do not depend on it (the
   * airplane) ignores it.
   */
  resetAfterBump(s: S, checkpoint: Checkpoint, world: WorldQuery, mission?: MissionState | null): S;
  /**
   * A calm state after hitting a building (building-crash.md, decision 3): a fixed distance back
   * from it, facing the mission's current target. Ticks keep counting. Optional: a module without
   * it (the rocket, later) has no building collision. Every registry module declares it.
   */
  restartAfterCrash?(s: S, hit: CrashHit, world: WorldQuery, mission?: MissionState | null): S;
  gauges(s: S, phase: Phase): readonly GaugeReading[];
  readonly guidance: GuidanceScript<S>;
  readonly modelId: string;           // view picks the mesh builder by this id
  /**
   * Where the camera sits for each view (#106). Optional: a module without it (the rocket,
   * later) gets DEFAULT_CAMERA_OFFSETS in js/core/camera.js. Every registry module declares it.
   */
  readonly cameraOffsets?: CameraOffsets;
  /**
   * The panel in the cockpit view (cockpit dashboard design). Optional: a module without it (the
   * rocket, later) keeps the HUD in every view. Every model of a vehicle has the same one.
   */
  readonly dashboard?: DashboardSpec;
}

/** The camera views, in the order the view button cycles them (#78). */
export type CameraView = 'cockpit' | 'chase' | 'side' | 'top-down';
/**
 * An outside view: the camera on a sphere of `distance` metres round the vehicle's origin,
 * `azimuthDeg` clockwise from the nose seen from above (180 = behind, -90 = the left side),
 * `elevationDeg` above the horizon (90 = straight above). It looks at the point `lookUp`
 * metres above the origin (world up), so a positive value sets the vehicle lower in the picture.
 */
export interface OrbitOffset {
  readonly distance: number; readonly azimuthDeg: number; readonly elevationDeg: number; readonly lookUp: number;
}
/** A vehicle's camera offsets, in its mesh's local frame: x right, y up, the nose along -z. */
export interface CameraOffsets {
  /** The pilot's (or captain's) eye: today's cockpit or bridge camera. */
  readonly cockpit: Vec3;
  readonly chase: OrbitOffset;
  readonly side: OrbitOffset;
  readonly topDown: OrbitOffset;
  /** A box round everything the mesh draws; an outside view never puts the camera inside it. */
  readonly bounds: { readonly min: Vec3; readonly max: Vec3 };
}
/** A camera pose in sim axes (x east, y up, z north): where it is, the point it looks at, its up. */
export interface CameraPose { readonly pos: Vec3; readonly target: Vec3; readonly up: Vec3 }

// ---- vehicle models (docs/architecture/vehicle-models.md, component 1) ----------------------
// Model ids are unique across vehicles, so a model id alone names its vehicle (the ?model= flag).
// The default model's id is its vehicle's id: today's modelId values stay as they are.
// A model id joins these unions in the slice that ships its mesh (the view's VEHICLE_MODELS is a
// Record<ModelId, …>, so an id without a mesh fails tsc): M1 added 'a350-1000', M2 added 'ferry',
// #148 added 'a380', #150 added 'prop', #149 added 'b747', #151 added 'container', #153 added 'tug', #152 added 'tallship'; P1 adds none.
export type AirplaneModelId = 'airplane' | 'a350-1000' | 'a380' | 'prop' | 'b747';
export type ShipModelId = 'ship' | 'ferry' | 'container' | 'tug' | 'tallship';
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
  readonly nameKey: StringKey;  // the made-up airline or ferry line, zh-TW and English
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

export interface CopilotState {
  readonly mode: 'mission' | 'free'; readonly stepIndex: number;
  readonly enteredTick: number; readonly hintLevel: 0 | 1 | 2;
  /** The corrective hint `wrong` last gave, so the engine can tell when it turns on. */
  readonly wrongKey?: StringKey | null;
}
export interface CopilotLine { readonly key: StringKey; readonly vars?: Readonly<Record<string, string>>; readonly kind: 'prompt' | 'hint' | 'praise' }

export interface MissionState {
  readonly target: LandmarkId; readonly flownBy: boolean;
  readonly heading: 'landmark' | 'home'; readonly awarded: LandmarkId | null;
}

export interface SaveV1 { readonly v: 1; readonly lang: Lang | null; readonly stamps: readonly string[] }
export interface StoragePort {
  read(key: string): string | null;
  /** True when the value reached storage; false when it only went to memory. */
  write(key: string, value: string): boolean;
  /** Keep this key in memory for the rest of the session: its later writes never reach storage. */
  hold(key: string): void;
}

export interface SkyState { readonly sunDir: Vec3; readonly skyTop: number; readonly skyHorizon: number; readonly sunColor: number; readonly sunIntensity: number; readonly ambient: number }
export interface FrameModel {
  readonly vehicle: BaseVehicleState; readonly prev: BaseVehicleState;
  readonly sky: SkyState; readonly arrow: number | null; readonly glidePath: boolean;
  /** The camera to draw from (#107): the shown pose of the current view (js/core/camera-follow.js). */
  readonly camera: CameraPose;
  /** The cartoon crash on screen (building-crash.md, decision 4): where, and seconds since the hit. Missing or null: none. */
  readonly crash?: { readonly at: Vec3; readonly t: number } | null;
}
export type Tier = 'high' | 'low';

// `View` names HTMLCanvasElement, so it lives in types/view.d.ts, which only the
// DOM-enabled tsconfig.json sees. This file stays compilable without the DOM lib.

// ---- map look (docs/architecture/map-look.md) -------------------------------------------
export interface HeightGrid { readonly n: number; readonly step: number; readonly heights: Float64Array } // n = 513, row 0 north (the mesh's order)
export type KeepOutKind = 'runway' | 'home' | 'pad' | 'harbor' | 'ship-pad';
export type KeepOut =
  | { readonly kind: KeepOutKind; readonly shape: 'circle'; readonly x: number; readonly z: number; readonly r: number }
  | { readonly kind: KeepOutKind; readonly shape: 'rect'; readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number };
export interface Road { readonly from: string; readonly to: string; readonly points: readonly (readonly [number, number])[]; readonly width: number }
export interface River { readonly points: readonly (readonly [number, number])[]; readonly widthStart: number; readonly widthEnd: number }
export interface Town {
  readonly landmarkId: LandmarkId; readonly x: number; readonly z: number; readonly r: number;
  /** The street grid's direction: radians from +x (east) towards +z (north), Math.atan2(dz, dx) along the road. */
  readonly angle: number;
}
export interface PatchSlot { readonly landmarkId: LandmarkId; readonly x: number; readonly z: number; readonly halfSize: number }
export interface GroundLayout {
  readonly roads: readonly Road[]; readonly river: River; readonly towns: readonly Town[];
  readonly keepOuts: readonly KeepOut[]; readonly patchSlots: readonly PatchSlot[];
}
export interface GroundImage { readonly size: number; readonly metresPerTexel: number; readonly data: Uint8Array<ArrayBuffer> } // RGBA8, row 0 south

// ---- P1: photo patches under the landmarks (#55; map look design, "Patch slots") ----
/** The licences the owner allowed on 2027-01-02 (docs/product/map-look.md, Decided). */
export type PatchLicence = 'copernicus-sentinel' | 'usgs-landsat-public-domain' | 'usda-naip-public-domain' | 'eox-s2cloudless-2016-cc-by-4.0';
/** Degrees: longitude east, latitude north (WGS84). */
export interface LonLatBounds { readonly west: number; readonly south: number; readonly east: number; readonly north: number }
/** World metres (x east, z north): the image's west edge lies on x0, its south edge on z0, north up. */
export interface WorldSquare { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number }
/** Where a real patch came from, as tools/bake-patches.mjs recorded it. */
export interface PatchSource {
  readonly provider: string; readonly product: string; readonly sceneId: string;
  readonly date: string; // acquisition date, YYYY-MM-DD
  readonly cloudCover: number; // the scene's cloud cover as its catalogue reports it, percent of the whole scene
  readonly licence: PatchLicence; readonly attribution: string; readonly url: string;
  readonly termsUrl: string; readonly termsCheckedOn: string; // the provider's terms, as a person checked them on that day
  readonly bounds: LonLatBounds; // the crop, in the source's real place
}
/** One baked patch (js/world/patch-sources.js, written by tools/bake-patches.mjs). */
export interface PatchRecord {
  readonly landmarkId: LandmarkId;
  readonly src: string; // same-origin path, assets/patches/<landmarkId>.webp
  readonly placeholder: boolean; // true: made locally, not a photo; never drawn outside ?test=1, never credited
  readonly world: WorldSquare; // the landmark's patch slot
  readonly source: PatchSource | null; // null exactly when placeholder
}
/** What the ground draws in one patch slot (map look design, the P1 seam). */
export interface GroundPatch { readonly slotId: LandmarkId; readonly src: string; readonly credit: string }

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
  readonly keys: Readonly<Partial<Record<InstrumentKind, string>>>; // redraw keys, one per instrument present (the ship has no altimeter)
}
