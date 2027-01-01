# PRD: Sound effects

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Owner:** hsinhoyeh

## Problem

The game is silent. A child pushes the throttle and hears nothing; the wheels touch the runway without a sound; a stamp is won in silence. The first PRD (`docs/product/kid-pilot-sim.md`, Open questions) left sound effects and a co-pilot voice for after the MVP. The owner asked on 2027-01-01 to "put a sounding effects".

Who hurts and how often: every flight and voyage. Evidence: the owner's request only; no usage data (no telemetry, by design). Assumption to validate on the tablet: sound makes the flight feel alive, and the child understands what is happening (the engine rising with the throttle, the thump of landing) without reading.

## Target user

A young child (about 5 to 9) on a tablet, often with a parent nearby who may want it quiet.

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| Owner's tablet check: "the sounds match what I do and make it feel alive" | silent today | yes, recorded on the release verification ticket |
| The mute choice is kept between visits | not applicable | muted stays muted after a reload (tested) |
| First load stays small and no request leaves the site after load | 400 KB gzipped budget, today about 310 KB (map-look payload test) | still under the budget; the off-origin request check still passes |

## MVP scope: the core journey

**Journey:** the child taps Fly. The engine hums quietly and rises as the throttle goes up; wind grows with speed; the wheels rumble on the runway and stop at liftoff; the gear clunks up; a chime plays when a stamp is won; the wheels thump on landing. On the ship, the engine chugs, water splashes at the bow, and the horn can be sounded. A crash (see `building-crash.md`) goes "bonk". A parent taps the speaker button to mute, and it stays muted next time.

### P0 stories

**Story 1: the plane's sounds.** As a child flying, I want to hear the engine, the wind and the wheels, so the plane feels real.
**Acceptance criteria:**
- [ ] An engine sound whose pitch and loudness follow the throttle, a wind sound that grows with speed, a wheels-on-runway rumble while rolling, a gear clunk, and a thump on touchdown (louder for a hard landing).
- [ ] Each sound is driven by the flight state, so a test can check that the right sound plays for a given state (for example, no rumble in the air).

**Story 2: the ship's sounds.** As a child on the ship, I want to hear the engine, the water and the horn.
**Acceptance criteria:**
- [ ] An engine chug that follows the throttle, a bow splash that grows with speed, a shore-bump thud, and a horn the child can sound from a button.

**Story 3: moments.** As a child, I want a sound when something good or funny happens.
**Acceptance criteria:**
- [ ] A chime when a stamp is won, a short cheer when a mission is finished, a "bonk" for a building crash (the crash PRD), and a soft "bump" for the existing gentle resets.
- [ ] A soft tick when the co-pilot shows a new line (no spoken voice).

**Story 4: on by default, easy to mute.** As a parent, I want sound on when my child plays but easy to turn off, and to stay off.
**Acceptance criteria:**
- [ ] Sound starts after the child taps Fly (browsers only allow sound after a tap), on by default (owner's choice, 2027-01-01).
- [ ] A speaker button on the flight screen mutes and unmutes at once; the choice is remembered on the device (not in the save file) and shown on the button.
- [ ] Muted means silent: no sound at all plays while muted (tested).

**Story 5: small and offline.** As a parent, I want the game to load as fast as before and work offline after loading.
**Acceptance criteria:**
- [ ] The sounds add little to the first load and stay within the 400 KB payload budget (tested).
- [ ] No request goes to another website after load (the existing Pages check keeps passing).
- [ ] No sound clips or pops when it starts, stops or changes.

## Later phases

- **P1: a spoken co-pilot** in English and Mandarin: far more work (voice lines for every prompt in two languages); the owner left it out of the first version.
- **P1: a volume slider** instead of only mute.
- **P2: ambient sounds near landmarks** (city noise near Big Ben, waves at the Opera House).

## Out of scope

- **Music** (a background soundtrack): not asked for.
- **Recorded sounds from other sources with unclear licences:** every sound must be made for the project or carry a free licence that is credited.

## Decided

| Question | Answer | Who, when |
|----------|--------|-----------|
| Which sounds, and on or off by default? | Effects (engine following the throttle, wind, wheels, crash bonk, gear and stamp chimes, ship horn and splash), on after the child taps Fly, with a mute button that is remembered; no recorded co-pilot voice yet | owner, 2027-01-01 (chat) |
| Order of the three features | Building crash first, then sound effects, then the submarine | owner, 2027-01-01 (chat) |

## Open questions & assumptions

- **Assumption:** the sounds are made in the browser from code (synthesised), or are very small files, so the payload budget holds; the design picks.
- **Assumption:** the mute choice is stored like the vehicle choice (a device setting key, not in the save file), as the vehicle-models work did.
- **Assumption:** the submarine PRD adds its own sounds (sonar ping, bubbles) on top of this work.
