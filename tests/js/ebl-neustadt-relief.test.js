// Bf Neustadt (web/layouts/ebl-neustadt.json): the real table with its relief from the 3D survey, and the
// railway on it. A track has no step in it: trains run smoothly over the table's ramps and decks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createWorld } from "../../web/arail/index.js";

const json = JSON.parse(readFileSync(new URL("../../web/layouts/ebl-neustadt.json", import.meta.url), "utf8"));

/** Along a track every 5 mm: [x, y]. */
function along(points, step = 5) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 0; s < len; s += step) out.push([a[0] + ((b[0] - a[0]) * s) / len, a[1] + ((b[1] - a[1]) * s) / len]);
  }
  out.push(points[points.length - 1]);
  return out;
}

/** The largest step from one sample to the next, and the steepest gradient over 100 mm (20 samples), of heights along a track. */
function roughness(h) {
  let step = 0, gradient = 0;
  for (let i = 1; i < h.length; i++) step = Math.max(step, Math.abs(h[i] - h[i - 1]));
  for (let i = 20; i < h.length; i++) gradient = Math.max(gradient, Math.abs(h[i] - h[i - 20]) / 100);
  return { step, gradient };
}

/**
 * The height a track runs at, at a point of it: the ground, and under the table's bridge the deck below for a
 * track that comes in under it (core/elevation.js, `lineLift`).
 */
function heightOn(world, track) {
  const el = world.elevation.sync(), lift = el.lineLift(track.geometry.points);
  return lift || ((x, y) => el.ground(x, y));
}

/** No more than this from one point of a track to the next, 5 mm on (mm), and no steeper than this over 100 mm. */
const STEP_MM = 2, GRADIENT = 0.08;

test("Bf Neustadt: the real table is one module with a relief; every real track lies on it and runs without a step", () => {
  const world = createWorld(json, { seed: 2 });
  const table = world.getObject("table-ebl");
  assert.ok(table?.relief(), "the table's heights from the 3D survey");
  const [low, high] = table.levels();
  assert.ok(low < -120 && high > 100, `Waldhof south's lower deck and the back deck: ${low} .. ${high} mm`);
  const [x0, y0, x1, y1] = [table.geometry.center[0] - table.geometry.width / 2, table.geometry.center[1] - table.geometry.depth / 2, table.geometry.center[0] + table.geometry.width / 2, table.geometry.center[1] + table.geometry.depth / 2];
  const real = world.objects.filter((o) => o.type === "track" && !o.spec.virtual && o.geometry);
  let on = 0, length = 0;
  for (const t of real) {
    const pts = along(t.geometry.points).filter(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
    if (pts.length < 2) continue; // Waldhof's tracks beyond the survey
    on++;
    length += (pts.length - 1) * 5;
    const off = pts.find(([x, y]) => !table.covers(x, y));
    assert.equal(off, undefined, `${t.id}: on the table at ${off?.map(Math.round)}`);
    const height = heightOn(world, t);
    const { step, gradient } = roughness(pts.map(([x, y]) => height(x, y)));
    assert.ok(step <= STEP_MM, `${t.id}: a step of ${step.toFixed(1)} mm in 5 mm of track`);
    assert.ok(gradient <= GRADIENT, `${t.id}: ${(gradient * 100).toFixed(1)} % over 100 mm`);
  }
  assert.ok(on >= 140 && length > 140000, `${on} tracks, ${Math.round(length / 1000)} m on the table`);
});

test("Bf Neustadt: as the layout opens, and with each of its modules on, no track has a step in the ground under it", () => {
  // (a virtual module laid over the real table covers it, as on the table: the depot of the module Operations
  // lies over tracks of the back deck's ramp; those are left out where they run under it)
  const ids = json.layers.filter((l) => l.enabled === false).map((l) => l.id);
  for (const extra of [null, ...ids]) {
    const world = createWorld(json, { seed: 2 });
    if (extra) world.setLayers([...world.layers().filter((l) => l.enabled).map((l) => l.id), extra]);
    const el = world.elevation.sync();
    const table = world.getObject("table-ebl");
    for (const t of world.objects.filter((o) => o.type === "track" && o.geometry)) {
      const h = [], height = heightOn(world, t);
      for (const [x, y] of along(t.geometry.points)) {
        if (!t.spec.virtual && table.covers(x, y) && Math.abs(el.ground(x, y) - table.levelAt(x, y)) > 1e-6) {
          h.length = 0; // under a virtual module on the real table: the stretch before it is checked, a new one begins
          continue;
        }
        h.push(height(x, y));
        if (h.length > 1) assert.ok(Math.abs(h[h.length - 1] - h[h.length - 2]) <= STEP_MM, `${extra ?? "default"}: ${t.id} steps by ${Math.abs(h[h.length - 1] - h[h.length - 2]).toFixed(1)} mm at ${Math.round(x)}, ${Math.round(y)}`);
      }
    }
  }
});

test("Bf Neustadt: tracks meet end to end at the turnouts, and the RB 30 comes in over real tracks", () => {
  const world = createWorld(json, { seed: 2 });
  const real = world.objects.filter((o) => o.type === "track" && !o.spec.virtual && o.geometry);
  const ends = real.flatMap((t) => [t.geometry.points[0], t.geometry.points.at(-1)].map((p) => ({ id: t.id, p })));
  const meeting = ends.filter((e) => ends.some((f) => f.id !== e.id && Math.hypot(f.p[0] - e.p[0], f.p[1] - e.p[1]) <= 2));
  assert.ok(meeting.length >= 150, `${meeting.length} of ${ends.length} track ends meet another track's end`);
  // the drawings of the main line that did not follow the rails are gone
  for (const id of ["track-w1", "track-w2", "track-nbs-waldhof", "track-nbs-ost"]) assert.equal(world.getObject(id), null, id);
  const line = world.getObject("line-rb30");
  assert.deepEqual(line.problems(), []);
  const tracks = line.spec.tracks.map((id) => world.getObject(id));
  assert.ok(tracks.every(Boolean));
  assert.equal(tracks[0].id, "track-iw2");
  assert.equal(tracks.at(-1).id, "track-g2");
  // from the east end of the surveyed table into G2 without a gap
  const stretch = line.geometry.stretches.at(-1).points;
  assert.ok(stretch[0][0] > 12000 || stretch.at(-1)[0] > 12000, "from the east end of the picture");
  const el = world.elevation.sync();
  const { step } = roughness(along(stretch).map(([x, y]) => el.ground(x, y)));
  assert.ok(step <= STEP_MM, `the RB 30's way: a step of ${step.toFixed(1)} mm`);
});

test("Bf Neustadt: at Waldhof south the two ramp tracks pass under the strip that carries Strecke 11, 12 and 13: a bridge", () => {
  const world = createWorld(json, { seed: 2 });
  const el = world.elevation.sync(), table = world.getObject("table-ebl");
  const edges = json.objects.find((o) => o.id === "table-ebl").relief.edges.filter((e) => e.style === "bridge");
  assert.ok(edges.length >= 2, "the bridge's two edges are open below");
  assert.ok(table.bridges().plates.length > 100 && table.bridges().loops.length >= 1, "the deck under the bridge, and the bridge's outline");
  for (const id of ["track-strecke-11-lap2-part16", "track-strecke-12-lap2-part3"]) {
    const t = world.getObject(id), g = t.geometry, dives = el.dives(g.points);
    assert.equal(dives.length, 1, `${id} passes under the bridge once`);
    const [a, b] = dives[0];
    assert.ok(b - a > 500 && b - a < 900, `${id}: ${Math.round(b - a)} mm under it`);
    // under the bridge: the ground is the bridge's deck (the track level), the track lies 110 mm and more below it
    const lift = el.lineLift(g.points);
    for (const s of [a + 100, (a + b) / 2, b - 100]) {
      const q = t.at(s + (+t.spec.offset_start_mm || 0)).point, deck = el.ground(q[0], q[1]), rail = lift(q[0], q[1]);
      assert.ok(Math.abs(deck) < 12, `${id}: the bridge's deck at ${q.map(Math.round)} lies at ${deck.toFixed(1)} mm`);
      assert.ok(deck - rail > 100 && deck - rail < 140, `${id}: ${Math.round(deck - rail)} mm under the deck`);
    }
    // and comes out onto the track of the strip below
    const out = g.points[0][0] > g.points.at(-1)[0] ? g.points[0] : g.points.at(-1);
    const meets = world.objects.filter((o) => o.type === "track" && o.id !== id && o.geometry).some((o) => [o.geometry.points[0], o.geometry.points.at(-1)].some((p) => Math.hypot(p[0] - out[0], p[1] - out[1]) <= 2));
    assert.ok(out[0] > 9000 && meets, `${id} ends on another track at ${out.map(Math.round)}`);
  }
  // the tracks ON the bridge stay on its deck
  for (const id of ["track-strecke-11-part12", "track-strecke-12-part9", "track-strecke-13-part5"]) assert.deepEqual(el.dives(world.getObject(id).geometry.points), [], id);
});

test("Bf Neustadt: between markers 32 and 33 the raised deck has no jump: its edge is one straight line, its top one slope", () => {
  // (the survey's height map stepped by 16 mm across the deck there, where two of its stations meet, and its line of
  // the deck's edge jogged by 35 mm)
  const world = createWorld(json, { seed: 2 }), el = world.elevation.sync();
  const [x0, y0] = json.markers.poses[32], [x1, y1] = json.markers.poses[33];
  assert.ok(x1 - x0 > 300 && Math.abs(y1 - y0) < 20, "the two markers lie along the deck's foot");
  // the deck's top, 60 mm and 150 mm behind its edge: no step from x = 150 to 950
  for (const y of [y0 + 110, y0 + 200]) {
    const h = [];
    for (let x = x0 - 200; x <= x1 + 200; x += 5) h.push(el.ground(x, y));
    const { step } = roughness(h);
    assert.ok(h.every((v) => v > 20), `the raised deck at y = ${Math.round(y)}`);
    assert.ok(step <= 1, `a step of ${step.toFixed(1)} mm in the deck's top at y = ${Math.round(y)}`);
  }
  // its edge there: every point of the relief's edge lines between the markers within 6 mm of one straight line
  const table = json.objects.find((o) => o.id === "table-ebl"), ox = table.position[0] - table.width_mm / 2, oy = table.position[1] - table.depth_mm / 2;
  const pts = [];
  for (const e of table.relief.edges.filter((g) => !g.rim)) {
    for (let k = 4; k + 4 <= e.p.length; k += 4) {
      // (a straight edge is two points: places along it, 20 mm apart)
      const a = e.p.slice(k - 4, k), b = e.p.slice(k, k + 4), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20));
      for (let i = 0; i <= n; i++) {
        const [x, y, top, below] = a.map((v, j) => v + ((b[j] - v) * i) / n);
        if (y + oy > y0 + 20 && y + oy < y0 + 90 && x + ox >= x0 - 150 && x + ox <= x1 + 150) pts.push([x + ox, y + oy, top - below]);
      }
    }
  }
  assert.ok(pts.length >= 2 && Math.min(...pts.map((p) => p[0])) < x0 && Math.max(...pts.map((p) => p[0])) > x1, "the edge runs past both markers");
  const ys = pts.map((p) => p[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) <= 12, `the edge's line between y = ${Math.min(...ys).toFixed(0)} and ${Math.max(...ys).toFixed(0)}`);
  assert.ok(pts.every((p) => p[2] >= 14), "a step all along it");
});

test("Bf Neustadt: everything that stood on the real table still stands on a table module, with each module on", () => {
  // (the relief has holes where there is no table, and ends up to a grid cell inside the survey's rim: signals beside
  // the tracks, platforms, houses and the street under the back deck must not fall into one)
  const ids = json.layers.filter((l) => l.enabled === false).map((l) => l.id);
  for (const extra of [null, ...ids]) {
    const world = createWorld(json, { seed: 2 });
    if (extra) world.setLayers([...world.layers().filter((l) => l.enabled).map((l) => l.id), extra]);
    world.step(0.05);
    const off = world.objects.filter((o) => world.problemsOf(o).some((t) => /^Not on a table module/.test(t))).map((o) => o.id);
    assert.deepEqual(off, [], `${extra ?? "as it opens"}: not on a table module`);
    // and the street under the back deck has nothing wrong with its heights
    assert.deepEqual(world.problemsOf(world.getObject("road-brueckenstrasse-nord")), [], extra ?? "as it opens");
  }
  const all = createWorld(json, { seed: 2 }), table = all.getObject("table-ebl");
  all.setLayers([...all.layers().filter((l) => l.enabled).map((l) => l.id), "infrastructure"]);
  const real = all.objects.filter((o) => (o.type === "signal" || o.type === "switch") && o.spec.real);
  assert.ok(real.length >= 45, `${real.length} signals and switches of the real railway`);
  for (const o of real) assert.ok(table.covers(...o.geometry.pos ?? o.geometry.center ?? o.spec.position), `${o.id} on the table`);
});
