# PRD: Pilot Quest Kids 小小飛行員 (kid pilot simulator)

**Date:** 2026-12-27
**Status:** draft
**Owner:** repo owner (GitHub account)

## Problem

Kids aged 6–9 love vehicles and "being the pilot", but real flight simulators
are built for adults: dozens of instruments, realistic physics, English-only,
and easy to crash. Kids get frustrated before they ever see the fun part,
which is looking out the window at the world and the sun.

Evidence: none collected yet. This comes from the owner's own observation of
kids and from the sibling apps (Code Quest Kids, Cube Quest Kids), where a
small static game with a guided flow worked for this age group. Assumption to
validate: kids will stay engaged with a guided flight for 5–10 minutes.

## Target user

A child aged 6–9 (zh-TW readers who still use zhuyin, or English readers),
on a tablet or laptop, often with a parent nearby. Job to be done: "I get to
fly a plane myself: take off, fly over famous places, land safely, and feel
like a real pilot."

## Success metrics

No analytics (no tracking, by design), so metrics come from observed
playtests with at least 5 kids in the age range.

| Metric | Baseline | Target |
|--------|----------|--------|
| Kids who finish the guided mission (takeoff → landmark → land) in the first session without adult help | unknown, instrument by playtest | >= 80% within 10 minutes |
| Kids who land successfully within 3 attempts | unknown | >= 90% |
| Frame rate on a mid-range tablet (e.g. 3-year-old iPad) | n/a | >= 30 fps sustained |

## MVP scope: the core journey

One journey: **pick the airplane → sit in the cockpit on the runway → take
off with the co-pilot's help → cruise over the world and find a landmark →
land back safely → get a landmark stamp.** After landing, the child can also
choose free-fly to roam without a goal.

Defaults chosen: airplane only, arcade-simple handling, stylized 3D world,
static web app, zh-TW (with zhuyin) and English.

### P0 stories

**S1. Start and choose**
As a child, I want a clear start screen so that I can begin flying in one tap.
- [ ] Start screen offers Airplane (ship and rocket shown as "coming soon", not selectable) and a language toggle (zh-TW with zhuyin / English)
- [ ] Offers "Mission" and "Free fly"; both start within 1 tap after choosing
- [ ] Works with no account, no network after first load, and no camera or mic permission

**S2. Simple cockpit controls**
As a child, I want big, simple controls so that I can fly without reading a manual.
- [ ] Controls are: throttle slider, pitch (up/down), left/right bank, flaps, landing gear
- [ ] All controls work by touch with targets >= 48 px; keyboard fallback works on desktop
- [ ] Each control shows an icon plus a short label in the selected language
- [ ] The plane never stalls into an unrecoverable spin; releasing controls levels the plane

**S3. Guided takeoff**
As a child, I want the co-pilot to tell me what to do so that I can take off the first time.
- [ ] A co-pilot prompt sequence appears step by step (throttle up → speed gauge reaches the green zone → pull up → gear up)
- [ ] The plane rolls on the runway, lifts off at the right speed, and the view shows the ground falling away
- [ ] If the child waits or does the wrong thing, the prompt repeats with a hint instead of failing
- [ ] Running off the runway gives a gentle "bump, try again" reset, not game over

**S4. Window view of the world and sun**
As a child, I want to look out the window and see the world so that flying feels real.
- [ ] The window shows a 3D sky, terrain, and clouds that move with the plane's heading, pitch, and bank
- [ ] The sun is visible and shines; a day cycle moves it across the sky and changes sky color and light (the child can also tap a sun icon to jump to morning / noon / sunset)
- [ ] 6–8 recognizable landmarks (e.g. Taipei 101, Eiffel Tower, Pyramids, Statue of Liberty, Mt. Fuji, Great Wall) are visible as stylized models from the air
- [ ] Runs without any network call after the first load, with no API keys

**S5. Cruise and find a landmark**
As a child, I want a goal in the air so that I know where to fly.
- [ ] Mission names a target landmark (in text and as a picture) and shows a direction arrow on screen
- [ ] Reaching it plays a "fly-by" celebration and the co-pilot says what it is (short fact in the selected language)
- [ ] Free-fly mode has no goal and no failure state; the child can fly anywhere on the map
- [ ] Altitude and speed are shown as simple gauges with green, yellow, and red zones

**S6. Guided landing**
As a child, I want the co-pilot to help me land so that I can finish the flight safely.
- [ ] The co-pilot guides: slow down → gear down → flaps → line up with the runway → descend gently
- [ ] A visual guide (runway outline plus a glide path marker) shows the target
- [ ] A soft touchdown at the right speed counts as a success; a hard one gives a gentle "bump, try again" with a hint and a retry, with no crash screen
- [ ] The child can always cancel and "go around" by throttling up

**S7. Stamps and bilingual UI**
As a child, I want a stamp for each place I visit so that I want to fly again.
- [ ] Each successful mission to a new landmark adds a stamp to a "passport" screen, stored in `localStorage`
- [ ] All text, prompts, and co-pilot lines exist in zh-TW (with zhuyin) and English, following the i18n approach in `cube-quest-kids`
- [ ] No scores, timers, or leaderboards; a child can't lose a stamp

## Later phases

- **P1:** ship mode (harbor departure, docking, waves and wind) and rocket mode (countdown, launch, orbit, landing), each as its own vehicle module
- **P1:** a voice co-pilot (speech synthesis) for kids who can't read yet
- **P1:** weather (clouds, rain, night) and more landmarks and regions
- **P2:** day/night linked to the device's real time and approximate location
- **P2:** parent view: playtime reminders and stamp history
- **P2:** headset / gyro steering on tablets

## Out of scope

- Real aerodynamics, real navigation instruments, or instrument training: this is a fun toy, not a flight trainer
- Real satellite imagery or map data *at runtime*: needs network and API keys, and conflicts with the static, no-tracking approach. Baked imagery is a later-phase item instead: small open-licence photo patches under the landmarks, baked into the repo, no runtime network (#55, docs/product/map-look.md P1)
- Accounts, cloud saves, multiplayer, leaderboards, ads, or in-app purchases: children's privacy and scope
- Native apps: web first, same as the sibling projects

## Decided

All five answers below were "go with the defaults", accepted by the owner on 2026-12-27.

| Q | Decision | Source |
|---|----------|--------|
| Q1 Vehicles in the MVP | Airplane only, vehicle as a pluggable module; ship and rocket in a later phase | default accepted |
| Q2 Realism | Arcade-simple controls with co-pilot assist; gentle bump instead of game over | default accepted |
| Q3 World | Stylized 3D world with 6–8 landmarks and a moving sun; no real map data or network | default accepted |
| Q4 Platform | Static web app on GitHub Pages, no build step, no accounts or tracking; Three.js vendored locally as the only library; touch first, keyboard fallback | default accepted |
| Q5 Audience and structure | Ages 6–9, zh-TW (with zhuyin) + English; guided mission plus free-fly; stamp reward in `localStorage`, no scores | default accepted |

## Open questions & assumptions

- **Three.js vs "no third-party packages":** the sibling repos use none. Vendoring one library breaks that rule; I assume this is acceptable because a convincing 3D world is the core value. Validate with `/architect-design` by prototyping a plain CSS/Canvas fallback and checking frame rate.
- **Performance on older tablets:** assumed 30 fps is reachable with low-poly assets. Validate with an early spike.
- **Reading level:** assumed prompts of 8 words or fewer plus icons. Validate in playtest, especially with 6-year-olds.
- **Playtesting access:** the metrics assume at least 5 kids can try it. Who runs the sessions and when is not decided.
- **Landmark list and licensing of landmark models:** the final 6–8 landmarks are not chosen; all models would be hand-made low-poly, to avoid license issues.
- **Audio:** sound effects and co-pilot voice are assumed to be post-MVP (P1); the MVP is text and icons only.
