// Camera views, through the real composition root (#115, from the #114 judgments): js/app/main.js
// runs here on a fake page (test/support/fake-page.js) with the ?test=1 manual clock, the keyboard
// adapter, the view button and the V key as a child uses them. Only WebGL is stubbed (the View
// boundary, test/support/stub-scene.js). Pins that the view is a camera setting only (the same
// flight in every view and when switching) and that V changes the view once per press.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./support/stub-scene-hook.js', import.meta.url);

const { runMain } = await import('./support/fake-page.js');
const { missionPilot } = await import('./support/golden-pilot.js');

/** @typedef {import('./support/fake-page.js').FakePage} FakePage */

/** What the sim shows of a tick, as one comparable string: the view is not in it. */
function sim(/** @type {import('../js/app/test-hook.js').TestApi} */ hook) {
  const s = hook.snapshot();
  return JSON.stringify({ vehicle: s.vehicle, stepId: s.stepId, phase: s.phase, mission: s.mission, seconds: s.seconds });
}

/** The view button on the flight screen. */
const button = (/** @type {FakePage} */ page) => /** @type {import('./support/fake-page.js').FakeElement} */ (page.el('flight').find('view-button'));

/**
 * Flies a mission by the golden pilot from the takeoff to the stamp and the end of the script (440 s) in half-second chunks; `act(page, second)` runs
 * before each chunk (taps the button or V). Returns the sim after every chunk and the views seen.
 * @param {(page: FakePage, second: number) => void} act
 */
async function flyMission(act) {
  const { page, hook, frames } = await runMain('?mode=mission&test=1');
  hook.setPilot(/** @type {any} */ (missionPilot(1)));
  const trace = [];
  const views = new Set();
  for (let i = 0; i < 880; i++) {
    act(page, i / 2);
    hook.advance(0.5);
    trace.push(sim(hook));
    views.add(hook.snapshot().view);
  }
  return { trace, views, frames, hook };
}

/** Taps the view button (or V) every 2 s on the 2 s marks. */
const everyTwoSeconds = (/** @type {(page: FakePage) => void} */ tap) => (/** @type {FakePage} */ page, /** @type {number} */ second) => {
  if (second % 2 === 0) tap(page);
};

test('the real loop: the same mission in every view and when switching views (button and V)', async () => {
  const base = await flyMission(() => {});
  assert.equal(base.trace.length, 880);
  const first = JSON.parse(/** @type {string} */ (base.trace[0])).vehicle.pos;
  const last = JSON.parse(/** @type {string} */ (base.trace[879])).vehicle.pos;
  assert.equal(JSON.parse(/** @type {string} */ (base.trace[879])).stepId, 'end', 'the script ran to its end');
  assert.ok(Math.hypot(last.x - first.x, last.z - first.z) > 200, 'the mission flew somewhere');
  assert.deepEqual([...base.views], ['cockpit']);

  const runs = [
    { label: 'chase', act: (/** @type {FakePage} */ p, /** @type {number} */ t) => { if (t === 0) button(p).click(); }, want: ['chase'] },
    { label: 'side', act: (/** @type {FakePage} */ p, /** @type {number} */ t) => { if (t === 0) { button(p).click(); button(p).click(); } }, want: ['side'] },
    { label: 'top-down', act: (/** @type {FakePage} */ p, /** @type {number} */ t) => { if (t === 0) for (let k = 0; k < 3; k++) button(p).click(); }, want: ['top-down'] },
    { label: 'the button every 2 s', act: everyTwoSeconds((p) => button(p).click()), want: ['chase', 'side', 'top-down', 'cockpit'] },
    { label: 'V every 2 s', act: everyTwoSeconds((p) => p.tap('v', 'KeyV')), want: ['chase', 'side', 'top-down', 'cockpit'] },
  ];
  for (const { label, act, want } of runs) {
    const run = await flyMission(act);
    assert.deepEqual([...run.views].sort(), [...want].sort(), `${label}: the views shown`);
    for (let i = 0; i < base.trace.length; i++) {
      if (run.trace[i] !== base.trace[i]) assert.fail(`${label}: the flight differs from the one never switched, after ${(i + 1) / 2} s`);
    }
  }
});

test('the real loop: switching the view mid-flight leaves the held controls alone', async () => {
  /** @param {boolean} switching */
  const fly = async (switching) => {
    const { page, hook } = await runMain('?mode=free&test=1');
    page.down('+', 'Equal'); // throttle up, held for the whole flight, no pilot
    const trace = [];
    for (let i = 0; i < 20; i++) {
      if (switching && i % 4 === 2) button(page).click();
      hook.advance(0.5);
      trace.push(sim(hook));
    }
    return trace;
  };
  const plain = await fly(false);
  const switched = await fly(true);
  const speed = JSON.parse(/** @type {string} */ (plain[19])).vehicle.speed;
  assert.ok(speed > 20, `the plane gathered speed (${speed.toFixed(1)} m/s)`);
  assert.deepEqual(switched, plain);
});

test('the real loop: the button draws each view from its own camera, and four taps come back to the first', async () => {
  const { page, hook, frames } = await runMain('?mode=free&test=1');
  hook.advance(1);
  const poses = [];
  const names = [];
  for (let i = 0; i < 5; i++) {
    hook.advance(0); // a draw, no fixed step: the same state each time
    poses.push(frames[frames.length - 1].camera.pos);
    names.push(hook.snapshot().view);
    assert.equal(button(page).getAttribute('data-view'), names[i], `tap ${i}: the button shows the view on screen`);
    button(page).click();
  }
  assert.deepEqual(names, ['cockpit', 'chase', 'side', 'top-down', 'cockpit']);
  for (let a = 0; a < 4; a++) {
    for (let b = a + 1; b < 4; b++) {
      const d = Math.hypot(poses[a].x - poses[b].x, poses[a].y - poses[b].y, poses[a].z - poses[b].z);
      assert.ok(d > 1, `${names[a]} and ${names[b]} draw from different places (${d.toFixed(2)} m apart)`);
    }
  }
  assert.deepEqual(poses[4], poses[0], 'four taps return to the first pose');
});

test('the real loop: V held down changes the view once, and again only on the next press', async () => {
  const { page, hook } = await runMain('?mode=free&test=1');
  page.down('v', 'KeyV');
  hook.advance(0.5); // 30 fixed steps with V held the whole time
  assert.equal(hook.snapshot().view, 'chase', 'one change for one press');
  hook.advance(0.5);
  assert.equal(hook.snapshot().view, 'chase', 'still held: no more changes');
  page.up('v', 'KeyV');
  hook.advance(2 / 60);
  assert.equal(hook.snapshot().view, 'chase', 'letting go changes nothing');
  page.down('v', 'KeyV');
  hook.advance(0.5);
  assert.equal(hook.snapshot().view, 'side', 'the next press changes it once more');
});

test('the real loop: Shift+V (a capital V) is the view key too', async () => {
  const { page, hook } = await runMain('?mode=free&test=1');
  page.tap('V', 'KeyV');
  hook.advance(2 / 60);
  assert.equal(hook.snapshot().view, 'chase');
});
