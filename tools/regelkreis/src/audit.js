/**
 * The audit: is every mechanism of the code part of a loop?
 *
 * 1. **Every state is in a loop, or feeds one.** The states and the declared blocks are the nodes of a
 *    graph; its edges are the links the code makes (a threshold that leads to an impulse, a decision
 *    whose answer goes back, a function that reads one state and moves another, a state in the update
 *    of another) and the links declared in the configuration. A state on a cycle is in a **closed
 *    loop**; one with a path to such a state **feeds a loop**; any other is **open**: it is changed
 *    but nothing that it changes comes back. An open state fails the audit unless the configuration
 *    acknowledges it (`open: { "file:key": "why" }`).
 * 2. **Every mechanism is known.** A property that is updated like a state (a first-order lag, or a
 *    sum held within limits) but is neither among the `states` nor `ignore`d fails the audit: new code
 *    that adds one has to say whether it is a state of the diagram, or why it is not.
 * 3. **The configuration is true.** An acknowledgement of a state that is not open (any more), an
 *    `ignore` that matches nothing, a declared link to an end that does not exist: each fails.
 * @module regelkreis/audit
 */

/**
 * @param {object} analysis from `analyse`
 * @param {object} [config] `links`, `blocks`, `open`, `ignore`
 * @returns {{states: Array<{id: string, status: "loop" | "feeds" | "open", path: string[], why?: string}>, problems: string[]}}
 */
export function audit(analysis, config = {}) {
  const problems = [];
  const ids = new Set(analysis.states.map((s) => s.id));
  const nodes = new Set([...ids, ...(config.blocks || []).map((b) => b.id)]);
  const edges = new Map([...nodes].map((n) => [n, new Map()])); // from → (to → how)
  const add = (from, to, how) => {
    if (!edges.get(from).has(to)) edges.get(from).set(to, how);
  };
  for (const l of analysis.links) {
    const how = l.kind === "action" ? `${l.threshold ? `${l.threshold.op} ${l.threshold.c} → ` : ""}${l.action}${l.decision ? " (a decision)" : ""}` : l.kind === "threshold" ? `${l.threshold.op} ${l.threshold.c} in ${l.threshold.fn}` : l.kind === "use" ? `read in ${l.use}` : `in the update (${l.fn ?? "coupling"})`;
    add(l.from, l.to, how);
  }
  for (const l of config.links || []) {
    for (const end of [l.from, l.to]) if (!nodes.has(end)) problems.push(`A declared link names "${end}", which is neither a state found nor a declared block.`);
    if (nodes.has(l.from) && nodes.has(l.to)) add(l.from, l.to, `${l.label || "declared"} (declared)`);
  }

  // the strongly connected components (Tarjan): a node is in a loop when its component has two or more, or it has an edge to itself
  const index = new Map(), low = new Map(), onStack = new Set(), stack = [], comp = new Map();
  let i = 0, c = 0;
  const visit = (v) => {
    index.set(v, i);
    low.set(v, i++);
    stack.push(v);
    onStack.add(v);
    for (const w of [...edges.get(v).keys()].sort()) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
    }
    if (low.get(v) === index.get(v)) {
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.set(w, c);
      } while (w !== v);
      c++;
    }
  };
  for (const v of [...nodes].sort()) if (!index.has(v)) visit(v);
  const size = new Map();
  for (const k of comp.values()) size.set(k, (size.get(k) || 0) + 1);
  const inLoop = (v) => size.get(comp.get(v)) > 1 || edges.get(v).has(v);

  /** The shortest way from a node to one that `goal` accepts (breadth first, in sorted order), as nodes. */
  const way = (from, goal, first = true) => {
    const prev = new Map([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const v = queue.shift();
      for (const w of [...edges.get(v).keys()].sort()) {
        if (goal(w) && !(first && w === from && v === from && !edges.get(from).has(from))) {
          const path = [w];
          for (let x = v; x != null; x = prev.get(x)) path.unshift(x);
          return path;
        }
        if (!prev.has(w)) {
          prev.set(w, v);
          queue.push(w);
        }
      }
    }
    return null;
  };
  const label = (path) => path.map((v, k) => (k ? ` —(${edges.get(path[k - 1]).get(v)})→ ${v}` : v)).join("");

  const acknowledged = config.open || {};
  const isAck = (id) => Object.hasOwn(acknowledged, id);
  for (const [id, why] of Object.entries(acknowledged)) if (typeof why !== "string" || !why.trim()) problems.push(`${id} is acknowledged as open without a reason: say why in "open".`);
  const states = [...ids].sort().map((id) => {
    if (inLoop(id)) {
      const path = way(id, (w) => w === id) || [id, id];
      if (isAck(id)) problems.push(`${id} is acknowledged as open, but it is in a closed loop now: remove it from "open".`);
      return { id, status: "loop", path, text: label(path) };
    }
    const path = way(id, (w) => inLoop(w));
    if (path) {
      if (isAck(id)) problems.push(`${id} is acknowledged as open, but it feeds a loop now: remove it from "open".`);
      return { id, status: "feeds", path, text: label(path) };
    }
    if (isAck(id)) return { id, status: "open", path: [id], why: acknowledged[id] || null, text: id };
    problems.push(`${id} is in no loop and feeds none: what changes it does not come back. Link it (in the code, or declared in "links"), or acknowledge it in "open" with the reason.`);
    return { id, status: "open", path: [id], text: id };
  });
  for (const id of Object.keys(acknowledged)) if (!ids.has(id)) problems.push(`"open" names ${id}, which is not a state found.`);
  for (const cnd of analysis.candidates || []) {
    problems.push(`${cnd.id} is updated like a state (${cnd.kinds.join(", ")}${cnd.saturated ? ", within limits" : ""}; lines ${cnd.lines.join(", ")}), but the configuration does not say what it is: add it to "states", or to "ignore" with the reason.`);
  }
  for (const pattern of analysis.unusedIgnores || []) problems.push(`"ignore" has ${pattern}, which matches nothing: remove it.`);
  return { states, problems };
}
