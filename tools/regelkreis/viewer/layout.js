/**
 * Layout of the control loops' block diagram (see model.js): nested grids and orthogonal signal lines.
 *
 * Every group is a grid: its children stand in cells (`at: [column, row]`), a column as wide as its
 * widest child, a row as high as its highest, the children in the middle of their cells, so that a
 * forward path in one row is a straight line. An open group is drawn as a frame around its grid, a
 * closed one as one block (a subsystem); opening or closing a group moves what is around it.
 *
 * Signals are routed on a grid of points `G` px apart, around the blocks, with as few bends as
 * possible (A* over point and direction). Lines of one signal share their way and part at a branch
 * point (drawn as a dot); a line of another signal is not laid over it. No DOM: the page passes a
 * function that measures text, and the tests run it in Node.
 * @module regelkreis/viewer/layout
 */

/** The routing grid (px). Positions and sizes of blocks are multiples of it. */
export const G = 8;
/** Gaps between the cells of a group's grid (px), and the padding inside a group's frame. */
const GAP_X = 7 * G, GAP_Y = 5 * G, PAD = 3 * G, HEAD = 4 * G;

const snap = (v) => Math.ceil(v / G) * G;
const snap2 = (v) => Math.ceil(v / (2 * G)) * 2 * G;

/** Round blocks (summing and multiplying points) and blocks drawn as text only. */
export const ROUND = new Set(["sum", "mult"]);
export const TEXT_ONLY = new Set(["terminal", "note"]);

/**
 * Walks the model: every node with its parent and depth.
 * @param {object} root the top group
 * @returns {Map<string, {node: object, parent: string | null, depth: number}>}
 */
export function index(root) {
  const out = new Map();
  const walk = (n, parent, depth) => {
    if (out.has(n.id)) throw new Error(`Two nodes are called "${n.id}"`);
    out.set(n.id, { node: n, parent, depth });
    for (const c of n.children || []) walk(c, n.id, depth + 1);
  };
  walk(root, null, 0);
  return out;
}

/** Is the node a group (has children)? */
export const isGroup = (n) => Array.isArray(n.children);

/**
 * What a node stands for while some groups are closed: itself, or its outermost closed ancestor.
 * @param {Map} idx from `index`
 * @param {Set<string>} open the open groups (the top group is always open)
 */
export function representative(idx, open, id) {
  let rep = id, cur = idx.get(id)?.parent;
  while (cur != null) {
    if (idx.get(cur).parent != null && !open.has(cur)) rep = cur;
    cur = idx.get(cur).parent;
  }
  return rep;
}

/**
 * The signals as drawn: each between the nodes that stand for its ends; signals inside a closed group
 * are left out, and the same signal drawn twice once.
 * @returns {Array<{id: string, from: string, to: string, src: string, dst: string, signal: object}>}
 */
export function visibleSignals(model, idx, open) {
  const seen = new Set(), out = [];
  model.signals.forEach((s, i) => {
    const from = representative(idx, open, s.from), to = representative(idx, open, s.to);
    if (from === to) return;
    // a closed group gives each signal leaving it a port of its own (by the block it comes from), and each one entering it too
    const key = `${from}|${to}|${from === s.from ? "" : s.from}|${to === s.to ? "" : s.to}|${s.label ?? ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: `s${i}`, from, to, src: s.from, dst: s.to, signal: s });
  });
  return out;
}

/* ---------------------------------------------------------------- sizes and positions */

/**
 * Places every visible node.
 * @param {object} model {root, signals}
 * @param {Set<string>} open the open groups
 * @param {(text: string, style: "label" | "tf" | "title" | "small") => number} measure width of a text (px)
 * @returns {{boxes: Map<string, {x: number, y: number, w: number, h: number, node: object, group: boolean, open: boolean, depth: number}>, w: number, h: number, signals: Array, routes: Array, dots: Array}}
 */
export function layout(model, open, measure) {
  const idx = index(model.root);
  const signals = visibleSignals(model, idx, open);
  // ports: how many lines come into each node and leave it (a block grows to give each its own)
  const ins = new Map(), outs = new Map();
  for (const s of signals) {
    (ins.get(s.to) || ins.set(s.to, []).get(s.to)).push(s);
    const o = outs.get(s.from) || outs.set(s.from, new Map()).get(s.from);
    o.set(s.src, true);
  }
  const sizes = new Map();
  const size = (n, depth) => {
    let w, h;
    const isOpen = isGroup(n) && (depth === 0 || open.has(n.id));
    if (isOpen) {
      const cols = [], rows = [];
      for (const c of n.children) {
        const s = size(c, depth + 1);
        const [ci, ri] = c.at || [0, 0];
        cols[ci] = Math.max(cols[ci] || 0, s.w);
        rows[ri] = Math.max(rows[ri] || 0, s.h);
      }
      const cw = [...cols].map((v) => v || 0), rh = [...rows].map((v) => v || 0);
      const titleW = depth === 0 ? 0 : measure(n.title, "title") + 6 * G;
      w = Math.max(snap(titleW), cw.reduce((a, b) => a + b, 0) + GAP_X * Math.max(0, cw.length - 1) + 2 * PAD);
      h = rh.reduce((a, b) => a + b, 0) + GAP_Y * Math.max(0, rh.length - 1) + 2 * PAD + (depth === 0 ? 0 : HEAD);
      sizes.set(n.id, { w: snap(w), h: snap2(h), cols: cw, rows: rh, open: true, titleW: snap(titleW) });
      return sizes.get(n.id);
    }
    const nIn = (ins.get(n.id) || []).length, nOut = outs.get(n.id)?.size || 0, ports = Math.max(nIn, nOut, 1);
    if (ROUND.has(n.kind)) {
      // two grid steps wide: its middle is a grid point, so lines into it are straight
      sizes.set(n.id, { w: 2 * G, h: 2 * G, open: false });
      return sizes.get(n.id);
    }
    if (TEXT_ONLY.has(n.kind)) {
      w = measure(n.label, "label") + 2 * G;
      sizes.set(n.id, { w: snap(w), h: 2 * G, open: false });
      return sizes.get(n.id);
    }
    const lines = [measure(n.label ?? n.title ?? "", isGroup(n) ? "title" : "label"), n.tf ? measure(n.tf, "tf") : 0, isGroup(n) ? measure(n.summary || groupLine(n), "small") : 0];
    // boxes have their symbol (a step response, a characteristic) on the left; a closed group its toggle
    w = Math.max(12 * G, Math.max(...lines) + (isGroup(n) ? 6 * G : 7 * G));
    h = Math.max(isGroup(n) ? 8 * G : 6 * G, (ports + 1) * 2 * G);
    sizes.set(n.id, { w: snap(w), h: snap2(h), open: false });
    return sizes.get(n.id);
  };
  size(model.root, 0);

  const boxes = new Map();
  const place = (n, x, y, depth) => {
    const s = sizes.get(n.id);
    boxes.set(n.id, { x, y, w: s.w, h: s.h, node: n, group: isGroup(n), open: s.open, depth, titleW: s.titleW });
    if (!s.open) return;
    const top = y + PAD + (depth === 0 ? 0 : HEAD);
    const colX = [], rowY = [];
    let cx = x + PAD;
    // the grid is centred in the frame when the title makes the frame wider than it
    const inner = s.cols.reduce((a, b) => a + b, 0) + GAP_X * Math.max(0, s.cols.length - 1);
    cx += Math.max(0, Math.floor((s.w - 2 * PAD - inner) / 2 / G) * G);
    s.cols.forEach((cw, i) => { colX[i] = cx; cx += cw + GAP_X; });
    let cy = top;
    s.rows.forEach((rh, i) => { rowY[i] = cy; cy += rh + GAP_Y; });
    for (const c of n.children) {
      const [ci, ri] = c.at || [0, 0], cs = sizes.get(c.id);
      const px = colX[ci] + Math.floor((s.cols[ci] - cs.w) / 2 / G) * G;
      const py = rowY[ri] + Math.floor((s.rows[ri] - cs.h) / 2 / G) * G;
      place(c, px, py, depth + 1);
    }
  };
  place(model.root, 0, 0, 0);
  const rootBox = boxes.get(model.root.id);
  const routed = route(boxes, signals, idx, open, rootBox);
  return { boxes, w: rootBox.w, h: rootBox.h, signals, ...routed, index: idx };
}

/** The second line of a closed group: what is in it. */
export function groupLine(n) {
  let blocks = 0, groups = 0;
  const walk = (x) => {
    for (const c of x.children || []) {
      if (isGroup(c)) {
        groups++;
        walk(c);
      } else if (c.kind !== "terminal") blocks++;
    }
  };
  walk(n);
  return `${blocks} blocks${groups ? ` · ${groups} ${groups === 1 ? "group" : "groups"}` : ""}`;
}

/* ---------------------------------------------------------------- ports */

const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up
const SIDE = { right: 0, bottom: 1, left: 2, top: 3 };

/** Is a node visible as a block (not an open group)? */
const solid = (b) => !(b.group && b.open);

/**
 * The ports of every line: where it leaves its source (one port per signal of a block, shared by its
 * lines) and where it comes into its target (one port each); a summing point takes its inputs on the
 * sides they come from.
 */
function ports(boxes, signals) {
  const at = (b, side, i, n) => {
    // i of n points on a side, 2G apart, centred
    const vertical = side === "left" || side === "right";
    const len = vertical ? b.h : b.w, mid = (vertical ? b.y : b.x) + len / 2;
    const off = (i - (n - 1) / 2) * 2 * G;
    const p = Math.round((mid + off) / G) * G;
    return side === "left" ? [b.x, p] : side === "right" ? [b.x + b.w, p] : side === "top" ? [p, b.y] : [p, b.y + b.h];
  };
  const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];
  const out = new Map();
  // sources: one port per signal (src), in the order of their targets from top to bottom
  const bySource = new Map();
  for (const s of signals) (bySource.get(s.from) || bySource.set(s.from, []).get(s.from)).push(s);
  for (const [from, list] of bySource) {
    const b = boxes.get(from), n = b.node;
    const srcs = [...new Set(list.map((s) => s.src))];
    srcs.sort((a, c) => avgY(list, a, boxes) - avgY(list, c, boxes));
    for (const s of list) {
      const side = s.signal.out || (ROUND.has(n.kind) ? roundOut(b, boxes.get(s.to)) : n.flip ? "left" : "right");
      const sameSide = srcs.filter((x) => list.some((y) => y.src === x && (y.signal.out || (ROUND.has(n.kind) ? roundOut(b, boxes.get(y.to)) : n.flip ? "left" : "right")) === side));
      const i = sameSide.indexOf(s.src), k = sameSide.length;
      const p = ROUND.has(n.kind) ? roundPoint(b, side) : at(b, side, i, k);
      out.set(s.id, { from: p, fromDir: SIDE[side] });
    }
  }
  // targets
  const byTarget = new Map();
  for (const s of signals) (byTarget.get(s.to) || byTarget.set(s.to, []).get(s.to)).push(s);
  for (const [to, list] of byTarget) {
    const b = boxes.get(to), n = b.node, [cx, cy] = centre(b);
    if (ROUND.has(n.kind)) {
      // each input on its own side: from the left, from below, from above (the output's side is taken)
      const outSide = n.flip ? "left" : "right";
      const free = ["left", "bottom", "top", "right"].filter((x) => x !== outSide);
      const taken = new Set();
      const want = (s) => {
        if (s.signal.in) return [s.signal.in];
        const f = boxes.get(s.from), [fx, fy] = centre(f);
        const pref = [];
        if ((n.flip ? fx > cx : fx < cx) && Math.abs(fy - cy) < Math.max(f.h / 2, 2 * G)) pref.push(n.flip ? "right" : "left");
        pref.push(fy > cy ? "bottom" : "top", n.flip ? "right" : "left", fy > cy ? "top" : "bottom");
        return pref;
      };
      const order = [...list].sort((a, c) => (a.signal.in ? 0 : 1) - (c.signal.in ? 0 : 1));
      for (const s of order) {
        const side = want(s).find((x) => free.includes(x) && !taken.has(x)) || want(s)[0];
        taken.add(side);
        const e = out.get(s.id);
        e.to = roundPoint(b, side);
        e.toDir = (SIDE[side] + 2) % 4; // the direction the line goes into it
        e.toSide = side;
      }
      continue;
    }
    const side = n.flip ? "right" : "left";
    const sorted = [...list].sort((a, c) => centre(boxes.get(a.from))[1] - centre(boxes.get(c.from))[1] || a.id.localeCompare(c.id));
    sorted.forEach((s, i) => {
      const e = out.get(s.id);
      const own = s.signal.in;
      const sd = own || side;
      e.to = own ? at(b, own, 0, 1) : at(b, side, i, sorted.length);
      e.toDir = (SIDE[sd] + 2) % 4;
      e.toSide = sd;
    });
  }
  return out;
}

const avgY = (list, src, boxes) => {
  const ys = list.filter((s) => s.src === src).map((s) => boxes.get(s.to)).map((b) => b.y + b.h / 2);
  return ys.reduce((a, b) => a + b, 0) / ys.length;
};

/** The side a round block's output leaves by: towards its target. */
function roundOut(b, t) {
  const n = b.node;
  if (!t) return n.flip ? "left" : "right";
  return n.flip ? "left" : "right";
}

function roundPoint(b, side) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return side === "left" ? [b.x, cy] : side === "right" ? [b.x + b.w, cy] : side === "top" ? [cx, b.y] : [cx, b.y + b.h];
}

/* ---------------------------------------------------------------- routing */

/** A binary heap of (key, value) pairs over typed arrays. */
class Heap {
  constructor(cap = 1 << 16) {
    this.k = new Float64Array(cap);
    this.v = new Int32Array(cap);
    this.n = 0;
  }
  push(key, val) {
    if (this.n === this.k.length) {
      const k = new Float64Array(this.n * 2), v = new Int32Array(this.n * 2);
      k.set(this.k);
      v.set(this.v);
      this.k = k;
      this.v = v;
    }
    let i = this.n++;
    const K = this.k, V = this.v;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (K[p] <= key) break;
      K[i] = K[p];
      V[i] = V[p];
      i = p;
    }
    K[i] = key;
    V[i] = val;
  }
  pop() {
    const K = this.k, V = this.v, top = V[0], last = --this.n;
    const key = K[last], val = V[last];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= last) break;
      if (c + 1 < last && K[c + 1] < K[c]) c++;
      if (K[c] >= key) break;
      K[i] = K[c];
      V[i] = V[c];
      i = c;
    }
    K[i] = key;
    V[i] = val;
    return top;
  }
}

/** Costs of the routing, in grid steps. */
const COST = { step: 1, bend: 5, cross: 1.5, overlap: 40, share: 0.2, frame: 3, near: 0.6 };
/** The weight of the A* heuristic: above 1 the search is much faster, its lines a little longer than the shortest. */
const GREED = 1.3;

/**
 * Routes every visible signal as an orthogonal line: around the blocks, along the lines of its own
 * signal (they part at a dot), not along the lines of others.
 */
function route(boxes, signals, idx, open, root) {
  const M = 6; // grid points of margin around the diagram
  const x0 = -M * G, y0 = -M * G;
  const W = Math.round(root.w / G) + 2 * M + 1, H = Math.round(root.h / G) + 2 * M + 1;
  const N = W * H;
  const blocked = new Uint8Array(N); // 1: a block; 2: next to a block (dearer)
  const frameH = new Uint8Array(N), frameV = new Uint8Array(N);
  const gx = (x) => Math.round((x - x0) / G), gy = (y) => Math.round((y - y0) / G);
  const mark = (b, pad, val) => {
    const i0 = Math.max(0, gx(b.x) - pad), i1 = Math.min(W - 1, gx(b.x + b.w) + pad);
    const j0 = Math.max(0, gy(b.y) - pad), j1 = Math.min(H - 1, gy(b.y + b.h) + pad);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (blocked[j * W + i] < val || val === 1) blocked[j * W + i] = Math.max(blocked[j * W + i] === 1 ? 1 : 0, val);
  };
  const shown = [...boxes.values()].filter((b) => visible(b, idx, open));
  for (const b of shown) {
    if (b.depth === 0) continue;
    if (solid(b)) {
      mark(b, 1, 2);
    } else {
      // an open group: its title is in the way, its frame is crossed rather than followed
      for (let i = gx(b.x); i <= gx(b.x + b.w); i++) {
        frameH[gy(b.y) * W + i] = 1;
        frameH[gy(b.y + b.h) * W + i] = 1;
      }
      for (let j = gy(b.y); j <= gy(b.y + b.h); j++) {
        frameV[j * W + gx(b.x)] = 1;
        frameV[j * W + gx(b.x + b.w)] = 1;
      }
      mark({ x: b.x + G, y: b.y + G, w: Math.min(b.w - 2 * G, b.titleW ?? 0), h: HEAD - 2 * G }, 0, 1);
    }
  }
  for (const b of shown) if (b.depth > 0 && solid(b)) mark(b, 0, 1);

  const P = ports(boxes, signals);
  // the lines already drawn: by the signal (source port) that uses a point, horizontally and vertically
  const usedH = new Int32Array(N).fill(-1), usedV = new Int32Array(N).fill(-1);
  const g = new Float32Array(N * 4), stamp = new Int32Array(N * 4), prev = new Int32Array(N * 4);
  const heap = new Heap();
  let gen = 0;
  const routes = [];
  const keyOf = new Map();
  // long lines first: they need the room; the short ones find a way between them
  const order = [...signals].sort((a, b) => {
    const pa = P.get(a.id), pb = P.get(b.id);
    return (Math.abs(pb.to[0] - pb.from[0]) + Math.abs(pb.to[1] - pb.from[1])) - (Math.abs(pa.to[0] - pa.from[0]) + Math.abs(pa.to[1] - pa.from[1]));
  });
  for (const s of order) {
    const p = P.get(s.id);
    const sigKey = `${s.from}|${s.src}`;
    if (!keyOf.has(sigKey)) keyOf.set(sigKey, keyOf.size);
    const key = keyOf.get(sigKey);
    currentKey = key;
    const [fdx, fdy] = DIRS[p.fromDir], [tdx, tdy] = DIRS[p.toDir];
    const si = gx(p.from[0]) + fdx, sj = gy(p.from[1]) + fdy;
    const ti = gx(p.to[0]) - tdx, tj = gy(p.to[1]) - tdy;
    let path = null;
    for (const margin of [24, 60, 1e9]) {
      path = astar(si, sj, p.fromDir, ti, tj, p.toDir, margin);
      if (path) break;
    }
    let pts;
    if (!path) pts = [p.from, [p.from[0], p.to[1]], p.to];
    else {
      pts = [p.from, ...path.map((c) => [x0 + (c % W) * G, y0 + Math.floor(c / W) * G]), p.to];
      for (let k = 0; k + 1 < path.length; k++) {
        const a = path[k], b = path[k + 1];
        const horizontal = Math.abs(a - b) === 1;
        (horizontal ? usedH : usedV)[a] = key;
        (horizontal ? usedH : usedV)[b] = key;
      }
    }
    routes.push({ id: s.id, signal: s, key, points: simplify(pts), cells: path || [], toSide: p.toSide, toDir: p.toDir });
  }
  routes.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  return { routes, dots: branchDots(routes, W, x0, y0) };

  function astar(si, sj, sdir, ti, tj, tdir, margin) {
    if (si < 0 || sj < 0 || ti < 0 || tj < 0 || si >= W || ti >= W || sj >= H || tj >= H) return null;
    gen++;
    const i0 = Math.max(0, Math.min(si, ti) - margin), i1 = Math.min(W - 1, Math.max(si, ti) + margin);
    const j0 = Math.max(0, Math.min(sj, tj) - margin), j1 = Math.min(H - 1, Math.max(sj, tj) + margin);
    heap.n = 0;
    const start = (sj * W + si) * 4 + sdir, goal = tj * W + ti;
    g[start] = 0;
    stamp[start] = gen;
    prev[start] = -1;
    heap.push(GREED * (Math.abs(si - ti) + Math.abs(sj - tj)), start);
    while (heap.n) {
      const st = heap.pop();
      const cell = st >> 2, dir = st & 3;
      const ci = cell % W, cj = (cell - ci) / W;
      const gc = g[st];
      if (cell === goal) {
        // into the target along its direction (a bend just before it costs too)
        const out = [];
        for (let x = st; x !== -1; x = prev[x]) out.push(x >> 2);
        out.reverse();
        // drop repeated cells
        return out.filter((c, k) => k === 0 || c !== out[k - 1]);
      }
      for (let d = 0; d < 4; d++) {
        if (d === ((dir + 2) & 3)) continue;
        const ni = ci + DIRS[d][0], nj = cj + DIRS[d][1];
        if (ni < i0 || ni > i1 || nj < j0 || nj > j1) continue;
        const nc = nj * W + ni;
        const bl = blocked[nc];
        if (bl === 1 && nc !== goal) continue;
        const horizontal = d === 0 || d === 2;
        let cost = COST.step;
        if (d !== dir) cost += COST.bend;
        if (nc === goal && d !== tdir) cost += COST.bend;
        if (bl === 2) cost += COST.near;
        const own = horizontal ? usedH[nc] : usedV[nc], other = horizontal ? usedV[nc] : usedH[nc];
        if (own === keyNow()) cost = COST.share;
        else if (own >= 0) cost += COST.overlap;
        if (other >= 0 && other !== keyNow()) cost += COST.cross;
        if ((horizontal ? frameH : frameV)[nc]) cost += COST.frame;
        const ns = nc * 4 + d, ng = gc + cost;
        if (stamp[ns] === gen && g[ns] <= ng) continue;
        stamp[ns] = gen;
        g[ns] = ng;
        prev[ns] = st;
        heap.push(ng + GREED * (Math.abs(ni - ti) + Math.abs(nj - tj)), ns);
      }
    }
    return null;
  }
  // (the key of the signal being routed: set by the loop above through the closure)
  function keyNow() {
    return currentKey;
  }
}
let currentKey = -1;

/** Is a box drawn: none of its ancestors is closed? */
function visible(b, idx, open) {
  let cur = idx.get(b.node.id).parent;
  while (cur != null) {
    if (idx.get(cur).parent != null && !open.has(cur)) return false;
    cur = idx.get(cur).parent;
  }
  return true;
}

/** Points without those in the middle of a straight run. */
function simplify(pts) {
  const out = [];
  for (const p of pts) {
    if (out.length && out[out.length - 1][0] === p[0] && out[out.length - 1][1] === p[1]) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2], b = out[out.length - 1];
      if ((a[0] === b[0] && b[0] === p[0]) || (a[1] === b[1] && b[1] === p[1])) out.pop();
    }
    out.push(p);
  }
  return out;
}

/** Branch points: where lines of one signal part. */
function branchDots(routes, W, x0, y0) {
  const byKey = new Map();
  for (const r of routes) (byKey.get(r.key) || byKey.set(r.key, []).get(r.key)).push(r);
  const dots = [];
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const count = new Map();
    for (const r of list) for (const c of new Set(r.cells)) count.set(c, (count.get(c) || 0) + 1);
    const seen = new Set();
    for (const r of list) {
      for (let k = 0; k + 1 < r.cells.length; k++) {
        const a = r.cells[k], b = r.cells[k + 1];
        if (count.get(a) > count.get(b) && !seen.has(a)) {
          seen.add(a);
          dots.push([x0 + (a % W) * G, y0 + Math.floor(a / W) * G]);
        }
      }
    }
  }
  return dots;
}
