# Design: sound effects

**Date:** 2027-01-02
**Status:** accepted (owner, 2027-01-02)
**PRD:** [`sound-effects.md`](../product/sound-effects.md) (accepted by the owner 2027-01-01)
**Builds on:** [`building-crash.md`](building-crash.md), decision 4 (the `crash` event and `js/app/flight-events.js`)
**Stack:** the existing static site: JavaScript ES2022 + JSDoc, Web Audio, no new dependency, no asset file

## Problem

The game is silent. The child needs to hear what the plane and the ship are doing, and a parent needs one button that makes it quiet and stays that way. The page must stay small and make no request after load.

## Design

**Every sound is synthesised in the browser** (oscillators, filtered noise, gain envelopes). There are no audio files, so there is nothing to license, nothing to download, and the payload grows only by a few KB of code.

Sound only reads the simulation. Nothing in `stepFlight`, the co-pilot or the mission changes, so the fingerprint and golden tests pass unedited.

| Part | File | What it does |
|---|---|---|
| Mix (pure) | `js/core/sound-mix.js` | `mixFor(input) → SoundMix`: the continuous levels for one drawn frame. `cuesFor(step) → readonly SoundCue[]`: the one-shot sounds of one fixed step |
| Engine (adapter) | `js/audio/engine.js` | Owns the `AudioContext`, mute, unlock, suspend and envelopes. Never throws; without Web Audio every call does nothing |
| Voices (adapter) | `js/audio/voices.js` | The synth recipe for each continuous voice and each cue |
| Buttons (DOM) | `js/ui/sound-button.js`, `js/ui/horn-button.js` | Speaker (mute) button; horn button on the ship only |
| Wiring | `js/app/main.js` | Creates one engine per page, feeds it each step and frame |

### Continuous voices

| Voice | Vehicle | Driven by |
|---|---|---|
| `engine` | both | pitch and loudness rise with `throttle`; the ship's recipe is a slow pulsing chug |
| `wind` | plane | loudness rises with `speed` |
| `rumble` | plane | `onGround` and `speed > 0`; zero in the air |
| `splash` | ship | loudness rises with `speed` |

All are zero once the flight has ended, while the crash moment holds the frozen pose, and while muted.

### One-shot cues

| Cue | When | Source |
|---|---|---|
| `gear` | `gear` differs from the previous step | previous and new state |
| `thump` | a `touchdown` event (loudness from the previous step's sink rate), or a `hard-landing` bump (loudest) | events and previous state |
| `thud` | a ship's `shore` or `dock` bump | events |
| `bump` | any other gentle reset | events |
| `bonk` | a `crash` event | `flightEvents.on('crash', …)`, the seam building-crash decision 4 left for this work. A crash step has no bump, so nothing plays twice |
| `chime` | a stamp is awarded | `stepMission(...).award` |
| `cheer` | the flight ends with a stamp (the mission is finished) | the step where `landed` becomes true |
| `tick` | the co-pilot's line keys change | previous and new lines; a repeated prompt is silent |
| `horn` | the horn button | the button; not a control input, so the simulation is untouched |

### Starting, muting, stopping

- **Unlock.** Browsers allow sound only after a gesture. `main()` listens for `pointerdown`, `touchend`, `click` and `keydown` and creates or resumes the context there. The listeners stay, because iOS can interrupt a context later. Nothing plays on the start screen; the flight's sounds begin with the flight. A `?mode=` link is silent until the first touch or key.
- **Mute.** The speaker button on the flight screen mutes and unmutes at once and shows which it is. The choice is the raw device key `pqk_muted`, written through the existing `StoragePort`, never part of the stamp save. On by default. While muted the engine starts no source and the context is suspended.
- **Hidden tab.** `visibilitychange` suspends and resumes the context with the frame loop.
- **No clicks or pops.** Every level change ramps (`setTargetAtTime`); every one-shot has an attack and a release; a continuous voice is faded to zero before it is stopped.

A device's own silent switch or volume applies; the game does not try to override it.

## Contracts

All in `types/contracts.d.ts`.

```ts
export type SoundCue = 'gear' | 'thump' | 'thud' | 'bump' | 'bonk' | 'chime' | 'cheer' | 'tick' | 'horn';
export interface SoundMix {           // each 0..1
  readonly engine: number; readonly wind: number; readonly rumble: number; readonly splash: number;
}
export interface CuePlay { readonly cue: SoundCue; readonly level: number }   // level 0..1
export interface SoundPort {
  unlock(): void;
  update(mix: SoundMix): void;
  play(cue: SoundCue, level?: number): void;
  setMuted(muted: boolean): void;
  setActive(active: boolean): void;   // false: hidden tab
  stop(): void;                       // fade the continuous voices out (flight over)
  snapshot(): SoundSnapshot;
}
export interface SoundSnapshot { readonly muted: boolean; readonly mix: SoundMix; readonly cues: readonly SoundCue[] } // last 32
```

`createSound({ vehicle, muted, makeContext }) → SoundPort`. `makeContext` is injected, so tests pass a fake that records nodes. `snapshot()` is recorded even where there is no audio device, so e2e can check what would be heard; `TestSnapshot` gains `sound`.

Three strings, each with zhuyin: mute, unmute, horn.

## Test strategy

| Part | Tests |
|---|---|
| Mix (`test/sound-mix.test.js`) | table-driven: throttle and speed raise levels monotonically and stay in 0..1; no rumble in the air; no wind or rumble on the ship, no splash on the plane; each cue fires on its step only; hard landing louder than soft; a repeated line gives no tick |
| Engine and voices (`test/sound-engine.test.js`) | fake context: muted starts no source; unmute resumes; no context or a throwing context never throws; every gain change is a ramp; every cue has a recipe; `stop()` fades before stopping |
| Wiring (`test/sound-wiring.test.js`) | the mute key is read and written; the save is untouched; unlock runs on the first gesture; the horn button exists for the ship only |
| e2e (`e2e/sound.spec.js`) | plane and ship through the test hook: levels follow the flight, `chime` and `cheer` appear on a finished mission, mute survives a reload, buttons are at least 48 px and overlap no other control at phone portrait, phone landscape and tablet sizes |
| Existing | payload budget (400 KB), no off-origin request, fingerprint and golden tests, all unedited |

The type gate is `npm run typecheck`. How it sounds can only be judged on the tablet: one row on the release verification ticket.

## Delivery slices

| # | Slice | Acceptance criterion | Needs | Shares files with |
|---|---|---|---|---|
| A0 | **Sound contract** *(contract first)*: types, strings with zhuyin, `createSound` and `mixFor`/`cuesFor` stubs | typecheck and existing tests green; nothing audible or visible changes | #260 | `types/contracts.d.ts`, strings |
| A1 | **Mix and cues** | the mix tests pass | A0 | none |
| A2 | **Engine and synth voices** | the engine tests pass | A0 | none |
| A3 | **Sound in the flight**: wiring, unlock, speaker button, horn button, `bonk`, test hook | the wiring tests pass; muted is silent and stays muted after reload | A1, A2, #265 | `js/app/main.js`, `js/app/test-hook.js`, `index.html` |
| A4 | **Sound e2e and docs fan-in** | e2e green at the three sizes; README says how to mute | A3, #266 | `README.md`, `kid-pilot-sim.md` |

Longest chain: A0 → A1 or A2 → A3 → A4. A1 needs the real state shapes and A2 only the port, so they run in parallel.

## Deviations from the default stack

None beyond the project's own (static site, no backend, no proto; see `kid-pilot-sim.md`).

## Rejected alternatives

- **Recorded sound files.** Closer to real, but every clip needs a licence, adds weight against the 400 KB budget and adds requests. The seam (`voices.js`) allows swapping one voice for a clip later.
- **An audio library (Howler, Tone.js).** A dependency to vendor for what is a few dozen lines of Web Audio here.
- **Sound as a subscriber only.** Continuous voices need the state every frame and several cues need the previous state, which the event emitter does not carry. It is used for `crash`, where it already fits.
