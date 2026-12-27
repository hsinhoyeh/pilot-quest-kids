// main.js — the composition root: owns the loop and wires core, adapters and view.
// Slice 3: keyboard in, fixed-step airplane sim, cockpit view out. Slice 8 adds the co-pilot
// bubble, the gauges and the bump reset (stepFlight). Slice 7 adds the touch controls.

import { DT, accumulate } from '../core/clock.js';
import { NEUTRAL_MAP, mapInput, withInput } from '../core/input-map.js';
import { attachKeyboard } from '../input/keyboard.js';
import { attachTouch } from '../input/touch.js';
import { attachSunButton } from '../ui/sun-button.js';
import { tierFlag } from '../view/quality.js';
import { createCopilot } from '../core/copilot.js';
import { createMission, flybyLandmark, landmarkById, missionArrow, missionStep, pickTarget } from '../core/mission.js';
import { stepFlight } from './flight.js';
import { createStorage, loadSave, writeSave } from './storage.js';
import { createI18n, pickLang } from '../i18n/i18n.js';
import { renderCopilot } from '../ui/copilot-bubble.js';
import { renderHud } from '../ui/hud.js';
import { clearFlyby, FLYBY_SHOW_S, showFlyby } from '../ui/flyby.js';
import { renderPassport } from '../ui/passport.js';
import { renderStart, showScreen } from '../ui/screens.js';
import { renderTargetCard } from '../ui/target-card.js';
import { createView } from '../view/scene.js';
import { REGISTRY, spawnVehicle } from '../vehicles/registry.js';
import { ORDER } from '../world/landmarks.js';
import { HOME_RUNWAY_START, WORLD } from '../world/terrain.js';
import { inApproachCorridor } from '../world/approach.js';
import { SUN_PRESETS, advanceClock, nextSunPreset, sunAt } from '../world/sun.js';

/** Seconds the "bump, try again" line stays up before the repeated prompt replaces it. */
const BUMP_SHOW_S = 1.5;

/** @typedef {import('../../types/contracts.js').Lang} Lang */

/**
 * The app shell: the start screen picks the mode and the language, then the flight starts.
 * `?mode=mission` or `?mode=free` skips the start screen (tests and shared links).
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
  const flag = new URLSearchParams(win.location.search).get('mode');
  /** @param {'mission' | 'free'} mode */
  const begin = (mode) => { showScreen(body, 'flight'); startFlight(doc, mode, createI18n(lang)); };
  if (flag === 'mission' || flag === 'free') { begin(flag); return; }
  if (!startRoot || !passportRoot) throw new Error('main: start and passport screens not found');

  const showStart = () => {
    const i18n = createI18n(lang);
    doc.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant-TW';
    renderStart(startRoot, {
      registry: REGISTRY, i18n, onStart: begin,
      onLang: () => { lang = lang === 'en' ? 'zh-tw' : 'en'; save = writeSave(port, { ...save, lang }); showStart(); },
      onPassport: () => {
        renderPassport(passportRoot, loadSave(port).save, i18n);
        const back = doc.createElement('button');
        back.type = 'button';
        back.className = 'back-button';
        i18n.set(back, 'nav_back');
        back.addEventListener('click', () => showScreen(body, 'start'));
        passportRoot.prepend(back);
        showScreen(body, 'passport');
      },
    });
    showScreen(body, 'start');
  };
  showStart();
}

/**
 * Starts the flight from the home runway on the page's `canvas#view`.
 * @param {Document} doc
 * @param {'mission' | 'free'} mode
 * @param {ReturnType<typeof createI18n>} i18n
 * @returns {void}
 */
function startFlight(doc, mode, i18n) {
  const win = doc.defaultView;
  const canvas = doc.querySelector('canvas#view');
  if (!win || !(canvas instanceof HTMLCanvasElement)) throw new Error('main: canvas#view not found');
  const spawned = spawnVehicle('airplane', HOME_RUNWAY_START);
  if (!spawned) throw new Error('main: airplane is not available');

  const { module } = spawned;
  let state = spawned.state;
  let prev = state;
  let controls = NEUTRAL_MAP;
  const ctx = { world: WORLD, dt: DT };
  let hours = /** @type {number} */ (SUN_PRESETS.morning); // the day clock (S4); the sun icon jumps it to presets
  const keyboard = attachKeyboard(win);
  const view = createView();
  view.init(canvas, WORLD, module.modelId);
  const forcedTier = tierFlag(new URLSearchParams(win.location.search).get('tier'));
  if (forcedTier) view.setTier(forcedTier);
  attachSunButton(doc.body, () => { hours = nextSunPreset(hours); }, i18n);
  const controlsRoot = doc.getElementById('controls');
  const touch = controlsRoot ? attachTouch(controlsRoot, i18n) : null;

  // Free fly has no mission at all; a mission picks the first landmark without a stamp.
  /** @type {import('../../types/contracts.js').MissionState | null} */
  let mission = mode === 'mission' ? createMission(pickTarget(loadSave(createStorage()).save.stamps, ORDER)) : null;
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

  /** @type {FrameRequestCallback} */
  const frame = (now) => {
    const r = accumulate(acc, last === null ? 0 : (now - last) / 1000);
    last = now;
    acc = r.acc;
    for (let i = 0; i < r.steps; i++) {
      controls = mapInput(controls, { keys: keyboard.read(), ...(touch?.read() ?? { buttons: [], slider: null }) }, DT);
      prev = state;
      const flight = stepFlight(module, state, copilot, controls.input, ctx, mission);
      state = flight.state;
      copilot = flight.copilot;
      if (flight.input !== controls.input) controls = withInput(controls, flight.input);
      if (flight.bumped) { prev = state; bumpLeft = BUMP_SHOW_S; } // no smear from the wreck to the reset
      if (copilotBubble) {
        if (flight.bumped) renderCopilot(copilotBubble, [{ key: 'bump_tryAgain', kind: 'hint' }, ...flight.lines], i18n);
        else if (bumpLeft <= 0) renderCopilot(copilotBubble, flight.lines, i18n);
      }
      bumpLeft = Math.max(0, bumpLeft - DT);
      hours = advanceClock(hours, DT);
      if (mission !== null) {
        const next = missionStep(mission, state);
        const landmark = flybyLandmark(mission, next);
        if (landmark !== null && celebration) { showFlyby(celebration, landmark, i18n); flybyLeft = FLYBY_SHOW_S; }
        mission = next;
      }
    }
    touch?.sync(controls.input);
    const arrow = missionArrow(mission, state);
    const phase = module.guidance[copilot.mode][copilot.stepIndex]?.phase ?? 'done';
    if (hud) renderHud(hud, module.gauges(state, phase), arrow);
    if (celebration && flybyLeft > 0 && (flybyLeft -= r.steps * DT) <= 0) clearFlyby(celebration);
    if (card) renderTargetCard(card, mission === null ? null : landmarkById(mission.target), arrow, mission?.heading === 'home', i18n);
    view.render({ vehicle: state, prev, sky: sunAt(hours), arrow, glidePath: inApproachCorridor(state) }, acc / DT);
    raf = win.requestAnimationFrame(frame);
  };

  doc.addEventListener('visibilitychange', () => {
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
