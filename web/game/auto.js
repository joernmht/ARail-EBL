// Route setting on trial, on the table: the game of arail/game/route-setting.js is a signaller's
// game, so its trains, signals and routes are drawn as the signaller's are (table.js). What this
// board adds is who a train belongs to and what the software knows of it: a ring under every train,
// Türkis and thin while the program sets its routes, orange and full once it is taken out of the
// program, red and pulsing while the train describer does not have it where it is (the panel then
// shows a number where no train is: the table shows the train). The six systems of the signal box
// are six lamps in front of the station building, in the colour of each system's condition; one
// that is down pulses. A click on a train or a lamp chooses it, as in the panel beside the table,
// where its moves are. Nothing is written on the table. Data, geometry and drawing on a View: no DOM.
import { CD, CD_LIGHT, OVERLAY, grey, polylineAt, rgba } from "../arail/index.js";
import { HIT_PX, RING } from "./control.js";
import { TableBoard } from "./table.js";

/** The colours of the board: a train of the program, one taken out of it, one the software has lost, what is chosen; a system that runs, is slow, is down, is switched off. */
const TONE = { program: CD_LIGHT.tuerkis, yours: CD_LIGHT.orange, lost: CD.rot, choice: OVERLAY.task, running: "#3ed37a", slow: CD_LIGHT.orange, down: CD.rot, off: grey(0.55) };
/** The lamps of the systems: where the first stands (layout mm, in front of the station building), how far apart they are, their radius (m at the layout's scale), and how near a click must be (CSS px). */
export const LAMPS = { at: [2630, 40], step_mm: 120, r_m: 3.2, hit_px: 22 };
/** The systems in the order of their lamps, from the timetable to the platform display (as the boxes of the panel). */
export const LAMP_ORDER = ["timetable", "describer", "route-setting", "interlocking", "dispatching", "passenger-information"];

/** The board of the route-setting game on the layout's world: the signaller's board, and on it whose each train is and how the systems are. */
export class AutoBoard extends TableBoard {
  static type = "auto-board";

  /** @param {import("../arail/index.js").World} world the world of the layout the table lies on */
  constructor(world) {
    super(world);
    this.config = { type: AutoBoard.type };
  }

  /**
   * Where a train is on the table: its middle while it runs or stands there, else null.
   * @param {string} id the train ("RB 33")
   * @returns {number[] | null} [x, y] layout mm
   */
  where(id) {
    const tr = this.game?.trains.find((x) => x.id === id);
    if (!tr || (tr.state !== "running" && tr.state !== "dwelling")) return null;
    const place = this.at.place(tr, this.m);
    if (!place?.on) return null;
    return polylineAt(place.line.points, Math.max(0, Math.min(place.line.total, place.head - (tr.length * this.at.k) / 2)), place.line.lengths).point;
  }

  /** Where a system's lamp stands, or null. */
  lamp(id) {
    const i = LAMP_ORDER.indexOf(id);
    return i < 0 ? null : [LAMPS.at[0] + i * LAMPS.step_mm, LAMPS.at[1]];
  }

  /**
   * The signaller's table, and on it a ring under each train (whose it is, whether the software has it) and the lamps of the systems.
   * @param {import("../arail/index.js").View} view
   */
  draw(view) {
    super.draw(view);
    const g = this.game;
    if (!g?.it) return;
    const beat = view.pulse ?? 1, lost = g.lost();
    for (const tr of g.trains) {
      const p = this.where(tr.id);
      if (!p || !view.inImage(p[0], p[1], 0, 200)) continue;
      const chosen = this.picked === `train-${tr.id}`, gone = lost.has(tr.id), mine = g.manual.has(tr.id);
      const colour = chosen ? TONE.choice : gone ? TONE.lost : mine ? TONE.yours : TONE.program, pulses = chosen || gone;
      const r = Math.max(view.m(RING.m), (RING.px * view.px) / Math.max(1e-6, view.pxPerMM(p[0], p[1], 0))) * (pulses ? 1 + 0.3 * beat : 1);
      const ring = Array.from({ length: 28 }, (_, i) => [p[0] + r * Math.cos((i * Math.PI) / 14), p[1] + r * 0.62 * Math.sin((i * Math.PI) / 14)]);
      view.polygon(ring, { fill: rgba(colour, chosen ? 0.5 : pulses ? 0.16 + 0.26 * beat : mine ? 0.34 : 0.08), stroke: rgba(colour, pulses || mine ? 1 : 0.7), width: pulses || mine ? 2.2 : 1.2, order: 7, emissive: true });
    }
    for (const id of LAMP_ORDER) {
      const p = this.lamp(id), s = g.it.system(id);
      if (!view.inImage(p[0], p[1], 0, 200)) continue;
      const off = id === "route-setting" && !g.auto, chosen = this.picked === `system-${id}`;
      // (a stale system's lamp is green: that is what makes it hard to see)
      const colour = chosen ? TONE.choice : s.condition === "down" ? TONE.down : s.condition === "slow" ? TONE.slow : off ? TONE.off : TONE.running, pulses = chosen || s.condition === "down";
      const r = view.m(LAMPS.r_m) * (pulses ? 1 + 0.25 * beat : 1);
      const disc = Array.from({ length: 20 }, (_, i) => [p[0] + r * Math.cos((i * Math.PI) / 10), p[1] + r * Math.sin((i * Math.PI) / 10)]);
      view.polygon(disc, { fill: rgba(colour, pulses ? 0.45 + 0.4 * beat : 0.8), stroke: rgba(colour, 1), width: 1.5, order: 8, emissive: true });
    }
  }

  /**
   * What of the board is at a pixel: a train or a system's lamp (`{item}`), else what the signaller's board has there.
   * @param {import("../arail/index.js").View} view the view of the frame drawn last
   * @param {number[]} pixel [u, v] canvas px
   * @param {number} [scale] how far a click may be away, as a factor (a finger: more)
   */
  hit(view, [u, v], scale = 1) {
    const g = this.game;
    if (!g) return null;
    // with a signal chosen, where its routes go comes first (a train may stand there)
    const first = this.offers.length ? super.hit(view, [u, v], scale) : null;
    if (first?.route) return first;
    let best = null;
    const near = (p, px, item) => {
      const q = p && view.project(p[0], p[1], 0), d = q ? Math.hypot(q[0] - u, q[1] - v) : Infinity;
      if (d <= px * view.px * scale && (!best || d < best.d)) best = { d, item };
    };
    for (const tr of g.trains) near(this.where(tr.id), HIT_PX.train, `train-${tr.id}`);
    if (g.it) for (const id of LAMP_ORDER) near(this.lamp(id), LAMPS.hit_px, `system-${id}`);
    return best ? { item: best.item } : first ?? super.hit(view, [u, v], scale);
  }

  /** Where an item of the game's picture is on the table: a train, a system's lamp, else as the signaller's board says. */
  placeOf(item) {
    const [kind, id] = String(item ?? "").split(/-(.*)/s);
    if (kind === "train") return this.where(id);
    if (kind === "system") return this.lamp(id);
    return super.placeOf(item);
  }

  /** The part of the layout the game needs in the picture: the station, with the lamps in front of its building. */
  bounds(part = "all") {
    const [x0, , x1, y1] = super.bounds(part);
    return [x0, part === "all" || part === "platforms" ? LAMPS.at[1] - 40 : 120, x1, y1];
  }
}
