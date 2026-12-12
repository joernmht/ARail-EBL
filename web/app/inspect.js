// Hover and click on everything: a tooltip for what is under the pointer and an info card for what
// was tapped, in the camera view and the flyover (the world's pick interface, core/pick.js).
import { COMPATIBILITY, consistOfHit, FONT, OVERLAY, projectedHull, PICK_TOLERANCE, rgba } from "../arail/index.js";
import { $, h, morph, mount, toast } from "./ui.js";
import { i18n, tr } from "./i18n.js";

/** A pointer that moves less than this (CSS px) between down and up taps rather than drags. */
const TAP_PX = 6;

export class Inspector {
  /** @param {object} app */
  constructor(app) {
    this.app = app;
    /** What is under the mouse: a pickable, or null. */
    this.hover = null;
    /** The open card: {key, hit} (the hit as it was when last found), or null. */
    this.open = null;
    /** The cross in the middle of the flyover shows where Enter points (after keys on the stage). */
    this.keyAim = false;
    /** Collapsible sections of the cards opened or closed: title → open. */
    this.folded = new Map();
    this._pending = null;
    this._tap = null;
    const stage = $("#stageWrap");
    this.tip = h("div", { class: "tooltip", id: "tooltip", "aria-hidden": "true", hidden: true });
    this.card = h("aside", { class: "info-card", id: "infoCard", "aria-labelledby": "infoCardTitle", hidden: true });
    this.live = h("p", { class: "visually-hidden", id: "infoLive", "aria-live": "polite" });
    stage.append(this.tip, this.card, this.live);
    // camera view: the pointer (the flyover routes its own, see flyover.js)
    const c = app.canvas, mine = (fn) => (e) => app.mode !== "flyover" && fn(e);
    c.addEventListener("pointermove", mine((e) => {
      if (e.pointerType === "mouse" && !e.buttons) this.hoverAt(this._pixel(e));
    }));
    c.addEventListener("pointerleave", () => this.clearHover());
    c.addEventListener("pointerdown", mine((e) => {
      this._tap = e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    }));
    c.addEventListener("pointerup", mine((e) => {
      const t = this._tap;
      this._tap = null;
      if (!t || t.id !== e.pointerId || Math.hypot(e.clientX - t.x, e.clientY - t.y) > TAP_PX) return;
      this.tapAt(this._pixel(e), { touch: e.pointerType !== "mouse" });
    }));
    c.addEventListener("pointercancel", () => (this._tap = null));
  }

  get world() {
    return this.app.world;
  }

  /** Taps open cards outside Build and Terminal (there they select and pick). */
  get clicks() {
    return !this.app.showing("build") && !this.app.showing("terminal");
  }

  /** The tooltip follows the mouse unless something is being placed or dragged. */
  get hovers() {
    const ed = this.app.editor;
    return !ed.placing && !ed.drag && !this.app.terminal?.stage;
  }

  _pixel(e) {
    const c = this.app.canvas, r = c.getBoundingClientRect();
    return [((e.clientX - r.left) * c.width) / r.width, ((e.clientY - r.top) * c.height) / r.height];
  }

  /** What is at a canvas pixel in the view of the last frame (null without a view). */
  pickAt(pixel, { touch = false } = {}) {
    const view = this.app.lastView;
    if (!view) return null;
    return this.world.pick(view, pixel, { tolerance: touch ? PICK_TOLERANCE.touch : PICK_TOLERANCE.mouse });
  }

  /* ---------------------------------------------------------------- tooltip */

  /** The mouse is at a canvas pixel: the tooltip is updated in the next frame. */
  hoverAt(pixel) {
    this._pending = pixel;
    this.keyAim = false; // the mouse takes over from the keyboard
  }

  clearHover() {
    this._pending = null;
    this.hover = null;
    this.tip.hidden = true;
    this.app.canvas.classList.remove("pointable");
  }

  /** Once per frame (after drawing): the tooltip for the last mouse position. */
  frame() {
    const pixel = this._pending;
    if (!pixel) return;
    this._pending = null;
    const hit = this.hovers ? this.pickAt(pixel) : null;
    this.hover = hit;
    this.app.canvas.classList.toggle("pointable", !!hit && this.clicks);
    // its card is open already: no tooltip over it
    if (!hit || hit.key === this.open?.key) {
      this.tip.hidden = true;
      return;
    }
    const card = this.world.card(hit);
    mount(this.tip,
      h("strong", {}, card.title),
      card.subtitle ? h("span", {}, card.subtitle) : null,
      card.status ? h("span", { class: `status ${card.tone || ""}` }, card.status) : null);
    // beside the pointer, inside the stage
    const c = this.app.canvas, r = c.getBoundingClientRect(), stage = $("#stageWrap").getBoundingClientRect();
    const x = r.left - stage.left + (pixel[0] * r.width) / c.width, y = r.top - stage.top + (pixel[1] * r.height) / c.height;
    this.tip.hidden = false;
    const w = this.tip.offsetWidth, ht = this.tip.offsetHeight;
    this.tip.style.left = `${Math.max(4, Math.min(stage.width - w - 4, x + 14))}px`;
    this.tip.style.top = `${y + 18 + ht > stage.height ? Math.max(4, y - ht - 10) : y + 18}px`;
  }

  /* ---------------------------------------------------------------- card */

  /** A tap at a canvas pixel: the card of what is there, or the card closes. */
  tapAt(pixel, { touch = false } = {}) {
    if (!this.clicks) return false;
    const hit = this.pickAt(pixel, { touch });
    if (hit) this.show(hit);
    else this.close();
    return !!hit;
  }

  /** Enter on the flyover: the card of what is at the cross in the middle. */
  inspectCentre() {
    const c = this.app.canvas;
    this.keyAim = true;
    const hit = this.pickAt([c.width / 2, c.height / 2], { touch: true });
    // the keyboard stays on the stage (the arrows go on moving the view); the card is announced
    if (hit) this.show(hit);
    else {
      this.close();
      this.announce(tr("Nothing at the cross. Move the view with the arrow keys."));
    }
    return !!hit;
  }

  /** Open the card of a pickable (and say what it is, for screen readers). */
  show(hit) {
    this.open = { key: hit.key, hit };
    // a train: its track ahead on the table while its card is open (rail/ahead.js)
    this.world.trackAhead = hit.kind === "train" ? { hit } : null;
    this.tip.hidden = true;
    const card = this.render();
    if (card) this.announce(`${tr(card.title)}${card.subtitle ? `, ${tr(card.subtitle)}` : ""}${card.status ? `. ${tr(card.status)}` : ""}`);
  }

  /** Close the card; returns true if one was open. */
  close() {
    if (!this.open) return false;
    const hadFocus = this.card.contains(document.activeElement);
    this.open = null;
    this.world.trackAhead = null;
    this.card.hidden = true;
    if (hadFocus) this.app.canvas.focus?.({ preventScroll: true });
    return true;
  }

  /** Another layout: nothing of the old one stays open. */
  reset() {
    this.close();
    this.clearHover();
  }

  announce(text) {
    this.live.textContent = "";
    // a new text, also when it is the same as before
    setTimeout(() => (this.live.textContent = text), 30);
  }

  /** The pickable of the open card now (people and vehicles move on), or its last known one. */
  current() {
    if (!this.open) return null;
    const now = this.world.findPickable(this.app.lastView, this.open.key);
    if (now) this.open.hit = now;
    return now;
  }

  /**
   * Refresh the card (every few hundred milliseconds); it closes when its object is gone from the
   * layout. An object only out of the picture (pure: only the real lab) keeps a card opened from
   * outside the stage (Overview), without its outline.
   */
  update() {
    if (!this.open) return;
    if (this.open.key.startsWith("object:") && !this.current() && !this.world.getObject(this.open.key.slice(7))?.geometry) return this.close();
    this.render();
  }

  /** Draw the card anew (buttons keep their focus). */
  render() {
    if (!this.open) return null;
    const hit = this.current() || this.open.hit;
    const card = this.world.card(hit);
    const gone = !this.open.key.startsWith("object:") && !this.world.findPickable(this.app.lastView, this.open.key);
    morph(this.card,
      h("div", { class: "info-head" },
        h("div", {},
          h("h2", { id: "infoCardTitle" }, card.title),
          card.subtitle ? h("p", { class: "info-sub" }, card.subtitle) : null),
        h("button", { class: "btn small", type: "button", id: "infoCardClose", "aria-label": "Close the info card", title: "Close (Esc)", onclick: () => this.close() }, "×")),
      card.status || gone ? h("p", { class: `info-status ${card.tone || ""}` }, gone ? `${card.status ? `${card.status} · ` : ""}out of view` : card.status) : null,
      card.rows.length ? h("dl", { class: "info-rows" }, card.rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])) : null,
      card.strip?.length ? consistStrip(card.strip) : null,
      card.sections.map((s) => this.section(s)),
      card.text ? h("p", { class: "info-text" }, card.text) : null,
      card.actions.length ? h("div", { class: "row" }, card.actions.map((a) => h("button", { class: "btn small", type: "button", onclick: () => this.act(a.id) }, a.label))) : null,
      this.calls(this.open.key),
    );
    this.card.hidden = false;
    return card;
  }

  /**
   * The card of a stop (a platform, a bus terminal): a button per track or bay that sends a train
   * or bus of the timetable there now, as its number key does (keys 1–9: the place of each of the
   * stop's areas in the layout, said beside its buttons). A track of the rail operations or of a rail line, a bay of the bus
   * lines, a closed track or one kept for a story's train takes none; they say why.
   */
  calls(key) {
    const w = this.world, obj = key.startsWith("object:") ? w.getObject(key.slice(7)) : null;
    if (!obj) return null;
    const areas = w.stopAreas();
    // each area of the stop (a bus stop on both sides of the street has two) with its own key
    const rows = areas.map((a, i) => ({ a, n: i + 1, docks: a.owner === obj ? w.services.forArea(a.id).filter((st) => !st.dock.managed) : [] }))
      .filter((r) => r.docks.length);
    if (!rows.length) return null;
    return h("div", { class: "info-section info-calls" },
      h("h3", {}, "Call"),
      rows.map(({ a, n, docks }) => h("div", { class: "row", "data-area": a.id },
        n <= 9 ? h("span", { class: "call-key" }, `Key ${n}`) : null,
        docks.map((st) => {
          const fx = w.disruptions.effectsFor(a, st.dock), closed = fx.closed || fx.reserved;
          return h("button", {
            class: "btn small", type: "button", disabled: !!st.vehicle || st.mode === "feed" || st.mode === "plan" || st.mode === "line" || closed,
            title: st.mode === "plan" ? "Its trains run to the timetable of the rail operations" : st.mode === "line" ? "Only the trains of its rail line stop at this track" : fx.reserved ? "This track is kept for a story's train" : closed ? "This track is closed" : st.vehicle ? "Taken" : null,
            onclick: () => { if (w.services.call(st.dock.id)) this.render(); },
          }, `${a.kind === "bus" ? "Bus" : "Train"} → ${st.dock.label}`);
        }))));
  }

  /**
   * A section of a card: its rows, lines and charts; a collapsible one (`collapsible`) folds, open
   * at first as it says (`open`) and then as it was left, also on the cards of other things.
   */
  section(s) {
    const content = [
      s.rows?.length ? h("dl", { class: "info-rows" }, s.rows.map(([k, v]) => [h("dt", {}, k), h("dd", {}, String(v))])) : null,
      s.lines?.length ? h("ul", {}, s.lines.map((l) => h("li", {}, l))) : null,
      (s.charts || []).map((c) => chart(c)),
    ];
    if (!s.collapsible) return h("div", { class: "info-section" }, h("h3", {}, s.title), content);
    const open = this.folded.has(s.title) ? this.folded.get(s.title) : s.open !== false;
    return h("details", {
      class: "info-section", open,
      ontoggle: (e) => this.folded.set(s.title, e.currentTarget.open),
    }, h("summary", {
      // kept at once: the card may be drawn anew before the toggle event comes, and would fold it back
      onclick: (e) => this.folded.set(s.title, !e.currentTarget.parentElement.open),
    }, h("h3", {}, s.title)), content);
  }

  /**
   * An action of a card: "follow" (the flyover's camera follows it), "compatibility" (the tracks
   * coloured by whether this train may run there, Settings → View → Colour the tracks by).
   */
  act(id) {
    const key = this.open?.key;
    if (!key) return;
    if (id === "compatibility") return this.showCompatibility(this.current() || this.open.hit);
    if (id !== "follow") return;
    if (key.startsWith("traveller:")) return this.app.followTraveller(key.slice("traveller:".length));
    const app = this.app;
    if (!app.flyover.active) app.flyover.enter();
    app.flyover.follow(() => {
      const p = this.world.findPickable(app.lastView, key);
      if (!p) return null;
      const o = p.outline;
      return [o.reduce((s, q) => s + q[0], 0) / o.length, o.reduce((s, q) => s + q[1], 0) / o.length];
    });
  }

  /** Colour the tracks by whether a train may run there. */
  showCompatibility(hit) {
    const world = this.world, consist = consistOfHit(world, hit);
    if (!consist) return;
    world.compatibilityTrain = { name: world.card(hit).title, consist };
    world.settings.trackSystems = COMPATIBILITY;
    this.app.panels.renderViewIfShown();
    toast(`The tracks show where ${world.compatibilityTrain.name} may run, and in red where not (Settings → View → Colour the tracks by).`, 6000);
  }

  /* ---------------------------------------------------------------- highlight */

  /**
   * Outline what the card is about (and the objects it relates to), and what the mouse points at;
   * with the keyboard in the flyover, the cross in the middle where Enter points.
   */
  drawOverlay(ctx, view) {
    this.frame();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.lineJoin = "round";
    if (this.hover && this.hover.key !== this.open?.key) outline(ctx, view, this.hover, rgba(OVERLAY.tracked, 0.9), 2);
    if (this.open) {
      const hit = this.current();
      if (hit) {
        outline(ctx, view, hit, OVERLAY.selection, 3);
        const card = this.world.card(hit);
        for (const id of card.related || []) {
          const p = this.world.findPickable(view, `object:${id}`);
          if (p) outline(ctx, view, p, rgba(OVERLAY.selection, 0.7), 2, [6, 4]);
        }
      }
    }
    ctx.restore();
    if (this.keyAim && this.clicks && this.app.flyover.active && document.activeElement === this.app.canvas) aimCross(ctx, view, "Enter: info");
  }
}

/**
 * The vehicles of a train in order as a strip: each one as long as it is, coloured by its kind
 * (locomotive, multiple unit, coach, wagon); isolated brakes marked; the coupling behind a vehicle
 * coloured by the force in it when the train starts (`pull`: low, mid, high: above what it may carry).
 */
function consistStrip(strip) {
  const total = strip.reduce((s, v) => s + v.length_m, 0) || 1;
  return h("ol", { class: "consist-strip", "aria-label": "Vehicles in order" }, strip.map((v) => h("li", {
    class: `kind-${v.kind}${v.isolated ? " isolated" : ""}${v.pull ? ` pull-${v.pull}` : ""}`, style: { flexGrow: String(v.length_m / total) },
    title: `${v.label}, ${Math.round(v.length_m)} m${v.isolated ? ", brakes isolated" : ""}${v.pull_kn != null ? `, coupling behind it ${v.pull_kn} kN when starting` : ""}`,
  }, h("span", {}, v.label), v.isolated ? h("span", { class: "visually-hidden" }, ", brakes isolated") : null)));
}

/** Size of a card's chart (SVG units) and its margins for the axes. */
const CHART = { w: 300, h: 128, left: 34, right: 10, top: 12, bottom: 18 };
const SVG_NS = "http://www.w3.org/2000/svg";

/** An SVG element: like `h`, with attributes as they are (texts are translated where they are made). */
function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, String(v));
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/**
 * The marks of a chart: a dashed line each, its label above the plot, to the left of the line near
 * the right edge; a label that would run into the one before goes one row down.
 */
function marks(list, X, top, ph, w) {
  const out = [];
  let lastEnd = -Infinity, row = 0;
  for (const m of [...list].sort((a, b) => a.x - b.x)) {
    const x = X(m.x), text = tr(m.label), width = text.length * 4.6 + 4;
    const right = x > w - 70;
    const start = right ? x - width : x + 2;
    row = start < lastEnd ? row + 1 : 0;
    lastEnd = start + width;
    out.push(
      svg("line", { class: "chart-mark", x1: x.toFixed(1), x2: x.toFixed(1), y1: top, y2: top + ph }),
      svg("text", { class: "chart-tick", x: (right ? x - 2 : x + 2).toFixed(1), y: (top - 3 + row * 10).toFixed(1), "text-anchor": right ? "end" : "start" }, text),
    );
  }
  return out;
}

/** A step of 1, 2 or 5 times a power of ten near `x`, for the ticks of an axis. */
function niceStep(x) {
  if (!(x > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(x)), f = x / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}

/**
 * A chart of a card's section (core/pick.js Chart): lines over a distance or a time, the limits
 * stepped, marks along the x axis (signals, magnets, where the layout ends), the train now as a dot;
 * the series named below it. The texts in it are translated here.
 */
function chart(c) {
  const { w, h: ht, left, right, top, bottom } = CHART, pw = w - left - right, ph = ht - top - bottom;
  const xmax = c.x.max > 0 ? c.x.max : 1, ymax = c.y.max > 0 ? c.y.max : 1;
  const X = (x) => left + (pw * Math.max(0, Math.min(xmax, x))) / xmax;
  const Y = (y) => top + ph - (ph * Math.max(0, Math.min(ymax, y))) / ymax;
  const ticks = (max, n) => {
    const step = niceStep(max / n), out = [];
    for (let v = 0; v <= max + 1e-9 && out.length < 12; v += step) out.push(v);
    return out;
  };
  const km = c.x.unit === "m" && xmax >= 2000;
  const xLabel = (v) => (c.x.unit === "m" ? (km ? `${i18n.number(v / 1000, { maximumFractionDigits: 1 })} km` : `${Math.round(v)} m`) : `${i18n.number(v, { maximumFractionDigits: 1 })} ${c.x.unit}`);
  const yt = ticks(ymax, 3);
  const pts = (points) => points.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" ");
  const tone = (t) => `chart-${t || "train"}`;
  const body = svg("svg", { class: "info-chart-plot", viewBox: `0 0 ${w} ${ht}`, role: "img", "aria-label": `${tr(c.label)} (${c.y.unit})` },
    yt.map((v) => [
      svg("line", { class: "chart-grid", x1: left, x2: w - right, y1: Y(v).toFixed(1), y2: Y(v).toFixed(1) }),
      svg("text", { class: "chart-tick", x: left - 4, y: (Y(v) + 3).toFixed(1), "text-anchor": "end" }, `${i18n.number(v, { maximumFractionDigits: 1 })}${v === yt[yt.length - 1] ? ` ${c.y.unit}` : ""}`),
    ]),
    ticks(xmax, 4).map((v) => svg("text", { class: "chart-tick", x: X(v).toFixed(1), y: ht - 5, "text-anchor": v === 0 ? "start" : "middle" }, xLabel(v))),
    marks(c.marks || [], X, top, ph, w),
    c.series.map((s) => svg("polyline", { class: `chart-line ${tone(s.tone)}`, points: pts(s.points) })),
    c.now ? svg("circle", { class: "chart-now", cx: X(c.now.x).toFixed(1), cy: Y(c.now.y).toFixed(1), r: 3.5 }) : null);
  return h("figure", { class: "info-chart" },
    h("figcaption", {}, c.label),
    body,
    h("ul", { class: "chart-legend" }, c.series.map((s) => h("li", {}, h("span", { class: `chart-swatch ${tone(s.tone)}`, "aria-hidden": "true" }), s.label))));
}

/** An outline in image px: the ground footprint of what lies flat, the hull of the projected box of what is tall. */
export function outline(ctx, view, p, colour, width, dash = []) {
  const flat = (p.z1 ?? 0) <= (p.z0 ?? 0);
  const pts = flat ? view.projectAll(p.outline.map((q) => [q[0], q[1], p.z0 ?? 0])) : projectedHull(view, p);
  if (!pts || pts.length < 2) return;
  const px = view.px || 1;
  ctx.setLineDash(dash.map((d) => d * px));
  for (const [c, w] of [["rgba(255,255,255,0.75)", width + 2.5], [colour, width]]) {
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
    ctx.closePath();
    ctx.strokeStyle = c;
    ctx.lineWidth = w * px;
    ctx.stroke();
  }
  ctx.setLineDash([]);
}

/** The cross in the middle of the flyover where Enter points, with a hint below it ("Enter: info"). */
export function aimCross(ctx, view, text) {
  const c = ctx.canvas, px = view.px || 1, x = c.width / 2, y = c.height / 2, r = 11 * px;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.lineCap = "round";
  for (const [colour, w] of [["rgba(255,255,255,0.9)", 5], [OVERLAY.selection, 2.5]]) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = w * px;
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - 4 * px, y);
    ctx.moveTo(x + 4 * px, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y - 4 * px);
    ctx.moveTo(x, y + 4 * px);
    ctx.lineTo(x, y + r);
    ctx.stroke();
  }
  ctx.font = `700 ${11 * px}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const w = ctx.measureText(text).width + 10 * px;
  ctx.fillStyle = OVERLAY.label;
  ctx.fillRect(x - w / 2, y + r + 5 * px, w, 17 * px);
  ctx.fillStyle = OVERLAY.labelText;
  ctx.fillText(text, x, y + r + 8 * px);
  ctx.restore();
}
