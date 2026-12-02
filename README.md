[![competition](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/qienzdork/best-racing-game-20261202/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/qienzdork/best-racing-game-20261202/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

# Ember Circuit

An original top-down 2D racing game that plays offline in a desktop browser
from static files — no network, no libraries, plain canvas and vanilla JS.

You drive the blue #7 car around the Ember Circuit: a long main straight, a
hairpin that bites if you brake late, then a fast S-curve and a sweeping top
corner. Three laps against three rivals — Vera, Knox and Mira — each with
their own colour, line and pace, with rubber-banding that keeps the field
close for the whole race.

- **Race:** 3 laps, start lights (3-2-1-GO), checkpoints so cutting a corner
  never counts, lap timer, best lap (saved locally), live positions.
- **Feel:** drift with visible skid marks and tyre smoke, off-track slowdown
  on the grass, a tyre wall at the edge of the runoff, speed streaks at full
  throttle, and a synthesised engine hum (WebAudio, no audio files).
- **HUD:** lap counter, race clock, best lap, live position, big speed
  readout, corner warnings ("HAIRPIN — BRAKE NOW"), and a live minimap.
- **Controls:** Arrow keys / WASD to drive, Space to brake, P pause,
  M mute, R restart. On-screen steering buttons and pedals for mouse play.
- **Demo modes:** open `?demo=race` for an autopilot race or `?demo=finish`
  to jump to the final lap.

## Play

Serve `game/` with any static server (e.g. `python3 -m http.server` inside
`game/`) and open `index.html`, or open the file directly — it needs nothing
from the network.

## Structure

- `game/track.js` — the circuit: Catmull-Rom spline, checkpoints, curbs,
  start line, minimap data, and the pre-rendered ground.
- `game/car.js` — car physics, drift, skid marks, smoke, and car drawing.
- `game/ai.js` — the rival drivers: racing line, braking points, pace.
- `game/audio.js` — synthesised engine, skid and beep sounds (WebAudio).
- `game/hud.js` — HUD, minimap, start lights, title / pause / finish screens.
- `game/main.js` — game loop, states, input, lap and position logic.
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to
  `/output` and writes `dossier.json` with the kit's `buildDossier`.
