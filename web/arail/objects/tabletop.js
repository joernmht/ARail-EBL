/**
 * Table module: a rectangular base plate. Its top lies at its level (`level_mm`): the height above
 * the track level, the top of the real table (z = 0). Houses, streets and the rest are built on
 * table modules and stand at their level (core/elevation.js); streets climb from one level to
 * another on ramps, and between two raised modules they span what lies lower as a bridge (a street
 * over the tracks needs the clearance and its deck: 77 mm in H0). With a level at its far end
 * (`level_end_mm`) its top slopes evenly along its width, from its level at one end to that one at
 * the other: a ramp of the table (the ground there, and what stands on it, follows the slope). A
 * real table surveyed in 3D carries a **relief** (`relief`): the heights of its top on a grid, with
 * holes where there is no table; the ground follows it smoothly from grid point to grid point, and
 * in the flyover the table's photo lies on it (the module itself is then only drawn without a
 * photo). Where one deck of the table lies over another (a **bridge**: a track passes under a strip
 * of board that carries others), the relief has the heights of the deck below as a second sheet
 * (`relief.under`); a track that comes in under the bridge runs on that one (core/elevation.js). The
 * module's edges reach down 18 mm below its top, or to the module it stands on, so that it reads as
 * a piece of furniture.
 *
 * Two kinds:
 * - `extension`: a virtual table module beside the real table (or on it, raised). It is drawn in the
 *   camera view too (opaque enough to cover the floor beyond the real table) and in the flyover;
 *   virtual objects can be placed on it.
 * - `physical`: the outline of a real table in the lab. In the camera view the real table is
 *   in the image, so it is only drawn in the flyover (`view.virtual`). Without any physical
 *   table and without an orthophoto (which shows the real table, blank around it) the flyover
 *   draws a default one around the markers and objects ({@link defaultTableBounds}).
 * @module arail/objects/tabletop
 */
import { LayoutObject } from "../core/object.js";
import { resolvePoint, round1 } from "../core/anchors.js";
import { rectFootprint } from "../core/view.js";
import { orthoOf } from "../core/layout.js";
import { parseColor, rgba, shade } from "../core/colors.js";
import { pointInPolygon, toRad } from "../core/math.js";

/** Surfaces of table modules: colour of the top and of the edge. */
export const TABLE_SURFACES = {
  grey: { label: "light grey", top: "#dcdedc", edge: "#a2a7aa" },
  white: { label: "white", top: "#f6f6f4", edge: "#c2c5c7" },
  green: { label: "model grass", top: "#8aa86a", edge: "#77736a" },
  turquoise: { label: "turquoise (the lab's painted table)", top: "#68ac95", edge: "#12646c" },
};

/** Thickness of the base plate (mm): the visible front edge. */
export const TABLE_THICKNESS_MM = 18;

/**
 * Ground-layer orders: all edges first, then all tops (a top in front hides the edge of the module
 * behind it), level by level from the lowest (a raised module stands on what is lower). Real
 * tables lie below the orthophoto of the table (order -90, drawn by the flyover), virtual extensions
 * above it: a module placed over the photo hides it, as it would on the table. `step`: from one
 * level to the next; `levels`: as many levels as get orders of their own (the rest share the last).
 */
const ORDER = { physical: { edge: -110, top: -109.4, step: 1.2, levels: 9 }, extension: { edge: -88, top: -87.4, step: 1.2, levels: 5 } };

/** The levels of table modules to choose from (mm), by default: the track level and those of bridges over the tracks in H0. */
const LEVELS_MM = [0, 40, 80];

const NONE = Object.freeze([]);

/** The longest piece (mm) an edge of a relief is cut into: each piece's side is drawn with the photo round it. */
const EDGE_PIECE_MM = 50;

/** A relief's heights with its holes filled from their rims (each hole point takes the nearest table point's height). */
function filled(h, cols, rows) {
  const out = Float32Array.from(h);
  let front = [];
  for (let k = 0; k < out.length; k++) if (out[k] === out[k]) front.push(k);
  while (front.length) {
    const next = [];
    for (const k of front) {
      const i = k % cols, j = (k - i) / cols;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
        const n = b * cols + a;
        if (out[n] === out[n]) continue;
        out[n] = out[k];
        next.push(n);
      }
    }
    front = next;
  }
  return out;
}

/**
 * The edges of a relief (`relief.edges`: [{p: [x, y, top, below, …], style}] a deck's edge with the heights
 * above (on its left) and below; [{rim: true, p: [x, y, top, …]}] the table's rim, the table on its left; mm
 * from the module's front left corner; `style` "arcades": its side as arches, "bridge": open under the
 * deck's board, a track passes under it) as pieces of at most EDGE_PIECE_MM: `segs`; `bins`: the pieces in each
 * cell of the grid; `block`: the pieces of deck edges in each cell (the grid points across them do not count
 * there, Tabletop#reliefAt); `rims`: the pieces of the rim over each column of the grid (Tabletop#inOutline), null
 * without a rim.
 */
function edgesOf(edges, cell, cols, rows) {
  const segs = [], bins = new Map(), block = new Map();
  let rims = null;
  const put = (map, k, q) => {
    const list = map.get(k);
    if (!list) map.set(k, [q]);
    else list.push(q);
  };
  for (const edge of Array.isArray(edges) ? edges : []) {
    const rim = !!edge?.rim, n = rim ? 3 : 4, p = edge?.p;
    if (!Array.isArray(p) || p.length < 2 * n) continue;
    let s = 0;
    for (let k = n; k + n <= p.length; k += n) {
      const ax = +p[k - n], ay = +p[k - n + 1], bx = +p[k], by = +p[k + 1], len = Math.hypot(bx - ax, by - ay);
      if (!(len > 0)) continue;
      const parts = Math.max(1, Math.ceil(len / EDGE_PIECE_MM));
      for (let i = 0; i < parts; i++) {
        const t0 = i / parts, t1 = (i + 1) / parts, mix = (o, t) => +p[k - n + o] + (+p[k + o] - +p[k - n + o]) * t;
        const e = {
          ax: mix(0, t0), ay: mix(1, t0), bx: mix(0, t1), by: mix(1, t1), zt0: mix(2, t0), zt1: mix(2, t1), zb0: rim ? NaN : mix(3, t0), zb1: rim ? NaN : mix(3, t1),
          s0: s + len * t0, s1: s + len * t1, rim, arcades: edge.style === "arcades", bridge: !rim && edge.style === "bridge",
        };
        // (in every cell its box reaches into: a piece is 50 mm at most, and one missed where it only clips a cell's
        // corner would let the grid points across it count there)
        const q = segs.push(e) - 1;
        const ia = Math.max(0, Math.floor(Math.min(e.ax, e.bx) / cell)), ib = Math.min(cols - 2, Math.floor(Math.max(e.ax, e.bx) / cell));
        if (rim) {
          rims ||= Array.from({ length: cols - 1 }, () => []);
          for (let ci = ia; ci <= ib; ci++) rims[ci].push(q);
        }
        const ja = Math.max(0, Math.floor(Math.min(e.ay, e.by) / cell)), jb = Math.min(rows - 2, Math.floor(Math.max(e.ay, e.by) / cell));
        for (let cj = ja; cj <= jb; cj++) {
          for (let ci = ia; ci <= ib; ci++) {
            put(bins, cj * cols + ci, q);
            if (!rim) put(block, cj * cols + ci, q);
          }
        }
      }
      s += len;
    }
  }
  // (which cells have an edge of a deck in them, to ask without a look into the map)
  const cut = new Uint8Array(Math.max(0, cols * rows));
  for (const k of block.keys()) if (k >= 0 && k < cut.length) cut[k] = 1;
  return { segs, bins, block, cut, rims };
}

/**
 * The second sheet of a relief (`relief.under`: [{col, row, cols, rows, heights}], patches of the grid with the
 * heights of the deck UNDER the top one, in the relief's unit; null where there is none) as heights at the
 * relief's grid points (NaN elsewhere), or null without one.
 */
function underOf(under, cols, rows, unit) {
  let u = null;
  for (const patch of Array.isArray(under) ? under : []) {
    const c0 = Math.floor(+patch?.col), r0 = Math.floor(+patch?.row), pc = Math.floor(+patch?.cols), pr = Math.floor(+patch?.rows);
    if (!(c0 >= 0 && r0 >= 0 && pc >= 1 && pr >= 1) || !Array.isArray(patch.heights) || patch.heights.length < pc * pr) continue;
    u ||= new Float32Array(cols * rows).fill(NaN);
    for (let j = 0; j < pr && r0 + j < rows; j++) {
      for (let i = 0; i < pc && c0 + i < cols; i++) {
        const v = patch.heights[j * pc + i];
        if (v !== null && v !== undefined && Number.isFinite(+v)) u[(r0 + j) * cols + c0 + i] = +v * unit;
      }
    }
  }
  return u;
}

/**
 * Does the way p → n cross the piece a → b of an edge? p and n on different sides of its line, and the piece
 * reaching across the way (also where the way passes right through one of the piece's ends: the next piece of the
 * edge begins there).
 */
function crosses(px, py, nx, ny, ax, ay, bx, by) {
  const d1 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), d2 = (bx - ax) * (ny - ay) - (by - ay) * (nx - ax);
  if (d1 * d2 >= 0) return false;
  const d3 = (nx - px) * (ay - py) - (ny - py) * (ax - px), d4 = (nx - px) * (by - py) - (ny - py) * (bx - px);
  return d3 * d4 <= 0;
}

/**
 * The pieces a table's top is drawn in where no photo shows it ({@link Tabletop#topMesh}; mm): the largest one, the
 * smallest one a slope is cut into, the largest at an edge (cut along it there), how far a piece may leave the
 * top between its corners, the share of its sides at which that is looked at, how deep the tree goes, and how far
 * the rim's side reaches below the top. (`flat` is more than the half millimetre a survey's heights are rounded to:
 * a slope is a few large pieces, not thousands of small ones.)
 */
const TOP = { largest: 400, smallest: 15, edge: 48, flat: 0.6, inside: [0.25, 0.5, 0.75], depth: 24, rim: 60 };

/**
 * Close the gaps in a table's top ({@link Tabletop#topMesh}): where a whole rectangle's side runs along smaller
 * pieces, their corners on that side (which lie a little off the straight line between its own corners, up to
 * TOP.flat) become corners of its piece too.
 */
function seal(mesh) {
  const leaves = [], onX = new Map(), onY = new Map();
  const walk = (n) => (n.kids ? n.kids.forEach(walk) : leaves.push(n));
  walk(mesh);
  const put = (map, k, v, z) => {
    const list = map.get(k);
    if (list) list.push([v, z]);
    else map.set(k, [[v, z]]);
  };
  for (const n of leaves) for (const poly of [n.up, n.low]) for (const p of poly || []) {
    put(onX, p[0], p[1], p[2]);
    put(onY, p[1], p[0], p[2]);
  }
  for (const list of [...onX.values(), ...onY.values()]) list.sort((a, b) => a[0] - b[0]);
  /** The corners others have between a and b on the line `list` runs along (v: the coordinate along it), in the order a → b. */
  const between = (list, va, vb, za, zb) => {
    const lo = Math.min(va, vb), hi = Math.max(va, vb), out = [];
    let i = 0, j = list.length;
    while (i < j) {
      const m = (i + j) >> 1;
      if (list[m][0] <= lo) i = m + 1;
      else j = m;
    }
    for (; i < list.length && list[i][0] < hi; i++) {
      const [v, z] = list[i], line = za + ((zb - za) * (v - va)) / (vb - va), last = out[out.length - 1];
      // (two pieces' corners at one place: the one nearer to this side's own line)
      if (last && last[0] === v) {
        if (Math.abs(z - line) < Math.abs(last[1] - line)) last[1] = z;
      } else out.push([v, z]);
    }
    return vb < va ? out.reverse() : out;
  };
  for (const n of leaves) {
    if (n.walls || n.up?.length !== 4) continue;
    const poly = [];
    for (let k = 0; k < 4; k++) {
      const a = n.up[k], b = n.up[(k + 1) % 4];
      poly.push(a);
      if (a[0] === b[0]) for (const [v, z] of between(onX.get(a[0]), a[1], b[1], a[2], b[2])) poly.push([a[0], v, z]);
      else for (const [v, z] of between(onY.get(a[1]), a[0], b[0], a[2], b[2])) poly.push([v, a[1], z]);
    }
    n.up = poly;
  }
}

/**
 * The part of a segment a → b inside a rectangle: [t0, t1] along it, or null (Liang–Barsky).
 * @param {number[]} a @param {number[]} b
 */
export function segmentInRect(a, b, xa, ya, xb, yb) {
  let t0 = 0, t1 = 1;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - xa], [dx, xb - a[0]], [-dy, a[1] - ya], [dy, yb - a[1]]]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  return t1 > t0 ? [t0, t1] : null;
}

/**
 * The straight line that stands for an edge in a rectangle: from where its pieces ({@link Tabletop#reliefWalls})
 * come into the rectangle to where they leave it, the upper deck on its left. {p, q: its ends, dir, pieces,
 * main: the longest piece in it, facing: the edges that run the other way (another board, across a narrow
 * opening): they have a line of their own}
 */
function edgeChord(edges, xa, ya, xb, yb) {
  const all = [];
  for (const g of edges) {
    const t = segmentInRect(g.a, g.b, xa, ya, xb, yb);
    if (!t) continue;
    const p = [g.a[0] + (g.b[0] - g.a[0]) * t[0], g.a[1] + (g.b[1] - g.a[1]) * t[0]], q = [g.a[0] + (g.b[0] - g.a[0]) * t[1], g.a[1] + (g.b[1] - g.a[1]) * t[1]];
    all.push({ g, p, q, t, len: Math.hypot(q[0] - p[0], q[1] - p[1]) });
  }
  const main = all.reduce((m, x) => (x.len > m.len ? x : m), all[0]);
  const along = (g) => [g.b[0] - g.a[0], g.b[1] - g.a[1]], [mx, my] = along(main.g);
  const faces = ({ g }) => {
    const [dx, dy] = along(g);
    return dx * mx + dy * my < -0.5 * Math.hypot(dx, dy) * Math.hypot(mx, my);
  };
  const pieces = all.filter((x) => !faces(x));
  const dir = main.len > 1e-9 ? [(main.q[0] - main.p[0]) / main.len, (main.q[1] - main.p[1]) / main.len] : [1, 0];
  let p = main.p, q = main.q, lo = Infinity, hi = -Infinity;
  for (const x of pieces) {
    for (const e of [x.p, x.q]) {
      const s = e[0] * dir[0] + e[1] * dir[1];
      if (s < lo) [lo, p] = [s, e];
      if (s > hi) [hi, q] = [s, e];
    }
  }
  return { p, q, dir, pieces, main: main.g, facing: all.filter(faces).map((x) => x.g) };
}

/**
 * One side of a rectangle cut by an edge's chord ({@link edgeChord}; side 1: the upper deck, on the edge's left;
 * −1: the lower one), as a piece of that deck: [[x, y, z], …], or null. A corner well inside its side has the
 * top's height there (`zAt`); on the edge, and right beside it, the edge's own on that side.
 */
function edgeHalf(xa, ya, xb, yb, chord, side, zAt) {
  const { p, dir } = chord;
  const d = (x, y) => side * (dir[0] * (y - p[1]) - dir[1] * (x - p[0])); // > 0 on this side
  const onEdge = (x, y) => {
    let best = null;
    for (const c of chord.pieces) {
      const ax = c.g.a[0], ay = c.g.a[1], dx = c.g.b[0] - ax, dy = c.g.b[1] - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      const far = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (!best || far < best.far) best = { far, t, g: c.g };
    }
    const h = side > 0 ? best.g.zt : best.g.zb || best.g.zt; // (the rim has no deck below)
    return h[0] + (h[1] - h[0]) * best.t;
  };
  const rect = [[xa, ya], [xb, ya], [xb, yb], [xa, yb]], out = [];
  for (let i = 0; i < 4; i++) {
    const A = rect[i], B = rect[(i + 1) % 4], da = d(A[0], A[1]), db = d(B[0], B[1]);
    if (da >= 0) out.push([A[0], A[1], da < 3 ? onEdge(A[0], A[1]) : zAt(A[0], A[1])]);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db), x = A[0] + (B[0] - A[0]) * t, y = A[1] + (B[1] - A[1]) * t;
      out.push([x, y, onEdge(x, y)]);
    }
  }
  return out.length >= 3 ? out : null;
}

export class Tabletop extends LayoutObject {
  static type = "tabletop";
  /** Not in the way of what runs on the ground (the ground itself). */
  static solid = false;
  static label = "Table module";
  static category = "Table";
  static placement = "rect";
  /** Picked at its edges (or anywhere once selected): dragging over a table pans the flyover. */
  static background = true;
  static description = "A table module: a virtual extension beside the real table, or the outline of a real table (drawn only in the flyover).";
  static params = [
    { key: "name", label: "Name", type: "text", default: "" },
    {
      key: "kind", label: "Kind", type: "select", default: "extension",
      options: [["extension", "virtual extension"], ["physical", "real table (only drawn in the flyover)"]],
      help: "Extensions also cover the camera image.",
    },
    { key: "width_mm", label: "Width", type: "number", unit: "mm", min: 20, max: 20000, step: 5, default: 1000 },
    { key: "depth_mm", label: "Depth", type: "number", unit: "mm", min: 20, max: 20000, step: 5, default: 600 },
    { key: "rotation_deg", label: "Rotation", type: "number", unit: "°", min: -180, max: 180, step: 5, default: 0 },
    { key: "surface", label: "Surface", type: "select", default: "grey", options: Object.entries(TABLE_SURFACES).map(([k, v]) => [k, v.label]) },
    {
      key: "level_mm", label: "Level", type: "number", unit: "mm", min: -500, max: 500, step: 1, default: 0, presets: LEVELS_MM,
      help: "Height of the top above the track level (the top of the real table). Streets climb from one level to another at 8 % at most (6 % with tram tracks). A street over a railway needs 6.7 m: 77 mm in H0.",
    },
    {
      key: "level_end_mm", label: "Level at its far end", type: "number", unit: "mm", min: -500, max: 500, step: 1,
      help: "Empty: the top is flat at its level. Else the top slopes evenly along the module's width, from its level at one end (the left one before it is turned) to this one at the other: a ramp.",
    },
  ];

  /** It draws its heights itself (core/elevation.js). */
  static elevation = "none";

  computeGeometry() {
    const c = resolvePoint(this.world.map, this.spec.position);
    if (!c) return null;
    const w = Math.max(1, +this.spec.width_mm || 1000), d = Math.max(1, +this.spec.depth_mm || 600);
    const angle = toRad(+this.spec.rotation_deg || 0);
    return { center: c, width: w, depth: d, angle, footprint: rectFootprint(c, w, d, angle) };
  }

  /** The card: real table or virtual extension, its size and its level. */
  card() {
    const card = super.card();
    const g = this.geometry;
    card.rows.push(["Kind", this.physical ? "real table" : "virtual extension"]);
    if (g) card.rows.push(["Size", `${Math.round(g.width)} × ${Math.round(g.depth)} mm`]);
    const [level, end] = this.levels();
    const said = (l) => (l ? `${round1(Math.abs(l))} mm ${l > 0 ? "above" : "below"} the track level` : "the track level");
    // (each row a text of its own: the app translates them one by one)
    if (this.relief()) card.rows.push(["Level", "a relief from a 3D survey"], ["Lowest point", said(level)], ["Highest point", said(end)]);
    else if (level === end) card.rows.push(["Level", said(level)]);
    else {
      card.rows.push(["Level", said(level)], ["Level at its far end", said(end)]);
      if (g) card.rows.push(["Slope", `${round1((100 * Math.abs(end - level)) / g.width)} %`]);
    }
    return card;
  }

  /** Height of its top above the track level (mm): what stands on it stands there (core/elevation.js); at its first end when it slopes. */
  groundLevel() {
    return Number(this.spec.level_mm) || 0;
  }

  /** Change its parameters; a relief handed in is read anew ({@link relief}), also the same object changed in place. */
  set(patch) {
    if (patch && "relief" in patch) this._reliefSet = (this._reliefSet ?? 0) + 1;
    super.set(patch);
  }

  /**
   * Its relief, or null: `spec.relief` = {cell_mm, cols, rows, unit_mm, heights} with `heights` the
   * height of the top (in `unit_mm`, above the track level) at the grid points, row by row from the
   * module's front left corner (before it is turned), `cell_mm` apart; null where there is no table.
   * `spec.relief.edges` are its edges as lines ({@link edgesOf}): the edges of its decks and its rim.
   * `spec.relief.under` is the deck under a bridge ({@link underOf}).
   * @returns {{cell: number, cols: number, rows: number, h: Float32Array, fill: Float32Array, under: Float32Array | null, min: number, max: number, segs: object[], bins: Map<number, number[]>, block: Map<number, number[]>, rims: number[][] | null} | null}
   */
  relief() {
    // (kept until its relief is set again: heights or edges changed in place and handed to `set` are read anew,
    // not only a relief that is another object. Reading it anew takes some ms for a table of the lab's size, so
    // a change of anything else, its name or surface, keeps it)
    const r = this.spec.relief, kept = this._relief;
    if (kept && kept.of === r && kept.version === (this._reliefSet ?? 0)) return kept.grid;
    let grid = null;
    const cols = Math.floor(+r?.cols), rows = Math.floor(+r?.rows), cell = +r?.cell_mm;
    if (r && cols >= 2 && rows >= 2 && cell > 0 && Array.isArray(r.heights) && r.heights.length >= cols * rows) {
      const unit = +r.unit_mm > 0 ? +r.unit_mm : 1, h = new Float32Array(cols * rows);
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < h.length; i++) {
        const v = r.heights[i];
        h[i] = v === null || v === undefined || !Number.isFinite(+v) ? NaN : +v * unit;
        if (h[i] === h[i]) {
          if (h[i] < min) min = h[i];
          if (h[i] > max) max = h[i];
        }
      }
      if (min <= max) grid = { cell, cols, rows, h, min, max, fill: filled(h, cols, rows), under: underOf(r.under, cols, rows, unit), ...edgesOf(r.edges, cell, cols, rows) };
    }
    this._relief = { of: r, version: this._reliefSet ?? 0, grid };
    return grid;
  }

  /**
   * The height of its relief at a layout point (mm), or NaN: off its grid or in a hole of it (or without a relief).
   * Beside a deck's edge (`relief.edges`) only the grid points on the same side of the edge count: the height
   * steps at the edge's line, not somewhere in the grid's cell.
   */
  reliefAt(x, y) {
    const r = this.relief();
    return r ? this._gridAt(r, r.h, x, y) : NaN;
  }

  /**
   * As {@link Tabletop#reliefAt}, with the holes of the relief filled from their rims: the height the table's
   * photo lies at (the flyover), so that the table's rim is the photo's own outline, not the grid's.
   */
  surfaceAt(x, y) {
    const r = this.relief();
    return r ? this._gridAt(r, r.fill, x, y) : NaN;
  }

  /**
   * The height of the deck UNDER the top one at a layout point (mm), where the relief has one (under a bridge,
   * `relief.under`); NaN elsewhere. The top deck's edges do not part it: it passes below them.
   */
  underAt(x, y) {
    const r = this.relief();
    return r?.under ? this._gridAt(r, r.under, x, y, false) : NaN;
  }

  _gridAt(r, h, x, y, edges = true) {
    const g = this.geometry;
    if (!g) return NaN;
    // (asked for every point that is lifted, in every frame: the module's turn is worked out once for a geometry,
    // and only a cell an edge runs through looks its edges up)
    let f = r.frame;
    if (!f || f.of !== g) f = r.frame = { of: g, c: Math.cos(g.angle), s: Math.sin(g.angle) };
    const dx = x - g.center[0], dy = y - g.center[1], c = f.c, s = f.s;
    const pu = dx * c + dy * s + g.width / 2, pv = dy * c - dx * s + g.depth / 2, u = pu / r.cell, v = pv / r.cell;
    if (!(u >= 0 && v >= 0 && u <= r.cols - 1 && v <= r.rows - 1)) return NaN;
    const i = Math.min(r.cols - 2, Math.floor(u)), j = Math.min(r.rows - 2, Math.floor(v)), fu = u - i, fv = v - j, k = j * r.cols + i;
    const w00 = (1 - fu) * (1 - fv), w10 = fu * (1 - fv), w01 = (1 - fu) * fv, w11 = fu * fv;
    const list = edges && r.cut[k] ? r.block.get(k) : null;
    if (!list) {
      // (a grid point with no weight is not asked: the last point before a hole is still table)
      let z = 0;
      if (w00 > 0) z += h[k] * w00;
      if (w10 > 0) z += h[k + 1] * w10;
      if (w01 > 0) z += h[k + r.cols] * w01;
      if (w11 > 0) z += h[k + r.cols + 1] * w11;
      return z;
    }
    // a deck's edge runs through this cell: the grid points the straight way to which crosses it lie on the other deck
    let z = 0, w = 0;
    const node = (wt, di, dj) => {
      if (!(wt > 0)) return;
      const nu = (i + di) * r.cell, nv = (j + dj) * r.cell;
      for (const q of list) {
        const e = r.segs[q];
        if (crosses(pu, pv, nu, nv, e.ax, e.ay, e.bx, e.by)) return;
      }
      z += h[k + di + dj * r.cols] * wt;
      w += wt;
    };
    node(w00, 0, 0);
    node(w10, 1, 0);
    node(w01, 0, 1);
    node(w11, 1, 1);
    if (w > 0) return z / w;
    // every grid point lies across an edge: the nearest edge's own height on this side (above on its left)
    let best = null;
    for (const q of list) {
      const e = r.segs[q], ex = e.bx - e.ax, ey = e.by - e.ay, l2 = ex * ex + ey * ey || 1;
      const t = Math.max(0, Math.min(1, ((pu - e.ax) * ex + (pv - e.ay) * ey) / l2));
      const d = Math.hypot(pu - e.ax - t * ex, pv - e.ay - t * ey);
      if (!best || d < best.d) best = { d, t, e, left: ex * (pv - e.ay) - ey * (pu - e.ax) > 0 };
    }
    const e = best.e;
    return best.left ? e.zt0 + (e.zt1 - e.zt0) * best.t : e.zb0 + (e.zb1 - e.zb0) * best.t;
  }

  /**
   * The pieces of the relief's edges that reach into a rectangle of the layout, for the flyover (which draws the
   * table's photo up to them and their sides): [{a, b: [x, y] layout mm; zt: the heights of the top at a and b;
   * zb: the heights below, or null at the table's rim; s: the distances along the edge; arcades; bridge: open
   * under the deck's board; cliff: a deck's edge (not the rim)}], the upper deck or the table on the left of a → b.
   */
  reliefWalls(x0, y0, x1, y1) {
    const r = this.relief(), g = this.geometry;
    if (!r?.segs.length || !g) return NONE;
    if (this._walls?.g !== g || this._walls.r !== r) {
      const c = Math.cos(g.angle), s = Math.sin(g.angle);
      const at = (u, v) => [g.center[0] + (u - g.width / 2) * c - (v - g.depth / 2) * s, g.center[1] + (u - g.width / 2) * s + (v - g.depth / 2) * c];
      this._walls = {
        g, r, stamp: new Int32Array(r.segs.length), n: 0,
        list: r.segs.map((e) => ({ a: at(e.ax, e.ay), b: at(e.bx, e.by), zt: [e.zt0, e.zt1], zb: e.rim ? null : [e.zb0, e.zb1], s: [e.s0, e.s1], arcades: e.arcades, bridge: e.bridge, cliff: !e.rim })),
      };
    }
    const W = this._walls, c = Math.cos(g.angle), s = Math.sin(g.angle);
    let ua = Infinity, ub = -Infinity, va = Infinity, vb = -Infinity;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      const dx = x - g.center[0], dy = y - g.center[1], u = dx * c + dy * s + g.width / 2, v = dy * c - dx * s + g.depth / 2;
      ua = Math.min(ua, u);
      ub = Math.max(ub, u);
      va = Math.min(va, v);
      vb = Math.max(vb, v);
    }
    const i0 = Math.max(0, Math.floor(ua / r.cell)), i1 = Math.min(r.cols - 2, Math.floor(ub / r.cell)), j0 = Math.max(0, Math.floor(va / r.cell)), j1 = Math.min(r.rows - 2, Math.floor(vb / r.cell));
    if (i1 < i0 || j1 < j0) return NONE;
    let out = NONE;
    const mark = ++W.n;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const list = r.bins.get(j * r.cols + i);
        if (!list) continue;
        for (const q of list) {
          if (W.stamp[q] === mark) continue;
          W.stamp[q] = mark;
          if (out === NONE) out = [];
          out.push(W.list[q]);
        }
      }
    }
    return out;
  }

  /**
   * Is a layout point inside the outline its relief's rim draws (`relief.edges` with `rim`: the table on their
   * left)? The table's top is drawn up to that line where no photo shows it (the flyover); null without a rim.
   * The rim's piece nearest to the point along the module's depth decides (the point on its left: inside), so a
   * rim that is open somewhere (the table goes on there) counts as well; where no piece of the rim passes the
   * point at all, the relief's own grid does ({@link Tabletop#covers}).
   * @returns {boolean | null}
   */
  inOutline(x, y) {
    const r = this.relief(), g = this.geometry;
    if (!r?.rims || !g) return null;
    const dx = x - g.center[0], dy = y - g.center[1], c = Math.cos(g.angle), s = Math.sin(g.angle);
    const u = dx * c + dy * s + g.width / 2, v = dy * c - dx * s + g.depth / 2, i = Math.floor(u / r.cell);
    if (!(i >= 0 && i <= r.cols - 2)) return false;
    let best = Infinity, left = null;
    for (const q of r.rims[i]) {
      const e = r.segs[q];
      if (e.ax <= u === e.bx <= u) continue;
      const far = Math.abs(e.ay + ((u - e.ax) / (e.bx - e.ax)) * (e.by - e.ay) - v);
      if (far < best) {
        best = far;
        left = (e.bx - e.ax) * (v - e.ay) - (e.by - e.ay) * (u - e.ax) > 0;
      }
    }
    return left === null ? this.covers(x, y) : left;
  }

  /**
   * The one height of its relief's top (holes filled, {@link Tabletop#surfaceAt}) over a rectangle of the layout,
   * or NaN where the top is not level there (or the rectangle reaches off the grid). Asked by the flyover for a
   * piece of the top no edge runs through: a level piece needs no further look at its heights.
   */
  levelIn(x0, y0, x1, y1) {
    const r = this.relief(), g = this.geometry;
    if (!r || !g) return NaN;
    if (!r.vary) {
      // how many grid cells with corners of different heights lie before each grid point (rows and columns summed)
      const n = r.cols, v = (r.vary = new Int32Array(r.cols * r.rows));
      for (let j = 0; j + 1 < r.rows; j++) {
        let row = 0;
        for (let i = 0; i + 1 < n; i++) {
          const k = j * n + i, a = r.fill[k];
          if (Math.abs(r.fill[k + 1] - a) > 0.01 || Math.abs(r.fill[k + n] - a) > 0.01 || Math.abs(r.fill[k + n + 1] - a) > 0.01) row++;
          v[(j + 1) * n + i + 1] = v[j * n + i + 1] + row;
        }
      }
    }
    const c = Math.cos(g.angle), s = Math.sin(g.angle);
    let ua = Infinity, ub = -Infinity, va = Infinity, vb = -Infinity;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      const dx = x - g.center[0], dy = y - g.center[1], u = (dx * c + dy * s + g.width / 2) / r.cell, w = (dy * c - dx * s + g.depth / 2) / r.cell;
      ua = Math.min(ua, u);
      ub = Math.max(ub, u);
      va = Math.min(va, w);
      vb = Math.max(vb, w);
    }
    const i0 = Math.floor(ua), i1 = Math.ceil(ub), j0 = Math.floor(va), j1 = Math.ceil(vb), n = r.cols;
    if (!(i0 >= 0 && j0 >= 0 && i1 <= r.cols - 1 && j1 <= r.rows - 1 && i1 > i0 && j1 > j0)) return NaN;
    const varying = r.vary[j1 * n + i1] - r.vary[j0 * n + i1] - r.vary[j1 * n + i0] + r.vary[j0 * n + i0];
    return varying ? NaN : r.fill[j0 * n + i0];
  }

  /**
   * Its top as flat pieces, for a virtual camera that draws it where no photo shows it (the flyover's drawn
   * table, app/flyover.js `drawTableTop`), or null without a relief with a rim; cached. A tree of rectangles of
   * the layout (halved or quartered down to the pieces): a node is {x0, y0, x1, y1, z0, z1: its box, kids} or a
   * leaf {…, up, low, walls}: `up`, a piece of the top ([[x, y, z], …] layout mm, flat within TOP.flat mm); at a
   * deck's edge or the rim the rectangle is at most TOP.edge mm and cut along the edge: `up` the part on the
   * upper deck (inside the rim), `low` the part on the lower deck (none beyond the rim; at a narrow opening the board across it), `walls` the edge's
   * pieces as far as they lie in it (as {@link Tabletop#reliefWalls} gives them), their sides to be drawn after the two.
   * Where a large piece meets smaller ones along a side it has their corners on that side as well: no gap between them.
   * Where no edge runs, a rectangle is table when its middle lies inside the rim's outline.
   */
  topMesh() {
    const r = this.relief(), g = this.geometry;
    if (!r?.rims || !g) return null;
    if (this._top?.r === r && this._top.g === g) return this._top.mesh;
    const zAt = (x, y) => {
      const h = this.surfaceAt(x, y);
      return h === h ? h : 0;
    };
    const leaf = (x0, y0, x1, y1, up, low, walls) => {
      let z0 = Infinity, z1 = -Infinity;
      for (const poly of [up, low]) for (const p of poly || []) {
        z0 = Math.min(z0, p[2]);
        z1 = Math.max(z1, p[2]);
      }
      // (an edge's side reaches down to the deck below, the rim's a hand's width below the top)
      for (const w of walls || []) {
        z1 = Math.max(z1, w.zt[0], w.zt[1]);
        z0 = Math.min(z0, w.zb ? Math.min(w.zb[0], w.zb[1]) : Math.min(w.zt[0], w.zt[1], 0) - TOP.rim);
      }
      return z0 <= z1 ? { x0, y0, x1, y1, z0, z1, up, low, walls } : null;
    };
    const build = (x0, y0, x1, y1, depth) => {
      const w = x1 - x0, h = y1 - y0, size = Math.max(w, h);
      const split = () => {
        const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
        const parts = w > 2 * h ? [[x0, y0, xm, y1], [xm, y0, x1, y1]] : h > 2 * w ? [[x0, y0, x1, ym], [x0, ym, x1, y1]]
          : [[x0, y0, xm, ym], [xm, y0, x1, ym], [x0, ym, xm, y1], [xm, ym, x1, y1]];
        const kids = parts.map((c) => build(c[0], c[1], c[2], c[3], depth + 1)).filter(Boolean);
        if (!kids.length) return null;
        return { x0, y0, x1, y1, z0: Math.min(...kids.map((k) => k.z0)), z1: Math.max(...kids.map((k) => k.z1)), kids };
      };
      if (size > TOP.largest) return split();
      const segs = this.reliefWalls(x0, y0, x1, y1), edges = segs.filter((e) => segmentInRect(e.a, e.b, x0, y0, x1, y1));
      if (edges.length) {
        if (size > TOP.edge && depth < TOP.depth) return split();
        const chord = edgeChord(edges, x0, y0, x1, y1), across = chord.facing.length ? edgeChord(chord.facing, x0, y0, x1, y1) : null;
        // (each edge's piece as far as it lies in this rectangle: its side is drawn with the rectangle's pieces of the top)
        const mix = (v, t) => v[0] + (v[1] - v[0]) * t;
        const walls = [...chord.pieces, ...(across?.pieces || [])].map(({ g: e, p, q, t }) => ({ ...e, a: p, b: q, zt: [mix(e.zt, t[0]), mix(e.zt, t[1])], zb: e.zb && [mix(e.zb, t[0]), mix(e.zb, t[1])], s: [mix(e.s, t[0]), mix(e.s, t[1])] }));
        // (a deck's edge at an opening in the table is the rim there as well: no lower deck beyond it)
        const opening = edges.some((e) => e.cliff) && edges.some((e) => !e.cliff), half = (line, side) => edgeHalf(x0, y0, x1, y1, line, side, zAt);
        let low = chord.main.cliff ? half(chord, -1) : null;
        if (low && opening && !this.inOutline(...[0, 1].map((k) => low.reduce((sum, q) => sum + q[k], 0) / low.length))) low = null;
        if (!low && across) low = half(across, 1); // (the board across a narrow opening)
        return leaf(x0, y0, x1, y1, half(chord, 1), low, walls);
      }
      if (!this.inOutline((x0 + x1) / 2, (y0 + y1) / 2)) return null;
      const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [x, y, zAt(x, y)]);
      const level = this.levelIn(x0, y0, x1, y1);
      if (level !== level && size > TOP.smallest && depth < TOP.depth) {
        // flat between its corners? (a slope's bend, a step the relief has no edge for)
        for (const fu of TOP.inside) {
          for (const fv of TOP.inside) {
            const flat = (corners[0][2] * (1 - fu) + corners[1][2] * fu) * (1 - fv) + (corners[3][2] * (1 - fu) + corners[2][2] * fu) * fv;
            if (Math.abs(zAt(x0 + fu * w, y0 + fv * h) - flat) > TOP.flat) return split();
          }
        }
      }
      return leaf(x0, y0, x1, y1, corners, null, null);
    };
    const xs = g.footprint.map((p) => p[0]), ys = g.footprint.map((p) => p[1]);
    const mesh = build(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 0);
    if (mesh) seal(mesh);
    this._top = { r, g, mesh };
    return mesh;
  }

  /** Is there table at a layout point of its footprint? Not in a hole of its relief. */
  covers(x, y) {
    if (!this.relief()) return true;
    const h = this.reliefAt(x, y);
    return h === h;
  }

  /** The heights of its top at its two ends along its width (mm): its level and the one at its far end; the same twice when it is flat. With a relief: its lowest and its highest point. */
  levels() {
    const r = this.relief();
    if (r) return [r.min, r.max];
    const a = this.groundLevel(), e = this.spec.level_end_mm;
    const b = e === undefined || e === null || e === "" || !Number.isFinite(Number(e)) ? a : Number(e);
    return [a, b];
  }

  /** Height of its top at a layout point (mm): its level, or on its slope (beyond its ends as at them). */
  levelAt(x, y) {
    if (this.relief()) {
      const h = this.reliefAt(x, y);
      return h === h ? h : this.groundLevel();
    }
    const [a, b] = this.levels(), g = this.geometry;
    if (a === b || !g) return a;
    const t = ((x - g.center[0]) * Math.cos(g.angle) + (y - g.center[1]) * Math.sin(g.angle)) / g.width + 0.5;
    return a + (b - a) * Math.max(0, Math.min(1, t));
  }

  footprint() {
    return this.geometry?.footprint || null;
  }

  anchorPoint() {
    return this.geometry?.center || null;
  }

  /** The corner that snaps to the grid when the module is dragged (its edges stay on grid lines). */
  snapPoint() {
    return this.geometry?.footprint[0] || null;
  }

  /** Where a copy goes (editor: Duplicate): right next to this module, so that modules line up. */
  duplicateOffset() {
    const g = this.geometry;
    return g ? [g.width * Math.cos(g.angle), g.width * Math.sin(g.angle)] : [0, 0];
  }

  get physical() {
    return this.spec.kind === "physical";
  }

  /** The outline of a real table is real; a virtual extension is not. */
  get real() {
    return this.physical;
  }

  /**
   * The height the module's side from a to b reaches down to: the highest module beside or under it
   * that is lower there (the side stands on that), else the plate's thickness below the track level
   * or its top, whichever is lower. What counts is each module's height at that spot, not its highest
   * point: a relief or a slope can be far below a flat module lying on it there.
   * @param {number[]} a
   * @param {number[]} b
   * @returns {number} mm above the track level
   */
  sideBase(a, b) {
    const el = this.world.elevation.sync(), out = this.mm(0.1);
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const here = this.levelAt(mx, my);
    let z = -Infinity;
    for (const side of [1, -1]) {
      const x = mx + (side * dy * out) / l, y = my - (side * dx * out) / l;
      for (const m of el.modules) {
        if (m.obj === this || !pointInPolygon([x, y], m.fp)) continue;
        const h = m.z ? m.z(x, y) : m.level;
        if (h < here - 1e-6) z = Math.max(z, h);
      }
    }
    return z > -Infinity ? z : Math.min(here, 0) - TABLE_THICKNESS_MM;
  }

  draw(view) {
    if (this.physical && !view.virtual) return; // the real table is in the camera image
    if (this.relief()) return this._drawRelief(view);
    const g = this.geometry, [l0, l1] = this.levels(), el = this.world.elevation.sync();
    const top = Math.max(l0, l1), level = l0 === l1 ? l0 : (x, y) => this.levelAt(x, y);
    // the levels of the modules from the lowest (the highest point of each): the order this one is drawn in
    const levels = [...new Set(el.modules.map((m) => m.level))].sort((a, b) => a - b);
    const base = (a, b) => this.sideBase(a, b);
    // (the sides of a sloping module in pieces: each reaches down to what lies beside it there)
    const footprint = l0 === l1 ? g.footprint : g.footprint.flatMap((a, i) => {
      const b = g.footprint[(i + 1) % g.footprint.length];
      return Array.from({ length: SLOPE_PIECES }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / SLOPE_PIECES, a[1] + ((b[1] - a[1]) * k) / SLOPE_PIECES]);
    });
    drawTable(view, footprint, {
      surface: this.spec.surface, alpha: view.virtual ? 1 : 0.94, kind: this.physical ? "physical" : "extension", level, base, rank: levels.indexOf(top),
    });
  }

  /**
   * A module with a relief: under the table's photo (the flyover's orthophoto, which lies on the
   * relief) only the deck under its bridges (the photo shows the bridge, not what lies below it);
   * without a photo the flyover draws its top up to its rim's line (`view.tops`, app/flyover.js); a relief without
   * a rim, or another virtual camera: its top as plates of RELIEF_PLATE_MM, each corner at its height.
   */
  _drawRelief(view) {
    this._drawUnder(view);
    if (view.groundPhoto || view.tops?.has(this)) return;
    const r = this.relief(), g = this.geometry, O = ORDER[this.physical ? "physical" : "extension"];
    const s = TABLE_SURFACES[this.spec.surface] || TABLE_SURFACES.grey, n = Math.max(1, Math.round(RELIEF_PLATE_MM / r.cell));
    const c = Math.cos(g.angle), sn = Math.sin(g.angle);
    const at = (i, j) => {
      const u = i * r.cell - g.width / 2, v = j * r.cell - g.depth / 2;
      return [g.center[0] + u * c - v * sn, g.center[1] + u * sn + v * c];
    };
    view.withLift((x, y) => this.levelAt(x, y), () => {
      for (let j = 0; j + 1 < r.rows; j += n) {
        for (let i = 0; i + 1 < r.cols; i += n) {
          const i1 = Math.min(r.cols - 1, i + n), j1 = Math.min(r.rows - 1, j + n);
          const corners = [[i, j], [i1, j], [i1, j1], [i, j1]];
          if (corners.some(([a, b]) => r.h[b * r.cols + a] !== r.h[b * r.cols + a])) continue; // a hole
          view.polygon(corners.map(([a, b]) => at(a, b)), { z: 0, fill: s.top, order: O.top, snow: 1 });
        }
      }
    });
  }

  /**
   * The bridges of its relief (where the top deck lies over the deck of `relief.under`), cached: `plates`, the
   * deck below in grid cells ({pts: its corners [x, y, z] layout mm, walls: where it ends under the top deck, each
   * a face up to that deck}); `loops`, the outline of the top deck over it ([[x, y, z], …] closed, at the deck's
   * height), for what passes under the bridge to be hidden behind it.
   * @returns {{plates: object[], loops: number[][][]}}
   */
  bridges() {
    const r = this.relief(), g = this.geometry;
    if (!r?.under || !g) return NO_BRIDGES;
    if (this._bridges?.r === r && this._bridges.g === g) return this._bridges;
    const c = Math.cos(g.angle), sn = Math.sin(g.angle), u = r.under;
    const at = (i, j) => {
      const a = i * r.cell - g.width / 2, b = j * r.cell - g.depth / 2;
      return [g.center[0] + a * c - b * sn, g.center[1] + a * sn + b * c];
    };
    const plates = [], on = new Map(), key = (i, j) => j * r.cols + i;
    for (let j = 0; j + 1 < r.rows; j++) {
      for (let i = 0; i + 1 < r.cols; i++) {
        const corners = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], z = corners.map(([a, b]) => u[b * r.cols + a]);
        if (z.some((v) => v !== v)) continue;
        // (a cell all in the open is none: the photo shows that; one the bridge's edge runs through is, the photo's
        // lower deck covers its part in the open)
        const places = [[i + 0.5, j + 0.5], ...corners].map(([a, b]) => at(a, b));
        const tops = places.map(([x, y], k) => this.reliefAt(x, y)).filter((t, k) => t - (k ? z[k - 1] : (z[0] + z[1] + z[2] + z[3]) / 4) >= UNDER_CLEAR_MM);
        if (!tops.length) continue;
        on.set(key(i, j), Math.max(...tops)); // (the deck's height over this cell: the highest, a place right on its edge's line is neither deck)
        plates.push({ i, j, pts: corners.map(([a, b], k) => [...at(a, b), z[k]]), walls: [] });
      }
    }
    // where the deck below ends under the top one (no cell beside it, and the table's top beyond lies above it): a wall up to that
    for (const p of plates) {
      const sides = [[p.pts[0], p.pts[1], p.i, p.j - 1], [p.pts[1], p.pts[2], p.i + 1, p.j], [p.pts[2], p.pts[3], p.i, p.j + 1], [p.pts[3], p.pts[0], p.i - 1, p.j]];
      for (const [a, b, ni, nj] of sides) {
        if (on.has(key(ni, nj))) continue;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, cx = (p.pts[0][0] + p.pts[2][0]) / 2, cy = (p.pts[0][1] + p.pts[2][1]) / 2;
        const l = Math.hypot(mx - cx, my - cy) || 1, top = this.reliefAt(mx + ((mx - cx) / l) * 0.2 * r.cell, my + ((my - cy) / l) * 0.2 * r.cell);
        if (top - (a[2] + b[2]) / 2 >= UNDER_CLEAR_MM) p.walls.push([a, b, [b[0], b[1], top], [a[0], a[1], top]]);
      }
    }
    // the top deck's outline over them: the cells' outer sides, chained (the cells on their left), each grid point at the deck's height
    const node = (i, j) => {
      let z = -Infinity;
      for (const [a, b] of [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]]) if (on.has(key(a, b)) && a >= 0 && b >= 0) z = Math.max(z, on.get(key(a, b)));
      return [...at(i, j), z];
    };
    const next = new Map();
    for (const p of plates) {
      const { i, j } = p, sides = [[i, j, i + 1, j, i, j - 1], [i + 1, j, i + 1, j + 1, i + 1, j], [i + 1, j + 1, i, j + 1, i, j + 1], [i, j + 1, i, j, i - 1, j]];
      for (const [a0, b0, a1, b1, ni, nj] of sides) {
        if (ni >= 0 && nj >= 0 && on.has(key(ni, nj))) continue;
        const k = `${a0},${b0}`;
        if (!next.has(k)) next.set(k, []);
        next.get(k).push([a1, b1]);
      }
    }
    const loops = [];
    for (const [start, list] of next) {
      while (list.length) {
        const loop = [], [i0, j0] = start.split(",").map(Number);
        let i = i0, j = j0;
        for (let guard = 0; guard < 100000; guard++) {
          const out = next.get(`${i},${j}`);
          if (!out?.length) break;
          loop.push(node(i, j));
          [i, j] = out.pop();
          if (i === i0 && j === j0) break;
        }
        if (loop.length >= 3) loops.push(loop);
      }
    }
    this._bridges = { r, g, plates, loops };
    return this._bridges;
  }

  /**
   * The deck under the bridges (`relief.under`), where the top deck lies over it: plates at its heights, and
   * walls where it ends inside the table (the board the bridge rests on there). In the ground layer before the
   * table's photo: the photo's bridge covers them, seen from the side they show under its board.
   */
  _drawUnder(view) {
    if (!view.virtual) return;
    const O = ORDER[this.physical ? "physical" : "extension"];
    const fill = (pts, rgb, order) => view.ground(order, (ctx) => {
      const img = projectFace(view, pts);
      if (!img) return;
      ctx.beginPath();
      img.forEach((q, k) => (k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = view.dim(typeof rgb === "string" ? rgb : rgba(rgb));
      ctx.lineWidth = 0.75 * (view.px || 1);
      ctx.fill();
      ctx.stroke();
    });
    // (where the flyover draws the top itself, in the module's colour: the deck under the bridge in that colour, in the bridge's shade)
    const top = view.tops?.has(this) ? shade((TABLE_SURFACES[this.spec.surface] || TABLE_SURFACES.grey).top, UNDER.shade) : UNDER.top;
    view.withLift(null, () => {
      for (const p of this.bridges().plates) {
        fill(p.pts, top, O.top + 0.01);
        for (const w of p.walls) fill(w, UNDER.wall, O.top + 0.02);
      }
    });
  }
}

/** The deck under a bridge and the walls it ends at inside the table (in the bridge's shade), RGB. */
const UNDER = { top: [84, 150, 132], wall: [11, 72, 80], shade: 0.86 };

/** A deck this far (mm) above the deck of `relief.under` is a bridge over it. */
const UNDER_CLEAR_MM = 20;

const NO_BRIDGES = Object.freeze({ plates: Object.freeze([]), loops: Object.freeze([]) });

/** The pieces each side of a sloping module is drawn in. */
const SLOPE_PIECES = 8;

/** The size (mm) of the plates a relief is drawn in where no photo shows the table. */
const RELIEF_PLATE_MM = 200;

/**
 * Draw a table: its top as a plate at its level and the edges that face the camera down to the
 * plate's thickness below it, or to `base` (the module beside an edge, when that is lower).
 * Everything goes into the ground layer, edges before tops, lower levels first (`rank`). Heights
 * are drawn as given (no lift).
 * @param {import("../core/view.js").View} view
 * @param {number[][]} footprint corners of the top (layout mm)
 * @param {{surface?: string, alpha?: number, thickness?: number, kind?: "physical" | "extension", level?: number | ((x: number, y: number) => number),
 *   base?: ((a: number[], b: number[]) => number) | null, rank?: number}} [options] level: height of the top (mm), or of each point of a sloping top;
 *   base: the height an edge from a to b reaches down to; rank: the place of the level among the levels of the layout (0 = the lowest)
 */
export function drawTable(view, footprint, { surface = "grey", alpha = 1, thickness = TABLE_THICKNESS_MM, kind = "physical", level = 0, base = null, rank = 0 } = {}) {
  const O = ORDER[kind] || ORDER.physical, up = O.step * Math.max(0, Math.min(O.levels - 1, rank));
  const s = TABLE_SURFACES[surface] || TABLE_SURFACES.grey;
  const n = footprint.length;
  const ccw = signedArea(footprint) > 0 ? 1 : -1;
  const edge = parseColor(s.edge);
  const zAt = typeof level === "function" ? level : () => level;
  view.withLift(null, () => {
    for (let i = 0; i < n; i++) {
      const a = footprint[i], b = footprint[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      if (!(l > 0)) continue;
      const za = zAt(a[0], a[1]), zb = zAt(b[0], b[1]);
      const z0 = base ? base(a, b) : Math.min(za, zb) - thickness;
      if (!(z0 < Math.max(za, zb))) continue;
      const normal = [(ccw * dy) / l, (-ccw * dx) / l, 0];
      const centre = view.cam((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, ((za + zb) / 2 + z0) / 2);
      const nc = view.normalToCamera(normal);
      if (nc[0] * centre[0] + nc[1] * centre[1] + nc[2] * centre[2] >= 0) continue; // faces away
      const img = projectFace(view, [[a[0], a[1], za], [b[0], b[1], zb], [b[0], b[1], z0], [a[0], a[1], z0]]);
      if (!img) continue;
      const k = view.light(normal) * 0.92;
      view.ground(O.edge + up, (ctx) => {
        ctx.globalAlpha *= alpha;
        ctx.beginPath();
        img.forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
        ctx.closePath();
        ctx.fillStyle = view.dim(rgba(edge.map((v) => v * k)));
        ctx.fill();
      });
    }
    const plate = { fill: s.top, alpha, stroke: s.edge, width: 1, order: O.top + up, snow: 1 };
    // a sloping top: each corner at its height
    if (typeof level === "function") view.withLift(level, () => view.polygon(footprint, { ...plate, z: 0 }));
    else view.polygon(footprint, { ...plate, z: level });
  });
}

/** Project a 3D polygon, cut off where it passes behind the camera; null if nothing is left. */
function projectFace(view, pts) {
  const NEAR = 2;
  const depth = pts.map((p) => view.depth(p[0], p[1], p[2]));
  let poly = pts;
  if (depth.some((d) => d < NEAR)) {
    poly = [];
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length, a = pts[i], b = pts[j], da = depth[i], db = depth[j];
      if (da >= NEAR) poly.push(a);
      if ((da >= NEAR) !== (db >= NEAR)) {
        const t = (NEAR - da) / (db - da);
        poly.push([0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t));
      }
    }
    if (poly.length < 3) return null;
  }
  return view.projectAll(poly);
}

function signedArea(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

/** True if the layout has the outline of a real table (then the flyover draws no default table). */
export function hasPhysicalTable(world) {
  return world.objects.some((o) => o instanceof Tabletop && o.physical && o.geometry);
}

/**
 * The real table as far as the layout knows it, for the flyover when neither a physical table
 * module nor an orthophoto shows it (and for the extent of the scene): the bounding box of the
 * markers, the objects and the orthophoto, plus a margin. Table modules and objects standing on
 * a virtual extension are left out (they are beside the real table).
 * @param {import("../core/world.js").World} world
 * @param {number} [margin=100] mm
 * @returns {number[] | null} [xmin, ymin, xmax, ymax] or null if there is nothing on the layout
 */
export function defaultTableBounds(world, margin = 100) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  };
  const map = world.map;
  for (const id of map.ids()) for (const c of map.cornersInLayout(id)) add(c[0], c[1]);
  const extensions = world.objects.filter((o) => o instanceof Tabletop && !o.physical && o.geometry).map((o) => o.geometry.footprint);
  for (const o of world.objects) {
    if (o instanceof Tabletop || !o.geometry) continue;
    const fp = o.footprint();
    if (!fp) continue;
    const a = o.anchorPoint();
    if (a && extensions.some((e) => pointInPolygon(a, e))) continue;
    for (const p of fp) add(p[0], p[1]);
  }
  const ortho = orthoOf(world.layout);
  if (ortho) {
    add(ortho.bounds_mm[0], ortho.bounds_mm[1]);
    add(ortho.bounds_mm[2], ortho.bounds_mm[3]);
  }
  if (!(b[2] >= b[0])) return null;
  return [round1(b[0] - margin), round1(b[1] - margin), round1(b[2] + margin), round1(b[3] + margin)];
}
