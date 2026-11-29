// The field of a station for a program with a screen of its own (web/arail/software/field.js) and
// the tool that serves it (tools/fieldbus.mjs): the plan of addresses; the DCC-EX protocol as the
// open control program RailControl sends it; the station's rules (a signal's clear asks for the
// route the points lie for, a locked point is refused); a whole morning operated through the TCP
// port by what such a program sends; the API; the tool's options.
import assert from "node:assert/strict";
import test from "node:test";

import { execFileSync, spawnSync } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";

import { RouteSettingGame, helloOf } from "../../web/arail/game/route-setting.js";
import { ADDRESSES, FIELD_FORMAT, FieldStation, dccex, fieldPlan, planTable, timetableProgram } from "../../web/arail/software/index.js";
import { FieldServer, RemoteStation, fieldMorning } from "../../tools/fieldbus.mjs";
import { ROOT } from "./helpers.js";

const TOOL = join(ROOT, "tools", "fieldbus.mjs"), hello = () => helloOf(new RouteSettingGame({ seed: 1, people: false, fault: false }).trains);
/** One click on an accessory as RailControl's DCC-EX control sends it: the accessory, the turnout and the output pin. */
const click = (address, state) => `<a ${address} ${state}><T ${address} ${state}><Z ${address} ${state}>`;
const until = async (ok, what) => {
  for (let i = 0; i < 400; i++) {
    if (ok()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  assert.fail(`waited in vain for ${what}`);
};

test("the plan: every point, signal and section of Bf Neustadt has an address; a table to build a panel from", () => {
  const plan = fieldPlan(hello());
  assert.equal(plan.format, FIELD_FORMAT);
  assert.deepEqual(plan.points.map((p) => [p.id, p.address]), [["W1", 1], ["W2", 2], ["W3", 3], ["W6", 4], ["W5", 5], ["W4", 6]]);
  assert.deepEqual(plan.signals.map((s) => s.id), ["A", "N1", "N2", "N3", "F", "P2", "P3"]);
  assert.deepEqual([plan.signals[0].address, plan.signals[0].block, plan.signals[0].routes], [ADDRESSES.signals, "aw", ["A-G1", "A-G2", "A-G3"]]);
  assert.equal(plan.feedback.length, 13, "seven blocks and six sections of points");
  assert.deepEqual(plan.feedback.map((f) => f.pin), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.deepEqual(plan.routes.find((r) => r.id === "A-G3").points, { W1: "-", W2: "-", W3: "-" });
  // from every signal, no two routes for the same lie of the points
  for (const s of plan.signals) {
    const of = plan.routes.filter((r) => r.signal === s.id);
    for (const a of of) for (const b of of) if (a !== b) assert.ok(Object.entries(a.points).some(([p, v]) => b.points[p] != null && b.points[p] !== v), `${a.id} and ${b.id} differ in a point`);
  }
  const table = planTable(plan);
  assert.match(table, /^\| W1 \| 1 \| 1 \| 0 \|$/m);
  assert.match(table, /^\| A \| 11 \| 1 \| 0 \| A-G1, A-G2, A-G3 \|$/m);
  assert.match(planTable(fieldPlan(hello(), { straight: 0 })), /^\| W1 \| 1 \| 0 \| 1 \|$/m);
});

test("the DCC-EX protocol: what RailControl sends is read, in pieces too; what it understands is written", () => {
  assert.deepEqual(dccex.parse(click(11, 1)), { commands: [{ accessory: 11, state: 1 }, { accessory: 11, state: 1 }, { nothing: "Z" }], rest: "" });
  assert.deepEqual(dccex.parse("<1><0>").commands, [{ power: true }, { power: false }]);
  assert.deepEqual(dccex.parse("<t 1 3 50 1>").commands, [{ loco: 3, speed: 50, forward: true }]);
  assert.deepEqual(dccex.parse("<F 3 0 1><s>").commands, [{ nothing: "F" }, { status: true }]);
  // an accessory by its decoder's address and output; a command that is none
  assert.deepEqual(dccex.parse("<a 2 1 1>\n<x 9><a one two>").commands, [{ accessory: 6, state: 1 }, { unknown: "x 9" }, { unknown: "a one two" }]);
  // a command that comes in two pieces
  const first = dccex.parse("<a 3 0><T 3");
  assert.deepEqual(first, { commands: [{ accessory: 3, state: 0 }], rest: "<T 3" });
  assert.deepEqual(dccex.parse(`${first.rest} 0>`).commands, [{ accessory: 3, state: 0 }]);
  assert.deepEqual([dccex.feedback(7, true), dccex.feedback(7, false), dccex.power(true)], ["<Q 7>", "<q 7>", "<p1>"]);
  assert.match(dccex.status("Bf Neustadt"), /^<iDCC-EX V-0\.0\.0 \/ ARail Bf Neustadt \/ arail-field\/1>$/);
});

test("the station: a signal's clear asks for the route the points lie for, once; a locked point is refused; stop takes the route back", () => {
  const events = [], st = new FieldStation({ title: "A panel", onEvent: (e) => events.push(e) });
  assert.equal(st.command({ signal: "A", aspect: "clear" }).ok, false, "not started");
  st.start(hello());
  const o = (extra = {}) => ({ t: 10, occupied: [], locked: [], routes: [], trains: [{ id: "RB 31", at: "aw" }], requests: [{ id: "RB 31/in", from: "aw", train: "RB 31" }], refused: [], ...extra });
  // one click, as it comes three times over
  for (const c of dccex.parse(click(11, 1)).commands) if (!c.nothing) assert.equal(st.command(c).ok, true);
  assert.deepEqual(st.decide(o()).commands, [{ set: "A-G1", request: "RB 31/in" }], "the points lie straight: into G1, for the train before the signal");
  assert.deepEqual(events.map((e) => e.type), ["signal"]);
  st.command({ signal: "A", aspect: "clear" });
  assert.deepEqual(st.decide(o({ t: 12, routes: [{ id: "A-G1", from: "aw" }], locked: ["w1", "g1"] })).commands, [], "asked already");
  // W1 lies under the route: locked
  st.command({ point: "W1", position: "-" });
  st.decide(o({ t: 14, routes: [{ id: "A-G1", from: "aw" }], locked: ["w1", "g1"] }));
  assert.equal(st.points.get("W1"), "+");
  assert.match(events.at(-1).reason, /W1 is locked: a route stands over it/);
  // stop takes it back
  st.command({ accessory: 11, state: 0 });
  assert.deepEqual(st.decide(o({ t: 16, routes: [{ id: "A-G1", from: "aw" }], locked: ["w1", "g1"] })).commands, [{ cancel: "A-G1" }]);
  // diverging at W1 only: no route from A for that
  st.command({ accessory: 1, state: 0 });
  st.command({ signal: "A", aspect: "clear" });
  assert.deepEqual(st.decide(o({ t: 30 })).commands, []);
  assert.match(events.at(-1).reason, /No route from A for the points as they lie/);
  // W2 over too: into G2; with W3 over as well it would be G3
  st.command({ signal: "A", aspect: "stop" });
  st.command({ accessory: 2, state: 0 });
  st.command({ signal: "A", aspect: "clear" });
  assert.deepEqual(st.decide(o({ t: 40 })).commands, [{ set: "A-G2", request: "RB 31/in" }]);
  // sections report, what the interlocking refused is passed on, locomotives are not driven
  st.decide(o({ t: 42, occupied: ["aw", "w1"], refused: [{ route: "A-G2", reason: "w2 is locked." }] }));
  assert.deepEqual(events.filter((e) => e.type === "feedback").map((e) => [e.pin, e.occupied]), [[1, true], [8, true]]);
  assert.ok(events.some((e) => e.type === "refused" && e.route === "A-G2"));
  assert.equal(st.command({ loco: 3, speed: 50 }).ok, true);
  assert.deepEqual([st.stats.locos, events.at(-1).type], [1, "ignored"]);
  assert.equal(st.command({ accessory: 99, state: 1 }).ok, false);
  assert.equal(st.command({ derail: "everything" }).ok, false);
  assert.deepEqual(st.state().points.W2, "-");
});

test("a morning operated through the TCP port, with what a control program sends: every train gets through, and the sections report", async () => {
  const { game, station } = fieldMorning({ seed: 3, title: "A panel" });
  const server = new FieldServer({ game, station, dccex: 0, api: null });
  const { dccex: port } = await server.listen();
  const socket = connect(port, "127.0.0.1");
  socket.setEncoding("utf8");
  let heard = "", sent = 0;
  socket.on("data", (d) => (heard += d));
  await new Promise((done) => socket.once("connect", done));
  try {
    // somebody at the program's panel who sets the routes of the timetable: the points of each, then its signal to clear
    const plan = station.plan, mind = timetableProgram();
    mind.start(game.slot.hello);
    const say = (text, n) => {
      socket.write(text);
      sent += n;
    };
    say("<s><1>", 2);
    while (!game.over && game.t < 2400) {
      server.step(0.5);
      if (game.t % 2 !== 0) continue;
      for (const c of mind.decide(game.observation()).commands) {
        const r = plan.routes.find((x) => x.id === c.set), s = plan.signals.find((x) => x.id === r.signal);
        for (const [p, v] of Object.entries(r.points)) say(click(plan.points.find((x) => x.id === p).address, v === "+" ? 1 : 0), 3);
        say(click(s.address, 0) + click(s.address, 1), 6);
      }
      await until(() => server.stats.heard >= sent, "the commands to be heard");
    }
    const a = game.account();
    assert.deepEqual([a.through, a.trains, game.result().stuck], [9, 9, []]);
    assert.ok(a.routes_program >= 18, `${a.routes_program} routes asked for through the field`);
    assert.equal(a.program, "field");
    await until(() => /<q \d+>[^Q]*$/.test(heard), "the last section to report free");
    assert.match(heard, /^<iDCC-EX V-0\.0\.0 \/ ARail Bf Neustadt \/ arail-field\/1><p1><p1>/);
    const pins = (re) => new Set([...heard.matchAll(re)].map((m) => Number(m[1])));
    assert.equal(pins(/<Q (\d+)>/g).size, 13, "every section was occupied at some time");
    assert.deepEqual([...pins(/<Q (\d+)>/g)].sort(), [...pins(/<q (\d+)>/g)].sort(), "and free again");
    assert.equal(server.stats.unknown, 0);
  } finally {
    socket.destroy();
    await server.close();
  }
});

test("the API: the plan, the state, commands, and a stream of events", async () => {
  const { game, station } = fieldMorning({ seed: 2 });
  const server = new FieldServer({ game, station, dccex: null, api: 0 });
  const { api } = await server.listen(), at = `http://127.0.0.1:${api}`;
  try {
    assert.equal((await (await fetch(`${at}/`)).json()).format, FIELD_FORMAT);
    assert.equal((await (await fetch(`${at}/plan`)).json()).points.length, 6);
    const stream = await fetch(`${at}/events`), reader = stream.body.getReader();
    let text = "";
    const read = async (re) => {
      while (!re.test(text)) text += new TextDecoder().decode((await reader.read()).value);
    };
    await read(/event: hello\ndata: \{"type":"hello","format":"arail-field\/1"/);
    const post = (c) => fetch(`${at}/command`, { method: "POST", body: typeof c === "string" ? c : JSON.stringify(c) });
    assert.equal((await post({ point: "W1", position: "-" })).status, 200);
    assert.deepEqual([(await post({ point: "W9", position: "-" })).status, (await post("{")).status, (await post("x".repeat(20000))).status], [400, 400, 413]);
    assert.equal((await fetch(`${at}/nowhere`)).status, 404);
    assert.equal((await fetch(`${at}/command`, { method: "OPTIONS" })).headers.get("access-control-allow-origin"), "*");
    for (let i = 0; i < 8; i++) server.step(0.5);
    await read(/event: point\ndata: \{"t":\d+(\.\d+)?,"type":"point","id":"W1","address":1,"position":"-"\}/);
    const state = await (await fetch(`${at}/state`)).json();
    assert.deepEqual([state.points.W1, state.signals.A, state.trains.length, state.over], ["-", "stop", 9, false]);
    await reader.cancel();
  } finally {
    await server.close();
  }
});

test("the tool: the plan as a table; options that make no sense are refused", () => {
  const out = execFileSync(process.execPath, [TOOL, "--plan"], { encoding: "utf8" });
  assert.match(out, /^# Bf Neustadt: the addresses of its field$/m);
  assert.match(out, /^\| A-G2 \| A \| W1 -, W2 -, W3 \+ \|$/m);
  for (const bad of [["--level", "nightmare"], ["--speed", "0"], ["--dccex", "port"], ["--straight", "2"], ["--seed"]]) {
    const res = spawnSync(process.execPath, [TOOL, ...bad], { encoding: "utf8" });
    assert.equal(res.status, 1, bad.join(" "));
    assert.ok(res.stderr.trim().length > 0);
  }
  assert.match(execFileSync(process.execPath, [TOOL, "--help"], { encoding: "utf8" }), /^Usage: node tools\/fieldbus\.mjs/);
});

test("a mission's station behind a relay: the game is elsewhere, the program's clicks reach it, and its sections report to the program", async () => {
  const relay = new FieldServer({ game: null, station: new RemoteStation(), dccex: 0, api: 0 });
  const at = await relay.listen();
  const socket = connect(at.dccex, "127.0.0.1");
  socket.setEncoding("utf8");
  let heard = "";
  socket.on("data", (d) => (heard += d));
  await new Promise((done) => socket.once("connect", done));
  // a program that commands before a station is there is told so
  assert.equal((await fetch(`http://127.0.0.1:${at.api}/command`, { method: "POST", body: JSON.stringify({ signal: "A", aspect: "clear" }) })).status, 400);
  // the game of a mission whose option names the relay: no program of ARail's is in its slot, and none is asked for
  const g = new RouteSettingGame({ seed: 3, people: false, fault: false, field: { url: `http://127.0.0.1:${at.api}`, title: "A panel outside" } });
  try {
    assert.deepEqual([g.slot.filler.id, g.slot.filler.title, g.fixed.program], ["field", "A panel outside", true]);
    await until(() => g.link.status === "connected" && relay.station.streams.size === 1, "the station to join the relay");
    assert.equal((await (await fetch(`http://127.0.0.1:${at.api}/plan`)).json()).signals.length, 7);
    // the first train is announced; the program sets its route: into G2, the points of A-G2 and the signal
    while (g.t < 20) g.step(0.5);
    socket.write(click(1, 0) + click(2, 0) + click(3, 1) + click(11, 1));
    await until(() => g.field.queue.length === 4, "the clicks to reach the station");
    while (!g.routes.has("A-G2") && g.t < 60) g.step(0.5);
    assert.equal(g.routes.get("A-G2")?.by, "program", "the interlocking set the route the points lie for");
    // the train runs in on it, and the program is told section by section
    while (!/<Q 4>/.test(heard) && g.t < 400) {
      g.step(0.5);
      await new Promise((done) => setTimeout(done, 1));
    }
    assert.match(heard, /<Q 1>.*<Q 8>.*<Q 4>/s, "the line, the points, the platform track G2");
    const state = await (await fetch(`http://127.0.0.1:${at.api}/state`)).json();
    assert.deepEqual([state.connected, state.points.W1, state.signals.A], [true, "-", "clear"]);
  } finally {
    await g.leave();
    socket.destroy();
    await relay.close();
  }
  assert.equal(g.link.status, "closed");
});
