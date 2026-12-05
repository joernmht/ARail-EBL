// The pictures of the EBL tests (game/exam/): a question's picture or an option's, from its description
// (PICTURE_KINDS of arail/game/exam.js): a photo of the lab from its photo map (web/lab-map/), with a
// ring round what the question is about; the plan of Bf Neustadt with a route, track, signal or point
// lit; a row of its control table. A picture is described for screen readers by what it shows, never
// by the answer it is about.
import { routeKmh } from "../../arail/game/exam.js";
import { STATION } from "../../arail/game/signaller.js";
import { h } from "../../app/ui.js";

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
  return frame(X(X1) + 30, Y(3) + 46, stationText(p, station), out);
}

/**
 * The plan of the station in words, for who cannot see it: what is lit or ringed, said by where it lies
 * and never by a name the picture does not write (the name is what a question asks for), then the
 * names the picture writes, each with its place.
 * @param {{highlight?: {route?: string, track?: string, signal?: string, point?: string}, labels?: string}} p
 * @returns {string}
 */
export function stationText(p, station = STATION) {
  const hl = p.highlight ?? {}, show = p.labels ?? "all";
  const want = (k) => show === "all" || show === k;
  const tracks = Object.values(station.sections).filter((s) => s.track).sort((a, b) => a.draw[0][0][1] - b.draw[0][0][1]);
  const nth = tracks.length === 3 ? ["top", "middle", "bottom"] : tracks.map((_, i) => `${i + 1}.`);
  // a platform track by its place in the plan
  const placeOf = (track) => `the ${nth[tracks.findIndex((s) => s.track === track)]} of the ${tracks.length} platform tracks`;
  const trackOf = (sec) => station.sections[sec].track;
  // a signal by its place: an entry signal at an end of the station, an exit signal at an end of its track
  const signalPlace = (id) => {
    const g = station.signals[id];
    return g.kind === "entry" ? `at the ${g.dir > 0 ? "left" : "right"} end of the station` : `at the ${g.dir > 0 ? "right" : "left"} end of ${placeOf(trackOf(g.section))}`;
  };
  const route = hl.route ? station.routes.find((r) => r.id === hl.route) : null;
  const parts = [];
  if (route) {
    const g = station.signals[route.from], ws = Object.values(route.points), turned = ws.filter((x) => x !== "+").length;
    const over = ws.length ? `over ${ws.length} ${ws.length === 1 ? "point" : "points"}, ${turned ? `${turned} of them diverging` : "all straight"}` : "over no points";
    const to = tracks.some((s) => s.track === route.to) ? `into ${placeOf(route.to)}` : `out to the ${g.dir > 0 ? "right" : "left"}${show !== "none" ? `, towards ${route.to}` : ""}`;
    parts.push(`A route is lit, its signal green: from ${show !== "none" ? `signal ${route.from}` : "the signal"} ${signalPlace(route.from)}, ${over}, ${to}`);
  } else if (hl.track) parts.push(`One track is lit: ${placeOf(hl.track)}`);
  else if (hl.signal) parts.push(`One signal is ringed: the ${station.signals[hl.signal].kind} signal ${signalPlace(hl.signal)}`);
  else if (hl.point) {
    const xs = Object.entries(station.points).sort((a, b) => a[1].at[0] - b[1].at[0]).map(([id]) => id);
    parts.push(`One point is ringed: ${hl.point}, point ${xs.indexOf(hl.point) + 1} of ${xs.length} from the left`);
  }
  if (show !== "none") parts.push(`${station.west} is to the left, ${station.east} to the right`);
  // the tracks' names: all of them, or beside a lit track those of the others
  const named = tracks.filter((s) => want("tracks") || (hl.track && hl.track !== s.track && show !== "none"));
  if (named.length === tracks.length) parts.push(`The platform tracks from the top: ${tracks.map((s) => s.track).join(", ")}`);
  else if (named.length) parts.push(`The other tracks are named: ${named.map((s) => `${s.track} (${nth[tracks.indexOf(s)]})`).join(", ")}`);
  if (want("platforms")) parts.push("Platform 1 lies below the bottom track, platform 2 between the two upper tracks");
  if (want("signals")) {
    const of = (kind, dir) => Object.entries(station.signals).filter(([, g]) => g.kind === kind && g.dir === dir).sort((a, b) => a[1].at[1] - b[1].at[1]).map(([id]) => id);
    const entry = [[1, "left"], [-1, "right"]].flatMap(([dir, end]) => of("entry", dir).map((id) => `${id} at the ${end} end`));
    const exits = [[1, "right"], [-1, "left"]].map(([dir, end]) => [of("exit", dir), end]).filter(([ids]) => ids.length)
      .map(([ids, end]) => `at the ${end} end of the tracks ${ids.map((id) => `${id} (${nth[tracks.findIndex((s) => s.track === trackOf(station.signals[id].section))]})`).join(", ")}`);
    parts.push(`Entry signals: ${entry.join(", ")}`, `Exit signals: ${exits.join("; ")}`);
  }
  if (show === "all") parts.push(`The points from the left: ${Object.entries(station.points).sort((a, b) => a[1].at[0] - b[1].at[0]).map(([id]) => id).join(", ")}`);
  return `The plan of ${station.name}. ${parts.join(". ")}.`;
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

/* ------------------------------------------------------------------ photos */

/** The lab's photo map (web/lab-map/data.json) and the way from this page to it, set once it is loaded. */
let LAB = { photos: [] }, LAB_BASE = "../../lab-map/";

/** Tell the pictures where the lab's photos are. */
export function usePhotos(labMap, base = LAB_BASE) {
  LAB = labMap ?? { photos: [] };
  LAB_BASE = base;
}

/** The address of a photo of the photo map. */
export function photoSrc(id) {
  const ph = LAB.photos.find((x) => x.id === id);
  return ph ? new URL(ph.image, new URL(LAB_BASE, location.href)).href : "";
}

/** A photo of the lab, with a ring round `mark` ([x, y, r] as shares of its width and height). */
function photoPicture(p) {
  const ring = p.mark ? h("span", { class: "photo-ring", "aria-hidden": "true", style: { left: `${p.mark[0] * 100}%`, top: `${p.mark[1] * 100}%`, width: `${p.mark[2] * 200}%`, aspectRatio: "1" } }) : null;
  return h("div", { class: "pic photo", role: "img", "aria-label": p.alt ?? `A photo of the lab${p.mark ? ", with a ring round one spot" : ""}` },
    h("img", { src: photoSrc(p.photo), alt: "", decoding: "async", loading: "eager", draggable: "false" }),
    ring);
}

/** Any picture of the tests, from its description. */
export function picture(p) {
  if (p.kind === "photo") return photoPicture(p);
  if (p.kind === "station") return stationPicture(p);
  return tablePicture(p);
}

/** Pictures of every kind the tests can show, with a photo of the map (the browser tests draw each). */
export function allPictures(labMap = LAB) {
  return [
    ...STATION.routes.map((r) => ({ kind: "table", route: r.id })),
    { kind: "table", route: STATION.routes[0].id, hide: "kmh" },
    { kind: "station", labels: "all" },
    ...STATION.routes.map((r) => ({ kind: "station", highlight: { route: r.id }, labels: "signals" })),
    ...labMap.photos.slice(0, 3).map((ph) => ({ kind: "photo", photo: ph.id, mark: [0.5, 0.5, 0.1] })),
  ];
}
