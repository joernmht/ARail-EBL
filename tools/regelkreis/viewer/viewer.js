/**
 * The viewer: draws a regelkreis model (see src/diagram.js) as a block diagram in SVG that zooms and
 * pans, with groups that open and close, details of each block (its equation, its condition, where it
 * is in the code), an outline of the groups and the notation.
 *
 * The model comes from `window.REGELKREIS_MODEL` (the built page has it inline). Which groups are
 * open and what is selected is kept in the address (#open=…&sel=…), so a view can be linked to.
 * @module regelkreis/viewer
 */
import { G, ROUND, TEXT_ONLY, index, isGroup, layout } from "./layout.js";

const NS = "http://www.w3.org/2000/svg";
const model = window.REGELKREIS_MODEL;
const idx = index(model.root);
const $ = (s) => document.querySelector(s);

/** What each kind of block is, in the words of control engineering. */
export const KINDS = {
  sum: ["Summing point", "Adds its inputs with their signs (+, −)."],
  P: ["Proportional element (P)", "Output = gain · input; here a rate or a gain."],
  I: ["Integrator (I)", "The state: it adds up its input over time (1/s)."],
  Isat: ["Integrator with limits", "An integrator held within its limits (saturation, anti-windup)."],
  Iz: ["Discrete integrator", "Adds its input at each event: 1/(z − 1). With a gain and the state fed back, a first-order lag."],
  impulse: ["Impulse at an event (δ)", "A step of the state when something happens."],
  random: ["Random event", "An impulse or a choice that a random draw (the seed) decides."],
  relay: ["Two-point element (threshold)", "Switches when the state crosses a value."],
  human: ["Decision by a person", "A person in the loop: a question with options or a number; a fallback when nobody answers."],
  fn: ["Reading function", "Reads the state without changing it: display, scores, records."],
  terminal: ["Signal", "An input or output of a group."],
  note: ["Note", ""],
  group: ["Subsystem", "A group of blocks; open it to see them."],
};

/* ---------------------------------------------------------------- state */

const allGroups = [...idx.values()].filter((x) => isGroup(x.node) && x.parent).map((x) => x.node.id);
let open = new Set();
let selected = null;
const view = { x: 0, y: 0, k: 1 };
let current = null; // the last layout

function readHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.has("open")) open = new Set(h.get("open").split(",").filter((id) => idx.has(id)));
  else open = new Set(allGroups.filter((id) => idx.get(id).depth <= (model.open ?? 2)));
  selected = h.get("sel") && idx.has(h.get("sel")) ? h.get("sel") : null;
}
function writeHash() {
  const h = new URLSearchParams();
  h.set("open", [...open].sort().join(","));
  if (selected) h.set("sel", selected);
  history.replaceState(null, "", `#${h.toString()}`);
}

/* ---------------------------------------------------------------- measuring */

const FONTS = {
  label: "600 12px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  title: "600 13px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  small: "400 11px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  tf: "400 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};
const ctx = document.createElement("canvas").getContext("2d");
const measure = (text, style) => {
  ctx.font = FONTS[style] || FONTS.label;
  return ctx.measureText(String(text ?? "")).width;
};

/* ---------------------------------------------------------------- drawing */

const el = (tag, attrs = {}, parent = null) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const text = (parent, x, y, s, cls, anchor = "start") => {
  const t = el("text", { x, y, class: cls, "text-anchor": anchor }, parent);
  t.textContent = s;
  return t;
};

/** The symbols of the blocks: step responses and characteristics in a 24 px square. */
const ICONS = {
  P: "M3 19H9V8H21",
  I: "M3 21L21 4",
  Isat: "M3 21L13 7H21",
  Iz: "M3 20V16H8V12H13V9H18V7H21",
  impulse: "M3 19H21M10 19V4M7 7L10 4L13 7",
  random: "M3 13L6 6L9 17L12 8L15 18L18 9L21 12",
  relay: "M3 18H12V6H21",
  fn: "M8 20C11 20 10 4 14 4M7 11H13",
};

function drawBlock(g, b) {
  const n = b.node;
  const gr = el("g", { class: `block k-${n.kind}`, "data-id": n.id, tabindex: "0", role: "button", "aria-label": `${KINDS[n.kind]?.[0] || n.kind}: ${n.label || n.title}${n.tf ? `, ${n.tf}` : ""}` }, g);
  if (ROUND.has(n.kind)) {
    el("circle", { cx: b.x + b.w / 2, cy: b.y + b.h / 2, r: 9, class: "shape" }, gr);
    if (n.kind === "mult") text(gr, b.x + b.w / 2, b.y + b.h / 2 + 4, "×", "t-label", "middle");
    return;
  }
  if (TEXT_ONLY.has(n.kind)) {
    text(gr, b.x + (n.kind === "terminal" ? b.w - 4 : 0), b.y + b.h / 2 + 4, n.label, n.kind === "note" ? "t-small" : "t-tf", n.kind === "terminal" ? "end" : "start");
    return;
  }
  el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: n.kind === "human" ? 10 : 3, class: "shape" }, gr);
  const icon = ICONS[n.kind];
  const ix = b.x + 8, iy = b.y + b.h / 2 - 12;
  if (n.kind === "human") {
    el("circle", { cx: ix + 12, cy: iy + 7, r: 4.5, class: "icon" }, gr);
    el("path", { d: `M${ix + 3} ${iy + 22}C${ix + 3} ${iy + 13} ${ix + 21} ${iy + 13} ${ix + 21} ${iy + 22}`, class: "icon" }, gr);
  } else if (icon) {
    el("path", { d: `M${ix + 3} ${iy + 2}V${iy + 22}H${ix + 22}`, class: "axes" }, gr);
    el("path", { d: icon, class: "icon", transform: `translate(${ix} ${iy})` }, gr);
  }
  const tx = b.x + 7 * G - 16;
  const midY = b.y + b.h / 2;
  text(gr, tx, n.tf ? midY - 3 : midY + 4, n.label, "t-label");
  if (n.tf) text(gr, tx, midY + 12, n.tf, "t-tf");
}

function drawGroup(g, b, depth) {
  const n = b.node;
  const gr = el("g", { class: `group ${b.open ? "open" : "closed"} d${Math.min(depth, 4)}`, "data-id": n.id }, g);
  if (b.open) {
    el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 6, class: "frame" }, gr);
    const head = el("g", { class: "head", tabindex: "0", role: "button", "aria-expanded": "true", "aria-label": `Close ${n.title}`, "data-toggle": n.id }, gr);
    el("rect", { x: b.x + 1, y: b.y + 1, width: Math.min(b.w - 2, b.titleW || 0), height: 3 * G - 2, rx: 5, class: "head-bg" }, head);
    toggleGlyph(head, b.x + 12, b.y + 12, true);
    text(head, b.x + 24, b.y + 16, n.title, "t-title");
    if (n.subtitle) text(head, b.x + 30 + measure(n.title, "title"), b.y + 16, n.subtitle, "t-small");
    return;
  }
  const box = el("g", { class: "block subsystem", "data-id": n.id, "data-toggle": n.id, tabindex: "0", role: "button", "aria-expanded": "false", "aria-label": `Open ${n.title}${n.summary ? `: ${n.summary}` : ""}` }, gr);
  el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 4, class: "shape" }, box);
  el("rect", { x: b.x + 3, y: b.y + 3, width: b.w - 6, height: b.h - 6, rx: 2, class: "inner" }, box);
  toggleGlyph(box, b.x + 16, b.y + b.h / 2, false);
  text(box, b.x + 30, b.y + b.h / 2 - 3, n.title, "t-title");
  text(box, b.x + 30, b.y + b.h / 2 + 13, n.summary || "", "t-small");
}

function toggleGlyph(parent, cx, cy, isOpen) {
  el("circle", { cx, cy, r: 7, class: "toggle" }, parent);
  el("path", { d: isOpen ? `M${cx - 3.5} ${cy}H${cx + 3.5}` : `M${cx - 3.5} ${cy}H${cx + 3.5}M${cx} ${cy - 3.5}V${cy + 3.5}`, class: "toggle-mark" }, parent);
}

function drawSignals(g, L) {
  const labelled = new Set();
  for (const r of L.routes) {
    const s = r.signal.signal;
    const gr = el("g", { class: `signal ${s.style || "cont"}`, "data-ends": [r.signal.from, r.signal.to, r.signal.src, r.signal.dst].join(" ") }, g);
    const d = r.points.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join("");
    el("path", { d, class: "line" }, gr);
    // the arrowhead, in the direction of the last segment
    const [a, b] = r.points.slice(-2);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const tip = [b[0] - Math.cos(ang) * (ROUND.has(idx.get(r.signal.to).node.kind) ? 1 : 0), b[1] - Math.sin(ang) * (ROUND.has(idx.get(r.signal.to).node.kind) ? 1 : 0)];
    const p1 = [tip[0] - 8 * Math.cos(ang) + 3.5 * Math.sin(ang), tip[1] - 8 * Math.sin(ang) - 3.5 * Math.cos(ang)];
    const p2 = [tip[0] - 8 * Math.cos(ang) - 3.5 * Math.sin(ang), tip[1] - 8 * Math.sin(ang) + 3.5 * Math.cos(ang)];
    el("path", { d: `M${tip[0]} ${tip[1]}L${p1[0]} ${p1[1]}L${p2[0]} ${p2[1]}Z`, class: "arrow" }, gr);
    // the sign at a summing point, beside the arrowhead
    if (s.sign && ROUND.has(idx.get(r.signal.to).node.kind)) {
      const side = r.toSide;
      const off = side === "left" ? [-9, -6] : side === "right" ? [9, -6] : side === "top" ? [9, -4] : [9, 13];
      text(gr, b[0] + off[0], b[1] + off[1], s.sign === "-" || s.sign === "−" ? "−" : "+", "t-sign", "middle");
    }
    // the name of the signal, once per source, over its first long horizontal stretch
    const key = `${r.key}|${s.label || ""}`;
    if (s.label && !labelled.has(key)) {
      for (let i = 0; i + 1 < r.points.length; i++) {
        const [p, q] = [r.points[i], r.points[i + 1]];
        if (p[1] === q[1] && Math.abs(q[0] - p[0]) >= measure(s.label, "small") + 10) {
          labelled.add(key);
          const t = text(gr, (p[0] + q[0]) / 2, p[1] - 5, s.label, "t-signal", "middle");
          t.setAttribute("paint-order", "stroke");
          break;
        }
      }
    }
  }
  for (const [x, y] of L.dots) el("circle", { cx: x, cy: y, r: 3, class: "branch" }, g);
}

function render() {
  current = layout(model, open, measure);
  const svg = $("#diagram");
  const world = $("#world");
  world.replaceChildren();
  const groups = el("g", { class: "groups" }, world);
  const sigs = el("g", { class: "signals" }, world);
  const blocks = el("g", { class: "blocks" }, world);
  const visible = (id) => {
    let cur = idx.get(id).parent;
    while (cur != null) {
      if (idx.get(cur).parent != null && !open.has(cur)) return false;
      cur = idx.get(cur).parent;
    }
    return true;
  };
  const shown = [...current.boxes.values()].filter((b) => b.depth > 0 && visible(b.node.id)).sort((a, b) => a.depth - b.depth);
  for (const b of shown) {
    if (b.group) drawGroup(b.open ? groups : blocks, b, b.depth);
    else drawBlock(blocks, b);
  }
  drawSignals(sigs, current);
  markSelection();
  svg.setAttribute("aria-label", `${model.title}: block diagram, ${shown.length} parts shown`);
  applyView();
  renderOutline();
  renderDetails();
  writeHash();
}

/* ---------------------------------------------------------------- zoom and pan */

function applyView() {
  $("#world").setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
  $("#zoomLevel").textContent = `${Math.round(view.k * 100)} %`;
  document.body.classList.toggle("far", view.k < 0.45);
}
function fit(box = null) {
  const svg = $("#diagram"), r = svg.getBoundingClientRect();
  const b = box || { x: 0, y: 0, w: current.w, h: current.h };
  const k = Math.min(2, Math.max(0.05, Math.min((r.width - 40) / b.w, (r.height - 40) / b.h)));
  view.k = k;
  view.x = (r.width - b.w * k) / 2 - b.x * k;
  view.y = (r.height - b.h * k) / 2 - b.y * k;
  applyView();
}
function zoomAt(f, cx, cy) {
  const k = Math.min(4, Math.max(0.05, view.k * f));
  view.x = cx - ((cx - view.x) * k) / view.k;
  view.y = cy - ((cy - view.y) * k) / view.k;
  view.k = k;
  applyView();
}

function setupPanZoom() {
  const svg = $("#diagram");
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  const pts = new Map();
  let start = null, moved = false;
  svg.addEventListener("pointerdown", (e) => {
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    start = { x: view.x, y: view.y, k: view.k, pts: new Map(pts) };
    moved = false;
  });
  svg.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId) || !start) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    const r = svg.getBoundingClientRect();
    if (pts.size === 1 && start.pts.size === 1) {
      const [sx, sy] = [...start.pts.values()][0];
      if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 4) {
        moved = true;
        svg.setPointerCapture?.(e.pointerId);
      }
      view.x = start.x + e.clientX - sx;
      view.y = start.y + e.clientY - sy;
      applyView();
    } else if (pts.size === 2 && start.pts.size === 2) {
      moved = true;
      const [a0, b0] = [...start.pts.values()], [a1, b1] = [...pts.values()];
      const d0 = Math.hypot(a0[0] - b0[0], a0[1] - b0[1]), d1 = Math.hypot(a1[0] - b1[0], a1[1] - b1[1]);
      const c0 = [(a0[0] + b0[0]) / 2 - r.left, (a0[1] + b0[1]) / 2 - r.top], c1 = [(a1[0] + b1[0]) / 2 - r.left, (a1[1] + b1[1]) / 2 - r.top];
      const k = Math.min(4, Math.max(0.05, start.k * (d1 / Math.max(1, d0))));
      view.k = k;
      view.x = c1[0] - ((c0[0] - start.x) * k) / start.k;
      view.y = c1[1] - ((c0[1] - start.y) * k) / start.k;
      applyView();
    }
  });
  const end = (e) => {
    pts.delete(e.pointerId);
    start = pts.size ? { x: view.x, y: view.y, k: view.k, pts: new Map(pts) } : null;
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  svg.addEventListener("click", (e) => {
    if (moved) return;
    const t = e.target.closest("[data-toggle], [data-id]");
    if (!t) return select(null);
    if (t.dataset.toggle) toggle(t.dataset.toggle, { select: true });
    else select(t.dataset.id);
  });
  svg.addEventListener("dblclick", (e) => {
    const t = e.target.closest("[data-id]");
    if (t) focusOn(t.dataset.id);
  });
  svg.addEventListener("keydown", (e) => {
    const t = e.target.closest?.("[data-toggle], [data-id]");
    if (t && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      if (t.dataset.toggle) toggle(t.dataset.toggle, { select: true });
      else select(t.dataset.id);
      return;
    }
    const r = svg.getBoundingClientRect();
    const step = 60;
    if (e.key === "+" || e.key === "=") zoomAt(1.25, r.width / 2, r.height / 2);
    else if (e.key === "-") zoomAt(0.8, r.width / 2, r.height / 2);
    else if (e.key === "0") fit();
    else if (e.key === "ArrowLeft") view.x += step;
    else if (e.key === "ArrowRight") view.x -= step;
    else if (e.key === "ArrowUp") view.y += step;
    else if (e.key === "ArrowDown") view.y -= step;
    else return;
    e.preventDefault();
    applyView();
  });
}

/** Opens or closes a group; the group stays where it was on the screen. */
function toggle(id, { select: sel = false, to = null } = {}) {
  const before = current.boxes.get(id);
  const isOpen = to ?? !open.has(id);
  if (isOpen) {
    // its ancestors open too
    for (let cur = id; cur != null; cur = idx.get(cur).parent) if (idx.get(cur).parent != null) open.add(cur);
  } else open.delete(id);
  if (sel) selected = id;
  render();
  const after = current.boxes.get(id);
  if (before && after) {
    view.x += (before.x - after.x) * view.k;
    view.y += (before.y - after.y) * view.k;
    applyView();
  }
}
/** Selects a block (or nothing): marks it and its signals, shows its details. No new layout. */
function select(id) {
  selected = id;
  markSelection();
  renderDetails();
  renderOutline();
  writeHash();
}
function markSelection() {
  for (const e of document.querySelectorAll("#world .selected")) e.classList.remove("selected");
  for (const e of document.querySelectorAll("#world .signal.hot")) e.classList.remove("hot");
  if (!selected) return;
  for (const e of document.querySelectorAll(`#world [data-id="${CSS.escape(selected)}"]`)) e.classList.add("selected");
  for (const e of document.querySelectorAll("#world .signal")) if (e.dataset.ends.split(" ").includes(selected)) e.classList.add("hot");
}
function focusOn(id) {
  for (let cur = idx.get(id).parent; cur != null; cur = idx.get(cur).parent) if (idx.get(cur).parent != null) open.add(cur);
  selected = id;
  render();
  const b = current.boxes.get(id);
  if (b) fit({ x: b.x - 4 * G, y: b.y - 4 * G, w: b.w + 8 * G, h: b.h + 8 * G });
}

/* ---------------------------------------------------------------- panel */

const repoLink = (ref) => {
  if (!ref) return null;
  const label = `${ref.file}:${ref.line}`;
  if (!model.source?.repo) return h("code", {}, label);
  return h("a", { href: `${model.source.repo}/blob/${model.source.rev || "main"}/${ref.file}#L${ref.line}`, target: "_blank", rel: "noopener" }, h("code", {}, label));
};
function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
}

function renderDetails() {
  const box = $("#details");
  if (!selected) {
    box.replaceChildren(h("p", { class: "muted" }, "Select a block to see what it is, its equation and where it is in the code. Open a group with its ", h("b", {}, "+"), "; double-click to zoom to it."));
    return;
  }
  const n = idx.get(selected).node, d = n.details || {};
  const kind = isGroup(n) ? KINDS.group : KINDS[n.kind] || [n.kind, ""];
  const path = [];
  for (let cur = idx.get(selected).parent; cur != null && idx.get(cur).parent != null; cur = idx.get(cur).parent) path.unshift(idx.get(cur).node.title);
  const rows = [
    h("p", { class: "eyebrow" }, kind[0]),
    h("h2", {}, n.title || n.label),
    path.length ? h("p", { class: "muted small" }, path.join(" › ")) : null,
    n.tf ? h("p", {}, h("code", { class: "tf" }, n.tf)) : null,
    d.text ? h("p", {}, d.text) : null,
    n.summary ? h("p", { class: "muted" }, n.summary) : null,
    d.eq && d.eq !== n.tf ? h("p", {}, h("code", { class: "eq" }, d.eq)) : null,
    d.expr ? h("p", { class: "muted small" }, "where ", h("code", {}, d.expr)) : null,
    d.guards?.length ? h("div", {}, h("h3", {}, "When"), h("ul", {}, d.guards.map((g) => h("li", {}, h("code", {}, g))))) : null,
    d.chance ? h("div", {}, h("h3", {}, "Random"), h("p", {}, d.chance.p ? ["probability ", h("code", {}, d.chance.p)] : "decided by a random draw", h("br"), h("code", { class: "muted small" }, d.chance.text))) : null,
    d.choice ? h("div", {}, h("h3", {}, "One of"), h("p", {}, h("code", {}, d.choice.values.join("  |  ")), h("br"), h("span", { class: "muted small" }, "chosen by "), h("code", { class: "small" }, d.choice.test))) : null,
    d.list?.length ? h("ul", {}, d.list.map((x) => h("li", {}, x))) : null,
    d.via ? h("p", { class: "muted small" }, "through ", h("code", {}, `${d.via}(…)`)) : null,
    d.ref ? h("p", {}, "Code: ", repoLink(d.ref)) : null,
    d.file ? h("p", {}, "File: ", h("code", {}, d.file), d.classes?.length ? ` · ${d.classes.join(", ")}` : "") : null,
    d.declared ? h("p", { class: "muted small" }, "Declared in the configuration (not found in the code).") : null,
    d.loop ? h("div", {}, h("h3", {}, d.loop.status === "loop" ? "In a closed loop" : d.loop.status === "feeds" ? "Feeds a loop" : "Open: in no loop"),
      d.loop.status === "open" ? h("p", {}, d.loop.why || "What changes it does not come back.") : h("p", { class: "small" }, h("code", {}, d.loop.text))) : null,
    h("div", { class: "row" },
      isGroup(n) ? h("button", { type: "button", class: "btn", onclick: () => toggle(n.id) }, open.has(n.id) ? "Close" : "Open") : null,
      h("button", { type: "button", class: "btn", onclick: () => focusOn(n.id) }, "Zoom to it")),
  ];
  // signals in and out
  // one line per block and signal name (several signals into a closed group are one line)
  const once = (list, end) => list.filter((s, i) => list.findIndex((t) => t[end] === s[end] && (t.signal.label || "") === (s.signal.label || "")) === i);
  const ins = once(current.signals.filter((s) => s.to === n.id), "from"), outs = once(current.signals.filter((s) => s.from === n.id), "to");
  if (ins.length || outs.length) {
    const name = (id) => idx.get(id).node.title || idx.get(id).node.label;
    rows.push(h("div", {}, h("h3", {}, "Signals"), h("ul", { class: "signals-list" },
      ins.map((s) => h("li", {}, "← ", h("button", { type: "button", class: "link", onclick: () => focusOn(s.from) }, name(s.from)), s.signal.label ? ` (${s.signal.label})` : "", s.signal.sign ? ` ${s.signal.sign}` : "")),
      outs.map((s) => h("li", {}, "→ ", h("button", { type: "button", class: "link", onclick: () => focusOn(s.to) }, name(s.to)), s.signal.label ? ` (${s.signal.label})` : "")))));
  }
  box.replaceChildren(...rows.filter(Boolean));
}

function renderOutline() {
  const q = ($("#search").value || "").trim().toLowerCase();
  const item = (n) => {
    const kids = (n.children || []).filter(isGroup);
    const match = !q || JSON.stringify([n.title, n.subtitle, n.summary]).toLowerCase().includes(q) || kids.some((k) => JSON.stringify(k).toLowerCase().includes(q));
    if (!match) return null;
    return h("li", {},
      h("span", { class: "row" },
        h("button", { type: "button", class: "mini", "aria-expanded": String(open.has(n.id)), "aria-label": `${open.has(n.id) ? "Close" : "Open"} ${n.title}`, onclick: () => toggle(n.id) }, open.has(n.id) ? "−" : "+"),
        h("button", { type: "button", class: `link${selected === n.id ? " current" : ""}`, onclick: () => focusOn(n.id) }, n.title),
        n.summary ? h("span", { class: "muted small" }, ` ${n.summary}`) : null),
      kids.length ? h("ul", {}, kids.map(item)) : null);
  };
  $("#outline").replaceChildren(h("ul", {}, (model.root.children || []).filter(isGroup).map(item)));
}

function renderLegend() {
  const items = ["sum", "P", "Isat", "Iz", "impulse", "random", "relay", "human", "fn"];
  const list = h("ul", { class: "legend" });
  for (const k of items) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 40 28");
    svg.setAttribute("width", "40");
    svg.setAttribute("height", "28");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("rk");
    const gb = el("g", { class: `block k-${k}` }, svg);
    if (k === "sum") el("circle", { cx: 20, cy: 14, r: 9, class: "shape" }, gb);
    else {
      el("rect", { x: 4, y: 1, width: 32, height: 26, rx: k === "human" ? 8 : 3, class: "shape" }, gb);
      if (k === "human") {
        el("circle", { cx: 20, cy: 9, r: 3.5, class: "icon" }, gb);
        el("path", { d: "M12 23C12 15 28 15 28 23", class: "icon" }, gb);
      } else {
        el("path", { d: "M11 4V24H31", class: "axes", transform: "translate(-3 0)" }, gb);
        el("path", { d: ICONS[k], class: "icon", transform: "translate(8 2)" }, gb);
      }
    }
    list.append(h("li", {}, svg, h("span", {}, h("b", {}, KINDS[k][0]), h("br"), h("span", { class: "muted small" }, KINDS[k][1]))));
  }
  const lines = h("ul", { class: "legend lines" },
    h("li", {}, lineSample("cont"), h("span", {}, h("b", {}, "Signal"), " (continuous)")),
    h("li", {}, lineSample("event"), h("span", {}, h("b", {}, "Events"), ": impulses, calls, answers")),
    h("li", {}, lineSample("declared"), h("span", {}, h("b", {}, "Declared"), " in the configuration")),
    h("li", {}, dotSample(), h("span", {}, h("b", {}, "Branch point"), ": one signal to several blocks")));
  $("#legend").replaceChildren(list, lines);
}
function lineSample(style) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 40 12");
  svg.setAttribute("width", "40");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("rk");
  const g = el("g", { class: `signal ${style}` }, svg);
  el("path", { d: "M2 6H32", class: "line" }, g);
  el("path", { d: "M38 6L30 2.5V9.5Z", class: "arrow" }, g);
  return svg;
}
function dotSample() {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 40 12");
  svg.setAttribute("width", "40");
  svg.setAttribute("height", "12");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("rk");
  el("path", { d: "M2 6H38M20 6V12", class: "line", style: "stroke: var(--ink-2); fill: none; stroke-width: 1.4" }, svg);
  el("circle", { cx: 20, cy: 6, r: 3, class: "branch" }, svg);
  return svg;
}

/* ---------------------------------------------------------------- start */

function start() {
  document.title = model.title;
  $("#title").textContent = model.title;
  if (model.description) $("#description").textContent = model.description;
  readHash();
  renderLegend();
  render();
  fit();
  setupPanZoom();
  $("#fit").onclick = () => fit();
  $("#zoomIn").onclick = () => {
    const r = $("#diagram").getBoundingClientRect();
    zoomAt(1.25, r.width / 2, r.height / 2);
  };
  $("#zoomOut").onclick = () => {
    const r = $("#diagram").getBoundingClientRect();
    zoomAt(0.8, r.width / 2, r.height / 2);
  };
  $("#openAll").onclick = () => {
    open = new Set(allGroups);
    render();
    fit();
  };
  $("#closeAll").onclick = () => {
    open = new Set(allGroups.filter((id) => idx.get(id).depth <= 1));
    render();
    fit();
  };
  $("#search").oninput = () => renderOutline();
  for (const t of document.querySelectorAll("[data-tab]")) {
    t.onclick = () => {
      for (const x of document.querySelectorAll("[data-tab]")) x.setAttribute("aria-selected", String(x === t));
      for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== t.dataset.tab;
    };
  }
  $("#panelToggle").onclick = () => document.body.classList.toggle("panel-closed");
  window.addEventListener("resize", () => applyView());
  document.documentElement.dataset.ready = "true";
}

start();
