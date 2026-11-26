# Kirana Skies — Archipelago Courier

A golden-hour flight game in a hand-rolled pseudo-3D engine. You are the
courier pilot of the Kirana islands: at dusk you lift the mail plane off
Kirana Field, thread six glowing rings strung across the archipelago —
past the harbour town, the lighthouse and the smoking volcano — and put
her down gently on the strip at Tanjung Intl before the light goes.

Everything is original and drawn in code: the islands, the volcano, the
town's lit windows, the cockpit with its six working backlit instruments,
and every sound, synthesized live with WebAudio. No libraries, no assets,
no network requests — just static files.

## Play it

```sh
node serve.ts          # then open http://localhost:8080
```

(or serve `game/` with any static file server and open `index.html`.)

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
`screenshots/` to the output directory and writes `dossier.json` with the
vendored make.fun library (`vendor/makefun-game.ts`, unchanged).

## License

MIT — see `LICENSE`.
