# Pilot Quest Kids 小小飛行員

A kid pilot simulator: take off, fly over world landmarks, land safely.

See [PRD](docs/product/kid-pilot-sim.md) and [design](docs/architecture/kid-pilot-sim.md).

## Play online

Play at <https://hsinhoyeh.github.io/pilot-quest-kids/>.

Every push to `master` deploys the game to GitHub Pages ([workflow](.github/workflows/deploy.yml)), but only after the type checks and the unit and browser tests pass. If they fail, the site keeps the last deployed version.

## Start screen

The game opens on the start screen. It shows:

- **Vehicle cards**: Airplane and Ship can be picked (the first one, the airplane, is selected at first). Rocket is shown greyed out as "Coming soon" and cannot be picked yet.
- **Model cards**: a second row of big cards under the vehicle cards, one per model of the vehicle you picked (a picture and a name; zh-TW with zhuyin). The default model is selected at first, and each vehicle remembers the model you chose last. The row only appears when the picked vehicle has two or more models (the airplane has the little plane, the A350-1000, the A380, the propeller plane and the 747; the ship has the cruise ship, the ferry, the container ship, the tugboat and the tall ship).
- **Mission** and **Free fly**: one tap on either starts the flight with the vehicle you picked.
  - *Mission*: you get a target landmark with an arrow that points to it. The ship only visits landmarks that have a ship dock.
  - *Free fly*: no target and no arrow, just fly.
- **Language toggle**: switches between Traditional Chinese (zh-TW, with zhuyin) and English. The choice is remembered. The first time, a Chinese-language browser starts in zh-TW and any other browser starts in English.
- **Passport**: opens your stamps. The back button returns to the start screen.

### Passport and stamps

The passport has one slot per landmark. Every slot shows its landmark's picture, faded when empty. A landmark you have not stamped is an empty slot ("Not visited yet"); a stamped one shows its picture and name in full. There are no scores or counts.

A stamp is a landmark's mark in your passport. You win it in a Mission, for the landmark you were sent to:

- **Airplane**: fly by the landmark, then fly home and land softly on the runway with the gear down. A landing off the runway or with the gear up is a bump and gives no stamp.
- **Ship**: dock softly at the landmark's ship dock.

Free fly never gives a stamp. Once the vehicle has stopped after a stamp, the flight ends and the passport opens with the new stamp marked. Its back button starts a fresh game. A stamp is never removed.

### Saved data

Your stamps, your language choice, the vehicle you chose last and the model you chose last for each vehicle are saved in the browser's localStorage on this device, and nowhere else. There are no accounts and no tracking, and the game sends nothing over the network. Clearing the browser's site data erases them, and another browser or device starts empty. If the saved data is ever unreadable, the game keeps a few rolling backup copies of it before saving again.

### Skipping the start screen

Add a flag to the address to go straight into the flight (with the airplane, or with the model you name):

| Address | Result |
| --- | --- |
| `?mode=mission` | Starts a Mission with the airplane. |
| `?mode=free` | Starts Free fly with the airplane. |
| `?mode=mission&model=<id>` or `?mode=free&model=<id>` | Starts that mode with the model of that id, on the vehicle that owns it (for example `model=ship` starts the ship). An unknown, empty or unavailable id gives the default airplane. `model` without `mode` shows the start screen. |

For example `http://127.0.0.1:8000/?mode=free` with `npm run serve`. Any other value, or no flag, shows the start screen. The language is the saved one (or the browser default, as above). A link never changes the model you chose on the start screen.

The game reads these address flags and no others (`js/app/main.js`):

| Flag | Effect |
| --- | --- |
| `mode` | `mission` or `free` skips the start screen (above). |
| `model` | Only with `mode`: the model id to fly (above). It works without `test=1`, like `mode`, and never changes the saved choice. |
| `tier` | `high` or `low` forces the picture quality instead of measuring the device. Any other value measures. |
| `test` | For automated tests only. With `1`, starting a flight installs the end-to-end test hook and stops the flight clock: nothing moves until a test advances it, so a child would see a still picture. The start screen is unchanged. |
| `ship` | Only with `test=1`: `1` marks the ship available in the registry. The ship is already available, so today it changes nothing; alone it does nothing. |

The language is not a flag: it is the saved one, or the browser default.

## In the cockpit

In the inside view (the plane's cockpit and the ship's bridge) an instrument panel sits along the bottom of the screen. The airplane starts there; on the ship, tap the view button until you are inside. From left to right:

- **Radar**: you are the arrow in the middle, and the picture turns as you turn, so what is ahead of you is at the top. On the airplane it shows the landmarks and the home runway (8 km to the rim); on the ship it shows the docks, the harbor and the coastline (1.5 km to the rim). In a Mission the target is highlighted (the landmark and then the runway; on the ship, its dock). Free fly highlights nothing. A highlighted target that is too far away waits on the rim in its direction, and so does home (the runway or the harbor).
- **Compass**: which way you are heading.
- **Dials**: height in metres (airplane only) and speed in km/h, with a needle, a big number and the same green, yellow and red zones as the gauges in the other views.

The other views show no panel; they show the two gauge bars instead. The co-pilot's bubble sits just above the panel's place in every view, so nothing jumps when you switch.

## Controls

Each vehicle shows only the controls it has.

| Control | Airplane | Ship |
| --- | --- | --- |
| Throttle | yes | yes |
| Pitch (nose up / down) | yes | no |
| Bank (turn left / right) | yes | no |
| Rudder (steer left / right) | no | yes |
| Flaps | yes | no |
| Landing gear | yes | no |

### Touch

Controls are drawn on the flight screen. Every touch target is at least 48 px (they are drawn 64 px or larger).

- **Throttle slider**: drag along the vertical slider; top is full power, bottom is idle.
- **Pitch**: hold the up button (nose up) or the down button (nose down). Airplane only.
- **Bank / rudder**: hold the left or right button. On the airplane this banks the plane; on the ship it is the rudder.
- **Flaps** and **gear**: tap the button to switch it on or off. Airplane only.
- **Sun** (☀️, top right corner): tap to jump the time of day to the next one of morning, noon, sunset, and then back to morning. The sky and the light change with it. Time also moves on by itself (a full day takes about 6 minutes, and it never gets darker than dusk). Each flight starts in the morning. It has no keyboard key.
- **View** (🎥, top right, beside the sun): tap to move the camera to the next view: inside (the cockpit or the bridge), behind, from the side, from above, and back inside. It only moves the camera: the flight, the co-pilot, the gauges and the mission carry on as before. The airplane starts inside, the ship behind; each new flight starts there again. The views are made for a landscape screen (a tablet held sideways); on a phone held upright the side view cuts off the nose and the tail.

A held button builds up to full over about 0.3 seconds and drops back to zero when you let go.

### Keyboard

| Action | Keys |
| --- | --- |
| Pitch up / down (airplane) | `Up` / `Down` arrows, or `W` / `S` |
| Bank left / right (airplane), rudder left / right (ship) | `Left` / `Right` arrows, or `A` / `D` |
| Throttle up (airplane and ship) | `+` or `=`, or `Page Up` |
| Throttle down (airplane and ship) | `-` or `_` (Shift and the minus key), or `Page Down` |
| Flaps on / off (airplane) | `F` |
| Gear up / down (airplane) | `G` |
| Next camera view (airplane and ship) | `V` |

Throttle keys change the throttle gradually (idle to full in about 2 seconds while held). Each press of `F` or `G` flips its switch once, and each press of `V` moves to the next view.

### Letting go

On the airplane, releasing the pitch and bank controls levels the plane by itself. On the ship, releasing the rudder lets it come back to straight.

## The world

The ground is a painted map of the whole world: fields and forests, hills, sandy beaches and shallow turquoise water at the coast. Roads link the home runway to the landmarks, with a town near each landmark on its road, and a river runs down from the northern hills to the east coast. The river is only a picture: the ship cannot sail it. The app draws the whole map itself when it starts, so the map is not downloaded; the only pictures of the ground that are downloaded are the eight small photo patches under the landmarks (see "Ground photos"), from this site, after the first screen is up.

## Models

Each vehicle comes in more than one model. Pick one on the model cards (see "Start screen"); the game remembers the model you chose for each vehicle. A model changes how the vehicle looks, how its camera sits and how it feels to drive. It never changes the guided steps, the co-pilot's prompts, the gauge zones or what wins a stamp, so every model can finish every mission.

| Vehicle | Model (card name) | What it is like |
| --- | --- | --- |
| Airplane | Little plane (小飛機), the default | The box plane the game started with. |
| Airplane | A350-1000 | A bigger white twin-engine jet painted for the made-up airline "Cloud Bunny Air" (雲朵兔航空). It is heavier: it gathers speed and slows down more slowly (a top speed of 100 m/s against 90), pitches and rolls more gently and turns in wider circles. Its camera stands farther back. |
| Airplane | A380 | The biggest jet: a double-deck, four-engine jumbo painted for the made-up airline "Moon Whale Air" (月亮鯨航空), white with a night-blue tail and a yellow moon on it. It feels heavier still than the A350-1000: it gathers speed a little more slowly (the same top speed of 100 m/s), pitches more gently, rolls into a turn more slowly and turns a little wider. Its camera stands farther back again. |
| Airplane | Propeller plane (螺旋槳飛機) | A small yellow high-wing plane with one propeller, flying for the made-up airline "Dandelion Air" (蒲公英航空). Next to the little plane it is slow and forgiving: it gathers speed sooner, so it leaves the runway after a shorter roll, has a lower top speed (75 m/s against 90), slows down sooner once the throttle is closed (a short roll-out after landing), pitches and rolls more gently and, at the same speed, turns in wider circles. Its chase camera stands a little farther back. |
| Airplane | 747 | A four-engine jumbo with a hump over the front of its body, painted for the made-up airline "Pudding Hippo Air" (布丁河馬航空): cream, with a lavender tail and a mint dot on it. In size it sits between the A350-1000 and the A380. It feels a little livelier than the A380: it gathers speed a little faster (the same top speed of 100 m/s), pitches and rolls into a turn faster and turns a little tighter. It still gathers speed more slowly than the little plane. |
| Ship | Cruise ship (郵輪), the default | The 80 m cruise ship the game started with. |
| Ship | Ferry (渡輪) | A shorter, 60 m ferry sailing for the made-up "Bubble Ferry" (泡泡渡輪). It speeds up quicker, has a higher top speed (18 m/s against 16) and a quicker rudder, and turns faster at speed. At docking speed it turns about as slowly as the cruise ship, so docking feels the same. |
| Ship | Container ship (貨櫃船) | A 76 m container ship with colourful boxes stacked on its deck and its bridge at the back, sailing for the made-up "Crayon Turtle Cargo" (蠟筆龜貨運). Its hull is a little shorter and narrower than the cruise ship's. Next to the cruise ship it is slow and steady: it gathers speed and slows down more slowly (the same top speed of 16 m/s), turns in wider circles and leans less at full speed, and when stopped it turns a little faster. |
| Ship | Tugboat (拖船) | A small, stout 30 m tugboat working for the made-up "Pumpkin Tugs" (南瓜拖船): a pumpkin-orange hull with a black fender band, a cream wheelhouse at the front and one fat funnel. It is as fast as the cruise ship (16 m/s), no faster; slower than the ferry (18). It turns faster at full speed (8 °/s against 6), so in a tighter circle, and its rudder moves quicker. |
| Ship | Tall ship (大帆船) | A 72 m tall sailing ship with three masts of cream square sails, a bowsprit and a jib, sailing for the made-up "Pancake Otter Sailing" (鬆餅水獺帆船). Its hull is a little shorter and narrower than the cruise ship's. The sails are only drawn: there is no wind and no drift: it is steered like the other ships, with the same top speed (16 m/s) and the same turn at full speed as the cruise ship. Next to the cruise ship it is slow and forgiving: it gathers speed and slows down more slowly, its rudder moves more gently, it turns faster when stopped, and it leans more into a turn. |

Every model's name here is a label; the airlines, ferry lines, shipping lines, boat companies and sailing ship companies are made up (see the note below).

## Develop

With Docker (this is what CI runs):

| Command | What it does |
| --- | --- |
| `docker compose run --rm check` | Type checks (both `tsc` configs) and the `node --test` unit tests. |
| `docker compose up serve` | Serves the game at <http://localhost:8000>. |
| `docker compose run --rm e2e` | The Playwright browser tests, in `e2e/`. It starts `serve` if needed. |

Rebuild the image after `package.json` or `package-lock.json` changes: `docker compose build`.

Without Docker, use Node 26, the version in the image (with Node 22 or 24, `node --test test/` fails):

```sh
npm ci && npm run check
```

A `node_modules` folder in your checkout, such as the one `npm ci` creates, shadows the image's packages: the containers mount the checkout, and Node and `tsc` find that folder first. Delete it (`rm -rf node_modules`) before using Docker again.

## Not affiliated

The start screen shows this note at its foot, in both languages:

> Aircraft names are only labels. The airlines, ferry lines, shipping lines, boat companies and sailing ship companies here are made up. This game is not affiliated with an aircraft maker, an airline, a ferry operator, a shipping line, a boat company or a sailing ship company.
>
> 飛機的名字只是標籤。這裡的航空公司、渡輪公司、貨運公司、船公司和帆船公司都是編出來的。這個遊戲和任何飛機廠、航空公司、渡輪公司、貨運公司、船公司或帆船公司都沒有關係。

## Ground photos

Under each of the eight landmarks the ground blends in a small satellite photo patch (2 km across, 256 x 256 pixels, WebP), fading into the painted map over its last 150 m. The patches are files in this repo (`assets/patches/`), loaded from the site itself once the first screen (the start screen, or the flight on a link that skips it) has been drawn; nothing is requested from another website. Only openly licensed imagery is allowed: Copernicus Sentinel-2, Landsat 8/9, NAIP (for the Statue of Liberty only) and the EOX Sentinel-2 cloudless 2016 mosaic. `tools/bake-patches.mjs` makes the patches from local files and records each source in `js/world/patch-sources.js`; `docs/patches-download-plan.md` says how the imagery was fetched.

The start screen shows the credit line just above the not-affiliated note (地面照片, "ground photos", in zh-TW).

All eight patches are Copernicus Sentinel-2 L2A true-colour scenes (10 m per pixel), from the Earth Search catalogue of the AWS Open Data bucket `sentinel-cogs`, under the Legal Notice on the use of Copernicus Sentinel Data and Service Information:

| Landmark | Scene | Acquired | Credit line |
|----------|-------|----------|-------------|
| `taipei101` | `S2A_51RUH_20250114_0_L2A` | 2025-01-14 | Contains modified Copernicus Sentinel data 2025 |
| `eiffel` | `S2B_31UDQ_20260812_0_L2A` | 2026-08-12 | Contains modified Copernicus Sentinel data 2026 |
| `pyramids` | `S2C_36RUU_20260904_0_L2A` | 2026-09-04 | Contains modified Copernicus Sentinel data 2026 |
| `liberty` | `S2C_18TWL_20261006_0_L2A` | 2026-10-06 | Contains modified Copernicus Sentinel data 2026 |
| `fuji` | `S2B_54STE_20251107_0_L2A` | 2025-11-07 | Contains modified Copernicus Sentinel data 2025 |
| `greatwall` | `S2C_50TMK_20261008_0_L2A` | 2026-10-08 | Contains modified Copernicus Sentinel data 2026 |
| `sydney` | `S2B_56HLH_20260920_0_L2A` | 2026-09-20 | Contains modified Copernicus Sentinel data 2026 |
| `bigben` | `S2C_30UXC_20260525_0_L2A` | 2026-05-25 | Contains modified Copernicus Sentinel data 2026 |
