# PRD: Cockpit dashboard (radar and dials in the inside view)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Owner:** hsinhoyeh

## Problem

In the inside view (the cockpit of the plane, the bridge of the ship) the child sees the window, two bar gauges at the bottom left (speed and, for the plane, height, each with green, yellow and red zones) and the target card at the top left with an arrow towards the current target. There is nothing that feels like a real cockpit: no radar to show where the landmarks and home are, no compass, no dials. The owner asked on 2027-01-01 for "a radar dashboard on the inside view to guide our direction, heights and something more real".

Who hurts and how often: every flight or voyage in the inside view. The arrow on the target card gives one direction but no distance and no picture of where everything else is, so a child cannot plan a turn or see home coming up. Evidence: the owner's request only. There is no usage data (no telemetry, by design) and no child testing yet. Assumption to validate on the tablet: a child uses the radar to find the target and home, and enjoys the cockpit feeling more.

This widens a cut in the first PRD (`docs/product/kid-pilot-sim.md`, Out of scope: "real aerodynamics, real navigation instruments, or instrument training"). It stays a toy, not a trainer: the instruments guide the child; nothing here asks the child to fly by instruments.

## Target user

A young child (about 5 to 9) flying the plane or steering the ship on a tablet, in the inside view, who wants to feel like a real pilot or captain and to see where to go.

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| Owner's tablet check: "the radar shows me where to go and where home is" | no radar today | yes, recorded on the release verification ticket |
| Owner's tablet check: "the inside view feels like a real cockpit / bridge" | no (owner, 2027-01-01) | yes, recorded on the release verification ticket |
| Frame rate on the tablet does not get worse | unknown (the tablet fps run, #3, is not done) | the quality tier the app picks is not lower than before (tablet); in CI the scene triangle budget (60,000) is unchanged |

## MVP scope: the core journey

**Journey (plane):** the child switches to the cockpit view, takes off, looks at the radar to see the target landmark ahead and to one side, turns until it is straight ahead, watches the altimeter and speed dials climb into the green, flies to the landmark, then follows the radar back to the home runway and lands. **Journey (ship):** the same on the bridge: the radar shows the target dock and the harbor, the compass and the speed dial guide the child there.

### P0 stories

**Story 1: radar.** As a child in the cockpit, I want a round radar that shows where the target and home are, so I know which way to turn and how far it is.
**Acceptance criteria:**
- [ ] In the cockpit view, a round radar shows my vehicle at the centre, pointing up (the radar turns as I turn: heading-up).
- [ ] The current target (the mission's landmark, or the home runway once it is time to go home) is drawn highlighted; the other landmarks and the home runway are drawn plainer.
- [ ] A target beyond the radar's range sits on the rim in its true direction, so the child can always turn towards it.
- [ ] The radar agrees with the world: a test places the vehicle and a landmark at known spots and checks where the landmark is drawn (direction and distance on the radar's scale).
- [ ] In free fly (no mission) the radar still shows the landmarks and home, with nothing highlighted.

**Story 2: compass.** As a child, I want a compass heading, so I can see which way I am pointing.
**Acceptance criteria:**
- [ ] The dashboard shows my heading with N, E, S and W marks that move as I turn (a heading strip or a compass card).
- [ ] Its heading matches the vehicle's heading (tested at known headings).

**Story 3: altimeter and speed dials (plane).** As a child flying, I want real-looking dials for height and speed, so the cockpit feels real and I can still "wait for green".
**Acceptance criteria:**
- [ ] Round dials with a needle and a big number: height in metres and speed in km/h (no feet, no knots; owner's choice, 2027-01-01).
- [ ] Each dial keeps today's green, yellow and red zones, from the same zone rules as the current gauges, so the co-pilot's "wait for green" still works.
- [ ] The dial readings match the vehicle's height and speed (tested at known values).

**Story 4: the panel in the cockpit view only.** As a child, I want the instruments where a cockpit has them, without losing the view out of the window.
**Acceptance criteria:**
- [ ] The instruments sit in one flat panel along the bottom of the screen, shown only in the cockpit view (owner's choice, 2027-01-01); the chase, side and top-down views keep today's gauges.
- [ ] Switching views shows and hides the panel at once; nothing else on screen moves.
- [ ] The panel does not hide the runway on final approach or the dock when docking (tested with the camera's in-frame checks), and leaves the controls, the target card, the view button and the co-pilot bubble reachable.
- [ ] Labels are bilingual (English, and zh-TW with zhuyin) like the rest of the app, and each instrument has an accessible name and value.

**Story 5: ship bridge.** As a child steering the ship, I want the same radar on the bridge, so I can find the dock.
**Acceptance criteria:**
- [ ] On the ship's bridge (its inside view) the panel shows the radar (the target dock highlighted, the harbor and the other docks plainer, the coastline drawn), the compass and a speed dial in km/h with its zones; no altimeter (owner's choice, 2027-01-01).
- [ ] Every ship model gets it, the same way.

**Story 6: no slower.** As a parent, I want the game to run as before.
**Acceptance criteria:**
- [ ] The dashboard adds no triangles to the 3D scene (the 60,000 budget is unchanged; tested).
- [ ] The panel redraws only when a reading changes enough to show (as the current gauges do), tested by counting redraws for an unchanged state.

## Later phases

- **P1: more instruments** for an older child: an artificial horizon (attitude), vertical speed, a throttle position indicator.
- **P1: radar zoom** (a button to change the radar's range).
- **P2: a 3D instrument panel** modelled inside the cockpit below the windscreen, if the tablet has room.

## Out of scope

- **A full airliner panel** (many instruments at once): busier than a young child can use; the owner chose radar plus three dials for now.
- **Flying by instruments or instrument training** (hiding the window, instrument approaches): this is a toy, not a trainer (first PRD).
- **Aviation units** (feet, knots): the owner chose metres and km/h.
- **The dashboard in the chase, side and top-down views**: the owner chose the cockpit view only.

## Decided

| Question | Answer | Who, when |
|----------|--------|-----------|
| Which instruments in the first version? | A radar plus three dials: heading compass, altimeter, speed; the coloured zones stay on the dials | owner, 2027-01-01 (chat) |
| Where does it appear? | A flat panel along the bottom of the screen, in the cockpit view only; other views keep today's gauges | owner, 2027-01-01 (chat) |
| How real are the readings? | Real-looking round dials with needles and big numbers in metres and km/h, keeping the green/yellow/red zones; no feet or knots | owner, 2027-01-01 (chat) |
| The ship too? | Yes: the bridge view gets the radar (docks and harbor on it), a compass and a speed dial; no altimeter | owner, 2027-01-01 (chat) |

## Open questions & assumptions

- **Assumption:** the target card and its arrow stay in the cockpit view too; the radar adds to them rather than replacing them. To revisit after the tablet check.
- **Assumption:** the radar's range shows the nearest landmarks around the vehicle (a fixed range chosen by the design, a few kilometres), with the target pinned to the rim when it is farther; a zoom button is a later phase.
- **Assumption:** the panel is drawn as a 2D overlay (DOM or a 2D canvas), not in the 3D scene; how is for the design (`/architect-design`).
- **Assumption:** the panel's height is small enough on a phone-sized screen too; the design sets a size and the in-frame tests check the runway and the dock stay visible.
- **To validate on the tablet:** the owner's "guides me" and "feels real" checks, recorded on the release verification ticket.
