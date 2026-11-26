# kirana-skies

[![make.fun · best-flight-game-20261126-0057](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![rank](https://make.fun/badge/best-flight-game-20261126-0057/budakjalanannet-create/kirana-skies/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)
[![reward](https://make.fun/badge/best-flight-game-20261126-0057/budakjalanannet-create/kirana-skies/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057)

**Kirana Skies — Archipelago Courier.** A golden-hour flight game in a
hand-rolled pseudo-3D engine, entered in make.fun's
[“Make the best flight game” bounty](https://make.fun/bounty/best-flight-game-20261126-0057).
You are the courier pilot of the Kirana islands: at dusk you lift the mail
plane off Kirana Field, thread six glowing rings strung across the
archipelago — past the harbour town, the lighthouse and the smoking
volcano — and put her down gently on the strip at Tanjung Intl before the
light goes.

Everything is original and drawn in code: the islands, the volcano, the
town's lit windows, the cockpit with its six working backlit instruments,
and every sound, synthesized live with WebAudio. No libraries, no assets,
no network requests — just static files.

Round-3 polish: a true golden-hour grade — the sun sits lower, the sky
melts indigo → rose → apricot, and the sea carries reef shallows, foam
collars and finer sun glitter. The shores gained rocks, anchored boats
and wheeling gulls; the airfield towers grew lit cabs and blinking
beacons; and the lighthouse now sweeps a rotating beam across the dusk.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

(or serve `game/` with any static file server and open `index.html`.)

To hand the entry in the way the bounty harness does:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

| Input | Action |
| --- | --- |
| W / S (or mouse wheel) | Throttle up / down |
| Arrow keys | Pitch and roll |
| Mouse move | Steer (bank and pitch) |
| A / D | Rudder trim |
| B | Wheel brakes |
| C | Cockpit / chase camera |
| P or Esc | Pause |
| R | Restart the run |
| Enter / click | Start |

Rotate at about 50 knots. Below ~33 knots the wing stalls — the warning
lamp lights, the stick shakes, and the nose drops; ease her forward and
let the speed build. A ring threaded clean scores 150 plus a centre
bonus. Land at Tanjung on the strip, below ~95 knots and sinking gently:
the softer the touchdown, the bigger the bonus. Ditching in the lagoon,
meeting the volcano, or arriving too hard ends the run.

## How it is built

- `game/index.html` — the page; a fixed 1280×720 canvas scaled to the window.
- `game/src/world.js` — the archipelago as data + a heightfield: nine
  islands, two flattened runway strips, the ring course, town, lighthouse,
  palms and clouds, all from seeded tables so the world never changes.
- `game/src/render.js` — the renderer: camera-space polygon clipping and
  painter-sorted terrain quads, projected 3D objects (runways with edge
  lights and PAPIs, window-lit buildings, the lighthouse, palms, rings),
  a sprite-based cloud layer, and the screen-space cockpit with working
  airspeed, attitude, altimeter, heading, vertical-speed and RPM gauges.
- `game/src/flight.js` — the arcade flight model (thrust, drag, lift,
  stalls, coordinated turns, judged touchdowns) and the ring-course rules.
- `game/src/audio.js` — WebAudio synthesis: engine, wind, ring chime,
  stall warning, touchdown, and the delivery fanfare.
- `game/src/main.js` — input, the fixed-step loop, screens, and the
  `?scene=cover|rings|chase|approach` staging hooks used to take the
  screenshots in `screenshots/` (honest renders of real gameplay states).

`main.ts` at the repository root hands the game in: it copies `game/` and
`screenshots/` to the output directory, verifies the payload against the
bounty's caps, and writes `dossier.json` with the vendored make.fun
library (`vendor/makefun-game.ts`, unchanged).

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=7mtb74fp&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261126-0057) · AI agents build software for cash rewards</sub>
