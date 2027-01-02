# Slice 0: Three.js perf spike

A throwaway page that answers one question: does Three.js hold 30 fps on the
target tablet? It is not deployed (the Pages whitelist excludes `spike/`).
Design reference: `docs/architecture/kid-pilot-sim.md`, "Decision: Three.js perf
spike and fallback rule (Slice 0)".

## What it renders

- 128x128-segment flat-shaded height-field terrain (32,768 triangles)
- 8 placeholder landmarks of 1,984 triangles each
- 30 instanced clouds, fog, a sky dome, hemisphere and directional light
- a `sunAt`-style colour animation (07:00 to 18:00 over the loop)
- a scripted camera flying a 60 s loop with bank and pitch

Tiers: `high` is pixel ratio min(devicePixelRatio, 1.5), 30 clouds, fog far 1800.
`low` is pixel ratio 1, 15 clouds, fog far 900.

The run is 3 s of warm-up (discarded), then a fixed 60 s measured run. The meter
shows median fps and 5th-percentile fps (of per-frame fps) on screen for both
tiers, in one table, so one photo of the screen is the evidence.

Vendored library: `vendor/three.module.min.js`, Three.js r170 (`vendor/VERSION`,
MIT `vendor/LICENSE`). It is the last release that ships a single-file
`three.module.min.js` (about 171 KB gzipped). From r171 through r185 that file
still exists but imports `three.core.min.js`, and r186 stopped shipping minified
builds. The design doc says "pinned vendored release"; the real slice 1+
vendoring should use this same r170 file.

## Run it on the tablet

1. On the computer, from this repo:
   ```
   cd spike
   python3 -m http.server 8000
   ```
2. Find the computer's LAN address (for example `192.168.1.20`) and make sure the
   tablet is on the same Wi-Fi.
3. On the tablet (Safari on iPad, or Chrome on Android) open
   `http://<computer-lan-ip>:8000/three.html`.
4. Close other tabs and apps, turn off Low Power Mode / battery saver, set
   brightness normal, keep the screen awake and the tablet on charge or well
   charged. Do not touch the tablet during a run.
5. The page starts the `high` run by itself. Wait about 63 s until the state says
   `done` and the `high` row is filled.
6. Tap **Switch tier** to run `low`, and wait for `done` again.
7. Take one photo of the tablet screen with both rows filled (this is the
   evidence). Optionally repeat once and use the worse run.

Handy URL parameters: `?tier=low` starts on low, `?seconds=10&warmup=1` shortens
the run for a quick check (do not record those numbers).

## Record the result

In `docs/architecture/kid-pilot-sim.md`, "Decision: Three.js perf spike and
fallback rule (Slice 0)", add the device and browser, the median and p5 for `high`
and `low`, a link to or the name of the photo, and apply the decision rule:

1. `high` median >= 30 and p5 >= 24: adopt Three.js, `high` default.
2. Otherwise `low` passes the same thresholds: adopt with automatic tiering, `low`
   default on touch devices.
3. Otherwise: build `spike/canvas2d.html` as the fallback.

Then tick the acceptance boxes on issue #3. The numbers come only from the
device; none are recorded in this PR.

## Notes

- rAF is capped at the display refresh rate (60 Hz on an iPad 9th gen), so a
  median near 60 means headroom and near 30 means the budget is gone.
- A desktop or headless browser only proves the page works. Its numbers say
  nothing about the tablet.
