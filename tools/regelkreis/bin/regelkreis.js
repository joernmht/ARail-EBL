#!/usr/bin/env node
/**
 * regelkreis: extracts control loops from JavaScript code and draws them as a block diagram.
 *
 *   regelkreis build -c regelkreis.config.json    write <out>/model.json and <out>/index.html
 *   regelkreis check -c regelkreis.config.json    exit 1 when they are not what the code gives now
 *   regelkreis list  -c regelkreis.config.json    the states found, as text
 *   regelkreis audit -c regelkreis.config.json    exit 1 unless every state is in a loop or feeds one, and every mechanism is known
 */
import { build, check, generate, loadConfig } from "../src/build.js";

const [cmd = "help", ...rest] = process.argv.slice(2);
const arg = (name, short) => {
  const i = rest.findIndex((a) => a === `--${name}` || a === `-${short}`);
  return i >= 0 ? rest[i + 1] : null;
};
const configFile = arg("config", "c") || "regelkreis.config.json";

function help() {
  console.log(`regelkreis: control loops from JavaScript code, as a block diagram

Usage:
  regelkreis build [-c regelkreis.config.json]   write model.json and index.html into the config's "out"
  regelkreis check [-c regelkreis.config.json]   exit 1 when they differ from what the code gives now (for CI)
  regelkreis list  [-c regelkreis.config.json]   print the states, their updates, thresholds and links
  regelkreis audit [-c regelkreis.config.json]   exit 1 unless every state is in a loop or feeds one, and every
                                                 property updated like a state is in "states" or "ignore"

See https://github.com/joernmht/regelkreis#readme`);
}

try {
  if (cmd === "build") {
    const cfg = loadConfig(configFile);
    const g = build(cfg);
    const n = g.analysis.states.length;
    console.log(`${n} ${n === 1 ? "state" : "states"} in ${g.files.length} files → ${cfg.out}/index.html`);
    for (const d of g.analysis.diagnostics) console.warn(`note: ${d}`);
  } else if (cmd === "check") {
    const cfg = loadConfig(configFile);
    const r = check(cfg);
    if (r.ok) console.log("The diagram is up to date.");
    else {
      console.error(`The diagram is not what the code gives now: ${r.stale.join(", ")}.\nRun: regelkreis build -c ${configFile}`);
      process.exit(1);
    }
  } else if (cmd === "audit") {
    const g = generate(loadConfig(configFile));
    const words = { loop: "closed loop ", feeds: "feeds a loop", open: "open        " };
    for (const s of g.audit.states) console.log(`${words[s.status]}  ${s.status === "open" ? `${s.id}${s.why ? `  (${s.why})` : ""}` : s.text}`);
    if (g.audit.problems.length) {
      console.error(`\n${g.audit.problems.length} ${g.audit.problems.length === 1 ? "problem" : "problems"}:`);
      for (const p of g.audit.problems) console.error(`- ${p}`);
      process.exit(1);
    }
    console.log("\nEvery state is in a loop or feeds one (or is acknowledged as open), and every mechanism is known.");
  } else if (cmd === "list") {
    const g = generate(loadConfig(configFile));
    for (const s of g.analysis.states) {
      console.log(`${s.id}  (${s.classes.join(", ") || "module"})`);
      for (const w of s.writes) console.log(`  ${w.kind.padEnd(8)} ${w.value ?? (w.rate ? `${w.sign < 0 ? "−" : "+"}${w.rate}/s` : "") ?? ""}${w.kind === "lag" ? `${w.gain} · (${w.ref} − x)` : ""}  ${w.fn}:${w.line}${w.guards.length ? `  if ${w.guards.join(" and ")}` : ""}${w.chance ? `  [random${w.chance.p ? ` p = ${w.chance.p}` : ""}]` : ""}`);
      for (const t of s.thresholds) console.log(`  if x ${t.op} ${t.c} → ${t.actions.join(", ") || "branch"}  ${t.fn}:${t.line}`);
      for (const u of s.uses) console.log(`  read by ${u.fn}:${u.lines.join(",")}`);
    }
    for (const l of g.analysis.links) console.log(`link ${l.kind}: ${l.from} → ${l.to}${l.action ? ` (${l.action}${l.decision ? ", a decision" : ""})` : ""}${l.use ? ` (via ${l.use})` : ""}${l.at ? `  at ${l.at.file}:${l.at.line}` : ""}`);
    for (const d of g.analysis.diagnostics) console.warn(`note: ${d}`);
  } else help();
} catch (err) {
  console.error(`regelkreis: ${err.message}`);
  process.exit(2);
}
