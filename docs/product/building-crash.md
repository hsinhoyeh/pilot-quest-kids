# PRD: Building crash (hitting a building or landmark)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Owner:** hsinhoyeh

## Problem

The landmark models and the harbor buildings have no collision: the plane flies straight through Taipei 101, the Eiffel Tower or the lighthouse as if they were not there. It looks wrong, and it teaches a child nothing about flying around things. The owner asked on 2027-01-01 for "a collision detection that the craft is hit a building and it would crash". The gap is already filed as #38: the fly-by ceiling is 300 m but Taipei 101 is 312 m tall (Eiffel 296 m), so a correct fly-by can pass through the model.

Who hurts and how often: any flight that passes low near a landmark (every mission flies by one), and any ship that sails into the lighthouse or the terminal. Evidence: the owner's request and #38; no usage data (no telemetry, by design).

The first PRD (`docs/product/kid-pilot-sim.md`, Decided Q2) chose a gentle "bump, try again" over a game over. This PRD keeps that: a crash is a cartoon moment and a gentle reset, never a lost mission.

## Target user

A young child (about 5 to 9) flying the plane or steering a ship, who expects buildings to be solid.

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| Flying or sailing into a landmark or harbor building is a crash, never a pass-through | always a pass-through today (#38) | every landmark model and harbor building is solid (tested for every model and every vehicle) |
| The guided mission still finishes without a crash | the scripted test pilot finishes on seeds 1-3 | unchanged: the scripted pilot finishes every mission on the same seeds with no building crash |
| Owner's tablet check: "the crash is fun, not scary, and I carry on" | not applicable | yes, recorded on the release verification ticket |

## MVP scope: the core journey

**Journey:** the child flies low towards Taipei 101 and does not pull up in time. The screen shakes, a cartoon puff of smoke and stars appears, the co-pilot says "Oops, we hit the tower!", and the plane restarts in the air a safe distance back, facing the target. The mission carries on. A child steering the ship into the lighthouse gets the same, restarting on open water.

### P0 stories

**Story 1: buildings are solid.** As a child, I want landmarks and buildings to be solid, so the world feels real.
**Acceptance criteria:**
- [ ] Each of the eight landmark models and the harbor's buildings (the terminal and the lighthouse) has a collision shape that follows the drawn model closely enough that a vehicle touching the model crashes and one clear of it does not (tested per model with vehicles placed just inside and just outside).
- [ ] It holds for every airplane model and every ship model, using each model's own size.
- [ ] Nothing else changes: the ground, the runway, the water and the docks behave as today.

**Story 2: a cartoon crash, then a gentle reset.** As a child, I want a crash to be a funny moment and then carry on, so I am not upset.
**Acceptance criteria:**
- [ ] A crash shows a short shake and a cartoon puff of smoke and stars at the hit point, and the co-pilot says an "oops" line naming what was hit (bilingual, with zhuyin) (owner's choice, 2027-01-01).
- [ ] The vehicle then restarts in a safe place a fixed distance back from the building, facing the current target: the plane airborne at a safe height and speed, the ship on open water. The mission, stamps and target are kept.
- [ ] A restart never lands inside another building, the ground or the shore (tested).
- [ ] The crash sound is added by the sound PRD (`docs/product/sound-effects.md`); this PRD leaves a hook for it.

**Story 3: fly-bys stay possible (#38).** As a child, I want the fly-by to be doable without hitting the landmark.
**Acceptance criteria:**
- [ ] For every landmark, the mission's fly-by can be completed without touching the model (the fly-by zone and the model do not force a collision; tested with the scripted pilot and per landmark).
- [ ] The co-pilot's fly-by hint still works; #38 is closed by this work.

## Later phases

- **P1:** a near-miss warning from the co-pilot ("pull up, tower ahead!") when the vehicle is heading into a building.
- **P2:** collision with the towns' buildings if later phases add 3D houses (the painted towns of the map-look work are flat).

## Out of scope

- **A real crash with a game-over or restart from the runway:** the owner chose the gentle reset (2027-01-01) and the first PRD forbids a crash screen.
- **Damage, fire or debris that stays in the world.**
- **Collision between two vehicles** (there is only ever one).

## Decided

| Question | Answer | Who, when |
|----------|--------|-----------|
| What happens when the vehicle hits a building? | A cartoon crash: shake, puff of smoke and stars, a crash sound, an "oops" from the co-pilot, then a restart a safe distance back facing the target; the mission continues | owner, 2027-01-01 (chat) |
| Order of the three features | Building crash first, then sound effects, then the submarine | owner, 2027-01-01 (chat) |

## Open questions & assumptions

- **Assumption:** "buildings" means the 3D models that exist today (the eight landmarks, the harbor terminal and lighthouse) and any added later; the flat painted towns have no collision.
- **Assumption:** the restart distance and height are chosen by the design so the child does not hit the same building again at once.
- **Assumption:** the fix for #38 may lower the fly-by ceiling, narrow the fly-by ring away from the model, or both; the design picks, keeping the fly-by as easy as today.
