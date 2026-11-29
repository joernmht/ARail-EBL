# arail-tools

Python tools for [ARail-EBL](https://github.com/joernmht/ARail-EBL) (and eight Node.js scripts,
[`ops-compare.mjs`](#comparing-operations-setups), [`mobility-learn.mjs`](#what-a-town-learns),
[`hump.mjs`](#humping-trains), [`testbed.mjs`](#testing-software-on-the-simulated-railway), [`fieldbus.mjs`](#a-control-program-with-its-own-screen-on-the-simulated-railway), [`roles-md.mjs`](#the-role-catalogues-guide),
[`changelog.mjs`](#the-changelog-fragments), [`fetch-fonts.mjs`](#updating-the-fonts) and [`video/render.mjs`](#videos)):

| Command | What it does | Extra |
| --- | --- | --- |
| `arail-bridge` | connects a control system to the ARail web app (WebSocket feed) | `bridge` |
| `arail-calibrate` | camera calibration with the layout's markers, JSON output for the app | `opencv` |
| `arail-survey` | surveys a layout from a video or photos: fixed marker map, report, orthophoto of the table | `opencv` or `headless` |
| `arail-mosaic` | joins the orthophotos of the photo map's linked marker groups and a layout's own into one solid orthophoto of the table (straight outline, blank around it) for the flyover | `opencv` or `headless` |
| `arail-stabilize` | steadier poses for a video of the app: the markers' poses joined with the picture's own motion | `opencv` or `headless` |
| `arail-compose` | joins rendered shots into a video: crops, slow pushes, crossfades, a seamless loop; H.264 (ffmpeg) | `opencv` or `headless` |
| `arail-synthetic` | renders the synthetic test scene of the tests (`npm run fixtures`) | `opencv` or `headless` |
| `python -m arail_tools.fixtures` | generates the images and the short survey video for the tests | `opencv` or `headless` |

```bash
pip install -e "tools[bridge]"                 # only the bridge
pip install -e "tools[opencv,bridge]"          # everything, with OpenCV windows (desktop)
pip install -e "tools[headless,bridge,dev]"    # servers, CI, development
```

Install either `opencv` or `headless`, not both. See the documentation:
[control-system interface](../docs/control-system-interface.md), [calibration](../docs/calibration.md),
[lab session](../docs/lab-session.md).

## Surveying a layout

Stick markers all over the layout, film it, then:

```bash
arail-survey lab.mp4 photos/*.jpg --layout web/layouts/ebl-lab.json -o ebl-lab.json \
    --report report.json --ortho web/media/ebl-lab-ortho.jpg --check check.jpg
```

The marker poses of `--layout` are kept (markers that moved are measured again), all other markers
are surveyed, and the result is merged into the layout: `markers.poses` and `view.ortho` (the
orthophoto for the flyover). The marker map is written locked (`markers.locked`: the app then uses
only these markers; `--unlocked` to skip), and markers on vehicles (`markers.moving`, `--moving
40,41`) are left out of the map. `arail-survey --help` lists all options; the
[lab-session checklist](../docs/lab-session.md) covers stickers, filming and checking the report.
For a quick check in the lab, the app does a simpler survey of its own: Build → Marker map →
Survey a video.

When the lab is surveyed in parts (marker groups, as on the photo map `web/lab-map/data.json`),
`arail-mosaic` puts the orthophotos of the linked groups into the frame of a layout and joins them
with the layout's own orthophoto into one of the table, without holes, its outline in straight lines
and blank around it (the floor and walls the photos show are left out), for the flyover:

```bash
arail-mosaic web/lab-map/data.json --reference web/media/ebl-neustadt-ortho.jpg \
    --bounds -2400 -70 3750 650 --out web/media/ebl-neustadt-linked-ortho.jpg \
    --image ../media/ebl-neustadt-linked-ortho.jpg
```

It finds the hall frame in the layout frame from features of the photos (or `--frame x y deg
scale`) and prints the `view.ortho` entry for the layout; see
[Lab session](../docs/lab-session.md#one-orthophoto-of-the-linked-parts).

## Videos

`video/render.mjs` (Node.js with the dev dependencies: Playwright and Chromium) renders the app's
augmented picture frame by frame after a plan: over a clip, a photo or in the flyover, at a fixed
frame rate. `arail-stabilize` makes the poses of a clip steadier, `arail-compose` joins the shots
into a video. The plans of the project page's videos are in `video/plans/`; `sh
tools/video/page-videos.sh` makes them again (ffmpeg needed):

```bash
node tools/video/render.mjs tools/video/plans/station.json --only 0,120   # a quick look at two frames
arail-compose tools/video/plans/hero.json
```

The way from a clip to a video, the stabilization step by step and which steps could run live:
[Videos of the lab](../docs/videos.md).

## Comparing operations setups

`ops-compare.mjs` (Node.js, no Python) runs the [rail operations](../docs/operations.md) of a layout
for each setup under a stress test, as the app's **Operations → Compare** does, and prints the key
figures and the net penalties per party:

```bash
node tools/ops-compare.mjs web/layouts/ebl-lab.json --days 28 --seeds 3 --stress flu
node tools/ops-compare.mjs my-layout.json --setups integrated,distributed --csv results.csv
node tools/ops-compare.mjs web/layouts/ebl-lab.json --list   # the setups and stress tests
```

Options: `--days N` (measured days per run, 28), `--seeds N` (runs per setup, 3), `--stress ID`,
`--setups ID,ID` (default: the layout's setups, else the presets), `--csv FILE`, `--json FILE`.

## What a town learns

`mobility-learn.mjs` (Node.js, no Python) runs a layout's town for some days without the app: its
people choose between walking, the bike, bus and tram and the car, stand in the jams they make and
learn from them, until the shares have settled at what the streets, stops and parking can take
([How people choose their mode](../docs/day-and-night.md#how-people-choose-their-mode-and-what-they-learn)).
It prints each day's traffic and shares and keeps what the town has learned in the layout
(`experience`), so that the app starts where the learning ends. Run it after a layout's streets,
lines, buildings or simulations were changed:

```bash
node tools/mobility-learn.mjs web/layouts/ebl-neustadt.json --days 14 --write
node tools/mobility-learn.mjs web/layouts/ebl-neustadt.json --check   # is the experience still the layout's own?
node tools/mobility-learn.mjs my-layout.json --date 2026-05-04 --weather typical --json learned.json
```

Options: `--days N` (14), `--seed N`, `--date YYYY-MM-DD` (weekends then have no rush hour),
`--weather NAME` (a preset, or `typical` for the date), `--layers ID,ID`, `--from-scratch` (forget
the experience the layout has), `--write`, `--json FILE`, `--check`.

`--write` puts the experience on one line in the place of the one the layout had (also one the app
exported over many lines), else before its simulations, and leaves the rest of the file as it is;
it writes nothing where the file would not read as the same layout afterwards. `--check` compares
the layout as it is loaded: an experience learned with `--layers` is checked with the same `--layers`.

## Humping trains

`hump.mjs` (Node.js) humps random trains over the standard [hump yard](../docs/hump-yard.md) and
prints what became of every cut, the tracks and the figures (cuts per hour, misroutes, hard impacts,
gaps):

```bash
node tools/hump.mjs                                    # one train of 30 wagons, 8 tracks, summer
node tools/hump.mjs --trains 4 --season winter --push 1.6 --quiet
node tools/hump.mjs --design target --json run.json    # target braking alone; the whole result
node tools/hump.mjs --svg run.svg                      # the diagrams of hump design for the run
```

Options: `--tracks N` (8), `--wagons N` (30), `--trains N` (1), `--seed N` (1), `--push M/S` (1.2),
`--season summer|winter`, `--design speed|target`, `--estimate-sd N/KN` (0.4), `--pull-below M` (pull
full tracks out as trains), `--quiet`, `--json FILE`, `--svg FILE`.

## Testing software on the simulated railway

`testbed.mjs` (Node.js) runs a program in the route-setting slot against the seeded mornings of
Bf Neustadt and compares it with ARail's own programs ([Software inside the world](../docs/software.md#the-test-bed)):

```bash
node tools/testbed.mjs                                 # ARail's two programs on 20 mornings
node tools/testbed.mjs --external "python3 examples/testbed/tiny_dispatcher.py" --name "Tiny dispatcher" --seeds 1-20
node tools/testbed.mjs --programs first-come --settings '{"locking":"full-route"}' --report run.md --json run.json
node tools/testbed.mjs --external "python3 my.py" --seeds 7 --trace   # one morning, every line told and answered
```

A program outside is started once per morning and speaks `arail-slot/1` over its standard input and
output, a line of JSON each way. Every line told has a number `n`: an answer that says it back is
paired by it, one without by the order. A program that answers none of 20 lines in a row in time
is ended. Options: `--programs a,b` (`timetable`, `first-come`), `--external
"CMD"`, `--name TEXT`, `--seeds 1-20 | 3,5,8 | 7`, `--level training|normal|hard`, `--lead S` (60),
`--settings JSON`, `--faults` (the level's software fault, with the computer's signaller at the
desk), `--timeout MS` (2000, more than 0), `--report FILE`, `--json FILE`, `--trace`, `--quiet`.

## A control program with its own screen on the simulated railway

`fieldbus.mjs` (Node.js) makes ARail the railway of a control program that has a window of its own
([Software inside the world](../docs/software.md#a-program-with-a-screen-of-its-own)). A morning of
Bf Neustadt runs at the speed of a clock; the program commands its points and signals and is told
which sections are occupied.

```bash
node tools/fieldbus.mjs --plan              # the addresses to build the program's panel from
node tools/fieldbus.mjs --seed 3 --speed 2  # a morning: a DCC-EX command station at port 2560, the API at 2561
node tools/fieldbus.mjs --relay             # no morning here: a relay for a mission played in a page
curl localhost:2561/state                   # the API: /plan, /state, /events, POST /command
```

Options: `--seed N`, `--level training|normal|hard`, `--speed X` (1), `--faults`, `--dccex PORT`
(2560; 0 for none), `--api PORT` (2561; 0 for none), `--host ADDRESS` (127.0.0.1: only this
computer; anybody who reaches the ports can set the station's routes), `--name TEXT`,
`--straight 0|1` (the state that means a point straight; 1), `--plan`, `--relay`, `--quiet`. The
open control program it was built against, RailControl, is not part of ARail and has not been run
against it yet.

## The role catalogue's guide

`roles-md.mjs` (Node.js) writes [docs/roles.md](../docs/roles.md) from the role catalogue's data,
`web/game/roles/roles.json`, after checking it (ids, families, every field, careers naming roles of
the catalogue). Change the data, then:

```bash
node tools/roles-md.mjs           # writes docs/roles.md
node tools/roles-md.mjs --check   # fails if docs/roles.md is not up to date (also a Node test)
```

## The changelog fragments

Pull requests do not edit `CHANGELOG.md`; each adds a fragment, `changes/<topic>.<kind>.md`
(see [changes/README.md](../changes/README.md)), so that two of them never change the same lines.
`changelog.mjs` (Node.js) moves the fragments into the section "Unreleased", under the heading of
their kind, and deletes them:

```bash
node tools/changelog.mjs           # merges changes/*.md into CHANGELOG.md
node tools/changelog.mjs --check   # fails if a fragment is malformed (also a Node test)
```

## Updating the fonts

The pages load their fonts from `web/assets/fonts/`, never from Google. `fetch-fonts.mjs` (Node.js)
downloads them once from Google Fonts with their licence texts and writes the stylesheets
`fonts-app.css` and `fonts-markers.css`:

```bash
node tools/fetch-fonts.mjs
```
