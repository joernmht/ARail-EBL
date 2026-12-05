// The extractor, pattern by pattern: each test is a few lines of code and what must be found in them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyse } from "../src/extract.js";

const one = (source, states, extra = {}) => analyse([{ file: "a.js", source }], { states, ...extra });
const state = (r, key) => r.states.find((s) => s.key === key);

test("a rate: x -= r · dt is an integrator fed by r, under its condition", () => {
  const r = one(`class A { step(dt) { if (this.waiting) this.mood -= (0.002 + 0.005 * this.crowd) * dt; } }`, ["mood"]);
  const w = state(r, "mood").writes[0];
  assert.equal(w.kind, "rate");
  assert.equal(w.sign, -1);
  assert.equal(w.rate, "(0.002 + 0.005 · crowd)");
  assert.deepEqual(w.guards, ["waiting"]);
});

test("a rate through a quotient: x += k · dt / 60 is k/60 per second", () => {
  const r = one(`const K = { off_min: -6 }; class A { _m(by) { this.p = Math.max(0, Math.min(100, this.p + by)); } tick(dt) { this._m(K.off_min * dt / 60); } }`, ["p"]);
  const w = state(r, "p").writes.find((x) => x.kind === "rate");
  assert.equal(w.rate, "−0.1");
});

test("impulses: named constants are resolved, saturation is read from min/max", () => {
  const r = one(`const MOOD = { left: -0.15 }; class A { leave(p) { p.mood = Math.max(0, p.mood + MOOD.left); } board(p) { p.mood = Math.min(1, p.mood + 0.15); } }`, ["mood"]);
  const ws = state(r, "mood").writes;
  assert.deepEqual(ws.map((w) => [w.fn, w.kind, w.value, w.lo, w.hi]), [["leave", "impulse", "−0.15", "0", null], ["board", "impulse", "0.15", null, "1"]]);
});

test("a first-order lag: x += a · (r − x), with the gain from a local name", () => {
  const r = one(`class M { learn(v, rate = 0.3) { const a = this.n ? rate : 1; this.ratio += a * (v - this.ratio); } }`, ["ratio"]);
  const w = state(r, "ratio").writes[0];
  assert.equal(w.kind, "lag");
  assert.equal(w.ref, "v");
  assert.equal(w.gain, "n ? rate : 1");
});

test("a pure clamp is a limit; x = x ?? c gives the initial value", () => {
  const r = one(`class A { f(a, dt) { a.mood = Math.min(1, Math.max(0, a.mood)); a.mood = Math.min(1, (a.mood ?? 0.85) + 0.03); } }`, ["mood"]);
  const [lim, imp] = state(r, "mood").writes;
  assert.deepEqual([lim.kind, lim.lo, lim.hi], ["limit", "0", "1"]);
  assert.deepEqual([imp.kind, imp.value, imp.init], ["impulse", "0.03", "0.85"]);
});

test("accumulators: a function that adds its parameter; its calls are the impulses, also through a function that passes the parameter on", () => {
  const r = one(`
    const MOOD = { hand: -6, sorry: 3 };
    class G {
      _mood(id, by) { const r = this.resources.get(\`patience-\${id}\`); r.value = Math.max(0, Math.min(100, r.value + by)); }
      _hands(by) { this._mood("owner", by); }
      setRoute() { this._hands(MOOD.hand); }
      sorry(id) { this._mood(id, MOOD.sorry); }
    }`, ["patience-*"]);
  const s = state(r, "patience-{id}");
  assert.ok(s, "the state is named by the getter's template");
  assert.deepEqual(s.writes.map((w) => [w.fn, w.value, w.lo, w.hi]), [["setRoute", "−6", "0", "100"], ["sorry", "3", "0", "100"]]);
});

test("a random choice: the probability is read, also from an object of constants", () => {
  const r = one(`
    const ACCEPT = { true: 0.85, false: 0.25 };
    class G { _m(by) { this.p = Math.max(0, this.p + by); }
      explained(fair) { const taken = this.rng("call").next() < ACCEPT[fair]; this._m(taken ? 10 : -6); }
      maybe() { if (this.rng.chance(0.1)) this._m(-3); } }`, ["p"]);
  const [a, b] = state(r, "p").writes;
  assert.equal(a.value, "10 | −6");
  assert.equal(a.chance.p, "{true: 0.85, false: 0.25}[fair]");
  assert.equal(b.chance.p, "0.1");
});

test("thresholds: what crossing them leads to, through && and aliases; the decision a call asks", () => {
  const r = one(`
    const M = { call: 62, act: 28 };
    class G {
      _good(by) { this.resources.get("goodwill").value += by; }
      check() { const g = this.value("goodwill"); if (g < M.act && !this.done) this._acts(); else if (g < M.call) this._call(); }
      _call() { this.ask({ id: "call", options: [{ id: "promise" }, { id: "sorry" }], fallback: "sorry", then: (o) => this._good(o === "promise" ? 14 : 3) }); }
      _acts() { this.violate("complaint"); }
    }`, ["goodwill"]);
  const s = state(r, "goodwill");
  assert.deepEqual(s.thresholds.map((t) => [t.op, t.c, t.actions.join(",")]), [["<", "28", "_acts"], ["<", "62", "_call"]]);
  assert.deepEqual(r.decisions.map((d) => [d.fn, d.options.join("|"), d.fallback]), [["_call", "promise|sorry", '"sorry"']]);
  const link = r.links.find((l) => l.kind === "action");
  assert.deepEqual([link.action, link.fn, !!link.decision], ["_call", "_call", true]);
});

test("reads: only through the objects the state is written on; uses where it is not updated", () => {
  const r = one(`class P { step(p, fx, dt) { p.mood += fx.mood * dt; } draw(p) { return colour(p.mood); } other(fx) { return fx.mood; } }`, ["mood"]);
  const s = state(r, "mood");
  assert.deepEqual(s.uses.map((u) => u.fn), ["draw"]);
});

test("a coupling: one state in the update of another", () => {
  const r = one(`class A { step(dt) { this.stress += 0.1 * this.load * dt; this.load += 0.01 * dt; } f(dt) { this.mood -= this.stress * dt; } }`, ["stress", "mood", "load"]);
  const c = r.links.filter((l) => l.kind === "coupling").map((l) => `${l.from.split(":")[1]}→${l.to.split(":")[1]}`).sort();
  assert.deepEqual(c, ["load→stress", "stress→mood"]);
});

test("the same code gives the same result, whatever the order of the files", () => {
  const files = [
    { file: "b.js", source: "class B { f(dt) { this.mood -= 0.1 * dt; } g() { if (this.mood < 0.2) this.leave(); } }" },
    { file: "a.js", source: "class A { f() { this.mood = Math.max(0, this.mood - 0.3); } }" },
  ];
  const x = JSON.stringify(analyse(files, { states: ["mood"] }));
  const y = JSON.stringify(analyse([...files].reverse(), { states: ["mood"] }));
  assert.equal(x, y);
  assert.deepEqual(JSON.parse(x).states.map((s) => s.id), ["a.js:mood", "b.js:mood"]);
});

test("a guard clause: if (x >= c || done) return; is the threshold x < c, leading to the rest of the function and its question", () => {
  const r = one(`
    const M = { call: 60 };
    class Y {
      _mood(who, by) { const r = this.resources.get(\`mood-\${who}\`); r.value = Math.max(0, Math.min(100, r.value + by)); }
      _call(who) {
        if (this.over || this.value(\`mood-\${who}\`) >= M.call) return;
        this.ask({ id: "c", options: [{ id: "promise" }], then: () => this._mood(who, 14) });
      }
    }`, ["mood-*"]);
  const t = state(r, "mood-{who}").thresholds[0];
  assert.deepEqual([t.op, t.c, t.actions[0]], ["<", "60", "_call"]);
  assert.ok(r.links.some((l) => l.kind === "action" && l.decision));
});

test("a longer sum: x = clamp(x + a − b · p − c) is an impulse of a − b · p − c", () => {
  const r = one(`const H = { recover: 0.05, per: 3 }; class C { settle(p, full) { this.health = Math.max(0, Math.min(1, this.health + H.recover - H.per * p / full - 10 / full)); } }`, ["health"]);
  const w = state(r, "health").writes[0];
  assert.deepEqual([w.kind, w.value, w.lo, w.hi], ["impulse", "0.05 − 3 · p / full − 10 / full", "0", "1"]);
});

test("x = x + dt is a rate of 1, not an accumulator of the parameter dt", () => {
  const r = one(`class A { work(dt) { this.strain = Math.min(100, this.strain + dt); } }`, ["strain"]);
  const w = state(r, "strain").writes[0];
  assert.deepEqual([w.kind, w.rate, w.hi], ["rate", "1", "100"]);
});
