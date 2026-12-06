// The test bed's tool (tools/testbed.mjs): a program outside the browser in the route-setting slot.
// The example program (examples/testbed/tiny_dispatcher.py) gets every train through and answers
// the same on the same morning; a program that is silent, that answers nonsense or that ends is
// counted and treated as silent, and the morning still ends; the tool's options and its report.
import assert from "node:assert/strict";
import test from "node:test";

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RouteSettingGame, RouteSettingPlayer } from "../../web/arail/game/route-setting.js";
import { trial } from "../../web/arail/software/testbed.js";
import { ExternalProgram, SILENCES_MAX, TIMEOUT_MAX_MS, seedsOf, timeoutOk, wordsOf } from "../../tools/testbed.mjs";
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
  assert.throws(() => seedsOf("5-3"), /backwards/, "a range that names no seed is refused, not run as no morning");
  assert.throws(() => seedsOf("1,,3"));
});

test("a command line as its words: quotes keep words together, at the start of a word and inside it", () => {
  assert.deepEqual(wordsOf("python3 my.py"), ["python3", "my.py"]);
  assert.deepEqual(wordsOf(`"/usr/local/my node/node" 'my program.mjs'  --fast`), ["/usr/local/my node/node", "my program.mjs", "--fast"]);
  assert.deepEqual(wordsOf(`python3 my.py --config="my file.json" --name='Tiny one' ""`), ["python3", "my.py", "--config=my file.json", "--name=Tiny one", ""]);
  assert.deepEqual(wordsOf("  "), []);
  assert.throws(() => wordsOf(`python3 "my.py`), /not closed/);
  assert.throws(() => new ExternalProgram(`python3 "my.py`), /not closed/);
});

test("the example program in Python: every train through, no error, and the same morning twice", { skip: python ? false : "no Python on this computer" }, async () => {
  const run = () => morning(new ExternalProgram(`${python} "${TINY}"`, { title: "Tiny" }));
  const a = await run(), b = await run();
  assert.equal(a.through, a.trains);
  assert.deepEqual([a.errors, a.stuck, a.passed], [0, [], true]);
  assert.ok(a.routes_program >= 18 && a.slot.calls > 500);
  for (const k of ["added_min", "kept", "routes_program", "refused", "t", "score"]) assert.equal(b[k], a[k], k);
});

test("a program ended by a signal from outside is not waited for when the run is over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    const p = new ExternalProgram(program(dir, "patient", `reply({ commands: [] });`), { timeout_ms: 1500 });
    await p.start({ routes: [] });
    const child = p.child, gone = new Promise((done) => child.on("exit", done));
    process.kill(child.pid, "SIGKILL");
    await gone;
    assert.deepEqual([child.exitCode, child.signalCode, child.killed], [null, "SIGKILL", false], "ended from outside: no exit code, and not by us");
    assert.equal(p.ended, "SIGKILL");
    const t0 = performance.now();
    await p.stop();
    assert.ok(performance.now() - t0 < 250, `stop took ${Math.round(performance.now() - t0)} ms (it waited 500 ms for an exit that had been told)`);
    assert.equal(p.child, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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

/** A program for the slot that sets routes: for every request the first route towards where its train must get to, if it is free. */
const ROUTER = `
  if (msg.type === "hello") { globalThis.hello = msg; reply({ ready: true }); continue; }
  if (msg.type !== "observe") break;
  const commands = [], taken = new Set(msg.routes.filter((x) => !x.passed).map((x) => x.from)), busy = new Set([...msg.occupied, ...msg.locked]);
  for (const q of msg.requests) {
    const at = msg.trains.find((t) => t.id === q.train)?.at ?? q.from;
    const r = globalThis.hello.routes.find((x) => x.from === at && (q.to.includes(x.to) || x.to === q.via));
    if (!r || taken.has(r.from) || r.sections.some((s) => busy.has(s))) continue;
    taken.add(r.from);
    for (const s of r.sections) busy.add(s);
    commands.push({ set: r.id, request: q.id });
  }
  reply({ commands });`;

test("a program outside that leaves a line unanswered: saying the line's number back keeps its answers paired; without it the program is ended, not waited for all morning", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    // every line told has its number
    const lines = [];
    const numbered = new ExternalProgram(program(dir, "numbered", ROUTER.replaceAll("reply({", "reply({ n: msg.n,").replace("const commands", "if (n === 40 || n === 300) continue;\n  const commands")), { timeout_ms: 1500, trace: (dir_, line) => dir_ === "out" && lines.length < 3 && lines.push(JSON.parse(line)) });
    const a = await morning(numbered);
    assert.deepEqual(lines.map((l) => [l.type, l.n]), [["hello", 1], ["observe", 2], ["observe", 3]]);
    assert.equal(a.errors, 2, `two lines got no answer, and every other answer was taken: ${a.errors} errors`);
    assert.deepEqual([a.through, a.stuck], [9, []]);
    // the same program without the numbers: its answers are one behind from the line it left out, nothing is taken any more, and it is ended
    const began = Date.now(), said = new Set();
    const unnumbered = new ExternalProgram(program(dir, "unnumbered", ROUTER.replace("const commands", "if (n === 40) continue;\n  const commands")), { timeout_ms: 20, trace: (dir_, line) => dir_ === "err" && said.add(line) });
    const g = new RouteSettingGame({ seed: 3, filler: unnumbered, people: false, fault: false });
    const b = await trial(g);
    assert.match(g.slot.faults.at(-1).text, new RegExp(`the program has ended \\(no answer to ${SILENCES_MAX} lines in a row\\)`));
    assert.ok(b.errors > 500 && b.t === 2400, "counted, and the morning ends");
    assert.ok(Date.now() - began < 20000, "the morning is not spent waiting");
    assert.ok([...said].some((line) => /given up, and dropped: say the line's n back/.test(line)), "with --trace, an answer that is dropped is said, with what to do about it");
    // a character of several bytes that comes in two pieces is still that character
    const heard = [];
    const halves = new ExternalProgram(program(dir, "halves", `
      if (msg.type !== "hello") break;
      const bytes = Buffer.from(JSON.stringify({ commands: [], name: "Grünfink" }) + "\\n"), cut = bytes.indexOf(0xc3) + 1;
      process.stdout.write(bytes.subarray(0, cut));
      await new Promise((done) => setTimeout(done, 30));
      process.stdout.write(bytes.subarray(cut));`), { timeout_ms: 1500, trace: (dir_, line) => dir_ === "in" && heard.push(line) });
    await halves.start({ routes: [] });
    await halves.stop();
    assert.deepEqual(heard.map((l) => JSON.parse(l).name), ["Grünfink"]);
    assert.throws(() => new ExternalProgram("x", { timeout_ms: Number("2s") }), /milliseconds/);
    // a time no timer can wait (Node takes it as 1 ms: every line would be given up at once) is refused, with a message
    for (const ms of [TIMEOUT_MAX_MS + 1, 3e9, Infinity, 0, -5]) {
      assert.equal(timeoutOk(ms), false, String(ms));
      assert.throws(() => new ExternalProgram("x", { timeout_ms: ms }), /milliseconds/, String(ms));
    }
    assert.equal(timeoutOk(TIMEOUT_MAX_MS), true);
    assert.equal(new ExternalProgram("x", { timeout_ms: TIMEOUT_MAX_MS }).timeout_ms, 2147483647);
    assert.throws(() => new ExternalProgram(" "), /command/, "no command is refused, not started and found silent");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a program outside and a fault: after the route setting is restarted the program is started again, and one program serves morning after morning", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arail-testbed-"));
  try {
    const outside = new ExternalProgram(program(dir, "router", ROUTER), { timeout_ms: 1000 }), book = new RouteSettingPlayer();
    const starts = [];
    const start = outside.start.bind(outside);
    outside.start = async (hello) => {
      await start(hello);
      starts.push(outside.child.pid);
    };
    const run = async (seed) => {
      const g = new RouteSettingGame({ seed, filler: outside, people: false, fault: { kind: "program-down", at: 600 } });
      const a = await trial(g, { hands: (x) => book.hands(x) });
      return { a, g, after: g.trains.filter((tr) => tr.enter > 900 && tr.routes.some((r) => r.by === "program")).map((tr) => tr.id) };
    };
    const one = await run(3);
    assert.equal(one.g.fault.seen != null && one.g.it.system("route-setting").restarts === 1, true, "the computer's signaller had it restarted");
    assert.equal(starts.length, 2, "started for the morning, and again after the restart");
    assert.equal(one.a.errors, 0, `after the restart it answers again: ${JSON.stringify(one.g.slot.faults.slice(0, 3))}`);
    assert.ok(one.after.length >= 3, `the later trains run on routes the program asked for: ${one.after}`);
    assert.deepEqual([one.a.through, one.a.stuck], [9, []]);
    // the same program on the next morning: one process at a time, each ended before the next is started
    const two = await run(4);
    assert.equal(starts.length, 4);
    assert.equal(new Set(starts).size, 4, "four processes, one after the other");
    assert.equal(two.a.errors, 0);
    assert.deepEqual([two.a.through, two.a.stuck], [9, []]);
    assert.equal(outside.child, null, "left, the last process is ended");
    assert.deepEqual([outside.waiting.length, outside.skip], [0, 0], "no answer is left waiting, and none is owed");
    // the same morning again is the same morning
    const again = await run(3);
    for (const k of ["added_min", "kept", "routes_program", "routes_hand", "refused", "score"]) assert.equal(again.a[k], one.a[k], k);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the tool runs from a folder with a space in its name", () => {
  const dir = mkdtempSync(join(tmpdir(), "arail test bed "));
  try {
    cpSync(join(ROOT, "tools", "testbed.mjs"), join(dir, "tools", "testbed.mjs"), { recursive: true });
    cpSync(join(ROOT, "web", "arail"), join(dir, "web", "arail"), { recursive: true });
    const out = execFileSync(process.execPath, [join(dir, "tools", "testbed.mjs"), "--seeds", "2", "--programs", "timetable"], { encoding: "utf8" });
    assert.match(out, /timetable +seed +2 +through 9\/9/);
    assert.match(out, /^1 morning \(seed 2\), the same for each program\.$/m);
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
    for (const bad of [["--programs", "astrology"], ["--level", "nightmare"], ["--seeds", "many"], ["--seeds", "5-3"], ["--lead"], ["--timeout", "2s"], ["--timeout", "0"], ["--timeout", "3000000000"], ["--timeout", "Infinity"], ["--external", " "], ["--external", "python3 'my.py"], ["--settings", "{"]]) {
      const res = spawnSync(process.execPath, [TOOL, ...bad], { encoding: "utf8" });
      assert.equal(res.status, 1, bad.join(" "));
      assert.ok(res.stderr.trim().length > 0);
      assert.doesNotMatch(res.stderr, /\n\s+at /, `${bad.join(" ")}: a message, no stack trace`);
    }
    assert.match(execFileSync(process.execPath, [TOOL, "--help"], { encoding: "utf8" }), /^Usage: node tools\/testbed\.mjs/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
