# PRD: Vehicle models (choose an aircraft or a ship model)

**Date:** 2026-12-29
**Status:** accepted (owner, 2026-12-29)
**Owner:** hsinhoyeh

## Problem

Today a child picks a vehicle (airplane or cruise ship) and always gets the same one. Children who know real aircraft ask for the plane they have seen (an A380, a 747) and for ships other than a cruise ship. The owner asked for different aircraft models and airlines and for more ships (feature request, 2026-12-29). Evidence: the owner's request only; there is no usage data (the app has no telemetry, by design) and no child-testing yet. Assumption to validate on the tablet: a child notices and enjoys a different look and feel per model.

## Target user

A child aged about 4 to 8 playing on a tablet, with an adult nearby. Job to be done: "I want to fly the plane I know, or sail a different boat, with the same easy co-pilot guidance."

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| A child can pick a non-default model and finish a guided takeoff, flight and landing (or sail and dock) with it, with no outside help | unknown (not instrumented; checked by the owner on the tablet) | yes, for each shipped model, in one tablet pass |
| The chosen model is remembered across a reload | n/a | 100% in e2e |
| Every model finishes the golden guided flow in CI | n/a | all shipped models green in the seeded golden runs |

There is no analytics by design (privacy: nothing leaves the device), so success is shown by CI and by the owner's batched tablet verification.

## MVP scope: the core journey

On the start screen the child picks the airplane or the ship, then sees a second row of big model cards, picks one (the default is selected), starts, flies or sails the same guided flow with that model's own look and feel, and the choice is remembered next time.

**MVP models: one new aircraft and one new ship, end to end** (decided Q1): the **A350-1000** and the **ferry**. The current generic airliner and the cruise ship stay as the default models.

### P0 stories

**Story 1 (contract first):** As the developer, I want a model registry so that a vehicle module can offer several models without changing the flight, co-pilot, camera or save code.
- [ ] Each vehicle module lists its models (id, display label, tuning, mesh builder, optional livery); the default model keeps today's behaviour exactly (golden runs unchanged)
- [ ] The camera views, the co-pilot script, the mission and the passport work unchanged for any model
- [ ] Unit tests: the registry rejects an unknown model id and falls back to the default
**Priority:** P0

**Story 2:** As a child, I want to choose a model on the start screen so that I fly or sail the one I like.
- [ ] After choosing airplane or ship, a row of big model cards (at least 48 px touch targets, zh-TW with zhuyin and English, a picture of each) appears; the default model is preselected
- [ ] The choice is remembered on the device and restored after a reload, like the vehicle choice (own storage key, never part of the stamp save); an unknown stored model falls back to the default
- [ ] Changing vehicle shows that vehicle's models; the camera views, V key and passport are unaffected
**Priority:** P0

**Story 3:** As a child, I want to fly the A350-1000 so that I can fly a plane I know.
- [ ] The A350-1000 card shows its label "A350-1000" and a fictional airline paint (made-up name and colours, no real logos)
- [ ] It has its own speed, climb and turn feel but the same guided steps: a child can take off, cruise and land at the same runway with the same prompts, and the golden seeded flow passes in CI
- [ ] Triangle budget at both quality tiers stays under the scene budget (CI test)
**Priority:** P0

**Story 4:** As a child, I want to sail the ferry so that I can dock a small, quick boat.
- [ ] The ferry card, hull, its own speed and turn feel, and the same four docks and guided steps; the golden seeded sail passes in CI
- [ ] Triangle budget under the scene budget at both tiers
**Priority:** P0

**Story 5:** As the owner, I want the trademark note so that the app does not imply affiliation.
- [ ] README and the about text say the aircraft names are descriptive labels, the airlines are fictional, and the app is not affiliated with any aircraft maker or airline (zh-TW and English)
- [ ] No real airline name or logo anywhere in the repo (a test scans the strings and mesh labels)
**Priority:** P0

## Later phases

- **P1:** A380 (double-deck look, slower to turn), Boeing 747 (hump nose), small propeller plane (slow, short takeoff) as models of the same airplane module.
- **P1:** container ship, tall sailing ship, tugboat or speedboat as models of the ship module.
- **P2:** a second fictional livery per model, chosen with a swatch.
- **P2:** unlock models with passport stamps.
- **P2:** per-model difficulty differences (a longer takeoff roll for the A380) with per-model co-pilot thresholds.

## Out of scope

- Real airline names, colours or logos and real manufacturer logos (trademark; decided).
- Telemetry or analytics (privacy by design).
- Rocket mode (needs its own PRD slice).
- Different runways or docks per model (the world is shared).
- Making a model harder to finish: models differ in feel, never in whether a child can finish (decided Q3).

## Decided

| # | Question | Answer | Who |
|---|----------|--------|-----|
| D1 | Which aircraft? | A350-1000, A380, Boeing 747, small propeller plane; the existing generic airplane stays the default | owner, 2026-12-29 |
| D2 | How are airlines painted? | Fictional kid-friendly airlines, made-up names and colours, no real logos | owner, 2026-12-29 |
| D3 | Which ships? | Container ship, ferry, tall sailing ship, tugboat or speedboat; the cruise ship stays the default | owner, 2026-12-29 |
| D4 | How does the child choose? | A second row of model cards on the start screen after choosing the vehicle; remembered | owner, 2026-12-29 |
| Q1 | First slice | A350-1000 + ferry | owner, 2026-12-29 |
| Q2 | Airline choice | One fictional airline per model, fixed; a second livery is later | owner, 2026-12-29 (recommended option accepted) |
| Q3 | Difficulty | Feel only: same guided flow, never harder to finish | owner, 2026-12-29 (recommended option accepted) |
| Q4 | Real model names | Yes: plain model labels plus a "not affiliated" note | owner, 2026-12-29 (recommended option accepted) |

## Open questions & assumptions

- Assumption: the fictional airline names are chosen by the designer, kid-friendly and not resembling a real airline (for example "Sunny Wings"); the owner reviews them on the tablet. Validate: a quick search that no real airline uses the name.
- Assumption: the A350-1000 and the ferry can reuse the current meshes' triangle budget (about 55,600 to 58,400 of 60,000 in the worst frame): each new model must stay within its own budget; the architect checks the headroom first.
- Assumption: a child can tell the models apart by silhouette and colour at the card size; validate on the tablet.
- Open: model-specific voice or sound is out of scope (there is no audio today).
