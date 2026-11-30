// The pictures of the EBL tests (game/exam/): a question's picture or an option's, drawn as SVG from
// its description (PICTURE_KINDS of arail/game/exam.js): a signal, the plan of Bf Neustadt with a
// route, track, signal or point lit, a row of its control table, a train or wagon from the side, an
// element of the railway, a piece of the panel, an interlocking. Schematic, for teaching: the colours
// and the arrangement of the lights are what counts. A picture is described for screen readers by
// what it shows, never by the answer it is about.
import { SIGNALS, routeKmh } from "../../arail/game/exam.js";
import { STATION } from "../../arail/game/signaller.js";

const NS = "http://www.w3.org/2000/svg";

/** An SVG element. */
export function svg(tag, attrs = {}, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, String(v));
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

/** A picture: an <svg> with its viewBox and description. */
function frame(w, hgt, label, ...children) {
  return svg("svg", { class: "pic", viewBox: `0 0 ${w} ${hgt}`, role: "img", "aria-label": label }, ...children);
}

/* ------------------------------------------------------------------ signals */

const lamp = (cx, cy, colour, extra = "") => svg("circle", { class: `lamp ${colour}${extra}`, cx, cy, r: 9 });

/** A light signal's screen and mast, with lamps; `top` and `below`: indicators above and below. */
function lightSignal(lamps, { screen = [34, 44, 52, 104], top = null, below = null, low = false } = {}) {
  const [x, y, w, hh] = screen;
  return [
    svg("line", { class: "mast", x1: 60, y1: low ? y + hh : y + hh, x2: 60, y2: 222 }),
    low ? null : svg("rect", { class: "plate", x: 52, y: 176, width: 16, height: 28, rx: 2 }),
    svg("rect", { class: "screen", x, y, width: w, height: hh, rx: 10 }),
    ...lamps,
    top,
    below,
  ];
}

/** A speed indicator: a digit in a square box (white for Zs 3, yellow for Zs 3v). */
const indicator = (y, digit, colour) => [
  svg("rect", { class: "screen", x: 42, y, width: 36, height: 34, rx: 4 }),
  svg("text", { class: `digit ${colour}`, x: 60, y: y + 27, "text-anchor": "middle" }, digit),
];

/** A board on a post. */
const post = () => svg("line", { class: "mast", x1: 60, y1: 100, x2: 60, y2: 222 });

/** The rays of a flashing light (drawn, so that a still picture shows it too). */
const rays = (cx, cy) => svg("g", { class: "rays" }, [0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
  const r = (a * Math.PI) / 180;
  return svg("line", { x1: cx + Math.cos(r) * 13, y1: cy + Math.sin(r) * 13, x2: cx + Math.cos(r) * 19, y2: cy + Math.sin(r) * 19 });
}));

/** A semaphore: its arms (degrees above the horizontal, null for an arm that hangs down). */
function semaphore(arms) {
  const out = [svg("line", { class: "mast form", x1: 50, y1: 14, x2: 50, y2: 222 }), svg("circle", { class: "finial", cx: 50, cy: 12, r: 5 })];
  arms.forEach((deg, i) => {
    const y = 40 + i * 46;
    const angle = deg == null ? 90 : -deg;
    out.push(svg("g", { transform: `rotate(${angle} 50 ${y})` },
      svg("rect", { class: "arm", x: 50, y: y - 6, width: 58, height: 12, rx: 2 }),
      svg("rect", { class: "arm-band", x: 62, y: y - 6, width: 10, height: 12 }),
      svg("circle", { class: "arm-disc", cx: 104, cy: y, r: 11 }),
      svg("circle", { class: "arm-hub", cx: 50, cy: y, r: 4 }),
    ));
  });
  return out;
}

/** How each signal is drawn, and what it shows in words (for screen readers). */
const SIGNAL_PICTURES = {
  hp0: () => [lightSignal([lamp(60, 66, "off"), lamp(60, 92, "red"), lamp(60, 118, "off")]), "A light signal: one red light"],
  hp1: () => [lightSignal([lamp(60, 66, "green"), lamp(60, 92, "off"), lamp(60, 118, "off")]), "A light signal: one green light"],
  hp2: () => [lightSignal([lamp(60, 66, "green"), lamp(60, 92, "off"), lamp(60, 118, "yellow")]), "A light signal: a green light above a yellow one"],
  vr0: () => [lightSignal([lamp(76, 72, "yellow"), lamp(44, 112, "yellow")], { screen: [26, 50, 68, 84] }), "A distant light signal: two yellow lights rising to the right"],
  vr1: () => [lightSignal([lamp(76, 72, "green"), lamp(44, 112, "green")], { screen: [26, 50, 68, 84] }), "A distant light signal: two green lights rising to the right"],
  ks1: () => [lightSignal([lamp(60, 70, "off"), lamp(46, 100, "green"), lamp(74, 100, "off")]), "A Ks light signal: one green light"],
  "ks1-flash": () => [lightSignal([lamp(60, 70, "off"), lamp(46, 100, "green", " flash"), lamp(74, 100, "off"), rays(46, 100)]), "A Ks light signal: one green light, flashing"],
  ks2: () => [lightSignal([lamp(60, 70, "off"), lamp(46, 100, "off"), lamp(74, 100, "yellow")]), "A Ks light signal: one yellow light"],
  zs1: () => [lightSignal([lamp(60, 66, "off"), lamp(60, 88, "red"), svg("circle", { class: "lamp white small", cx: 60, cy: 112, r: 6 }), svg("circle", { class: "lamp white small", cx: 48, cy: 132, r: 6 }), svg("circle", { class: "lamp white small", cx: 72, cy: 132, r: 6 })]), "A light signal: one red light, and below it three small white lights forming a triangle that points up"],
  zs7: () => [lightSignal([lamp(60, 66, "off"), lamp(60, 88, "red"), svg("circle", { class: "lamp yellow small", cx: 48, cy: 112, r: 6 }), svg("circle", { class: "lamp yellow small", cx: 72, cy: 112, r: 6 }), svg("circle", { class: "lamp yellow small", cx: 60, cy: 132, r: 6 })]), "A light signal: one red light, and below it three small yellow lights forming a V"],
  sh0: () => [lightSignal([lamp(44, 172, "red"), lamp(76, 172, "red")], { screen: [26, 150, 68, 44], low: true }), "A low signal beside the track: two red lights side by side"],
  sh1: () => [lightSignal([lamp(44, 182, "white"), lamp(76, 162, "white")], { screen: [26, 150, 68, 44], low: true }), "A low signal beside the track: two white lights rising to the right"],
  "hp0-sh1": () => [lightSignal([lamp(60, 66, "off"), lamp(60, 88, "red"), svg("circle", { class: "lamp white small", cx: 48, cy: 132, r: 6 }), svg("circle", { class: "lamp white small", cx: 72, cy: 114, r: 6 })]), "A light signal: one red light, and below it two small white lights rising to the right"],
  "zs3-6": () => [lightSignal([lamp(60, 80, "off"), lamp(46, 110, "green"), lamp(74, 110, "off")], { screen: [34, 56, 52, 94], top: indicator(14, "6", "white") }), "A light signal with one green light; above it a white 6 lit in a box"],
  "zs3v-6": () => [lightSignal([lamp(60, 46, "off"), lamp(46, 76, "green", " flash"), lamp(74, 76, "off"), rays(46, 76)], { screen: [34, 24, 52, 84], below: indicator(116, "6", "yellow") }), "A light signal with one green light flashing; below it a yellow 6 lit in a box"],
  "lf7-6": () => [[post(), svg("rect", { class: "board white", x: 30, y: 30, width: 60, height: 76, rx: 3 }), svg("text", { class: "board-digit", x: 60, y: 88, "text-anchor": "middle" }, "6")], "A white rectangular board with a black 6"],
  "lf6-6": () => [[post(), svg("polygon", { class: "board yellow", points: "18,30 102,30 60,112" }), svg("text", { class: "board-digit", x: 60, y: 72, "text-anchor": "middle" }, "6")], "A yellow triangular board, its point down, with a black 6"],
  sh2: () => [[post(), svg("rect", { class: "board red", x: 30, y: 40, width: 60, height: 60, rx: 2 })], "A red square board with a white edge"],
  ra12: () => [[svg("line", { class: "rail", x1: 0, y1: 214, x2: 120, y2: 150 }), svg("line", { class: "rail", x1: 0, y1: 214, x2: 120, y2: 214 }), svg("g", {}, [0, 1, 2, 3, 4].map((i) => svg("rect", { class: i % 2 ? "stripe white" : "stripe red", x: 76, y: 120 + i * 14, width: 12, height: 14 })))], "Two tracks that join, and between them a short post striped red and white"],
  "form-hp0": () => [semaphore([0]), "A semaphore signal: its arm horizontal"],
  "form-hp1": () => [semaphore([45]), "A semaphore signal: its arm raised to the upper right"],
  "form-hp2": () => [semaphore([45, 45]), "A semaphore signal: two arms, both raised to the upper right"],
};

/** A signal's picture. */
function signalPicture(p) {
  const [parts, label] = SIGNAL_PICTURES[p.signal]();
  return frame(120, 226, label, parts);
}

/* ------------------------------------------------------------------ the station */

// the station's grid as the panel draws it, the open line cut short at both ends
const X0 = 3, X1 = 25, SX = 36, SY = 58;
/** Where a track's name is written: x on the grid, and whether below its line. */
const TRACK_LABELS = { G1: [15, false], G2: [12.6, true], G3: [15, false] };
const X = (x) => 30 + (Math.min(Math.max(x, X0), X1) - X0) * SX, Y = (y) => y * SY - 10;

/**
 * Bf Neustadt as a plan: tracks, platforms, points, signals; `highlight` one route, track, signal or
 * point; `labels`: which names are written (none, tracks, signals, platforms, all).
 */
function stationPicture(p, station = STATION) {
  const hl = p.highlight ?? {}, show = p.labels ?? "all";
  const want = (k) => show === "all" || show === k;
  const route = hl.route ? station.routes.find((r) => r.id === hl.route) : null;
  const pointOf = (sec) => Object.entries(station.points).find(([, pt]) => pt.section === sec)?.[0];
  const lit = (sec, leg) => {
    if (route?.sections.includes(sec)) {
      const w = pointOf(sec);
      return !w || !route.points[w] || (route.points[w] === "+" ? leg === 0 : leg === 1);
    }
    return hl.track && station.sections[sec].track === hl.track;
  };
  const out = [];
  out.push(svg("rect", { class: "platform", x: X(9), y: Y(3) + 14, width: X(17) - X(9), height: 20, rx: 3 }));
  out.push(svg("rect", { class: "platform", x: X(11.6), y: Y(1) + 14, width: X(16.4) - X(11.6), height: Y(2) - Y(1) - 28, rx: 3 }));
  if (want("platforms")) {
    out.push(svg("text", { class: "label muted", x: X(13), y: Y(3) + 29, "text-anchor": "middle" }, "Platform 1"));
    out.push(svg("text", { class: "label muted", x: X(14), y: (Y(1) + Y(2)) / 2 + 5, "text-anchor": "middle" }, "Platform 2"));
  }
  for (const [id, s] of Object.entries(station.sections)) {
    s.draw.forEach(([[x1, y1], [x2, y2]], leg) => out.push(svg("line", { class: `sec${lit(id, leg) ? " lit" : ""}`, x1: X(x1), y1: Y(y1), x2: X(x2), y2: Y(y2) })));
    if (s.track && (want("tracks") || (hl.track && hl.track !== s.track && show !== "none"))) {
      // clear of the signals' names and the platforms' (G1 and G3 above their line, G2 below)
      const [lx, below] = TRACK_LABELS[s.track] ?? [(s.draw[0][0][0] + s.draw[0][1][0]) / 2, false];
      out.push(svg("text", { class: "label", x: X(lx), y: Y(s.draw[0][0][1]) + (below ? 26 : -10), "text-anchor": "middle" }, s.track));
    }
  }
  if (show !== "none") {
    out.push(svg("text", { class: "label", x: X(X0), y: Y(1.25) }, `← ${station.west}`));
    out.push(svg("text", { class: "label", x: X(X1), y: Y(1.25), "text-anchor": "end" }, `${station.east} →`));
  }
  for (const [id, pt] of Object.entries(station.points)) {
    const s = station.sections[pt.section], below = pt.at[1] >= 3 || (pt.at[1] === 2 && s.draw[1][1][1] < 2);
    const on = hl.point === id;
    if (on) out.push(svg("circle", { class: "ring lit", cx: X(pt.at[0]), cy: Y(pt.at[1]), r: 12 }));
    if (show === "all" || on) out.push(svg("text", { class: `label small${on ? " on" : ""}`, x: X(pt.at[0]), y: Y(pt.at[1]) + (below ? 26 : -12), "text-anchor": "middle" }, id));
  }
  for (const [id, s] of Object.entries(station.signals)) {
    const x = X(s.at[0]), y = Y(s.at[1]), side = s.dir > 0 ? 1 : -1, ly = y + side * 22, lx = x - s.dir * 6;
    const on = hl.signal === id || route?.from === id;
    out.push(svg("line", { class: "mast", x1: lx, y1: y + side * 6, x2: lx, y2: ly - side * 7 }));
    if (hl.signal === id) out.push(svg("circle", { class: "ring lit", cx: lx, cy: ly, r: 14 }));
    out.push(svg("circle", { class: `lamp ${route?.from === id ? "green" : "red"}`, cx: lx, cy: ly, r: 7 }));
    if (want("signals") || (on && show !== "none" && !hl.signal)) {
      out.push(svg("text", { class: `label small${on ? " on" : ""}`, x: lx - s.dir * 14, y: ly + 5, "text-anchor": s.dir > 0 ? "end" : "start" }, id));
    }
  }
  const what = route ? "one route lit" : hl.track ? "one track lit" : hl.signal ? "one signal ringed" : hl.point ? "one point ringed" : "its tracks, platforms, points and signals";
  return frame(X(X1) + 30, Y(3) + 46, `The plan of ${station.name}: ${what}`, out);
}

/* ------------------------------------------------------------------ the control table */

/**
 * A row of the control table of Bf Neustadt, with a header; `hide` leaves one cell empty (a question
 * mark): a point's, or the speed's ("kmh"). Its description says every cell shown, never the hidden one.
 */
function tablePicture(p, station = STATION) {
  const r = station.routes.find((x) => x.id === p.route), ws = Object.keys(station.points);
  const cols = ["Start", "To", ...ws, "km/h"], cw = [62, 92, ...ws.map(() => 46), 60];
  const xs = cw.reduce((a, w) => [...a, a.at(-1) + w], [8]);
  const cells = [r.from, r.to, ...ws.map((w) => (w === p.hide ? "?" : r.points[w] ? (r.points[w] === "+" ? "+" : "−") : "")), p.hide === "kmh" ? "?" : String(routeKmh(r))];
  const said = ws.map((w) => (w === p.hide ? `${w} empty` : r.points[w] ? `${w} ${r.points[w] === "+" ? "plus, straight" : "minus, diverging"}` : null)).filter(Boolean);
  const label = `A row of the control table: start ${r.from}, to ${r.to}; points ${said.join(", ") || "none"}; speed ${p.hide === "kmh" ? "empty" : `${routeKmh(r)} km/h`}. The other points' cells are blank: not in the route`;
  const out = [svg("rect", { class: "table-bg", x: 4, y: 4, width: xs.at(-1), height: 92, rx: 6 })];
  cols.forEach((c, i) => {
    out.push(svg("text", { class: "th", x: xs[i] + cw[i] / 2, y: 34, "text-anchor": "middle" }, c));
    const hidden = cells[i] === "?";
    if (hidden) out.push(svg("rect", { class: "cell-hidden", x: xs[i] + 4, y: 50, width: cw[i] - 8, height: 36, rx: 4 }));
    out.push(svg("text", { class: `td${hidden ? " q" : ""}`, x: xs[i] + cw[i] / 2, y: 76, "text-anchor": "middle" }, cells[i]));
  });
  out.push(svg("line", { class: "rule", x1: 8, y1: 46, x2: xs.at(-1), y2: 46 }));
  return frame(xs.at(-1) + 8, 100, label, out);
}

/* ------------------------------------------------------------------ trains */

const wheel = (x) => svg("circle", { class: "wheel", cx: x, cy: 112, r: 7 });
const bogie = (x) => [wheel(x - 10), wheel(x + 10)];

/** A car from the side: body, windows, bogies. */
function car(x, w, { deck = 1, cab = null, roof = null, windows = true } = {}) {
  const top = deck === 2 ? 40 : 60, out = [];
  out.push(svg("rect", { class: "body", x, y: top, width: w, height: 104 - top, rx: 6 }));
  if (cab === "left") out.push(svg("path", { class: "body", d: `M${x + 14} ${top} L${x} ${top + 18} L${x} 104 L${x + 14} 104 Z` }));
  if (windows) {
    const rows = deck === 2 ? [50, 74] : [68];
    for (const y of rows) for (let wx = x + 14; wx < x + w - 18; wx += 22) out.push(svg("rect", { class: "window", x: wx, y, width: 14, height: 12, rx: 2 }));
  }
  if (roof === "pantograph") out.push(svg("path", { class: "panto", d: `M${x + w / 2 - 14} ${top} L${x + w / 2} ${top - 18} L${x + w / 2 + 14} ${top} M${x + w / 2 - 12} ${top - 18} H${x + w / 2 + 12}` }));
  if (roof === "exhaust") out.push(svg("rect", { class: "exhaust", x: x + w / 2 - 6, y: top - 8, width: 12, height: 8 }));
  out.push(...bogie(x + 22), ...bogie(x + w - 22));
  return out;
}

/** A locomotive from the side. */
function loco(x) {
  return [
    svg("rect", { class: "body loco", x, y: 54, width: 84, height: 50, rx: 6 }),
    svg("rect", { class: "window", x: x + 6, y: 62, width: 14, height: 12, rx: 2 }),
    svg("rect", { class: "window", x: x + 64, y: 62, width: 14, height: 12, rx: 2 }),
    svg("path", { class: "panto", d: `M${x + 28} 54 L${x + 42} 36 L${x + 56} 54 M${x + 30} 36 H${x + 54}` }),
    ...bogie(x + 20), ...bogie(x + 64),
  ];
}

/** A freight wagon from the side. */
function wagon(x, kind) {
  const out = [svg("rect", { class: "frame", x, y: 92, width: 120, height: 10 })];
  if (kind === "container") {
    out.push(svg("rect", { class: "box c1", x: x + 6, y: 58, width: 52, height: 34 }), svg("rect", { class: "box c2", x: x + 62, y: 58, width: 52, height: 34 }));
  } else if (kind === "tank") {
    out.push(svg("rect", { class: "tank", x: x + 6, y: 50, width: 108, height: 42, rx: 21 }), svg("rect", { class: "dome", x: x + 52, y: 42, width: 16, height: 10 }));
  } else if (kind === "open") {
    out.push(svg("path", { class: "open", d: `M${x + 4} 54 V92 H${x + 116} V54 H${x + 110} V86 H${x + 10} V54 Z` }));
    out.push(svg("path", { class: "load", d: `M${x + 10} 86 V70 Q${x + 60} 52 ${x + 110} 70 V86 Z` }));
  } else {
    out.push(svg("rect", { class: "covered", x: x + 4, y: 46, width: 112, height: 46, rx: 4 }));
    for (let i = 1; i < 4; i++) out.push(svg("line", { class: "seam", x1: x + 4 + i * 28, y1: 48, x2: x + 4 + i * 28, y2: 90 }));
  }
  out.push(...bogie(x + 22), ...bogie(x + 98));
  return out;
}

const TRAINS = {
  ic: [() => [loco(4), car(92, 150), car(246, 150)], "A locomotive with a pantograph and two long single-deck coaches"],
  re: [() => [loco(4), car(92, 150, { deck: 2 }), car(246, 150, { deck: 2 })], "A locomotive with a pantograph and two double-deck coaches"],
  emu: [() => [car(4, 192, { cab: "left", roof: "pantograph" }), car(200, 192, { roof: "pantograph" })], "A train of two cars with a cab at the front and pantographs on the roof, no locomotive"],
  dmu: [() => [car(4, 192, { cab: "left", roof: "exhaust" }), car(200, 192, { roof: "exhaust" })], "A train of two cars with a cab at the front, exhaust stacks on the roof and no pantograph"],
  freight: [() => [loco(4), wagon(92, "container"), wagon(216, "container")], "A locomotive with flat wagons that carry containers"],
  "wagon-container": [() => [wagon(10, "container")], "A flat wagon carrying two containers"],
  "wagon-tank": [() => [wagon(10, "tank")], "A wagon with a round tank"],
  "wagon-open": [() => [wagon(10, "open")], "An open wagon with high sides, filled with bulk"],
  "wagon-covered": [() => [wagon(10, "covered")], "A covered wagon with sliding walls"],
};

function trainPicture(p) {
  const [draw, label] = TRAINS[p.show];
  const wide = p.show.startsWith("wagon-") ? 140 : 400;
  return frame(wide, 126, label, svg("line", { class: "rail", x1: 0, y1: 120, x2: wide, y2: 120 }), draw());
}

/* ------------------------------------------------------------------ elements, panel, interlockings */

const ELEMENTS = {
  points: [() => [
    svg("line", { class: "rail", x1: 10, y1: 110, x2: 230, y2: 110 }), svg("line", { class: "rail", x1: 10, y1: 140, x2: 230, y2: 140 }),
    svg("path", { class: "rail", d: "M70 110 Q150 104 230 60" }), svg("path", { class: "rail", d: "M90 140 Q170 130 230 90" }),
    svg("line", { class: "blade", x1: 70, y1: 112, x2: 130, y2: 110 }), svg("rect", { class: "motor", x: 40, y: 150, width: 30, height: 16, rx: 2 }),
  ], "From above: one track splits into two, with movable blades and a point machine beside it"],
  "buffer-stop": [() => [
    svg("line", { class: "rail", x1: 10, y1: 150, x2: 170, y2: 150 }),
    svg("path", { class: "steel", d: "M150 150 L182 70 L196 70 L196 150" }),
    svg("rect", { class: "beam", x: 140, y: 82, width: 60, height: 22, rx: 3 }), svg("circle", { class: "buffer", cx: 146, cy: 93, r: 7 }),
    svg("rect", { class: "board red", x: 166, y: 30, width: 30, height: 30, rx: 1 }),
  ], "From the side: the end of a track with a steel frame and a beam across it, a red square board above"],
  "level-crossing": [() => [
    svg("rect", { class: "road", x: 80, y: 0, width: 80, height: 170 }),
    svg("line", { class: "rail", x1: 0, y1: 70, x2: 240, y2: 70 }), svg("line", { class: "rail", x1: 0, y1: 100, x2: 240, y2: 100 }),
    svg("g", {}, [0, 1, 2, 3, 4].map((i) => svg("rect", { class: i % 2 ? "stripe white" : "stripe red", x: 84 + i * 13, y: 130, width: 13, height: 8 }))),
    svg("g", {}, [0, 1, 2, 3, 4].map((i) => svg("rect", { class: i % 2 ? "stripe white" : "stripe red", x: 91 + i * 13, y: 32, width: 13, height: 8 }))),
    svg("circle", { class: "lamp red", cx: 70, cy: 138, r: 7 }), svg("circle", { class: "lamp red", cx: 170, cy: 34, r: 7 }),
  ], "From above: a road crosses two tracks; on each side a striped barrier closes half the road, with a red light"],
  balise: [() => [
    svg("line", { class: "rail", x1: 10, y1: 60, x2: 230, y2: 60 }), svg("line", { class: "rail", x1: 10, y1: 120, x2: 230, y2: 120 }),
    ...[30, 70, 110, 150, 190].map((x) => svg("rect", { class: "sleeper", x, y: 50, width: 14, height: 80 })),
    svg("rect", { class: "balise", x: 96, y: 76, width: 50, height: 28, rx: 3 }),
  ], "From above: a track with a flat yellow box lying between the rails"],
  "axle-counter": [() => [
    svg("line", { class: "rail", x1: 10, y1: 120, x2: 230, y2: 120 }),
    svg("rect", { class: "sensor", x: 104, y: 96, width: 30, height: 20, rx: 3 }), svg("circle", { class: "wheel big", cx: 60, cy: 98, r: 22 }),
    svg("path", { class: "arrow", d: "M90 60 H150 M140 52 L150 60 L140 68" }), svg("rect", { class: "box-hut", x: 180, y: 60, width: 40, height: 46, rx: 3 }),
  ], "From the side: a wheel rolls towards a small sensor clamped to the rail; a cable box beside the track"],
  platform: [() => [
    svg("line", { class: "rail", x1: 0, y1: 30, x2: 240, y2: 30 }), svg("line", { class: "rail", x1: 0, y1: 50, x2: 240, y2: 50 }),
    svg("rect", { class: "platform", x: 20, y: 64, width: 200, height: 42, rx: 4 }),
    svg("line", { class: "rail", x1: 0, y1: 120, x2: 240, y2: 120 }), svg("line", { class: "rail", x1: 0, y1: 140, x2: 240, y2: 140 }),
    svg("circle", { class: "person", cx: 90, cy: 85, r: 6 }), svg("circle", { class: "person", cx: 150, cy: 80, r: 6 }),
  ], "From above: a platform with people on it, a track on each side"],
  catenary: [() => [
    svg("line", { class: "rail", x1: 0, y1: 150, x2: 240, y2: 150 }),
    svg("line", { class: "mast", x1: 30, y1: 150, x2: 30, y2: 20 }), svg("line", { class: "mast", x1: 210, y1: 150, x2: 210, y2: 20 }),
    svg("path", { class: "wire", d: "M30 30 Q120 52 210 30" }), svg("line", { class: "wire", x1: 30, y1: 62, x2: 210, y2: 62 }),
    ...[70, 120, 170].map((x) => svg("line", { class: "wire thin", x1: x, y1: 30 + 22 * (1 - ((x - 120) / 90) ** 2), x2: x, y2: 62 })),
  ], "From the side: masts beside a track carry wires above it"],
};

const PANEL = {
  clear: ["clear", "A strip of the panel's track, all its sections dark"],
  occupied: ["occupied", "A strip of the panel's track with one section lit red"],
  locked: ["locked", "A strip of the panel's track with a row of sections lit turquoise"],
  closed: ["closed", "A strip of the panel's track with one section orange and dashed"],
};

function panelPicture(p) {
  const [state, label] = PANEL[p.show];
  const segs = [[20, 80], [86, 160], [166, 240], [246, 320]];
  const cls = (i) => (state === "occupied" && i === 2) || (state === "closed" && i === 1) ? state : state === "locked" && i > 0 ? "locked" : "";
  return frame(340, 90, label, svg("rect", { class: "desk", x: 2, y: 2, width: 336, height: 86, rx: 6 }), segs.map(([a, b], i) => svg("line", { class: `sec ${cls(i)}`, x1: a, y1: 46, x2: b, y2: 46 })), svg("circle", { class: "lamp red", cx: 83, cy: 30, r: 6 }));
}

const INTERLOCKINGS = {
  mechanical: [() => [
    svg("rect", { class: "frame-box", x: 10, y: 110, width: 220, height: 40, rx: 3 }),
    ...[0, 1, 2, 3, 4, 5, 6].map((i) => svg("g", {}, svg("line", { class: "lever", x1: 30 + i * 30, y1: 110, x2: 30 + i * 30 + (i % 3 === 1 ? 14 : 0), y2: 40 }), svg("rect", { class: `handle h${i % 3}`, x: 24 + i * 30 + (i % 3 === 1 ? 14 : 0), y: 30, width: 12, height: 14, rx: 2 }))),
    svg("path", { class: "wire", d: "M20 160 H220" }),
  ], "A row of tall levers in a frame, with coloured handles; wires run below"],
  relay: [() => [
    svg("rect", { class: "desk", x: 6, y: 20, width: 228, height: 120, rx: 6 }),
    svg("line", { class: "sec", x1: 20, y1: 60, x2: 220, y2: 60 }), svg("line", { class: "sec", x1: 20, y1: 100, x2: 220, y2: 100 }), svg("line", { class: "sec", x1: 70, y1: 100, x2: 110, y2: 60 }),
    ...[[40, 60], [120, 60], [180, 100], [60, 100]].map(([x, y]) => svg("rect", { class: "button", x: x - 7, y: y - 7, width: 14, height: 14, rx: 3 })),
    svg("circle", { class: "lamp red", cx: 150, cy: 48, r: 5 }), svg("circle", { class: "lamp green", cx: 80, cy: 88, r: 5 }),
  ], "A desk drawing the station's tracks, with buttons set into the tracks and small lamps"],
  electronic: [() => [
    svg("rect", { class: "monitor", x: 10, y: 20, width: 104, height: 70, rx: 4 }), svg("rect", { class: "monitor", x: 126, y: 20, width: 104, height: 70, rx: 4 }),
    svg("line", { class: "sec thin", x1: 20, y1: 50, x2: 104, y2: 50 }), svg("line", { class: "sec thin", x1: 136, y1: 60, x2: 220, y2: 60 }), svg("line", { class: "sec thin locked", x1: 20, y1: 70, x2: 104, y2: 70 }),
    svg("rect", { class: "keyboard", x: 50, y: 112, width: 120, height: 20, rx: 3 }), svg("rect", { class: "mouse", x: 184, y: 112, width: 16, height: 22, rx: 8 }),
    svg("line", { class: "mast", x1: 62, y1: 90, x2: 62, y2: 102 }), svg("line", { class: "mast", x1: 178, y1: 90, x2: 178, y2: 102 }),
  ], "Two screens showing tracks, with a keyboard and a mouse"],
};

/** Any picture of the tests, from its description. */
export function picture(p) {
  if (p.kind === "signal") return signalPicture(p);
  if (p.kind === "station") return stationPicture(p);
  if (p.kind === "table") return tablePicture(p);
  if (p.kind === "train") return trainPicture(p);
  if (p.kind === "panel") return panelPicture(p);
  const [draw, label] = (p.kind === "element" ? ELEMENTS : INTERLOCKINGS)[p.show];
  return frame(240, 170, label, draw());
}

/** Every picture the tests can show (the browser tests draw each). */
export const ALL_PICTURES = [
  ...STATION.routes.map((r) => ({ kind: "table", route: r.id })),
  { kind: "table", route: STATION.routes[0].id, hide: "kmh" },
  { kind: "station", labels: "all" },
  ...Object.keys(SIGNALS).map((signal) => ({ kind: "signal", signal })),
  ...Object.keys(TRAINS).map((show) => ({ kind: "train", show })),
  ...Object.keys(ELEMENTS).map((show) => ({ kind: "element", show })),
  ...Object.keys(PANEL).map((show) => ({ kind: "panel", show })),
  ...Object.keys(INTERLOCKINGS).map((show) => ({ kind: "interlocking", show })),
];
