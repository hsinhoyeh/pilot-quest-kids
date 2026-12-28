# Pilot Quest Kids 小小飛行員

A kid pilot simulator: take off, fly over world landmarks, land safely.

See [PRD](docs/product/kid-pilot-sim.md) and [design](docs/architecture/kid-pilot-sim.md).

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

A held button builds up to full over about 0.3 seconds and drops back to zero when you let go.

### Keyboard

| Action | Keys |
| --- | --- |
| Pitch up / down (airplane) | `Up` / `Down` arrows, or `W` / `S` |
| Bank left / right (airplane), rudder left / right (ship) | `Left` / `Right` arrows, or `A` / `D` |
| Throttle up (airplane and ship) | `+` or `=`, or `Page Up` |
| Throttle down (airplane and ship) | `-`, or `Page Down` |
| Flaps on / off (airplane) | `F` |
| Gear up / down (airplane) | `G` |

Throttle keys change the throttle gradually (idle to full in about 2 seconds while held). Each press of `F` or `G` flips its switch once.

### Letting go

On the airplane, releasing the pitch and bank controls levels the plane by itself. On the ship, releasing the rudder lets it come back to straight.
