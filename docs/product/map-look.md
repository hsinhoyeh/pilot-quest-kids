# PRD: Map look (make the ground look like a satellite view)

**Date:** 2027-01-01
**Status:** accepted (owner, 2027-01-01)
**Owner:** hsinhoyeh

## Problem

From the plane, the ground looks like big flat-coloured triangles. The owner said on 2027-01-01: "let's review our code and see how we can improve on the map with satellite image? currently it is too ugly". Earlier the owner asked for satellite imagery so the landmarks look more realistic (#55, 2026-12-27), and pointed at a flight simulator with a real satellite map as a better-looking example.

What the code does today (reviewed 2027-01-01):

- The ground is `js/view/terrain-mesh.js`: a grid of 128 × 128 cells, each about 190 m across and painted one flat colour. The colours are four field greens, height bands for hills, rock and snow, a sand strip and the sea. There is no texture at all.
- The world is made up (`js/world/terrain.js`): a 24 km square of sine-wave hills with ocean at the edges, the home runway in the middle, and eight world landmarks 3 to 9 km apart, each on a flat 300 m pad.
- Because the landmarks are only a few kilometres apart, real satellite imagery cannot cover this world without visible seams.

Who hurts and how often: every flight, the child looks at this ground for most of the trip (takeoff, cruise, landing). Evidence: the owner's two requests only. There is no usage data (the app has no telemetry, by design) and no child testing yet. Assumption to validate on the tablet: a child finds the flight more fun when the ground looks like a real place from above.

## Target user

A young child (about 5 to 9) flying the plane on a tablet, with a parent nearby, who wants the view out of the window to look like the real world from a plane.

## Success metrics

| Metric | Baseline | Target |
|--------|----------|--------|
| Owner's tablet check: "the ground looks like a satellite view from a plane" | no (owner, 2027-01-01: "too ugly") | yes, recorded on the release verification ticket |
| The ground does not flicker, shimmer or crawl while flying, on the tablet, in the high and the low tier | unknown: the owner reported the ground looks unstable (#219, not yet reproduced) | no visible flicker, recorded on the release verification ticket |
| Frame rate on the tablet does not get worse | unknown: the tablet fps run (#3) has not been done | the quality tier the app picks on the tablet is not lower than before this change (checked on the tablet; in CI, the texture size and triangle budgets are tested) |

## MVP scope: the core journey

**Journey:** the child takes off from the home runway, cruises to a landmark and lands back home. Looking out of the window in every camera view, they see ground that reads as a satellite view from a plane: patchwork fields, dark forests, roads, a river, small towns, beaches and shallow water along the coast. The runway and the landmarks still stand out.

### P0 stories

**Story 1: painted ground.** As a child flying the plane, I want the ground to look like a satellite view, so the flight feels like flying over a real place.
**Acceptance criteria:**
- [ ] The whole 24 km map is drawn with a painted ground image instead of the flat-coloured cells: fields in several greens and browns, darker forests, grey roads, beige towns, sand at the shore and turquoise shallows fading to deep sea.
- [ ] The look is "soft satellite": realistic satellite colours, smooth and tidy, not noisy (owner's choice, 2027-01-01).
- [ ] The picture is the same on every load (no random change between visits), and no request goes to another website after the page loads (the existing Pages check for off-origin requests keeps passing).
- [ ] Hills, rock and snow follow the ground height as today, so the painted ground and the 3D shape agree.

**Story 2: features a child can follow.** As a child, I want roads, a river and towns on the ground, so I can pick things out and follow them.
**Acceptance criteria:**
- [ ] Roads connect the home field with the landmarks, and they are visible from cruise height.
- [ ] At least one river is painted on the ground. It is only a picture: the ship cannot sail it, the plane treats it as ground, and nothing in the flight, the ship or the missions changes (owner's choice, 2027-01-01).
- [ ] Small towns sit near the landmarks, drawn flat on the ground (no new 3D buildings in the MVP).
- [ ] No road, river or town covers the runway or a landmark pad.

**Story 3: detail up close.** As a child landing, I want the ground near the plane to still look detailed, so it doesn't turn into a blur on final approach.
**Acceptance criteria:**
- [ ] Near the ground (on the runway, on final approach, docking the ship) the ground shows finer detail than the map-wide image alone, in the high tier.
- [ ] The runway keeps its markings and stays the most visible thing at the home field.

**Story 4: steady ground.** As a child, I want the ground to stay steady while I fly, so it doesn't flicker or crawl.
**Acceptance criteria:**
- [ ] The painted ground does not shimmer, flicker or crawl when seen from far away or at a low angle, in the high and the low tier (owner's choice, 2027-01-01, to make this a requirement).
- [ ] The tablet check for this release includes "the ground does not flicker". Other instability not caused by the ground picture stays in #219.

**Story 5: still fast on the tablet.** As a parent, I want the game to load and run as before, so the child doesn't wait or stutter.
**Acceptance criteria:**
- [ ] The ground picture has a stated size budget, tested in CI (for example the image size per tier and any added bytes on first load), and the low tier uses a smaller picture.
- [ ] The scene triangle budget (60,000) and the quality tiers still hold; CI tests both.

## Later phases

- **P1: real imagery under each landmark (#55).** A real public-domain or openly licensed photo patch about 2 km across under each of the eight landmarks, blended into the painted ground, with every source credited. Sources: open imagery baked into the repo, not Google Earth or Google Maps (owner, 2027-01-02): Copernicus Sentinel-2 (about 10 m per pixel, free and open, credit line "contains modified Copernicus Sentinel data") first, Landsat 8/9 (public domain, 15 to 30 m) as the fallback; USDA NAIP (public domain, about 1 m, United States only) may be used for the Statue of Liberty patch; EOX Sentinel-2 cloudless only in its CC BY 4.0 2016 mosaic, never a non-commercial year. The bake tool records each source, date and licence, checked against the provider's current terms when it runs. It waits on the tablet fps run (#3), which sets the size budget (owner's choice, 2027-01-01: painted ground first).
- **P2: small 3D detail.** Low 3D trees or houses near the landmarks and the home field, if the tablet has room after the P0 work.

## Out of scope

- **Live streamed satellite tiles** (a real map streamed from a map service, as some flight simulators do). It needs the network at runtime, a tile licence and a third party seeing the child's requests, and it would make the world one real region, which moves the landmarks. The owner rejected it on 2027-01-01.
- **Google Earth / Google Maps imagery:** its terms do not allow downloading, storing or redistributing the imagery, so it cannot be baked into the repo; using it live means Google's tile API at runtime with a key, billing, attribution and the child's requests going to Google, which is the live-streamed option above. The owner chose open imagery instead (2027-01-02).
- **A real river or lake the ship can sail.** It would change the water map, the ship tests and the missions (owner's choice, 2027-01-01: painted river only).
- **Changing the world's shape** (the hills, the coast, the landmark positions). The painted ground follows the ground as it is.

## Decided

| Question | Answer | Who, when |
|----------|--------|-----------|
| Which path: painted ground, real patches, or a live streamed map? | Painted ground over the whole map first, then real photo patches under the landmarks (#55); live streamed map rejected | owner, 2027-01-01 (chat) |
| MVP scope | Painted ground first; real landmark patches are the later phase, after the tablet fps run (#3) | owner, 2027-01-01 (chat) |
| Style | Soft satellite: realistic satellite colours, smooth and tidy, so the runway and landmarks still stand out | owner, 2027-01-01 (chat) |
| River | A painted river only; the ship cannot sail it and nothing in the physics or missions changes | owner, 2027-01-01 (chat) |
| Steady ground | A requirement of this work: no shimmer or crawling from far away or at a low angle; #219 stays its own issue for anything else | owner, 2027-01-01 (chat) |
| Imagery source for the landmark patches (P1, #55) | Open imagery baked into the repo, not Google Earth: Sentinel-2 first, Landsat as fallback, NAIP allowed for the Statue of Liberty, EOX cloudless only in its CC BY 4.0 2016 mosaic | owner, 2027-01-02 (chat) |

## Open questions & assumptions

- **Assumption:** the painted ground is generated by the app's own code or a build step in the repo, so it needs no licence and no network. How (made in the browser at load time, or made once and saved as an image in the repo) is for the design (`/architect-design`), weighed against first-load time and the tablet.
- **Assumption:** the tablet can afford at least one large ground image in the high tier. Not yet measured (#3). If the design needs a number before #3, it picks a conservative one and says so.
- **Assumption:** roads, the river and towns are drawn to avoid the runway, the landmark pads, the harbor and the ship's docks, so no existing test of the world changes.
- **To validate on the tablet:** the owner's "looks like a satellite view" and "does not flicker" checks, recorded on the release verification ticket.
