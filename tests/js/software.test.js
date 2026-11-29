// Software inside the world (web/arail/software): the landscape of systems and interfaces with
// their conditions, the slot and what it takes of an answer, the two programs for route setting
// (ARail's own by the timetable; first come, first served, after the rules of tc49) with the
// banker's safety check and the route chooser, and the test bed's harness.
import assert from "node:assert/strict";
import test from "node:test";

import { RouteSettingGame, helloOf } from "../../web/arail/game/route-setting.js";
import {
  COMMANDS_MAX, CYCLE_S, FAULTS, Landscape, METRICS, NEUSTADT_INTERFACES, NEUSTADT_SYSTEMS, PROGRAMS, SLOTS, SLOT_FORMAT, Slot, candidates, checkReply, compare, fillersOf,
  firstComeProgram, makeFiller, neustadtLandscape, registerFiller, report, safe, timetableProgram, trial, validateLandscape,
} from "../../web/arail/software/index.js";

/** Three systems in a row, for the landscape's own tests. */
const row = () => new Landscape({
  systems: [
    { id: "a", name: "A", owner: "infrastructure-manager", purpose: "Knows." },
    { id: "b", name: "B", owner: "infrastructure-manager", purpose: "Passes on." },
    { id: "c", name: "C", owner: "passenger-undertaking", purpose: "Shows." },
  ],
  interfaces: [
    { id: "ab", from: "a", to: "b", carries: "fact", mode: "state", latency_s: 2 },
    { id: "bc", from: "b", to: "c", carries: "note", mode: "event", latency_s: 1 },
  ],
});

test("a landscape: a message takes its interface's time; of a state only the latest is on its way; an event queues", () => {
  const it = row(), got = [];
  it.on("b", (m) => got.push(["b", m.payload.v, it.t]));
  it.on("c", (m) => got.push(["c", m.payload.v, it.t]));
  assert.equal(it.send("a", "fact", { v: 1 }), 1);
  assert.equal(it.send("a", "other", { v: 9 }), 0, "no interface carries it");
  it.step(1);
  assert.deepEqual(got, [], "not there yet");
  it.send("a", "fact", { v: 2 });
  it.step(2.5);
  assert.deepEqual(got, [], "the first was replaced by the second: a state");
  it.step(3);
  assert.deepEqual(got, [["b", 2, 3]]);
  it.send("b", "note", { v: "x" });
  it.send("b", "note", { v: "y" });
  it.step(4);
  assert.deepEqual(got.slice(1), [["c", "x", 4], ["c", "y", 4]], "events queue, in the order they were sent");
  const s = it.state();
  assert.deepEqual(s.interfaces.map((i) => [i.id, i.sent, i.delivered, i.lost]), [["ab", 2, 1, 0], ["bc", 2, 2, 0]]);
  assert.equal(s.trail.length, 3);
});

test("a landscape: down hears and says nothing; slow says it late; stale goes on saying what it knew; a restart heals", () => {
  const it = row(), got = [];
  it.on("b", (m) => got.push([m.payload.v, it.t, m.stale]));
  it.send("a", "fact", { v: 1 });
  it.step(2);
  // stale: what it sent last while it followed
  it.fail("a", "stale");
  it.send("a", "fact", { v: 2 });
  it.step(4);
  assert.deepEqual(got.at(-1), [1, 4, true], "wrong data, not no data");
  // slow: so many times later
  it.restore("a");
  it.fail("a", "slow", { factor: 5 });
  it.send("a", "fact", { v: 3 });
  it.step(13.9);
  assert.equal(got.length, 2);
  it.step(14);
  assert.deepEqual(got.at(-1), [3, 14, false]);
  // down: what is sent to it is lost, and it sends nothing
  it.fail("b", "down");
  it.send("a", "fact", { v: 4 });
  it.step(30);
  assert.equal(got.length, 3);
  assert.equal(it.send("b", "note", {}), 0);
  assert.equal(it.state().interfaces[0].lost, 1);
  assert.deepEqual(it.troubled.map((s) => s.id).sort(), ["a", "b"]);
  // a restart: down for its time, then as new, knowing nothing of before
  it.restart("a", 10);
  assert.equal(it.system("a").condition, "down");
  it.step(40);
  assert.equal(it.system("a").condition, "running");
  assert.equal(it.system("a").restarts, 1);
  it.fail("a", "stale");
  assert.equal(it.send("a", "fact", { v: 5 }), 0, "restarted, it has nothing stale to send");
  assert.ok(it.history.some((h) => h.system === "a" && h.cause === "restart"));
  assert.throws(() => it.fail("a", "running"));
  assert.throws(() => it.system("nope"));
});

test("a landscape: the same seed gives the same deliveries; its description is checked", () => {
  const run = (seed) => {
    const it = new Landscape({ systems: NEUSTADT_SYSTEMS, interfaces: NEUSTADT_INTERFACES, seed }), at = [];
    it.on("interlocking", () => at.push(it.t));
    for (let i = 0; i <= 400; i++) {
      const t = i / 20;
      if (i % 40 === 0) it.send("route-setting", "route-command", { set: "A-G1" });
      it.step(t);
    }
    return at;
  };
  assert.deepEqual(run(3), run(3));
  assert.notDeepEqual(run(3), run(4), "the commands' way has a jitter the seed draws");
  assert.deepEqual(validateLandscape(neustadtLandscape()), []);
  assert.ok(validateLandscape({ systems: [{ id: "a", name: "A", owner: "x", purpose: "y" }, { id: "a", name: "A", owner: "x", purpose: "y" }], interfaces: [{ id: "i", from: "a", to: "z", carries: "" }] }).length >= 3);
  // every system of Bf Neustadt has its interfaces, one of them is the slot's, and each fault names a system of it
  const ids = new Set(NEUSTADT_SYSTEMS.map((s) => s.id));
  assert.equal(NEUSTADT_SYSTEMS.filter((s) => s.slot).map((s) => s.slot).join(), "route-setting");
  assert.equal(SLOTS["route-setting"].system, "route-setting");
  for (const f of Object.values(FAULTS)) assert.ok(ids.has(f.system) && f.restart_s[1] > f.restart_s[0] && f.looks);
  assert.ok(CYCLE_S > 0);
});

test("a slot: only the commands of its interface are taken; a program that throws or floods is counted, not obeyed", () => {
  const hello = { routes: [{ id: "A-G1" }, { id: "N1-T" }] };
  assert.deepEqual(checkReply("route-setting", { commands: [{ set: "A-G1", request: "IC/thru" }, { cancel: "N1-T" }] }, hello), { commands: [{ set: "A-G1", request: "IC/thru" }, { cancel: "N1-T" }], problems: [] });
  assert.equal(checkReply("route-setting", { commands: [{ set: "Z-9" }, { open: "everything" }, null, "set A-G1"] }, hello).problems.length, 4);
  assert.deepEqual(checkReply("route-setting", null, hello).commands, []);
  assert.deepEqual(checkReply("route-setting", { commands: "A-G1" }, hello).commands, []);
  const flood = checkReply("route-setting", { commands: Array.from({ length: COMMANDS_MAX + 5 }, () => ({ set: "A-G1" })) }, hello);
  assert.equal(flood.commands.length, COMMANDS_MAX);
  assert.equal(flood.problems.length, 1);
  // an answer of a program of the page that cannot be written as JSON is a problem, not a crash
  const loop = { open: "everything" };
  loop.self = loop;
  const odd = checkReply("route-setting", { commands: [loop, { count: 1n }, { set: "A-G1" }] }, hello);
  assert.deepEqual([odd.commands, odd.problems.length], [[{ set: "A-G1" }], 2]);

  let asked = 0;
  const slot = new Slot("route-setting", { id: "moody", title: "Moody", decide: () => (++asked === 2 ? (() => { throw new Error("oops"); })() : { commands: [{ set: "A-G1" }, { nonsense: 1 }] }) });
  slot.start(hello);
  assert.equal(slot.hello.format, SLOT_FORMAT);
  assert.deepEqual(slot.take(slot.ask({ t: 1 }), { t: 1, ms: 3 }), [{ set: "A-G1" }]);
  assert.equal(slot.ask({ t: 2 }), null, "it threw: silent for this cycle");
  assert.deepEqual(slot.take({ error: "no answer within 2000 ms" }, { t: 3 }), []);
  assert.deepEqual(slot.stats, { calls: 2, commands: 1, problems: 1, errors: 2, ms: 3, slowest_ms: 3 });
  assert.equal(slot.faults.length, 3);
  assert.throws(() => new Slot("route-setting", {}));
  assert.throws(() => new Slot("no-such-slot", { decide() {} }));

  // ARail's programs are registered for the slot, and another can be
  assert.deepEqual(fillersOf("route-setting").slice(0, 2), Object.keys(PROGRAMS));
  registerFiller("route-setting", "test-silent", () => ({ id: "test-silent", title: "Silent", decide: () => ({ commands: [] }) }));
  assert.equal(makeFiller("route-setting", "test-silent").title, "Silent");
  assert.throws(() => makeFiller("route-setting", "nobody"));
  assert.throws(() => registerFiller("nowhere", "x", () => ({})));
});

test("safe(): the banker's check of tc49: some order lets every train finish its route, the others frozen where they stand", () => {
  // a passing loop between two single-track sections, two tracks at each end (tc49's single-track meet)
  const east = ["w1", "wm", "lu", "em", "e2"], west = ["e1", "em", "ld", "wm", "w2"];
  const state = (a, b, held = { a: [], b: [] }) => [{ a: east[a], b: west[b] }, { a: east.slice(a + 1), b: west.slice(b + 1) }, [], held];
  assert.ok(safe(...state(0, 0)), "both at their ends: one runs through, then the other");
  assert.ok(safe(...state(1, 0)), "one on the single line, the other still at its end");
  assert.ok(!safe(...state(1, 1)), "both on the single line, towards each other: neither can finish with the other frozen");
  assert.ok(safe(...state(2, 0)) && safe(...state(4, 0)));
  // a block held ahead is as good as stood in
  assert.ok(!safe(...state(0, 0, { a: ["wm"], b: ["em"] })));
  // an idle train on a block of the route: no order helps
  assert.ok(!safe({ a: "w1" }, { a: ["wm", "lu"] }, ["lu"], { a: [] }));
  assert.ok(safe({}, {}, ["lu"], {}), "no active train: nothing to finish");
  // two trains to one destination: the first parks there for good...
  const same = [{ a: "w1", b: "w2" }, { a: ["wm", "lu"], b: ["wm", "lu"] }, [], { a: [], b: [] }];
  assert.ok(!safe(...same));
  // ...unless the destination is the open line: a train that arrives there has left (ARail's sinks)
  assert.ok(safe(...same, new Set(["lu"])));
});

test("candidates(): the simple paths to where the train must get to, the fewest moves first, then the least congested, then by name", () => {
  const hello = helloOf(new RouteSettingGame({ fault: false }).trains), leaving = new Map();
  for (const r of hello.routes) leaving.set(r.from, [...(leaving.get(r.from) ?? []), r]);
  const through = candidates(leaving, "aw", ["be"], 3);
  assert.deepEqual(through.map((p) => p.blocks.join(">")), ["aw>g1>be", "aw>g2>be", "aw>g3>be"]);
  assert.deepEqual(through[0].transits, ["A-G1", "N1-T"]);
  assert.deepEqual(candidates(leaving, "aw", ["be"], 3, new Set(["g1"])).map((p) => p.blocks[1]), ["g2", "g3", "g1"], "around what is congested");
  assert.deepEqual(candidates(leaving, "aw", ["be"], 3, new Set(), new Set(["g1", "g2"])).map((p) => p.blocks[1]), ["g3"], "never through a closed block");
  assert.deepEqual(candidates(leaving, "aw", ["be"], 1).length, 1, "capped at k");
  assert.deepEqual(candidates(leaving, "ae", ["bw"], 3).map((p) => p.blocks[1]), ["g2", "g3"]);
  assert.deepEqual(candidates(leaving, "aw", ["g2"], 3).map((p) => p.transits.join()), ["A-G2"]);
  assert.deepEqual(candidates(leaving, "be", ["aw"], 3), [], "no way back");
});

/** What a program is told at Bf Neustadt, and an observation with these trains and requests. */
function told(requests, trains = [], more = {}) {
  const g = new RouteSettingGame({ fault: false }), hello = helloOf(g.trains);
  return { hello, o: { t: 100, trains, requests, routes: [], occupied: [], locked: [], closed: [], refused: [], ...more } };
}
const thru = (train, from, to, via, expected) => ({ id: `${train}/thru`, train, from, to: [to], via, released: expected - 60, expected, ahead: [] });

test("both programs: an entry route only for the train that is next at its signal; never a route that is not free", () => {
  for (const make of [timetableProgram, firstComeProgram]) {
    const p = make(), { hello, o } = told([thru("IC 2045", "aw", "be", "g1", 490), thru("GZ 47", "aw", "be", "g3", 230)]);
    p.start(hello);
    // neither is on the panel: the one expected first
    let c = p.decide(o).commands;
    assert.ok(c.length >= 1 && c.every((x) => x.request === "GZ 47/thru"), `${p.id}: ${JSON.stringify(c)}`);
    // the other one is in the block: it is the next at the signal, whatever was expected
    p.start(hello);
    c = p.decide({ ...o, trains: [{ id: "IC 2045", at: "aw", standing: false, gone: false }], occupied: ["aw"] }).commands;
    assert.ok(c.length >= 1 && c.every((x) => x.request === "IC 2045/thru"), `${p.id}: ${JSON.stringify(c)}`);
    // a section of its route is locked, or a route from its signal is set: nothing is asked for
    p.start(hello);
    assert.deepEqual(p.decide({ ...o, locked: ["w1"] }).commands, []);
    p.start(hello);
    assert.deepEqual(p.decide({ ...o, routes: [{ id: "A-G1", from: "aw", state: "locked", train: null, passed: false }] }).commands, []);
    // a command is not sent twice within its time
    p.start(hello);
    assert.equal(p.decide(o).commands.length >= 1, true);
    assert.deepEqual(p.decide({ ...o, t: 102 }).commands, []);
  }
});

test("by the timetable: into the planned track; a freight train after the trains planned before it; a train that stops only once it stands", () => {
  const p = timetableProgram(), { hello, o } = told([thru("GZ 47", "aw", "be", "g3", 230)]);
  p.start(hello);
  assert.deepEqual(p.decide(o).commands, [{ set: "A-G3", request: "GZ 47/thru" }], "the plan's track, not the freest");
  // in G3, with the intercity still to pass: it waits
  const inside = { ...o, t: 400, trains: [{ id: "GZ 47", at: "g3", standing: false, gone: false }], occupied: ["g3"] };
  assert.deepEqual(p.decide(inside).commands, []);
  // the intercity has left: now
  const before = [{ id: "RB 31", at: "be", standing: false, gone: true }, { id: "IC 2045", at: "be", standing: false, gone: false }];
  assert.deepEqual(p.decide({ ...inside, t: 500, trains: [...inside.trains, before[0]] }).commands, [], "RB 31 has gone, the intercity has not");
  assert.deepEqual(p.decide({ ...inside, t: 600, trains: [...inside.trains, ...before] }).commands, [{ set: "N3-T", request: "GZ 47/thru" }]);
  // or its wait for it is over
  p.start(hello);
  assert.deepEqual(p.decide({ ...inside, requests: [{ ...o.requests[0], ahead: ["IC 2045", "RB 31"] }] }).commands, [{ set: "N3-T", request: "GZ 47/thru" }]);
  // a train that stops: its way out only once it stands at its platform
  p.start(hello);
  const out = { id: "RB 31/out", train: "RB 31", from: "g2", to: ["be"], via: null, released: 160, expected: 30, ahead: [] };
  assert.deepEqual(p.decide({ ...o, t: 170, requests: [out], trains: [{ id: "RB 31", at: "g2", standing: false, gone: false }], occupied: ["g2"] }).commands, []);
  assert.deepEqual(p.decide({ ...o, t: 172, requests: [out], trains: [{ id: "RB 31", at: "g2", standing: true, gone: false }], occupied: ["g2"] }).commands, [{ set: "N2-T", request: "RB 31/out" }]);
  // its track closed: the first other track from that signal
  p.start(hello);
  assert.deepEqual(p.decide({ ...o, requests: [{ id: "RB 31/in", train: "RB 31", from: "aw", to: ["g2"], via: "g2", released: 0, expected: 30, ahead: [] }], closed: ["g2"] }).commands, [{ set: "A-G1", request: "RB 31/in" }]);
});

test("first come, first served: in the order the requests arrive, by the freest route, a move at a time and one more ahead for a train that is there", () => {
  const p = firstComeProgram(), { hello, o } = told([thru("GZ 47", "aw", "be", "g3", 230)]);
  p.start(hello);
  // still to come: its launch locks the first move, and no more
  assert.deepEqual(p.decide(o).commands, [{ set: "A-G1", request: "GZ 47/thru" }], "where it must get to, by the first candidate: not the plan's track");
  // there: the next move is asked for ahead, and it runs through
  const set = [{ id: "A-G1", from: "aw", state: "locked", train: null, passed: false }];
  assert.deepEqual(p.decide({ ...o, t: 110, trains: [{ id: "GZ 47", at: "aw", standing: false, gone: false }], occupied: ["aw"], routes: set, locked: ["w1", "g1"] }).commands, [{ set: "N1-T", request: "GZ 47/thru" }]);
  // G1 congested: around it
  p.start(hello);
  assert.deepEqual(p.decide({ ...o, trains: [{ id: "RB 99", at: "g1", standing: true, gone: false }], occupied: ["g1"] }).commands, [{ set: "A-G2", request: "GZ 47/thru" }]);
  // the whole route at the launch, or nothing (tc49's FullRoute)
  const whole = firstComeProgram({ locking: "full-route" });
  whole.start(hello);
  assert.deepEqual(whole.decide(o).commands.map((c) => c.set), ["A-G1", "N1-T"]);
  whole.start(hello);
  assert.deepEqual(whole.decide({ ...o, occupied: ["be"] }).commands, [], "the line beyond is occupied on every candidate: it waits at the entry signal");
  // of one train only its first request; a train that came to it on its way is launched from where it is
  p.start(hello);
  const two = [{ id: "RB 31/out", train: "RB 31", from: "g2", to: ["be"], via: null, released: 160, expected: 30, ahead: [] }];
  assert.deepEqual(p.decide({ ...o, requests: two, trains: [] }).commands, [], "not there yet");
  assert.deepEqual(p.decide({ ...o, requests: two, trains: [{ id: "RB 31", at: "g2", standing: true, gone: false }], occupied: ["g2"] }).commands, [{ set: "N2-T", request: "RB 31/out" }]);
  p.start(hello);
  assert.deepEqual(p.decide({ ...o, trains: [{ id: "GZ 47", at: "g3", standing: false, gone: false }], occupied: ["g3"] }).commands, [{ set: "N3-T", request: "GZ 47/thru" }]);
});

test("first come, first served on a single line: the second train is not let onto it towards the first (no deadlock)", () => {
  // tc49's single-track meet as a station of the slot: ends with two tracks, a passing loop between two single-track sections
  const blocks = ["w1", "w2", "wm", "lu", "ld", "em", "e1", "e2"].map((id) => ({ id, kind: "track", name: id }));
  const pairs = [["w1", "wm"], ["w2", "wm"], ["wm", "lu"], ["wm", "ld"], ["lu", "em"], ["ld", "em"], ["em", "e1"], ["em", "e2"]];
  const routes = pairs.flatMap(([a, b]) => [{ id: `${a}>${b}`, signal: `${a}>`, from: a, to: b, sections: [b] }, { id: `${b}>${a}`, signal: `${b}>`, from: b, to: a, sections: [a] }]);
  const p = firstComeProgram();
  p.start({ station: "meet", blocks, routes, timetable: [], settings: {} });
  const requests = [
    { id: "a/1", train: "a", from: "w1", to: ["e2"], via: null, released: 0, expected: 0, ahead: [] },
    { id: "b/1", train: "b", from: "e1", to: ["w2"], via: null, released: 1, expected: 1, ahead: [] },
  ];
  // a little world: a train is where its last route led; a route is locked until its train has taken it
  const at = { a: "w1", b: "e1" }, set = new Map();
  let moves = 0;
  for (let t = 0; t < 400 && (at.a !== "e2" || at.b !== "w2"); t += 2) {
    const occupied = Object.values(at), o = {
      t, trains: Object.entries(at).map(([id, where]) => ({ id, at: where, standing: true, gone: false })), requests: requests.filter((q) => at[q.train] !== q.to[0]),
      routes: [...set.values()].map((r) => ({ id: r.id, from: r.from, state: "locked", train: null, passed: false })), occupied, locked: [...set.values()].flatMap((r) => r.sections), closed: [], refused: [],
    };
    for (const c of p.decide(o).commands) {
      const r = routes.find((x) => x.id === c.set);
      assert.ok(!occupied.includes(r.to) && ![...set.values()].some((x) => x.to === r.to), `t ${t}: ${c.set} into a block that is not free`);
      set.set(r.id, { ...r, train: c.request.split("/")[0] });
    }
    // every train with a route from where it stands takes it
    for (const [id, r] of [...set]) {
      if (at[r.train] !== r.from) continue;
      at[r.train] = r.to;
      set.delete(id);
      moves++;
    }
    assert.ok(!(["wm", "em"].includes(at.a) && ["wm", "em"].includes(at.b)), `t ${t}: both on the single line, towards each other`);
  }
  assert.deepEqual(at, { a: "e2", b: "w2" }, "both arrive");
  assert.equal(moves, 8);
});

test("the test bed: a morning with a program in the slot gives its numbers; the same seed the same; a comparison and its report", async () => {
  const world = (program) => (seed) => new RouteSettingGame({ seed, program, people: false, fault: false });
  const a = await trial(world("timetable")(3)), again = await trial(world("timetable")(3));
  assert.deepEqual({ ...a, slot: null, answer_ms: 0 }, { ...again, slot: null, answer_ms: 0 });
  assert.equal(a.through, a.trains);
  assert.equal(a.errors, 0);
  assert.ok(a.routes_program >= 18 && a.routes_hand === 0 && a.passed);
  const seeds = [1, 2, 3, 4, 5, 6], seen = [];
  const res = await compare({ programs: Object.keys(PROGRAMS).map((id) => ({ id, title: PROGRAMS[id], world: world(id) })), seeds, onTrial: (r) => seen.push(`${r.program}:${r.seed}`) });
  assert.equal(seen.length, 12);
  assert.deepEqual(res.programs.map((p) => p.rows.length), [6, 6]);
  for (const p of res.programs) for (const m of METRICS) assert.ok(Number.isFinite(p.mean[m.key]), `${p.id}: ${m.key}`);
  assert.ok(res.programs.every((p) => p.stuck === 0), "both programs get every train through, with nobody at the desk");
  assert.notDeepEqual(res.programs[0].rows.map((r) => r.added_min), res.programs[1].rows.map((r) => r.added_min), "they differ");
  const text = report(res);
  assert.match(text, /^# Test bed: By the timetable against First come, first served/);
  assert.match(text, /\| Delay added \(min\), mean \| [\d.]+ \| [\d.]+ \|/);
  assert.match(text, /First come, first served was better than By the timetable on \d+ mornings, worse on \d+/);
  // the mornings are named as they were: a run by its ends, a list as itself, one as one
  assert.match(text, /^6 mornings \(seeds 1 to 6\), the same for each program\.$/m);
  const rows = (ids) => ({ seeds: ids, programs: res.programs.map((p) => ({ ...p, rows: p.rows.filter((r) => ids.includes(r.seed)) })) });
  assert.match(report(rows([1, 3, 6])), /^3 mornings \(seeds 1, 3, 6\), the same for each program\.$/m);
  assert.match(report(rows([4])), /^1 morning \(seed 4\), the same for each program\.$/m);
});

test("the test bed: a program that answers later (elsewhere) is waited for, and plays the same morning; one that fails is counted and the morning ends", async () => {
  const later = (make) => {
    const p = make();
    return { id: "later", title: "Later", start: (h) => p.start(h), decide: (o) => new Promise((done) => setTimeout(() => done(p.decide(o)), 0)) };
  };
  const here = await trial(new RouteSettingGame({ seed: 5, program: "first-come", people: false, fault: false }));
  const there = await trial(new RouteSettingGame({ seed: 5, filler: later(firstComeProgram), people: false, fault: false }));
  for (const k of ["through", "added_min", "kept", "routes_program", "refused", "t", "score"]) assert.equal(there[k], here[k], k);
  // where a program runs makes no difference: its commands go out at the time of the step that asked, so every train leaves when it does with the program in the page
  for (const [id, make] of [["timetable", timetableProgram], ["first-come", firstComeProgram]]) {
    for (const seed of [1, 2, 3, 4]) {
      const a = new RouteSettingGame({ seed, program: id, people: false, fault: false }), b = new RouteSettingGame({ seed, filler: later(make), people: false, fault: false });
      await trial(a);
      await trial(b);
      const times = (g) => g.trains.map((tr) => [tr.id, tr.left, tr.track]);
      assert.deepEqual(times(b), times(a), `${id}, seed ${seed}`);
      const set = (g) => g.logs.filter((l) => l.kind === "route").map((l) => l.text);
      assert.deepEqual(set(b), set(a), `${id}, seed ${seed}: every route at the same second`);
    }
  }
  // a program whose start fails later (a promise rejected) is counted, as one whose start throws is
  const unready = new RouteSettingGame({ seed: 5, filler: { id: "unready", title: "Unready", start: () => Promise.reject(new Error("no licence")), decide: () => ({ commands: [] }) }, people: false, fault: false });
  await unready.sync();
  assert.deepEqual([unready.slot.stats.errors, unready.slot.faults[0].text], [1, "start: no licence"]);
  // a program that throws every second time and answers nonsense in between
  let n = 0;
  const broken = { id: "broken", title: "Broken", decide: () => (++n % 2 ? Promise.reject(new Error("crash")) : { commands: [{ launch: "rockets" }] }) };
  const bad = await trial(new RouteSettingGame({ seed: 5, filler: broken, people: false, fault: false }));
  assert.ok(bad.errors > 100 && bad.routes_program === 0);
  assert.ok(bad.stuck.length > 0 && bad.passed === false, "no route is set: the trains stand, and the run ends at the end of the shift");
  assert.equal(bad.t, 2400);
});
