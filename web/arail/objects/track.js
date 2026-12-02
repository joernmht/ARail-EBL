/**
 * Track: the centre line of a real track on the layout. Not drawn over the camera image (the
 * real track is there; a `virtual` track on a table module is) unless "Tracks" is switched on;
 * used to place trains reported by the control system as "track + offset". A virtual camera (flyover) draws the track itself:
 * ballast, sleepers and rails. A track is a section with its railway systems (traction power, train
 * control, signals, radio, gauge, line category, country; see rail/systems.js): View → Track
 * systems colours the tracks by one of them, over the camera image too. It has its line data for
 * the running dynamics of trains (rail/ahead.js): its length in the prototype, gradient, curve,
 * rails and the braking distance of the line; while a train's card is open, the track ahead of it
 * is drawn on the tracks it runs on. Where a real table has a bridge (a deck over another,
 * objects/tabletop.js) a track that comes in below it runs on under it (core/elevation.js,
 * `lineLift`); the flyover draws that stretch, which the table's photo cannot show.
 * @module arail/objects/track
 */
import { LayoutObject } from "../core/object.js";
import { resolvePoints } from "../core/anchors.js";
import { polylineAt, polylineLengths } from "../core/math.js";
import { OVERLAY, rgba } from "../core/colors.js";
import { SYSTEM_PARAMS, drawSystemBand, drawSystemChange, systemRows, worldSystemChanges } from "../rail/systems.js";
import { COMPATIBILITY, drawCompatibilityBand } from "../rail/compat.js";
import { LINE_PARAMS, drawTrackAhead, railCondition, trackLength } from "../rail/ahead.js";
import { RAIL_CONDITIONS } from "../rail/dynamics.js";

/** Prototype dimensions (m) and colours of the track drawn in the flyover. */
const BED = { width_m: 4.2, color: "#8d8880" };
const SLEEPER = { length_m: 2.6, width_m: 0.26, spacing_m: 0.65, color: "#aaa69d", bare: "#2f3a36" };
const RAIL = { gauge_m: 1.435, head_m: 0.072, color: "#5b5f64" };

/**
 * Ground order of a track's stretch under a table's bridge: after the deck below the bridge (objects/tabletop.js,
 * −109.4), before the table's photo (−90), which shows the bridge over it.
 */
const UNDER_ORDER = -105;

export class Track extends LayoutObject {
  static type = "track";
  /** On the table module, never on a street's bridge (core/elevation.js). */
  static elevation = "ground";
  static label = "Track";
  static category = "Infrastructure";
  static placement = "polyline";
  static description = "Centre line of a real track, for train positions from the control system (\"track + offset\").";
  static params = [
    { key: "name", label: "Name", type: "text", default: "" },
    { key: "track_id", label: "Track name in the control system", type: "text", default: "" },
    { key: "offset_start_mm", label: "Offset at the first point", type: "number", unit: "mm", step: 1, default: 0, help: "Position value the control system reports at the first point of the line." },
    { key: "virtual", label: "Virtual track", type: "boolean", default: false, help: "Not on the real layout (e.g. on a table module): drawn over the camera image too." },
    ...SYSTEM_PARAMS,
    { key: "min_brake_percentage", label: "Required brake percentage", type: "number", unit: "%", min: 0, max: 250, step: 1, help: "Mindestbremshundertstel: the brake percentage trains need here (from the line's braking table). Empty: not known." },
    ...LINE_PARAMS,
  ];

  /** A track of the layout is real; a `virtual` one (on a table module) is drawn over the camera image. */
  get real() {
    return !this.spec.virtual;
  }

  computeGeometry() {
    const pts = resolvePoints(this.world.map, this.spec.points);
    if (!pts || pts.length < 2) return null;
    const lengths = polylineLengths(pts);
    return { points: pts, lengths, total: lengths[lengths.length - 1] };
  }

  /** The card: its name in the control system and its length. */
  card() {
    const card = super.card();
    const g = this.geometry;
    card.rows.push(["Track in the control system", this.spec.track_id || "–"]);
    if (g) card.rows.push(["Length", `${Math.round(trackLength(this))} m${+this.spec.length_m > 0 ? " in the prototype" : ""} (${Math.round(g.total)} mm on the model)`]);
    card.rows.push(["Real", this.spec.virtual ? "no, virtual" : "yes, a track of the layout"]);
    const grade = Number(this.spec.gradient_permille) || 0, radius = Number(this.spec.curve_radius_m) || 0;
    if (grade) card.rows.push(["Gradient", `${grade > 0 ? "rising" : "falling"} ${Math.abs(grade)} ‰ towards its last point`]);
    if (radius > 0) card.rows.push(["Curve radius", `${Math.round(radius)} m`]);
    const rails = railCondition(this.world, this);
    if (rails !== "dry") card.rows.push(["Rails", RAIL_CONDITIONS[rails].label]);
    card.sections = [...(card.sections || []), { title: "Systems", lines: systemRows(this.spec).map(([k, v]) => `${k}: ${v}`) }];
    return card;
  }

  /** Layout point and direction at a control-system offset (mm). */
  at(offsetMM) {
    const g = this.geometry;
    return g ? polylineAt(g.points, offsetMM - (+this.spec.offset_start_mm || 0), g.lengths) : null;
  }

  footprint() {
    const g = this.geometry;
    if (!g) return null;
    return offsetLine(g.points, this.mm(1.5)).concat(offsetLine(g.points, -this.mm(1.5)).reverse());
  }

  /** People do not cross a track on their own, only on streets and footpaths over it (core/network.js). */
  walkBarrier() {
    return this.geometry?.points || null;
  }

  /** The heights it is drawn at where it passes under a table's bridge (core/elevation.js); null: the ground's. */
  liftIn(el) {
    return this.geometry ? el.lineLift(this.geometry.points) : null;
  }

  /** Its stretches under a table's bridge, as geometries of their own ({points, lengths, total}); cached with the heights. */
  _hidden(g) {
    const el = this.world.elevation, dives = el.dives(g.points);
    if (g.hidden?.of === dives) return g.hidden.parts;
    const parts = dives.map(([a, b]) => {
      const pts = [polylineAt(g.points, a, g.lengths).point];
      for (let i = 1; i < g.points.length - 1; i++) if (g.lengths[i] > a + 1e-6 && g.lengths[i] < b - 1e-6) pts.push(g.points[i]);
      pts.push(polylineAt(g.points, b, g.lengths).point);
      const lengths = polylineLengths(pts);
      return { points: pts, lengths, total: lengths[lengths.length - 1] };
    });
    g.hidden = { of: dives, parts };
    return parts;
  }

  draw(view) {
    const g = this.geometry;
    if (this.spec.virtual || !view.showsReal(g.points)) this._drawTrack(view, g);
    // under a table's bridge the photo shows the bridge: the track below it is drawn, before the photo (the bridge covers it)
    else if (view.virtual && view.lift) for (const part of this._hidden(g)) this._drawTrack(view, part, UNDER_ORDER, false);
    // View → Track systems: the track coloured by one of its systems, and where it changes
    const shown = this.world.settings.trackSystems;
    if (shown === COMPATIBILITY) drawCompatibilityBand(view, this, this.world.compatibilityTrain?.consist);
    else if (shown) {
      drawSystemBand(view, this, shown);
      for (const c of worldSystemChanges(this.world, shown)) if (c.a === this.id) drawSystemChange(view, c);
    }
    // the track ahead of the train whose card is open
    if (this.world.trackAhead) drawTrackAhead(view, this);
    if (!this.world.settings.showTracks) return;
    view.line(g.points, { stroke: rgba(OVERLAY.tracked, 0.85), width: 2, dash: [10, 6], order: 25 });
    const mid = polylineAt(g.points, g.total / 2, g.lengths).point;
    view.label([mid[0], mid[1], 0], this.spec.track_id || this.name, { size: 10, background: OVERLAY.label, order: 3 });
  }

  /** Sleepers as quads (layout mm), cached with the geometry. */
  _sleepers(g) {
    if (g.sleepers) return g.sleepers;
    const step = this.mm(SLEEPER.spacing_m), half = this.mm(SLEEPER.length_m) / 2, w = this.mm(SLEEPER.width_m) / 2;
    const out = [];
    for (let s = step / 2; s < g.total; s += step) {
      const { point: p, dir: u } = polylineAt(g.points, s, g.lengths);
      const n = [-u[1], u[0]];
      const q = (a, b) => [p[0] + u[0] * a + n[0] * b, p[1] + u[1] * a + n[1] * b];
      out.push([q(-w, -half), q(w, -half), q(w, half), q(-w, half)]);
    }
    g.sleepers = out;
    return out;
  }

  /** The real track, for a virtual camera: ballast bed, sleepers (when large enough on screen), rails. */
  _drawTrack(view, g, order = 4, bed = true) {
    // (a real table's track lies on the bare board: under its bridge no ballast either)
    if (bed) view.ribbon(g.points, view.m(BED.width_m), { fill: BED.color, order, snow: 1 });
    const mid = polylineAt(g.points, g.total / 2, g.lengths).point;
    const k = view.pxPerMM(mid[0], mid[1], 0);
    if (k * view.m(SLEEPER.spacing_m) >= 2.5 * view.px) {
      const quads = this._sleepers(g), lift = view.lift;
      view.ground(order + 1, (ctx) => {
        ctx.beginPath();
        // (at the heights the track is drawn at: the view's lift is another by the time this is drawn)
        view.withLift(lift, () => {
          for (const quad of quads) {
            const img = view.projectAll(quad);
            if (!img) continue;
            // no closePath(): fill() closes each sleeper itself (see fillPolygons in road.js)
            img.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
          }
        });
        ctx.fillStyle = view.dim(view.tone(bed ? SLEEPER.color : SLEEPER.bare));
        ctx.fill();
      });
    }
    // the rail heads as ribbons (right in perspective, also with the camera close to one end of
    // the track) and a hairline on them, so that they never vanish in the distance
    for (const side of [1, -1]) {
      const rail = offsetLine(g.points, (side * view.m(RAIL.gauge_m)) / 2);
      view.ribbon(rail, view.m(RAIL.head_m * 1.6), { fill: RAIL.color, order: order + 2 });
      view.line(rail, { stroke: RAIL.color, width: 0.8, order: order + 2 });
    }
  }
}

/** A polyline shifted sideways by `d` (mm, positive = to the left). */
function offsetLine(points, d) {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [p[0] - (dy / l) * d, p[1] + (dx / l) * d];
  });
}
