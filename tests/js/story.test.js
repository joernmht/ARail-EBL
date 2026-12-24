// Stories (web/arail/core/story.js): steps to click through, with Back, Next, Play and a jump to any
// step that always give the same picture; a closure of one track of a platform (core/disruptions.js);
// the maintenance story of the infrastructure (web/arail/infra/story.js) on Bf Neustadt (the survey).
import assert from "node:assert/strict";
import test from "node:test";

import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  Camera, Car, MaintenanceStory, MaintenanceVan, Registry, Story, VAN, VAN_TRIES, View, createWorld, layoutPlugins, loadPlugins, registerBuiltins, registry, storyOf, validateLayout, withLayers,
} from "../../web/arail/index.js";
import { polylineAt } from "../../web/arail/core/math.js";
import { readJSON, ROOT } from "./helpers.js";

const NEUSTADT = readJSON("web/layouts/ebl-neustadt.json");
const INFRA = withLayers(NEUSTADT, ["infrastructure"]);
await loadPlugins(layoutPlugins(INFRA), pathToFileURL(join(ROOT, "web/layouts/ebl-neustadt.json")).href);

const frames = (world, n, dt = 0.1) => {
  for (let i = 0; i < n; i++) world.step(dt);
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A canvas context that records the calls made. */
function recordingContext(width = 1280, height = 720) {
  const log = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key === "canvas") return { width, height };
      if (key === "measureText") return (s) => ({ width: 7 * String(s).length });
      if (/^create\w*Gradient$/.test(key)) return () => ({ addColorStop() {} });
      if (key in target) return target[key];
      return (...args) => log.push({ call: key, args });
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
  });
  return { ctx, log };
}

/** A virtual view looking straight down at a layout point (mm) from `d` mm. */
function topView(ctx, [x, y], d = 2500) {
  const camera = new Camera(1280, 720);
  const { fx, cx, cy } = camera.intrinsics;
  return new View({ ctx, camera, H: [fx, 0, cx * d - fx * x, 0, -fx, cy * d + fx * y, 0, 0, d], scale: 87, virtual: true });
}

/* ---------------------------------------------------------------- the story player */

/** A story whose scene is its step and progress; it closes a platform from its second step on. */
class Walk extends Story {
  static type = "walk";
  static STEPS = [
    { id: "a", title: "First", text: "One", seconds: 0 },
    { id: "b", title: "Second", text: "Two", seconds: 10 },
    { id: "c", title: "Third", text: "Three", seconds: 4 },
  ];

  compose(index, k) {
    return { at: [index, k], focus: [`o${index}`], disruptions: index >= 1 ? [{ id: "shut", type: "closure", target: "p1" }] : [] };
  }
}

/** A replay story: it counts what it did, as a story that drives an engine would. */
class Replay extends Story {
  static type = "replay";
  static replay = true;
  static STEPS = [{ id: "a", title: "A", text: "", seconds: 2 }, { id: "b", title: "B", text: "", seconds: 2 }, { id: "c", title: "C", text: "", seconds: 2 }];

  constructor(world, config) {
    super(world, config);
    this.log = [];
  }

  reset() {
    this.log = [];
  }

  enter(i) {
    this.log.push(`enter ${i}`);
  }

  settle(i) {
    this.log.push(`settle ${i}`);
  }
}

function storyWorld(...stories) {
  const reg = registerBuiltins(new Registry());
  for (const s of stories) reg.registerSimulation(s);
  const layout = {
    markers: { 0: { center: [0, 0], size: 30 }, 1: { center: [600, 0], size: 30 } },
    objects: [{ id: "p1", type: "platform", between: [0, 1], width_mm: 40, sides: "both", track_left: "1", track_right: "2" }],
    simulations: stories.map((s) => ({ type: s.type })),
  };
  return createWorld(layout, { registry: reg });
}

test("a story: Next, Back, a jump and Play; its scene is a function of the step and the progress", () => {
  const world = storyWorld(Walk);
  const s = storyOf(world, "walk");
  assert.ok(s instanceof Story && s.active);
  world.step(0.1);
  assert.deepEqual(s.state().steps.map((x) => x.title), ["First", "Second", "Third"]);
  assert.equal(s.index, 0);
  assert.equal(s.progress, 1, "a step without seconds is at its end at once");
  assert.equal(world.disruptions.active.length, 0);
  const steps = [];
  world.events.on("story.step", (e) => steps.push(e.index));
  s.next();
  assert.equal(s.index, 1);
  assert.deepEqual(s.scene.at, [1, 0]);
  assert.deepEqual(world.disruptions.active.map((d) => [d.id, d.type, d.until]), [["story:walk:shut", "closure", null]], "the scene's disruptions run until the scene drops them");
  frames(world, 25); // 25 × 0.1 s × speed 2 = 5 s of 10
  assert.ok(Math.abs(s.progress - 0.5) < 0.02, String(s.progress));
  frames(world, 40);
  assert.equal(s.progress, 1);
  // a jump and back give the same picture again
  s.goTo(2);
  s.skip();
  assert.deepEqual(s.scene.at, [2, 1]);
  assert.equal(s.finished, true);
  s.back();
  assert.deepEqual([s.index, s.t, s.scene.at], [1, 0, [1, 0]]);
  s.back();
  assert.equal(world.disruptions.active.length, 0, "back at the first step the closure is gone");
  assert.deepEqual(steps, [1, 2, 1, 0]);
  // the steps' texts can be retold in the layout
  s.config.steps = [{ id: "b", title: "Retold" }];
  assert.deepEqual(s.state().steps.map((x) => x.title), ["First", "Retold", "Third"]);
  // Play goes on by itself (each step to its end, a pause, the next), and stops at the last step
  s.play(true);
  frames(world, 400);
  assert.equal(s.index, 2);
  assert.equal(s.playing, false);
  assert.equal(s.finished, true);
  s.restart();
  assert.equal(s.index, 0);
  s.clear();
  assert.equal(world.disruptions.active.length, 0);
});

test("a replay story starts again and replays the steps before the one it goes to", () => {
  const world = storyWorld(Replay);
  const s = storyOf(world);
  world.step(0.1);
  assert.deepEqual(s.log, ["enter 0"], "its first step is begun in the first world step");
  s.next();
  assert.deepEqual(s.log, ["enter 0", "settle 0", "enter 1"], "Next runs the step on to its end and begins the next");
  s.goTo(2);
  assert.deepEqual(s.log, ["enter 0", "settle 0", "enter 1", "settle 1", "enter 2"]);
  s.back();
  assert.deepEqual(s.log, ["enter 0", "settle 0", "enter 1"], "Back starts again and replays");
  s.restart();
  assert.deepEqual(s.log, ["enter 0"]);
});

/* ---------------------------------------------------------------- one track of a platform closed */

test("a track closure acts on one track of a platform; the platform shows its message", () => {
  const world = createWorld(INFRA);
  world.step(0.1);
  const area = world.stopAreas().find((a) => a.id === "platform-2");
  const [left, right] = area.docks;
  assert.deepEqual([left.id, left.track, right.id, right.track], ["platform-2:left", "G2", "platform-2:right", "G3"]);
  const def = registry.disruptions.get("track-closure");
  assert.equal(def.targets, "track");
  const d = world.disruptions.start({ type: "track-closure", target: left.id, params: { minutes: 5 } });
  assert.equal(world.disruptions.effectsFor(area, left).closed, true);
  assert.equal(world.disruptions.effectsFor(area, right).closed, false, "the other track runs");
  const fx = world.disruptions.effectsFor(area);
  assert.equal(fx.closed, false, "the platform as a whole stays open");
  assert.match(fx.messages[0], /^Track G2 closed \(5 min left\)$/);
  // no train comes to the closed track; the other one goes on
  world.services.call(left.id);
  frames(world, 600);
  assert.equal(world.services.docks.get(left.id).vehicle, null);
  assert.ok(world.services.docks.get(left.id).heldFor > 0);
  world.disruptions.stop(d.id);
  assert.equal(world.disruptions.effectsFor(area, left).closed, false);
  // the built-in types act on one track too, when their target is its dock
  const one = (type) => {
    const x = world.disruptions.start({ type, target: right.id, params: { minutes: 3 } });
    const fx = [world.disruptions.effectsFor(area, right), world.disruptions.effectsFor(area, left), world.disruptions.effectsFor(area)];
    world.disruptions.stop(x.id);
    return fx;
  };
  const [delayed, other, platform] = one("delay");
  assert.ok(delayed.hold && !other.hold && !platform.hold, "a delay of track G3 holds its trains only");
  assert.match(platform.messages[0], /^Delay \(3 min left\)$/, "the platform shows it");
  assert.ok(one("cancellation")[0].cancel && !one("cancellation")[1].cancel);
  assert.ok(one("closure")[0].closed && !one("closure")[2].closed, "a closed track, the platform open");
  // a platform's other disruptions still act on both of its tracks
  world.disruptions.start({ type: "signal-failure", target: "platform-2", params: { minutes: 3 } });
  assert.ok(world.disruptions.effectsFor(area, left).hold && world.disruptions.effectsFor(area, right).hold);
});

/* ---------------------------------------------------------------- the maintenance story */

test("the maintenance story of Bf Neustadt: its steps name the layout's signal, tracks and base", () => {
  assert.deepEqual(validateLayout(INFRA, registry), []);
  const world = createWorld(INFRA);
  const s = storyOf(world, "maintenance-story");
  assert.ok(s instanceof MaintenanceStory);
  assert.deepEqual(MaintenanceStory.params.map((p) => [p.key, p.default]), [["signal", "signal-n2"], ["renewal", "track-g3"], ["year", 2026]]);
  world.step(0.1);
  assert.equal(s.signal().id, "signal-n2");
  assert.equal(s.dock().dock.id, "platform-2:left");
  assert.equal(s.renewal().id, "track-g3");
  assert.equal(s.renewalDock().dock.id, "platform-2:right");
  assert.equal(s.base().id, "maintenance-base-1");
  const titles = s.steps.map((x) => x.title);
  assert.deepEqual(titles, [
    "The station in normal service", "Exit signal N2 fails", "The signaller closes track G2", "The repair team drives out",
    "The team repairs the signal", "…and exchanges the old signal", "Track G2 reopens", "A planned renewal: track G3 is closed",
    "The construction train arrives", "The old track comes out", "The new track goes in", "Acceptance: track G3 reopens",
  ]);
  for (const st of s.steps) assert.doesNotMatch(`${st.title} ${st.text}`, /\{\w+\}/, "every placeholder is filled");
  assert.match(s.steps[0].text, /built in 1993/);
  assert.match(s.steps[1].text, /electronic interlocking reports the fault/);
  assert.match(s.steps[4].text, /33 years old/);
  assert.match(s.steps[7].text, /built in 1984 .* no train stops there, the other track at Platform 2 runs as usual/);
  // the van's way over the streets from the street at the base: out on one lane, back on the other;
  // it stands beside its lane at the kerb, and the technicians walk from there to the signal
  const van = s.vanPath(), m = 1000 / world.scale;
  assert.ok(van.out.length > 1500 && van.out.points.length >= 3, String(van.out.length));
  assert.ok(van.back.length > 1500);
  assert.ok(dist(van.out.points[0], van.back.points.at(-1)) > 2 * m, "two lanes");
  const laneEnd = van.out.points.at(-1), side = dist(van.park.point, [laneEnd[0] - van.park.dir[0] * (VAN.length_m / 2) * m, laneEnd[1] - van.park.dir[1] * (VAN.length_m / 2) * m]);
  assert.ok(Math.abs(side - VAN.park_m * m) < 1e-6, "beside the lane's end");
  assert.ok(dist(van.park.point, van.end) > dist(laneEnd, van.end), "on the far side of the lane from the middle of the street");
  assert.ok(van.walk.length > 0 && van.walk.points.length >= 2);
  // the works on track G3, and the construction train beyond them
  const w = s.works();
  assert.ok(w.s0 > 0 && w.s0 < w.s1 && w.s1 < w.L, JSON.stringify(w, ["s0", "s1", "L"]));
  // the train's way in: over the tracks of Strecke 13 that lead to G3's far end, from where they begin
  const way = s.trainWay(), g3 = s.renewal().geometry.points;
  assert.ok(way.approach > 400 * m && way.approach < 500 * m, `${way.approach / m} m before track G3`);
  assert.ok(Math.abs(way.total - way.approach - w.L) < 1e-6);
  assert.deepEqual(way.points.at(-1), g3[0]);
  assert.ok(way.points.some((p) => dist(p, g3.at(-1)) < 1e-9), "through the track's far end");
  const tracks = world.objects.filter((o) => o.type === "track" && o.geometry);
  assert.ok(tracks.some((t) => t.id !== "track-g3" && [t.geometry.points[0], t.geometry.points.at(-1)].some((p) => dist(p, way.points[0]) < 1e-6)), "it begins at a track's end");
  // its run sets how long the two steps take in which it moves
  const run = s.trainRun(), seconds = Object.fromEntries(s.steps.map((x) => [x.id, x.seconds]));
  assert.ok(run.in_s > 30 && run.out_s > run.in_s && run.clear_s > 10 && run.clear_s < run.out_s, JSON.stringify(run, ["in_s", "out_s", "clear_s"]));
  assert.ok(Math.abs(seconds.arrive - run.in_s - 5) < 1e-9 && Math.abs(seconds.done - run.out_s - 4) < 1e-9);
  assert.equal(seconds.build, 16, "the other steps as written");
});

test("the maintenance story step by step: the fault, the closed track, the repair, the new signal, the renewed track", () => {
  const world = createWorld(INFRA);
  const s = storyOf(world, "maintenance-story");
  world.step(0.1);
  const area = world.stopAreas().find((a) => a.id === "platform-2");
  const closed = () => [world.disruptions.effectsFor(area, area.docks[0]).closed, world.disruptions.effectsFor(area, area.docks[1]).closed];
  const signal = () => s.assetView("signal-n2");
  // the old signal: grade 4 by its age (1993), the newer N3 (2004) better
  assert.equal(Math.floor(signal().value), 4);
  assert.ok(s.assetView("signal-n3").value < signal().value);
  assert.deepEqual(signal().label, ["Exit signal N2", "grade 4.9 · built 1993"]);
  assert.equal(s.assetView("table-stuetzpunkt"), null, "only assets have a state");
  const at = (id) => s.constructor.STEPS.findIndex((x) => x.id === id);
  s.goTo(at("fault"));
  assert.equal(signal().fault, true);
  assert.deepEqual(world.disruptions.active.map((d) => [d.type, d.target]), [["infra-fault", "platform-2:left"]]);
  assert.deepEqual(closed(), [false, false], "a written order: the trains still run");
  s.goTo(at("close"));
  assert.deepEqual(closed(), [true, false], "track G2 closed, G3 runs");
  s.goTo(at("drive"));
  assert.equal(s.scene.van.phase, "out");
  assert.ok(s.vanAt());
  s.skip();
  assert.deepEqual(s.vanAt(), s.vanPath().park, "parked at the end of its drive");
  s.goTo(at("repair"));
  assert.equal(s.scene.repairers.walk, 0, "a technician walks to the signal");
  assert.equal(signal().fault, true);
  s.skip();
  assert.equal(signal().fault, false, "repaired");
  assert.equal(Math.floor(signal().value), 4, "but still old");
  s.goTo(at("exchange"));
  s.skip();
  assert.equal(signal().value, 1, "the new signal: as new");
  s.goTo(at("reopen"));
  assert.deepEqual(closed(), [false, false]);
  assert.deepEqual(signal().label, ["Exit signal N2", "New · grade 1.0"]);
  // the renewal of track G3: closed at platform 2, the construction train comes in over the line
  s.goTo(at("possession"));
  assert.equal(signal().label, null, "the renewal is the story now");
  assert.equal(s.assetView("track-g3").label[1], "Closed for its renewal");
  assert.deepEqual(closed(), [false, true], "track G3 closed, G2 runs");
  assert.equal(s.trainAt(), null);
  s.goTo(at("arrive"));
  assert.equal(s.trainAt(), null, "still out of view");
  frames(world, 25); // 5 s
  const coming = s.trainAt(), L = s.works().L;
  assert.ok(coming && coming.head > L, "on the line before track G3");
  assert.equal(coming.cars[0].kind, "loco");
  assert.equal(s.scene.workers, false);
  assert.equal(s.scene.renewal.fence, 0, "the site is fenced off once the train stands");
  s.skip();
  assert.ok(s.trainAt().head < L && s.trainAt().head > s.works().s1, "it waits beyond the works, on the track");
  assert.equal(s.trainAt().cars.length, 3);
  assert.equal(s.scene.renewal.fence, 1);
  s.goTo(at("remove"));
  frames(world, 35); // 7 of 14 s
  const mid = s.scene.renewal.removed;
  assert.ok(mid > 0.3 && mid < 0.6, String(mid));
  s.goTo(at("build"));
  s.skip();
  assert.deepEqual([s.scene.renewal.laid, s.scene.renewal.tamped], [1, 1]);
  // accepted, the train leaves; the track stays closed until the train is off it
  s.goTo(at("done"));
  assert.equal(s.assetView("track-g3").label[1], "Acceptance");
  frames(world, 50); // 10 s: accepted after 4, the train has started off
  assert.equal(s.assetView("track-g3").label[1], "Accepted · the train leaves");
  assert.equal(s.assetView("track-g3").value, 1);
  assert.ok(s.trainAt().head < L, "still on the track");
  assert.equal(s.scene.renewal.closed, true);
  assert.deepEqual(closed(), [false, true], "no train comes to track G3 yet");
  s.skip();
  assert.equal(s.trainAt(), null, "out of view");
  assert.equal(s.assetView("track-g3").value, 1);
  assert.equal(s.assetView("track-g3").label[1], "New · grade 1.0");
  assert.equal(s.scene.renewal.closed, false);
  assert.equal(s.finished, true);
  assert.deepEqual(closed(), [false, false]);
  // back to the start: everything as it was
  s.restart();
  assert.equal(world.disruptions.active.length, 0);
  assert.equal(signal().fault, false);
  assert.equal(Math.floor(signal().value), 4);
});

test("the construction train runs like a train: in at 40 km/h and braking to a stand, out starting off slowly; the track opens behind it", () => {
  const world = createWorld(INFRA);
  const s = storyOf(world, "maintenance-story");
  world.step(0.1);
  const at = (id) => s.constructor.STEPS.findIndex((x) => x.id === id), m = 1000 / world.scale;
  const run = s.trainRun(), way = s.trainWay(), w = s.works(), arrive = s.steps[at("arrive")].seconds, done = s.steps[at("done")].seconds;
  const speeds = (step, seconds) => {
    // the head's place every half second, and its speed between two of them (m/s)
    const d = [];
    for (let t = 0; t < seconds; t += 0.5) d.push(s.compose(at(step), t / seconds).train?.d ?? 0);
    return { d, v: d.slice(1).map((x, i) => (x - d[i]) / m / 0.5), end: s.compose(at(step), 1).train?.d ?? 0 };
  };
  const coming = speeds("arrive", arrive);
  assert.ok(coming.v.every((v) => v >= -1e-9 && v <= 40 / 3.6 + 1e-6), "never back, never faster than 40 km/h");
  assert.ok(Math.abs(coming.v[0] - 40 / 3.6) < 1e-6, "it comes into view running");
  const braking = coming.v.findIndex((v) => v < 40 / 3.6 - 1e-6), standing = coming.v.findIndex((v) => v < 1e-9);
  assert.ok(braking > 20 && standing - braking > 30, `it brakes for ${(standing - braking) / 2} s`);
  for (let i = braking + 1; i < standing; i++) assert.ok(coming.v[i - 1] - coming.v[i] <= 0.5 * 0.5 + 1e-6, "at 0.5 m/s² at most");
  assert.ok(Math.abs(coming.end - run.stop) < 1e-6 && Math.abs(coming.d.at(-1) - run.stop) < 1e-6);
  assert.ok(way.total - run.stop > w.s1 && way.total - run.stop < w.L, "its head stands on the renewed track, before the works");
  // out: the same way back, from a stand, a little faster every moment up to 40 km/h
  const leaving = speeds("done", done);
  const first = leaving.v.findIndex((v) => v < -1e-9);
  assert.ok(Math.abs(first / 2 - 4) <= 0.5, "after the acceptance");
  assert.ok(leaving.v.every((v) => v <= 1e-9 && v >= -40 / 3.6 - 1e-6));
  assert.ok(leaving.v[first] > -0.2, "it starts off slowly");
  for (let i = first + 1; i < leaving.v.length - 1; i++) assert.ok(leaving.v[i - 1] - leaving.v[i] <= 0.3 * 0.5 + 1e-6, "at 0.3 m/s² at most");
  assert.ok(leaving.d.at(-1) < 10 * m && leaving.end === 0, "out of view at the end of the step");
  // the track is closed for as long as the train or the excavator it pushes is on it or just beyond
  let opened = null;
  for (let t = 0; t <= done; t += 0.25) {
    s.scene = s.compose(at("done"), t / done);
    const digger = s.diggerAt();
    if (!s.scene.renewal.closed) {
      opened ??= t;
      assert.ok(!digger || digger.s > w.L + 20 * m - 1e-6, `open at ${t} s with the train ${digger && (digger.s - w.L) / m} m beyond the track`);
    } else assert.equal(opened, null, "it does not close again");
    assert.equal(s.scene.disruptions.some((d) => d.id === "works"), s.scene.renewal.closed);
  }
  assert.ok(opened > 4 + 15 && opened < done - 20, `opened ${opened} s into the step of ${done} s`);
  s.refresh();
});

test("the repair van is a car in the road traffic: sent into it, there when the traffic lets it be, taken off the street by a jump", () => {
  const world = createWorld(INFRA);
  const s = storyOf(world, "maintenance-story");
  world.step(0.1);
  const traffic = world.simulations.find((x) => x.constructor.type === "traffic");
  assert.ok(s.traffic() === traffic);
  const at = (id) => s.constructor.STEPS.findIndex((x) => x.id === id), m = 1000 / world.scale, path = s.vanPath();
  const vans = () => traffic.cars.filter((c) => c instanceof MaintenanceVan);
  const until = (what, n = 6000) => {
    for (let i = 0; i < n && !what(); i++) world.step(0.1);
    return what();
  };
  s.goTo(at("close"));
  assert.equal(vans().length, 0);
  assert.equal(s.vanAt(), null, "in the yard");
  s.goTo(at("drive"));
  assert.ok(until(() => vans().length === 1, 600), "it pulls out when there is room");
  const [van] = vans();
  world.step(0.1);
  assert.ok(van instanceof Car && van.emergency);
  assert.deepEqual([van.driver, ...van.passengers], s.team());
  assert.ok(traffic.roadUsers().some((u) => u.vehicle === van), "the others keep their distance to it");
  assert.ok(dist(van.path.points[0], path.out.points[0]) < 1e-6 && dist(van.path.points.at(-1), path.out.points.at(-1)) < 1e-6, "on the lane of its way");
  assert.equal(s.vanAt().live, true);
  const card = traffic.card({ ref: van });
  assert.equal(card.title, "Maintenance van");
  assert.deepEqual(card.rows.find((r) => r[0] === "To"), ["To", "Platform 2"]);
  // the step lasts until the van is there: its animation is how far the van has come
  frames(world, 100);
  assert.ok(s.progress > 0 && s.progress < 1 && Math.abs(s.progress - van.s / van.path.length) < 1e-9);
  assert.ok(s.t < 1, "the step's clock waits");
  // it drives by the rules of the cars: never faster than the street allows, never into the vehicle ahead
  let top = 0, nearest = Infinity, held = 0;
  assert.ok(until(() => {
    if (!traffic.cars.includes(van)) return true;
    top = Math.max(top, van.v);
    if (van.v < 0.1) held++;
    const me = van._pose;
    for (const u of traffic._allUsers()) {
      // the vehicle ahead on its lane: going the same way, its rear before the van's front
      if (u.vehicle === van || !u.dir || u.dir[0] * me.dir[0] + u.dir[1] * me.dir[1] < 0.9) continue;
      const ahead = (u.rear[0] - me.front[0]) * me.dir[0] + (u.rear[1] - me.front[1]) * me.dir[1], off = Math.abs((u.rear[0] - me.front[0]) * -me.dir[1] + (u.rear[1] - me.front[1]) * me.dir[0]);
      if (ahead > -2 * m && off < 1 * m) nearest = Math.min(nearest, ahead / m);
    }
    return false;
  }), "it arrives");
  assert.ok(top > 5 && top <= 50 / 3.6 * 1.05 + 1e-6, `${top} m/s at most`);
  assert.ok(nearest > 0, `${nearest} m behind the vehicle ahead at the least`);
  assert.ok(held > 0, "it stood somewhere on its way (a light, a junction, a queue)");
  assert.equal(s.progress, 1);
  assert.deepEqual(s.vanAt(), path.park, "it stands at the kerb");
  assert.equal(vans().length, 0);
  // Next while it is on its way takes it off the street: the repair begins with the van there
  s.goTo(at("drive"));
  assert.ok(until(() => vans().length === 1, 600));
  frames(world, 50);
  s.next();
  assert.equal(vans().length, 0);
  assert.deepEqual(s.vanAt(), path.park);
  // the way back: the van drives on to the base while the story goes on
  s.goTo(at("reopen"));
  assert.ok(until(() => vans().length === 1, 600));
  const back = vans()[0];
  assert.ok(dist(back.path.points.at(-1), path.back.points.at(-1)) < 1e-6);
  frames(world, 30);
  assert.ok(s.progress > 0.3 && s.t > 5, "this step runs by its clock");
  s.next();
  assert.equal(s.current.id, "possession");
  assert.ok(traffic.cars.includes(back) && s.vanAt().live, "still on its way");
  // …and back at an earlier step it is in the yard again
  s.goTo(at("normal"));
  assert.equal(vans().length, 0);
  assert.equal(s.vanAt(), null);
  // without road traffic the van drives its lane by the step's clock
  traffic.enabled = false;
  s.goTo(at("drive"));
  assert.equal(s.traffic(), null);
  frames(world, 40); // 8 of 16 s
  const half = s.vanAt();
  assert.ok(!half.live && Math.abs(s.progress - 0.5) < 0.02);
  assert.ok(dist(half.point, polylineAt(path.out.points, s.progress * path.out.length - (VAN.length_m / 2) * m, path.out.lengths).point) < 1e-6);
  s.skip();
  assert.deepEqual(s.vanAt(), path.park);
  s.goTo(at("reopen"));
  s.skip();
  assert.equal(s.vanAt(), null);
  // a van that cannot drive there at all (its way's ends at the same street node): the step runs by its clock
  traffic.enabled = true;
  const real = s.vanPath();
  assert.equal(traffic.drivable(real.start, real.end), true);
  s.vanPath = () => ({ ...real, start: real.end });
  assert.equal(traffic.drivable(real.end, real.end), false);
  s.goTo(at("drive"));
  frames(world, 40);
  assert.equal(vans().length, 0);
  assert.ok(Math.abs(s.progress - 0.5) < 0.02, `the step goes on (before: it waited for good, at ${s.progress})`);
  // one that finds no room to pull out for a long time: the step waits, then runs by its clock
  s.vanPath = () => real;
  const send = traffic.send;
  traffic.send = () => null;
  s.goTo(at("drive"));
  for (let i = 0; i < VAN_TRIES; i++) world.step(0.1);
  assert.equal(s.progress, 0, "it waits for room");
  assert.ok(until(() => s.progress > 0.1, 200), "then the step goes on by its clock");
  traffic.send = send;
  delete s.vanPath;
});

test("drawing the maintenance story: every step at the station, the base and the street, by day and by night", () => {
  const world = createWorld(INFRA);
  const s = storyOf(world, "maintenance-story");
  world.step(0.1);
  for (const time of ["10:00", "23:00"]) {
    world.setTime(time);
    for (let i = 0; i < s.steps.length; i++) {
      s.goTo(i);
      frames(world, 20);
      for (const at of [[2520, 350], [4780, -418], [3000, 220], [2500, -232]]) {
        const { ctx, log } = recordingContext();
        world.draw(topView(ctx, at));
        assert.ok(log.length > 0, `step ${i} at ${at}`);
      }
    }
  }
  // the van is drawn on its way: the scene at half the drive differs from its start
  s.goTo(s.constructor.STEPS.findIndex((x) => x.id === "drive"));
  const draw = () => {
    const { ctx, log } = recordingContext();
    world.draw(topView(ctx, [3000, -100], 4000));
    return JSON.stringify(log.filter((l) => l.call === "lineTo" || l.call === "moveTo")); // (all of them: the table's own come first)
  };
  const start = draw();
  frames(world, 40);
  assert.ok(draw() !== start, "nothing moved in half the drive");
});
