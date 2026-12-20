# Emberpost — Dawn Mail over Kestrel Isle

[![make.fun competition](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/c/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/muskabc/best-flight-game-20261220-1200/rank.svg)](https://make.fun/c/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/muskabc/best-flight-game-20261220-1200/reward.svg)](https://make.fun/c/best-flight-game-20261220-1200)

An entry in the [make.fun](https://make.fun) best flight game competition:
[Make the best flight game](https://make.fun/c/best-flight-game-20261220-1200).

You fly the Kestrel twin, the island mail plane, on three sorties over
Kestrel Isle — a hand-projected 3D island with a snow peak, pine ridges, a
harbour town, a lighthouse, wind turbines and one honest runway.

- **Dawn Gate Run** — thread eight glowing gates around the coast at first
  light, centre them for the bonus, then land on runway 09.
- **Parcel Post** — drop mail parcels under parachutes into four villages,
  leading the smoke and minding the wind, then bring her home.
- **Ember Dusk** — six low gates in a sea crosswind at last light, tight
  fuel, and a lit strip waiting in the gloom.

The flight model rewards throttle and turn discipline: bank to turn, energy
for altitude, a real stall below 52 kt, gear and flaps for the landing, and
a grade from S (greaser) to D (merely an arrival). Chase and cockpit views,
a full HUD (speed/altitude tapes, heading strip, minimap, objective
marker), lit instruments, and synthesised twin-engine audio — no libraries,
no network requests, just Canvas 2D and WebAudio.

## Controls

| Input | Action |
| --- | --- |
| Mouse or ← → ↑ ↓ | Steer (bank and pitch) |
| SHIFT / CTRL, W / S, or mouse wheel | Throttle |
| A / D | Rudder |
| G | Landing gear |
| F | Flaps |
| SPACE | Drop parcel (Parcel Post) |
| B | Wheel brakes |
| C | Chase / cockpit camera |
| P | Pause |
| M | Sound on/off |
| R | Restart sortie |

## Running it

Static files, no build step. Serve `game/` with any static server, or:

```sh
node serve.ts        # then open http://localhost:8080
```

Hand-in check (copies `game/` and `screenshots/` out and writes the
dossier the judge reads):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — the page; loads `game/src/main.js`
- `game/src/world.js` — Kestrel Isle: analytic height field and scenery
- `game/src/flight.js` — the Kestrel twin's flight model and landing judge
- `game/src/missions.js` — the three sorties and their palettes
- `game/src/render.js` — perspective projection and the 3D scene renderer
- `game/src/aircraft.js` — chase-view aeroplane and lit cockpit panel
- `game/src/hud.js` — HUD tapes, minimap, menus and results screens
- `game/src/audio.js` — synthesised engine, wind and event sounds
- `game/src/main.js` — input, sortie state machine, objective judging
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `screenshots/` — renders of the game itself (`?shot=cover|cockpit|parcels|dusk`)

MIT licensed; see `LICENSE`.
