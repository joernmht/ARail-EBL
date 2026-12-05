/**
 * From the analysis (extract.js) to a block diagram (the model the viewer draws), in the notation of
 * control engineering (DIN IEC 60050-351, DIN 19226): every state is a group of its own,
 *
 *   rates ─┐                          ┌─▶ thresholds (two-point elements) ─▶ decisions ─┐
 *          Σ ─▶ ∫ (1/s, limits) ─▶ x ─┤                                                 │
 *   impulses ┘   ▲                    └─▶ read by (display, scores)                     │
 *                └────────────────────────── impulses of the decision ◀─────────────────┘
 *
 * a first-order lag as Σ(r − x) ─▶ a ─▶ 1/(z − 1) ─▶ x with x fed back. Rates and impulses are groups
 * that open to show each update (its function, its line, its guard, its chance). Folders and files
 * group the states. Positions are cells of each group's grid (see the viewer's layout.js).
 * @module regelkreis/diagram
 */
import { shorten } from "./ast.js";

/** A short, stable id from a text. */
const slug = (s) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

/**
 * Builds the diagram.
 * @param {ReturnType<import("./extract.js").analyse>} analysis
 * @param {object} [config] title, repo, rev, titles ({stateId: title}), blocks and links declared by hand
 * @returns {{format: string, title: string, source: object, root: object, signals: object[]}}
 */
export function diagram(analysis, config = {}, audited = null) {
  /** Whether each state is in a loop (from audit.js), in words for the group and its details. */
  const loopOf = new Map((audited?.states || []).map((s) => [s.id, s]));
  const LOOP = { loop: "closed loop", feeds: "feeds a loop", open: "open" };
  const signals = [];
  const sig = (from, to, opts = {}) => signals.push({ from, to, ...opts });
  const stateGroups = new Map(); // state id → {id, sum, int, impulses: Map<fn, [blockIds]>, rates}
  const titles = config.titles || {};

  /* -------------------------------------------------------------- one state */
  function stateGroup(st) {
    const gid = `st-${slug(st.id)}`;
    const children = [];
    const g = { id: gid, sum: `${gid}.sum`, int: `${gid}.int`, out: `${gid}.int`, impulses: new Map(), at: new Map(), first: null };
    stateGroups.set(st.id, g);
    const ref = (w) => ({ file: w.file, line: w.line });
    const lags = st.writes.filter((w) => w.kind === "lag");
    const rates = st.writes.filter((w) => w.kind === "rate");
    // a limit set at an event (x = min(x, 300) when a promise is made) is a reset: drawn with the impulses
    const impulses = st.writes.filter((w) => w.kind === "impulse" || (w.kind === "limit" && w.guards.length)).map((w) => (w.kind === "limit" ? { ...w, value: `${st.key} := ${w.hi != null ? `min(${st.key}, ${w.hi})` : `max(${st.key}, ${w.lo})`}`, reset: true } : w));
    const sets = st.writes.filter((w) => w.kind === "set" || w.kind === "map");
    const limits = commonLimits(st.writes.filter((w) => !(w.kind === "limit" && w.guards.length)));
    const init = st.writes.find((w) => w.kind === "set" && w.initial) || st.writes.find((w) => w.init);
    const x0 = init ? (init.kind === "set" ? init.value : init.init) : null;
    const lim = limits ? `[${limits.lo ?? "−∞"}, ${limits.hi ?? "∞"}]` : "";

    /** The impulses as a group (each update a block), into the summing point `into`. */
    const impulseGroup = (at, into) => {
      const ig = { id: `${gid}.impulses`, kind: "group", title: `Impulses (${impulses.length})`, at, children: [], summary: "Steps of the state at events, each with its function and condition." };
      impulses.forEach((w, i) => {
        const id = `${gid}.imp${i}`;
        const random = !!w.chance;
        ig.children.push({
          id, kind: random ? "random" : "impulse", label: shorten(`${w.fn}`, 24), tf: shorten(w.reset ? w.value : `Δ = ${w.value}`, 30), at: inputAt(i),
          details: { text: w.reset ? "A reset at an event: the state is limited to a value (in the diagram an impulse of the size that takes it there)." : random ? "An impulse at an event; a random draw decides it." : "An impulse: a step of the state at an event.", eq: w.reset ? w.value : `Δ = ${w.value}`, expr: w.expr, guards: w.guards, chance: w.chance, choice: w.choice, ref: ref(w), via: w.via },
        });
        sig(id, `${gid}.impulses.sum`, { sign: "+", style: "event" });
        g.at.set(`${w.file}:${w.line}:${w.col}`, id);
        const list = g.impulses.get(w.fn) || [];
        list.push(id);
        g.impulses.set(w.fn, list);
      });
      ig.children.push({ id: `${gid}.impulses.sum`, kind: "sum", label: "Σ", at: sumAt(impulses.length) });
      children.push(ig);
      sig(`${gid}.impulses.sum`, into, { sign: "+", label: "Σ Δ·δ", style: "event" });
    };

    if (lags.length) {
      // x(k+1) = x(k) + a·(r − x(k)): Σ(r − x) ─ a ─ 1/(z−1) ─ x
      const w = lags[0];
      children.push({ id: `${gid}.ref`, kind: "terminal", label: shorten(`r = ${w.ref}`, 34), at: [0, 1], details: { text: `The value the state is drawn towards at each event: ${w.ref}.`, ref: ref(w) } });
      children.push({ id: g.sum, kind: "sum", label: "Σ", at: [1, 1], details: { text: "Deviation e = r − x." } });
      children.push({ id: `${gid}.gain`, kind: "P", label: "Gain", tf: shorten(`a = ${w.gain}`, 30), at: [2, 1], details: { text: `Proportional element: the share of the deviation taken over at each event (a = ${w.gain}).`, ref: ref(w) } });
      children.push({
        id: g.int, kind: "Iz", label: `${st.key}`, tf: `1/(z − 1)${x0 ? ` · x₀ = ${x0}` : ""}`, at: [3, 1],
        details: { text: `Discrete integrator, sampled at the events of ${w.fn} (line ${w.line}). With the gain and the feedback a first-order lag: X(z)/R(z) = a/(z − 1 + a), a smoother of r.`, eq: `${st.key} ← ${st.key} + ${w.gain} · (${w.ref} − ${st.key})`, ref: ref(w) },
      });
      sig(`${gid}.ref`, g.sum, { sign: "+", label: "r" });
      sig(g.sum, `${gid}.gain`, { label: "e" });
      if (impulses.length) {
        // resets and impulses at other events add to the step of the lag
        children.push({ id: `${gid}.sum2`, kind: "sum", label: "Σ", at: [3, 1] });
        children.find((c) => c.id === g.int).at = [4, 1];
        sig(`${gid}.gain`, `${gid}.sum2`, { sign: "+", label: "Δx" });
        sig(`${gid}.sum2`, g.int, {});
        impulseGroup([2, 2], `${gid}.sum2`);
        g.shift = 1;
      } else sig(`${gid}.gain`, g.int, { label: "Δx" });
      sig(g.int, g.sum, { sign: "−", label: st.key, in: "bottom" });
      for (const l of lags.slice(1)) children.push({ id: `${gid}.lag${l.line}`, kind: "note", label: `also in ${l.fn}`, at: [3, 2], details: { text: `Another lag update: ${l.gain} · (${l.ref} − x)`, ref: ref(l) } });
      g.lag = true;
    } else {
      children.push({
        id: g.sum, kind: "sum", label: "Σ", at: [1, 1],
        details: { text: "Summing point: what changes the state, the rates and the impulses at events." },
      });
      children.push({
        id: g.int, kind: limits ? "Isat" : "I", label: st.key, tf: `1/s${lim ? ` ${lim}` : ""}${x0 != null ? ` · x₀ = ${shorten(String(x0), 18)}` : ""}`, at: [2, 1],
        details: {
          text: `Integrator${limits ? " with limits (saturation)" : ""}: ${st.key}(t) = ${st.key}(0) + ∫ (rates) dt + Σ impulses${limits ? `, held within ${lim}` : ""}.`,
          eq: `d${st.key}/dt = Σ rates + Σ Δᵢ·δ(t − tᵢ)`,
          list: [...st.writes.filter((w) => w.kind === "limit").map((w) => `limits ${w.lo ?? "−∞"} … ${w.hi ?? "∞"} in ${w.fn} (line ${w.line})`), ...sets.map((w) => `${w.initial ? "initial" : "set"}: ${w.value ?? w.expr} in ${w.fn} (line ${w.line})`)],
          ref: ref(st.writes[0]),
        },
      });
      sig(g.sum, g.int, { label: `d${st.key}/dt` });
      let row = 0;
      if (rates.length) {
        const rg = { id: `${gid}.rates`, kind: "group", title: `Rates (${rates.length})`, at: [0, row++], children: [], summary: "Continuous changes per unit of time, each under its condition." };
        rates.forEach((w, i) => {
          const id = `${gid}.rate${i}`;
          rg.children.push({
            id, kind: "P", label: shorten(`${w.fn}${w.guards.length ? " · if …" : ""}`, 26), tf: shorten(`${w.sign < 0 ? "−" : "+"}${paren(w.rate)}${w.hi && w.hi !== limits?.hi ? ` ≤ ${w.hi}` : ""}${w.lo && w.lo !== limits?.lo ? ` ≥ ${w.lo}` : ""}`, 34), at: inputAt(i),
            details: { text: `A rate (per unit of time) while its condition holds.`, eq: `${w.sign < 0 ? "−" : "+"}${paren(w.rate)}`, guards: w.guards, chance: w.chance, ref: ref(w), via: w.via },
          });
          sig(id, `${gid}.rates.sum`, { sign: "+" });
        });
        rg.children.push({ id: `${gid}.rates.sum`, kind: "sum", label: "Σ", at: sumAt(rates.length) });
        children.push(rg);
        sig(`${gid}.rates.sum`, g.sum, { sign: "+", label: "rates" });
      }
      if (impulses.length) impulseGroup([0, row++], g.sum);
    }

    // what reads the state: thresholds (two-point elements) and other uses
    let row = 0;
    const col = g.lag ? 4 + (g.shift || 0) : 3;
    for (const [i, th] of st.thresholds.entries()) {
      const id = `${gid}.th${i}`;
      children.push({
        id, kind: "relay", label: shorten(`${st.key} ${th.op} ${th.c}`, 30), tf: shorten(th.actions.length ? `→ ${th.actions.join(", ")}` : th.fn, 30), at: [col, row++],
        details: { text: `Two-point element (threshold) in ${th.fn}: when ${st.key} ${th.op} ${th.c}, it leads to ${th.actions.join(", ") || "a branch"}.`, guards: th.guards, ref: { file: th.file, line: th.line } },
      });
      sig(g.out, id, { label: st.key });
    }
    if (st.uses.length) {
      const ug = { id: `${gid}.uses`, kind: "group", title: `Read by (${st.uses.length})`, at: [col, row++], children: [], summary: "Functions that read the state without changing it: display, scores, records." };
      st.uses.forEach((u, i) => {
        ug.children.push({ id: `${gid}.use${i}`, kind: "fn", label: u.fn, tf: shorten(u.expr, 30), at: inputAt(i), details: { text: `Reads ${st.key} (lines ${u.lines.join(", ")}).`, eq: u.expr, ref: { file: u.file, line: u.line } } });
        sig(g.out, `${gid}.use${i}`, { label: st.key });
      });
      children.push(ug);
    }
    g.decisionCol = col + 1;
    g.children = children;
    return {
      id: gid, kind: "group", title: titles[st.id] || `${st.key}`, subtitle: st.classes.join(", "),
      summary: [loopOf.has(st.id) ? LOOP[loopOf.get(st.id).status] : null, summaryOf(st)].filter(Boolean).join(" · "), children,
      details: {
        file: st.file, key: st.key, classes: st.classes, vias: st.vias,
        ...(loopOf.has(st.id) ? { loop: { status: loopOf.get(st.id).status, text: loopOf.get(st.id).text, why: loopOf.get(st.id).why || null } } : {}),
      },
    };
  }

  /* -------------------------------------------------------------- files and folders */
  const byFile = new Map();
  for (const st of analysis.states) (byFile.get(st.file) || byFile.set(st.file, []).get(st.file)).push(st);
  const byDir = new Map();
  for (const file of [...byFile.keys()].sort()) {
    const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : ".";
    (byDir.get(dir) || byDir.set(dir, []).get(dir)).push(file);
  }
  const groupsOfState = new Map();
  const dirs = [...byDir.entries()].map(([dir, files]) => {
    const fileGroups = files.map((file, fi) => {
      const sts = byFile.get(file).map((st) => {
        const sg = stateGroup(st);
        groupsOfState.set(st.id, sg);
        return sg;
      });
      sts.forEach((s, i) => { s.at = [0, i]; });
      return { id: `f-${slug(file)}`, kind: "group", title: file.slice(file.lastIndexOf("/") + 1), subtitle: file, children: sts, at: gridAt(fi, files.length), summary: `${sts.length} ${sts.length === 1 ? "state" : "states"} in ${file}` };
    });
    // a diagram of one folder with one file: that file is the top group
    if (fileGroups.length === 1 && byDir.size === 1) return { ...fileGroups[0], title: files[0], subtitle: null };
    return { id: `d-${slug(dir)}`, kind: "group", title: dir, children: fileGroups };
  });
  dirs.forEach((d, i) => { d.at = [0, i]; });

  /* -------------------------------------------------------------- links between them */
  const decisionBlocks = new Map();
  for (const l of analysis.links) {
    const a = stateGroups.get(l.from), b = stateGroups.get(l.to);
    if (!a || !b) continue;
    // the impulse the link reaches (by where its write is), else those of its function
    const targets = l.at ? [b.at.get(`${l.at.file}:${l.at.line}:${l.at.col}`)].filter(Boolean) : b.impulses.get(l.fn) || [];
    if (l.kind === "threshold") {
      const thIdx = analysis.states.find((s) => s.id === l.from).thresholds.findIndex((t) => t.line === l.threshold.line && t.fn === l.threshold.fn);
      for (const t of targets) sig(`${a.id}.th${thIdx}`, t, { label: `in ${l.threshold.fn}`, style: "event" });
    } else if (l.kind === "action") {
      const thIdx = analysis.states.find((s) => s.id === l.from).thresholds.findIndex((t) => t.line === l.threshold.line && t.fn === l.threshold.fn);
      const th = `${a.id}.th${thIdx}`;
      let from = th;
      if (l.decision) {
        const did = `${a.id}.dec-${slug(l.action)}`;
        if (!decisionBlocks.has(did)) {
          const d = analysis.decisions.find((x) => x.fn === l.decision.fn && x.line === l.decision.line) || analysis.decisions.find((x) => x.fn === l.decision.fn);
          const opts = [...(d?.options || []), ...(d?.scale ? [`${d.scale.min}…${d.scale.max}${d.scale.unit ? ` ${d.scale.unit.replace(/"/g, "")}` : ""}`] : [])];
          const block = {
            id: did, kind: "human", label: `decides: ${l.action}`, tf: shorten(opts.join(" · ") || "asks", 30), at: [a.decisionCol, a.children.filter((c) => c.kind === "human").length],
            details: { text: `A person decides here (${l.action} asks). The answer, or its fallback when time runs out, leads to the impulses it is linked to.`, list: [opts.length ? `options: ${opts.join(", ")}` : null, d?.fallback ? `fallback: ${d.fallback}` : null, d?.within ? `within: ${d.within}` : null].filter(Boolean), ref: d ? { file: d.file, line: d.line } : null },
          };
          a.children.push(block);
          decisionBlocks.set(did, true);
          sig(th, did, { label: "call", style: "event" });
        }
        from = did;
      }
      for (const t of targets) sig(from, t, { label: l.decision ? "answer" : "", style: "event", in: "left" });
    } else if (l.kind === "use") {
      for (const t of targets) sig(a.out, t, { label: `via ${l.use}`, style: "event" });
    } else if (l.kind === "coupling") {
      sig(a.out, b.sum, { sign: "+", label: `${l.from.split(":").pop()} → ${l.to.split(":").pop()}` });
    }
  }

  /* -------------------------------------------------------------- blocks and links declared by hand */
  const declared = config.blocks || [];
  const extra = declared.map((b, i) => ({ id: b.id, kind: b.kind || "fn", label: b.label, tf: b.tf, at: b.at || [1, i], details: { text: b.text || "", declared: true } }));
  const resolveEnd = (end, dir) => {
    const g = stateGroups.get(end);
    if (g) return dir === "from" ? g.out : g.sum;
    return end;
  };
  for (const l of config.links || []) {
    const from = resolveEnd(l.from, "from"), to = resolveEnd(l.to, "to");
    sig(from, to, { label: l.label || "", sign: l.sign, style: l.style || "declared", declared: true });
  }

  const root = { id: "root", kind: "group", title: config.title || "Control loops", children: [...dirs, ...(extra.length ? [{ id: "declared", kind: "group", title: config.declaredTitle || "Declared by hand", at: [1, 0], children: extra, summary: "Blocks the code does not show by itself, named in the configuration." }] : [])] };
  // sorted, so the same analysis gives the same file
  return { format: "regelkreis/1", title: root.title, source: { repo: config.repo || null, rev: config.rev || null }, root, signals };
}

/** Long lists wrap into columns of this many rows; the summing point stands right of them. */
const PER_COLUMN = 12;
/** The cell of the i-th of n inputs, and the cell of their summing point. */
const inputAt = (i) => [Math.floor(i / PER_COLUMN), i % PER_COLUMN];
const sumAt = (n) => [Math.ceil(n / PER_COLUMN), Math.floor((Math.min(n, PER_COLUMN) - 1) / 2)];

const paren = (t) => (/[ +−]/.test(t.replace(/^[−-]/, "")) && !/^\(.*\)$/.test(t) ? `(${t})` : t);

/** The grid cell of the i-th of n items: rows of up to ⌈√n⌉. */
function gridAt(i, n) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(n)));
  return [i % cols, Math.floor(i / cols)];
}

/** The limits most writes share (the integrator's saturation). */
function commonLimits(writes) {
  const count = new Map();
  for (const w of writes) {
    if (w.lo == null && w.hi == null) continue;
    const k = `${w.lo ?? ""}|${w.hi ?? ""}`;
    count.set(k, (count.get(k) || 0) + 1);
  }
  if (!count.size) return null;
  // both limits where some write has them
  let lo = null, hi = null;
  for (const w of writes) {
    if (w.lo != null && lo == null) lo = w.lo;
    if (w.hi != null && hi == null) hi = w.hi;
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0].split("|");
  return { lo: best[0] || lo, hi: best[1] || hi };
}

function summaryOf(st) {
  const n = (k) => st.writes.filter((w) => w.kind === k).length;
  const parts = [];
  if (n("lag")) parts.push("first-order lag");
  if (n("rate")) parts.push(`${n("rate")} ${n("rate") === 1 ? "rate" : "rates"}`);
  if (n("impulse")) parts.push(`${n("impulse")} ${n("impulse") === 1 ? "impulse" : "impulses"}`);
  if (st.thresholds.length) parts.push(`${st.thresholds.length} ${st.thresholds.length === 1 ? "threshold" : "thresholds"}`);
  if (st.uses.length) parts.push(`read by ${st.uses.length}`);
  return parts.join(" · ");
}
