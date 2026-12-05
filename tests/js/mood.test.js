// The mood in the loops: it is not only shown. What a trip does to a person's mood is remembered with
// the way and the mode and weighed in the next choice (core/modes.js, sims/town.js); a person has one
// mood, at the stop and on the bike too; who has lost it at a stop gives up waiting
// (sims/passengers.js); a market visitor who has had enough goes home (sims/market.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import {
  CALM, DEFAULT_TASTE, GIVE_UP, HAD_ENOUGH, MODE_TABLE, TripMemory, createWorld, modeSettings, moodCost, validateLayout, registry, withLayers,
} from "../../web/arail/index.js";
import { ROOT } from "./helpers.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} is not within ${tol} of ${b}`);
const simOf = (w, type) => w.simulations.find((s) => s.constructor.type === type);

/** A town along a street: houses in the west, an office 600 m to the east, a bus line between them, bikes. */
function layout(town = {}, { cycling = true, more = [] } = {}) {
  const house = (id, x, extra = {}) => ({ id, type: "building", name: id, position: [x, 260], width_m: 30, depth_m: 12, floors: 5, use: "residential", ...extra });
  return {
    scale: 87,
    objects: [
      { id: "street", type: "road", name: "Lange Straße", points: [[-3000, 0], [10000, 0]], profile: "bike-lanes" },
      house("home-1", 0), house("home-2", 700), house("home-3", 1400),
      house("office", 7000, { use: "work", floors: 6, width_m: 50 }),
      house("shop", 2600, { use: "shop", floors: 1, width_m: 30 }),
      { id: "stop-a", type: "bus-stop", name: "Siedlung", road: "street", position: [700, 0], side: "both" },
      { id: "stop-b", type: "bus-stop", name: "Kontor", road: "street", position: [6800, 0], side: "both" },
      { id: "line-1", type: "bus-line", name: "Line 1", number: "1", stops: ["stop-a", "stop-b"], headway_s: 60 },
      ...more,
    ],
    simulations: [{ type: "passengers", base_rate: 0 }, { type: "town", people_per_100: 40, walk_max_m: 100, ...town }, ...(cycling ? [{ type: "cycling", riders_per_km: 0 }] : [])],
    clock: { start: "05:30", factor: 12 },
  };
}

/** Run a world until the clock shows `hours` (of the same day), calling `each` after every step; it ends the run by returning something. */
function runUntil(world, hours, each = null) {
  world.speed = 2.5;
  let guard = 0;
  while (world.clock.minutes < hours * 60 && guard++ < 4e5) {
    world.step(0.1);
    if (each?.()) return;
  }
}

test("the test town is a valid layout", () => {
  assert.deepEqual(validateLayout(layout(), registry), []);
});

test("what a trip did to the mood is remembered with the way and the mode, and has its price in the choice", () => {
  const cellOf = MODE_TABLE.find((r) => r.key === "everybody").cells.mood;
  assert.deepEqual([cellOf.default, cellOf.unit, DEFAULT_TASTE.everybody.mood], [20, "min", 20]);
  assert.equal(CALM, 0.85);
  const m = new TripMemory();
  assert.equal(moodCost(m.of("home>office", "transit")), 0, "nothing before the first trip");
  // left behind and a long wait: half the mood gone on each trip
  m.learn("home>office", "transit", 1.4, true, 0.3, -0.5);
  near(m.of("home>office", "transit").mood, -0.15, 1e-9, "the last trip counts three tenths");
  near(moodCost(m.of("home>office", "transit")), 3, 1e-9, "dearer by the mood it cost × 20 min");
  for (let i = 0; i < 30; i++) m.learn("home>office", "transit", 1.4, true, 0.3, -0.5);
  near(moodCost(m.of("home>office", "transit")), 10, 0.01, "a mode that costs half the mood every time: 10 min dearer");
  // a memory may hold a gain too, which counts as cheaper (the town's trips only cost: see below); another way knows nothing of it
  m.learn("home>office", "walk", 1, false, 0.3, 0.1);
  assert.ok(moodCost(m.of("home>office", "walk")) < 0);
  assert.equal(moodCost(m.of("home>shop", "transit")), 0);
  // what is no mood is none; more than the whole mood cannot be lost
  m.learn("home>shop", "bike", 1, false, 0.3, NaN);
  assert.equal(m.of("home>shop", "bike").mood, 0);
  m.learn("home>shop", "car", 1, false, 1, -7);
  assert.equal(m.of("home>shop", "car").mood, -1);
  // a layout sets what the mood counts; 0: it is only shown
  assert.equal(moodCost({ mood: -0.5 }, modeSettings({ everybody: { mood: 0 } })), 0);
  assert.equal(moodCost({ mood: -0.5 }, modeSettings({ everybody: { mood: 40 } })), 20);
});

test("the town: a mode that cost a person mood on a way is dearer the next time, and chosen less", () => {
  const world = createWorld(layout(), { seed: 5 });
  world.step(0.1);
  const t = simOf(world, "town");
  const a = t.agents.find((x) => x.memory && x.role !== "visitor");
  const options = () => [{ mode: "walk", parts: { walk: 9 }, plan: 9 }, { mode: "transit", parts: { walk: 2, wait: 1, ride: 2, eur: 0.6 }, plan: 5, bus: {} }];
  const cost = (mode) => {
    const o = options();
    t._choose(a, "home>office", o);
    return o.find((x) => x.mode === mode).cost;
  };
  const calm = cost("transit"), walk = cost("walk");
  for (let i = 0; i < 30; i++) a.memory.learn("home>office", "transit", 1, false, 0.3, -0.4);
  const habit = a.memory.last("home>office") === "transit" ? DEFAULT_TASTE.everybody.habit : 0;
  near(cost("transit") + habit, calm + 0.4 * DEFAULT_TASTE.everybody.mood, 0.01, "8 min dearer");
  assert.equal(cost("walk"), walk, "the other modes cost what they did");
  // over many mornings the bus is taken less often by those it annoyed
  const taken = (annoyed) => {
    let n = 0;
    for (const x of t.agents.filter((y) => y.memory).slice(0, 60)) {
      x.memory.ways.clear();
      if (annoyed) for (let i = 0; i < 30; i++) x.memory.learn("a>b", "transit", 1, false, 0.3, -0.6);
      x.memory.ways.get("a>b")?.modes && (x.memory.ways.get("a>b").last = null);
      for (let day = 0; day < 20; day++) {
        x.next = day;
        if (t._choose(x, "a>b", options()).mode === "transit") n++;
      }
    }
    return n;
  };
  const before = taken(false), after = taken(true);
  assert.ok(before > 60 && after < before * 0.75, `the bus on ${before} of 1200 mornings, on ${after} once it costs mood`);
  // the card says so
  const card = t.describeAgent(t.agents.find((x) => x.memory?.ways.size));
  assert.ok(card.sections.find((s) => s.title === "Learned on its ways").lines.some((l) => / · it costs mood$/.test(l)), JSON.stringify(card.sections));
});

test("one mood a person: it goes to the stop and comes back, and a trip records what it did to it", () => {
  const world = createWorld(layout({ bus_share: 1 }, { cycling: false }), { seed: 5 });
  world.step(0.1);
  const t = simOf(world, "town"), pax = simOf(world, "passengers");
  let seen = 0;
  runUntil(world, 9, () => {
    for (const a of t.agents) {
      const p = a.person;
      if (!p || p.seen) continue;
      p.seen = true;
      seen++;
      // it came to the stop in the mood it had (people getting off come in theirs)
      if (p.state === "arriving") near(p.mood, a.mood ?? CALM, 0.02, `${a.name} at the stop`);
    }
  });
  assert.ok(seen > 20, `${seen} people of the town at the stops`);
  const rode = t.tripLog.filter((r) => r.mode === "transit" && r.end === "arrived" && !r.along);
  assert.ok(rode.length > 10, `${rode.length} trips by bus`);
  for (const r of rode) assert.ok(Number.isFinite(r.felt) && Number.isFinite(r.mood0) && Math.abs(r.felt) <= 1, JSON.stringify(r));
  assert.ok(new Set(rode.map((r) => r.felt)).size > 3, "the stop does something to the mood: not every trip the same");
  // waiting costs a little mood, more the longer it takes; the relief of getting on does not count as a gain
  assert.ok(rode.every((r) => r.felt <= 0.001 && r.low <= r.mood0) && rode.some((r) => r.felt < -0.02), rode.map((r) => r.felt).join(" "));
  const split = t.modalSplit();
  near(split.mood.transit, rode.reduce((s, r) => s + r.felt, 0) / rode.length, 0.02, "the mean of what the bus did to the mood");
  // remembered with the way and the mode
  const rider = t.agents.find((a) => [...(a.memory?.ways.values() ?? [])].some((w) => w.modes.transit?.mood));
  assert.ok(rider, "somebody remembers what the bus did to their mood");
  // the CSV says it, in hundredths of the mood
  const csv = t.tripsCSV().split("\n");
  const col = csv[0].split(",").indexOf("mood");
  assert.ok(col > 0 && csv.slice(1).some((l) => /^-?\d+$/.test(l.split(",")[col])));
  assert.ok(pax, "with the passenger simulation");
});

test("what a trip did to the mood: its worst moment and its end against its start, the whole way from calm to furious as −1; time that heals is no merit of the mode", () => {
  const world = createWorld(layout({}, { cycling: false }), { seed: 5 });
  world.step(0.1);
  const t = simOf(world, "town"), a = t.agents.find((x) => x.memory);
  const felt = (mode, mood0, low, end, more = {}) => {
    const r = { mode, planned: 5, expected: 5, minutes: 5 * world.clock.factor, parts: { walk: 0, wait: 0, doors: 0, ride: 0, car: 0, bike: 0 }, plannedParts: {}, start: 480, way: "home>test", mood0, low, ...more };
    a.mood = end;
    t._learn(a, r);
    return r.felt;
  };
  // from calm to furious, and furious to the end: the whole mood, whatever the cell `mood` then makes of it
  assert.equal(felt("transit", CALM, 0, 0), -1);
  near(moodCost({ mood: -1 }), 20, 1e-9, "the cell's 20 min, as its help says");
  // half the way down at the worst, calm again at the end: a quarter
  near(felt("transit", CALM, CALM / 2, CALM), -0.25, 0.001);
  // nothing happened: nothing; better than calm at the end (the relief of getting on) is calm
  assert.equal(felt("transit", CALM, CALM, 1), 0);
  // set out in a bad mood, which came back on the way: that is the time, not the mode, on foot as by car
  assert.equal(felt("walk", 0.6, 0.6, 0.8), 0);
  assert.equal(felt("car", 0.6, 0.6, 0.6), 0);
  // and a worst moment is not made good by the mood coming back after it
  near(felt("walk", 0.6, 0.3, 0.8), -0.3 / 2 / CALM, 0.001);
  // a trip that went badly (a jam) costs mood after it, and is weighed by `bad`: not a second time here
  a.mood = CALM;
  const jam = { mode: "car", planned: 5, expected: 5, minutes: 15 * world.clock.factor, driveRatio: 3, parts: { walk: 0, wait: 0, doors: 0, ride: 0, car: 15 * world.clock.factor, bike: 0 }, plannedParts: {}, start: 480, way: "home>test", mood0: CALM, low: CALM };
  t._learn(a, jam);
  assert.deepEqual([jam.bad, jam.felt], [true, 0]);
  near(a.mood, CALM - 0.2, 1e-9);
});

test("at a stop: one of the town whose mood is gone gives up at once, walks, and remembers the bus badly; not for a train", () => {
  const world = createWorld(layout({ bus_share: 1 }, { cycling: false }), { seed: 5 });
  world.step(0.1);
  const t = simOf(world, "town");
  let a = null;
  runUntil(world, 9, () => {
    a ||= t.agents.find((x) => x.state === "stop" && !x.with && x.person?.state === "waiting" && x.trip?.legs[x.trip.leg]?.type === "wait" && x.record?.way) ?? null;
    return a;
  });
  assert.ok(a, "somebody of the town waits for the bus");
  const record = a.record, waited = world.time - a.waitSince;
  assert.ok(waited < (20 * 60) / world.clock.factor && !t._impatient(a), "it has waited less than the 20 clock minutes everybody waits");
  // a train is worth waiting for, whatever the mood; so is a line that comes rarely
  a.person.mood = 0.05;
  const leg = a.trip.legs[a.trip.leg];
  leg.train = true;
  assert.equal(t._impatient(a), false, "for a train it waits on");
  delete leg.train;
  const headway = t._headway;
  t._headway = () => 3600;
  assert.equal(t._impatient(a), false, "a bus an hour is worth the wait");
  t._headway = headway;
  // a disruption, a crowd: its mood at the stop is gone
  assert.equal(t._impatient(a), true);
  // the stop counts it with those who gave up waiting, like the other passengers; a change of platform is not counted
  const pax = simOf(world, "passengers"), crowd = pax.crowds.get(leg.area), gave = crowd.stats.gaveUp;
  world.step(0.1);
  assert.equal(a.person.state, "leaving");
  assert.equal(crowd.stats.gaveUp, gave + 1, "counted at the stop");
  const other = pax.enter(leg.area, { agent: {}, anyDock: true });
  assert.equal(pax.release(other), true);
  assert.equal(crowd.stats.gaveUp, gave + 1, "leaving for another reason is not giving up");
  for (let i = 0; i < 4000 && a.record === record; i++) world.step(0.1);
  assert.equal(record.gaveUp, true, "it gave up waiting and walked");
  assert.deepEqual([record.end, record.mode, record.bad], ["arrived", "transit", true]);
  // (its worst moment and its end against its start: the mood came back on the walk, and the outcome, −0.2, is not in it: that is `bad`)
  assert.ok(record.low < 0.1 && record.felt <= -0.4 && record.felt >= -0.55, `the worst moment ${record.low}, remembered as ${record.felt}`);
  const own = a.memory.of(record.way, "transit");
  assert.ok(own.mood < -0.1 && moodCost(own) > 2, `the bus counts ${moodCost(own).toFixed(1)} min dearer on this way, besides the bad trip`);
  assert.ok(t.modalSplit().mood.transit < 0);
  // and its mood passes while it is at work: the next trip begins calm
  assert.ok(a.mood < CALM);
  for (let i = 0; i < 3000 && a.record == null && a.mood !== CALM; i++) world.step(0.1);
  assert.ok(a.record != null || a.mood === CALM, `calm again: ${a.mood}`);
});

test("the others at a stop: who has lost their mood gives up and leaves; the stop counts them", () => {
  assert.deepEqual({ ...GIVE_UP }, { below: 0.1, per_s: 0.02 });
  const world = createWorld({
    objects: [{ id: "p1", type: "platform", from: [0, 0], to: [800, 0], width_mm: 60, sides: "both" }],
    simulations: [{ type: "passengers", base_rate: 0.2 }],
    clock: { start: "10:00", profiles: false },
  }, { seed: 4 });
  const pax = simOf(world, "passengers");
  const area = world.stopAreas()[0];
  // with trains, people get on long before their mood is gone
  for (let i = 0; i < 3000; i++) world.step(0.1);
  assert.equal(pax.stats(area.id).gaveUp, 0, "nobody gives up while the trains run");
  world.disruptions.start({ type: "cancellation", target: "p1", params: { minutes: 600 } });
  let most = 0, low = 1;
  for (let i = 0; i < 6000; i++) {
    world.step(0.1);
    const c = pax.crowds.get(area.id);
    most = Math.max(most, c.people.length);
    for (const p of c.people) if (p.state === "waiting") low = Math.min(low, p.mood);
  }
  const st = pax.stats(area.id);
  assert.ok(st.gaveUp > 10, `${st.gaveUp} gave up waiting for a train that never came`);
  assert.ok(most < 140, `the platform does not fill up to its limit: ${most} at most`);
  assert.ok(low < GIVE_UP.below, "they waited until their mood was gone");
  // an agent is its owner's: it stays, whatever its mood
  const p = pax.enter(area.id, { agent: { name: "S. Fink" }, mood: 0.02 });
  for (let i = 0; i < 3000; i++) world.step(0.1);
  assert.ok(pax.crowds.get(area.id).people.includes(p) && p.state === "waiting", "the agent still waits");
});

test("a rider of the town sets out in the person's mood and brings back what the ride did to it", () => {
  const world = createWorld(layout({ bus_share: 0, car_share: 0, modes: { bike: { constant: -40, own: 1 } } }), { seed: 5 });
  world.step(0.1);
  const t = simOf(world, "town"), cyc = simOf(world, "cycling");
  let rider = null;
  runUntil(world, 8, () => {
    rider ||= cyc.riders.find((r) => r.owner);
    if (rider && rider.mood === CALM && cyc.riders.includes(rider)) rider.mood = 0.4; // somebody got in its way
  });
  assert.ok(rider, "somebody of the town rides a bike");
  const owner = rider.owner, trip = owner.trips.find((r) => r.mode === "bike");
  assert.ok(trip, "the ride is a trip of its own");
  assert.ok(trip.felt < -0.1, `the ride cost mood: ${trip.felt}`);
  assert.ok(moodCost(owner.memory.of(trip.way, "bike")) > 0, "and the bike counts as dearer on that way");
  // a rider in a good mood keeps it; anger passes up to calm
  const r2 = cyc.ride({ person: owner, from: [0, 100], to: [6000, 100], mood: 0.97, onArrive: () => {} });
  assert.equal(r2.mood, 0.97);
  for (let i = 0; i < 50; i++) world.step(0.1);
  assert.equal(r2.mood, 0.97);
  r2.mood = 0.5;
  for (let i = 0; i < 50; i++) world.step(0.1);
  assert.ok(r2.mood > 0.5 && r2.mood <= CALM);
});

test("the market: a visitor who has had enough of the queues leaves what they still wanted and goes home", () => {
  assert.equal(HAD_ENOUGH, 0.5);
  const lab = JSON.parse(readFileSync(join(ROOT, "web/layouts/ebl-lab.json"), "utf8"));
  const world = createWorld(withLayers(lab, ["wintermarkt", "market-visitors"]));
  world.setTime("18:00");
  for (let t = 0; t < 30; t += 0.1) world.step(0.1);
  const market = simOf(world, "market");
  const v = market.visitors.find((x) => x.state === "market" && x.profile.age !== "child");
  market._leaveQueues(v);
  market._leaveTable(v);
  v.task = null;
  v.plan = ["drink", "food", "ride"];
  v.mood = HAD_ENOUGH - 0.05;
  const early = market.marketStats().early;
  world.step(0.1);
  assert.deepEqual(v.plan, [], "nothing more is wanted");
  assert.deepEqual(v.left, ["drink", "food", "ride"]);
  assert.equal(v.task?.type, "leave", "on the way to the gate");
  assert.equal(market.marketStats().early, early + 1, "counted with those who left early");
  assert.ok(market.describeAgent(v).rows.some((r) => r[0] === "Had enough" && /a hot drink · something to eat · a ride/.test(r[1])));
  // the square's card counts them
  const card = { rows: [] };
  market.describeObject(world.getObject(v.venue), card);
  assert.deepEqual(card.rows.find((r) => r[0] === "Had enough today"), ["Had enough today", `${early + 1} ${early + 1 === 1 ? "person" : "people"}`]);
  // in a good mood the plan is kept: the next thing to do is taken from it, the rest still wanted
  const w = market.visitors.find((x) => x !== v && x.state === "market" && x.profile.age !== "child");
  assert.ok(w, "another visitor on the square");
  market._leaveQueues(w);
  market._leaveTable(w);
  w.task = null;
  w.plan = ["drink", "food", "ride"];
  w.mood = HAD_ENOUGH;
  world.step(0.1);
  assert.ok(!w.left, "nothing is given up");
  assert.ok(w.plan.length >= 2 && w.task?.type !== "leave", "the plan is kept, and its next thing begun");
  assert.equal(market.marketStats().early, early + 1, "and nobody else is counted");
  // in a queue the mood goes: out of the queue (it is shorter for it), and home without what was queued for
  assert.equal(w.task.type, "queue", "in a queue for the drink");
  const stall = market._stall(w.task.stall), behind = stall.queue.indexOf(w);
  if (behind === 0) stall.queue.unshift({ pos: [0, 0] }); // (not the one at the counter)
  const long = stall.queue.length;
  w.mood = HAD_ENOUGH - 0.01;
  world.step(0.1);
  assert.ok(!stall.queue.includes(w) && stall.queue.length <= long - 1, "the queue is shorter");
  assert.deepEqual(w.left, ["drink", "food", "ride"]);
  assert.deepEqual(w.plan, []);
  world.step(0.1);
  assert.equal(w.task?.type, "leave");
  assert.equal(market.marketStats().early, early + 2);
  // every queue for the next thing full, and that was too much: the rest is left too
  const u = market.visitors.find((x) => x !== v && x !== w && x.state === "market" && x.profile.age !== "child");
  assert.ok(u, "a third visitor");
  market._leaveQueues(u);
  market._leaveTable(u);
  const venue = market.venues().find((x) => x.id === u.venue);
  for (const o of venue.stalls) {
    const q = market._stall(o.id).queue;
    while (q.length < 12) q.push({ pos: [0, 0] });
  }
  u.plan = ["drink", "food"];
  u.mood = HAD_ENOUGH + 0.02;
  assert.equal(market._nextTask(u, venue), null, "no queue is joined after the full ones");
  assert.deepEqual(u.left, ["drink", "food"]);
  assert.equal(market.marketStats().early, early + 3);
});
