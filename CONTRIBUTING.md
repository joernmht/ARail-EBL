# Contributing to ARail-EBL

Thank you for helping. ARail-EBL is meant to be useful for many railway labs, so contributions of all kinds are welcome: bug reports from lab sessions, photos and videos of layouts that do not track well, new object types and simulations, adapters for control systems, documentation and translations.

## Ways to contribute

- **Report a problem** with the [bug report form](https://github.com/joernmht/ARail-EBL/issues/new/choose). For tracking problems, attach a photo or a short video: it lets us reproduce the problem.
- **Suggest a feature** or describe your lab's setup with the corresponding forms.
- **Bring a teaching concept, a paper or a case from practice** with its form: see [The boards of the project page](#the-boards-of-the-project-page).
- **Send a pull request.** For larger changes, please open an issue first so we can agree on the approach.

## The boards of the project page

The [project page](web/index.html) speaks to three groups, and each has a way in: an issue form, a label, and a board on the page that lists what was brought, with its status and a link.

| Group | Form | Label | List in `web/references.json` |
|---|---|---|---|
| Educators | Teaching concept | `teaching-concept` | `teaching` |
| Scientists | Paper to implement | `paper` | `papers` |
| Practitioners | Case from practice | `practice-case` | `practice` |

- **A paper issue filed by an author is the go-ahead** to give the paper to an AI coding assistant that implements it (the form asks for this consent), **once a maintainer has confirmed the authorship** and added the label `accepted`: anyone can tick the form's boxes. Until then no work starts and nothing is listed. The paper's text is not copied into the repository, the documentation or the page: the code implements the method and names the paper; the board lists its title, authors and link.
- **The boards are kept by hand**, in `web/references.json`, so nothing reaches the project page unseen: the pull request that starts on an issue adds its entry, the one that finishes it sets it to `implemented` with a link. An entry: `{ "title": "…", "by": "name, institution", "status": "proposed" | "in-progress" | "implemented", "issue": 123, "link": "app/?…" , "source": "https://doi.org/…" }`; `by`, `link` (a page of this site or an https link; needed once implemented) and `source` (where a paper is published) are optional. Leave an entry out when its form says "do not list". `tests/js/references.test.js` checks the file.
- Issues are public: nothing confidential goes into a case from practice.

## Development setup

Requirements: Node.js 22 or newer, Python 3.10 or newer, git.

```bash
git clone https://github.com/joernmht/ARail-EBL.git
cd ARail-EBL
npm install                                   # only dev tools (Playwright)
python -m venv .venv && source .venv/bin/activate
pip install -e "tools[headless,bridge,dev]"   # or [opencv,...] for the calibration window
npm run fixtures                              # generates tests/fixtures (images and a short video for the tests)
npm start                                     # http://localhost:8000
```

The web app has **no build step**: edit files in `web/` and reload the page. `npm start` only accepts connections from this computer; to try the app on a phone in the same network, use `node tools/serve.mjs web 8000 0.0.0.0` (without https the phone can open photos and videos, but not the live camera).

## Tests

```bash
npm test                          # JavaScript unit and integration tests (node:test)
python -m pytest tests/python     # Python tests
npx playwright install chromium   # once
npm run test:e2e                  # browser tests (the app, the project page, the marker sheets, accessibility)
```

The browser tests start a server on port 8123; set `ARAIL_PORT` to use another one (`ARAIL_PORT=8200 npm run test:e2e`).

Run the fixtures again after changing `tools/arail_tools/synthetic.py` or the example images. CI runs all three suites on every pull request.

Tracking changes must keep the accuracy thresholds in `tests/js/tracker.test.js`. If you improve the detector, please also report the effect on the lab photo and video (see `docs/architecture.md`).

## Code style

- **JavaScript**: modern ES modules, no framework, no build step, no runtime dependencies besides the vendored js-aruco2 (and dagre, which lays out the diagrams of the architecture page). 2-space indentation, double quotes, semicolons. Keep modules focused and document public functions with JSDoc. Everything in `web/arail/` must also run in Node.js (no DOM access outside `web/app/`) and stay deterministic (use `world.rng` or `createRng(seed)`, never `Math.random`).
- **Python**: formatted and linted with ruff: `cd tools && ruff format . ../tests/python && ruff check . ../tests/python`.
- **Units in names**: `_mm` for model millimetres, `_m` for prototype metres, `_s` for seconds, `_deg` for degrees.
- **User-facing text** in English, plain and specific ("Train arriving", "No markers in view"), sentence case. The English text is the key of its translations: add the German one to `web/app/lang/de.js` (the app; the builder's in `de-builder.js`) or to the file of its area in `web/arail/i18n/de/` (the framework), with the same placeholders (`"{n} min late": "{n} min Verspätung"`); names and what people typed get `translate: "no"`. See [Languages](docs/languages.md).
- **People get bird names**, never names of real people: both parts are birds of one language, shown as the initial and the family name ("S. Fink", "M. van Kraai", "W. Sokół"). Simulations make their people with a `Population` (`web/arail/core/people.js`), which does this; people written by hand (drivers in a layout, examples, the guides, tests) take their names from its `LANGUAGES` list. `tests/js/people.test.js` checks the layouts, the examples and the JSON in the guides.
- **Colours and type**: the app follows the corporate design of the Chair of Railway Operations. Use the tokens of `web/app/app.css` in the interface and `CD`, `OVERLAY`, `FONT` and `PALETTE` (`web/arail/core/colors.js`) on the canvas instead of new hard-coded colours; buildings stay greyscale. Text must keep a contrast of at least 4.5:1 in light and dark mode (the accessibility tests check it). The project page (`web/index.html`), How it works (`web/how/`) and the marker sheets (`web/markers/`) load `app.css` and use the same tokens; the first two share `web/assets/site.css`.

## Adding things

- **Object types, simulations, disruptions, vehicles**: see [docs/extending.md](docs/extending.md) (new building types extend `BuildingBase`). Generally useful ones can become built-ins (add them to `web/arail/objects/index.js` or `web/arail/sims/index.js`, one per line, document them in `docs/layout-format.md`, add tests); specialised ones fit well as example plugins in `web/plugins/`.
- **Missions and role games**: see [How to develop the game](docs/mission-design.md) for what every mission needs (a clear educational aim, decisions without a right answer, results that are not certain, roles that react, choices and numbers to decide, a part that is played, the layout's world in it) and [The game core](docs/game-core.md#writing-a-role-game) for the engine.
- **Control-system adapters**: see [docs/control-system-interface.md](docs/control-system-interface.md). Adapters for widely used systems are welcome; add a test with recorded data.
- **Layouts of your lab**: example layouts help others; please add a photo of the layout with its markers.

## Keeping the architecture page true

The [architecture page](web/architecture/) shows the whole software in UML: packages, the data flow, and for every model its classes, activities, settings, events and rules. It is drawn from `web/architecture/model.js` and `web/architecture/models/*.js`, and `tests/js/architecture.test.js` (part of `npm test`) checks that data against the code: files, packages and their imports, classes, attributes and operations with their parameters, the code named in activities, the events sent, the registered types and the settings of the simulations.

When you change the code, change the models in the same commit, and read the activity diagrams, rules and prose of what you changed (`docs/architecture.md` and the guide of that area): the test checks names, not meaning.

The **control loops** (mood, patience, goodwill, strain, learning) are drawn from the code on a hidden page, `web/loops/`, by `tools/regelkreis`. After changing how such a state changes, its thresholds or its constants, run `npm run loops` and commit `web/loops/` with the change. `tests/js/loops.test.js` fails until you do. A state to add, or a link the code makes only through another module or through time, goes into `tools/loops.config.json` (see `tools/regelkreis/docs/configuration.md`).

The same test runs the **audit** of the loops:

- **A new property updated like a state fails until the configuration names it.** That is a first-order lag, or a sum held within limits such as `x = Math.min(1, x + r * dt)`. Add it to `states`, or to `ignore` with the reason (`{ "state": "file:name", "why": "…" }`). If the name is one of the `states` (a helper's `mood` beside the real one), name the receiver: `file:name@receiver`. An ignore that leaves out nothing any more fails as well: remove it.
- **Every state must be in a loop or feed one.** It must lead, through a threshold, a decision, a read or a declared link, to something that comes back. A state that is open on purpose goes into `open` with the reason.

The diagrams of the guides in `docs/` are Mermaid, drawn in the chair's design by the `tud-uml` skill of [tud_cro_chaircd](https://github.com/joernmht/tud_cro_chaircd) (`skills/tud-uml`, its rules in `reference/rules.md`). Edit the source in `docs/diagrams/*.mmd`, or write a new ```` ```mermaid ```` block, and render again: `node <tud_cro_chaircd>/skills/tud-uml/scripts/render.mjs docs/<guide>.md --rewrite --prefix <guide>`.

## Working in parallel

Several people (and agents) work on ARail at the same time. A change merges without conflicts when it stays in its area:

- **Changelog**: a fragment in `changes/` per pull request, never `CHANGELOG.md` itself.
- **Registration**: object types in `web/arail/objects/index.js`, simulations in `web/arail/sims/index.js`, one per line; the terminal, operations, infrastructure, journeys and railway systems register their types in their own `index.js`.
- **Translations**: one file per area (`web/arail/i18n/de/*.js`; the app's `web/app/lang/de.js` and the builder's `de-builder.js`). A new area gets a file of its own, listed in `web/arail/i18n/de.js`.
- **The project page** (`web/index.html`) shows what ARail is, not what is new: a new function goes into the changelog and its guide, not onto the landing page. Its video explains ARail, so the page keeps little text; how ARail gets onto a lab's table and where it goes next are on How it works (`web/how/`). What its three groups brought is on its boards, one entry each in `web/references.json`.
- **Overview documents** (`README.md`, `docs/architecture.md`, `docs/getting-started.md`): change them where a change alters the overview, not to list every new function.
- **One topic per pull request**, and short-lived branches: merge `main` into a branch often, and split work that touches many areas.

## Pull requests

- One topic per pull request, with tests for new behaviour.
- Name the issues it finishes with `Closes #N`, one per issue, so GitHub closes them on merge; "Part of #N" for an issue it only advances.
- Update the documentation and the architecture page's models (`web/architecture/`).
- Do not edit `CHANGELOG.md`: add a changelog fragment, `changes/<topic>.<kind>.md` (see [changes/README.md](changes/README.md)). `node tools/changelog.mjs` merges the fragments at a release.
- Describe how you tested it, ideally including a photo or video of a real layout for tracking and rendering changes.
- By contributing, you agree that your contribution is licensed under the Apache License 2.0 of this project (section 5 of the [license](LICENSE)).

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Please be kind and constructive.
