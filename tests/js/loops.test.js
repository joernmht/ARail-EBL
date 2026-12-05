// The hidden page of the control loops (web/loops/, drawn by tools/regelkreis from the code): it is
// what the code gives now, and what it found agrees with the constants of the code. When this fails
// after a change of the code: `npm run loops` draws the page again (commit web/loops/ with the change).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { GOODWILL } from "../../web/arail/game/dispatcher.js";
import { MOOD as ROUTE_MOOD } from "../../web/arail/game/route-setting.js";
import { MOOD as WORKS_MOOD } from "../../web/arail/game/works.js";
import { MOOD as YARD_MOOD } from "../../web/arail/game/yard.js";
import { LEARNING } from "../../web/arail/core/modes.js";
import { HEALTH } from "../../web/arail/game/contract-manager.js";
import { check, generate, loadConfig } from "../../tools/regelkreis/src/index.js";
import { ROOT } from "./helpers.js";

const CONFIG = join(ROOT, "tools", "loops.config.json");
const made = generate(loadConfig(CONFIG));
const state = (id) => made.analysis.states.find((s) => s.id === id);

test("web/loops/ is what the code gives now (else: npm run loops)", () => {
  const r = check(loadConfig(CONFIG));
  assert.deepEqual(r.stale, [], "the control loops are not what the code gives now: run `npm run loops` and commit web/loops/");
});

test("every mechanism is in a loop or feeds one, and is known (else: tools/loops.config.json)", () => {
  // A state of the diagram that is in no loop and feeds none fails, unless "open" acknowledges it with
  // the reason; a property that is updated like a state (a lag, a sum held within limits) and that the
  // configuration does not name fails, until it is added to "states" or to "ignore" with the reason.
  assert.deepEqual(made.audit.problems, [], `the control loops' audit:\n${made.audit.problems.join("\n")}`);
  const by = Object.fromEntries(made.audit.states.map((s) => [s.id, s.status]));
  for (const id of ["web/arail/game/dispatcher.js:goodwill-{ru}", "web/arail/game/route-setting.js:patience-{id}", "web/arail/game/works.js:mood-{who}", "web/arail/game/workshop.js:mood-{who}", "web/arail/game/yard.js:mood-{who}"]) assert.equal(by[id], "loop", id);
  assert.equal(by["web/arail/game/works.js:strain"], "feeds");
});

test("the page is hidden: not indexed, and linked from no other page or script", async () => {
  assert.match(made.html, /<meta name="robots" content="noindex, nofollow">/);
  const { readFileSync, readdirSync, statSync } = await import("node:fs");
  const pages = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) {
        if (f !== "loops" && f !== "vendor") walk(p);
      } else if (f.endsWith(".html") || f.endsWith(".js")) pages.push(p);
    }
  };
  walk(join(ROOT, "web"));
  // an href in a page, or an address of it in a script that makes links ("../loops/", "/loops")
  for (const p of pages) assert.doesNotMatch(readFileSync(p, "utf8"), /href="[^"]*loops\/?"|["'`][^"'`\s]*(?:\.\.\/|\/)loops\/?["'`#?]/, `${p} links to the hidden page`);
});

test("every role game's patience is a loop closed through a decision: below its mark it phones, the answer goes back", () => {
  for (const id of ["web/arail/game/dispatcher.js:goodwill-{ru}", "web/arail/game/route-setting.js:patience-{id}", "web/arail/game/works.js:mood-{who}", "web/arail/game/workshop.js:mood-{who}", "web/arail/game/yard.js:mood-{who}"]) {
    assert.ok(state(id), `${id} is found`);
    assert.ok(made.analysis.links.some((l) => l.kind === "action" && l.from === id && l.to === id && l.decision), `${id}: a threshold phones and the answer goes back`);
    const s = state(id);
    assert.ok(s.writes.some((w) => w.lo === "0" && w.hi === "100"), `${id}: held within 0 … 100`);
  }
});

test("what was found agrees with the constants of the code", () => {
  const goodwill = state("web/arail/game/dispatcher.js:goodwill-{ru}");
  assert.deepEqual(goodwill.thresholds.map((t) => Number(t.c)).sort((a, b) => a - b), [GOODWILL.complaint, GOODWILL.call]);
  const values = goodwill.writes.map((w) => w.value);
  for (const k of ["promise", "broken", "sorry", "moved", "declined"]) assert.ok(values.includes(String(GOODWILL[k]).replace("-", "−")), `goodwill gets ${k} (${GOODWILL[k]})`);
  const patience = state("web/arail/game/route-setting.js:patience-{id}");
  assert.ok(patience.thresholds.some((t) => t.c.includes(`owner: ${ROUTE_MOOD.call.owner}`)));
  assert.ok(patience.writes.some((w) => w.value === "10 | −6" && w.chance), "an explanation is taken or not, by a draw");
  const works = state("web/arail/game/works.js:mood-{who}");
  assert.deepEqual(works.thresholds.map((t) => Number(t.c)).sort((a, b) => a - b), [WORKS_MOOD.act, WORKS_MOOD.call]);
  const yard = state("web/arail/game/yard.js:mood-{who}");
  assert.deepEqual(yard.thresholds.map((t) => Number(t.c)).sort((a, b) => a - b), [YARD_MOOD.act, YARD_MOOD.call]);
  const experience = state("web/arail/core/modes.js:table").writes.find((w) => w.kind === "lag");
  assert.match(experience.gain, new RegExp(`^${LEARNING.rate} `));
});

test("the contract game's health closes through a declared link, whose numbers are still those of the code", () => {
  // below HEALTH.cuts_below the operator's own failures rise × HEALTH.cuts (ContractGame._rates): the code makes that
  // threshold, the configuration declares where it leads (more penalties, less health), so both must agree
  const cut = state("web/arail/game/contract-manager.js:health").thresholds.find((t) => t.fn === "_rates");
  assert.ok(cut, "_rates still compares the health with a threshold");
  assert.deepEqual([cut.op, Number(cut.c), cut.actions.join()], ["<", HEALTH.cuts_below, `→ ${HEALTH.cuts}`]);
  const link = loadConfig(CONFIG).links.find((l) => l.from === l.to && l.from.endsWith("contract-manager.js:health"));
  // (the numbers as they stand: 0.3 must not pass for 0.35)
  const said = (n) => new RegExp(`(?<![\\d.])${String(n).replace(".", "\\.")}(?![\\d.])`).test(link.label);
  assert.ok(said(HEALTH.cuts_below) && said(HEALTH.cuts) && /below/.test(link.label), `the declared link says "${link.label}", the code: below ${HEALTH.cuts_below}, × ${HEALTH.cuts}`);
});

test("the passengers' mood: an integrator within 0 … 1, rates while waiting, impulses at the doors", () => {
  const mood = state("web/arail/sims/passengers.js:mood");
  assert.ok(mood.writes.some((w) => w.kind === "limit" && w.lo === "0" && w.hi === "1"));
  assert.ok(mood.writes.filter((w) => w.kind === "rate").length >= 3);
  const impulses = mood.writes.filter((w) => w.kind === "impulse").map((w) => `${w.fn} ${w.value}`);
  for (const x of ["_board 0.15", "_deny −0.25", "_departing −0.35"]) assert.ok(impulses.includes(x), x);
  // the mood of the simulations is shown, not fed back: nothing in the code reacts to it but cards and colours
  assert.ok(mood.thresholds.every((t) => t.fn === "card"));
});
