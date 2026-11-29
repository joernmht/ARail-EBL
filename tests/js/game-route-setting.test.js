// The game of the signaller in an electronic interlocking (web/arail/game/route-setting.js), "On
// trial": alone with its computer player; nobody at the desk; that the choices matter (the program,
// the lead); results the seed decides; the three faults with what the desk shows of them and what a
// restart does; routes that stand for no train; trains taken out of the program and a connection
// kept by hand; the three people, their calls, promises and what they do at the end of their
// patience; the flows; its view; and the mission that seats it.
import assert from "node:assert/strict";
import test from "node:test";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CONNECTIONS, GAMES, LEAD, Player, ROUTE_SETTING_LEVELS as LEVELS, ROUTE_SETTING_MOOD as MOOD, ROUTE_SETTING_PEOPLE as PEOPLE, RouteSettingGame, RouteSettingPlayer, STATION,
  helloOf, play, testRun, validateMission,
} from "../../web/arail/game/index.js";
import { TRANSFER_SAME_S } from "../../web/arail/game/signaller.js";
import { FAULTS, PROGRAMS, makeFiller } from "../../web/arail/software/index.js";
import { ROOT } from "./helpers.js";

/** Play a game to its end with a player (`hands`: what it does before every step). */
function run(g, player = null, until = Infinity) {
  while (!g.over && g.t < until) {
    player?.think(g);
    g.step(0.5);
  }
  return g;
}

/** A computer's signaller that answers what it is told to and otherwise plays by the book. */
class Answers extends RouteSettingPlayer {
  constructor(answers = {}) {
    super();
    this.answers = answers;
  }

  think(g) {
    for (const d of g.open) {
      const want = this.answers[d.id] ?? (d.id.startsWith("call-") ? this.answers.call : undefined);
      g.act("decide", d.id, want != null && (typeof want === "number" ? d.scale : d.options.some((o) => o.id === want)) ? want : g.advice(d.id));
    }
    this.hands(g);
  }
}

/** One who keeps the connections: the connecting train is taken out of the program while its feeder is late, and let go when the passengers have changed. */
class Keeper extends Answers {
  keeps = true;

  hands(g) {
    super.hands(g);
    if (g.sick().length || !g.auto) return;
    for (const [a, b] of CONNECTIONS) {
      const f = g.trains.find((x) => x.id === a), tr = g.trains.find((x) => x.id === b);
      if (tr.state !== "dwelling" || tr.departed != null) continue;
      const late = f.state === "coming" ? (f.forecast ? f.told : 0) : f.enterAt - f.enter;
      if (!g.manual.has(b) && late >= 60) g.act("takeOver", b);
      if (!g.manual.has(b)) continue;
      const sig = g.nextSignal(tr), id = `${sig}-${tr.dir > 0 ? "T" : "B"}`;
      if (f.arrived != null && g.t >= f.arrived + TRANSFER_SAME_S + 2 && !g.routeFrom(sig) && !g.blocked(id)) g.act("setRoute", id);
    }
  }
}

const SEEDS = Array.from({ length: 16 }, (_, i) => i + 1);

test("alone with its computer player: every train gets through and the morning is passed, on every level; the same seed the same morning", () => {
  assert.equal(GAMES.get("route-setting"), RouteSettingGame);
  for (const level of Object.keys(LEVELS)) {
    for (const seed of SEEDS.slice(0, 8)) {
      const g = run(new RouteSettingGame({ seed, level }), new RouteSettingPlayer()), res = g.result();
      assert.ok(res.passed && !res.stuck.length, `${level}, seed ${seed}: ${res.score}, stuck ${res.stuck}`);
      assert.equal(res.worst < 3, true);
      assert.equal(g.account().through, g.trains.length);
      // the by-the-book signaller touches nothing while the systems run
      if (level === "training") assert.equal(g.account().routes_hand, 0, `${level}, seed ${seed}`);
    }
  }
  const twice = [0, 0].map(() => run(new RouteSettingGame({ seed: 7 }), new RouteSettingPlayer()).result());
  assert.deepEqual(twice[0], twice[1]);
  const other = run(new RouteSettingGame({ seed: 8 }), new RouteSettingPlayer()).result();
  assert.notDeepEqual(other.parts.map((p) => p.note), twice[0].parts.map((p) => p.note), "another seed, another morning");
});

test("nobody at the desk: the fault is never seen, trains stand, and the morning is not passed", () => {
  for (const seed of SEEDS) {
    const g = run(new RouteSettingGame({ seed }), new Player()), res = g.result();
    assert.ok(!res.passed, `seed ${seed}: ${res.score}`);
    assert.ok(g.account().unseen_s > 300, `seed ${seed}: the fault went unseen`);
  }
});

test("the choices matter: neither program is best on every morning, and one who keeps the connections by hand is not always better off", () => {
  const score = (seed, player) => run(new RouteSettingGame({ seed }), player).result().score;
  const book = SEEDS.map((seed) => score(seed, new RouteSettingPlayer())), first = SEEDS.map((seed) => score(seed, new Answers({ program: "first-come" })));
  assert.ok(first.some((s, i) => s > book[i]) && first.some((s, i) => s < book[i]), `by the timetable ${book} against first come ${first}`);
  const keeper = SEEDS.map((seed) => score(seed, new Keeper({ program: "first-come", call: "promise" })));
  assert.ok(keeper.filter((s, i) => s > book[i]).length >= SEEDS.length / 2, `judgment mostly beats the book: ${keeper} against ${book}`);
  assert.ok(keeper.some((s, i) => s < Math.max(book[i], first[i])), `and not always: ${keeper} against ${book} and ${first}`);
});

test("the lead is a number without a right answer: too early costs on some mornings, too late on others", () => {
  const added = (seed, lead) => run(new RouteSettingGame({ seed, lead, fault: false, people: false, program: "timetable" })).account().added_min;
  const seeds = SEEDS.slice(0, 12), rows = seeds.map((seed) => [LEAD.min, LEAD.value, LEAD.max].map((lead) => added(seed, lead)));
  assert.ok(rows.some(([lo, mid]) => lo > mid + 0.2), `released late, a train that comes early stands: ${JSON.stringify(rows)}`);
  assert.ok(rows.some(([, mid, hi]) => hi > mid + 1), "released early, a route holds its track for a train that comes late");
  assert.ok(rows.some(([, mid, hi]) => hi < mid - 0.2), "and on another morning early is the better number");
  // the question: a number on a scale, asked once, with the value it stands at as its fallback
  const g = new RouteSettingGame({ seed: 1 });
  run(g, null, 10);
  const d = g.open.find((x) => x.id === "lead");
  assert.deepEqual([d.scale.min, d.scale.max, d.scale.step, d.scale.value, d.fallback, d.options.length], [LEAD.min, LEAD.max, LEAD.step, LEAD.value, LEAD.value, 0]);
  g.act("decide", "lead", 87);
  assert.equal(g.lead, 90, "taken to the scale's step");
  // one who fixes it is not asked
  assert.ok(!run(new RouteSettingGame({ seed: 1, lead: 40 }), null, 10).open.length);
});

test("the program is asked for when the intercity is announced late, and can be changed at its box; a new program takes the trains from where they are", () => {
  const g = new RouteSettingGame({ seed: 2, fault: false });
  run(g, new Answers({ lead: 60 }), 279);
  run(g, null, 281);
  const d = g.open.find((x) => x.id === "program");
  assert.ok(d, "asked");
  assert.match(d.title, /^IC 2045 is announced about 1\.5 min late, and GZ 47 comes into G3/);
  assert.deepEqual(d.options.map((o) => o.id), Object.keys(PROGRAMS));
  assert.equal(g.slot.filler.id, "timetable", "ARail's own until somebody decides");
  g.act("decide", "program", "first-come");
  assert.equal(g.slot.filler.id, "first-come");
  run(g, new Answers());
  const gz = g.trains.find((tr) => tr.id === "GZ 47");
  assert.ok(gz.passed < gz.due, "first come lets the freight train on at once: it passes before its time");
  assert.ok(g.result().passed);
  // changed at the box, with the question open or not; not to a program there is none of; not when the morning's program is fixed
  const h = new RouteSettingGame({ seed: 2, fault: false });
  run(h, null, 300);
  assert.equal(h.act("chooseProgram", "first-come").ok, true);
  assert.ok(!h.open.some((x) => x.id === "program"), "the question is answered by it");
  assert.equal(h.act("chooseProgram", "first-come").ok, false);
  assert.equal(h.act("chooseProgram", "astrology").ok, false);
  assert.equal(new RouteSettingGame({ program: "timetable" }).act("chooseProgram", "first-come").ok, false);
});

test("a stale train describer: numbers stop stepping on, routes stand for trains that have passed; a restart heals it, and what was by hand meanwhile costs nobody", () => {
  const g = new RouteSettingGame({ seed: 3, fault: { kind: "numbers-stale", at: 700 }, lead: 60, program: "timetable" });
  run(g, null, 699);
  assert.equal(g.lost().size, 0);
  assert.equal(g.fault.started, null);
  run(g, null, 900);
  assert.equal(g.it.system("describer").condition, "stale");
  assert.ok(g.lost().size > 0, "a train is on the panel where the describer does not have it");
  assert.ok(g.irregulars.some((x) => x.kind === "unnumbered"));
  // the panel: a mark without a number where the section is occupied
  const lost = [...g.lost()][0], tag = g.view().sketch.items.find((it) => it.id === `train-${lost}`);
  assert.ok(tag && (tag.text === "?" || g.knows.panel.trains.find((x) => x.id === lost).head), "the train can still be chosen");
  // by hand while it is out of order: nobody counts it
  const before = g.patience("owner");
  g.act("takeOver", lost);
  assert.equal(g.patience("owner"), before);
  assert.equal(g.act("restart", "describer").ok, true);
  assert.equal(g.act("restart", "describer").ok, false, "it is restarting");
  assert.equal(g.act("restart", "interlocking").ok, false, "not from the desk");
  assert.ok(g.outbox.some((m) => m.flow === "incident-report" && m.payload.fault === "numbers-stale" && m.payload.since_s >= 199));
  const down = g.it.system("describer").until - g.t;
  assert.ok(down >= FAULTS["numbers-stale"].restart_s[0] && down <= FAULTS["numbers-stale"].restart_s[1]);
  run(g, new RouteSettingPlayer(), g.t + down + 10);
  assert.equal(g.it.system("describer").condition, "running");
  assert.equal(g.lost().size, 0, "the numbers follow the trains again");
  run(g, new RouteSettingPlayer());
  assert.ok(g.result().stuck.length === 0);
  assert.ok(g.account().unseen_s >= 199 && g.account().unseen_s <= 202);
});

test("a route that stands for a train that has passed is the program's mistake: it is named, cancelling it costs nobody, and the program never takes it back", () => {
  let ghosts = 0;
  for (const seed of SEEDS.slice(0, 6)) {
    const g = new RouteSettingGame({ seed, fault: { kind: "numbers-stale", at: 880 }, program: "first-come", lead: 60 });
    let ghost = null;
    while (!ghost && g.t < 1400) {
      g.step(0.5);
      ghost = [...g.routes.values()].find((r) => r.ghost && !r.train);
    }
    if (!ghost) continue;
    ghosts++;
    assert.ok(g.irregulars.some((x) => x.kind === "ghost-route" && x.train === ghost.meant));
    assert.ok(g.erred > 0);
    const owner = g.patience("owner");
    assert.equal(g.act("cancelRoute", ghost.id).ok, true);
    assert.equal(g.patience("owner"), owner);
  }
  assert.ok(ghosts >= 2, `${ghosts} mornings with a route for a train that had passed`);
});

test("a program that takes a route back: only one it asked for itself and no train is on; it is logged and counted, and what is refused it is told", () => {
  // asks for A-G1 once, and from then on takes back whatever stands
  const seen = [];
  let asked = false;
  const taker = {
    id: "taker", title: "Taker",
    decide(o) {
      seen.push(...o.refused);
      const commands = o.routes.map((r) => ({ cancel: r.id }));
      if (!asked && o.t >= 4) {
        asked = true;
        commands.push({ set: "A-G1", request: "RB 31/in" });
      }
      return { commands: [...commands, { cancel: "N1-T" }] };
    },
  };
  const g = new RouteSettingGame({ seed: 3, filler: taker, people: false, fault: false });
  // the signaller sets a route at the panel: the program's cancel does not take it
  assert.equal(g.act("setRoute", "F-G2").ok, true);
  while (g.t < 20) g.step(0.5);
  assert.equal(g.routes.get("F-G2")?.by, "hand", "the route set at the panel stands");
  assert.equal(g.routes.has("A-G1"), false, "its own route, with no train on it, is taken back");
  assert.equal(g.trial.withdrawn, 1);
  assert.equal(g.trial.cancelled, 0, "the signaller cancelled nothing");
  assert.ok(g.logs.some((l) => l.kind === "route" && /Route A → G1 taken back by the program\.$/.test(l.text)), "it is in the log");
  assert.ok(g.trial.refused >= 2);
  assert.ok(seen.some((x) => x.route === "F-G2" && x.cancel && /signaller/.test(x.reason)), "told that the route is the signaller's");
  assert.ok(seen.some((x) => x.route === "N1-T" && x.cancel && /no such route/i.test(x.reason)), "told that nothing stands there");
  assert.equal(g.account().withdrawn, 1);
  // another program is put into the slot: a route its predecessor asked for is not its own to take back
  while (!g.routes.has("A-G1") && g.t < 60) {
    asked = false;
    g.step(0.5);
  }
  assert.equal(g.routes.get("A-G1")?.by, "program");
  const told = [];
  g._fill({
    id: "taker", title: "Another taker",
    decide(o) {
      told.push(...o.refused);
      return { commands: o.routes.filter((r) => !r.train).map((r) => ({ cancel: r.id })) };
    },
  });
  for (let i = 0; i < 16; i++) g.step(0.5);
  assert.equal(g.routes.get("A-G1")?.by, "program", "it stands");
  assert.equal(g.trial.withdrawn, 1, "nothing more was taken back");
  assert.ok(told.some((x) => x.route === "A-G1" && x.cancel && /before/.test(x.reason)), "told that the route was the other program's");
});

test("a program switched off is not obeyed any more: not a command on its way to the interlocking, and not an answer that comes later", async () => {
  // a program of the page: its first command is on its way (a second or so) when the signaller switches it off
  const g = new RouteSettingGame({ seed: 3, people: false, fault: false });
  while (g.slot.stats.commands === 0 && g.t < 300) g.step(0.5);
  assert.deepEqual([g.slot.stats.commands > 0, g.trial.program], [true, 0], "sent, and not there yet");
  assert.equal(g.act("switchProgram", "off").ok, true);
  for (let i = 0; i < 20; i++) g.step(0.5);
  assert.equal(g.trial.program, 0, "the interlocking does not take it");
  assert.equal([...g.routes.values()].some((r) => r.by === "program"), false);
  // a program that is elsewhere: its answer with a command comes after the switch
  const inner = makeFiller("route-setting", "timetable");
  let answer = null;
  const later = {
    id: "later", title: "Later", start: (h) => inner.start(h),
    decide: (o) => new Promise((done) => {
      const reply = inner.decide(o);
      if (reply.commands.length && !answer) answer = () => done(reply);
      else done(reply);
    }),
  };
  const h = new RouteSettingGame({ seed: 3, filler: later, people: false, fault: false });
  while (!answer && h.t < 300) {
    h.step(0.5);
    if (!answer) await h.sync();
  }
  assert.ok(answer, "it is asked, and has a route to ask for");
  assert.equal(h.act("switchProgram", "off").ok, true);
  answer();
  for (let i = 0; i < 20; i++) {
    await h.sync();
    h.step(0.5);
  }
  assert.deepEqual([h.trial.program, h.slot.stats.commands], [0, 0], "its answer is nobody's any more");
});

test("a route setting that is restarted comes up knowing nothing of before: its program is asked with what reaches it then, not with what it was told before it went down", () => {
  for (const seed of [3, 4]) {
    const inner = makeFiller("route-setting", "timetable"), asked = [];
    const filler = {
      id: "timetable", title: "By the timetable", start: (h) => inner.start(h),
      decide(o) {
        asked.push(o);
        return inner.decide(o);
      },
    };
    const g = new RouteSettingGame({ seed, filler, people: false, fault: { kind: "program-down", at: 600 } }), book = new RouteSettingPlayer();
    // the requests the timetable system has released, second by second
    const released = new Map();
    let up = null, before = null;
    while (!g.over && g.t < 2400) {
      book.hands(g);
      const sys = g.it.system("route-setting"), was = sys.condition;
      if (was === "running" && up == null) before = asked.at(-1);
      g.step(0.5);
      released.set(Math.round(g.t), new Set(g.requests().map((q) => q.id)));
      if (was === "down" && sys.condition === "running") up ??= g.t;
    }
    assert.ok(up > 660 && before.requests.length > 0, `seed ${seed}: it went down with requests released, and was up again at ${up}`);
    // what it is told of in its first seconds is what the timetable system said a moment ago, none of it from before
    const recent = (t) => new Set([0, 1, 2, 3, 4].flatMap((d) => [...(released.get(Math.round(t) - d) ?? [])]));
    for (const o of asked.filter((x) => x.t >= up && x.t < up + 8)) {
      const old = o.requests.map((q) => q.id).filter((id) => !recent(o.t).has(id));
      assert.deepEqual(old, [], `seed ${seed}, at ${o.t}: asked with a request of before the restart`);
    }
    assert.deepEqual(g.result().stuck, []);
  }
});

test("a slow program and a silent one: routes come late or not at all, the desk shows it, and a restart of the route setting heals it", () => {
  for (const kind of ["program-slow", "program-down"]) {
    const g = new RouteSettingGame({ seed: 4, fault: { kind, at: 800 }, lead: 60, program: "timetable" });
    run(g, null, 1000);
    const sys = g.it.system("route-setting");
    assert.equal(sys.condition, FAULTS[kind].condition);
    assert.ok(g.irregulars.some((x) => x.kind === "program-silent"), `${kind}: told at the desk`);
    const box = g.view().sketch.items.find((it) => it.id === "system-route-setting");
    assert.ok(box.alert && box.menu.some((m) => m.name === "restart" && !m.disabled));
    g.act("restart", "route-setting");
    assert.equal(g.it.queue.filter((m) => m.kind === "route-command").length, 0, "what it still had to say is gone with it");
    run(g, new RouteSettingPlayer());
    assert.ok(g.result().stuck.length === 0 && sys.condition === "running", kind);
  }
  // nothing was wrong: a restart costs the routes of its time, and the product owner's patience
  const g = new RouteSettingGame({ seed: 4, fault: false });
  run(g, null, 500);
  g.act("restart", "route-setting");
  assert.ok(g.patience("owner") < MOOD.start);
  assert.ok(!g.outbox.some((m) => m.flow === "incident-report"));
});

test("a train taken out of the program is the signaller's: no request is released for it; a connection kept by hand costs the product owner and saves the platform", () => {
  const g = new RouteSettingGame({ seed: 1, fault: false, lead: 60, program: "timetable" });
  run(g, null, 860);
  assert.ok(g.requests().some((q) => q.train === "RB 34") || g.trains.find((x) => x.id === "RB 34").state !== "gone");
  assert.equal(g.act("takeOver", "RB 34").ok, true);
  assert.equal(g.act("takeOver", "RB 34").ok, false);
  assert.equal(g.act("takeOver", "RB 99").ok, false);
  assert.ok(!g.requests().some((q) => q.train === "RB 34"));
  assert.equal(g.patience("owner"), MOOD.start + MOOD.take);
  run(g, new Keeper(), 1400);
  const rb34 = g.trains.find((x) => x.id === "RB 34"), rb33 = g.trains.find((x) => x.id === "RB 33");
  assert.ok(rb34.departed >= rb33.arrived + TRANSFER_SAME_S, "RB 34 left when the passengers of RB 33 had changed");
  assert.equal(g.connections().find((c) => c.to === "RB 34").kept, true);
  assert.ok(g.account().routes_hand >= 1 && g.patience("owner") < MOOD.start + MOOD.take);
  // left alone, RB 34 leaves at its time and the connection is missed
  const h = run(new RouteSettingGame({ seed: 1, fault: false, lead: 60, program: "timetable" }), new Answers());
  assert.equal(h.connections().find((c) => c.to === "RB 34").kept, false);
  assert.ok(h.patience("platform") < g.patience("platform"));
  assert.equal(g.act("handBack", "RB 34").ok, true);
  assert.equal(g.act("handBack", "RB 34").ok, false);
});

test("the three on the phone: each phones below their mark, once; an explanation is taken or not by the seed; a promise helps now and binds", () => {
  // the station supervisor phones after the first missed connection
  const g = new RouteSettingGame({ seed: 1, fault: false, lead: 60, program: "timetable" });
  run(g, null, 930);
  const call = g.open.find((d) => d.id === "call-platform");
  assert.ok(call, `platform at ${g.patience("platform")}`);
  assert.match(call.title, /^K\. Ammer, station supervisor, on platform 2, is on the phone: “RB 34 left/);
  assert.deepEqual(call.options.map((o) => o.id), ["promise", "explain", "sorry"]);
  assert.equal(call.fallback, "sorry");
  const before = g.patience("platform");
  g.act("decide", "call-platform", "promise");
  assert.equal(g.patience("platform"), before + MOOD.promise);
  assert.deepEqual(g.promises.map((p) => [p.to, p.kind, p.train, p.kept]), [["platform", "platform", "RB 35", null]]);
  // nobody keeps it: RB 36 leaves without the passengers of RB 35
  run(g, new Answers());
  assert.equal(g.promises[0].kept, false);
  assert.ok(g.violations.some((v) => v.rule === "promise" && v.severity === 2));
  assert.ok(g.irregulars.some((x) => x.kind === "promise-broken" && x.who === PEOPLE.platform.name));
  assert.ok(!g.open.some((d) => d.id === "call-platform"), "once");
  // an explanation: taken on some mornings and not on others
  const taken = SEEDS.map((seed) => {
    const h = new RouteSettingGame({ seed, fault: false, lead: 60, program: "timetable" });
    run(h, new Answers({ call: "explain" }));
    return h.logs.some((l) => /Write it into the trial's log/.test(l.text));
  });
  assert.ok(taken.some(Boolean) && taken.some((x) => !x), String(taken));
});

test("hands off: the product owner counts what is done by hand while the systems run, asks for a number of minutes, and a promise broken costs", () => {
  const g = new RouteSettingGame({ seed: 2, fault: false, lead: 60, program: "timetable" });
  run(g, null, 400);
  for (const tr of ["RB 33", "RB 34", "GZ 49"]) g.act("takeOver", tr);
  const call = g.open.find((d) => d.id === "call-owner");
  assert.ok(call, `owner at ${g.patience("owner")}`);
  assert.deepEqual([call.scale.min, call.scale.max, call.scale.unit, call.options.map((o) => o.id), call.fallback], [0, 10, "min", ["explain"], 0]);
  const before = g.patience("owner");
  g.act("decide", "call-owner", 4);
  assert.ok(g.patience("owner") > before);
  assert.equal(g.promises[0].kind, "hands-off");
  assert.equal(Math.round(g.promises[0].until - g.t), 240);
  // a hand on a train that does not stand, inside the promise: broken
  g.act("takeOver", "RB 35");
  assert.equal(g.promises[0].kept, false);
  assert.ok(g.violations.some((v) => v.rule === "promise"));
  // kept: nothing is touched until it is over
  const h = new RouteSettingGame({ seed: 2, fault: false, lead: 60, program: "timetable" });
  run(h, null, 400);
  for (const tr of ["RB 33", "RB 34", "GZ 49"]) h.act("takeOver", tr);
  for (const tr of ["RB 33", "RB 34", "GZ 49"]) h.act("handBack", tr);
  h.act("decide", "call-owner", 2);
  run(h, null, h.t + 125);
  assert.equal(h.promises[0].kept, true);
  // no minutes: no promise, and little goodwill
  const k = new RouteSettingGame({ seed: 2, fault: false, lead: 60, program: "timetable" });
  run(k, null, 400);
  for (const tr of ["RB 33", "RB 34", "GZ 49"]) k.act("takeOver", tr);
  k.act("decide", "call-owner", 0);
  assert.equal(k.promises.length, 0);
});

test("at the end of somebody's patience: the product owner writes the trial off, the dispatcher orders the program off, and it stays off", () => {
  // everything by hand, all morning: the trial says nothing
  const g = new RouteSettingGame({ seed: 5, fault: false, lead: 60, program: "timetable" });
  g.act("switchProgram", "off");
  assert.equal(g.act("switchProgram", "off").ok, false);
  const pilot = new Answers({ call: "sorry" });
  run(g, pilot);
  assert.ok(g.acted.has("owner"), `owner at ${g.patience("owner")}`);
  assert.ok(g.irregulars.some((x) => x.kind === "acted" && x.who === PEOPLE.owner.name));
  const trial = g.objectives().find((p) => p.id === "trial");
  assert.ok(trial.value <= 0.1, `what the trial can say: ${trial.value}`);
  assert.ok(g.result().stuck.length === 0, "by hand, the trains get through");
  // the dispatcher's patience at its end: the program is off by order, and cannot be switched on again
  const h = new RouteSettingGame({ seed: 5, fault: false });
  run(h, null, 300);
  h._mood("dispatcher", -80);
  h.step(0.5);
  assert.ok(h.acted.has("dispatcher") && !h.auto && h.offBy === "dispatcher");
  assert.equal(h.act("switchProgram", "on").ok, false);
  assert.equal(h.view().actions.find((a) => a.name === "switchProgram").disabled, "It is off by order.");
  // (routes by hand under that order are nobody's complaint)
  const owner = h.patience("owner");
  run(h, new RouteSettingPlayer(), 600);
  assert.equal(h.patience("owner") >= owner, true);
});

test("the score counts the one who is worst off most; a morning good for two of three does not get full marks", () => {
  const g = run(new RouteSettingGame({ seed: 6 }), new RouteSettingPlayer()), parts = g.objectives();
  assert.equal(parts.reduce((s, p) => s + p.weight, 0), 100);
  assert.deepEqual(parts.map((p) => p.id), ["delay", "passengers", "people", "trial", "rules"]);
  const a = g.account(), people = parts.find((p) => p.id === "people");
  const mean = Object.values(a.patience).reduce((s, v) => s + v, 0) / 3;
  assert.equal(people.value, (0.6 * a.lowest + 0.4 * mean) / 100);
  assert.ok(a.lowest < 80 && people.value < mean / 100, "the platform paid for the hands-off morning");
  assert.match(parts.find((p) => p.id === "trial").note, /^the program set \d+ of \d+ routes/);
});

test("what it is told and what it tells: a dispatcher's order is kept by the program; its notices and its account are given", () => {
  const g = new RouteSettingGame({ seed: 1, fault: false, lead: 60, program: "timetable", wired: ["dispatching-order", "delay-notice"] });
  run(g, null, 700);
  // RB 34 waits for the passengers of RB 33, at most 6 minutes
  g.receive({ flow: "dispatching-order", from: "train-dispatcher", t: g.t, payload: { hold: "RB 34", for: "RB 33", minutes: 6 } });
  run(g, new Answers());
  assert.equal(g.connections().find((c) => c.to === "RB 34").kept, true, "the timetable system releases no way out while the order holds");
  assert.equal(g.account().routes_hand, 0);
  assert.ok(g.outbox.some((m) => m.flow === "delay-notice" && m.payload.train === "RB 34" && m.payload.stage === "departed"));
  g.finish();
  const rep = g.outbox.findLast((m) => m.flow === "performance-report").payload;
  assert.deepEqual([rep.kind, rep.trains, rep.program, rep.routes_hand], ["operations", 9, "timetable", 0]);
  // its ports are flows its role has in the catalogue
  const role = JSON.parse(readFileSync(join(ROOT, "web", "game", "roles", "roles.json"), "utf8")).roles.find((r) => r.id === RouteSettingGame.role);
  for (const f of RouteSettingGame.gives) assert.ok(f.flow === "performance-report" || role.gives.some((x) => x.flow === f.flow), f.flow);
});

test("its view: what a page offers are its moves; the panel has the trains where the describer has them and the six systems with their moves", () => {
  const g = new RouteSettingGame({ seed: 1 });
  run(g, new Answers(), 420);
  const v = g.view();
  for (const a of v.actions) assert.ok(Object.hasOwn(RouteSettingGame.actions, a.name), a.name);
  assert.deepEqual(v.figures.slice(2, 5).map((f) => f.label), ["IT", "Dispatcher", "Platform"]);
  assert.deepEqual(v.figures.slice(5).map((f) => f.asset), ["interlocking", "describer", "timetable", "route-setting", "dispatching", "passenger-information"].map((id) => `system-${id}`), "every system's condition is a figure on its box");
  assert.deepEqual(v.tables.map((t) => t.id), ["trains", "systems", "requests", "people", "routes"]);
  assert.equal(v.tables[0].window, true);
  assert.equal(v.tables.find((t) => t.id === "systems").rows.length, 6);
  const items = v.sketch.items, systems = items.filter((it) => it.id?.startsWith("system-"));
  assert.equal(systems.length, 6);
  assert.deepEqual(systems.find((it) => it.id === "system-route-setting").menu.map((m) => m.name), ["restart", "switchProgram", "chooseProgram"]);
  assert.ok(!systems.find((it) => it.id === "system-interlocking").menu, "the interlocking is nobody's to restart");
  const trains = items.filter((it) => it.id?.startsWith("train-"));
  assert.ok(trains.length >= 1 && trains.every((it) => it.menu[0].name === "takeOver"));
  for (const it of items.filter((x) => x.menu)) for (const m of it.menu) assert.ok(Object.hasOwn(RouteSettingGame.actions, m.name), `${it.id}: ${m.name}`);
  assert.ok(v.sketch.height > 300 && /six systems/.test(v.sketch.label));
  // what the program is told is plain JSON, as a program outside would get it
  const hello = helloOf(g.trains), o = g.observation();
  assert.deepEqual(JSON.parse(JSON.stringify({ hello, o })), { hello, o });
  assert.equal(hello.blocks.length, 7);
  assert.equal(hello.routes.length, STATION.routes.length);
  assert.deepEqual(Object.keys(o), ["t", "trains", "requests", "routes", "occupied", "locked", "closed", "refused"]);
});

test("the mission On trial: sound, with a place and a story whose lines the game can answer; passed by the computer, not by nobody", () => {
  const doc = JSON.parse(readFileSync(join(ROOT, "web", "game", "missions", "on-trial.json"), "utf8"));
  assert.deepEqual(validateMission(doc, GAMES, { places: ["signal-box"] }), []);
  assert.match(doc.text, /What you practise: supervising an automation/);
  assert.ok(doc.debrief.length >= 4);
  const on = doc.story.filter((l) => l.on).map((l) => l.on);
  for (const kind of on) assert.ok(RouteSettingGame.irregularities.includes(kind), kind);
  for (const kind of ["unnumbered", "program-silent", "ghost-route", "wrong-train", "early-route", "connection-missed", "held-at-entry"]) assert.ok(on.includes(kind), `a line on ${kind}`);
  // every placeholder of a line is a word the game gives with that irregularity
  const words = { "held-at-entry": ["train", "signal", "track"], unnumbered: ["track"], "program-silent": ["s"], "ghost-route": ["train", "route"], "wrong-train": ["train", "meant", "route"], "early-route": ["train", "route", "min"], "connection-missed": ["train", "feeder"], "wrong-track": ["train", "track", "plan"], followed: ["train", "slow", "min"], acted: ["who", "what"] };
  for (const l of doc.story.filter((x) => x.on)) for (const [, w] of l.say.matchAll(/\{(\w+)\}/g)) assert.ok(words[l.on]?.includes(w), `${l.on}: {${w}}`);
  for (const seed of [1, 2, 3, 4, 5]) assert.ok(testRun(doc, GAMES, { seed }).result.passed, `seed ${seed}`);
  const s = play(doc, { seed: 2, seats: { "signaller-electronic": "human" } }).start();
  while (!s.over) s.step(10);
  assert.equal(s.result().passed, false, "a person who does nothing does not pass");
});
