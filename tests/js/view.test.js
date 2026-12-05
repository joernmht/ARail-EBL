// Drawing performance without visible change: drawings outside the image are not queued, runs of
// the view's own ("plain") drawings share one save/restore, and the crowd's social forces skip
// pairs that are far apart. Each is checked against the plain, slow way of doing it.
import assert from "node:assert/strict";
import test from "node:test";

import { Camera, FlyCamera, LABEL_SHARE, View, createRng, createWorld, drawTree, prismFaces, rgba, toRad } from "../../web/arail/index.js";
import { crowdForces } from "../../web/arail/sims/passengers.js";
import { readJSON } from "./helpers.js";

const W = 1280, H = 720;

/** A recorded canvas gradient (compared by its numbers and colour stops). */
class Gradient {
  constructor(a) {
    this.a = a;
    this.stops = [];
  }

  addColorStop(offset, colour) {
    this.stops.push([offset, colour]);
  }
}

/**
 * A canvas context that keeps a real state stack (save/restore) and records every fill and stroke
 * with the state and path it is drawn with.
 */
function stateContext(width = W, height = H) {
  const ops = [];
  let saves = 0, depth = 0, path = [];
  const KEYS = ["fillStyle", "strokeStyle", "lineWidth", "lineCap", "lineJoin", "globalAlpha", "globalCompositeOperation", "font", "textAlign", "textBaseline"];
  const base = {
    fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, lineCap: "butt", lineJoin: "miter", globalAlpha: 1,
    globalCompositeOperation: "source-over", font: "10px sans-serif", textAlign: "start", textBaseline: "alphabetic",
  };
  const stack = [];
  const ctx = {
    canvas: { width, height },
    ...base,
    dash: [],
    transform: [1, 0, 0, 1, 0, 0],
    save() {
      saves++;
      depth++;
      stack.push({ ...Object.fromEntries(KEYS.map((k) => [k, this[k]])), dash: this.dash, transform: this.transform });
    },
    restore() {
      depth--;
      Object.assign(this, stack.pop());
    },
    setLineDash(d) {
      this.dash = d.slice();
    },
    getLineDash() {
      return this.dash.slice();
    },
    setTransform(...m) {
      this.transform = m;
    },
    beginPath() {
      path = [];
    },
    moveTo(x, y) {
      path.push({ pts: [[x, y]], closed: false, curve: false });
    },
    lineTo(x, y) {
      if (!path.length) path.push({ pts: [], closed: false, curve: false });
      path.at(-1).pts.push([x, y]);
    },
    closePath() {
      if (path.length) path.at(-1).closed = true;
    },
    arc(x, y, r, a0, a1) {
      path.push({ pts: [[x, y, r, a0, a1]], closed: false, curve: true });
    },
    ellipse(x, y, rx, ry, rot, a0, a1) {
      path.push({ pts: [[x, y, rx, ry, rot, a0, a1]], closed: false, curve: true });
    },
    arcTo(...a) {
      if (!path.length) path.push({ pts: [], closed: false, curve: true });
      path.at(-1).pts.push(a);
    },
    rect(...a) {
      path.push({ pts: [a], closed: true, curve: false });
    },
    quadraticCurveTo(...a) {
      path.at(-1)?.pts.push(a);
    },
    fill() {
      ops.push({ op: "fill", path: structuredClone(path), fillStyle: this.fillStyle, globalAlpha: this.globalAlpha, composite: this.globalCompositeOperation, transform: this.transform });
    },
    stroke() {
      // caps and joins always count: a thin outline (under a pixel) gets its caps even on a closed path
      ops.push({
        op: "stroke", path: structuredClone(path), strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, globalAlpha: this.globalAlpha,
        composite: this.globalCompositeOperation, transform: this.transform, dash: this.dash, lineJoin: this.lineJoin, lineCap: this.lineCap,
      });
    },
    fillRect(...a) {
      ops.push({ op: "fillRect", a, fillStyle: this.fillStyle, globalAlpha: this.globalAlpha, composite: this.globalCompositeOperation, transform: this.transform });
    },
    fillText(text, x, y) {
      ops.push({ op: "fillText", text, x, y, fillStyle: this.fillStyle, font: this.font, align: this.textAlign, baseline: this.textBaseline, globalAlpha: this.globalAlpha });
    },
    strokeText(text, x, y) {
      ops.push({ op: "strokeText", text, x, y, strokeStyle: this.strokeStyle, lineWidth: this.lineWidth, font: this.font });
    },
    measureText: (t) => ({ width: String(t).length * 6 }),
    createRadialGradient: (...a) => new Gradient(a),
    createLinearGradient: (...a) => new Gradient(a),
    clip() {},
    drawImage() {},
  };
  return { ctx, ops, stats: () => ({ saves, depth }) };
}

/** A view looking straight down on the layout from 1 m (x to the right, y up the image). */
function topView(ctx, options = {}) {
  const camera = new Camera(W, H);
  const { fx, cx, cy } = camera.intrinsics, d = 1000;
  return new View({ ctx, camera, H: [fx, 0, cx * d, 0, -fx, cy * d, 0, 0, d], scale: 87, ...options });
}

/** Layout x (mm) seen at image column u in `topView`. */
function xAt(view, u) {
  return ((u - view.camera.intrinsics.cx) * 1000) / view.camera.intrinsics.fx;
}

/* ---------------------------------------------------------------- not queued outside the image */

test("polygons and lines entirely outside the image are not queued; anything reaching into it is", () => {
  const { ctx } = stateContext();
  const view = topView(ctx);
  const square = (u0, u1) => [[xAt(view, u0), -10], [xAt(view, u1), -10], [xAt(view, u1), 10], [xAt(view, u0), 10]];
  view.polygon(square(-300, -100), { fill: "#ff0000" });
  view.polygon(square(W + 100, W + 300), { fill: "#ff0000" });
  assert.equal(view.items.length, 0, "left and right of the image");
  view.polygon(square(-300, 2), { fill: "#ff0000" });
  assert.equal(view.items.length, 1, "one pixel inside");
  // a wide outline reaches further out than the points
  view.polygon(square(-300, -12), { fill: "#ff0000" });
  assert.equal(view.items.length, 1, "12 px outside, no outline");
  view.polygon(square(-300, -12), { fill: "#ff0000", stroke: "#000000", width: 10 });
  assert.equal(view.items.length, 2, "12 px outside, with a 10 px outline");
  // a line along the image edge, and a line whose pieces are all outside
  view.line([[xAt(view, -50), 0], [xAt(view, 50), 0]], { stroke: "#000000" });
  view.line([[xAt(view, -500), 0], [xAt(view, -50), 0]], { stroke: "#000000" });
  assert.equal(view.items.length, 3);
  // NaN points are left out, as the canvas ignores them
  assert.equal(view.offImage([[NaN, NaN], [-100, 5]]), true);
  assert.equal(view.offImage([[NaN, 5], [100, 5]]), false);
});

test("faces outside the image are left out, unless a decal reaches into it", () => {
  const { ctx } = stateContext();
  const view = topView(ctx);
  const x0 = xAt(view, -200), x1 = xAt(view, -100);
  const box = prismFaces([[x0, -20], [x1, -20], [x1, 20], [x0, 20]], 0, 30, { side: "#cccccc", top: "#eeeeee" });
  view.faces(box, [(x0 + x1) / 2, 0, 15]);
  assert.equal(view.items.length, 0, "the whole box is outside");
  // the top face with a decal (say, a sign) that sticks out into the image
  const top = box.at(-1);
  top.decals = [{ pts: [[x1, -5, 30], [xAt(view, 20), -5, 30], [xAt(view, 20), 5, 30], [x1, 5, 30]], color: "#ff0000" }];
  view.faces(box, [(x0 + x1) / 2, 0, 15]);
  assert.equal(view.items.length, 1);
  const rec = stateContext();
  view.ctx = rec.ctx;
  view.render();
  assert.deepEqual(rec.ops.map((o) => o.op), ["fill", "fill"], "the face and its decal");
});

test("a light's glow fades out as the camera comes near it, instead of turning the whole picture white", () => {
  // the camera of topView looks down from 1 m; a lamp with a glow of 4 cm under the middle of the
  // picture, ever nearer (up to 12 mm from the camera: nearer, pxPerMM looks past the camera)
  const diag = Math.hypot(W, H);
  const glowAt = (z) => {
    const rec = stateContext();
    const view = topView(rec.ctx, { night: 1 });
    const x = xAt(view, W / 2), r = view.pxPerMM(x, 0, z) * 40;
    view.glow([x, 0, z], 40);
    view.render();
    const fill = rec.ops.find((o) => o.op === "fill" && o.composite === "lighter");
    return { r, drawn: fill ? { r: fill.fillStyle.a[5], alpha: Number(fill.fillStyle.stops[0][1].match(/,([\d.e-]+)\)$/)[1]) } : null };
  };
  /** The height under the camera at which the glow has the radius `share` × the picture's diagonal. */
  const heightFor = (share) => {
    let lo = 0, hi = 988;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (glowAt(mid).r < share * diag) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  const far = glowAt(0);
  assert.ok(far.r < 30 && far.drawn?.alpha === 1, "a lamp 1 m away: its glow as ever");
  assert.equal(glowAt(heightFor(0.24)).drawn.alpha, 1, "up to a quarter of the diagonal: as ever");
  const half = glowAt(heightFor(0.375)).drawn;
  assert.ok(half.alpha > 0.4 && half.alpha < 0.6, `between a quarter and a half: fading (${half.alpha})`);
  assert.equal(glowAt(heightFor(0.51)).drawn, null, "from half the diagonal: not drawn");
  const near = glowAt(988);
  assert.ok(near.r > diag, `right in front of the camera it would be ${Math.round(near.r)} px`);
  assert.equal(near.drawn, null, "and is not drawn");
});

test("a tree's crown and the Christmas tree's baubles fade out as the flyover's camera comes near them, instead of covering the picture", () => {
  const diag = Math.hypot(W, H);
  const flyView = (cam) => {
    const rec = stateContext();
    const camera = new Camera(W, H);
    const { H: hom, focal, pose } = cam.homography(W, H);
    camera.setManualFocal(focal);
    return { ...rec, view: new View({ ctx: rec.ctx, camera, H: hom, pose, scale: 87, virtual: true }) };
  };
  // nearFade itself: as ever up to a quarter of the diagonal, nothing from half of it
  const { view: any } = flyView(new FlyCamera({ target: [0, 0], distance: 1000, pitch: toRad(30) }));
  assert.equal(any.nearFade(0.24 * diag), 1);
  assert.ok(Math.abs(any.nearFade(0.375 * diag) - 0.5) < 1e-9);
  assert.equal(any.nearFade(0.5 * diag), 0);
  assert.equal(any.nearFade(40 * diag), 0);

  // a tree of 12 m (138 mm in H0, its crown 41 mm round a point 94 mm up): the camera looks at the crown's
  // middle from ever nearer, level with it
  const h = (12 * 1000) / 87;
  const crownAt = (distance) => {
    // FlyCamera looks at a point on the ground: one behind the tree, so that its line of sight passes the crown's middle
    const pitch = toRad(20), back = (0.68 * h) / Math.tan(pitch);
    const rec = flyView(new FlyCamera({ target: [back, 0], distance: distance + back / Math.cos(pitch), yaw: 0, pitch }));
    drawTree(rec.view, [0, 0], 12);
    rec.view.render();
    const crown = rec.ops.filter((o) => o.op === "fill" && o.path.some((q) => q.curve && q.pts[0].length === 7));
    return crown.length ? { r: Math.max(...crown.map((o) => o.path[0].pts[0][2])), alpha: crown[0].globalAlpha } : null;
  };
  const far = crownAt(600);
  assert.ok(far && far.r < 0.2 * diag && far.alpha === 1, `0.6 m away: the crown as ever (${far && Math.round(far.r)} px)`);
  let fading = null;
  for (let d = 400; d > 5 && !fading; d -= 5) {
    const c = crownAt(d);
    if (c && c.alpha < 1) fading = c;
  }
  assert.ok(fading && fading.r > 0.25 * diag && fading.r < 0.5 * diag && fading.alpha > 0, `nearer it fades (${fading && Math.round(fading.r)} px, ${fading?.alpha})`);
  for (const d of [20, 8, 2]) assert.equal(crownAt(d), null, `${d} mm from the crown's middle: no crown over the picture`);

  // the Wintermarkt's tree on Bf Neustadt, the camera where the video's scout found the picture all yellow
  const world = createWorld(readJSON("web/layouts/ebl-neustadt.json"));
  const tree = world.getObject("christmas-tree");
  assert.ok(tree?.geometry?.decorations.length > 10, "a tree with baubles");
  const big = (cam) => {
    const rec = flyView(cam);
    tree.draw(rec.view);
    rec.view.render();
    return Math.max(0, ...rec.ops.filter((o) => o.op === "fill").flatMap((o) => o.path.filter((q) => q.curve && q.pts[0].length === 5).map((q) => q.pts[0][2])));
  };
  const seen = big(new FlyCamera({ target: tree.geometry.center, distance: 600, yaw: toRad(110), pitch: toRad(28) }));
  assert.ok(seen > 1 && seen < 40, `from 0.6 m: baubles of a few pixels (${seen})`);
  const inside = big(new FlyCamera({ target: [600, 80], distance: 1300, yaw: toRad(110), pitch: toRad(28) }));
  assert.ok(inside < 0.5 * diag, `with the camera in the tree no bauble larger than half the diagonal (${Math.round(inside)} px)`);
});

test("lights and trees outside the image are not queued", () => {
  const { ctx } = stateContext();
  const view = topView(ctx, { night: 1 });
  const out = xAt(view, -400), inside = xAt(view, 300);
  view.glow([out, 0, 5], 5);
  view.lightPool([out, 0], 20);
  assert.equal(view.items.length, 0);
  view.glow([inside, 0, 5], 5);
  view.lightPool([inside, 0], 20);
  assert.equal(view.items.length, 2);
  view.items = [];
  // a tree far outside: no shadow, no trunk and crown; one just outside whose crown reaches in: drawn
  drawTree(view, [out, 0], 12);
  assert.equal(view.items.length, 0);
  const r = view.pxPerMM(xAt(view, 0), 0, view.m(7.2)) * view.m(12 * 0.3);
  drawTree(view, [xAt(view, -r / 2), 0], 12);
  assert.equal(view.items.filter((it) => it.layer === 1).length, 1, "trunk and crown");
});

/* ---------------------------------------------------------------- one save/restore for runs of plain drawings */

test("plates: a flat plate and its text, which reads from left to right whichever way the plate points", () => {
  const calls = [];
  const ctx = new Proxy({ canvas: { width: W, height: H } }, {
    get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => ((o[k] = v), true),
  });
  for (const heading of [0, Math.PI / 2, Math.PI, -2.5]) {
    calls.length = 0;
    const view = topView(ctx);
    view.plate([0, 0], heading, 70, 30, { fill: "#9e9e9e", text: "W8", order: 40 });
    assert.deepEqual(view.items.map((it) => [it.layer, it.key]), [[0, 40], [0, 40.01]]);
    view.render();
    const [, a, b] = calls.find((c) => c[0] === "transform");
    // the text's x axis: along the plate, never to the left
    assert.ok(a > -1e-9, `heading ${heading}: the text reads from left to right`);
    assert.ok(Math.abs(a * -Math.sin(heading) - b * Math.cos(heading)) < 1e-9 * Math.hypot(a, b) + 1e-12); // (image y points down)
    assert.deepEqual(calls.filter((c) => c[0] === "fillText").map((c) => c[1]), ["W8"]);
  }
  // outside the image: nothing
  const view = topView(ctx);
  view.plate([xAt(view, -500), 0], 0, 70, 30, { fill: "#9e9e9e", text: "7" });
  assert.equal(view.items.length, 0);
});

test("plain drawings share a save/restore; every other drawing still starts from the state before", () => {
  const { ctx, ops, stats } = stateContext();
  const view = topView(ctx, { opacity: 0.8 });
  const seen = [];
  const custom = (ctx) => {
    seen.push({ lineCap: ctx.lineCap, lineJoin: ctx.lineJoin, lineWidth: ctx.lineWidth, fillStyle: ctx.fillStyle, globalAlpha: ctx.globalAlpha, dash: ctx.getLineDash() });
    ctx.lineCap = "square";
    ctx.globalCompositeOperation = "lighter";
  };
  const sq = (x) => [[x, -5], [x + 10, -5], [x + 10, 5], [x, 5]];
  view.polygon(sq(0), { fill: "#ff0000", stroke: "#0000ff", width: 3, alpha: 0.5, order: 1 });
  view.polygon(sq(20), { fill: "#00ff00", alpha: 0.5, order: 2 });
  view.ground(3, custom);
  view.line([[0, 0], [30, 0]], { stroke: "#123456", dash: [4, 2], order: 4 });
  view.line([[0, 20], [30, 20]], { stroke: "#abcdef", order: 4.5 }); // right after the dashed line: no dash
  view.ground(5, custom);
  view.line([[0, 10], [30, 10]], { stroke: "#654321", order: 6 });
  view.render();
  const { saves, depth } = stats();
  assert.equal(depth, 0, "balanced");
  assert.equal(saves, 6, "the first two polygons share one save/restore; the dashed line has its own, the line after it a new one");
  const base = { lineCap: "butt", lineJoin: "miter", lineWidth: 1, fillStyle: "#000000", globalAlpha: 0.8, dash: [] };
  assert.deepEqual(seen, [base, base], "custom drawings see the state from before");
  const fills = ops.filter((o) => o.op === "fill");
  assert.deepEqual(fills.map((o) => o.globalAlpha), [0.4, 0.4], "the opacity is set anew for each drawing");
  const strokes = ops.filter((o) => o.op === "stroke");
  assert.deepEqual(strokes.map((o) => o.dash), [[], [4, 2], [], []]);
  assert.deepEqual(strokes.map((o) => o.composite), ["source-over", "source-over", "source-over", "source-over"]);
  assert.equal(ctx.globalCompositeOperation, "source-over");
  assert.equal(ctx.lineCap, "butt");
});

/** Draw the EBL example's world at night, with people and buses, and record every drawing operation. */
function drawWorld(world, cam, { plain }) {
  const rec = stateContext();
  const camera = new Camera(W, H);
  const { H: hom, focal, pose } = cam.homography(W, H);
  camera.setManualFocal(focal);
  const view = new View({ ctx: rec.ctx, camera, H: hom, pose, scale: world.scale, night: 0.7, virtual: true, px: 2 });
  if (!plain) {
    const render = view.render.bind(view);
    view.render = () => {
      for (const it of view.items) it.plain = false;
      return render();
    };
  }
  world.draw(view);
  return { ...rec, items: view.seq };
}

test("a frame of the example town draws exactly the same with shared save/restores", (t) => {
  t.mock.method(console, "warn", () => {});
  // without its town the passengers' own crowds (base_rate) fill the stops: many people to draw
  const json = readJSON("web/layouts/ebl-lab.json");
  json.simulations = json.simulations.filter((s) => s.type !== "town");
  const world = createWorld(json);
  world.setTime("07:20");
  world.speed = 30;
  for (let i = 0; i < 60; i++) world.step(0.1); // crowds at the stops, buses and cars on the streets
  world.setTime("21:40"); // lit windows, street lamps
  for (let i = 0; i < 20; i++) world.step(0.1);
  world.paused = true;
  for (const cam of [
    new FlyCamera({ target: [700, -900], distance: 2600, yaw: Math.PI / 2, pitch: toRad(50) }), // the town and the station
    new FlyCamera({ target: [700, -1300], distance: 450, yaw: Math.PI / 2, pitch: toRad(25) }), // close-up: much is outside
  ]) {
    const fast = drawWorld(world, cam, { plain: true }), slow = drawWorld(world, cam, { plain: false });
    assert.ok(fast.ops.length > 500, `${fast.ops.length} drawing operations`);
    assert.equal(fast.ops.length, slow.ops.length);
    for (let i = 0; i < fast.ops.length; i++) assert.deepEqual(fast.ops[i], slow.ops[i], `operation ${i}`);
    assert.equal(fast.stats().depth, 0);
    assert.ok(fast.stats().saves < slow.stats().saves / 2, `${fast.stats().saves} instead of ${slow.stats().saves} saves`);
  }
});

test("faces are filled with the shaded colour, darkened at night unless they are lit", () => {
  const { ctx, ops } = stateContext();
  const view = topView(ctx, { night: 0.5 });
  const dim = (c, n) => c.map((v, i) => v * (1 - 0.62 * n) + [0, 20, 80][i] * 0.3 * n);
  const normal = [0.2, -0.3, 0.9];
  const k = view.light(normal);
  view.faces([{ pts: [[0, 0, 0], [10, 0, 0], [10, 10, 0]], normal, color: "#806040", alpha: 0.7, twoSided: true, decals: [{ pts: [[1, 1, 0], [2, 1, 0], [2, 2, 0]], color: "#ffd27a", emissive: true }] }], [5, 5, 0]);
  view.render();
  assert.deepEqual(ops.filter((o) => o.op === "fill").map((o) => o.fillStyle), [rgba(dim([128 * k, 96 * k, 64 * k], 0.5), 0.7), rgba([255, 210, 122], 0.7)]);
});

/* ---------------------------------------------------------------- crowd forces */

/** The social forces between all pairs, as computed before pairs far apart were skipped. */
function allPairs(people) {
  const n = people.length, R = 0.6;
  const neighbours = new Array(n).fill(0), push = people.map(() => [0, 0]);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = people[i].pos[0] - people[j].pos[0], dy = people[i].pos[1] - people[j].pos[1];
      const d = Math.max(Math.hypot(dx, dy), 1e-6);
      if (d < 1.3) {
        neighbours[i]++;
        neighbours[j]++;
      }
      if (d < R) {
        const w = (((R - d) / R) * 1.4) / d;
        push[i][0] += dx * w;
        push[i][1] += dy * w;
        push[j][0] -= dx * w;
        push[j][1] -= dy * w;
      }
    }
  }
  return { neighbours, push };
}

test("crowd forces: the same numbers as for all pairs, also at the thresholds", () => {
  const rng = createRng(7);
  for (const [n, L, Wd] of [[0, 10, 3], [1, 10, 3], [40, 8, 2], [140, 120, 4], [140, 6, 2]]) {
    const people = Array.from({ length: n }, () => ({ pos: [rng.uniform(0, L), rng.uniform(-Wd / 2, Wd / 2)] }));
    assert.deepEqual(crowdForces(people), allPairs(people), `${n} people on ${L} x ${Wd} m`);
  }
  // exactly 1.3 m and 0.6 m apart, on the same spot, and just within the thresholds
  const edge = [[0, 0], [1.3, 0], [0, 1.3], [0, 0], [0.6, 0], [1.2999999, 0.0001], [-0.5999999, 0], [0.9192, 0.9192]].map((pos) => ({ pos }));
  assert.deepEqual(crowdForces(edge), allPairs(edge));
});

/* ---------------------------------------------------------------- colours at night */

test("dimmed colours are remembered per view and darkness, and stay right when the darkness changes", () => {
  const { ctx } = stateContext();
  const view = topView(ctx, { night: 0.5 });
  const fresh = (colour, night, amount = 1) => topView(stateContext().ctx, { night }).dim(colour, amount);
  const a = view.dim("#a0b0c0");
  assert.equal(a, fresh("#a0b0c0", 0.5));
  assert.equal(view.dim("#a0b0c0"), a, "again");
  assert.equal(view.dim("#a0b0c0", 0.5), fresh("#a0b0c0", 0.5, 0.5), "half as dark");
  assert.equal(view.dim("rgba(10,20,30,0.4)"), fresh("rgba(10,20,30,0.4)", 0.5));
  assert.equal(view.dim("not a colour"), "not a colour");
  // the night is set later (World.draw does that for views made without it)
  view.night = 0.9;
  assert.equal(view.dim("#a0b0c0"), fresh("#a0b0c0", 0.9));
  view.night = 0;
  assert.equal(view.dim("#a0b0c0"), "#a0b0c0", "by day colours are kept");
  view.night = 0.5;
  assert.equal(view.dim("#a0b0c0"), a);
  // colours given as arrays may change between calls: not remembered
  view.night = 0.8;
  const c = [200, 100, 50];
  const first = view.dim(c);
  c[0] = 0;
  assert.notEqual(view.dim(c), first);
  assert.equal(view.dim(c), fresh([0, 100, 50], 0.8));
  // a view used for many frames does not collect colours without end
  for (let i = 0; i < 10000; i++) view.dim(`rgb(${i % 256},${(i >> 8) % 256},7)`);
  assert.ok(view._dimmed.get(view.darkness).size <= 4097);
});

test("labels: an overlapping label moves up, an optional one is left out", () => {
  const { ctx, ops } = stateContext();
  const view = topView(ctx);
  view.label([0, 0, 0], "optional", { optional: true, order: 1 });
  view.label([0, 0, 0], "first");
  view.label([0, 0, 0], "second");
  view.label([100, 0, 0], "free", { optional: true, order: 1 });
  view.render();
  const at = Object.fromEntries(ops.filter((o) => o.op === "fillText").map((o) => [o.text, o.y]));
  assert.deepEqual(Object.keys(at).sort(), ["first", "free", "second"], "the optional label over the others is left out");
  assert.ok(at.second < at.first - 10, "the second one moves up");
  assert.equal(at.free, at.first, "an optional label where it is free stays at its anchor");
});

test("labels: where the picture is crowded a board takes its compact form and an optional label is left out; one that must fit and finds no room too", () => {
  const board = (view, u, v) => view.label([xAt(view, u), v, 0], ["Board", "next bus"], { order: 1, compact: { text: "7", style: { badge: "H" } } });
  const texts = (ops) => ops.filter((o) => o.op === "fillText").map((o) => o.text);
  // alone: the board in full
  const a = stateContext(), va = topView(a.ctx);
  board(va, 1000, -200);
  va.render();
  assert.ok(texts(a.ops).includes("Board") && !texts(a.ops).includes("7"));
  // after a big label (more than LABEL_SHARE of the picture), far from it: the badge; an optional label is left out
  const b = stateContext(), vb = topView(b.ctx);
  const big = Array.from({ length: 12 }, (_, i) => `${i} ${"x".repeat(98)}`);
  assert.ok(612 * (12 * 16.25 + 12 - 3.25) > LABEL_SHARE * W * H, "the big label covers its share");
  vb.label([xAt(vb, 300), 0, 0], big);
  board(vb, 1000, -200);
  vb.label([xAt(vb, 1000), 200, 0], "optional", { optional: true, order: 1 });
  vb.render();
  assert.deepEqual([texts(b.ops).includes("Board"), texts(b.ops).includes("7"), texts(b.ops).includes("optional")], [false, true, false]);
  // where it would overlap a label placed before, also when the picture is not crowded: the badge
  const c = stateContext(), vc = topView(c.ctx);
  vc.label([xAt(vc, 1000), -200, 0], "first");
  board(vc, 1000, -200);
  vc.render();
  assert.ok(texts(c.ops).includes("7") && !texts(c.ops).includes("Board"));
  // no room at all (the HUD over the whole picture): a label that must fit is left out, others are drawn
  const d = stateContext(), vd = topView(d.ctx);
  vd.placed.push({ x: 0, y: 0, w: W, h: H });
  vd.label([0, 0, 0], "fits", { fit: true });
  vd.label([0, 0, 0], "anyway");
  vd.render();
  assert.deepEqual(texts(d.ops), ["anyway"]);
});
