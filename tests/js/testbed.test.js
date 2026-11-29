// The test bed's tool (tools/testbed.mjs): a program outside the browser in the route-setting slot.
// The example program (examples/testbed/tiny_dispatcher.py) gets every train through and answers
// the same on the same morning; a program that is silent, that answers nonsense or that ends is
// counted and treated as silent, and the morning still ends; the tool's options and its report.
import assert from "node:assert/strict";
import test from "node:test";

import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RouteSettingGame } from "../../web/arail/game/route-setting.js";
import { trial } from "../../web/arail/software/testbed.js";
import { ExternalProgram, seedsOf } from "../../tools/testbed.mjs";
import { ROOT } from "./helpers.js";

const TOOL = join(ROOT, "tools", "testbed.mjs"), TINY = join(ROOT, "examples", "testbed", "tiny_dispatcher.py");
const python = ["python3", "python"].find((cmd) => spawnSync(cmd, ["--version"]).status === 0) ?? null;
const morning = (filler, seed = 3) => trial(new RouteSettingGame({ seed, filler, people: false, fault: false }));

/** A little program for the slot, written to a file and run by Node: `body` is what it does with each message (`msg`), to `reply`. */
function program(dir, name, body) {
  const file = join(dir, `${name}.mjs`);
  writeFileSync(file, `import { createInterface } from "node:readline";\nconst reply = (x) => process.stdout.write(JSON.stringify(x) + "\\n");\nlet n = 0;\nfor await (const line of createInterface({ input: process.stdin })) {\n  const msg = JSON.parse(line);\n  n++;\n  ${body}\n}\n`);
  return `"${process.execPath}" "${file}"`;
}

test("seeds: a range, a list, one", () => {
  assert.deepEqual(seedsOf("1-4"), [1, 2, 3, 4]);
  assert.deepEqual(seedsOf("3,5,8-9"), [3, 5, 8, 9]);
  assert.deepEqual(seedsOf("7"), [7]);
  assert.throws(() => seedsOf("a few"));
});

test("the example program in Python: every train through, no error, and the same morning twice", { skip: python ? false : "no Python on this computer" }, async () => {
  const run = () => morning(new ExternalProgram(`${python} "${TINY}"`, { title: "Tiny" }));
  const a = await run(), b = await run();
  assert.equal(a.through, a.trains);
  assert.deepEqual([a.errors, a.stuck, a.passed], [0, [], true]);
  assert.ok(a.routes_program >= 18 && a.slot.calls > 500);
  for (const k of ["added_min", "kept", "routes_program", "refused", "t", "score"]) assert.equal(b[k], a[k], k);
});

test("a program outside that is silent, answers nonsense or ends: counted, treated as silent, and the morning ends", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    // answers the greeting and the first hundred observations with nothing, then is silent for good
    const silent = await morning(new ExternalProgram(program(dir, "silent", `if (n <= 100) reply({ commands: [] });`), { timeout_ms: 5 }));
    assert.ok(silent.errors > 500, `silent: ${silent.errors} errors`);
    assert.deepEqual([silent.routes_program, silent.passed, silent.t], [0, false, 2400]);
    // answers no JSON, and commands the slot does not know
    const nonsense = await morning(new ExternalProgram(program(dir, "nonsense", `if (n % 2) process.stdout.write("not json\\n"); else reply({ commands: [{ set: "Z-99" }, { derail: "everything" }] });`)));
    assert.ok(nonsense.errors > 500 && nonsense.routes_program === 0 && nonsense.refused === 0, "nothing of it reaches the interlocking");
    // ends after a while: every answer after that is its absence
    const gone = await morning(new ExternalProgram(program(dir, "gone", `if (n > 50) process.exit(3); reply({ commands: [] });`)));
    assert.ok(gone.errors > 500);
    // a command that cannot be started is an error of every answer, not a crash of the test bed
    const nowhere = await morning(new ExternalProgram("/no/such/program --here"));
    assert.ok(nowhere.errors > 500 && nowhere.t === 2400);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a program outside that answers late is waited for: it sets its routes, and an answer that comes after its time is dropped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    // the first route of every request that is asked for nowhere yet, answered a moment later
    const slow = program(dir, "slow", `
      if (msg.type === "hello") { globalThis.hello = msg; reply({ ready: true }); continue; }
      if (msg.type !== "observe") break;
      const commands = [];
      for (const q of msg.requests) {
        const at = msg.trains.find((t) => t.id === q.train)?.at ?? q.from;
        const r = globalThis.hello.routes.find((x) => x.from === at && (q.to.includes(x.to) || x.to === q.via));
        if (r && !msg.routes.some((x) => x.from === r.from && !x.passed) && !r.sections.some((s) => msg.occupied.includes(s) || msg.locked.includes(s))) { commands.push({ set: r.id, request: q.id }); break; }
      }
      await new Promise((done) => setTimeout(done, 2));
      reply({ commands });`);
    const a = await morning(new ExternalProgram(slow, { timeout_ms: 1000 }));
    assert.ok(a.routes_program >= 16 && a.errors === 0, `${a.routes_program} routes, ${a.errors} errors`);
    assert.ok(a.answer_ms >= 1, "its time to answer is measured");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the tool: ARail's programs side by side, a report and the numbers as files; options that make no sense are refused", () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    const out = execFileSync(process.execPath, [TOOL, "--seeds", "1-2", "--report", join(dir, "r.md"), "--json", join(dir, "r.json")], { encoding: "utf8" });
    assert.match(out, /timetable +seed +1 +through 9\/9/);
    assert.match(out, /# Test bed: By the timetable against First come, first served/);
    const md = readFileSync(join(dir, "r.md"), "utf8"), json = JSON.parse(readFileSync(join(dir, "r.json"), "utf8"));
    assert.match(md, /Format of the slot: arail-slot\/1\. Level normal, a route released 60 s before its train is expected, no fault, nobody at the desk\./);
    assert.deepEqual(json.programs.map((p) => [p.id, p.rows.length]), [["timetable", 2], ["first-come", 2]]);
    assert.equal(execFileSync(process.execPath, [TOOL, "--seeds", "2", "--programs", "first-come", "--quiet"], { encoding: "utf8" }), "");
    // with the level's fault, the computer's signaller is at the desk and every train gets through
    assert.match(execFileSync(process.execPath, [TOOL, "--seeds", "4", "--programs", "timetable", "--faults"], { encoding: "utf8" }), /through 9\/9/);
    for (const bad of [["--programs", "astrology"], ["--level", "nightmare"], ["--seeds", "many"], ["--lead"], ["--settings", "{"]]) {
      const res = spawnSync(process.execPath, [TOOL, ...bad], { encoding: "utf8" });
      assert.equal(res.status, 1, bad.join(" "));
      assert.ok(res.stderr.trim().length > 0);
    }
    assert.match(execFileSync(process.execPath, [TOOL, "--help"], { encoding: "utf8" }), /^Usage: node tools\/testbed\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
