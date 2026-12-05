// The audit: every state in a loop or feeding one, every mechanism known, the configuration true.
import assert from "node:assert/strict";
import { test } from "node:test";
import { audit } from "../src/audit.js";
import { analyse } from "../src/extract.js";

const run = (source, config) => {
  const analysis = analyse([{ file: "a.js", source }], config);
  return { analysis, ...audit(analysis, config) };
};
const status = (r) => Object.fromEntries(r.states.map((s) => [s.id.split(":")[1], s.status]));

// a role whose patience phones below its mark; the answer goes back (a loop closed in the code);
// strain moves the patience (it feeds the loop); a mood that is only shown (open)
const GAME = `
  const M = { call: 60 };
  class G {
    _mood(by) { this.patience = Math.max(0, Math.min(100, this.patience + by)); }
    check() { if (this.patience < M.call) this._call(); }
    _call() { this.ask({ id: "c", options: [{ id: "promise" }], then: () => this._mood(14) }); }
    tired() { if (this.strain >= 70) this._mood(-10); }
    work(dt) { this.strain = Math.min(100, this.strain + 2 * dt); }
    wait(p, dt) { p.mood = Math.max(0, p.mood - 0.01 * dt); }
    draw(p) { return colour(p.mood); }
  }`;

test("a state on a cycle is in a closed loop; one with a way to it feeds a loop", () => {
  const r = run(GAME, { states: ["patience", "strain", "mood"], open: { "a.js:mood": "shown, not fed back" } });
  assert.deepEqual(status(r), { mood: "open", patience: "loop", strain: "feeds" });
  assert.deepEqual(r.problems, []);
  assert.match(r.states.find((s) => s.id === "a.js:patience").text, /< 60 → _call \(a decision\)/);
});

test("a state in no loop fails, unless it is acknowledged with its reason", () => {
  const r = run(GAME, { states: ["patience", "strain", "mood"] });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /a\.js:mood is in no loop and feeds none/);
});

test("a declared link can close a loop the code makes through time or another module", () => {
  const r = run(GAME, { states: ["patience", "strain", "mood"], blocks: [{ id: "watch", kind: "human" }], links: [{ from: "a.js:mood", to: "watch" }, { from: "watch", to: "a.js:mood" }] });
  assert.equal(status(r).mood, "loop");
  assert.deepEqual(r.problems, []);
});

test("a new mechanism the configuration does not know fails: a lag, or a sum held within limits", () => {
  const src = `${GAME.replace(/}\s*$/, "")}
    learn(v) { this.expected += 0.2 * (v - this.expected); }
    heat(dt) { this.temper = Math.min(1, this.temper + 0.1 * dt); }
    count() { this.n++; this.pos += 3; }
  }`;
  const r = run(src, { states: ["patience", "strain", "mood"], open: { "a.js:mood": "shown" } });
  assert.deepEqual(r.analysis.candidates.map((c) => c.key), ["expected", "temper"], "counters and unbounded sums are not mechanisms");
  assert.equal(r.problems.length, 2);
  assert.match(r.problems[0], /a\.js:expected is updated like a state \(lag/);
  // ignored with a reason, it passes
  const ok = run(src, { states: ["patience", "strain", "mood"], open: { "a.js:mood": "shown" }, ignore: [{ state: "a.js:expected", why: "a forecast" }, "a.js:temper"] });
  assert.deepEqual(ok.problems, []);
});

test("the configuration stays true: stale acknowledgements, ignores that match nothing, links to nothing", () => {
  const r = run(GAME, {
    states: ["patience", "strain", "mood"], open: { "a.js:mood": "shown", "a.js:patience": "?" }, ignore: ["a.js:gone"],
    links: [{ from: "a.js:mood", to: "nowhere" }],
  });
  assert.deepEqual(r.problems.map((p) => p.slice(0, 40)).sort(), [
    "\"ignore\" has a.js:gone, which matches no",
    "A declared link names \"nowhere\", which i",
    "a.js:patience is acknowledged as open, b",
  ]);
});

test("an acknowledgement counts whatever its reason; an empty reason is its own problem", () => {
  const r = run(GAME, { states: ["patience", "strain", "mood"], open: { "a.js:mood": "" } });
  assert.equal(status(r).mood, "open");
  assert.deepEqual(r.problems, ["a.js:mood is acknowledged as open without a reason: say why in \"open\"."]);
});

test("a threshold that calls an accumulator is linked to that call only, not to the others in its function", () => {
  const src = `class T {
    _mood(by) { this.mood = Math.max(0, Math.min(100, this.mood + by)); }
    tired() { if (this.strain >= 70) this._mood(-10); this._mood(1); }
    work(dt) { this.strain = Math.min(100, this.strain + dt); }
  }`;
  const analysis = analyse([{ file: "a.js", source: src }], { states: ["mood", "strain"] });
  const links = analysis.links.filter((l) => l.kind === "action" && l.from === "a.js:strain");
  assert.equal(links.length, 1);
  const linked = analysis.states.find((s) => s.key === "mood").writes.filter((w) => w.fn === "tired");
  assert.deepEqual(linked.map((w) => w.value), ["−10", "1"], "both impulses are found");
  // the diagram draws the threshold's signal to the −10 only
  return import("../src/diagram.js").then(({ diagram }) => {
    const model = diagram(analysis, {});
    const from = model.signals.filter((s) => s.from.endsWith(".th0") && s.from.includes("strain"));
    assert.equal(from.length, 1);
    assert.match(JSON.stringify(model.root), new RegExp(`"id":"${from[0].to.replace(/[.]/g, "\\.")}"[^}]*Δ = −10`));
  });
});

test("an ignore with a receiver (file:name@via) covers that property only, not every write of the name in the file", () => {
  const src = `class D {
    effects(fx, e) { fx.mood = Math.max(-1, fx.mood + e.mood); }
    worse(d, dt) { d.mood = Math.min(1, d.mood + 0.1 * dt); }
  }`;
  const narrow = run(src, { states: [], ignore: [{ state: "a.js:mood@fx", why: "the sum of effects" }] });
  assert.deepEqual(narrow.analysis.candidates.map((c) => c.id), ["a.js:mood"], "d.mood is still found");
  const wide = run(src, { states: [], ignore: ["a.js:mood"] });
  assert.deepEqual(wide.analysis.candidates, []);
  assert.deepEqual(wide.problems, []);
});
