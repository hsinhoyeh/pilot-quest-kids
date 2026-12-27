// main.js — the composition root: owns the loop and wires core, adapters and view.
// Slice 3: keyboard in, fixed-step airplane sim, cockpit view out. The co-pilot,
// mission, HUD, touch controls and bump resets join the loop in later slices.

import { DT, accumulate } from '../core/clock.js';
import { NEUTRAL_INPUT, mapInput } from '../core/input-map.js';
import { attachKeyboard } from '../input/keyboard.js';
import { attachSunButton } from '../ui/sun-button.js';
import { tierFlag } from '../view/quality.js';
import { createMission, flybyLandmark, landmarkById, missionArrow, missionStep, pickTarget } from '../core/mission.js';
import { clearFlyby, FLYBY_SHOW_S, showFlyby } from '../ui/flyby.js';
import { renderTargetCard } from '../ui/target-card.js';
import { createView } from '../view/scene.js';
import { spawnVehicle } from '../vehicles/registry.js';
import { ORDER } from '../world/landmarks.js';
import { HOME_RUNWAY_START, WORLD } from '../world/terrain.js';
import { inApproachCorridor } from '../world/approach.js';
import { SUN_PRESETS, advanceClock, nextSunPreset, sunAt } from '../world/sun.js';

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
  let input = NEUTRAL_INPUT;
  const ctx = { world: WORLD, dt: DT };
  let hours = /** @type {number} */ (SUN_PRESETS.morning); // the day clock (S4); the sun icon jumps it to presets
  const keyboard = attachKeyboard(win);
  const view = createView();
  view.init(canvas, WORLD, module.modelId);
  const forcedTier = tierFlag(new URLSearchParams(win.location.search).get('tier'));
  if (forcedTier) view.setTier(forcedTier);
  attachSunButton(doc.body, () => { hours = nextSunPreset(hours); });

  // Free fly (the default) has no mission at all; `?mode=mission` picks a landmark.
  // The start screen (slice 4) will choose the mode and pass the real stamps.
  /** @type {import('../../types/contracts.js').MissionState | null} */
  let mission = new URLSearchParams(win.location.search).get('mode') === 'mission'
    ? createMission(pickTarget([], ORDER)) : null;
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
      input = mapInput(input, { keys: keyboard.read(), buttons: [], slider: null }, DT);
      prev = state;
      state = module.step(state, input, ctx).state; // events feed the co-pilot from slice 5
      hours = advanceClock(hours, DT);
      if (mission !== null) {
        const next = missionStep(mission, state);
        const landmark = flybyLandmark(mission, next);
        if (landmark !== null && celebration) { showFlyby(celebration, landmark); flybyLeft = FLYBY_SHOW_S; }
        mission = next;
      }
    }
    const arrow = missionArrow(mission, state);
    if (celebration && flybyLeft > 0 && (flybyLeft -= r.steps * DT) <= 0) clearFlyby(celebration);
    if (card) renderTargetCard(card, mission === null ? null : landmarkById(mission.target), arrow, mission?.heading === 'home');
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
