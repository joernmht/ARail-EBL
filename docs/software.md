# Software inside the world

A railway runs on software as much as on track. In ARail this showed only as its effects: a signal
cleared, a display showed a time. This guide describes the railway's software as part of the
simulation (`web/arail/software/`): systems that can be looked at and can fail, a place where a
system's program can be exchanged, and ARail as a test bed that runs such a program against the
simulated railway.

- [In short](#in-short)
- [A landscape](#a-landscape): systems, interfaces, conditions
- [The systems of Bf Neustadt](#the-systems-of-bf-neustadt)
- [Faults](#faults)
- [Slots](#slots): where a program can be exchanged, and the interface `arail-slot/1`
- [The two programs for route setting](#the-two-programs-for-route-setting)
- [The test bed](#the-test-bed): a program against the simulated mornings
- [Writing a program for the slot](#writing-a-program-for-the-slot): outside the browser, or as a module
- [Open source programs that could be tried](#open-source-programs-that-could-be-tried)
- [The mission](#the-mission): *On trial*
- [What is left out, and what comes next](#what-is-left-out-and-what-comes-next)

The issues behind it: #297 (the railway's IT landscape as simulated systems), #298 (ARail as a
test bed for software), #299 (software failure and the people at the screens).

## In short

- **A system is a thing of the world.** It has an owner, a purpose, the data it keeps, the roles at
  its screens, a place where it runs, and a condition: running, slow, stale or down.
- **Systems talk through interfaces.** What one knows reaches the next as a message that takes its
  time. A late train is also a chain of messages, and each link can fail.
- **A slot is where a program can be exchanged.** ARail's own program fills it and stays the
  reference. Another program that speaks the slot's interface can take its place: a module of the
  page, or a program outside the browser.
- **What fills a slot reaches the railway only through it.** Its answers are checked, its errors
  and silences are counted, and the interlocking of the simulation still checks every route.
- **A program with a screen of its own gets a railway to talk to.** It commands points and
  signals and is told which sections are occupied, by a protocol it speaks already or by ARail's
  API. It runs beside ARail: it is not imported, and not imitated.
- **A test run is reproducible.** The same seed gives the same morning, however long a program
  takes to answer.
- **It is a model for teaching.** Six systems stand for a railway's IT, three faults for all that
  can go wrong with it. Names are generic terms, not products, and a fault is what it looks like
  and how it is recovered from, never how a system is attacked.

Everything here runs without the world and without the DOM, in Node and in the browser.

## A landscape

```js
import { Landscape } from "../web/arail/software/index.js";

const it = new Landscape({
  systems: [
    { id: "describer", name: "Train describer", owner: "infrastructure-manager", purpose: "Knows which train is in which section." },
    { id: "display", name: "Platform display", owner: "passenger-undertaking", purpose: "Tells the passengers when their train comes." },
  ],
  interfaces: [{ id: "numbers", from: "describer", to: "display", carries: "train-numbers", mode: "state", latency_s: 4 }],
  seed: 1,
});
it.on("display", (message) => console.log(it.t, message.payload));
it.send("describer", "train-numbers", { "RB 31": "G2" });
it.step(4);                    // 4 { "RB 31": "G2" }
it.fail("describer", "stale"); // it goes on sending what it knew
it.restart("describer", 90);   // down for 90 s, then as new
```

| Part | What it is |
| --- | --- |
| System (`SoftwareSystem`) | `id`, `name` (and `name_de`), `owner` (a party of the game's flows), `purpose`, `data`, `users` (roles of the [catalogue](roles.md)), `runs_at`, `version`, `vital` (a safety system: it checks what it is told), `slot` (the slot it offers) |
| Interface | `from`, `to`, `carries` (the kind of message), `mode` (`event`: messages queue; `state`: only the latest is on its way), `latency_s`, `jitter_s` (drawn by the seed) |
| Message | Goes onto every interface from its sender that carries its kind, and arrives after the interface's latency |
| Condition | `running`; `slow` (what it sends takes so many times longer); `stale` (it sends what it sent last while it still followed: wrong data, not no data); `down` (it hears nothing and says nothing; what is sent to it is lost) |

`fail(id, condition, {until, factor})` starts a condition, `restore(id)` ends it, `restart(id,
seconds)` takes the system down for a while, after which it knows nothing of before. `state()`
gives the systems, the interfaces with their counts (sent, delivered, lost, late, on the way) and
the last messages, as plain data for a page. `validateLandscape(spec)` names what is wrong with a
description.

## The systems of Bf Neustadt

The signal box of Bf Neustadt and what it talks to (`neustadt.js`):

| System | German term | What it does | Used by |
| --- | --- | --- | --- |
| Interlocking | Stellwerk (ESTW) | Sets and locks routes, moves the points, clears the signals, and refuses whatever is not safe | the signaller |
| Train describer | Zugnummernmeldeanlage | Knows which train is in which section: it steps each train number on as the sections report occupied | the signaller, the dispatcher |
| Timetable system | Fahrplansystem | Holds the day's timetable, and releases a route request for each train before it is expected | the timetable planner, the dispatcher |
| Route setting | Zuglenkung | Asks the interlocking for the routes of the trains: which route, for which train, when. **A slot** | the signaller |
| Dispatching system | Dispositionssystem | Shows the dispatcher where the trains are and how late, and passes the forecast on | the dispatcher |
| Passenger information | Reisendeninformation | Tells the passengers on the displays and in the app when their train comes and where | the passengers, the station's staff |

How a route comes to be set, every two seconds:

1. The interlocking says which sections are occupied (to the train describer, 0.5 s) and which
   routes stand (to the route setting, 0.5 s).
2. The train describer steps the train numbers on and tells the panel, the route setting, the
   timetable system and the dispatching system (0.5 to 2 s).
3. The timetable system releases the requests: for every train its next leg, from so many seconds
   before it is expected (the **lead**). It knows where the trains are from the describer, and how
   late from the forecast, not from the train.
4. The program in the route-setting slot is asked with what the route setting knows, and answers
   with commands.
5. A command reaches the interlocking after 1 to 1.5 s. The interlocking sets the route, or
   refuses, and says so with the next state of the routes.

So the program never sees the railway. It sees what it is told, a few seconds old.

## Faults

| Fault | System | What happens | What it looks like from the desk |
| --- | --- | --- | --- |
| `numbers-stale` | Train describer | It goes on telling the positions it had when it stopped following | The train numbers on the panel stop stepping on: sections go red without a number, and a number stands where no train is. The system looks as if it ran |
| `program-slow` | Route setting | Its commands take 70 times longer | Routes come half a minute after the train needs them, and commands pile up; one that arrives after its train has passed sets a route for nobody |
| `program-down` | Route setting | It is silent | No route is asked for any more |

None of them ends by itself: somebody must see it. A restart takes 45 to 150 s, drawn by the seed,
and how long shows only when it is asked for. With stale numbers a program asks again for the
route of a train that has long passed, because nobody told it that the train has passed: a route
that stands for no train, until somebody cancels it or the next train runs on it.

## Slots

A slot belongs to one system and has an interface: what its program is told, and what it may
answer. `SLOTS` (`slots.js`) has one so far, `route-setting`.

The interface `arail-slot/1` is three messages of plain JSON.

**`hello`**, once: what does not change.

```json
{"format": "arail-slot/1", "slot": "route-setting", "station": "Bf Neustadt",
 "blocks": [{"id": "aw", "kind": "line", "name": "from Bergheim"}, {"id": "g1", "kind": "track", "name": "G1"}],
 "routes": [{"id": "A-G1", "signal": "A", "from": "aw", "to": "g1", "sections": ["w1", "g1"], "points": {"W1": "+"}}],
 "points": [{"id": "W1", "section": "w1"}], "signals": [{"id": "A", "block": "aw", "kind": "entry"}],
 "timetable": [{"train": "GZ 47", "kind": "GZ", "dir": 1, "from": "aw", "to": "be", "via": "g3", "stops": false, "enter": 230, "due": 580, "yields": true}],
 "settings": {"lead_s": 60}}
```

`settings` is what the program was started with. `lead_s` is the lead at that moment: in the
mission the signaller decides it a little later, and the program is not told again. What counts
is in every request, which is released with the lead that applies (`released`, `expected`).

A station is **blocks** (where a train can stand: a platform track, a stretch of open line) and
**routes**, each from one block into the next over its sections (the points between, and the
block it leads into). Bf Neustadt has seven blocks and ten routes. Times are seconds of the shift.

**`observe`**, with every cycle: what the route setting knows now. The answer is `{"commands": [...]}`.

```json
{"t": 246,
 "trains": [{"id": "RB 32", "at": "g3", "standing": false, "gone": false}, {"id": "GZ 47", "at": "aw", "standing": false, "gone": false}, {"id": "IC 2045", "at": null, "standing": false, "gone": false}],
 "requests": [{"id": "GZ 47/thru", "from": "aw", "to": ["be"], "via": "g3", "released": 170, "train": "GZ 47", "expected": 230, "ahead": []},
              {"id": "RB 32/out", "from": "g3", "to": ["bw"], "via": null, "released": 190, "train": "RB 32", "expected": 60, "ahead": []}],
 "routes": [{"id": "P3-B", "from": "g3", "state": "locked", "train": "RB 32", "passed": true}],
 "occupied": ["g3", "w3", "aw"], "locked": ["g3", "w3", "w2", "bw"], "closed": [], "refused": []}
```

| Field | Meaning |
| --- | --- |
| `trains[]` | Every train of the morning as the train describer has it: `at` (its block; null while it is not on the panel yet), `standing` (it has stopped at its platform), `gone` |
| `requests[]` | The requests released and not done, in the order they were released: `from` a block `to` one of several, `via` (the planned track of a train that passes through: a hint), `released` and `expected` (s), `ahead` (the trains it need not let go first any more) |
| `routes[]` | The routes that stand: `from` (the block they leave), `state` (`setting`, `locked`), `train` (the train that runs on it), `passed` (that train has passed its signal: the next route from that signal can be asked for) |
| `occupied`, `locked` | The sections with a train on them, and the sections locked by a route |
| `closed` | The tracks closed by the signaller |
| `refused[]` | What the interlocking refused since the last time: `route`, `reason`, and `cancel: true` where it was asked to take the route back |

The commands: `{"set": "A-G3", "request": "GZ 47/thru"}` asks for a route (the request says which
train it is meant for), `{"cancel": "A-G3"}` takes back a route the program asked for itself that
no train is on or coming to (not one of the program that was in the slot before it). A route the signaller set at the panel is the signaller's: asked to
take it back, the interlocking refuses, and says so in `refused`. A route taken back is in the log
and counted (`withdrawn` in the morning's account), apart from the routes the signaller cancelled.
ARail's two programs never take a route back.

**`bye`**: the run is over.

A stopping train has two requests, one after the other: `…/in` (to its planned track) and `…/out`
(released 20 s before its time). A train that passes through has one, `…/thru`, from the line it
comes on to the line it leaves by. A route from an entry signal is taken by whichever train
reaches the signal first: ask for it only for the train that is in that block, or, with nobody in
it, for the one expected first.

What a slot does with an answer (`Slot`, `checkReply`):

- A command the slot does not know, or a route the station does not have, is dropped and counted.
- More than twelve commands in one answer are cut: a program that floods is not obeyed.
- A program that throws, answers no JSON, answers too late or has ended is counted and treated as
  silent for that cycle. The morning goes on. A start that fails is counted too.
- The interlocking checks every route. A program can make trains late. It cannot make them
  collide.
- Switched off at the desk, the program is not asked and not obeyed: a command it sent a moment
  before is not taken, and an answer that comes later is dropped.

## The two programs for route setting

Both are told the same and answer the same (`route-setting.js`).

**By the timetable** (`timetable`) is ARail's own and the reference. The next train at each entry
signal gets its route into its planned track. A train that stops gets its way out once it stands.
A freight train lets the trains planned before it go first. It knows the timetable and nothing
else: a train that comes late is waited for, however late.

**First come, first served** (`first-come`) is a port of the dispatching rules of
[tc49](https://github.com/rails49/control) (MIT licence, © 2026 Bernhard Boser), a dispatcher for
model railroads. What is ported:

- Requests are served in the order they arrive.
- A route is chosen among the candidates to where the train must get to (`candidates`): the fewest
  moves first, then the least congested, then by name; at most `k` of them (3).
- A move is granted when what it needs is free **and** the state after it is safe by a banker's
  check over the trains' remaining routes (`safe`): some order must let every train finish its
  route with the others frozen where they stand. So no order of arrival ends in a deadlock.
- One more move is asked for ahead, so that a train with a free way runs through
  (tc49's `Incremental` strategy). `{"locking": "full-route"}` in the settings is its baseline
  instead: the whole route at the launch, or nothing.

What is ARail's in it: a station of blocks and routes instead of blocks, transits and sensors; the
open line a train leaves by as a block on which nobody parks; a request for a train that is still
to come (tc49 moves only trains that are placed). It is the rules, written again in JavaScript,
**not that program**: the program itself can fill the slot from outside.

What makes the two differ is what each knows. On a morning with the intercity a little late, by
the timetable the freight train waits in G3 for it, and the track is taken when the next train is
due; first come, first served lets the freight train on at once, by the freest track, and if the
intercity is close behind it crawls after it to the next loop. On 40 seeded mornings in the test
bed (nobody at the desk, no fault: `node tools/testbed.mjs --seeds 1-40`), by the delay added,
first come was better on 25 and worse on 12. Neither knows of a connection.

## The test bed

```sh
node tools/testbed.mjs                                   # ARail's two programs on 20 mornings
node tools/testbed.mjs --external "python3 examples/testbed/tiny_dispatcher.py" --name "Tiny dispatcher" --seeds 1-20
node tools/testbed.mjs --programs first-come --settings '{"locking":"full-route"}' --report run.md --json run.json
node tools/testbed.mjs --external "python3 my.py" --seeds 7 --trace        # one morning: every line told and answered
```

| Option | Meaning |
| --- | --- |
| `--programs a,b` | ARail's programs to run (`timetable`, `first-come`); the first is the reference |
| `--external "CMD"` | A program outside: started once per morning, told one line of JSON at a time on its standard input, answering each with one line on its standard output. The command is split at blanks; quotes keep words together (`--config="my file.json"`). It is not given to a shell: no variables, pipes or patterns |
| `--name TEXT` | What the external program is called in the report |
| `--seeds 1-20` | The mornings: a range, a list (`3,5,8`) or one |
| `--level` | `training`, `normal` (default) or `hard`: which trains come late, and how far the forecasts may be off |
| `--lead S` | How early a route is released (default 60 s) |
| `--settings JSON` | Given to the program in `hello` |
| `--faults` | The level's software fault happens too, and the computer's signaller restarts the system and sets the routes by hand meanwhile. Without it nobody is at the desk and no system fails |
| `--timeout MS` | How long an external program may take to answer (default 2000). One that answers none of 20 lines in a row is ended, and counted as silent from then on |
| `--report FILE`, `--json FILE` | The comparison as Markdown; every morning's numbers |
| `--trace`, `--quiet` | Every line told and answered; nothing but the files |

A report (the tiny dispatcher of the examples against ARail's reference, 20 mornings):

| | By the timetable | Tiny dispatcher |
| --- | ---: | ---: |
| Trains through, mean | 9 | 9 |
| Delay added (min), mean | 3.78 | 3.35 |
| Connections kept, mean | 1 | 1 |
| Commands the interlocking refused, mean | 0 | 0 |
| Errors and silences of the program, mean | 0 | 0 |
| Time to answer (ms), mean | 0 | 0.14 |
| Mornings with a train that did not get through | 0 | 0 |

> By the delay added, Tiny dispatcher was better than By the timetable on 12 mornings, worse on 5,
> and within a quarter of a minute on 3.

What is measured (`METRICS` in `testbed.js`): trains through, the minutes added to the trains in
the station and behind slower trains beyond it, connections kept, trains at another platform than
planned, routes the program set, commands the interlocking refused, routes that were taken by
another train than they were meant for or stood too early, the program's errors and silences, and
its time to answer. The time to answer is measured on the computer's clock and is no part of the
simulation: the simulation waits for the answer, and the commands go out at the time of the cycle
that asked. A program outside with the rules of one in the page plays the same morning, to the
second.

From code, the same:

```js
import { RouteSettingGame } from "../web/arail/game/route-setting.js";
import { compare, report } from "../web/arail/software/index.js";

const world = (program) => (seed) => new RouteSettingGame({ seed, program, people: false, fault: false });
const result = await compare({ programs: ["timetable", "first-come"].map((id) => ({ id, world: world(id) })), seeds: [1, 2, 3] });
console.log(report(result));
```

## Writing a program for the slot

**Outside the browser**, in any language: read a line, write a line.
[`examples/testbed/tiny_dispatcher.py`](../examples/testbed/tiny_dispatcher.py) is the smallest
program that gets every train through, in 70 lines of Python with nothing but the standard
library: every released request in its order, and for each train the next free route towards
where it must get to.

```python
for line in sys.stdin:
    msg = json.loads(line)
    if msg["type"] == "hello":
        hello, reply = msg, {"ready": True}
    elif msg["type"] == "observe":
        reply = {"commands": decide(hello, msg)}
    else:  # bye
        break
    reply["n"] = msg["n"]
    sys.stdout.write(json.dumps(reply) + "\n")
    sys.stdout.flush()
```

Every message has a `type` (`hello`, `observe`, `bye`) besides the fields above, and every `hello`
and `observe` a number `n`. Answer each with exactly one line, say its `n` back, and flush it. What
you write to standard error is shown with `--trace`.

With its `n`, an answer is the answer to that line whatever came between: one that comes after its
time is dropped, and a line you leave unanswered costs that cycle and no more. Without it, answers
are paired with the lines by their order. A program that then leaves one line out (an exception
caught, a `continue`) has every later answer taken for the line before and dropped. A program that
answers none of 20 lines in a row in time is ended, so that a morning is not spent waiting for it:
the report counts its silences, and `--trace` shows what was told and what came back.

**As a module**, in JavaScript, for the test bed and for the game in the browser:

```js
import { registerFiller } from "../web/arail/software/index.js";

registerFiller("route-setting", "mine", () => {
  let hello = null;
  return {
    id: "mine", title: "My program",
    start(h) { hello = h; },
    decide(observation) { return { commands: [] }; },
  };
});
// new RouteSettingGame({ seed: 1, program: "mine" })
```

`decide` may return a promise: the game then waits for the answer between its steps.

## A program with a screen of its own

A control program with its own window does not wait to be asked. It has a track diagram with
points and signals to click, perhaps routes and a timetable of its own, and it expects a railway
to talk to. ARail can be that railway. The program is not imported and not imitated: it runs
beside ARail and is connected by a protocol it speaks already, or by ARail's API.

**The field** (`field.js`). `fieldPlan` gives every point, signal and section of the station an
address (`node tools/fieldbus.mjs --plan` prints them as a table to build the program's panel
from). For Bf Neustadt: the points W1, W2, W3, W6, W5, W4 at the addresses 1 to 6, the signals A,
N1, N2, N3, F, P2, P3 at 11 to 17, and thirteen feedback pins, 1 to 7 for the blocks (from
Bergheim, to Bergheim, G1, G2, G3, from Talsee, to Talsee) and 8 to 13 for the sections of the
points. State 1 is a point straight and a signal at clear, 0 a point diverging and a signal at stop.

`FieldStation` is what fills the route-setting slot in the program's place:

- The points lie as they were last commanded. They start straight.
- A signal commanded to clear asks the interlocking for the route from that signal that the
  points lie for, once, for the train before the signal (else the one the timetable released
  first from there). The interlocking checks it as it checks every program's.
- A signal commanded to stop takes that route back, if no train is on it.
- A point under a route that stands, or under a train, is locked: its command is refused.
- A command for a locomotive is counted, not obeyed. The trains of the station run by its signals.
- With every cycle the program is told which sections became occupied or free, and what was
  refused.

Because the field is a program in the slot like any other, everything of the slot holds for it:
its commands travel to the interlocking and take their time, a route setting that is slow or down
makes the program's clicks late or lost, and switched off at the desk it is not obeyed.

**Two ways in** (`tools/fieldbus.mjs`):

```sh
node tools/fieldbus.mjs --plan                    # the addresses
node tools/fieldbus.mjs --seed 3                  # a morning at the speed of a clock, served on both ports
node tools/fieldbus.mjs --relay                   # no morning here: the station is a mission's, in a page
```

1. **As a DCC-EX command station**, on TCP port 2560. Read: `<a address state>` and
   `<T address state>` (a point or a signal), `<1>` and `<0>` (power), `<t …>` (a locomotive:
   counted), `<s>` (what are you). Written: `<Q pin>` (a section is occupied), `<q pin>` (free),
   `<p1>`, and to `<s>` a line that names ARail.
2. **As an API**, `arail-field/1`, JSON over HTTP on port 2561:

| | |
| --- | --- |
| `GET /plan` | The addresses: `points`, `signals`, `feedback`, `routes` |
| `GET /state` | The points and signals as commanded, the sections occupied, the trains and routes of the morning, the last events |
| `GET /events` | A stream (server-sent events): `feedback` (`pin`, `section`, `occupied`), `point`, `signal`, `refused` (`reason`), `ignored` |
| `POST /command` | `{"point": "W1", "position": "-"}`, `{"signal": "A", "aspect": "clear"}`, or `{"accessory": 11, "state": 1}` |

Both listen on this computer only (`--host` opens them; anybody who reaches them can set the
station's routes).

**In a mission.** A page cannot open such ports, so the tool can be a relay (`--relay`): the
station stays in the page with the game, and joins the relay (`FieldLink`). A mission says so in
its role: `"options": {"field": {"url": "http://localhost:2561", "title": "RailControl"}}`. The
game then puts the field into the slot, asks nobody which of ARail's programs shall run, and names
the program in its account. A relay that is not there costs nothing but the program: no route is
set by it, and the signaller sets them by hand. No listed mission does this yet.

**RailControl** is the program this was built against, by reading its source (GPL-3.0, commit
`5350879`, 25 November 2026): its DCC-EX control sends one click as `<a n s><T n s><Z n s>` and
understands `<Q pin>` and `<q pin>`. **It has not been run against ARail**: the session this was
written in was not allowed to build or start it. The tests send what it sends, byte for byte, and
a morning operated that way gets every train through. To try it: start `node tools/fieldbus.mjs`,
start RailControl, add a control of the type "DCC-EX TCP" with the address `127.0.0.1`, and build
the panel with the addresses of `--plan`. These steps are from its source and its menus, not from
a run: tell us what does not fit.

What is not there: the program is not told when a signal falls back to stop behind a train (a
command station does not report an accessory; the station takes the next clear all the same); a
program that wants to drive the locomotives itself has nothing to drive; and a morning with a
program outside cannot be saved and played again from its record.

## Open source programs that could be tried

Looked at on 29 November 2026. "Fit" is what it would take to put it into the route-setting slot.
A licence is given where its file was read; check the others before you use them.

| Program | Licence | What it is | Fit |
| --- | --- | --- | --- |
| [tc49](https://github.com/rails49/control) (`rails49/control`) | MIT | A dispatcher for model railroads in Python: admits requests, chooses routes, grants moves deadlock-free; with a simulator and a benchmark of its own. Its author calls it alpha and "published to share the design, not to be installed" | **Its rules are ported** (the program `first-come`). The program itself has not been run against ARail yet. It is driven by events on a bus (requests in; locks, moves and aspects out) and never reads a clock, so an adapter between `arail-slot/1` and its in-process bus is the way in: Bf Neustadt as one of its drawings, the released requests as its requests, the describer's positions as its sensor readings, its granted moves as `set` commands |
| [DISPLIB](https://displib.github.io) | not checked | A library of train dispatching problems with a file format of its own and a verifier in Python, from SINTEF | A benchmark format, not a program for a slot: a morning could be exported as a DISPLIB problem and a solution played back. The licence of the instances and of the reference solver has to be checked first |
| [OSRD](https://github.com/OpenRailAssociation/osrd) | not checked | Infrastructure design, capacity analysis, timetabling and simulation | Too large for a slot, and a planning tool, not a dispatcher |
| [Flatland](https://github.com/flatland-association/flatland-rl) with its [baselines](https://github.com/flatland-association/flatland-baselines) | MIT | A grid world for train rescheduling with a deadlock-avoidance policy as a baseline; on PyPI | A world of its own with many dependencies: the station would have to be rebuilt as a grid, and its policy asked train by train |
| [PyTrainSim](https://github.com/e11824496/PyTrainSim) | MIT | A discrete-event simulation of train runs and delay propagation | A simulator, not a dispatcher: nothing to put into the slot |
| [RailControl](https://github.com/teddych/railcontrol) | GPL-3.0 | A control program for model railways with a screen of its own in the browser: a track diagram, switches, signals, routes and feedbacks, and trains run automatically between blocks | **ARail speaks what it speaks** (see [A program with a screen of its own](#a-program-with-a-screen-of-its-own)): its "DCC-EX TCP" control connects to `tools/fieldbus.mjs`. Its source was read for what it sends and understands; the program itself has not been run against ARail yet |

Before a program goes into the repository or its tests: its licence into
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md), and a program that is only run, not included,
stays outside (`--external`), pinned to a commit.

## The mission

[*On trial*](../web/game/missions/on-trial.json) (`game/play/?mission=on-trial`) is the morning of
the signaller in an electronic interlocking with route setting on trial, played on the lab's
table. The game (`web/arail/game/route-setting.js`) is a signaller's game with this landscape in
it. The player decides how early a route is released and which of the two programs runs, takes
trains out of the program, cancels routes that stand for no train, and has a system restarted
when one of the three faults comes. The panel shows what the software believes; the table shows
the trains. See [Games](games.md#the-signaller-with-a-program-on-trial) and
[How to develop the game](mission-design.md#a-fifth-example-on-trial).

## What is left out, and what comes next

- **One slot.** The dispatching system and the passenger information are systems, and nothing can
  be put into them yet. What the display shows is not drawn, and the passengers do not go to the
  wrong platform for it (#299: "Same data, two screens").
- **Faults are the mission's, not the world's.** They are not disruption types of
  [Disruptions and scenarios](disruptions-and-scenarios.md) yet, so a scenario cannot start one.
  Updates, incompatible versions and a model of how a screen's design makes its user slow or wrong
  (#299) are not there.
- **The landscape lives in a game.** The app's world sends an arrival straight to the display; it
  has no systems between (#297).
- **A program outside reaches a page only through the field.** A program with a screen of its
  own is joined to a mission by the relay; a program for `arail-slot/1` (asked every cycle)
  reaches the test bed only, not the page. No listed mission has a program outside yet, and
  RailControl itself has not been run against ARail.
- **Standard formats.** `arail-slot/1` is ARail's own. railML, SIRI and GTFS-Realtime at the slots
  (#298) are open.
