/**
 * Finds the control mechanisms of JavaScript source code by its syntax alone (nothing is run):
 *
 * - **states**: properties that keep a value from one step or event to the next, chosen by name
 *   (`config.states`): `p.mood`, `this.resources.get(`goodwill-${ru}`).value`, `m.ratio`;
 * - how each state is **updated**, each write classified as
 *   - a *rate* (`x += r · dt`): an integrator 1/s fed by r,
 *   - an *impulse* (`x -= 0.15`): a step of the integrator at an event,
 *   - a *first-order lag* (`x += a · (r − x)`): a smoother with gain a towards r,
 *   - a *limit* (`x = min(1, max(0, x))`, `clamp(…)`): the integrator's saturation,
 *   - a *set* (`x = …`): an initial value or a reset;
 * - **accumulator functions** (`_mood(who, by) { … value + by … }`), whose calls are impulses;
 * - the **guards** under which each update happens (if, ?:, &&), and whether a random draw decides
 *   it (`rng.next() < p`, `rng.chance(p)`, `Math.random()`), with its probability;
 * - **reads** of each state: **thresholds** (`x < c`) with the calls they lead to, couplings into
 *   other states' updates, and other uses (display, scores);
 * - **decisions**: functions that ask a person (`config.decide`, e.g. `ask`), with their options.
 *
 * The result is sorted by file, state and source position, so the same code always gives the same
 * result (see `analyse`).
 * @module regelkreis/extract
 */
import { UNKNOWN, calleeName, evaluate, moduleConstants, parse, print, sameText, unwrap, valueText, walk } from "./ast.js";

/** Defaults of the configuration (see docs/configuration.md). */
export const DEFAULTS = {
  states: [],
  time: ["dt"],
  random: ["rng", "random"],
  randomMethods: ["next", "chance", "uniform", "normal", "int", "pick", "poisson", "random", "gauss"],
  clamp: { clamp: [1, 2], clamp01: [0, 1] },
  generic: ["value"],
  getters: ["get"],
  decide: ["ask"],
  ignore: [],
};

const FUNC = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);
const COMPARE = new Set(["<", "<=", ">", ">="]);
const FLIP = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
const NEGATE = { "<": ">=", "<=": ">", ">": "<=", ">=": "<" };

/** A glob-like pattern of a state's name: `*` stands for anything. */
function matcher(patterns) {
  const res = patterns.map((p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`));
  return (name) => res.some((r) => r.test(name));
}

/**
 * Analyses source files.
 * @param {Array<{file: string, source: string}>} files the files, by their path from the repository's root
 * @param {object} config see DEFAULTS
 * @returns {{states: object[], decisions: object[], links: object[], diagnostics: string[]}}
 */
export function analyse(files, config = {}) {
  const cfg = { ...DEFAULTS, ...config, clamp: { ...DEFAULTS.clamp, ...(config.clamp || {}) } };
  const isState = matcher(cfg.states);
  // ignore: "file:key" globs, or { state, why } (the reason is for the reader of the configuration)
  if (!Array.isArray(cfg.ignore)) throw new Error(`"ignore" must be a list, of "file:name" patterns or { "state": "file:name", "why": "…" }`);
  const ignorePatterns = cfg.ignore.map((x, k) => {
    if (typeof x === "string") return x;
    if (x && typeof x === "object" && typeof x.state === "string") return x.state;
    throw new Error(`"ignore" entry ${k + 1} (${JSON.stringify(x)}) is neither a "file:name" pattern nor { "state": "file:name", "why": "…" }`);
  });
  const ignoreMatchers = ignorePatterns.map((p) => matcher([p]));
  const ignoreHits = new Set();
  // "file:key" covers every write of that name in the file; "file:key@via" only those through that receiver (p.mood: "p")
  /** The entries of `ignore` that leave out a write of `name` (file:key) through `via`: their places in the list. */
  const ignoring = (name, via = null) => ignorePatterns.flatMap((p, k) => ((p.includes("@") ? via != null && ignoreMatchers[k](`${name}@${via}`) : ignoreMatchers[k](name)) ? [k] : []));
  /** What was left out by `ignore` and is not a state by its name, by entry and file:key: to tell which entries leave out a mechanism. */
  const ignoredFound = new Map();
  const diagnostics = [];
  const units = [...files].sort((a, b) => a.file.localeCompare(b.file)).map(({ file, source }) => unit(file, source));

  /* -------------------------------------------------------------- per file: functions and constants */
  function unit(file, src) {
    const ast = parse(src, file);
    const consts = moduleConstants(ast);
    const fns = new Map(); // node → record
    walk(ast, (n, anc) => {
      if (!FUNC.has(n.type)) return;
      const parent = anc[anc.length - 1];
      let name = null;
      if (n.type === "FunctionDeclaration" && n.id) name = n.id.name;
      else if (parent?.type === "MethodDefinition") name = parent.key.name ?? String(parent.key.value);
      else if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") name = parent.id.name;
      else if (parent?.type === "Property" && !anc.some((a) => FUNC.has(a.type))) name = parent.key.name ?? String(parent.key.value);
      if (!name) return;
      const cls = [...anc].reverse().find((a) => a.type === "ClassDeclaration" || a.type === "ClassExpression");
      const kind = parent?.type === "MethodDefinition" ? parent.kind : "function";
      fns.set(n, { file, name, cls: cls?.id?.name ?? null, node: n, kind, params: paramsOf(n, consts), locals: localsOf(n), line: n.loc.start.line });
    });
    return { file, src, ast, consts, fns };
  }

  function paramsOf(fn, consts) {
    const out = [];
    fn.params.forEach((p, i) => {
      if (p.type === "Identifier") out.push({ name: p.name, index: i });
      else if (p.type === "AssignmentPattern" && p.left.type === "Identifier") out.push({ name: p.left.name, index: i, def: evaluate(p.right, consts) });
      else if (p.type === "ObjectPattern") {
        for (const q of p.properties) {
          if (q.type !== "Property") continue;
          const key = q.key.name ?? q.key.value;
          const v = q.value.type === "AssignmentPattern" ? q.value.left : q.value;
          if (v.type === "Identifier") out.push({ name: v.name, index: i, key, def: q.value.type === "AssignmentPattern" ? evaluate(q.value.right, consts) : UNKNOWN });
        }
      }
    });
    return out;
  }

  function localsOf(fn) {
    const out = new Map();
    walk(fn.body, (n) => {
      if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.init && !out.has(n.id.name)) out.set(n.id.name, n.init);
    });
    return out;
  }

  /** The named function a node is in (the innermost one with a name), and the anonymous ones between. */
  function fnOf(u, anc) {
    for (let i = anc.length - 1; i >= 0; i--) if (u.fns.has(anc[i])) return { fn: u.fns.get(anc[i]), at: i };
    return { fn: null, at: -1 };
  }

  /* -------------------------------------------------------------- what a state is called */

  /** Resolves a local name to its initializer (once), else the node itself. */
  const resolve = (n, fn) => {
    n = unwrap(n);
    if (n?.type === "Identifier" && fn?.locals.has(n.name)) {
      const init = unwrap(fn.locals.get(n.name));
      if (!FUNC.has(init.type)) return init;
    }
    return n;
  };

  /**
   * The name of the state an expression is (or null), and how it is reached: `p.mood` → {key "mood",
   * via "p"}; `r.value` with `r = this.resources.get(`goodwill-${ru}`)` → {key "goodwill-{ru}"};
   * `row[h]` with `row = this.table[a][b]` → {key "table"}.
   */
  function stateOf(n, fn, u, depth = 0) {
    n = unwrap(n);
    if (!n || depth > 4) return null;
    if (n.type === "MemberExpression") {
      if (n.computed) return stateOf(resolve(n.object, fn), fn, u, depth + 1);
      const name = n.property.name ?? String(n.property.value);
      if (cfg.generic.includes(name)) {
        const base = resolve(n.object, fn);
        const key = keyOfCall(base, u);
        return key ? { key, via: null } : null;
      }
      return { key: name, via: viaText(n.object, u) };
    }
    if (n.type === "Identifier") {
      const r = resolve(n, fn);
      return r !== n ? stateOf(r, fn, u, depth + 1) : null;
    }
    if (n.type === "CallExpression") return (k => (k ? { key: k, via: null } : null))(keyOfCall(n, u));
    return null;
  }

  /** `x.get(`goodwill-${ru}`)` → "goodwill-{ru}" (a getter called with a name). */
  function keyOfCall(n, u) {
    n = unwrap(n);
    if (n?.type !== "CallExpression" || !n.arguments.length) return null;
    const name = calleeName(n);
    if (!cfg.getters.includes(name) && !cfg.generic.includes(name)) return null;
    const a = n.arguments[0];
    if (a.type === "Literal" && typeof a.value === "string") return a.value;
    if (a.type === "TemplateLiteral") return print(a, { src: u.src, consts: u.consts, substitute: false });
    return null;
  }

  const viaText = (o, u) => print(o, { src: u.src, consts: u.consts, substitute: false });

  /* -------------------------------------------------------------- guards and chance */

  /** Is there a random draw in an expression (also through a local name)? Its probability, if it can be read. */
  function chanceOf(n, fn, u, depth = 0) {
    let found = null;
    if (!n || depth > 3) return null;
    walk(n, (x) => {
      if (found) return false;
      if (x.type === "Identifier" && fn?.locals.has(x.name) && depth < 3) {
        const r = chanceOf(fn.locals.get(x.name), fn, u, depth + 1);
        if (r) found = r;
        return;
      }
      if (x.type === "BinaryExpression" && COMPARE.has(x.operator)) {
        const l = isDraw(x.left), r = isDraw(x.right);
        if (l || r) {
          const p = l ? x.right : x.left;
          found = { p: printP(p, u), text: print(x, { src: u.src, consts: u.consts }) };
          return false;
        }
      }
      if (x.type === "CallExpression" && isDraw(x)) {
        const m = calleeName(x);
        found = { p: m === "chance" && x.arguments[0] ? printP(x.arguments[0], u) : null, text: print(x, { src: u.src, consts: u.consts }) };
        return false;
      }
    });
    return found;
  }

  /** A call of a random number generator: `rng.next()`, `this.rng("a").next()`, `Math.random()`. */
  function isDraw(n) {
    n = unwrap(n);
    if (n?.type !== "CallExpression") return false;
    const name = calleeName(n);
    if (name === "Math.random") return true;
    if (!cfg.randomMethods.includes(name)) return false;
    let o = unwrap(unwrap(n.callee).object);
    while (o) {
      if (o.type === "Identifier") return cfg.random.includes(o.name);
      if (o.type === "MemberExpression") {
        if (!o.computed && cfg.random.includes(o.property.name)) return true;
        o = unwrap(o.object);
      } else if (o.type === "CallExpression") {
        const c = calleeName(o);
        if (cfg.random.includes(c)) return true;
        o = unwrap(unwrap(o.callee).object);
      } else return false;
    }
    return false;
  }

  /** A probability: its value, or the object it is taken from (`{kept: 0.85, left: 0.2}[fair]`). */
  function printP(n, u) {
    n = unwrap(n);
    const v = evaluate(n, u.consts);
    if (typeof v === "number") return valueText(v);
    if (n.type === "MemberExpression" && n.computed) {
      const o = evaluate(n.object, u.consts);
      if (o !== UNKNOWN && o && typeof o === "object") return `${valueText(o)}[${print(n.property, { src: u.src, consts: u.consts })}]`;
    }
    return print(n, { src: u.src, consts: u.consts });
  }

  /** The conditions a node depends on inside its function: if/else, ?: and &&, as texts. */
  function guardsOf(node, anc, fnAt, u, fn) {
    const out = [];
    let child = node;
    for (let i = anc.length - 1; i > fnAt; i--) {
      const a = anc[i];
      if (a.type === "IfStatement" && child !== a.test) out.push(cond(a.test, child === a.alternate));
      else if (a.type === "ConditionalExpression" && child !== a.test) out.push(cond(a.test, child === a.alternate));
      else if (a.type === "LogicalExpression" && a.operator === "&&" && child === a.right) out.push(cond(a.left, false));
      else if (a.type === "LogicalExpression" && a.operator === "||" && child === a.right) out.push(cond(a.left, true));
      child = a;
    }
    function cond(test, negated) {
      return { text: `${negated ? "not " : ""}${print(test, { src: u.src, consts: u.consts })}`, chance: chanceOf(test, fn, u), node: test };
    }
    return out.reverse();
  }

  /* -------------------------------------------------------------- writes */

  /** Takes saturation off an expression: min(hi, max(lo, e)), clamp(e, lo, hi). */
  function peel(e, target, u, fn) {
    let lo = null, hi = null;
    for (;;) {
      e = unwrap(e);
      if (e.type !== "CallExpression") break;
      const name = calleeName(e);
      const refs = (x) => mentions(x, target, u);
      if ((name === "Math.min" || name === "Math.max") && e.arguments.length === 2) {
        const [a, b] = e.arguments;
        const inner = refs(a) && !refs(b) ? a : refs(b) && !refs(a) ? b : null;
        if (!inner) break;
        const bound = inner === a ? b : a;
        const t = bound === null ? null : boundText(bound, u);
        if (name === "Math.min") hi ??= t;
        else lo ??= t;
        e = inner;
        continue;
      }
      if (cfg.clamp[name] && refs(e.arguments[0])) {
        const [l, h] = cfg.clamp[name];
        lo ??= typeof l === "number" && e.arguments[l] ? boundText(e.arguments[l], u) : String(l);
        hi ??= typeof h === "number" && e.arguments[h] ? boundText(e.arguments[h], u) : String(h);
        if (name === "clamp01") {
          lo = "0";
          hi = "1";
        }
        e = e.arguments[0];
        continue;
      }
      break;
    }
    void fn;
    return { inner: e, lo, hi };
  }
  const boundText = (b, u) => {
    const v = evaluate(b, u.consts);
    return typeof v === "number" ? valueText(v) : print(b, { src: u.src, consts: u.consts });
  };

  /** Does an expression contain the target (the same text)? */
  function mentions(e, target, u) {
    let hit = false;
    walk(e, (x) => {
      if (hit) return false;
      if ((x.type === "MemberExpression" || x.type === "Identifier") && sameText(u.src, x, target)) {
        hit = true;
        return false;
      }
    });
    return hit;
  }

  /** `T ?? c` → T (and its initial value c). */
  function selfOf(e, target, u) {
    e = unwrap(e);
    if (sameText(u.src, e, target)) return { self: true, init: null };
    if (e.type === "LogicalExpression" && e.operator === "??" && sameText(u.src, unwrap(e.left), target)) return { self: true, init: boundText(e.right, u) };
    return { self: false };
  }

  /** The terms of a sum, with their signs: a + b − c → [+a, +b, −c]. */
  function sumTerms(e, sign = 1) {
    e = unwrap(e);
    if (e.type === "BinaryExpression" && (e.operator === "+" || e.operator === "-")) return [...sumTerms(e.left, sign), ...sumTerms(e.right, e.operator === "-" ? -sign : sign)];
    return [{ sign, node: e }];
  }

  /** The factors of a product. */
  function factors(e) {
    e = unwrap(e);
    if (e.type === "BinaryExpression" && e.operator === "*") return [...factors(e.left), ...factors(e.right)];
    if (e.type === "BinaryExpression" && e.operator === "/") return [...factors(e.left), { type: "Reciprocal", argument: e.right, start: e.right.start, end: e.right.end, loc: e.right.loc }];
    return [e];
  }
  const isTime = (e) => unwrap(e).type === "Identifier" && cfg.time.includes(unwrap(e).name);
  const usesTime = (e) => {
    let hit = false;
    walk(e, (x) => {
      if (x.type === "Identifier" && cfg.time.includes(x.name)) hit = true;
    });
    return hit;
  };

  /** A product of factors as a formula. */
  const product = (fs, u) => {
    // all known: one number
    const vals = fs.map((f) => (f.type === "Reciprocal" ? evaluate(f.argument, u.consts) : evaluate(f, u.consts)));
    if (vals.every((v) => typeof v === "number")) return valueText(fs.reduce((p, f, i) => (f.type === "Reciprocal" ? p / vals[i] : p * vals[i]), 1));
    return productText(fs, u);
  };
  const productText = (fs, u) => (fs.length ? fs.map((f) => {
    if (f.type === "Reciprocal") {
      const t = print(f.argument, { src: u.src, consts: u.consts });
      return `/ ${["BinaryExpression", "LogicalExpression", "ConditionalExpression"].includes(unwrap(f.argument).type) ? `(${t})` : t}`;
    }
    const t = print(f, { src: u.src, consts: u.consts });
    return ["BinaryExpression", "LogicalExpression", "ConditionalExpression"].includes(unwrap(f).type) && unwrap(f).operator !== "*" ? `(${t})` : t;
  }).join(" · ").replace(/ · \//g, " /") : "1");

  /**
   * One write of a state, classified.
   * @returns {object | null}
   */
  function classify(n, target, u, fn, anc, fnAt) {
    const ctx = { src: u.src, consts: u.consts };
    let delta = null, sign = 1, lo = null, hi = null, init = null;
    if (n.type === "UpdateExpression") {
      delta = null;
      return { kind: "impulse", value: n.operator === "++" ? "1" : "−1", number: n.operator === "++" ? 1 : -1 };
    }
    if (n.operator === "+=" || n.operator === "-=") {
      delta = n.right;
      sign = n.operator === "-=" ? -1 : 1;
    } else if (n.operator === "=") {
      const p = peel(n.right, target, u, fn);
      lo = p.lo;
      hi = p.hi;
      const e = unwrap(p.inner);
      const s = selfOf(e, target, u);
      if (s.self) return { kind: "limit", lo, hi, init: s.init };
      if (e.type === "BinaryExpression" && (e.operator === "+" || e.operator === "-")) {
        const l = selfOf(e.left, target, u), r = selfOf(e.right, target, u);
        // a longer sum: x + a − b − c → the terms besides x
        const terms = sumTerms(e);
        const selfTerms = terms.filter((t) => selfOf(t.node, target, u).self);
        if (!l.self && !r.self && selfTerms.length === 1 && selfTerms[0].sign > 0) {
          const rest = terms.filter((t) => t !== selfTerms[0]);
          delta = rest.slice(1).reduce((acc, t) => ({ type: "BinaryExpression", operator: t.sign > 0 ? "+" : "-", left: acc, right: t.node, start: t.node.start, end: t.node.end }), rest[0].sign > 0 ? rest[0].node : { type: "UnaryExpression", operator: "-", argument: rest[0].node, prefix: true, start: rest[0].node.start, end: rest[0].node.end });
          init = selfOf(selfTerms[0].node, target, u).init;
        } else if (l.self) {
          delta = e.right;
          sign = e.operator === "-" ? -1 : 1;
          init = l.init;
        } else if (r.self && e.operator === "+") {
          delta = e.left;
          init = r.init;
        }
      }
      if (!delta) {
        if (mentions(e, target, u)) return { kind: "map", expr: print(n.right, ctx), lo, hi };
        const v = evaluate(e, u.consts);
        return { kind: "set", value: v !== UNKNOWN && typeof v !== "object" ? valueText(v) : print(e, ctx), lo, hi, initial: fn?.kind === "constructor" };
      }
    } else return null;

    // a parameter of the function: the function is an accumulator, its calls are the impulses
    // (the time step is not such a parameter: x = x + dt is a rate of 1)
    const param = fn?.params.find((p) => {
      const d = unwrap(delta);
      return d.type === "Identifier" && d.name === p.name && !cfg.time.includes(p.name);
    });
    if (param) return { kind: "accumulator", param, sign, lo, hi, init };

    const fs = factors(delta);
    // a first-order lag: x += a · (r − x)
    const lag = fs.find((f) => f.type === "BinaryExpression" && f.operator === "-" && selfOf(f.right, target, u).self);
    if (lag && sign === 1) {
      const gain = fs.filter((f) => f !== lag);
      const g = resolveGain(gain, fn, u);
      return { kind: "lag", gain: g, ref: print(lag.left, ctx), refNode: lag.left, lo, hi, init };
    }
    if (fs.some(isTime)) {
      const rest = fs.filter((f) => !isTime(f));
      return { kind: "rate", rate: product(rest, u), sign, lo, hi, init, nodes: rest };
    }
    if (usesTime(delta)) return { kind: "rate", rate: `(${print(delta, ctx)}) / dt`, sign, lo, hi, init, nodes: [delta] };
    // an impulse: a step at an event; one of two when a condition (maybe a draw) chooses it
    const d = resolveCond(delta, fn);
    if (d.type === "ConditionalExpression") {
      const a = valueOrText(d.consequent, u, sign), b = valueOrText(d.alternate, u, sign);
      return { kind: "impulse", value: `${a} | ${b}`, choice: { test: print(d.test, ctx), chance: chanceOf(d.test, fn, u), values: [a, b] }, lo, hi, init, node: delta };
    }
    const v = evaluate(delta, u.consts);
    if (typeof v === "number") return { kind: "impulse", value: valueText(sign * v), number: sign * v, lo, hi, init };
    return { kind: "impulse", value: `${sign < 0 ? "−" : ""}${sign < 0 ? wrap(print(delta, ctx)) : print(delta, ctx)}`, lo, hi, init, node: delta, expr: resolvedText(delta, fn, u) };
  }
  const wrap = (t) => (/[ +−-]/.test(t) && !/^\(.*\)$/.test(t) ? `(${t})` : t);

  const resolveCond = (d, fn) => {
    d = unwrap(d);
    if (d.type === "Identifier") {
      const r = resolve(d, fn);
      if (r.type === "ConditionalExpression") return r;
    }
    return d;
  };

  /** A local name in a formula, shown with what it is (`lost = min(mood, …)`). */
  function resolvedText(n, fn, u) {
    const d = unwrap(n);
    if (d.type === "Identifier" && fn?.locals.has(d.name)) return `${d.name} = ${print(fn.locals.get(d.name), { src: u.src, consts: u.consts })}`;
    return null;
  }

  function resolveGain(fs, fn, u) {
    if (!fs.length) return "1";
    if (fs.some((f) => f.type === "Reciprocal")) return product(fs, u);
    return fs.map((f) => {
      const r = unwrap(f).type === "Identifier" ? resolve(f, fn) : f;
      const t = print(r, { src: u.src, consts: u.consts });
      return fs.length > 1 && /[ ?]/.test(t) ? `(${t})` : t;
    }).join(" · ");
  }

  function valueOrText(n, u, sign) {
    const v = evaluate(n, u.consts);
    if (typeof v === "number") return valueText(sign * v);
    const t = print(n, { src: u.src, consts: u.consts });
    return sign < 0 ? `−${wrap(t)}` : t;
  }

  /* -------------------------------------------------------------- pass 1: the writes */

  const states = new Map(); // `${file}:${key}` → state
  const found = new Map(); // properties outside the configuration's states, with how they are written
  const accumulators = [];
  const stateOfKey = (file, key) => {
    const id = `${file}:${key}`;
    if (!states.has(id)) states.set(id, { id, file, key, vias: new Set(), classes: new Set(), writes: [], reads: [], thresholds: [], uses: [], couplings: [] });
    return states.get(id);
  };

  const refused = new Map(); // `${file}:${key}` of a state an `ignore` for the whole name would take → the receivers it is written through
  for (const u of units) {
    walk(u.ast, (n, anc) => {
      if (n.type !== "AssignmentExpression" && n.type !== "UpdateExpression") return;
      const target = n.type === "AssignmentExpression" ? n.left : n.argument;
      const { fn, at } = fnOf(u, anc);
      const s = stateOf(target, fn, u);
      if (!s) return;
      const id = `${u.file}:${s.key}`;
      const left = ignoring(id, s.via);
      // a state by its name is left out through its receiver only: an entry for the whole name would take the file's state with it, without a word
      const whole = left.find((k) => !ignorePatterns[k].includes("@"));
      if (whole != null && isState(s.key)) {
        // refused once the pass has seen every write of the name in the file: the message names all their receivers,
        // not the first one's, which may be the state's own
        const r = refused.get(id) || refused.set(id, { pattern: ignorePatterns[whole], file: u.file, key: s.key, line: n.loc.start.line, vias: new Set() }).get(id);
        r.vias.add(s.via ?? "<receiver>");
        return;
      }
      const c = classify(n, unwrap(target), u, fn, anc, at);
      if (!c) return;
      if (!isState(s.key)) {
        // not a state of the configuration: remembered, to find what is updated like one (see `candidates`);
        // what `ignore` leaves out is remembered beside it, to tell an entry that leaves out a mechanism from a stale one
        if (n.type === "AssignmentExpression") {
          const into = left.length ? left.map((k) => `${k} ${id}`) : [id];
          for (const key of into) {
            const m = left.length ? ignoredFound : found;
            const f = m.get(key) || m.set(key, { id, file: u.file, key: s.key, kinds: new Set(), saturated: false, lines: [] }).get(key);
            f.kinds.add(c.kind);
            if (c.lo != null || c.hi != null) f.saturated = true;
            f.lines.push(n.loc.start.line);
          }
        }
        return;
      }
      // a write of a state, left out through its receiver: the entry is in use
      if (left.length) {
        for (const k of left) ignoreHits.add(k);
        return;
      }
      const st = stateOfKey(u.file, s.key);
      if (s.via) st.vias.add(s.via);
      if (fn?.cls) st.classes.add(fn.cls);
      const guards = guardsOf(n, anc, at, u, fn);
      const w = { ...c, fn: fn?.name ?? "(module)", cls: fn?.cls ?? null, line: n.loc.start.line, col: n.loc.start.column, guards: guards.map((g) => g.text), chance: guards.find((g) => g.chance)?.chance ?? c.choice?.chance ?? null, file: u.file, node: n, rateNodes: c.nodes, guardNodes: guards.map((g) => g.node) };
      if (c.kind === "accumulator") accumulators.push({ state: st, fn, write: w, unit: u });
      else st.writes.push(w);
    });
  }
  for (const [id, r] of refused) {
    const vias = [...r.vias].sort();
    throw new Error(`"ignore" has ${r.pattern}, which leaves out every write of "${r.key}" in ${r.file}, and "${r.key}" is a state (line ${r.line}). `
      + `Name the receiver whose writes are meant: ${vias.map((v) => `"${id}@${v}"`).join(" or ")}${vias.length > 1 ? " (the state is written through one of them)" : ""}.`);
  }

  /* -------------------------------------------------------------- pass 2: calls of accumulators */

  const accByName = new Map();
  const addAcc = (a) => (accByName.get(a.fn.name) || accByName.set(a.fn.name, []).get(a.fn.name)).push(a);
  for (const a of accumulators) addAcc(a);
  /** The accumulator a call is of (null: none, or not known for sure). */
  function accOf(n, u) {
    const name = calleeName(n);
    const list = accByName.get(name);
    if (!list) return null;
    const recv = unwrap(unwrap(n.callee).object ?? {});
    const own = list.filter((a) => a.unit.file === u.file);
    if (recv?.type === "ThisExpression") return own.length === 1 ? own[0] : null;
    const acc = own.length === 1 ? own[0] : list.length === 1 ? list[0] : null;
    if (!acc) diagnostics.push(`${u.file}:${n.loc.start.line}: ${name}(…) may be one of ${list.length} accumulators; left out`);
    return acc;
  }
  // a function that hands its own parameter to an accumulator is one too (`_hands(by) { this._mood("owner", by) }`)
  for (let more = true, rounds = 0; more && rounds < 5; rounds++) {
    more = false;
    for (const u of units) {
      walk(u.ast, (n, anc) => {
        if (n.type !== "CallExpression") return;
        const acc = accOf(n, u);
        if (!acc) return;
        const { fn } = fnOf(u, anc);
        if (!fn || fn === acc.fn || (accByName.get(fn.name) || []).some((a) => a.fn === fn)) return;
        const p = acc.write.param;
        const arg = unwrap(p.key ? objectArg(n.arguments[p.index], p.key) : n.arguments[p.index]);
        const own = arg?.type === "Identifier" && fn.params.find((q) => q.name === arg.name);
        if (!own) return;
        const a = { state: acc.state, fn, unit: u, write: { ...acc.write, param: own, line: n.loc.start.line, through: acc.fn.name } };
        accumulators.push(a);
        addAcc(a);
        more = true;
      });
    }
  }
  const passing = new Set(accumulators.filter((a) => a.write.through).map((a) => a.fn));
  for (const u of units) {
    walk(u.ast, (n, anc) => {
      if (n.type !== "CallExpression") return;
      const acc = accOf(n, u);
      if (!acc) return;
      const { fn, at } = fnOf(u, anc);
      if (fn === acc.fn || passing.has(fn)) return;
      const p = acc.write.param;
      let argNode = p.key ? objectArg(n.arguments[p.index], p.key) : n.arguments[p.index];
      const ctx = { src: u.src, consts: u.consts };
      let value, number, choice = null;
      if (!argNode) {
        value = p.def !== UNKNOWN && p.def !== undefined ? valueText(acc.write.sign * p.def) : "(default)";
        number = typeof p.def === "number" ? acc.write.sign * p.def : undefined;
      } else {
        const d = resolveCond(argNode, fn);
        if (d.type === "ConditionalExpression") {
          const a = valueOrText(d.consequent, u, acc.write.sign), b = valueOrText(d.alternate, u, acc.write.sign);
          value = `${a} | ${b}`;
          choice = { test: print(d.test, ctx), chance: chanceOf(d.test, fn, u), values: [a, b] };
        } else {
          const v = evaluate(argNode, u.consts);
          if (usesTime(argNode)) {
            const guards = guardsOf(n, anc, at, u, fn);
            const fs = factors(argNode);
            const rest = fs.filter((f) => !isTime(f));
            acc.state.writes.push({
              kind: "rate", rate: fs.length > rest.length ? product(rest, u) : `(${print(argNode, ctx)}) / dt`, sign: acc.write.sign, via: acc.fn.name, lo: acc.write.lo, hi: acc.write.hi,
              fn: fn?.name ?? "(module)", cls: fn?.cls ?? null, line: n.loc.start.line, col: n.loc.start.column, file: u.file,
              guards: guards.map((g) => g.text), chance: guards.find((g) => g.chance)?.chance ?? null, node: n, guardNodes: guards.map((g) => g.node),
            });
            return;
          }
          if (typeof v === "number") {
            number = acc.write.sign * v;
            value = valueText(number);
          } else value = valueOrText(argNode, u, acc.write.sign);
        }
      }
      const guards = guardsOf(n, anc, at, u, fn);
      acc.state.writes.push({
        kind: "impulse", value, number, choice, via: acc.fn.name, viaLine: acc.write.line, lo: acc.write.lo, hi: acc.write.hi,
        fn: fn?.name ?? "(module)", cls: fn?.cls ?? null, line: n.loc.start.line, col: n.loc.start.column, file: u.file,
        guards: guards.map((g) => g.text), chance: guards.find((g) => g.chance)?.chance ?? choice?.chance ?? null, node: n, guardNodes: guards.map((g) => g.node),
        expr: argNode ? resolvedText(argNode, fn, u) : null,
      });
      if (acc.fn.cls) acc.state.classes.add(acc.fn.cls);
    });
  }

  function objectArg(obj, key) {
    obj = unwrap(obj);
    if (obj?.type !== "ObjectExpression") return null;
    const p = obj.properties.find((q) => q.type === "Property" && (q.key.name ?? q.key.value) === key);
    return p ? p.value : null;
  }

  /* -------------------------------------------------------------- pass 3: decisions */

  const decisions = new Map(); // `${file}#${fn}` → decision
  for (const u of units) {
    walk(u.ast, (n, anc) => {
      if (n.type !== "CallExpression" || !cfg.decide.includes(calleeName(n))) return;
      const { fn } = fnOf(u, anc);
      if (!fn) return;
      const spec = unwrap(n.arguments[0]);
      const d = { file: u.file, fn: fn.name, cls: fn.cls, line: n.loc.start.line, options: [], scale: null, fallback: null, within: null, id: null };
      if (spec?.type === "ObjectExpression") {
        for (const p of spec.properties) {
          if (p.type !== "Property") continue;
          const k = p.key.name ?? p.key.value, v = unwrap(p.value);
          if (k === "id") d.id = print(v, { src: u.src, consts: u.consts, substitute: false });
          if (k === "fallback") d.fallback = print(v, { src: u.src, consts: u.consts });
          if (k === "within") d.within = print(v, { src: u.src, consts: u.consts });
          if (k === "scale" && v.type === "ObjectExpression") {
            const o = {};
            for (const q of v.properties) if (q.type === "Property" && ["min", "max", "unit", "step"].includes(q.key.name)) o[q.key.name] = print(q.value, { src: u.src, consts: u.consts });
            d.scale = o;
          }
          if (k === "options") d.options = optionIds(v, u);
        }
      }
      const key = `${u.file}#${fn.name}`;
      const prev = decisions.get(key);
      if (prev) {
        for (const o of d.options) if (!prev.options.includes(o)) prev.options.push(o);
        prev.scale ??= d.scale;
        prev.asks = (prev.asks || 1) + 1;
      } else decisions.set(key, d);
    });
  }

  function optionIds(v, u) {
    const out = [];
    walk(v, (x) => {
      if (x.type === "Property" && (x.key.name ?? x.key.value) === "id") {
        const t = unwrap(x.value);
        out.push(t.type === "Literal" ? String(t.value) : print(t, { src: u.src, consts: u.consts, substitute: false }));
      }
    });
    return [...new Set(out)];
  }

  /* -------------------------------------------------------------- pass 4: reads */

  const writeNodes = new Map(); // assignment node → [state, write]
  for (const st of states.values()) for (const w of st.writes) writeNodes.set(w.node, [st, w]);
  for (const a of accumulators) if (a.write.node) writeNodes.set(a.write.node, [a.state, a.write]);
  /** The functions in which a state is updated (by file and name). */
  const writers = new Map();
  for (const st of states.values()) for (const w of st.writes) writers.set(`${w.file}#${w.fn}|${st.id}`, true);
  for (const a of accumulators) writers.set(`${a.unit.file}#${a.fn.name}|${a.state.id}`, true);
  const getters = new Map(); // `${file}#${name}` → state (functions that return a state)

  for (const u of units) {
    const here = [...states.values()];
    // getters: a function whose only statement returns a state
    for (const fn of u.fns.values()) {
      const b = fn.node.body;
      const ret = b.type === "BlockStatement" ? (b.body.length === 1 && b.body[0].type === "ReturnStatement" ? b.body[0].argument : null) : b;
      if (!ret) continue;
      // the state itself, or rounded: `patience(id) { return Math.round(this.value(\`patience-\${id}\`)); }`
      let r = unwrap(ret);
      if (r.type === "CallExpression" && ["Math.round", "Math.floor", "Math.ceil", "Number"].includes(calleeName(r)) && r.arguments.length === 1) r = unwrap(r.arguments[0]);
      for (const st of here) if (isRead(r, st, u, fn)) getters.set(`${u.file}#${fn.name}`, st);
    }
  }

  /** Is a node a read of a state (not counting a write's target)? */
  function isRead(x, st, u, fn) {
    x = unwrap(x);
    if (x.type === "MemberExpression" && !x.computed && (x.property.name ?? x.property.value) === st.key && st.file === u.file) {
      return st.vias.has(viaText(x.object, u));
    }
    if (x.type === "MemberExpression" && !x.computed && cfg.generic.includes(x.property.name)) {
      const k = keyOfCall(resolve(x.object, fn), u);
      return k === st.key && st.file === u.file;
    }
    if (x.type === "CallExpression") {
      const name = calleeName(x);
      if (name === "value" || cfg.generic.includes(name)) {
        const k = keyOfCall({ ...x, callee: { type: "MemberExpression", computed: false, object: x.callee, property: { type: "Identifier", name: "get" } } }, u);
        if (k === st.key && st.file === u.file) return true;
      }
      if (getters.get(`${u.file}#${name}`) === st && unwrap(unwrap(x.callee).object ?? {}).type === "ThisExpression") return true;
    }
    return false;
  }

  for (const u of units) {
    const here = [...states.values()].filter((s) => s.file === u.file);
    if (!here.length) continue;
    walk(u.ast, (n, anc) => {
      for (const st of here) {
        if (!isRead(n, st, u, fnOf(u, anc).fn)) continue;
        const parent = anc[anc.length - 1];
        // the target of a write is not a read
        if ((parent?.type === "AssignmentExpression" && parent.left === n) || (parent?.type === "UpdateExpression")) continue;
        // a member of a longer chain (p.mood.x) is something else
        if (parent?.type === "MemberExpression" && parent.object === n && !cfg.generic.includes(parent.property?.name)) continue;
        const { fn, at } = fnOf(u, anc);
        // a local alias: const g = <read> → its uses are the reads
        if (parent?.type === "VariableDeclarator" && parent.init === n && parent.id.type === "Identifier" && fn) {
          aliasReads(parent.id.name, fn, st, u);
          continue;
        }
        if (getters.get(`${u.file}#${fn?.name}`) === st) continue;
        readAt(n, anc, at, fn, st, u);
      }
    });
  }

  function aliasReads(name, fn, st, u) {
    walk(fn.node.body, (x, anc) => {
      if (x.type !== "Identifier" || x.name !== name) return;
      const p = anc[anc.length - 1];
      if (p?.type === "VariableDeclarator" && p.id === x) return;
      if (p?.type === "MemberExpression" && p.property === x && !p.computed) return;
      if (p?.type === "Property" && p.key === x && !p.shorthand) return;
      const full = [...ancestorsTo(u.ast, x)];
      const { at } = fnOf(u, full);
      readAt(x, full, at, fn, st, u);
    });
  }

  function ancestorsTo(root, target) {
    let found = null;
    walk(root, (x, anc) => {
      if (found) return false;
      if (x === target) found = [...anc];
    });
    return found || [];
  }

  /** What a read is: a threshold, a coupling into another state's update, or a use. */
  function readAt(n, anc, at, fn, st, u) {
    const ctx = { src: u.src, consts: u.consts };
    // inside a write: of the same state (its own update) or of another one (a coupling)
    for (let i = anc.length - 1; i > at; i--) {
      const w = writeNodes.get(anc[i]);
      if (w) {
        if (w[0] !== st) st.couplings.push({ to: w[0].id, write: w[1], line: n.loc.start.line, fn: fn?.name });
        return;
      }
    }
    // a comparison with something that is not the state: a threshold
    const parent = unwrap(anc[anc.length - 1]);
    if (parent?.type === "BinaryExpression" && COMPARE.has(parent.operator)) {
      const left = parent.left === n || unwrap(parent.left) === n;
      const other = left ? parent.right : parent.left;
      const op = left ? parent.operator : FLIP[parent.operator];
      const c = evaluate(other, u.consts);
      const cText = typeof c === "number" ? valueText(c) : printP(other, u);
      const own = guardsOf(n, anc, at, u, fn);
      // is it the guard of its own update (min(0.85, …) under x < 0.85)? then it is part of the saturation
      if (guardsOwnWrite(st, u, fn, anc, parent)) return;
      // a guard clause: `if (x >= c || done) return;` then the action: the threshold is x < c, and it leads to the rest of the function
      const clause = guardClause(anc, parent);
      if (clause) {
        st.thresholds.push({ op: NEGATE[op], c: cText, fn: fn?.name ?? "(module)", line: n.loc.start.line, file: u.file, actions: [fn?.name, ...callsAfter(clause, anc)].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i), guards: own.map((g) => g.text), node: parent, clause: true, branch: fn ? { start: clause.end, end: fn.node.end } : null });
        return;
      }
      st.thresholds.push({ op, c: cText, fn: fn?.name ?? "(module)", line: n.loc.start.line, file: u.file, actions: actionsOf(anc, parent, u), guards: own.map((g) => g.text), node: parent, branch: branchOf(anc, parent) });
      return;
    }
    // a read in a function that also updates the state is part of the update (a guard, a bound)
    if (writers.has(`${u.file}#${fn?.name}|${st.id}`)) return;
    st.uses.push({ fn: fn?.name ?? "(module)", line: n.loc.start.line, file: u.file, expr: print(parent && parent.type !== "ExpressionStatement" && parent.type !== "BlockStatement" ? parent : n, ctx) });
  }

  /**
   * The if statement a comparison guards by returning (`if (x >= c || other) return;`): only through
   * `||`, so that the comparison failing is needed to go on.
   */
  function guardClause(anc, cmp) {
    let child = cmp;
    for (let i = anc.length - 1; i >= 0; i--) {
      const a = anc[i];
      if (a === cmp) continue;
      if (a.type === "LogicalExpression" && a.operator === "||") {
        child = a;
        continue;
      }
      if (a.type === "IfStatement" && a.test === child) {
        const c = a.consequent.type === "BlockStatement" && a.consequent.body.length === 1 ? a.consequent.body[0] : a.consequent;
        return c.type === "ReturnStatement" && !a.alternate ? a : null;
      }
      return null;
    }
    return null;
  }

  /**
   * Does a comparison guard a write of its own state directly (`if (x < 0.85) x = min(0.85, x + r·dt)`,
   * or `if (x >= max) return; x += 1`)? Then it is part of the update (a bound), not a threshold.
   * Writes in nested functions (the handlers of a question) do not count.
   */
  function guardsOwnWrite(st, u, fn, anc, cmp) {
    if (!fn) return false;
    const nested = [];
    walk(fn.node.body, (x) => {
      if (FUNC.has(x.type)) {
        nested.push(x);
        return false;
      }
    });
    const own = [...writeNodes.entries()].filter(([wn, [s]]) => s === st && wn.start >= fn.node.start && wn.end <= fn.node.end && !nested.some((f) => wn.start >= f.start && wn.end <= f.end)).map(([wn]) => wn);
    if (!own.length) return false;
    const clause = guardClause(anc, cmp);
    if (clause) return own.some((wn) => wn.start > clause.end);
    const owner = enclosingTestOwner(anc, cmp);
    if (!owner) return false;
    const body = owner.type === "LogicalExpression" ? owner.right : owner.consequent;
    return own.some((wn) => wn.start >= body.start && wn.end <= body.end);
  }

  /** The calls in the statements after one (in its block), not in nested functions. */
  function callsAfter(stmt, anc) {
    const block = anc[anc.indexOf(stmt) - 1];
    if (!block || block.type !== "BlockStatement") return [];
    const out = [];
    for (const s of block.body.slice(block.body.indexOf(stmt) + 1)) {
      walk(s, (x) => {
        if (FUNC.has(x.type)) return false;
        if (x.type === "CallExpression") {
          const name = calleeName(x);
          if (name && !name.startsWith("Math.") && unwrap(unwrap(x.callee).object ?? {}).type === "ThisExpression") out.push(name);
        }
      });
    }
    return out;
  }

  /** The statement or expression whose test a comparison is part of. */
  function enclosingTestOwner(anc, cmp) {
    let child = cmp;
    for (let i = anc.length - 1; i >= 0; i--) {
      const a = anc[i];
      if (a === cmp) continue;
      if ((a.type === "IfStatement" || a.type === "ConditionalExpression") && a.test === child) return a;
      if (a.type === "LogicalExpression" && a.left === child) {
        // `x < c && act()` as a statement: the right side is what it leads to
        const up = anc[i - 1];
        if (up?.type === "ExpressionStatement") return a;
        child = a;
        continue;
      }
      if (a.type === "LogicalExpression" || a.type === "UnaryExpression") {
        child = a;
        continue;
      }
      return null;
    }
    return null;
  }

  /** The source range a threshold governs: the branch taken when it holds (null: none known). */
  function branchOf(anc, cmp) {
    const owner = enclosingTestOwner(anc, cmp);
    if (!owner) return null;
    const body = owner.type === "LogicalExpression" ? owner.right : owner.consequent;
    return { start: body.start, end: body.end };
  }

  /** What a threshold leads to: the calls made when it holds. */
  function actionsOf(anc, cmp, u) {
    const owner = enclosingTestOwner(anc, cmp);
    if (!owner) return [];
    const body = owner.type === "LogicalExpression" ? owner.right : owner.consequent;
    const out = [];
    walk(body, (x) => {
      if (FUNC.has(x.type)) return false;
      if (x.type === "CallExpression") {
        const name = calleeName(x);
        if (!name || name.startsWith("Math.")) return;
        if (name === "emit" && x.arguments[0]?.type === "Literal") out.push(`emit ${x.arguments[0].value}`);
        else out.push(name);
      }
      if (x.type === "IfStatement" && x !== body) return false;
    });
    if (!out.length && owner.type === "ConditionalExpression") out.push(`→ ${print(owner.consequent, { src: u.src, consts: u.consts })}`);
    if (!out.length && owner.type === "IfStatement") {
      walk(body, (x) => {
        if (x.type === "AssignmentExpression" && out.length < 2) out.push(print(x, { src: u.src, consts: u.consts }));
        if (x.type === "ReturnStatement" && out.length < 2) out.push("return");
      });
    }
    return [...new Set(out)];
  }

  /* -------------------------------------------------------------- links between them */

  const all = [...states.values()];
  const links = [];
  /** The functions of the same file a function calls (by name, `this.f(…)`), itself included. */
  const callsOf = new Map();
  for (const u of units) {
    for (const fn of u.fns.values()) {
      const set = callsOf.get(`${u.file}#${fn.name}`) || new Set([fn.name]);
      walk(fn.node.body, (x) => {
        if (x.type === "CallExpression" && unwrap(unwrap(x.callee).object ?? {}).type === "ThisExpression") set.add(calleeName(x));
      });
      callsOf.set(`${u.file}#${fn.name}`, set);
    }
  }
  const reach = (file, fn) => callsOf.get(`${file}#${fn}`) || new Set([fn]);
  for (const st of all) {
    // a threshold that calls a function in which the state (or another one) gets an impulse
    for (const th of st.thresholds) {
      for (const a of th.actions) {
        for (const other of all) {
          if (other.file !== th.file) continue;
          const fns = reach(th.file, a);
          for (const w of other.writes) if ((fns.has(w.fn) || (w.via === a && w.fn === th.fn && th.branch && w.node.start >= th.branch.start && w.node.end <= th.branch.end)) && w.kind !== "set") links.push({ kind: "action", write: { file: w.file, line: w.line, col: w.col }, from: st.id, threshold: th, action: a, to: other.id, fn: w.fn, decision: decisions.get(`${th.file}#${a}`) || null });
        }
      }
    }
    // a threshold in a function that gives another state an impulse (count the unhappy, then complain)
    for (const th of st.thresholds) {
      // (a threshold that calls functions leads to what they do, see above; one that only branches, to what its function does)
      if (th.actions.some((a) => /^[\w$]+$/.test(a))) continue;
      for (const other of all) {
        if (other === st || other.file !== th.file) continue;
        for (const w of other.writes) if (reach(th.file, th.fn).has(w.fn) && w.kind !== "set") links.push({ kind: "threshold", write: { file: w.file, line: w.line, col: w.col }, from: st.id, threshold: th, to: other.id, fn: w.fn });
      }
    }
    // a function that reads the state and gives another one an impulse
    for (const use of st.uses) {
      for (const other of all) {
        if (other === st || other.file !== use.file) continue;
        const fns = reach(use.file, use.fn);
        for (const w of other.writes) if (fns.has(w.fn) && w.kind !== "set") links.push({ kind: "use", write: { file: w.file, line: w.line, col: w.col }, from: st.id, use: use.fn, fn: w.fn, to: other.id });
      }
    }
    for (const c of st.couplings) links.push({ kind: "coupling", from: st.id, to: c.to, fn: c.fn, line: c.line, write: { file: c.write.file, line: c.write.line, col: c.write.col } });
  }

  /* -------------------------------------------------------------- out, sorted */

  const strip = (w) => {
    // (the syntax trees stay inside: the analysis is plain data)
    const { node, guardNodes, rateNodes, refNode, nodes, ...rest } = w;
    void node; void guardNodes; void rateNodes; void refNode; void nodes;
    return rest;
  };
  const byLine = (a, b) => a.file.localeCompare(b.file) || a.line - b.line || (a.col ?? 0) - (b.col ?? 0) || String(a.fn).localeCompare(String(b.fn));
  const out = all.filter((s) => s.writes.length).sort((a, b) => a.id.localeCompare(b.id)).map((s) => ({
    id: s.id, file: s.file, key: s.key, classes: [...s.classes].sort(), vias: [...s.vias].sort(),
    writes: s.writes.map(strip).sort(byLine),
    thresholds: s.thresholds.map(strip).sort(byLine),
    uses: dedupeUses(s.uses).sort(byLine),
  }));
  const ids = new Set(out.map((s) => s.id));
  const linkKey = (l) => `${l.kind}|${l.from}|${l.to}|${l.action ?? ""}|${l.use ?? ""}|${l.fn ?? ""}|${l.threshold?.line ?? l.line ?? ""}|${l.at ? `${l.at.file}:${l.at.line}:${l.at.col}` : ""}`;
  const seen = new Set();
  const outLinks = links.filter((l) => ids.has(l.from) && ids.has(l.to)).map((l) => ({
    kind: l.kind, from: l.from, to: l.to, ...(l.action ? { action: l.action } : {}), ...(l.threshold ? { threshold: { op: l.threshold.op, c: l.threshold.c, line: l.threshold.line, fn: l.threshold.fn } } : {}),
    ...(l.fn ? { fn: l.fn } : {}), ...(l.use ? { use: l.use } : {}), ...(l.write?.file ? { at: l.write } : {}), ...(l.decision ? { decision: { fn: l.decision.fn, line: l.decision.line } } : {}),
    ...(l.write ? { line: l.line, writeLine: l.write.line } : {}),
  })).filter((l) => (seen.has(linkKey(l)) ? false : seen.add(linkKey(l)))).sort((a, b) => linkKey(a).localeCompare(linkKey(b)));
  // what is updated like a state but is not one of the configuration: a lag, or a sum (rate, impulse) held within limits
  const mechanism = (f) => f.kinds.has("lag") || (f.saturated && (f.kinds.has("rate") || f.kinds.has("impulse") || f.kinds.has("accumulator")));
  // an entry of `ignore` is in use when what it leaves out would be a candidate (or is a write of a state, above):
  // one whose name is only set by now is stale, like one that matches nothing
  for (const [key, f] of ignoredFound) if (mechanism(f)) ignoreHits.add(+key.split(" ")[0]);
  const candidates = [...found.values()]
    .filter(mechanism)
    .map((f) => ({ id: f.id, file: f.file, key: f.key, kinds: [...f.kinds].sort(), saturated: f.saturated, lines: [...new Set(f.lines)].sort((a, b) => a - b) }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return {
    states: out,
    candidates,
    unusedIgnores: ignorePatterns.filter((p, k) => !ignoreHits.has(k)),
    decisions: [...decisions.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    links: outLinks,
    diagnostics: [...new Set(diagnostics)].sort(),
  };
}

function dedupeUses(uses) {
  const m = new Map();
  for (const u of uses) {
    const k = `${u.file}#${u.fn}`;
    if (!m.has(k)) m.set(k, { fn: u.fn, file: u.file, line: u.line, lines: [u.line], expr: u.expr });
    else m.get(k).lines.push(u.line);
  }
  return [...m.values()];
}
