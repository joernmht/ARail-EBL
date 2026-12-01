/**
 * Syntax helpers: parsing, walking with ancestors, evaluating constants and printing expressions as
 * compact formulas. Everything here is deterministic: the same source gives the same result.
 * @module regelkreis/ast
 */
import * as acorn from "acorn";

/** Parses a module (or a script, when the module parse fails). */
export function parse(source, file = "") {
  const opts = { ecmaVersion: "latest", locations: true, allowHashBang: true };
  try {
    return acorn.parse(source, { ...opts, sourceType: "module" });
  } catch (err) {
    try {
      return acorn.parse(source, { ...opts, sourceType: "script" });
    } catch {
      throw new Error(`${file}: ${err.message}`);
    }
  }
}

const SKIP = new Set(["type", "start", "end", "loc", "range", "raw", "regex", "bigint"]);

/**
 * Calls `visit(node, ancestors)` for every node, parents first, in source order.
 * @param {object} node
 * @param {(node: object, ancestors: object[]) => void | false} visit return false to skip the children
 */
export function walk(node, visit, ancestors = []) {
  if (visit(node, ancestors) === false) return;
  ancestors.push(node);
  for (const key of Object.keys(node)) {
    if (SKIP.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (c && typeof c.type === "string") walk(c, visit, ancestors);
    } else if (v && typeof v.type === "string") walk(v, visit, ancestors);
  }
  ancestors.pop();
}

/** Strips parentheses-like wrappers: optional chains, `x!` style wrappers do not exist in JS, so only chains. */
export function unwrap(n) {
  while (n && (n.type === "ChainExpression" || n.type === "ParenthesizedExpression")) n = n.expression;
  return n;
}

/** The name a callee is called by: `this._mood(…)` → "_mood", `Math.min(…)` → "Math.min", `f(…)` → "f". */
export function calleeName(call) {
  const c = unwrap(call.callee);
  if (c.type === "Identifier") return c.name;
  if (c.type === "MemberExpression" && !c.computed) {
    const o = unwrap(c.object);
    if (o.type === "Identifier" && (o.name === "Math" || o.name === "Object" || o.name === "Number")) return `${o.name}.${c.property.name}`;
    return c.property.name;
  }
  return null;
}

/** Same expressions (by their source, without whitespace, `this.` and optional chaining). */
export function sameText(src, a, b) {
  return norm(src.slice(a.start, a.end)) === norm(src.slice(b.start, b.end));
}
const norm = (s) => s.replace(/\s+/g, "").replace(/\?\./g, ".");

/* ---------------------------------------------------------------- constants */

/** A value that cannot be known without running the code. */
export const UNKNOWN = Symbol("unknown");

/**
 * The module's constants: top-level `const NAME = …` (exported or not) whose value is a literal, an
 * object or array of literals, arithmetic of them, or `Object.freeze(…)` of one.
 * @returns {Map<string, any>}
 */
export function moduleConstants(ast) {
  const out = new Map();
  for (let st of ast.body) {
    if (st.type === "ExportNamedDeclaration" && st.declaration) st = st.declaration;
    if (st.type !== "VariableDeclaration" || st.kind !== "const") continue;
    for (const d of st.declarations) {
      if (d.id.type !== "Identifier" || !d.init) continue;
      const v = evaluate(d.init, out);
      if (v !== UNKNOWN) out.set(d.id.name, v);
    }
  }
  return out;
}

/**
 * Evaluates an expression from constants only.
 * @param {object} n
 * @param {Map<string, any>} consts
 * @param {Map<string, any>} [locals] names known in the function (e.g. parameters' defaults)
 * @returns {any} the value, or UNKNOWN
 */
export function evaluate(n, consts, locals = null) {
  n = unwrap(n);
  if (!n) return UNKNOWN;
  switch (n.type) {
    case "Literal":
      return n.regex ? UNKNOWN : n.value;
    case "TemplateLiteral":
      return n.expressions.length ? UNKNOWN : n.quasis.map((q) => q.value.cooked).join("");
    case "Identifier":
      if (locals?.has(n.name)) return locals.get(n.name);
      if (consts.has(n.name)) return consts.get(n.name);
      if (n.name === "Infinity") return Infinity;
      if (n.name === "undefined") return undefined;
      return UNKNOWN;
    case "UnaryExpression": {
      const v = evaluate(n.argument, consts, locals);
      if (v === UNKNOWN) return UNKNOWN;
      if (n.operator === "-") return typeof v === "number" ? -v : UNKNOWN;
      if (n.operator === "+") return typeof v === "number" ? v : UNKNOWN;
      if (n.operator === "!") return !v;
      return UNKNOWN;
    }
    case "BinaryExpression": {
      const a = evaluate(n.left, consts, locals), b = evaluate(n.right, consts, locals);
      if (a === UNKNOWN || b === UNKNOWN || typeof a !== "number" || typeof b !== "number") return UNKNOWN;
      switch (n.operator) {
        case "+": return a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/": return b === 0 ? UNKNOWN : a / b;
        case "**": return a ** b;
        default: return UNKNOWN;
      }
    }
    case "ArrayExpression": {
      const out = [];
      for (const e of n.elements) {
        const v = e ? evaluate(e, consts, locals) : undefined;
        if (v === UNKNOWN) return UNKNOWN;
        out.push(v);
      }
      return out;
    }
    case "ObjectExpression": {
      const out = {};
      for (const p of n.properties) {
        if (p.type !== "Property" || p.computed || p.kind !== "init") continue;
        const key = p.key.type === "Identifier" ? p.key.name : String(p.key.value);
        const v = evaluate(p.value, consts, locals);
        // an object keeps what is known of it: the unknown properties are left out
        if (v !== UNKNOWN) out[key] = v;
      }
      return out;
    }
    case "MemberExpression": {
      const o = evaluate(n.object, consts, locals);
      if (o === UNKNOWN || o == null || typeof o !== "object") return UNKNOWN;
      const key = n.computed ? evaluate(n.property, consts, locals) : n.property.name;
      if (key === UNKNOWN) return UNKNOWN;
      return Object.prototype.hasOwnProperty.call(o, key) ? o[key] : UNKNOWN;
    }
    case "CallExpression": {
      const name = calleeName(n);
      if (name === "Object.freeze" && n.arguments.length === 1) return evaluate(n.arguments[0], consts, locals);
      const args = n.arguments.map((a) => evaluate(a, consts, locals));
      if (args.some((a) => a === UNKNOWN || typeof a !== "number")) return UNKNOWN;
      if (name === "Math.min") return Math.min(...args);
      if (name === "Math.max") return Math.max(...args);
      return UNKNOWN;
    }
    default:
      return UNKNOWN;
  }
}

/* ---------------------------------------------------------------- printing */

/** A number as it is read: at most 6 significant digits, no trailing zeros. */
export function num(v) {
  if (!Number.isFinite(v)) return v > 0 ? "∞" : v < 0 ? "−∞" : "NaN";
  const s = Number(v.toPrecision(6)).toString();
  return s.replace(/^-/, "−");
}

/** A known value as text (numbers, strings, small objects). */
export function valueText(v) {
  if (typeof v === "number") return num(v);
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean" || v == null) return String(v);
  if (Array.isArray(v)) return `[${v.map(valueText).join(", ")}]`;
  if (typeof v === "object") return `{${Object.entries(v).map(([k, x]) => `${k}: ${valueText(x)}`).join(", ")}}`;
  return "?";
}

const PREC = { "??": 1, "||": 2, "&&": 3, "|": 4, "^": 5, "&": 6, "==": 7, "!=": 7, "===": 7, "!==": 7, "<": 8, ">": 8, "<=": 8, ">=": 8, in: 8, instanceof: 8, "<<": 9, ">>": 9, ">>>": 9, "+": 10, "-": 10, "*": 11, "/": 11, "%": 11, "**": 12 };
const OP = { "*": "·", "-": "−", "<=": "≤", ">=": "≥", "===": "=", "!==": "≠", "==": "=", "!=": "≠", "&&": "∧", "||": "∨" };
const precOf = (n) => {
  n = unwrap(n);
  if (n.type === "BinaryExpression" || n.type === "LogicalExpression") return PREC[n.operator] ?? 0;
  if (n.type === "ConditionalExpression") return 0.5;
  if (n.type === "AssignmentExpression" || n.type === "ArrowFunctionExpression") return 0;
  return 20;
};

/**
 * An expression as a compact formula: `this.` dropped, `Math.` dropped, `*` as `·`, named number
 * constants replaced by their value (`substitute`), long texts shortened.
 * @param {object} n
 * @param {{src: string, consts: Map<string, any>, substitute?: boolean, max?: number}} ctx
 */
export function print(n, ctx, depth = 0) {
  n = unwrap(n);
  const sub = ctx.substitute !== false;
  if (!n) return "";
  if (depth > 12) return "…";
  if (sub && (n.type === "Identifier" || n.type === "MemberExpression")) {
    const v = evaluate(n, ctx.consts);
    if (typeof v === "number") return num(v);
  }
  const p = (c, min) => {
    const t = print(c, ctx, depth + 1);
    return precOf(c) < min ? `(${t})` : t;
  };
  switch (n.type) {
    case "Literal":
      if (typeof n.value === "number") return num(n.value);
      if (typeof n.value === "string") return JSON.stringify(n.value);
      return String(n.raw ?? n.value);
    case "Identifier":
      return n.name;
    case "ThisExpression":
      return "this";
    case "TemplateLiteral":
      return n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${print(n.expressions[i], ctx, depth + 1)}}` : "")).join("");
    case "MemberExpression": {
      const o = unwrap(n.object);
      const obj = o.type === "ThisExpression" ? "" : `${p(o, 19)}`;
      if (n.computed) return `${obj || "this"}[${print(n.property, ctx, depth + 1)}]`;
      return obj ? `${obj}.${n.property.name ?? n.property.value}` : n.property.name;
    }
    case "UnaryExpression":
      return `${n.operator === "-" ? "−" : n.operator === "typeof" ? "typeof " : n.operator}${p(n.argument, 13)}`;
    case "BinaryExpression":
    case "LogicalExpression": {
      const pr = PREC[n.operator] ?? 0;
      const op = OP[n.operator] ?? n.operator;
      return `${p(n.left, pr)} ${op} ${p(n.right, pr + (n.operator === "**" ? 0 : 0.5))}`;
    }
    case "ConditionalExpression":
      return `${p(n.test, 1)} ? ${p(n.consequent, 1)} : ${p(n.alternate, 1)}`;
    case "CallExpression": {
      let name = calleeName(n);
      if (name?.startsWith("Math.")) name = name.slice(5);
      const callee = name && (unwrap(n.callee).type === "Identifier" || name !== calleeName(n) || unwrap(unwrap(n.callee).object ?? {}).type === "ThisExpression") ? name : p(n.callee, 19);
      return `${callee}(${n.arguments.map((a) => print(a, ctx, depth + 1)).join(", ")})`;
    }
    case "NewExpression":
      return `new ${p(n.callee, 19)}(…)`;
    case "ArrayExpression":
      return `[${n.elements.map((e) => (e ? print(e, ctx, depth + 1) : "")).join(", ")}]`;
    case "ObjectExpression":
      return "{…}";
    case "ArrowFunctionExpression":
    case "FunctionExpression":
      return "(…) ⇒ …";
    case "AssignmentExpression":
      return `${print(n.left, ctx, depth + 1)} ${n.operator} ${print(n.right, ctx, depth + 1)}`;
    case "SequenceExpression":
      return n.expressions.map((e) => print(e, ctx, depth + 1)).join(", ");
    default:
      return ctx.src.slice(n.start, n.end).replace(/\s+/g, " ").replace(/\bthis\./g, "");
  }
}

/** Shortens a text to `max` characters (at a word if it can). */
export function shorten(s, max = 72) {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${at > max * 0.6 ? cut.slice(0, at) : cut}…`;
}
