# regelkreis

**Control loops from JavaScript code, as a block diagram.** regelkreis reads the source of a simulation or a game and finds its *Regelkreise*. It finds them by the syntax alone, without running anything:

- the quantities that accumulate (mood, patience, goodwill, strain, a learned value);
- how each one changes: rates over time, impulses at events, saturation, first-order lags;
- the thresholds that make something happen;
- the people asked to decide in between;
- the random draws that decide the rest.

It draws all of this as a block diagram in control-engineering notation, as a single self-contained HTML page that zooms and pans. Each loop is a group you open and close.

![The bus stop example, every group open: the operator's learned wait as a first-order lag, the passengers' mood as an integrator with saturation fed by rates and impulses, and the council's patience with two thresholds, the second of which phones the operator, whose answer goes back into the patience.](docs/images/example-open.png)

The same code always gives the same diagram, byte for byte. So the diagram can live in the repository next to the code: `regelkreis check` in CI fails when the code has moved on and the diagram has not. A pull request that changes a loop then shows it in the diff of `model.json`.

- [Why](#why)
- [Quick start](#quick-start)
- [What it finds](#what-it-finds), in short ([all patterns](docs/patterns.md))
- [The example](#the-example): a bus stop, from the code to the diagram
- [Keeping it current](#keeping-it-current): `check` in CI, or a workflow that rebuilds it
- [Is every mechanism in a loop?](#is-every-mechanism-in-a-loop): `audit`, so that new code cannot add one unseen
- [The page](#the-page)
- [Configuration](docs/configuration.md)
- [Limits](#limits): what it cannot see, and how to declare it
- [API](#api)

## Why

Simulations of people are full of feedback. A passenger's mood falls while they wait and jumps when they board. A dispatcher's goodwill falls with each late train, and below a mark they phone, and what you promise them changes it again. These loops decide how a model behaves: whether it settles, oscillates or runs away. But they are spread over dozens of functions as `x -= 0.15` and `if (x < 62)`. Nobody draws them, and a drawing made by hand is out of date with the next commit.

regelkreis makes the drawing from the code and keeps it true. It is meant for:

- people who build such models and want to see the structure they built;
- teachers who want to explain it;
- reviewers who want to see what a change does to a loop.

## Quick start

Requirements: Node.js 20 or newer.

```bash
git clone https://github.com/joernmht/regelkreis.git
cd regelkreis && npm install
node bin/regelkreis.js build -c examples/bus-stop/regelkreis.config.json
open examples/bus-stop/out/index.html        # or xdg-open, or double-click it
```

For your own code, write a `regelkreis.config.json`. At least say where the code is and which quantities are states:

```json
{
  "title": "My model: control loops",
  "root": ".",
  "include": ["src/**/*.js"],
  "states": ["mood", "patience-*", "goodwill"],
  "out": "docs/loops"
}
```

```bash
node path/to/regelkreis/bin/regelkreis.js build -c regelkreis.config.json   # writes docs/loops/index.html and model.json
node path/to/regelkreis/bin/regelkreis.js list  -c regelkreis.config.json   # what was found, as text
node path/to/regelkreis/bin/regelkreis.js check -c regelkreis.config.json   # exit 1 when the files are stale
node path/to/regelkreis/bin/regelkreis.js audit -c regelkreis.config.json   # exit 1 unless every state is in a loop or feeds one
```

Every option is in [docs/configuration.md](docs/configuration.md).

## What it finds

A **state** is a property whose name matches `states`: `p.mood`, `this.patience`, or a value behind a getter with a name, like `this.resources.get(`goodwill-${ru}`).value`. Every write to a state is classified:

| In the code | In the diagram |
|---|---|
| `x -= (0.002 + 0.005 * crowd) * dt` | a **rate** into the integrator: ẋ = −(0.002 + 0.005·crowd) |
| `x = Math.max(0, x - 0.15)` | an **impulse** Δ = −0.15 at an event, and the integrator's lower **limit** 0 |
| `x = Math.min(1, Math.max(0, x))` | the integrator's **saturation** [0, 1] |
| `x += a * (r - x)` | a **first-order lag**: Σ(r − x) → a → 1/(z − 1) → x, with x fed back |
| `_mood(who, by) { …value + by… }` | an **accumulator**: each call `_mood("ops", MOOD.late)` is an impulse, its value read from the constants (−12) |
| `if (x < M.call) this._call()` or `if (x >= M.call) return;` | a **two-point element** (threshold) leading to `_call` |
| `this.ask({ options: […], then })` in `_call` | a **person deciding**, with the options; the impulses in `then` close the loop |
| `rng.next() < ACCEPT[fair]`, `rng.chance(0.1)` | a **random** impulse or choice, with its probability `{true: 0.85, false: 0.25}[fair]` |
| a state read in another state's update | a **coupling** between the two loops |

Named constants are replaced by their values, even through `Object.freeze` and nested objects. A local name is followed to what it stands for. Each update keeps its condition, the `if`, `?:` and `&&` it sits in. [docs/patterns.md](docs/patterns.md) has every pattern with its rule and its limits.

## The example

[`examples/bus-stop/sim.js`](examples/bus-stop/sim.js) is a small simulation of about 150 lines that runs (`node examples/bus-stop/run.js`). Its three loops are found without any hint.

**The passengers' mood** falls while they wait, faster in a crowd:

```js
p.mood -= (MOOD.wait + MOOD.crowd * crowd + (p.waited > MOOD.long_wait_s ? MOOD.long : 0)) * dt;
p.mood = Math.min(1, Math.max(0, p.mood));
```

It becomes a rate `−(0.0005 + 0.00004 · crowd + (p.waited > 600 ? 0.001 : 0))` into an integrator 1/s with the limits [0, 1]. Its impulses come from `_arrive` (+0.1 on boarding, −0.15 when the bus is cancelled, both decided by `rng.chance(0.1)`) and from `_leftBehind` (−0.2).

**The operator learns** how long people wait, and the next bus comes the sooner, the longer that is:

```js
this.expected += LEARN * (p.waited - this.expected);
```

This is a first-order lag with gain 0.2 towards `p.waited`, sampled at each boarding.

**The council's patience** falls with complaints:

```js
if (unhappy > 3) this._patience(PATIENCE.complaint * Math.min(3, unhappy / 4));
```

Where `unhappy` counts the passengers with `mood < 0.3`, so the mood's threshold is linked to this impulse. `_check` holds two thresholds: below 40 the council acts (`_acts`), below 70 it phones (`_call`). `_call` asks the operator (`promise` or `explain`), and the answers go back into the patience as impulses: +15, or +10 / −5 decided by `rng.next() < ACCEPT[…]` with p = {true: 0.8, false: 0.3}. A promise also resets the expected wait (`expected := min(expected, 300)`).

One dependency is not a write of a state: the next bus comes at `t + clamp(1200 − 2·expected, 180, 900)`, which is the operator's controller. The configuration declares it as a block with two links, drawn dotted:

```json
"blocks": [{ "id": "bus", "kind": "fn", "label": "Bus arrives", "tf": "h = clamp(1200 − 2·expected, 180, 900)" }],
"links": [
  { "from": "examples/bus-stop/sim.js:expected", "to": "bus", "label": "headway" },
  { "from": "bus", "to": "examples/bus-stop/sim.js:mood", "label": "boarding, left behind" }
]
```

With every group closed, the three loops are three subsystems and the signals between them:

![The example with every group closed: three subsystems, the declared bus block, and the signals between them.](docs/images/example-closed.png)

## Keeping it current

The output is deterministic. The files are found in sorted order, every list is sorted, and there are no timestamps. Two ways to keep it current:

**Check in CI** (the diagram is committed, and a stale one fails the build):

```yaml
# .github/workflows/loops.yml
on: [push, pull_request]
jobs:
  loops:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/checkout@v4
        with: { repository: joernmht/regelkreis, path: .regelkreis }
      - run: cd .regelkreis && npm ci
      - run: node .regelkreis/bin/regelkreis.js check -c regelkreis.config.json
      - run: node .regelkreis/bin/regelkreis.js audit -c regelkreis.config.json
```

**Rebuild in CI** (the workflow commits the new diagram when the code changed it):

```yaml
      - run: node .regelkreis/bin/regelkreis.js build -c regelkreis.config.json
      - run: |
          git diff --quiet -- docs/loops || {
            git config user.name "regelkreis"; git config user.email "regelkreis@users.noreply.github.com"
            git add docs/loops && git commit -m "Control loops: rebuilt from the code" && git push; }
```

A project without access to this repository from its CI can vendor `src/`, `viewer/` and `bin/` (they need only `acorn`). It can also check from a Node test: `check(loadConfig(file)).stale` lists the files that are out of date.

## Is every mechanism in a loop?

`regelkreis audit` answers the question for a whole code base, and fails (exit 1) where the answer is no.

1. **Every state is in a loop, or feeds one.** The states, and the blocks declared in the configuration, are the nodes of a graph. Its edges are the links: a threshold that leads to an impulse, a decision whose answer goes back, a function that reads one state and moves another, a state in the update of another, and the links declared by hand. A state on a cycle is in a **closed loop**. One with a way to such a state **feeds a loop**. Any other is **open**: something changes it, but nothing it changes comes back. An open state fails, unless the configuration acknowledges it with the reason, for example `"open": { "src/sim.js:mood": "shown, not fed back" }`.
2. **Every mechanism is known.** A property that is updated like a state but is not among the `states` fails the audit. That means a first-order lag, or a sum (rate, impulse) held within limits. New code that adds a mechanism has to say what it is: a state of the diagram (then rule 1 applies to it), or `ignore`d with the reason, for example `{ "state": "src/sim.js:pos", "why": "kinematics" }`. Counters (`n++`) and sums without limits are not taken for mechanisms.
3. **The configuration is true.** These each fail too:
   - an acknowledgement of a state that is not open any more;
   - an `ignore` that leaves out nothing: no write of a state, and nothing that is updated like one (a name that is only set by now is stale too);
   - a declared link to an end that does not exist.

For the example:

```
$ node bin/regelkreis.js audit -c examples/bus-stop/regelkreis.config.json
closed loop   examples/bus-stop/sim.js:expected —(headway (declared))→ bus —(boarding, left behind (declared))→ examples/bus-stop/sim.js:mood —(< 0.3 in _report)→ examples/bus-stop/sim.js:patience —(< 70 → _call (a decision))→ examples/bus-stop/sim.js:expected
closed loop   examples/bus-stop/sim.js:mood —(< 0.3 in _report)→ examples/bus-stop/sim.js:patience —(< 70 → _call (a decision))→ examples/bus-stop/sim.js:expected —(headway (declared))→ bus —(boarding, left behind (declared))→ examples/bus-stop/sim.js:mood
closed loop   examples/bus-stop/sim.js:patience —(< 70 → _call (a decision))→ examples/bus-stop/sim.js:patience

Every state is in a loop or feeds one (or is acknowledged as open), and every mechanism is known.
```

The page shows the same: each state's group says whether it is in a closed loop, feeds one or is open, and its details give the way round the loop.

## The page

The page is one HTML file with everything inline. It opens from the disk, from any web server, or as an attachment.

- **Zoom and pan**: the mouse wheel, dragging, pinching on a touch screen, the buttons, or the keys + − 0 and the arrows. Far out, the formulas give way to the names.
- **Groups**: each folder, file and state is a group. A closed group is a subsystem block (double frame) with its inputs and outputs; open it with its **+**. The rates and the impulses of a state are groups too. Opening and closing keeps the group where it is on the screen.
- **Details**: click a block to see what it is in control terms, its equation, its condition, its probability, the accumulator it goes through, and a link to the line of code. Double-click to zoom to it.
- **Outline**: the groups as a tree, with a search.
- **Notation**: the symbols.
- **Links**: the address keeps which groups are open and what is selected (`#open=…&sel=…`).
- **Colours**: light and dark follow the system. A `theme` in the configuration sets the colours.

The notation follows DIN IEC 60050-351 and DIN 19226. Blocks show their step response or characteristic:

- **Σ**: a summing point; the signs stand at its inputs.
- **P**: a gain or a rate.
- **I**: an integrator, with limits a saturating one.
- **1/(z − 1)**: a discrete integrator.
- **δ**: an impulse at an event, dashed when a random draw decides it.
- **Two-point element**: a threshold.
- **Person**: a decision, drawn in orange.
- **Reading function**: display and scores.

Solid lines are continuous signals and dashed lines are events. Dotted lines are declared by hand. A dot is a branch point.

## Limits

regelkreis reads syntax. It does not run the code, and it does not follow values through the whole program:

- **States are chosen by name.** It does not guess which properties matter. A name used for two things in one file is one state; `ignore` leaves one out.
- **Reads count through the objects a state is written on.** `fx.mood` is not `p.mood` when nothing writes `fx.mood` in that file.
- **Calls are followed one step, by name:** an accumulator called from another file, a threshold that calls a function, a decision's handlers. A call that two accumulators could answer is left out with a note.
- **Dependencies through time or space are not writes**, for example a schedule computed from a state, or an object handed to another module. Declare them with `blocks` and `links`, so they are drawn dotted and marked as declared.

The point of the limits is that everything drawn solid is *in* the code, at the line the details link to.

## API

```js
import { analyse, diagram, generate, build, check, loadConfig } from "regelkreis";

const analysis = analyse([{ file: "sim.js", source }], { states: ["mood"] }); // states, decisions, links
const model = diagram(analysis, { title: "My loops" });                        // the block diagram
const { json, html, audit } = generate(loadConfig("regelkreis.config.json")); // the files, in memory, and the audit
// audit.states: [{ id, status: "loop" | "feeds" | "open", text }], audit.problems: what fails
```

`viewer/layout.js` lays the model out without a DOM: nested grids and orthogonal lines routed around the blocks (A* with costs for bends and for crossing other signals). It also runs in Node; the tests use it.

## Development

```bash
npm test                 # the patterns, determinism, the example up to date, the layout
npm run example          # rebuild the example after changing the code or the viewer
```

## License

Apache License 2.0. Depends on [acorn](https://github.com/acornjs/acorn) (MIT).
