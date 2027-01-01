// A small fake page for running js/app/main.js in Node: just the DOM surface the app shell,
// the keyboard adapter, the touch controls and the HUD use. Elements keep their children,
// attributes and listeners; `click()` and the window's key events drive it like a child would.

export class FakeKeyboardEvent extends Event {
  /** @param {string} type @param {{ key: string; code: string }} init */
  constructor(type, init) {
    super(type);
    this.key = init.key;
    this.code = init.code;
    this.ctrlKey = false;
    this.metaKey = false;
    this.altKey = false;
  }
}

export class FakeCanvas {}

export class FakeElement {
  /** @param {string} tag @param {FakePage} page */
  constructor(tag, page) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = page.doc;
    this.className = '';
    this.textContent = '';
    this.innerHTML = '';
    this.lang = '';
    this.type = '';
    this.hidden = false;
    this.style = {};
    /** @type {FakeElement[]} */
    this.children = [];
    /** @type {Record<string, string>} */
    this.attrs = {};
    /** @type {Record<string, Array<(e: any) => void>>} */
    this.listeners = {};
  }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) { this.attrs[k] = v; }
  /** @param {string} k */
  getAttribute(k) { return this.attrs[k] ?? null; }
  /** @param {FakeElement[]} els */
  append(...els) { this.children.push(...els); }
  /** @param {FakeElement[]} els */
  prepend(...els) { this.children.unshift(...els); }
  /** @param {FakeElement[]} els */
  replaceChildren(...els) { this.children = els; }
  /** The start screen places its model row with this; no test reads the row, so it is not kept. @param {FakeElement} _ */
  after(_) {}
  /** @param {string} _ */
  querySelectorAll(_) { return []; }
  getBoundingClientRect() { return { top: 0, height: 100, left: 0, width: 100 }; }
  setPointerCapture() {}
  /** @param {string} type @param {(e: any) => void} fn */
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  /** @param {string} type @param {(e: any) => void} fn */
  removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn); }
  /** A tap on this element. */
  click() { for (const fn of this.listeners['click'] ?? []) fn({}); }
  /** @param {string} cls @returns {FakeElement | undefined} the first descendant with this class */
  find(cls) {
    for (const c of this.children) {
      if (c.className.split(' ').includes(cls)) return c;
      const deeper = c.find(cls);
      if (deeper) return deeper;
    }
    return undefined;
  }
}

export class FakePage {
  /** @param {string} search the query string, e.g. '?mode=free&test=1' */
  constructor(search) {
    const page = this;
    const win = new EventTarget();
    /** @type {Map<string, FakeElement>} */
    this.byId = new Map();
    this.doc = Object.assign(new EventTarget(), {
      hidden: false,
      defaultView: win,
      createElement: (/** @type {string} */ tag) => new FakeElement(tag, page),
      createElementNS: (/** @type {string} */ _ns, /** @type {string} */ tag) => new FakeElement(tag, page),
      getElementById: (/** @type {string} */ id) => page.byId.get(id) ?? null,
      querySelector: (/** @type {string} */ sel) => (sel === 'canvas#view' ? page.canvas : null),
      documentElement: { lang: '' },
      body: /** @type {FakeElement | null} */ (null),
    });
    this.win = Object.assign(win, {
      location: { search, reload() {} },
      navigator: { language: 'en' },
      requestAnimationFrame: () => 0,
      cancelAnimationFrame() {},
    });
    this.canvas = new FakeCanvas();
    this.doc.body = new FakeElement('body', this);
    for (const id of ['flight', 'controls', 'copilot', 'hud', 'target-card', 'flyby', 'dashboard']) {
      const el = new FakeElement('div', this);
      this.byId.set(id, el);
    }
  }
  /** @param {string} id @returns {FakeElement} */
  el(id) { return /** @type {FakeElement} */ (this.byId.get(id)); }
  /** The V key (or any key) tapped: down and up before the next fixed step reads. */
  /** @param {string} key @param {string} code */
  tap(key, code) { this.down(key, code); this.up(key, code); }
  /** @param {string} key @param {string} code */
  down(key, code) { this.win.dispatchEvent(new FakeKeyboardEvent('keydown', { key, code })); }
  /** @param {string} key @param {string} code */
  up(key, code) { this.win.dispatchEvent(new FakeKeyboardEvent('keyup', { key, code })); }
}

/**
 * Runs js/app/main.js on a fake page with the test hook (`?test=1`) and returns the page, the
 * hook and the frames the loop drew. The globals the app reads are set here.
 * @param {string} search
 * @returns {Promise<{ page: FakePage; hook: import('../../js/app/test-hook.js').TestApi; frames: any[] }>}
 */
export async function runMain(search) {
  const page = new FakePage(search);
  Object.assign(globalThis, { HTMLCanvasElement: FakeCanvas, KeyboardEvent: FakeKeyboardEvent, __pqkFrames: [] });
  const { main } = await import('../../js/app/main.js');
  main(/** @type {any} */ (page.doc));
  const hook = /** @type {{ pqk: import('../../js/app/test-hook.js').TestApi }} */ (/** @type {unknown} */ (page.win)).pqk;
  return { page, hook, frames: /** @type {any[]} */ (/** @type {{ __pqkFrames: unknown[] }} */ (/** @type {unknown} */ (globalThis)).__pqkFrames) };
}
