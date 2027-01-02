// main.js — the composition root: owns the loop and wires core, adapters and view.
// Slice 3: keyboard in, fixed-step airplane sim, cockpit view out. Slice 8 adds the co-pilot
// bubble, the gauges and the bump reset (stepFlight). Slice 7 adds the touch controls.
// Slice 12: the stamp award is saved, the passport shows it once the plane has stopped, and
// ?test=1 runs the flight on the test hook's manual clock. #72: the ship's soft dock at the
// target stamps too, and the flight ends once the ship has stopped in the berth (flightOver).
// #107: the view button and the V key cycle the camera views; each frame draws from the shown
// camera (followCamera). The view is a camera setting only: the fixed steps never read it.
// #245: in the cockpit view the instrument panel (ui/dashboard.js) takes the HUD's place; CSS
// shows one or the other by #flight[data-view].
// Map look G1 (#233): the start screen prewarms the painted ground map (ground-cache.js).
// #55: the landmark photo patches load after the start screen (or, on a link that skips it, the
// flight) has been drawn; the dev mode (?test=1) loads the placeholder patches too. The start
// screen carries the real patches' credits line.

import { defaultView } from '../core/camera.js';
import { followCamera, nextView } from '../core/camera-follow.js';
import { DT, MAX_FRAME_DT, accumulate, lerpState } from '../core/clock.js';
import { NEUTRAL_MAP, mapInput, viewKeyDown, withInput } from '../core/input-map.js';
import { attachKeyboard } from '../input/keyboard.js';
import { attachTouch } from '../input/touch.js';
import { attachSunButton } from '../ui/sun-button.js';
import { attachViewButton } from '../ui/view-button.js';
import { warmGround } from '../view/ground-cache.js';
import { PATCHES, loadPatch } from '../view/patch-cache.js';
import { creditLine, groundPatches } from '../world/ground-patches.js';
import { PATCH_SOURCES } from '../world/patch-sources.js';
import { tierFlag } from '../view/quality.js';
import { createCopilot } from '../core/copilot.js';
import { createInstruments } from '../core/instruments.js';
import { createMission, landmarkById, missionArrow, pickTarget } from '../core/mission.js';
import { flightOver, stepFlight, stepMission } from './flight.js';
import { saveStamp } from './stamp.js';
import { startFlags } from './flags.js';
import { createStorage, loadModel, loadSave, loadVehicle, rememberModel, rememberVehicle, writeSave } from './storage.js';
import { installTestHook, testHookWanted, testRegistry } from './test-hook.js';
import { createI18n, pickLang } from '../i18n/i18n.js';
import { renderCopilot } from '../ui/copilot-bubble.js';
import { attachDashboard } from '../ui/dashboard.js';
import { renderHud } from '../ui/hud.js';
import { clearFlyby, FLYBY_SHOW_S, showFlyby } from '../ui/flyby.js';
import { renderPassport } from '../ui/passport.js';
import { renderStart, showScreen } from '../ui/screens.js';
import { renderTargetCard } from '../ui/target-card.js';
import { createView } from '../view/scene.js';
import { REGISTRY, spawnVehicle } from '../vehicles/registry.js';
import { SHIP_ORDER, shipArrowTarget } from '../vehicles/ship/index.js';
import { ORDER } from '../world/landmarks.js';
import { HARBOR_SPAWN, HOME_RUNWAY_START, WORLD, shoreSegments } from '../world/terrain.js';
import { inApproachCorridor } from '../world/approach.js';
import { SUN_PRESETS, advanceClock, nextSunPreset, sunAt } from '../world/sun.js';

/**
 * Starts loading the landmark photo patches once the current screen has been drawn: after the next
 * animation frame and then a task, so the first paint never waits for them. Real patches always;
 * the placeholders only in the dev mode (?test=1). Same-origin requests only (loadPatch).
 * @param {Window} win
 * @param {URLSearchParams} params
 * @returns {void}
 */
function warmPatchesAfterPaint(win, params) {
  const patches = groundPatches(PATCH_SOURCES, testHookWanted(params));
  win.requestAnimationFrame(() => {
    win.setTimeout(() => PATCHES.warm(patches, (src) => loadPatch(src, win)), 0);
  });
}

/** Seconds the "bump, try again" line stays up before the repeated prompt replaces it. */
const BUMP_SHOW_S = 1.5;

/** @typedef {import('../../types/contracts.js').Lang} Lang */
/** @typedef {import('../../types/contracts.js').ModelId} ModelId */
/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').StoragePort} StoragePort */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('./test-hook.js').TestPilot} TestPilot */

/**
 * The app shell: the start screen picks the mode and the language, then the flight starts.
 * `?mode=mission` or `?mode=free` skips the start screen (tests and shared links); `?model=<id>`
 * with it picks the model (startFlags). A flag never writes the remembered vehicle or model.
 * @param {Document} doc
 * @returns {void}
 */
export function main(doc) {
  const win = doc.defaultView;
  if (!win) throw new Error('main: no window');
  const port = createStorage();
  let save = loadSave(port).save;
  let lang = pickLang(save.lang, win.navigator.language);
  const body = doc.body;
  const startRoot = doc.getElementById('start');
  const passportRoot = doc.getElementById('passport');
  const params = new URLSearchParams(win.location.search);
  const registry = testRegistry(params, REGISTRY); // the real registry unless ?test=1&ship=1
  /**
   * The passport, with a way back. After a mission (`fresh` set) the new stamp is marked, and
   * back reloads the page: a clean start screen and a fresh flight for the next mission.
   * @param {string | null} fresh
   */
  const openPassport = (fresh) => {
    if (!passportRoot) return;
    const i18n = createI18n(lang);
    renderPassport(passportRoot, loadSave(port).save, i18n, fresh);
    const back = doc.createElement('button');
    back.type = 'button';
    back.className = 'back-button';
    i18n.set(back, 'nav_back');
    back.addEventListener('click', () => { if (fresh === null) showScreen(body, 'start'); else win.location.reload(); });
    passportRoot.prepend(back);
    showScreen(body, 'passport');
  };
  /**
   * @param {'mission' | 'free'} mode
   * @param {VehicleId} [vehicle]
   * @param {ModelId} [model] the model of that vehicle; the default when missing
   */
  const begin = (mode, vehicle = 'airplane', model = undefined) => {
    showScreen(body, 'flight');
    startFlight(doc, mode, vehicle, model, registry, createI18n(lang), port, (id) => openPassport(id));
  };
  const flags = startFlags(params, registry);
  if (flags) { begin(flags.mode, flags.vehicle, flags.model); warmPatchesAfterPaint(win, params); return; }
  /** @type {VehicleId | undefined} the card the child picked, kept across a language toggle */
  let chosen = loadVehicle(port, registry);
  /** @type {Partial<Record<VehicleId, ModelId>>} each vehicle's remembered model, kept across a language toggle */
  const chosenModels = {};
  for (const entry of registry) {
    const model = entry.available ? loadModel(port, entry) : undefined;
    if (model !== undefined) chosenModels[entry.id] = model;
  }
  if (!startRoot || !passportRoot) throw new Error('main: start and passport screens not found');

  const showStart = () => {
    const i18n = createI18n(lang);
    doc.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant-TW';
    renderStart(startRoot, {
      registry, i18n, chosenModels, credits: creditLine(PATCH_SOURCES), ...(chosen ? { selected: chosen } : {}),
      onSelect: (vehicle) => { chosen = vehicle; rememberVehicle(port, vehicle); },
      onSelectModel: (vehicle, model) => { chosenModels[vehicle] = model; rememberModel(port, vehicle, model); },
      onStart: (mode, vehicle, model) => { chosen = vehicle; rememberVehicle(port, vehicle); begin(mode, vehicle, model); },
      onLang: () => { lang = lang === 'en' ? 'zh-tw' : 'en'; save = writeSave(port, { ...save, lang }); showStart(); },
      onPassport: () => openPassport(null),
    });
    showScreen(body, 'start');
  };
  showStart();
  // Paint the ground map while the child chooses (map look design, decision 1): the flight
  // start then finds it ready, or finishes the rows left.
  warmGround((fn) => { win.setTimeout(fn, 0); });
  warmPatchesAfterPaint(win, params);
}

/**
 * Starts the flight from the home runway on the page's `canvas#view`.
 * @param {Document} doc
 * @param {'mission' | 'free'} mode
 * @param {VehicleId} vehicle the vehicle to fly; the airplane starts on the home runway, the ship in the harbor
 * @param {ModelId | undefined} modelId the model of that vehicle; undefined (or an unknown id) is the default
 * @param {readonly RegistryEntry[]} registry
 * @param {ReturnType<typeof createI18n>} i18n
 * @param {StoragePort} port where an awarded stamp is saved
 * @param {(stamp: string) => void} onLanded once the vehicle has stopped after a stamp (the plane on the runway, the ship in the berth); the flight ends
 * @returns {void}
 */
function startFlight(doc, mode, vehicle, modelId, registry, i18n, port, onLanded) {
  const win = doc.defaultView;
  const canvas = doc.querySelector('canvas#view');
  if (!win || !(canvas instanceof HTMLCanvasElement)) throw new Error('main: canvas#view not found');
  const spawned = spawnVehicle(vehicle, vehicle === 'ship' ? HARBOR_SPAWN : HOME_RUNWAY_START, registry, modelId);
  if (!spawned) throw new Error(`main: ${vehicle} is not available`);
  doc.getElementById('flight')?.setAttribute('data-vehicle', vehicle);
  doc.getElementById('flight')?.setAttribute('data-model', spawned.module.modelId);

  const { module } = spawned;
  let state = spawned.state;
  let prev = state;
  let controls = NEUTRAL_MAP;
  const ctx = { world: WORLD, dt: DT };
  let hours = /** @type {number} */ (SUN_PRESETS.morning); // the day clock (S4); the sun icon jumps it to presets
  const keyboard = attachKeyboard(win);
  const scene = createView();
  scene.init(canvas, WORLD, module.modelId);
  const forcedTier = tierFlag(new URLSearchParams(win.location.search).get('tier'));
  if (forcedTier) scene.setTier(forcedTier);
  // On the flight screen, so it goes away with it (the passport after a mission has no sun).
  attachSunButton(doc.getElementById('flight') ?? doc.body, () => { hours = nextSunPreset(hours); }, i18n);
  // The camera view (#107): kept for this flight, back to the vehicle's default on a new one.
  let view = defaultView(module.id);
  /** @type {import('../core/camera-follow.js').CameraFollow | null} null: the next frame shows the exact pose */
  let follow = null;
  /** @type {import('../../types/contracts.js').CameraPose | null} */
  let shownPose = null;
  let viewKeyHeld = false;
  const viewButton = attachViewButton(doc.getElementById('flight') ?? doc.body, view, () => cycleView(), i18n);
  doc.getElementById('flight')?.setAttribute('data-view', view);
  const cycleView = () => {
    view = nextView(view);
    follow = null;
    drawPanel(); // before it shows, so it is never a stale picture
    doc.getElementById('flight')?.setAttribute('data-view', view);
    viewButton.show(view);
  };
  const controlsRoot = doc.getElementById('controls');
  const touch = controlsRoot ? attachTouch(controlsRoot, i18n, module.controls) : null;

  // Free fly has no mission at all; a mission picks the first landmark without a stamp. The
  // ship only visits the landmarks with a ship pad, and its arrow leads to their docks (#70).
  const order = vehicle === 'ship' ? SHIP_ORDER : ORDER;
  const arrowTargetOf = vehicle === 'ship' ? shipArrowTarget : undefined;
  /** @type {import('../../types/contracts.js').MissionState | null} */
  let mission = mode === 'mission' ? createMission(pickTarget(loadSave(port).save.stamps, order)) : null;
  const copilotBubble = doc.getElementById('copilot');
  const hud = doc.getElementById('hud');
  let copilot = createCopilot(mission === null ? 'free' : 'mission', state.tick);
  const opening = module.guidance[copilot.mode][0];
  if (copilotBubble && opening) renderCopilot(copilotBubble, [{ key: opening.promptKey, kind: 'prompt' }], i18n); // up before the first refresh
  let bumpLeft = 0; // seconds the "bump, try again" line is held before the prompt takes over
  const card = doc.getElementById('target-card');
  const celebration = doc.getElementById('flyby');
  let flybyLeft = 0;

  let acc = 0;
  /** @type {number | null} */
  let last = null;
  let raf = 0;
  let ticks = 0;
  /** @type {string | null} the stamp this flight won, once saved */
  let stamped = null;
  let landed = false; // the plane stopped after the stamp: the flight is over
  /** @type {TestPilot | null} the test hook's pilot; null means the controls fly */
  let pilot = null;
  const phase = () => module.guidance[copilot.mode][copilot.stepIndex]?.phase ?? 'done';

  // The cockpit panel. A vehicle without a spec has none, and keeps the HUD in every view.
  const panelRoot = doc.getElementById('dashboard');
  const spec = module.dashboard;
  const panel = panelRoot && spec ? {
    ui: attachDashboard(panelRoot, spec, i18n),
    instruments: createInstruments(spec, module.gauges),
    shore: spec.coast ? shoreSegments() : null, // already sampled by the ship's spawn
  } : null;
  /** @type {import('../../types/contracts.js').DashboardReadings | null} the readings on the panel, null while it is hidden */
  let readings = null;
  const drawPanel = () => {
    readings = panel && view === 'cockpit' ? panel.instruments.read(state, phase(), mission, panel.shore) : null;
    if (readings) panel?.ui.render(readings);
  };
  const stepId = () => module.guidance[copilot.mode][copilot.stepIndex]?.id ?? 'end';

  /** @param {number} steps fixed steps to run (main loop steps 1 to 5) */
  const run = (steps) => {
    for (let i = 0; i < steps && !landed; i++) {
      const keys = keyboard.read();
      const viewKey = viewKeyDown(keys);
      if (viewKey && !viewKeyHeld) cycleView(); // once per press of V
      viewKeyHeld = viewKey;
      controls = mapInput(controls, { keys, ...(touch?.read() ?? { buttons: [], slider: null }) }, DT, module.controls);
      if (pilot !== null) controls = withInput(controls, pilot(state, stepId(), mission));
      prev = state;
      ticks++;
      const flight = stepFlight(module, state, copilot, controls.input, ctx, mission);
      state = flight.state;
      copilot = flight.copilot;
      if (flight.input !== controls.input) controls = withInput(controls, flight.input);
      if (flight.bumped) { prev = state; bumpLeft = BUMP_SHOW_S; follow = null; } // no smear from the wreck to the reset
      if (copilotBubble) {
        if (flight.bumped) renderCopilot(copilotBubble, [{ key: 'bump_tryAgain', kind: 'hint' }, ...flight.lines], i18n);
        else if (bumpLeft <= 0) renderCopilot(copilotBubble, flight.lines, i18n);
      }
      bumpLeft = Math.max(0, bumpLeft - DT);
      hours = advanceClock(hours, DT);
      const m = stepMission(mission, state, flight.events);
      mission = m.mission;
      if (m.flyby !== null && celebration) { showFlyby(celebration, m.flyby, i18n); flybyLeft = FLYBY_SHOW_S; }
      if (m.award !== null) { saveStamp(port, m.award); stamped = m.award; } // data flow step 4
      if (stamped !== null && flightOver(module, state)) landed = true; // the plane stopped, or the ship in the berth
    }
  };

  /**
   * @param {number} steps fixed steps run since the last draw
   * @param {number} seconds time since the last draw, for the camera's easing
   */
  const draw = (steps, seconds) => {
    touch?.sync(controls.input);
    const arrow = missionArrow(mission, state, arrowTargetOf);
    if (hud) renderHud(hud, module.gauges(state, phase()), arrow); // kept current behind the panel too
    drawPanel();
    if (celebration && flybyLeft > 0 && (flybyLeft -= steps * DT) <= 0) clearFlyby(celebration);
    if (card) renderTargetCard(card, mission === null ? null : landmarkById(mission.target), arrow, mission?.heading === 'home', i18n, vehicle);
    const alpha = acc / DT;
    const shown = followCamera(follow, view, lerpState(prev, state, alpha), module, WORLD, seconds);
    follow = shown.follow;
    shownPose = shown.pose;
    scene.render({ vehicle: state, prev, sky: sunAt(hours), arrow, glidePath: inApproachCorridor(state), camera: shown.pose }, alpha);
    if (landed && stamped !== null) { const id = stamped; stamped = null; onLanded(id); } // data flow step 5
  };

  const params = new URLSearchParams(win.location.search);
  if (testHookWanted(params)) {
    // Manual clock: nothing moves until the test advances it; no animation frames at all.
    installTestHook(win, params, {
      advance(seconds) {
        const steps = Math.max(0, Math.round(seconds / DT));
        run(steps);
        draw(steps, steps * DT);
      },
      snapshot() {
        const dashboard = panel ? { shown: view === 'cockpit', redraws: panel.ui.stats(), readings } : null;
        // STUB until #265: `crash` is always null; the real value is the last building crash.
        return { vehicle: state, modelId: module.modelId, stepId: stepId(), phase: phase(), mission, seconds: ticks * DT, view, camera: shownPose, rendered: scene.renderedCamera(), ground: scene.ground(), patches: scene.patches(), dashboard, crash: null };
      },
      setPilot(fn) { pilot = fn; },
      readPixels(x, y, w, h) { return scene.readPixels(x, y, w, h); },
    });
    draw(0, 0);
    return;
  }

  /** @type {FrameRequestCallback} */
  const frame = (now) => {
    const seconds = last === null ? 0 : Math.min(Math.max((now - last) / 1000, 0), MAX_FRAME_DT);
    const r = accumulate(acc, seconds);
    last = now;
    acc = r.acc;
    run(r.steps);
    draw(r.steps, seconds);
    raf = landed ? 0 : win.requestAnimationFrame(frame);
  };

  doc.addEventListener('visibilitychange', () => {
    if (landed) return;
    if (doc.hidden) {
      win.cancelAnimationFrame(raf);
      raf = 0;
    } else if (raf === 0) {
      last = null;
      raf = win.requestAnimationFrame(frame);
    }
  });
  raf = win.requestAnimationFrame(frame);
}
