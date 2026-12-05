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
