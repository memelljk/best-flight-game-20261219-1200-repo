# best-flight-game-20261219-1200-repo

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/memelljk/best-flight-game-20261219-1200-repo/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/memelljk/best-flight-game-20261219-1200-repo/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Aurelia Skyways** — an original 3D flight game that runs offline in a
desktop browser from static files: no build step, no network request, no
library, no external assets. A hand-rolled WebGL renderer draws a whole
golden-hour island — a glittering sea and sandy coast with a striped
lighthouse and sailboats, a river under a cable bridge, patchwork fields,
pine forest, snow-capped peaks, a sunset city of lit towers, and a
red-rock canyon — while a Canvas2D glass cockpit overlays the instruments.

You start on the runway. Throttle up, rotate, and thread the ordered gold
rings of one of three courses — **Coastal Run** (10 rings up the shore),
**Canyon Slalom** (12 rings through the red channel), **Sunset City
Circuit** (10 rings between the towers) — or take **Free Flight** with no
clock. Every ring is scored by how close to dead centre you cross it, then
you bring her home: the landing is judged on softness, centreline and
alignment, the clock adds a bonus, the wind setting multiplies everything,
and the course ends with an S/A/B/C grade. Banked turns, energy bleed in
the climb, a real stall with a dropping nose and horn, flaps that lower
the stall speed, retractable gear, brakes, three wind settings with
gusts, tower collisions, and hard/wet/wingtip crash judgements keep it
honest. Chase view carries a full HUD — compass tape, airspeed and
altitude tapes, vertical-speed needle, throttle bar, live minimap with
the course plotted, and a gold gate marker — and **C** swaps to a lit
cockpit: attitude ball, airspeed and altimeter dials, heading rose,
variometer, GPS map, throttle quadrant and warning lamps. A procedural
WebAudio synth putters with the throttle, rushes with airspeed, chimes
each ring and honks the stall; there are no audio files. Seeded runs
reproduce with `?seed=`; `?shot=cover|title|cockpit|canyon` stages real
filled states for screenshots.

Controls: W/S or ↑/↓ pitch, A/D or ←/→ bank, Shift/Ctrl throttle,
F flaps, G gear, B brake, C cockpit, hold the mouse to steer, P pause,
R restart, M mute, Q back to courses.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser.

## Layout

- `game/src/world.js` — island geography, biomes, city/forest placement, courses
- `game/src/render3d.js` — WebGL renderer: terrain, sea, sky, city, rings, aeroplane
- `game/src/flight-model.js` — flight physics, stall, ring scoring, landing judgement
- `game/src/hud-cockpit.js` — HUD, instrument panel, title/pause/crash/finish screens
- `game/src/audio-synth.js` — procedural engine, wind, chime and horn
- `game/src/main.js` — game flow, input, cameras, screenshot staging
- `main.ts` — hand-in program that writes the dossier

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
