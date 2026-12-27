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
import { createStorage, loadSave } from './storage.js';
import { createI18n, pickLang } from '../i18n/i18n.js';
import { renderCopilot } from '../ui/copilot-bubble.js';
import { renderHud } from '../ui/hud.js';
import { clearFlyby, FLYBY_SHOW_S, showFlyby } from '../ui/flyby.js';
import { renderTargetCard } from '../ui/target-card.js';
import { createView } from '../view/scene.js';
import { spawnVehicle } from '../vehicles/registry.js';
import { ORDER } from '../world/landmarks.js';
import { HOME_RUNWAY_START, WORLD } from '../world/terrain.js';
import { inApproachCorridor } from '../world/approach.js';
import { SUN_PRESETS, advanceClock, nextSunPreset, sunAt } from '../world/sun.js';

/** Seconds the "bump, try again" line stays up before the repeated prompt replaces it. */
const BUMP_SHOW_S = 1.5;

/**
 * Starts free flight from the home runway on the page's `canvas#view`.
 * @param {Document} doc
 * @returns {void}
 */
export function main(doc) {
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
  const i18n = createI18n(pickLang(loadSave(createStorage()).save.lang, win.navigator.language)); // the start screen (slice 4) will let the child choose
  attachSunButton(doc.body, () => { hours = nextSunPreset(hours); }, i18n);
  const controlsRoot = doc.getElementById('controls');
  const touch = controlsRoot ? attachTouch(controlsRoot, i18n) : null;

  // Free fly (the default) has no mission at all; `?mode=mission` picks a landmark.
  // The start screen (slice 4) will choose the mode and pass the real stamps.
  /** @type {import('../../types/contracts.js').MissionState | null} */
  let mission = new URLSearchParams(win.location.search).get('mode') === 'mission'
    ? createMission(pickTarget([], ORDER)) : null;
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
