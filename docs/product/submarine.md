# PRD: Submarine (dive to find sea treasures)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Owner:** hsinhoyeh

## Problem

A child can fly over the world and sail on the sea, but can never go under it. The owner asked on 2027-01-01 to "add a mode for submarine to navigate underwater". There is nothing underwater today: the sea floor beyond the coast is only 12 m deep (`js/world/terrain.js`, `SEA_FLOOR = -12`), drawn flat, with a water plane on top.

Who hurts: children who want a third kind of vehicle and to explore what is under the waves. Evidence: the owner's request only; no usage data (no telemetry, by design). Assumption to validate on the tablet: a child enjoys diving and finding things underwater, with the same guided co-pilot help as the plane and the ship.

## Target user

A young child (about 5 to 9) on a tablet, who wants to drive a submarine and discover sea creatures and treasures.

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| A child finishes the guided dive (leave the harbor, find the treasures, come back) without adult help | not possible today | the scripted test pilot finishes the submarine mission on its seeds; owner's tablet check "my child can do it alone", recorded on the release verification ticket |
| Owner's tablet check: "underwater looks like underwater and is fun to explore" | not applicable | yes, recorded on the release verification ticket |
| The plane and ships are unchanged | today's behaviour | every existing plane and ship test passes unedited; the default-unchanged fingerprints stay byte-identical |

## MVP scope: the core journey

**Journey:** on the start screen the child picks the new submarine card. The sub starts at the harbor on the surface. The co-pilot says to sail out to sea, then to dive. Underwater the light turns blue-green, the seabed and sea creatures appear, and the co-pilot guides the child to a first treasure (for example a coral reef), then the next ones (a shipwreck, a whale, a sunken statue). Each found treasure gives a stamp. Then the co-pilot says to surface and return to the harbor.

### P0 stories

**Story 1: a third vehicle.** As a child, I want a submarine card on the start screen, so I can choose to go underwater.
**Acceptance criteria:**
- [ ] A submarine card sits next to the airplane and the ship, with its own picture and bilingual name (with zhuyin); it is remembered like the other vehicle choices.
- [ ] The sub starts at the harbor on the surface; the plane and the ships are unchanged (their tests pass unedited).

**Story 2: dive and surface.** As a child, I want simple controls to move, turn, dive and come up.
**Acceptance criteria:**
- [ ] Throttle and steering work like the ship; two big buttons (or a slider) make the sub dive and rise, and it levels off when released.
- [ ] It cannot go above the surface or below the seabed: touching the seabed or the shore is a gentle "bump, try again" like the ship, never a crash screen.
- [ ] It can only go where the water is deep enough; the sea is made deep enough for a sub away from the coast, without changing where the ship can sail or where the plane's ground is (the design decides how).

**Story 3: underwater view.** As a child, I want underwater to look like underwater.
**Acceptance criteria:**
- [ ] Below the surface: blue-green light that fades with distance and depth, a visible seabed with sand and rocks, and some moving sea life (fish, a whale near one treasure).
- [ ] The camera views (inside, chase, side, top-down) work underwater, and the surface is seen from below.
- [ ] A depth reading is shown (in metres), with green/yellow/red zones like the other gauges.

**Story 4: treasures to find.** As a child, I want the co-pilot to guide me to treasures and give me stamps.
**Acceptance criteria:**
- [ ] Three or four underwater treasures are placed in deep water away from the coast and the ship routes (for example a coral reef, a shipwreck, a whale, a sunken statue), each with a bilingual name and fact.
- [ ] The co-pilot guides the child step by step (sail out, dive, find treasure 1, then the next, surface, go home), as it does for the plane and the ship; each found treasure gives a passport stamp.
- [ ] The scripted test pilot finishes the whole dive on its seeds (tested in Node, like the plane's and ship's golden flows).

**Story 5: still fast.** As a parent, I want the game to run as before.
**Acceptance criteria:**
- [ ] The submarine, the seabed and the sea life fit the scene triangle budget (60,000) and the quality tiers (tested), and the low tier drops the extras it must.

## Later phases

- **P1:** submarine models (like the plane and ship models), sonar pings and bubble sounds (with the sound PRD), the cockpit dashboard's radar showing the treasures.
- **P2:** more underwater places (caves, a deep trench), a flashlight at depth.

## Out of scope

- **A dive button on the existing ships** (turning a ship into a sub): the owner chose a separate vehicle.
- **Free exploring with no mission only:** the owner chose a guided mission with treasures and stamps (free exploring can come with a later free mode).
- **Realistic submarine physics** (ballast, buoyancy, pressure): arcade-simple, like the other vehicles.
- **Crashing into the seabed:** gentle reset only (first PRD's rule).

## Decided

| Question | Answer | Who, when |
|----------|--------|-----------|
| What is the submarine mode in its first version? | A new (third) vehicle: it leaves the harbor, dives under the sea, and the co-pilot guides the child to 3 or 4 underwater spots (coral reef, shipwreck, whale, sunken statue) with a stamp each; seabed bumps are a gentle reset | owner, 2027-01-01 (chat) |
| Order of the three features | Building crash first, then sound effects, then the submarine | owner, 2027-01-01 (chat) |

## Open questions & assumptions

- **Assumption:** the sea is deepened only where the ship does not sail close to shore (for example beyond the coast band), so the water map, the docks and the ship tests do not change; the design confirms this against the ship's water and fuzz tests.
- **Assumption:** the submarine reuses the ship's steering feel where it can, with diving added, so it is not harder to control than the ship.
- **Assumption:** the treasures are 3D models within a small triangle budget each, like the landmarks, and solid in the sense of the building-crash PRD (a gentle bump, not a crash).
- **Assumption:** the world stays one shared world (same harbor, same sea); no separate underwater map.
