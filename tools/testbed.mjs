#!/usr/bin/env node
// ARail as a test bed: run a program in the route-setting slot against the simulated mornings of Bf
// Neustadt, without the app, and compare it with ARail's own programs (docs/software.md).
//
//   node tools/testbed.mjs                                  # ARail's two programs on 20 mornings
//   node tools/testbed.mjs --external "python3 examples/testbed/tiny_dispatcher.py" --seeds 1-30
//   node tools/testbed.mjs --programs first-come --settings '{"locking":"full-route"}' --report run.md
//   node tools/testbed.mjs --external "python3 my.py" --seeds 7 --trace           # one morning, what was told and answered
//
// Options: --programs a,b (ARail's programs: timetable, first-come; default both), --external CMD (a
// program outside: it is started once per morning, told `hello` and every `observe` as one line of JSON
// on its standard input, and answers each with one line on its standard output; every line told has a
// number `n`, and an answer that says it back is paired by it; see docs/software.md),
// --name TEXT (what the external program is called in the report), --seeds 1-20 | 3,5,8 | 7 (the
// mornings), --level training|normal|hard (which trains come late; default normal), --lead S (how
// early a route is released, default 60), --settings JSON (given to the program in `hello`),
// --faults (the level's software fault happens too, and the computer's signaller restarts the
// system: without it nobody is at the desk and no system fails), --timeout MS (how long an external
// program may take to answer, default 2000; one that answers none of 20 lines in a row is ended), --report FILE (the comparison as Markdown), --json FILE
// (every morning's numbers), --trace (print every line told and answered; one seed), --quiet.
//
// What runs outside reaches ARail only through the slot: an answer that is no command of the slot is
// dropped and counted, a program that is silent, slow or gone is counted and treated as silent, and
// the interlocking of the simulation checks every route it is asked for.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LEVELS, RouteSettingGame, RouteSettingPlayer } from "../web/arail/game/route-setting.js";
import { PROGRAMS } from "../web/arail/software/route-setting.js";
import { SLOT_FORMAT } from "../web/arail/software/slots.js";
import { compare, report } from "../web/arail/software/testbed.js";

/**
 * A command line as its words: split at blanks, with what is in single or double quotes kept
 * together, at the start of a word or inside it (`--config="my file.json"` is one word:
 * `--config=my file.json`). Nothing else of a shell: no escapes, variables or patterns.
 * @param {string} command
 * @returns {string[]}
 */
export function wordsOf(command) {
  const words = [];
  let word = null, quote = null;
  for (const ch of String(command)) {
    if (quote) {
      if (ch === quote) quote = null;
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      word ??= "";
    } else if (/\s/.test(ch)) {
      if (word != null) words.push(word);
      word = null;
    } else word = (word ?? "") + ch;
  }
  if (quote) throw new Error(`A quote (${quote}) is not closed in: ${command}`);
  if (word != null) words.push(word);
  return words;
}

/** How many lines in a row a program outside may leave without an answer in time before it is taken as hung, and ended. */
export const SILENCES_MAX = 20;

/** The longest time to answer that can be asked for (ms): Node's timers take a longer delay as 1 ms. */
export const TIMEOUT_MAX_MS = 2 ** 31 - 1;

/** Whether this is a time a program may be given to answer: milliseconds, more than 0, no more than a timer can wait. */
export const timeoutOk = (ms) => Number.isFinite(ms) && ms > 0 && ms <= TIMEOUT_MAX_MS;

/**
 * A program outside the browser, as what fills a slot: started as a process, told one line of JSON
 * at a time, answering each with one line. A line it does not answer in time, a line that is no
 * JSON, and a process that has ended are answered here in its place, with an error the slot counts.
 *
 * Every line told has a number `n`. An answer that says it back (`{"n": 7, "commands": [...]}`) is
 * the answer to that line, whatever came between: a program may then leave a line unanswered. An
 * answer without it is paired by the order: it is the answer to the oldest line still owed one, so
 * such a program must answer every line. A program that answers none of `SILENCES_MAX` lines in a
 * row in time is ended: a morning is not spent waiting for it.
 */
export class ExternalProgram {
  /**
   * @param {string} command the command line that starts it ("python3 my_dispatcher.py")
   * @param {{title?: string, timeout_ms?: number, trace?: ((dir: "in" | "out" | "err", line: string) => void) | null, cwd?: string}} [options]
   */
  constructor(command, { title = command, timeout_ms = 2000, trace = null, cwd = process.cwd() } = {}) {
    this.id = "external";
    this.title = title;
    this.about = `A program outside ARail: ${command}`;
    this.source = command;
    this.command = command;
    if (!wordsOf(command ?? "").length) throw new TypeError("A program outside needs the command that starts it");
    if (!timeoutOk(timeout_ms)) throw new TypeError(`The time a program has to answer must be a number of milliseconds, more than 0 and at most ${TIMEOUT_MAX_MS} (not ${timeout_ms})`);
    this.timeout_ms = timeout_ms;
    this.trace = trace;
    this.cwd = cwd;
    this.child = null;
    /**
     * The lines waiting for their answer, oldest first: `{n, done, timer}`; the answers still owed
     * for lines given up, by a program that does not say `n` back; the lines in a row that got no
     * answer in time; why the process ended.
     */
    this.waiting = [];
    this.skip = 0;
    this.silences = 0;
    this.ended = null;
    this._n = 0;
    this._buffer = "";
  }

  /** Start the process and tell it what does not change; its first line back is its greeting. */
  async start(hello) {
    await this.stop();
    this.ended = null;
    this.skip = 0;
    this.silences = 0;
    this._buffer = "";
    const [cmd, ...args] = wordsOf(this.command);
    const child = (this.child = spawn(cmd, args, { cwd: this.cwd, stdio: ["pipe", "pipe", "pipe"] }));
    const over = (why) => {
      if (this.child !== child) return;
      // (ended here for its silence: that is why, not the signal that ended it)
      this.ended ??= why;
      for (const w of this.waiting.splice(0)) {
        clearTimeout(w.timer);
        w.done({ error: `the program has ended (${this.ended})` });
      }
    };
    child.on("error", (e) => over(e.message));
    child.on("exit", (code, signal) => over(signal ?? `exit ${code}`));
    child.stdin.on("error", () => {});
    // (as text: a character of several bytes that comes in two pieces is still that character)
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (d) => this.trace?.("err", String(d).trimEnd()));
    child.stdout.on("data", (d) => {
      this._buffer += d;
      for (let i = this._buffer.indexOf("\n"); i >= 0; i = this._buffer.indexOf("\n")) {
        const line = this._buffer.slice(0, i).trim();
        this._buffer = this._buffer.slice(i + 1);
        if (line) this._answered(line);
      }
    });
    await this._tell({ type: "hello", ...hello });
  }

  /**
   * A line from the program. With the `n` of a line told: the answer to that line (to one given up:
   * dropped). Without: the answer to the oldest line that is owed one, given up or waiting.
   */
  _answered(line) {
    this.trace?.("in", line);
    let reply;
    try {
      reply = JSON.parse(line);
    } catch {
      reply = { error: `not JSON: ${line.slice(0, 60)}` };
    }
    let w;
    if (Number.isInteger(reply?.n)) {
      // (it says which line it answers: nothing is owed by the order)
      this.skip = 0;
      const i = this.waiting.findIndex((x) => x.n === reply.n);
      if (i < 0) return;
      [w] = this.waiting.splice(i, 1);
    } else {
      if (this.skip > 0) {
        this.trace?.("err", "(taken for the answer to a line that was given up, and dropped: say the line's n back to pair answers with lines)");
        return void this.skip--;
      }
      w = this.waiting.shift();
      if (!w) return;
    }
    clearTimeout(w.timer);
    this.silences = 0;
    w.done(reply);
  }

  /** Tell the program a line, with its number, and wait for its answer, at most the time it has. */
  _tell(message) {
    if (this.ended || !this.child) return Promise.resolve({ error: `the program has ended (${this.ended ?? "not started"})` });
    return new Promise((done) => {
      const w = { n: ++this._n, done, timer: null }, child = this.child;
      w.timer = setTimeout(() => {
        const i = this.waiting.indexOf(w);
        if (i < 0) return;
        this.waiting.splice(i, 1);
        // (its answer may still come: it is then dropped, by its number, or as the next line that comes)
        this.skip++;
        done({ error: `no answer within ${this.timeout_ms} ms` });
        if (++this.silences >= SILENCES_MAX && this.child === child) {
          this.ended = `no answer to ${SILENCES_MAX} lines in a row`;
          child.kill();
        }
      }, this.timeout_ms);
      this.waiting.push(w);
      const { type, ...rest } = message, line = JSON.stringify({ type, n: w.n, ...rest });
      this.trace?.("out", line);
      child.stdin.write(`${line}\n`);
    });
  }

  decide(observation) {
    return this._tell({ type: "observe", ...observation });
  }

  /** The run is over: the program is told, and its process ended. */
  async stop() {
    const child = this.child;
    if (!child) return;
    this.child = null;
    for (const w of this.waiting.splice(0)) {
      clearTimeout(w.timer);
      w.done({ error: "the run is over" });
    }
    // (one that has ended already, by itself or by a signal from outside, is not waited for: its exit has been told)
    if (child.exitCode == null && child.signalCode == null && !child.killed) {
      try {
        child.stdin.write(`${JSON.stringify({ type: "bye" })}\n`);
        child.stdin.end();
      } catch { /* it has gone already */ }
      await new Promise((done) => {
        const t = setTimeout(() => {
          child.kill();
          done();
        }, 500);
        child.on("exit", () => {
          clearTimeout(t);
          done();
        });
      });
    }
  }
}

/** The seeds an option names: "1-20", "3,5,8", "7". */
export function seedsOf(text) {
  const out = [];
  for (const part of String(text).split(",")) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!m) throw new Error(`--seeds: "${part}" is no seed or range of seeds`);
    if (Number(m[2] ?? m[1]) < Number(m[1])) throw new Error(`--seeds: "${part}" runs backwards`);
    for (let s = Number(m[1]); s <= Number(m[2] ?? m[1]); s++) out.push(s);
  }
  return out;
}

async function main(args) {
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };
  const opt = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    if (i < 0) return fallback;
    const v = args[i + 1];
    if (v == null || v.startsWith("--")) fail(`--${name} needs a value`);
    return v;
  };
  if (args.includes("--help")) {
    console.log('Usage: node tools/testbed.mjs [--programs timetable,first-come] [--external "CMD"] [--name TEXT] [--seeds 1-20] [--level normal] [--lead 60] [--settings JSON] [--faults] [--timeout 2000] [--report FILE] [--json FILE] [--trace] [--quiet]');
    return;
  }
  const external = opt("external", null), quiet = args.includes("--quiet"), trace = args.includes("--trace"), faults = args.includes("--faults");
  try {
    if (external != null && !wordsOf(external).length) fail("--external needs the command that starts the program");
  } catch (e) {
    fail(`--external: ${e.message}`);
  }
  const ids = opt("programs", external ? "timetable" : Object.keys(PROGRAMS).join(",")).split(",").map((x) => x.trim()).filter(Boolean);
  for (const id of ids) if (!PROGRAMS[id]) fail(`--programs: there is no program "${id}" (there are: ${Object.keys(PROGRAMS).join(", ")})`);
  const level = opt("level", "normal"), lead = Number(opt("lead", 60)), timeout_ms = Number(opt("timeout", 2000));
  if (!LEVELS[level]) fail(`--level must be one of ${Object.keys(LEVELS).join(", ")}`);
  if (!(lead >= 0)) fail("--lead must be a number of seconds, 0 or more");
  if (!timeoutOk(timeout_ms)) fail(`--timeout must be a number of milliseconds, more than 0 and at most ${TIMEOUT_MAX_MS} (about 24 days)`);
  let seeds, settings;
  try {
    seeds = seedsOf(opt("seeds", trace ? "1" : "1-20"));
    settings = JSON.parse(opt("settings", "{}"));
  } catch (e) {
    fail(e.message);
  }
  const world = (extra) => (seed) => new RouteSettingGame({ seed, level, lead, settings, people: false, ...(faults ? {} : { fault: false }), ...extra });
  const programs = ids.map((id) => ({ id, title: PROGRAMS[id], world: world({ program: id }) }));
  if (external) {
    const title = opt("name", external);
    const say = trace ? (dir, line) => console.log(`${dir === "out" ? "→" : dir === "in" ? "←" : "!"} ${line}`) : null;
    programs.push({ id: "external", title, world: world({ filler: new ExternalProgram(external, { title, timeout_ms, trace: say }) }) });
  }
  const book = new RouteSettingPlayer();
  const result = await compare({
    programs, seeds, hands: faults ? (g) => book.hands(g) : null,
    onTrial: quiet ? null : (r) => console.log(`${String(r.program).padEnd(10)} seed ${String(r.seed).padStart(3)}  through ${r.through}/${r.trains}  added ${String(r.added_min).padStart(5)} min  connections ${r.kept}/${r.connections}  refused ${r.refused}  errors ${r.errors}${r.stuck.length ? `  stuck: ${r.stuck.join(", ")}` : ""}`),
  });
  const text = report(result);
  if (!quiet) console.log(`\n${text}`);
  const file = opt("report", null), json = opt("json", null);
  if (file) writeFileSync(resolve(file), `${text}\n\nFormat of the slot: ${SLOT_FORMAT}. Level ${level}, a route released ${lead} s before its train is expected${faults ? ", with the level's software fault and the computer's signaller at the desk" : ", no fault, nobody at the desk"}.\n`);
  if (json) writeFileSync(resolve(json), `${JSON.stringify(result, null, 1)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
