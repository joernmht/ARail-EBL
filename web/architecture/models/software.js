/**
 * Models of the architecture page: software inside the world (web/arail/software). The railway's
 * IT landscape as simulated systems, the slots where a system's logic can be exchanged, the
 * programs for the route-setting slot, and the test bed.
 * @module architecture/models/software
 */

export const SOFTWARE = [
  {
    id: "software-landscape", group: "software", title: "The IT landscape: systems, interfaces, conditions",
    summary: "The railway's software as part of the world: each system a thing with an owner, a purpose, its data, its users and a condition; interfaces between them; messages that take their time and can be lost, late or stale.",
    description: "A landscape is systems joined by interfaces. A system sends a message of a kind; it goes onto every interface from that system that carries the kind and arrives after the interface's latency (an event queues; of a state only the latest is on its way). A system has a condition: running, slow (what it sends takes so many times longer), stale (it goes on sending what it sent last while it still followed: wrong data instead of no data) or down (it hears nothing and says nothing; what is sent to it is lost). A condition stays until it is restored, until its time is over, or until a restart, after which the system is down for a while and comes up knowing nothing of before. The landscape of Bf Neustadt's signal box is six systems: the interlocking (vital: it checks what it is asked for), the train describer, the timetable system, the route setting (a slot), the dispatching system and the passenger information. The model is abstract and made for teaching: generic terms, no vendor's product, faults as what they look like and how they are recovered from.",
    files: ["web/arail/software/landscape.js", "web/arail/software/neustadt.js", "web/arail/software/index.js"],
    classes: [{
      name: "SoftwareSystem", file: "web/arail/software/landscape.js", kind: "class", role: "A software system of the landscape, with its condition.",
      attributes: ["id: string", "name: string — what people at the screens call it", "name_de: string — the German term", "owner: string — the party it belongs to", "purpose: string — one sentence", "data: string[] — what it keeps", "users: string[] — the roles at its screens (ids of the role catalogue)", "runs_at: string — where it runs", "version: string", "vital: boolean — a safety system: it checks what it is told", "slot: string — the slot it offers, or null", "condition: string — running, slow, stale or down", "since: number — since when (s)", "until: number — when the condition ends by itself (s), or null", "factor: number — how many times longer a slow system's messages take", "last: Map — the last message of each kind it sent while it followed", "restarts: number", "out_s: number — how long it has not been running in all", "up: boolean — whether it hears and says anything (getter)"],
    }, {
      name: "Landscape", file: "web/arail/software/landscape.js", kind: "class", role: "The systems of a railway with the interfaces between them, and the messages on their way.",
      attributes: ["seed: number", "systems: Map — id → SoftwareSystem", "interfaces: object[] — from, to, what it carries, event or state, latency and jitter (s), and its counts: sent, delivered, lost, late", "t: number — the landscape's time (s)", "queue: object[] — the messages on their way", "trail: object[] — the last messages delivered or lost, for a page", "history: object[] — what happened to the systems, in order", "troubled: SoftwareSystem[] — the systems that are not running (getter)"],
      operations: ["system(id)", "from(id, kind) — the interfaces that leave a system", "on(id, fn) — what a system does with a message that arrives", "send(from, kind, payload) — onto every interface from that system that carries the kind; a stale system sends what it sent last, a slow one's messages take longer, one that is down sends nothing", "step(t) — conditions that end by themselves end; what is due arrives, in the order it was sent; a message to a system that is down is lost", "fail(id, condition, options) — slow, stale or down, until restored, restarted or its time is over", "restore(id, cause)", "restart(id, duration_s) — down for a while, then as new, knowing nothing of before", "state() — plain data for a page", "_set(sys, condition, cause, options)"],
    }, {
      name: "landscape", file: "web/arail/software/landscape.js", kind: "module", role: "The conditions, and the check of a landscape's description.",
      attributes: ["CONDITIONS — running, slow, stale, down", "SLOW_FACTOR — 12: how much longer a slow system's messages take, unless a fault says otherwise", "TRAIL — 60: the last messages kept for a page"],
      operations: ["validateLandscape(spec) — ids used twice, interfaces to nowhere, a system nothing leads to or from"],
    }, {
      name: "neustadt", file: "web/arail/software/neustadt.js", kind: "module", role: "The landscape of Bf Neustadt's signal box, and the faults a morning can bring.",
      attributes: ["CYCLE_S — 2: how often the systems talk to each other", "NEUSTADT_SYSTEMS — interlocking, describer, timetable, route-setting, dispatching, passenger-information", "NEUSTADT_INTERFACES — vacancy, numbers-panel, numbers, numbers-timetable, numbers-dispatching, requests, commands, route-state, forecast", "FAULTS — numbers-stale (the describer, 60 to 150 s to restart), program-slow (the route setting, 70 times slower, 45 to 120 s), program-down (the route setting, 45 to 120 s)"],
      operations: ["neustadtLandscape(seed)"],
    }],
    relations: [
      { from: "Landscape", to: "SoftwareSystem", kind: "composes", label: "systems" },
    ],
    activities: [{
      id: "message", name: "A message from one system to the next (Landscape.send, Landscape.step)",
      nodes: [
        ["s", "start"],
        ["a1", "action", "A system sends a message of a kind", "Landscape.send", "system"],
        ["d1", "decision", "The sender's condition"],
        ["f1", "flowfinal"],
        ["a2", "action", "Stale: what it sent last while it still followed goes out instead", "Landscape.send", "system"],
        ["a3", "action", "Slow: the way takes so many times longer", "Landscape.send", "system"],
        ["m1", "merge"],
        ["a4", "action", "Onto every interface that carries the kind; of a state only the latest is on its way", "Landscape.send", "landscape"],
        ["a5", "action", "The time goes on: what is due arrives, in the order it was sent", "Landscape.step", "landscape"],
        ["d2", "decision", "Is the receiver up?"],
        ["a6", "action", "Delivered: the receiver does with it what it does", "Landscape.on", "system"],
        ["f2", "flowfinal"],
        ["e", "end"],
      ],
      edges: [["s", "a1"], ["a1", "d1"], ["d1", "f1", "down: nothing is sent"], ["d1", "a2", "stale"], ["d1", "a3", "slow"], ["d1", "m1", "running"], ["a2", "m1"], ["a3", "m1"], ["m1", "a4"], ["a4", "a5"], ["a5", "d2"], ["d2", "a6", "yes"], ["d2", "f2", "no: lost, and counted"], ["a6", "e"]],
    }],
    rules: [
      "A message is on its way for its interface's latency, plus a jitter drawn by the seed where the interface has one. The same seed, the same sends and the same faults at the same times give the same deliveries.",
      "A message is late when it took more than twice its interface's latency and jitter; lost when its receiver was down when it arrived. Both are counted on the interface.",
      "A stale system looks as if it ran: it sends at its usual rhythm. What it sends is the last message of that kind from before it stopped following.",
      "A restart forgets what a stale system would go on sending, and what a system that is down had still to say is gone with it.",
      "Bf Neustadt: the interlocking tells the train describer which sections are occupied (0.5 s); the describer tells the panel, the route setting, the timetable system and the dispatching system the train numbers (0.5 to 2 s); the timetable system tells the route setting the requests released (1 s); the route setting's commands reach the interlocking after 1 to 1.5 s, and the state of the routes comes back in 0.5 s; the dispatching system's forecast reaches the passenger information after 4 s.",
      "Careful framing (issue #299): faults are what they look like from the desk and how they are recovered from, never how a system is attacked.",
    ],
  },
  {
    id: "software-slots", group: "software", title: "Slots, and the programs for route setting",
    summary: "A slot is where a system's logic can be exchanged: ARail's own program fills it and stays the reference; another program that speaks the slot's interface can take its place. Two programs for route setting: by the timetable, and first come, first served, after the dispatcher of tc49.",
    description: "The interface arail-slot/1 is plain JSON: hello (once: the station's blocks and routes, the timetable, settings), observe (with every cycle: where the trains are as the train describer says, the requests released, the routes set, the sections occupied and locked, what the interlocking refused) with the answer {commands}, and bye. Whatever fills a slot reaches the railway only through it: an answer is checked (a command the slot does not know, or a route the station does not have, is dropped and counted; more than twelve commands in one answer are cut), a program that throws or is silent is counted and treated as silent for the cycle, and the interlocking still checks every route. A station is blocks (where a train can stand: a platform track, a stretch of open line) and routes from one block into the next. By the timetable (ARail's reference): the next train at each entry signal into its planned track, a departure once the train stands, a freight train after the trains planned before it. First come, first served is a port of the dispatching rules of tc49 (rails49/control, MIT): the requests in the order they arrive, a route chosen among the candidates to where the train must get to, a move granted when it is free and the state after it is safe by a banker's check over the trains' remaining routes, and one more move asked for ahead. It knows where a train must get to and nothing of the timetable's order, a train's class or a connection.",
    files: ["web/arail/software/slots.js", "web/arail/software/route-setting.js"],
    classes: [{
      name: "Slot", file: "web/arail/software/slots.js", kind: "class", role: "A slot with the program in it, and the count of what the program did.",
      attributes: ["id: string", "def: object — the slot's definition (SLOTS)", "filler: object — the program: id, title, start(hello), decide(observation), stop()", "hello: object — what the program was told at the start", "stats: object — calls, commands taken, answers with something wrong, errors and silences, and the time the program took (ms of the computer's clock)", "faults: object[] — what was wrong, the last twenty"],
      operations: ["start(hello) — tell the program once what does not change", "ask(observation) — its answer at once, or a promise; null where it threw", "take(reply, options) — the commands the interface knows; the rest is counted", "_fault(t, text)", "_note(t, text)", "stop()"],
    }, {
      name: "slots", file: "web/arail/software/slots.js", kind: "module", role: "The slots of ARail's landscapes, the programs that can fill them, and the check of an answer.",
      attributes: ["SLOT_FORMAT — arail-slot/1", "COMMANDS_MAX — 12: the most commands one answer may hold", "SLOTS — route-setting: the system it belongs to, what its program is told, and its commands (set, cancel)", "fillersOf — the ids of the programs that can fill a slot"],
      operations: ["registerFiller(slot, id, make)", "makeFiller(slot, id, settings)", "checkReply(slot, reply, hello) — the commands the slot takes, with what was wrong with the rest; nothing a program answers can throw here"],
    }, {
      name: "programs", file: "web/arail/software/route-setting.js", kind: "module", role: "The two programs for the route-setting slot, with the banker's safety check and the route chooser of tc49.",
      attributes: ["RESEND_S — 8: a command is not sent again for a route this long", "DEFAULT_K — 3: how many candidate routes a launch tries", "PROGRAMS — timetable (By the timetable), first-come (First come, first served)"],
      operations: ["stationOf(hello) — the routes by id and by the block they leave, the blocks, the sinks (the open line a train leaves by)", "nowOf(o) — what an observation says about the routes and sections now", "heads(o, st, now) — the request at the head of each entry signal's queue: the train in the block, else the one expected first", "obstacleOf(route, now) — closed, signal (a route from its signal is set) or held (a section occupied or locked), or null", "timetableProgram() — ARail's own, by the timetable", "left(tr, p) — whether a train of the timetable has left the station", "safe(cur, rem, idle, held, sinks) — tc49's banker's check: some order lets every active train traverse its remaining route, the earlier ones parked on their destinations, the later ones frozen where they stand", "candidates(leaving, origin, arrivals, k, congested, closed) — tc49's route chooser: the simple paths to an arrival block, by moves, then congestion, then name, capped at k", "firstComeProgram(settings) — first come, first served: locking incremental (a move at a time, each checked, one more ahead) or full-route (the whole route at the launch or not at all)"],
    }],
    relations: [
      { from: "Slot", to: "SoftwareSystem", kind: "depends", label: "the system its slot belongs to" },
    ],
    activities: [{
      id: "answer", name: "An answer of a program, checked (Slot.ask, Slot.take)",
      nodes: [
        ["s", "start"],
        ["a1", "action", "The program is asked with what its system knows", "Slot.ask", "slot"],
        ["d1", "decision", "What comes back"],
        ["a2", "action", "It threw, was silent or answered with an error: counted, silent for this cycle", "Slot._fault", "slot"],
        ["a3", "action", "An answer: only the commands the slot knows, for routes the station has, at most twelve", "checkReply", "slot"],
        ["a4", "action", "What was wrong with the rest is counted and kept, the last twenty", "Slot._note", "slot"],
        ["m1", "merge"],
        ["e", "end"],
      ],
      edges: [["s", "a1"], ["a1", "d1"], ["d1", "a2", "nothing, or an error"], ["d1", "a3", "an answer"], ["a3", "a4"], ["a2", "m1"], ["a4", "m1"], ["m1", "e"]],
    }, {
      id: "first-come", name: "First come, first served: a sweep (firstComeProgram)",
      nodes: [
        ["s", "start"],
        ["a1", "action", "Where the trains are: a run whose train has arrived, or whose request is gone, is over", "firstComeProgram", "program"],
        ["a2", "action", "Every train that is running and is there: its next move, if it is free and the state after it is safe; and one more asked for ahead", "safe", "program"],
        ["a3", "action", "The waiting requests in the order they arrived; of one train only its first; on the open line only the head of the queue", "heads", "program"],
        ["a4", "action", "The candidates to where the train must get to: fewest moves, least congested, by name", "candidates", "program"],
        ["d1", "decision", "A candidate whose first move is free and safe?"],
        ["a5", "action", "Launched: its first move is asked for; a train still to come holds that and no more", "firstComeProgram", "program"],
        ["m1", "merge"],
        ["e", "end"],
      ],
      edges: [["s", "a1"], ["a1", "a2"], ["a2", "a3"], ["a3", "a4"], ["a4", "d1"], ["d1", "a5", "yes: the first such"], ["d1", "m1", "none: it waits for the next sweep"], ["a5", "m1"], ["m1", "e"]],
    }],
    rules: [
      "The slot route-setting: the program is told the trains (id, the block the describer has them in, whether they stand, whether they have gone), the requests released (id, train, from, to, via, released, expected, ahead), the routes set (id, the block they leave, their state, their train, whether it has passed their signal), the sections occupied and locked, the tracks closed, and what the interlocking refused since the last time. Its commands: {set: route, request} and {cancel: route}.",
      "A route from an entry signal is taken by whichever train reaches the signal: both programs ask for it only for the head of that block's queue, the train that is in the block, else the one expected first.",
      "A program does not send a command for a route again within 8 s: the first one may still be on its way.",
      "By the timetable: an entry into the planned track (a closed track: the first other track from that signal); from a platform track on only for a train that stands (one that stops) and, for a freight train, only when the trains planned before it in its direction have left, unless its wait for them is over or they stand on its own track.",
      "safe(), as in tc49: a state is safe when some ordering of the active trains lets each traverse its exact remaining route, with earlier trains parked on their destinations and later trains frozen where they stand and on what they hold ahead; idle trains and closed blocks are permanent obstacles. ARail's own part: a block at the edge of the station (the open line a train leaves by) is a sink, on which a train that has arrived does not park.",
      "First come, first served, as in tc49's Incremental strategy: a launch takes the first of up to k candidates whose first move is free and after which the state is safe; a grant gives the next move under the same check and asks for one more ahead, which is asked for and not required. A move is granted to a train that is there: one still to come holds what its launch locked. Its FullRoute baseline: a launch locks the whole route or refuses.",
      "What is ported is the rules, written again for ARail's stations (blocks and routes instead of blocks, transits and sensors); the program itself can fill the slot from outside. The port's licence note is in THIRD_PARTY_NOTICES.md.",
    ],
  },
  {
    id: "software-testbed", group: "software", title: "The test bed",
    summary: "ARail as a test bed for software: a program in a slot against the simulated railway on reproducible mornings, compared with ARail's own.",
    description: "A trial is one morning: a world with a program in its slot, stepped to its end. A program that is elsewhere is waited for between the steps, so the same seed gives the same morning however long the program takes to answer. A comparison plays the same seeds with each program; its report puts the means side by side, counts the mornings each program was better on, names those they differed most on, and lists what went wrong with a program. The harness knows no railway: the world is handed in by the caller (the route-setting game of arail/game, made by tools/testbed.mjs or a test) and says what it counted in its account.",
    files: ["web/arail/software/testbed.js"],
    classes: [{
      name: "testbed", file: "web/arail/software/testbed.js", kind: "module", role: "One morning with a program in the slot, the same mornings with several programs, and the comparison as text.",
      attributes: ["METRICS — what is compared: trains through, delay added, connections kept, trains at the other platform, routes set by the program, commands refused, routes taken by another train or set too early, errors and silences, time to answer"],
      operations: ["trial(world, options) — step the world to its end, waiting after every step for a program that is elsewhere (its commands then go out at the time of that step); its account, with the program's errors and its mean time to answer", "compare(spec) — the same seeds with each program: every morning's row, the means, the mornings with a train that did not get through", "report(result) — the comparison as Markdown"],
    }],
    relations: [],
    activities: [{
      id: "trial", name: "A trial: one morning with a program in the slot (trial)",
      nodes: [
        ["s", "start"],
        ["a1", "action", "The caller makes the world of a seed with the program in its slot", "compare", "caller"],
        ["a2", "action", "A step of the world: the systems talk, the program is asked", "trial", "harness"],
        ["a3", "action", "A program that is elsewhere is waited for before the next step", "trial", "harness"],
        ["d1", "decision", "Is the morning over?"],
        ["a4", "action", "The world's account, with the program's errors and its time to answer", "trial", "harness"],
        ["a5", "action", "The same seeds with the next program; then the means and the report", "report", "caller"],
        ["e", "end"],
      ],
      edges: [["s", "a1"], ["a1", "a2"], ["a2", "a3"], ["a3", "d1"], ["d1", "a2", "no"], ["d1", "a4", "yes"], ["a4", "a5"], ["a5", "e"]],
    }],
    rules: [
      "The same seed and the same program give the same morning: the time a program takes to answer is measured on the computer's clock and is no part of the simulation.",
      "A test run has nobody at the desk unless hands are given: no fault, no phone call, no route by hand. With faults, the computer's signaller restarts the system and sets the routes by hand meanwhile.",
      "By the delay added, a program is better than the reference on a morning when it added a quarter of a minute less, and worse when a quarter of a minute more.",
    ],
  },
  {
    id: "software-field", group: "software", title: "The field, for a program with a screen of its own",
    summary: "A control program outside ARail commands the points and signals of a station and is told which sections are occupied: by a protocol it speaks already, or by ARail's API. It is neither imported nor imitated.",
    description: "A control program with its own window does not wait to be asked: it expects a railway to talk to. The field gives every point, signal and section of the station an address (fieldPlan). FieldStation fills the route-setting slot in the program's place: the program's commands come in whenever it sends them, and with every cycle the station says what the sections report and turns a signal's clear into the route the points lie for. So the program reaches the interlocking through the slot like any other: checked, counted, refusable, late or lost when the route setting is slow or down. dccex is the text protocol of a DCC-EX command station as far as a control program uses it against a station. A page cannot open a program's ports: FieldLink joins the station of a mission's game to a relay beside the page (tools/fieldbus.mjs), which the program connects to.",
    files: ["web/arail/software/field.js", "web/arail/software/field-link.js"],
    classes: [
      {
        name: "FieldStation", file: "web/arail/software/field.js", kind: "class", role: "The field of a station as what fills the route-setting slot: a program outside commands its points and signals, and is told what its sections report.",
        attributes: ["id: string — field", "title: string — what the program outside is called", "about: string", "source: string", "straight: number — the state that means a point straight (1)", "onEvent: function — told every event, or null", "plan: object — the addresses, from hello", "points: Map — the points as they lie, + or -", "signals: Map — the signals as they were commanded, stop or clear", "occupied: Set — the sections that reported occupied", "power: boolean — as the program says", "queue: object[] — what the program sent and the station has not looked at yet", "asked: Map — the route each signal's clear asked for, until it is gone again", "t: number", "stats: object — commands taken, refused here, commands for locomotives, events"],
        operations: ["start(hello) — the plan is made, the field is as at the start", "_emit(event)", "command(c) — a command of the program: a point with a position, a signal with an aspect, an accessory by its address with a state, the power, a locomotive (counted); looked at with the next cycle", "routeFor(signal) — the route from a signal that the points lie for", "decide(o) — a cycle: say what the sections report and what was refused, look at the commands that came, answer the slot with the routes they ask for", "state() — the field as it is"],
      },
      {
        name: "FieldLink", file: "web/arail/software/field-link.js", kind: "class", role: "A station's field joined to a relay outside the page: what the field says goes out as JSON, what a program commands comes back as a stream.",
        attributes: ["station: FieldStation", "url: string — the relay", "fetch: function", "status: string — closed, connecting, connected or lost", "outbox: object[] — what the field said and the relay has not got yet", "stats: object — commands taken, sends that failed"],
        operations: ["_post(path, body)", "_say(e) — the field said something: it goes out with what else was said in this moment", "open() — join the relay: tell it the plan, and listen for commands", "_join()", "_listen(reader)", "_lost() — tried again after RETRY_MS", "close()"],
      },
      {
        name: "field", file: "web/arail/software/field.js", kind: "module", role: "The addresses of a station's field, the plan as a table, and the DCC-EX protocol as text.",
        attributes: ["FIELD_FORMAT — arail-field/1", "ADDRESSES — points from 1, signals from 11, feedback pins from 1", "STATES — 1 is a point straight and a signal at clear", "dccex — PORT 2560; parse(text): the commands read, with the beginning of one that is not complete; feedback(pin, occupied), power(on), status(station): the station's messages written"],
        operations: ["fieldPlan(hello, options) — the station as a program with its own screen addresses it", "planTable(plan) — the plan as a table to build the program's panel from"],
      },
    ],
    relations: [{ from: "FieldLink", to: "FieldStation", kind: "depends", label: "says and commands" }, { from: "FieldStation", to: "field", kind: "depends", label: "fieldPlan" }],
    activities: [{
      id: "click", name: "A click in the program outside becomes a route (FieldStation.decide)",
      nodes: [
        ["s", "start"],
        ["a1", "action", "The program sends its clicks: points, then a signal to clear", "FieldStation.command", "program"],
        ["a2", "action", "A cycle: the sections' reports go out to the program", "FieldStation.decide", "field"],
        ["d1", "decision", "A point: is it under a route or a train?"],
        ["a3", "action", "Refused, and said as an event", "FieldStation.decide", "field"],
        ["a4", "action", "The point lies as commanded", "FieldStation.decide", "field"],
        ["d2", "decision", "A signal to clear: is there a route for the points as they lie?"],
        ["a5", "action", "The slot is answered with that route, for the train before the signal", "FieldStation.routeFor", "field"],
        ["a6", "action", "The interlocking checks it, as every program's", "FieldStation.decide", "slot"],
        ["e", "end"],
      ],
      edges: [["s", "a1"], ["a1", "a2"], ["a2", "d1"], ["d1", "a3", "yes"], ["d1", "a4", "no"], ["a3", "d2"], ["a4", "d2"], ["d2", "a3", "no"], ["d2", "a5", "yes"], ["a5", "a6"], ["a6", "e"]],
    }],
    rules: [
      "The points lie as they were last commanded and start straight. From every signal no two routes share a lie of the points, so the points decide the route.",
      "A signal's clear asks for its route once; when that route is gone again (its train has run, or it was taken back) the next clear asks anew. A signal's stop takes the route back if no train is on it.",
      "A command for a locomotive is counted, not obeyed: the trains of the station run by its signals.",
      "The same command twice in a cycle is one: a program may send one click several times over (RailControl sends an accessory, a turnout and an output pin for each).",
      "A relay that is not there costs nothing but the program: the field hears no command, and the game goes on; the line is tried again every 3 s (RETRY_MS in field-link.js).",
    ],
  },
];
