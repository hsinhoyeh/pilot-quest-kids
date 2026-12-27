// test-hook.js — the e2e hook, installed only with ?test=1 (manual clock, snapshot, setPilot).
// STUB (slice 1): installs nothing. Slice 12 implements it.

/**
 * @param {URLSearchParams} params
 * @returns {boolean} whether the hook was installed
 */
export function installTestHook(params) {
  void params;
  return false;
}
