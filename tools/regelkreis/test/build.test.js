// The way from a configuration to the page: the example is up to date, the build is deterministic,
// and the layout draws every signal without a block on top of another, open or closed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, generate, globToRegExp, loadConfig } from "../src/build.js";
import { index, isGroup, layout } from "../viewer/layout.js";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const EXAMPLE = join(ROOT, "examples", "bus-stop", "regelkreis.config.json");
const measure = (t, style) => String(t ?? "").length * (style === "tf" ? 6.7 : style === "small" ? 5.8 : 7.3);

test("globs: * within a folder, ** across folders", () => {
  assert.ok(globToRegExp("src/**/*.js").test("src/a/b/c.js"));
  assert.ok(globToRegExp("src/**/*.js").test("src/c.js"));
  assert.ok(!globToRegExp("src/*.js").test("src/a/c.js"));
});

test("the example's diagram is what its code gives now (run `npm run example` after changing it)", () => {
  const r = check(loadConfig(EXAMPLE));
  assert.deepEqual(r.stale, []);
});

test("building twice gives the same files, byte for byte", () => {
  const cfg = loadConfig(EXAMPLE);
  const a = generate(cfg), b = generate(cfg);
  assert.equal(a.json, b.json);
  assert.equal(a.html, b.html);
});

test("the example has its three loops: the lag, the mood with its impulses, the patience closed through a decision", () => {
  const { analysis, model } = generate(loadConfig(EXAMPLE));
  assert.deepEqual(analysis.states.map((s) => s.key), ["expected", "mood", "patience"]);
  assert.equal(analysis.states[0].writes.find((w) => w.kind === "lag").gain, "0.2");
  const p = analysis.states[2];
  assert.deepEqual(p.thresholds.map((t) => `${t.op}${t.c}→${t.actions}`), ["<40→_acts", "<70→_call"]);
  assert.ok(analysis.links.some((l) => l.kind === "action" && l.from.endsWith(":patience") && l.to.endsWith(":patience") && l.decision));
  assert.ok(analysis.links.some((l) => l.kind === "threshold" && l.from.endsWith(":mood") && l.to.endsWith(":patience")));
  assert.ok(model.signals.every((s) => index(model.root).has(s.from) && index(model.root).has(s.to)), "every signal ends at a block");
});

/** Two solid boxes on top of each other? */
function overlaps(L, idx, open) {
  const visible = (id) => {
    for (let c = idx.get(id).parent; c != null; c = idx.get(c).parent) if (idx.get(c).parent != null && !open.has(c)) return false;
    return true;
  };
  const solid = [...L.boxes.values()].filter((b) => b.depth > 0 && visible(b.node.id) && !(b.group && b.open));
  const out = [];
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i], b = solid[j];
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push(`${a.node.id} × ${b.node.id}`);
    }
  }
  return out;
}

test("the layout, closed and open: every signal routed, no block on another, lines only in free space", () => {
  const { model } = generate(loadConfig(EXAMPLE));
  const idx = index(model.root);
  const groups = [...idx.values()].filter((x) => isGroup(x.node) && x.parent).map((x) => x.node.id);
  for (const open of [new Set(), new Set(groups.filter((g) => idx.get(g).depth <= 1)), new Set(groups)]) {
    const L = layout(model, open, measure);
    assert.deepEqual(overlaps(L, idx, open), []);
    for (const r of L.routes) {
      assert.ok(r.cells.length > 0, `${r.signal.from} → ${r.signal.to} is routed`);
      for (let i = 1; i < r.points.length; i++) {
        const [a, b] = [r.points[i - 1], r.points[i]];
        assert.ok(a[0] === b[0] || a[1] === b[1], "orthogonal");
      }
    }
  }
});

test("a configuration of an earlier version fails with what to change; a malformed ignore says which entry", async () => {
  const { checkConfig } = await import("../src/build.js");
  const { analyse } = await import("../src/extract.js");
  assert.throws(() => checkConfig({ open: 3 }), /"open": 3 is the depth of an earlier version: it is called "depth" now/);
  assert.throws(() => checkConfig({ open: ["a"] }), /"open" must be a map/);
  assert.doesNotThrow(() => checkConfig({ open: { "a.js:x": "why" }, depth: 3 }));
  assert.throws(() => analyse([{ file: "a.js", source: "" }], { ignore: ["a.js:x", { path: "a.js:pos", why: "kinematics" }] }), /"ignore" entry 2 \(\{"path":"a.js:pos","why":"kinematics"\}\) is neither/);
});

test("the page: text of the analysed code cannot end the inline script or open a comment in it, and a title is taken as it is", async () => {
  const { page } = await import("../src/build.js");
  const { analysis, model } = generate(loadConfig(EXAMPLE));
  void analysis;
  const nasty = "x < 3 <!--<script> </script> $' $& $`";
  const html = page({ ...model, title: "Costs in $'s <b>", description: nasty });
  // the model, as the browser's script reads it: one statement in one element, the text as it was
  const m = /<script>window\.REGELKREIS_MODEL = (.*);<\/script>/.exec(html);
  assert.ok(m, "the model is inline, on one line");
  assert.ok(!m[1].includes("<"), "no < of the model reaches the HTML parser");
  assert.equal(JSON.parse(m[1]).description, nasty);
  assert.equal(JSON.parse(m[1]).title, "Costs in $'s <b>");
  // (a string as the replacement would expand $' to the rest of the template)
  assert.equal(html.match(/<title>.*<\/title>/g).length, 1);
  assert.match(html, /<title>Costs in \$(&#39;|')s &lt;b&gt;<\/title>/);
  assert.equal(html.match(/<\/html>/g).length, 1);
});
