// The browser tests' default tier (#267). The app is unchanged: this only adds the app's own
// ?tier=low to a link that names no tier, before the app's modules read the URL.

/**
 * Runs inside the page, before its scripts (addInitScript serialises it, so it uses only `win`).
 * @param {{ location: { href: string }; history: { state: unknown; replaceState(state: unknown, title: string, url: string): void } }} [win]
 * @returns {void}
 */
export function lowTierByDefault(win = window) {
  const url = new URL(win.location.href);
  if (!/^https?:$/.test(url.protocol) || url.searchParams.has('tier')) return;
  url.searchParams.set('tier', 'low');
  win.history.replaceState(win.history.state, '', url.href);
}
