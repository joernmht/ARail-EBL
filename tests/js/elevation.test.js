// Heights (core/elevation.js): table modules at their levels, streets that ramp from one level to
// another and run as bridges between raised modules, how streets cross tracks by their heights,
// what is wrong with a street's heights, the view lifting what is drawn (the railway on the ground,
// the rest on the streets), pointing at raised things, and building only on table modules.
import assert from "node:assert/strict";
import test from "node:test";

import { Camera, FlyCamera, View, accessProblems, createWorld, offModules, surfacePoint, toRad } from "../../web/arail/index.js";

function world(objects, simulations = []) {
  return createWorld({ objects, simulations, clock: { start: "10:00", profiles: false } }, { seed: 4 });
}

/** The real table at the track level, from x = 0 to 6000, and table modules beside it. */
const TABLE = { id: "table", type: "tabletop", kind: "physical", position: [3000, 0], width_mm: 6000, depth_mm: 2000 };
const module = (id, x0, x1, level, extra = {}) => ({ id, type: "tabletop", position: [(x0 + x1) / 2, 0], width_mm: x1 - x0, depth_mm: 2000, level_mm: level, ...extra });

test("table modules lie at their levels; the highest counts where they overlap", () => {
  const w = world([TABLE, module("plateau", 1000, 2000, 80), module("hill", 1500, 1800, 120)]);
  const el = w.elevation.sync();
  assert.equal(el.flat, false);
  assert.deepEqual([500, 1200, 1600, 1900, 7000].map((x) => el.ground(x, 0)), [0, 80, 120, 80, 0]);
  assert.equal(el.moduleAt(1600, 0).obj.id, "hill");
  assert.equal(w.getObject("plateau").groundLevel(), 80);
  assert.equal(Object.fromEntries(w.getObject("plateau").card().rows).Level, "80 mm above the track level");
  assert.equal(Object.fromEntries(w.getObject("table").card().rows).Level, "the track level");
  // all at the track level: nothing to lift
  const flat = world([TABLE]).elevation.sync();
  assert.equal(flat.flat, true);
  assert.equal(flat.streetLift, null);
});

test("streets ramp from one level to another, and run straight as bridges between raised modules", () => {
  const profile = (w, id) => w.elevation.profile(id);
  const at = (w, id, x) => w.elevation.heightOn(id, x);
  // up onto a module 80 mm high: a ramp of 1000 mm (8 %) on the lower side, ending at its edge
  const w1 = world([TABLE, module("up", 3000, 6000, 80), { id: "r", type: "road", points: [[0, 0], [6000, 0]] }]);
  assert.deepEqual([0, 1900, 2000, 2500, 3000, 4000].map((x) => Math.round(at(w1, "r", x))), [0, 0, 0, 40, 80, 80]);
  assert.equal(profile(w1, "r").gradient, 0.08);
  assert.deepEqual(w1.getObject("r").problems(), []);
  // with tram tracks: 6 %, the ramp is longer
  const w2 = world([TABLE, module("up", 3000, 6000, 80), { id: "r", type: "road", tram: "street", points: [[0, 0], [6000, 0]] }]);
  assert.equal(Math.round(at(w2, "r", 3000 - 80 / 0.06)), 0);
  assert.equal(Math.round(at(w2, "r", 2500)), Math.round(80 - 500 * 0.06));
  // between two modules 80 mm high: straight over the lower part, as a bridge
  const bridge = world([TABLE, module("a", 0, 2500, 80), module("b", 3000, 6000, 80), { id: "r", type: "road", points: [[0, 0], [6000, 0]] }]);
  assert.deepEqual([1000, 2600, 2750, 2900, 5000].map((x) => Math.round(at(bridge, "r", x))), [80, 80, 80, 80, 80]);
  const decks = profile(bridge, "r").decks;
  assert.equal(decks.length, 1);
  assert.ok(Math.abs(decks[0].s0 - 2500) < 6 && Math.abs(decks[0].s1 - 3000) < 6, `${decks[0].s0}..${decks[0].s1}`);
  // where it is lifted the street level is its height; beside it the ground
  assert.equal(Math.round(bridge.elevation.street(2750, 0)), 80);
  assert.equal(bridge.elevation.street(2750, 600), 0);
  // a long way between them: down to the ground and up again (a valley)
  const valley = world([TABLE, module("a", 0, 1000, 80), module("b", 5000, 6000, 80), { id: "r", type: "road", points: [[0, 0], [6000, 0]] }]);
  assert.deepEqual([1000, 1500, 3000, 4500, 5000].map((x) => Math.round(at(valley, "r", x))), [80, 40, 0, 40, 80]);
});

test("streets cross tracks by their heights: over between raised modules, at street level, or into the track", () => {
  const TRACK = { id: "t", type: "track", track_id: "G1", points: [[2750, -900], [2750, 900]] };
  const road = { id: "r", type: "road", name: "Main", tram: "street", points: [[0, 0], [6000, 0]] };
  // between two modules 80 mm high: 6.96 m above the rails, enough for a bridge (6.7 m): trams pass
  const over = world([TABLE, TRACK, road, module("a", 0, 2500, 80), module("b", 3000, 6000, 80)]);
  const [c] = over.elevation.trackCrossings("r");
  assert.deepEqual([c.track, c.kind, Math.round(c.clear)], ["t", "over", 80]);
  const rails = over.network().edges.flatMap((e) => (e.road === "r" ? e.rails : []));
  assert.ok(rails.length && rails.every((r) => !r.level), "not at street level");
  assert.ok(over.network().edges.some((e) => e.road === "r" && e.tram), "trams pass over the track");
  assert.deepEqual(accessProblems(over).filter((p) => p.key.startsWith("rail:")), []);
  // modules only 40 mm high: the street meets the track 3.5 m above the rails
  const low = world([TABLE, TRACK, road, module("a", 0, 2500, 40), module("b", 3000, 6000, 40)]);
  assert.equal(low.elevation.trackCrossings("r")[0].kind, "clash");
  const [p] = accessProblems(low).filter((x) => x.key.startsWith("rail:"));
  assert.equal(p.level, "error");
  assert.equal(p.text, "Main meets Track t 3.5 m above the rails: not at their height, and too low for a bridge (6.7 m)");
  // all at the track level: a level crossing (no tram over it)
  const level = world([TABLE, TRACK, road]);
  assert.equal(level.elevation.trackCrossings("r")[0].kind, "level");
  assert.ok(level.network().edges.flatMap((e) => (e.road === "r" ? e.rails : [])).every((r) => r.level));
});

test("what is wrong with a street's heights: a ramp in a junction, an end in the air", () => {
  // a side street joins the main street on its ramp
  const w = world([
    TABLE, module("up", 3000, 6000, 80),
    { id: "main", type: "road", name: "Main", points: [[0, 0], [6000, 0]] },
    { id: "side", type: "road", name: "Side", points: [[2500, 0], [2500, -800]] },
  ]);
  assert.deepEqual(w.getObject("side").problems(), ["At the junction with Main: 40 mm lower than it. Streets meet at the same height: keep ramps away from junctions"]);
  assert.deepEqual(w.getObject("main").problems(), ["At the junction with Side: 40 mm higher than it. Streets meet at the same height: keep ramps away from junctions"]);
  // a street that ends in the air beyond the edge of a raised module
  const w2 = world([TABLE, module("up", 0, 3000, 80), { id: "r", type: "road", points: [[1000, 0], [3200, 0]] }]);
  assert.deepEqual(w2.getObject("r").problems(), ["Ends 64 mm above the ground: let it end on a table module at its height"]);
});

/** A view of the layout from the side and above (the camera in front of it, looking along +y). */
function sideView(target = [2750, 0]) {
  const camera = new Camera(1280, 720);
  const cam = new FlyCamera({ target, distance: 2500, yaw: Math.PI / 2, pitch: toRad(30) });
  const { H, focal, pose } = cam.homography(1280, 720);
  camera.setManualFocal(focal);
  return { view: new View({ ctx: null, camera, H, pose, scale: 87, virtual: true }), cam };
}

test("drawing at heights: things on modules and streets on bridges are lifted, the railway keeps to the ground", () => {
  const w = world([
    TABLE, module("a", 0, 2500, 80), module("b", 3000, 6000, 80),
    { id: "t", type: "track", track_id: "G1", points: [[2750, -900], [2750, 900]] },
    { id: "r", type: "road", points: [[0, 0], [6000, 0]] },
    { id: "h", type: "house", position: [1500, 400] },
  ]);
  const { view } = sideView();
  // what each object is lifted by while it draws: at the bridge, the street 80 mm, the track 0
  const lifted = {};
  for (const o of w.objects) {
    const draw = o.draw.bind(o);
    o.draw = (v) => {
      lifted[o.id] = v.lift ? Math.round(v.lift(2750, 0)) : null;
      return draw(v);
    };
  }
  const ctx = new Proxy({ canvas: { width: 1280, height: 720 } }, { get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : () => ({ addColorStop() {} })), set: (o, k, v) => ((o[k] = v), true) });
  view.ctx = ctx;
  w.draw(view);
  assert.deepEqual([lifted.r, lifted.h, lifted.t, lifted.a], [80, 80, 0, null]);
  // a point of a house on a module is drawn higher than the same point on the layout plane
  const { view: v2 } = sideView();
  const flatY = v2.project(1500, 400, 0)[1];
  v2.lift = w.elevation.streetLift;
  assert.ok(v2.project(1500, 400, 0)[1] < flatY - 5, "higher in the picture");
  // pointing at it: the pixel of a point on the raised module is that point again
  const px = v2.project(1500, 400, 0);
  const back = surfacePoint(w, v2, px);
  assert.ok(Math.hypot(back[0] - 1500, back[1] - 400) < 1, back.join(","));
});

test("houses, streets and the rest are built on table modules", () => {
  const w = world([
    TABLE,
    { id: "on", type: "house", position: [1500, 0] },
    { id: "off", type: "house", position: [1500, 2000] },
    { id: "edge", type: "tree", position: [10, 990] },
    { id: "street", type: "road", points: [[100, 0], [7000, 0]] },
    { id: "sign", type: "label", text: "Neustadt", style: "floating", position: [1500, 3000] },
    { id: "board", type: "label", text: "Neustadt", position: [1500, 3000] },
  ]);
  const text = "Not on a table module: move it onto one, or add a table module under it.";
  assert.equal(offModules(w, w.getObject("on")), null);
  assert.equal(offModules(w, w.getObject("off")), text);
  assert.equal(offModules(w, w.getObject("edge")), null, "a tree stands on its trunk");
  assert.equal(offModules(w, w.getObject("street")), text, "its end is beside the table");
  assert.equal(offModules(w, w.getObject("sign")), null, "floating text may be anywhere");
  assert.equal(offModules(w, w.getObject("board")), text, "a board stands on posts");
  assert.deepEqual(w.problemsOf(w.getObject("off")), [text]);
  assert.equal(offModules(w, w.getObject("table")), null);
  // without table modules the layout is the real table, wherever it is
  const free = world([{ id: "off", type: "house", position: [1500, 2000] }]);
  assert.deepEqual(free.problemsOf(free.getObject("off")), []);
});

test("a table module slopes from its level to the one at its far end: a ramp of the table", () => {
  const w = world([TABLE, module("ramp", 1000, 2000, 0, { level_end_mm: 50 }), module("deck", 2000, 3000, 50)]);
  const el = w.elevation.sync();
  assert.equal(el.flat, false);
  assert.deepEqual([900, 1000, 1500, 1800, 2000, 2500].map((x) => el.ground(x, 0)), [0, 0, 25, 40, 50, 50], "no step from the table up the ramp onto the deck");
  assert.deepEqual(w.getObject("ramp").levels(), [0, 50]);
  const card = Object.fromEntries(w.getObject("ramp").card().rows);
  assert.deepEqual([card.Level, card["Level at its far end"], card.Slope], ["the track level", "50 mm above the track level", "5 %"]);
  // turned by 180 degrees it climbs the other way
  const back = world([TABLE, module("ramp", 1000, 2000, 0, { level_end_mm: 50, rotation_deg: 180 })]).elevation.sync();
  assert.ok(Math.abs(back.ground(1200, 0) - 40) < 1e-9);
});

test("a street that ends at the edge of a sloping module ends on it, at its height there", () => {
  const road = { id: "r", type: "road", name: "Ramp Street", points: [[1300, 0], [2000, 0]] };
  const w = world([TABLE, module("ramp", 1000, 2000, 0, { level_end_mm: 50 }), road]);
  const el = w.elevation.sync(), p = el.profile("r");
  assert.ok(Math.abs(p.z.at(-1) - 50) < 0.5, `it ends at ${p.z.at(-1).toFixed(1)} mm, the ramp's top`);
  assert.ok(Math.abs(p.z[0] - 15) < 0.5);
  assert.deepEqual(w.problemsOf(w.getObject("r")).filter((t) => /above the ground|below the ground/.test(t)), []);
});

test("an underpass below a raised table module: the street stays below the track and does not climb onto the module", () => {
  // an embankment 80 mm wide and 90 mm high with a track on it; the street passes under it
  const TRACK = { id: "t", type: "track", track_id: "G1", points: [[2500, -900], [2500, 900]] };
  const road = { id: "r", type: "road", name: "Main", points: [[500, 0], [5500, 0]] };
  const under = { id: "x", type: "rail-crossing", kind: "under", road: "r", position: [2500, 0] };
  const w = world([TABLE, module("bank", 2460, 2540, 90), TRACK, road, under]);
  const el = w.elevation.sync();
  const [c] = el.trackCrossings("r");
  assert.deepEqual([c.track, c.kind], ["t", "under"]);
  assert.ok(c.rails === 90 && c.street <= 90 - c.need + 1e-6, `the street ${c.street.toFixed(1)} mm, the rails 90, ${c.need.toFixed(1)} needed`);
  const p = el.profile("r");
  assert.ok(Math.max(...p.z) <= 90 - c.need + 1e-6, `never on the embankment (its highest point ${Math.max(...p.z).toFixed(1)} mm)`);
  assert.ok(Math.abs(p.z[0]) < 1e-6 && Math.abs(p.z.at(-1)) < 1e-6, "at the track level at both ends");
  assert.deepEqual(w.problemsOf(w.getObject("r")), []);
  // without the underpass the street runs onto the embankment and into the track: only a crossing that asks for
  // it lets a street lie below the ground. Nowhere does this one sink under the module it crosses.
  for (const objects of [[TRACK, road], [road]]) {
    const into = world([TABLE, module("bank", 2460, 2540, 90), ...objects]);
    const e = into.elevation.sync(), q = e.profile("r");
    assert.ok(Math.max(...q.z) > 80);
    assert.equal(Math.round(e.heightOn("r", 2000)), 90, "on the embankment where it crosses it (2000 mm along the street)");
    for (let k = 0; k < q.s.length; k++) assert.ok(q.z[k] >= e.ground(500 + q.s[k], 0) - 1e-6, `not below the ground at ${Math.round(500 + q.s[k])}`);
    if (objects.length > 1) assert.deepEqual(e.trackCrossings("r").map((x) => [x.kind, x.street]), [["level", 90]], "it meets the track at the rails' height");
  }
});

test("a table module with a relief: the ground follows the heights of its grid, with holes where there is no table", () => {
  // 5 x 3 grid points 500 mm apart on a module of 2000 x 1000 from x = 0, y = -500: a ramp along x, a hole at its far end
  const heights = [0, 10, 20, 30, null, 0, 10, 20, 30, null, 0, 10, 20, 30, null];
  const relief = { id: "survey", type: "tabletop", kind: "physical", position: [1000, 0], width_mm: 2000, depth_mm: 1000, relief: { cell_mm: 500, cols: 5, rows: 3, unit_mm: 2, heights } };
  const w = world([relief, module("plateau", 600, 900, 30)]);
  const el = w.elevation.sync(), o = w.getObject("survey");
  assert.equal(el.flat, false);
  assert.deepEqual(o.levels(), [0, 60]);
  assert.deepEqual([0, 250, 500, 1250, 1500].map((x) => el.ground(x, 100)), [0, 10, 20, 50, 60], "between the grid points the heights run evenly");
  assert.equal(el.ground(700, 0), 30, "a flat module on it counts where it is higher (the relief is at 28 there)");
  assert.ok(Math.abs(el.ground(880, 0) - 35.2) < 1e-9, "and the relief where that is higher");
  assert.equal(o.covers(1400, 0), true);
  assert.equal(o.covers(1700, 0), false, "a hole: no table");
  assert.equal(el.ground(1700, 0), 0);
  assert.equal(el.onModules([[1700, 0]]), false, "what stands in a hole stands on no table module");
  assert.equal(el.onModules([[1400, 0]]), true);
  const card = Object.fromEntries(o.card().rows);
  assert.deepEqual([card.Level, card["Lowest point"], card["Highest point"]], ["a relief from a 3D survey", "the track level", "60 mm above the track level"]);
  // heights changed in place and set again (the same object): the grid is read anew, the ground and the card follow
  const same = o.spec.relief;
  for (const k of [1, 6, 11]) same.heights[k] = 40;
  o.set({ relief: same });
  assert.equal(w.elevation.sync().ground(500, 100), 80, "before: still 20, the grid of the relief as it was");
  assert.deepEqual(o.levels(), [0, 80]);
  assert.equal(Object.fromEntries(o.card().rows)["Highest point"], "80 mm above the track level");
  // set with anything else (its name, its surface): the grid is kept, not read anew (that takes some ms on the lab's table)
  const grid = o.relief();
  o.set({ name: "Survey" });
  o.set({ surface: "grass" });
  assert.equal(o.relief(), grid, "the same grid");
  o.set({ relief: same });
  assert.notEqual(o.relief(), grid, "its relief set again: read anew");
});

test("a module's side reaches down to the highest module beside it that is lower there, whatever a relief's highest point is", () => {
  // the relief of the test above (0 mm at x = 0, 60 mm at x = 1500), and two flat modules on it side by side, 30 and 50 mm
  const heights = [0, 10, 20, 30, null, 0, 10, 20, 30, null, 0, 10, 20, 30, null];
  const relief = { id: "survey", type: "tabletop", kind: "physical", position: [1000, 0], width_mm: 2000, depth_mm: 1000, relief: { cell_mm: 500, cols: 5, rows: 3, unit_mm: 2, heights } };
  const w = world([relief, module("low", 100, 250, 30), module("high", 250, 400, 50)]);
  const el = w.elevation.sync(), high = w.getObject("high"), low = w.getObject("low");
  // (the modules are kept by their highest point: the relief, 60 mm, comes first, and it is at 10 mm here)
  assert.deepEqual(el.modules.map((m) => m.obj.id), ["survey", "high", "low"]);
  assert.ok(Math.abs(w.getObject("survey").reliefAt(250, 0) - 10) < 0.1);
  // the side of "high" towards "low" stands on that module, not on the relief under both (before: 10 mm, through the 30 mm module)
  assert.equal(high.sideBase([250, -400], [250, 400]), 30);
  // its other side has only the relief beside it (16 mm at x = 400)
  assert.ok(Math.abs(high.sideBase([400, -400], [400, 400]) - 16) < 0.1);
  // "low" towards "high" has nothing lower beside it but the relief; in a hole of the relief there is nothing: the plate's thickness
  assert.ok(Math.abs(low.sideBase([250, -400], [250, 400]) - 10) < 0.1);
  const far = world([relief, module("over", 1800, 1950, 50)]);
  far.elevation.sync();
  assert.ok(far.getObject("over").sideBase([1800, -400], [1800, 400]) < 0, "over a hole the side ends below the plate");
});

test("heights before the first sync, and the flyover's marker stickers: the lift that held before is back", async () => {
  // nothing worked out yet: every lift is null (flat), and asking for a height does not fail
  const el = world([TABLE, module("plateau", 2000, 3000, 80)]).elevation;
  assert.deepEqual([el.streetLift, el.groundLift, el.surfaceLift], [null, null, null]);
  assert.equal(el.surface(2500, 0), 0);
  assert.deepEqual(el.walls(0, 0, 100, 100).length, 0);
  el.sync();
  assert.equal(el.surfaceLift(2500, 0), 80);
  // the ground has a version of its own: it counts up with the table modules, not with the other objects (the
  // flyover keeps the table's picture on its heights by it, so setting a house does not draw the photo again)
  const town = world([TABLE, module("plateau", 2000, 3000, 80), { id: "h", type: "house", position: [2500, 400] }]);
  const v0 = town.elevation.sync().groundVersion;
  town.getObject("h").set({ position: [2600, 400] });
  town.addObject({ id: "h2", type: "house", position: [500, 400] });
  assert.equal(town.elevation.sync().groundVersion, v0, "other objects set and added: the same ground");
  town.getObject("plateau").set({ level_mm: 60 });
  assert.equal(town.elevation.sync().groundVersion, v0 + 1, "a module set");
  assert.equal(town.elevation.ground(2500, 0), 60);
  town.addObject(module("hill", 4000, 4500, 30));
  assert.equal(town.elevation.sync().groundVersion, v0 + 2, "a module added");
  town.removeObject("hill");
  assert.equal(town.elevation.sync().groundVersion, v0 + 3, "a module removed");
  // a module removed and another added under its id, at its first version, between two syncs: another ground
  town.addObject(module("hill", 4000, 4500, 30));
  assert.equal(town.elevation.sync().groundVersion, v0 + 4);
  town.removeObject("hill");
  town.addObject(module("hill", 6000, 6500, 30));
  assert.equal(town.elevation.sync().groundVersion, v0 + 5, "the same id, another module: the ground is new (before: the same key)");
  assert.equal(town.elevation.ground(6200, 0), 30);
  // each sticker is drawn at the height of the table under its middle; called inside another lift, that one holds again after it
  const { Flyover } = await import("../../web/app/flyover.js");
  const { view } = sideView([2500, 0]);
  const markers = new Map([[7, { x: 2500, y: 0, theta: 0 }], [8, { x: 500, y: 0, theta: 0.3 }]]);
  const fly = Object.create(Flyover.prototype);
  fly.app = { world: { map: { ids: () => [...markers.keys()], get: (id) => markers.get(id), sizeOf: () => 40 } }, editor: { surveyState: null } };
  const lifts = [], outer = () => 5;
  const polygon = view.polygon.bind(view);
  view.polygon = (pts, style) => {
    lifts.push(view.lift ? view.lift(pts[0][0], pts[0][1]) : 0);
    return polygon(pts, style);
  };
  view.withLift(outer, () => {
    fly._drawMarkers(view, el.groundLift);
    assert.equal(view.lift, outer, "the lift of the block the stickers are drawn in is not lost");
  });
  assert.equal(view.lift, null);
  assert.deepEqual(lifts, [80, 80, 0, 0], "the sticker on the plateau at 80 mm, the one on the table at the track level");
});

test("the flyover lays the orthophoto on the ground's heights, and draws the far pieces first", async () => {
  const { drawGroundImage } = await import("../../web/app/flyover.js");
  const bounds = [0, -1000, 6000, 1000];
  const w = world([TABLE, module("trench", 500, 1000, -40), module("ramp", 1000, 2000, 0, { level_end_mm: 80 }), module("plateau", 2000, 3000, 80)]);
  const el = w.elevation.sync();
  const { view } = sideView([1700, 0]);
  const img = { width: 600, height: 200 }, pieces = [];
  let T = [1, 0, 0, 1, 0, 0];
  const ctx = {
    canvas: { width: 1280, height: 720 }, save() {}, restore() {},
    setTransform(...t) { T = t; },
    drawImage(_i, _sx, _sy, _sw, _sh, dx, dy, dw, dh) { pieces.push({ T, r: [dx, dy, dx + dw, dy + dh] }); },
  };
  drawGroundImage(ctx, view, img, bounds, [img], 0.5, { z: el.groundLift });
  // every piece lies where the ground's height puts its middle: in the trench, on the ramp, on the plateau, on the table
  const where = (x, y) => {
    const u = (x / 6000) * 600, v = ((1000 - y) / 2000) * 200;
    const last = pieces.findLast((p) => p.r[0] <= u && u <= p.r[2] && p.r[1] <= v && v <= p.r[3]);
    assert.ok(last, `drawn at ${x}, ${y}`);
    const [a, b, c, d, e, f] = last.T;
    return [a * u + c * v + e, b * u + d * v + f];
  };
  for (const [x, y] of [[750, 100], [1500, -200], [1900, 300], [2500, 0], [300, 0]]) {
    const got = where(x, y), want = view.project(x, y, el.ground(x, y));
    assert.ok(Math.hypot(got[0] - want[0], got[1] - want[1]) < 1.5, `at ${x}, ${y}: on the ground's height ${el.ground(x, y)}`);
  }
  const flat = view.project(2500, 0, 0), up = where(2500, 0);
  assert.ok(Math.hypot(up[0] - flat[0], up[1] - flat[1]) > 5, "the plateau's part is not where the track level would put it");
  // far to near: the camera stands in front (y < 0), so of two pieces of the same column the one further back comes first
  const mid = (p) => (p.r[1] + p.r[3]) / 2, col = pieces.filter((p) => p.r[0] <= 250 && 250 <= p.r[2]);
  assert.ok(col.length >= 2);
  for (let i = 1; i < col.length; i++) assert.ok(mid(col[i]) >= mid(col[i - 1]) - 1e-9, "image rows from the back of the table to its front");
  // on a plane nothing changes: one height, every cell cut in four (each piece has the image's shape, 3 : 1, also
  // of a long image), never halved along its length as on heights
  const plain = [];
  drawGroundImage({ ...ctx, drawImage: (_i, sx, sy, sw, sh) => plain.push([sx, sy, sw, sh]) }, view, img, bounds, [img], 0.5);
  assert.ok(plain.length > 0);
  const inner = plain.filter(([sx, sy, sw, sh]) => sx > 2 && sy > 2 && sx + sw < 598 && sy + sh < 198);
  assert.ok(inner.length > 0);
  for (const [, , sw, sh] of inner) {
    // (a piece overlaps its neighbours by a screen pixel: the cell is what is left without that)
    const sizes = [1, 2, 4, 8, 16, 32, 64, 128].map((n) => [600 / n, 200 / n]);
    assert.ok(sizes.some(([w, h]) => sw >= w && sw < w + 12 && sh >= h && sh < h + 12), `a piece of ${sw.toFixed(1)} x ${sh.toFixed(1)} px is a quarter of a quarter of the image`);
  }
});

/** A real table of 2000 x 1000 from x = 0, y = -500 with a relief: track level on the left, a deck 80 mm up on the right (a hole at its far end). */
function deckTable(edges) {
  const row = [0, 0, 80, 80, null];
  return { id: "survey", type: "tabletop", kind: "physical", position: [1000, 0], width_mm: 2000, depth_mm: 1000, relief: { cell_mm: 500, cols: 5, rows: 3, unit_mm: 1, heights: [...row, ...row, ...row], edges } };
}
/** The deck's edge at x = 900, the deck (on its left) towards +x; and the table's rim along its front. */
const DECK_EDGE = { p: [900, 1000, 80, 0, 900, 0, 80, 0] }, RIM = { rim: true, p: [0, 0, 0, 1500, 0, 80] };

test("a relief's edges are lines: the height steps at a deck's edge, not somewhere in the grid's cell", () => {
  const plain = world([deckTable()]).elevation.sync();
  assert.ok(Math.abs(plain.ground(850, 0) - 56) < 1e-6, "without the edge the grid's cell is a ramp of 500 mm");
  const w = world([deckTable([DECK_EDGE, RIM])]), el = w.elevation.sync(), o = w.getObject("survey");
  assert.deepEqual([250, 850, 899, 901, 950, 1250].map((x) => Math.round(el.ground(x, 100) * 1e6) / 1e6), [0, 0, 0, 80, 80, 80]);
  // the pieces of its edges for the flyover: the deck's edge with the heights above and below, the rim with none below
  // (all pieces in the grid's cells a rectangle reaches into)
  const at = o.reliefWalls(850, 50, 950, 150).filter((g) => g.cliff);
  assert.ok(at.length >= 1 && at.every((g) => g.zt[0] === 80 && g.zb[0] === 0 && Math.abs(g.a[0] - 900) < 1e-9));
  assert.ok(at.every((g) => g.a[1] > g.b[1]), "the deck on its left");
  const rim = o.reliefWalls(100, -520, 300, -480).filter((g) => !g.cliff);
  assert.ok(rim.length >= 1 && rim.every((g) => g.zb === null));
  assert.equal(o.reliefWalls(100, 100, 300, 300).length, 0);
  assert.ok(o.relief().segs.every((g) => Math.hypot(g.bx - g.ax, g.by - g.ay) <= 50 + 1e-9), "in pieces of 50 mm at most");
  // in a hole the table's photo lies at the height of the hole's rim; the ground is the track level there
  assert.equal(o.covers(1800, 0), false);
  assert.equal(el.ground(1800, 0), 0);
  assert.equal(el.surface(1800, 0), 80);
  assert.equal(el.surface(1250, 0), 80);
  assert.deepEqual(el.reliefs.map((r) => r.id), ["survey"]);
});

test("the flyover cuts the photo along a deck's edge, each side on its own deck, and draws the edge's side: a board, or arcades", async () => {
  const { drawGroundImage, segmentInRect } = await import("../../web/app/flyover.js");
  assert.deepEqual(segmentInRect([0, 0], [10, 0], 2, -1, 6, 1), [0.2, 0.6]);
  assert.equal(segmentInRect([0, 5], [10, 5], 2, -1, 6, 1), null);
  const draw = (edge) => {
    const w = world([deckTable([edge, RIM])]), el = w.elevation.sync();
    const { view } = sideView([500, 0]); // the camera stands on the lower side of the edge
    const img = { width: 800, height: 400 }, bounds = [0, -500, 2000, 500], pieces = [], fills = [];
    let T = [1, 0, 0, 1, 0, 0], clipped = false, path = [];
    const stack = [];
    const ctx = {
      canvas: { width: 1280, height: 720 }, fillStyle: "", strokeStyle: "", lineWidth: 1,
      save() { stack.push(clipped); }, restore() { clipped = stack.pop(); },
      setTransform(...t) { T = t; }, beginPath() { path = []; }, moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); }, closePath() {},
      clip() { clipped = true; }, stroke() {}, fill() { fills.push({ style: this.fillStyle, path }); },
      drawImage(_i, _sx, _sy, _sw, _sh, dx, dy, dw, dh) { pieces.push({ T, clipped, r: [dx, dy, dx + dw, dy + dh] }); },
    };
    drawGroundImage(ctx, view, img, bounds, [img], 0.5, { z: el.surfaceLift, walls: (...r) => el.walls(...r) });
    return { view, pieces, fills };
  };
  const { view, pieces, fills } = draw(DECK_EDGE);
  // right beside the edge a piece of the photo lies at the track level on one side and 80 mm up on the other
  const lies = (x, y, h) => {
    const u = (x / 2000) * 800, v = ((500 - y) / 1000) * 400, want = view.project(x, y, h);
    return pieces.some((p) => p.clipped && p.r[0] <= u && u <= p.r[2] && p.r[1] <= v && v <= p.r[3] && Math.hypot(p.T[0] * u + p.T[2] * v + p.T[4] - want[0], p.T[1] * u + p.T[3] * v + p.T[5] - want[1]) < 1.5);
  };
  assert.ok(lies(893, 100, 0), "below the edge at the track level");
  assert.ok(lies(907, 100, 80), "above it on the deck");
  assert.ok(pieces.some((p) => !p.clipped), "away from the edge whole pieces");
  // the side of the deck faces the camera: boards, 80 mm high
  assert.ok(fills.length > 10, `${fills.length} pieces of sides`);
  const colours = new Set(fills.map((f) => f.style));
  assert.ok(colours.size >= 1 && colours.size <= 3, "the deck's side and the rim's: plain boards");
  const side = fills.find((f) => f.path.length === 4 && Math.abs(Math.abs(f.path[0][1] - f.path[3][1]) - Math.abs(view.project(900, 0, 80)[1] - view.project(900, 0, 0)[1])) < 12);
  assert.ok(side, "from the deck down to the track level");
  // as arcades: their wall, and dark openings under round arches
  const arcades = draw({ ...DECK_EDGE, style: "arcades" });
  const styles = new Set(arcades.fills.map((f) => f.style));
  assert.ok(styles.size > colours.size, "the arcades' wall and the dark of the arches besides the rim's board");
  assert.ok(arcades.fills.some((f) => f.path.length > 6), "an opening with its arch");
});

/**
 * A real table with a bridge: a strip of board at the track level (x from 850 to 1150) over a deck 100 mm
 * below it, which the relief has as its second sheet there; the strip's two edges are open below.
 */
function bridgeTable(under = true) {
  const cols = 21, rows = 11, heights = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) heights.push(i >= 9 && i <= 11 ? 0 : -100);
  const relief = {
    cell_mm: 100, cols, rows, unit_mm: 1, heights,
    edges: [{ p: [850, 1000, 0, -100, 850, 0, 0, -100], style: "bridge" }, { p: [1150, 0, 0, -100, 1150, 1000, 0, -100], style: "bridge" }],
  };
  if (under) relief.under = [{ col: 7, row: 0, cols: 7, rows, heights: new Array(7 * rows).fill(-100) }];
  return { id: "survey", type: "tabletop", kind: "physical", position: [1000, 0], width_mm: 2000, depth_mm: 1000, relief };
}

test("a table's bridge: the ground is its deck; a track that comes in below it runs on under it, on the deck below", () => {
  const w = world([
    bridgeTable(),
    { id: "low", type: "track", track_id: "L", points: [[100, 0], [1900, 0]] },
    { id: "high", type: "track", track_id: "H", points: [[1000, -400], [1000, 400]] },
  ]);
  const el = w.elevation.sync(), table = w.getObject("survey"), low = w.getObject("low"), high = w.getObject("high");
  // the ground: the lower deck beside the bridge, the bridge's deck on it (the height steps at its edges' lines)
  assert.deepEqual([500, 849, 851, 1000, 1149, 1151].map((x) => Math.round(el.ground(x, 0))), [-100, -100, 0, 0, 0, -100]);
  // the deck below: under the bridge and a little beside it, nowhere else
  assert.equal(el.under(1000, 0), -100);
  assert.equal(el.under(900, 250), -100);
  assert.ok(Number.isNaN(el.under(300, 0)) && Number.isNaN(table.underAt(1700, 0)));
  // the low track passes under it once, from one edge to the other; the track on the bridge stays on it
  const dives = el.dives(low.geometry.points);
  assert.equal(dives.length, 1);
  assert.ok(Math.abs(dives[0][0] - 750) <= 5 && Math.abs(dives[0][1] - 1050) <= 5, `under the bridge from ${dives[0].map(Math.round)} mm of the track`);
  assert.deepEqual(el.dives(high.geometry.points), []);
  assert.equal(el.lineLift(high.geometry.points), null);
  // (which deck a track runs on is told by where it comes from: a track that lies where there are two decks all
  // along, like the one on the bridge, reaches out from under no bridge and is on the top deck. A track meant for
  // the deck below has to begin or end beside the bridge; the layout's own test lists its tracks of this kind.)
  const within = world([bridgeTable(), { id: "short", type: "track", track_id: "S", points: [[900, 0], [1100, 0]] }]);
  assert.deepEqual(within.elevation.sync().dives(within.getObject("short").geometry.points), []);
  assert.equal(within.getObject("short").liftIn(within.elevation), null, "on the top deck");
  // its heights: no jump along it; beside the track's stretch under the bridge too (a rail, a sleeper's end)
  const lift = low.liftIn(el);
  for (let x = 100; x <= 1900; x += 5) assert.equal(lift(x, 0), -100, `the low track at x = ${x}`);
  assert.equal(lift(852, 8), -100);
  assert.equal(high.liftIn(el), null);
  // the bridge for the flyover: its edges are open below; the deck below as cells, the bridge's outline at its deck's height
  assert.ok(table.reliefWalls(800, -100, 900, 100).every((g) => g.bridge && g.cliff));
  const { plates, loops } = table.bridges();
  assert.ok(plates.length >= 30 && plates.every((p) => p.pts.every((q) => q[2] === -100)));
  assert.equal(loops.length, 1);
  assert.ok(loops[0].every((q) => q[2] === 0 && q[0] >= 800 - 1e-9 && q[0] <= 1200 + 1e-9), "the outline of the strip, at the track level");
  // without the second sheet the table has no bridge: the track would jump onto the deck
  const plain = world([bridgeTable(false), { id: "low", type: "track", points: [[100, 0], [1900, 0]] }]);
  assert.deepEqual(plain.elevation.sync().dives(plain.getObject("low").geometry.points), []);
  assert.deepEqual(plain.getObject("survey").bridges().plates, []);
});

test("a table's bridge in the flyover: the track under it is drawn below it, a train under it behind the bridge's deck, the edge as a board", async () => {
  const w = world([bridgeTable(), { id: "low", type: "track", track_id: "L", points: [[100, 0], [1900, 0]] }]);
  const el = w.elevation.sync(), low = w.getObject("low");
  const { view } = sideView([1000, 0]);
  view.groundPhoto = [0, -500, 2000, 500]; // (the table's photo shows the real track; under the bridge it cannot)
  const calls = [];
  const ctx = new Proxy({ canvas: { width: 1280, height: 720 } }, {
    get: (o, k) => (k in o ? o[k] : k === "measureText" ? () => ({ width: 10 }) : (...a) => (calls.push([k, ...a]), { addColorStop() {} })),
    set: (o, k, v) => ((o[k] = v), true),
  });
  view.ctx = ctx;
  // the track queues its stretch under the bridge (sleepers and rails) before the photo's order, the deck below before that
  view.lift = low.liftIn(el);
  low.draw(view);
  const track = view.items.filter((it) => it.layer === 0).map((it) => it.key);
  assert.ok(track.length >= 3 && track.every((k) => k < -90 && k > -109), `orders ${[...new Set(track)]}`);
  view.items.length = 0;
  view.lift = null;
  w.getObject("survey").draw(view);
  assert.ok(view.items.length >= 30 && view.items.every((it) => it.key < -105), "the deck under the bridge, below the track's orders");
  view.items.length = 0;
  // a train: at the track's heights; while it is under the bridge its drawings are clipped by the bridge's outline
  view.lift = el.groundLift;
  let seen = null;
  const body = () => {
    seen = view.lift(1000, 0);
    view.ground(1, () => calls.push(["body"]));
  };
  el.along(view, low.geometry.points, 800, 1050, body);
  assert.equal(seen, -100, "on the deck below");
  calls.length = 0;
  view.render();
  const names = calls.map((c) => c[0]);
  assert.ok(names.includes("clip") && names.indexOf("clip") < names.indexOf("body"), "behind the bridge's deck");
  assert.deepEqual(calls.find((c) => c[0] === "clip").slice(1), ["evenodd"]);
  // away from the bridge: no clip
  el.along(view, low.geometry.points, 100, 400, body);
  calls.length = 0;
  view.render();
  assert.ok(!calls.some((c) => c[0] === "clip"));
  // a line that never passes under a bridge is drawn as ever
  const before = view.lift;
  el.along(view, [[1000, -400], [1000, 400]], 0, 300, () => assert.equal(view.lift, before));
  // the bridge's edge in the photo: the board's thickness, not a wall down to the deck below
  const { drawGroundImage } = await import("../../web/app/flyover.js");
  const sides = (table) => {
    const world2 = world([table]), el2 = world2.elevation.sync(), fills = [];
    const { view: v } = sideView([500, 0]);
    let path = [];
    const c2 = {
      canvas: { width: 1280, height: 720 }, fillStyle: "", strokeStyle: "", lineWidth: 1, save() {}, restore() {}, setTransform() {}, clip() {}, stroke() {}, drawImage() {}, closePath() {},
      beginPath() { path = []; }, moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); }, fill() { fills.push(path); },
    };
    drawGroundImage(c2, v, { width: 800, height: 400 }, [0, -500, 2000, 500], [{ width: 800, height: 400 }], 0.5, { z: el2.surfaceLift, walls: (...r) => el2.walls(...r) });
    return Math.max(...fills.filter((p) => p.length === 4).map((p) => Math.abs(p[0][1] - p[3][1])));
  };
  const wall = bridgeTable();
  for (const e of wall.relief.edges) delete e.style;
  const board = sides(bridgeTable()), full = sides(wall);
  assert.ok(board > 0 && board < 0.2 * full, `a board of ${board.toFixed(1)} px, a wall would be ${full.toFixed(1)} px high`);
});

test("a real table drawn without its photo: its top in flat pieces up to the rim's line, cut along a deck's edge", async () => {
  const { drawTableTop } = await import("../../web/app/flyover.js");
  const w = world([deckTable([DECK_EDGE, RIM])]), o = w.getObject("survey");
  // inside the rim's line (the table on its left); where no piece of the rim passes, the grid's own points count
  assert.equal(o.inOutline(500, -400), true);
  assert.equal(o.inOutline(500, -510), false, "in front of the rim");
  assert.equal(o.inOutline(1800, 0), false, "the hole at the far end");
  assert.equal(world([deckTable([DECK_EDGE])]).getObject("survey").inOutline(500, 0), null, "no rim: no outline");
  // level rectangles need no look at their heights
  assert.equal(o.levelIn(100, -400, 400, 400), 0);
  assert.equal(o.levelIn(1100, -400, 1400, 400), 80);
  assert.ok(Number.isNaN(o.levelIn(400, -400, 1100, 400)), "the grid's cell between the two decks");
  // the pieces: leaves of a tree of rectangles; every piece flat, on its deck
  const mesh = o.topMesh(), leaves = [];
  assert.equal(o.topMesh(), mesh, "worked out once");
  const walk = (n) => (n.kids ? n.kids.forEach(walk) : leaves.push(n));
  walk(mesh);
  assert.ok(leaves.length > 20 && leaves.length < 400, `${leaves.length} pieces`);
  const area = (p) => Math.abs(p.reduce((s, a, i) => s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0)) / 2;
  let total = 0;
  for (const n of leaves) {
    for (const poly of [n.up, n.low]) {
      if (!poly) continue;
      total += area(poly);
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      // (right at the rim a piece's corners take the rim's own heights, which this table's rim has running up evenly)
      if (cy > -440) assert.ok(cx < 900 ? poly.every((p) => p[2] === 0) : poly.every((p) => p[2] === 80), `a piece round ${Math.round(cx)}, ${Math.round(cy)} lies on its deck`);
      assert.ok(poly.every((p) => p[1] >= -500 - 1e-6 && p[0] <= 1500 + 1e-6), "none beyond the rim or in the hole");
    }
  }
  assert.ok(Math.abs(total - 1500 * 1000) < 0.01 * 1500 * 1000, `the pieces cover the table: ${Math.round(total)} mm² of 1 500 000`);
  // at the deck's edge a rectangle is small, cut along the edge, and carries the edge's pieces for its side
  const cut = leaves.filter((n) => n.low);
  assert.ok(cut.length >= 10 && cut.every((n) => n.x1 - n.x0 <= 48 + 1e-9 && n.x0 < 900 && n.x1 > 900));
  assert.ok(cut.every((n) => n.up.every((p) => p[0] >= 900 - 1e-6) && n.low.every((p) => p[0] <= 900 + 1e-6)));
  assert.ok(cut.every((n) => n.walls.some((g) => g.cliff) && n.walls.every((g) => g.a[1] >= n.y0 - 1e-6 && g.a[1] <= n.y1 + 1e-6 && g.b[1] >= n.y0 - 1e-6 && g.b[1] <= n.y1 + 1e-6)), "the edge's pieces as far as they lie in the rectangle");
  assert.ok(leaves.some((n) => !n.low && n.walls?.some((g) => !g.cliff)), "the rim's pieces, nothing below them");
  // drawn: the top in the surface's colour, far pieces first, the edges' sides in theirs
  const { view } = sideView([500, 0]);
  const fills = [];
  let path = [];
  const ctx = {
    canvas: { width: 1280, height: 720 }, fillStyle: "", strokeStyle: "", lineWidth: 1, lineJoin: "", save() {}, restore() {}, setTransform() {}, stroke() {}, closePath() {},
    beginPath() { path = []; }, moveTo(x, y) { path.push([x, y]); }, lineTo(x, y) { path.push([x, y]); }, fill() { fills.push({ style: this.fillStyle, path }); },
  };
  drawTableTop(ctx, view, mesh, "#68ac95");
  const tops = fills.filter((f) => f.style === "#68ac95"), sides = fills.filter((f) => f.style !== "#68ac95");
  assert.ok(tops.length >= 1 && sides.length > 10, `${tops.length} fills of the top, ${sides.length} of sides`);
  const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5;
  const drawn = tops.flatMap((f) => f.path);
  assert.ok(drawn.some((p) => near(p, view.project(900, 0, 0))) && drawn.some((p) => near(p, view.project(900, 0, 80))), "the edge's line on both decks");
  // a relief without a rim has no such pieces: the module draws its top itself, as plates
  assert.equal(world([deckTable([DECK_EDGE])]).getObject("survey").topMesh(), null);
});

test("on a real table the flyover draws itself a track lies on the bare board, at remembered heights; under a bridge below the top", () => {
  const w = world([bridgeTable(), { id: "low", type: "track", track_id: "L", points: [[100, 0], [1900, 0]] }]);
  const el = w.elevation.sync(), low = w.getObject("low"), table = w.getObject("survey");
  const draw = (tops) => {
    const { view } = sideView([1000, 0]);
    const shape = view.shape.bind(view), colours = new Set(), under = new Set();
    view.shape = (pts, closed, style) => {
      colours.add(style.fill || style.stroke);
      if (style.order < -90) under.add(style.fill || style.stroke);
      return shape(pts, closed, style);
    };
    view.tops = tops;
    view.lift = low.liftIn(el);
    low.draw(view);
    return { orders: view.items.filter((it) => it.layer === 0).map((it) => it.key), colours, under };
  };
  // no photo (groundPhoto unset): all of the track is drawn; its stretch under the bridge before the table's top (−90)
  const bare = draw(new Set([table]));
  assert.ok(bare.orders.some((k) => k < -90 && k > -109) && bare.orders.some((k) => k >= 4), `orders ${[...new Set(bare.orders)].sort((a, b) => a - b)}`);
  // (a real track on another table, which the flyover does not draw this way, keeps its ballast)
  {
    const w2 = world([bridgeTable(), module("other", 3000, 5000, 0, { kind: "physical" }), { id: "far", type: "track", track_id: "F", points: [[3200, 0], [4800, 0]] }]);
    const el2 = w2.elevation.sync(), far = w2.getObject("far"), { view } = sideView([4000, 0]), colours = new Set();
    const shape = view.shape.bind(view);
    view.shape = (pts, closed, style) => (colours.add(style.fill || style.stroke), shape(pts, closed, style));
    view.tops = new Set([w2.getObject("survey")]);
    view.lift = el2.groundLift;
    far.draw(view);
    assert.ok(colours.has("#8d8880"), "ballast on the table beside the drawn one");
  }
  // no ballast on the board; a ballast bed where the flyover does not draw the table, but never under the bridge
  const bedded = draw(null);
  assert.ok(!bare.colours.has("#8d8880") && bedded.colours.has("#8d8880"));
  assert.ok(bedded.under.size > 0 && !bedded.under.has("#8d8880"), "no bed under the bridge; its rails are there");
  // sleepers: every one that reaches into the picture is drawn, also right in front of the camera on a long track
  {
    const long = world([TABLE, { id: "t", type: "track", track_id: "G1", points: [[100, 0], [5900, 0]] }]).getObject("t");
    const camera = new Camera(1280, 720), cam = new FlyCamera({ target: [400, 0], distance: 260, yaw: 0, pitch: toRad(20) });
    const { H, focal, pose } = cam.homography(1280, 720);
    camera.setManualFocal(focal);
    const v = new View({ ctx: null, camera, H, pose, scale: 87, virtual: true });
    let quads = 0, path = 0;
    v.ctx = { beginPath() { path = 0; }, moveTo() { path++; }, lineTo() {}, fill() { quads += path; }, save() {}, restore() {}, setTransform() {}, stroke() {}, closePath() {}, clip() {}, fillStyle: "", strokeStyle: "", lineWidth: 1, globalAlpha: 1, canvas: { width: 1280, height: 720 } };
    long._drawTrack(v, long.geometry);
    v.render();
    // counted by hand: the sleepers with a corner inside the picture
    const inside = long._sleepers(long.geometry).filter((q) => q.some((p) => {
      const s = v.depth(p[0], p[1], 0) > 2 ? v.project(p[0], p[1], 0) : null;
      return s && s[0] >= 0 && s[0] <= 1280 && s[1] >= 0 && s[1] <= 720;
    })).length;
    assert.ok(inside > 10 && quads >= inside, `${quads} sleepers drawn, ${inside} reach into the picture`);
  }
  // the heights of its points are looked up once per lift
  const g = low.geometry.hidden.parts.open[0], lift = low.liftIn(el);
  assert.equal(low._solid(g, lift), low._solid(g, lift));
  assert.ok(low._solid(g, lift).line(g.points).every((p) => p[2] === -100));
  // a shape in space: drawn as given; refused when a point lies behind the camera
  const { view } = sideView([1000, 0]);
  assert.equal(view.shape([[900, 0, -100], [1100, 0, -100], [1100, 50, -100]], true, { fill: "#000", order: 3 }), true);
  assert.equal(view.items.at(-1).key, 3);
  assert.equal(view.shape([[900, 0, 0], [1000, -1e7, 0], [1100, 50, 0]], true, { fill: "#000" }), false);
});
