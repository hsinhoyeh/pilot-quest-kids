// screens.js — the start screen and screen switching. DOM.
// The page holds one element per screen, marked `data-screen="start|flight|passport"`;
// showScreen shows one and hides the rest. renderStart fills the start screen (PRD S1).

import { createI18n } from '../i18n/i18n.js';

/** @typedef {import('../../types/contracts.js').RegistryEntry} RegistryEntry */
/** @typedef {import('../../types/contracts.js').VehicleId} VehicleId */
/** @typedef {import('../../types/contracts.js').ModelEntry} ModelEntry */
/** @typedef {import('../../types/contracts.js').ModelId} ModelId */
/** @typedef {Pick<ReturnType<typeof createI18n>, 'set' | 't'>} Setter */
/** @typedef {'mission' | 'free'} Mode */
/**
 * @typedef {object} StartOptions
 * @property {readonly RegistryEntry[]} registry every vehicle; the unavailable ones show "coming soon"
 * @property {VehicleId} [selected] the vehicle selected on first draw; defaults to the first available one
 * @property {Setter} [i18n] defaults to English
 * @property {(vehicle: VehicleId) => void} [onSelect] a vehicle card was tapped; lets the caller keep the choice across a redraw
 * @property {Readonly<Partial<Record<VehicleId, ModelId>>>} [chosenModels] the model each vehicle shows pressed on first draw (the remembered choice); a missing, unknown or unavailable id is that vehicle's default
 * @property {(vehicle: VehicleId, model: ModelId) => void} [onSelectModel] a model card was tapped; lets the caller remember it
 * @property {(mode: Mode, vehicle: VehicleId, model?: ModelId) => void} onStart one tap on a mode button, with the selected vehicle's selected model (none for a vehicle with no models)
 * @property {() => void} onLang the language toggle was tapped
 * @property {() => void} onPassport the passport button was tapped
 * @property {string} [credits] the ground photos' credits line (#55, creditLine); no line on the screen when empty or left out
 */

/**
 * @param {HTMLElement} root
 * @param {'start' | 'flight' | 'passport'} screen
 * @returns {void}
 */
export function showScreen(root, screen) {
  for (const el of root.querySelectorAll('[data-screen]')) {
    /** @type {HTMLElement} */ (el).hidden = el.getAttribute('data-screen') !== screen;
  }
}

/**
 * Builds the start screen into `root`: vehicle cards, a row of model cards when the selected
 * vehicle has two or more available models (none otherwise), the two mode buttons, the language
 * toggle, the passport button and, at the foot, the ground photos' credits line (only when there
 * is something to credit) and the not-affiliated note.
 * The first available vehicle is the selected one, and its default model is pressed.
 * @param {HTMLElement} root
 * @param {StartOptions} opts
 * @returns {void}
 */
export function renderStart(root, opts) {
  const doc = root.ownerDocument;
  const i18n = opts.i18n ?? createI18n('en');
  /** @type {VehicleId | undefined} */
  let selected = opts.selected !== undefined && opts.registry.some((r) => r.id === opts.selected && r.available)
    ? opts.selected
    : opts.registry.find((r) => r.available)?.id;

  /**
   * @param {string} className
   * @param {Parameters<Setter['set']>[1]} key
   * @param {() => void} onTap
   * @returns {HTMLButtonElement}
   */
  const button = (className, key, onTap) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = className;
    i18n.set(b, key);
    b.addEventListener('click', onTap);
    return b;
  };

  /** @type {Partial<Record<VehicleId, ModelId>>} the model pressed for each vehicle, kept while the screen is up */
  const picked = { ...opts.chosenModels };
  /** @param {VehicleId | undefined} vehicle @returns {readonly ModelEntry[]} the vehicle's available models, registry order */
  const modelsOf = (vehicle) => (opts.registry.find((r) => r.id === vehicle)?.models ?? []).filter((m) => m.spec.available);
  /** @param {VehicleId | undefined} vehicle @returns {ModelId | undefined} the pressed model: the picked one if it is still offered, else the default */
  const pressedOf = (vehicle) => {
    const models = modelsOf(vehicle);
    return (models.find((m) => m.spec.id === (vehicle === undefined ? undefined : picked[vehicle])) ?? models[0])?.spec.id;
  };

  const modelRow = doc.createElement('div');
  modelRow.className = 'model-cards';
  modelRow.setAttribute('role', 'group');
  modelRow.setAttribute('aria-label', i18n.t('model_choose'));
  /** The row's cards for the selected vehicle: one button per available model; none for a vehicle with a single choice. */
  const drawModels = () => {
    const models = modelsOf(selected);
    const pressed = pressedOf(selected);
    /** @type {HTMLButtonElement[]} */
    const cards = models.length < 2 ? [] : models.map(({ spec }) => {
      const card = button('model-card', spec.labelKey, () => {
        if (selected === undefined) return;
        picked[selected] = spec.id;
        opts.onSelectModel?.(selected, spec.id);
        for (const c of cards) c.setAttribute('aria-pressed', String(c.getAttribute('data-model') === spec.id));
      });
      card.replaceChildren(); // the label goes below the picture, in its own span
      const picture = doc.createElement('img');
      picture.src = spec.card;
      picture.alt = '';
      const label = doc.createElement('span');
      label.className = 'model-label';
      i18n.set(label, spec.labelKey);
      card.append(picture, label);
      if (spec.livery !== null) {
        const operator = doc.createElement('small');
        operator.className = 'model-operator';
        i18n.set(operator, spec.livery.nameKey);
        card.append(operator);
      }
      card.setAttribute('data-model', spec.id);
      card.setAttribute('aria-pressed', String(spec.id === pressed));
      return card;
    });
    modelRow.replaceChildren(...cards);
    return cards.length > 0;
  };

  const title = doc.createElement('h1');
  title.className = 'start-title';
  i18n.set(title, 'appTitle');

  /** @type {HTMLButtonElement[]} */
  const cards = opts.registry.map((entry) => {
    const card = button('vehicle-card', `vehicle_${entry.id}`, () => {
      if (!entry.available) return;
      selected = entry.id;
      opts.onSelect?.(entry.id);
      for (const c of cards) c.setAttribute('aria-pressed', String(c.getAttribute('data-vehicle') === selected));
      showRow(); // the row only changes in place: replacing the screen would drop the focus from the tapped card
    });
    card.setAttribute('data-vehicle', entry.id);
    card.setAttribute('aria-pressed', String(entry.id === selected));
    if (!entry.available) {
      card.disabled = true;
      const soon = doc.createElement('small');
      soon.className = 'coming-soon';
      i18n.set(soon, 'comingSoon');
      card.append(soon);
    }
    return card;
  });
  const vehicles = doc.createElement('div');
  vehicles.className = 'vehicle-cards';
  vehicles.replaceChildren(...cards);

  const modes = doc.createElement('div');
  modes.className = 'mode-buttons';
  /** @type {readonly [Mode, string][]} */
  const MODES = [['mission', 'mode-mission'], ['free', 'mode-free']];
  modes.replaceChildren(...MODES.map(([mode, cls]) => button(`mode-button ${cls}`, `mode_${mode}`, () => {
    if (selected === undefined) return;
    const model = pressedOf(selected);
    if (model === undefined) opts.onStart(mode, selected);
    else opts.onStart(mode, selected, model);
  })));

  const extras = doc.createElement('div');
  extras.className = 'start-extras';
  extras.replaceChildren(
    button('lang-toggle', 'lang_toggle', opts.onLang),
    button('passport-button', 'nav_passport', opts.onPassport),
  );

  const about = doc.createElement('p');
  about.className = 'start-about';
  i18n.set(about, 'about_notAffiliated');
  /** @type {HTMLElement[]} */
  const credits = [];
  if (opts.credits) {
    const line = doc.createElement('p');
    line.className = 'start-credits';
    i18n.set(line, 'credits_groundPhotos', { credits: opts.credits });
    credits.push(line);
  }

  /** Whether the model row is in the page now. */
  let rowShown = false;
  /** Redraws the model row for the selected vehicle and puts it in or takes it out, in place: the vehicle cards keep their focus. */
  const showRow = () => {
    const has = drawModels();
    if (has && !rowShown) vehicles.after(modelRow);
    else if (!has && rowShown) modelRow.remove();
    rowShown = has;
  };
  root.replaceChildren(title, vehicles, modes, extras, ...credits, about); // first draw only
  showRow();
}
