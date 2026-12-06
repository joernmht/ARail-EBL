/**
 * The EBL tests: short quizzes a student passes before working in the railway operations lab (EBL),
 * on a phone, mostly the lab's own photos and multiple choice (game/exam/). A proof of concept: the
 * pool grows with every photo the lab adds.
 *
 * - **EBL Bahnsteigkarte** (the platform ticket): finding one's way round the lab's layout. Where on
 *   the layout a photo was taken, and what is to be seen in the lab.
 * - **EBL Führerschein** (the licence), only with a Bahnsteigkarte: the control table of Bf Neustadt as
 *   the signaller's game models it, and what is to be seen at the lab's workplaces.
 *
 * A test is drawn from a pool for each attempt: so many questions of each topic (EXAMS), their options
 * shuffled, all by the seed. The pool is the exam's question bank (web/game/exam/*.json, written by
 * hand, each photo question naming its photo) and the questions made here from data: from the lab's
 * photo map (web/lab-map/data.json: every survey photo with the part of the layout it shows, so that a
 * photo added there is a question here) and from the station of the signaller's game (STATION: its
 * tracks, signals, points and route table, so that they stay true when the station changes).
 *
 * Unlike a mission (mission-design.md) a test has right answers: it checks what a student must know
 * before the exercise, and says why after every answer. Passing gives a ticket (ticket.js).
 * Deterministic and without DOM: the same seed draws the same test.
 * @module arail/game/exam
 */
import { createRng } from "../core/math.js";
import { STATION } from "./signaller.js";

/**
 * The tests: their topics with how many questions each draws, the share needed to pass, and the test
 * that must be passed before (on the same device).
 */
export const EXAMS = {
  bahnsteigkarte: {
    id: "bahnsteigkarte",
    code: "B",
    title: "EBL Bahnsteigkarte",
    sub: "Platform ticket",
    hook: "Before your first exercise in the lab: find your way round the layout. Where was this photo taken, and what is in it?",
    aim: "What you show: you know the parts of the lab's layout from their photos, and what stands where.",
    topics: [
      { id: "places", label: "Where on the layout", count: 8 },
      { id: "lab", label: "In the lab", count: 2 },
    ],
    pass: 0.8,
    needs: null,
    bank: "bahnsteigkarte.json",
  },
  fuehrerschein: {
    id: "fuehrerschein",
    code: "F",
    title: "EBL Führerschein",
    sub: "Licence for the interlocking",
    hook: "Before you work the panel of Bf Neustadt: its control table, and the lab around you.",
    aim: "What you show: you can read the control table of Bf Neustadt, and you know the lab's workplaces.",
    topics: [
      { id: "tables", label: "Control table", count: 6 },
      { id: "lab", label: "In the lab", count: 2 },
    ],
    pass: 0.85,
    needs: "bahnsteigkarte",
    bank: "fuehrerschein.json",
  },
};

/**
 * The kinds of pictures a question can show (drawn by game/exam/pictures.js): a photo of the lab's
 * photo map (`photo`: its id; `mark`: [x, y, r] as shares of the photo's width and height, a ring
 * round what the question is about), the plan of Bf Neustadt, a row of its control table.
 */
export const PICTURE_KINDS = ["photo", "station", "table"];

/** Signs written in the control table for a point's position. */
export const POSITION_TEXT = { "+": "+ straight", "-": "− diverging" };

/** A route as people say it: "A → G2". */
export const routeName = (r) => `${r.from} → ${r.to}`;

/** The speed of a route in km/h, rounded as the control table writes it. */
export const routeKmh = (r) => Math.round(r.speed * 3.6);

/** Whether two routes can be set at the same time: they share no section. */
export const compatible = (a, b) => !a.sections.some((s) => b.sections.includes(s));

/** The track or line where a route ends, as a phrase. */
function whereTo(to, station) {
  return to === station.west || to === station.east ? `out to ${to}` : `into track ${to}`;
}

/** Options with the right one first (they are shuffled when a test is drawn), without repeats. */
function opts(right, ...wrong) {
  const seen = new Set([JSON.stringify(right)]), out = [right];
  for (const w of wrong.flat()) {
    const k = JSON.stringify(w);
    if (w == null || seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

/** A point's positions in a route as the control table writes them: "W1 −, W2 −, W3 +". */
const pointsText = (points) => Object.entries(points).map(([w, p]) => `${w} ${p === "+" ? "+" : "−"}`).join(", ");

/**
 * The questions made from a station of the signaller's game: its route table (topic `tables`).
 * @param {typeof STATION} [station]
 * @returns {object[]} questions in the bank's shape (the right option first)
 */
export function stationQuestions(station = STATION) {
  const out = [], routes = station.routes;
  const entries = Object.entries(station.signals).filter(([, s]) => s.kind === "entry");
  const sideOf = (id) => (station.signals[id].dir > 0 ? station.west : station.east);

  // --- Führerschein: the control table
  for (const r of routes) {
    const name = routeName(r), others = routes.filter((o) => o !== r);
    const near = [...others.filter((o) => o.from === r.from), ...others.filter((o) => o.to === r.to), ...others];
    out.push({
      id: `gen-lit-${r.id}`, topic: "tables", text: "Which route is set and locked?",
      picture: { kind: "station", highlight: { route: r.id }, labels: "signals" },
      options: opts(name, near.map(routeName)).slice(0, 4),
      why: `The route runs from signal ${r.from} ${whereTo(r.to, station)}: ${r.sections.length} sections, ${Object.keys(r.points).length ? `points ${pointsText(r.points)}` : "no points"}.`,
    });
    const ws = Object.keys(r.points);
    if (ws.length >= 2) {
      const flip = (keys) => Object.fromEntries(ws.map((w) => [w, keys.includes(w) ? (r.points[w] === "+" ? "-" : "+") : r.points[w]]));
      out.push({
        id: `gen-points-${r.id}`, topic: "tables", text: `In which positions does the control table put the points of route ${name}?`,
        picture: { kind: "station", labels: "all" },
        options: opts(pointsText(r.points), pointsText(flip([ws[0]])), pointsText(flip([ws[ws.length - 1]])), pointsText(flip(ws)), pointsText(flip([ws[1]]))).slice(0, 4),
        why: `${name}: ${pointsText(r.points)} (+ straight, − diverging). Read it in the plan: follow the track from signal ${r.from} ${whereTo(r.to, station)}.`,
      });
    }
    // a cell of the control table left empty
    const w = ws.find((x) => r.points[x] === "-") ?? ws[0];
    if (w) {
      out.push({
        id: `gen-cell-${r.id}`, topic: "tables", text: `What belongs in the empty cell of the control table, at ${w}?`,
        picture: { kind: "table", route: r.id, hide: w },
        options: opts(POSITION_TEXT[r.points[w]], POSITION_TEXT[r.points[w] === "+" ? "-" : "+"], "Nothing: the point is not in this route"),
        why: `Route ${name} runs through ${w} ${r.points[w] === "+" ? "straight (+)" : "diverging (−)"}. A point the route does not touch is left empty in its row.`,
      });
    }
    const kmh = routeKmh(r);
    out.push({
      id: `gen-speed-${r.id}`, topic: "tables", text: `How fast may a train run through route ${name}, by the control table?`,
      picture: { kind: "table", route: r.id, hide: "kmh" },
      options: opts(`${kmh} km/h`, ["40 km/h", "60 km/h", "100 km/h", "160 km/h"]).slice(0, 4),
      why: `${name}: ${kmh} km/h. ${Object.values(r.points).includes("-") ? "A route through diverging points is slower than one straight through." : "Straight through every point it allows the line's speed."}`,
    });
    const ok = others.filter((o) => compatible(r, o)), bad = others.filter((o) => !compatible(r, o));
    if (ok.length && bad.length >= 3) {
      out.push({
        id: `gen-together-${r.id}`, topic: "tables", text: `Route ${name} is set and locked. Which of these routes can be set at the same time?`,
        picture: { kind: "station", highlight: { route: r.id }, labels: "signals" },
        options: opts(routeName(ok[0]), bad.slice(0, 3).map(routeName)),
        why: `Two routes can be set together only when they share no section: ${routeName(ok[0])} does not touch ${name}; the others run over its sections or points.`,
      });
    }
  }
  for (const [id] of entries) {
    for (const r of routes.filter((x) => x.from === id)) {
      out.push({
        id: `gen-start-${r.id}`, topic: "tables", text: `A train from ${sideOf(id)} is to go into track ${r.to}. At which signal does its route start?`,
        picture: { kind: "station", labels: "tracks" },
        options: opts(id, entries.map(([e]) => e).filter((e) => e !== id), Object.entries(station.signals).filter(([, s]) => s.section === r.sections.at(-1)).map(([e]) => e)).slice(0, 4),
        why: `A route starts at the signal before which the train stands: trains from ${sideOf(id)} stand at entry signal ${id}.`,
      });
    }
  }
  return out;
}

/**
 * The questions made from the lab's photo map: for every survey photo, where on the layout it was
 * taken (topic `places`). The wrong answers are other parts of the layout, none that shares the first
 * word of the right one ("Adorf" and "Adorf east and test track" are never offered together).
 * @param {{photos: {id: string, place: string, time?: string}[]}} [labMap]
 * @returns {object[]}
 */
export function photoQuestions(labMap) {
  const photos = (labMap?.photos ?? []).filter((p) => p.place && /^\d+$/.test(p.id));
  const places = [...new Set(photos.map((p) => p.place))].sort();
  const first = (place) => place.split(/[\s:,]/)[0];
  return photos.map((p, i) => {
    const others = places.filter((q) => first(q) !== first(p.place));
    // three other places, spread over the list; with few places a stride of 3 would come back to the same one
    const n = others.length, stride = [3, 1].find((d) => new Set([0, d, 2 * d].map((x) => x % n)).size === 3) ?? 1;
    const wrong = [0, 1, 2].map((k) => others[(i + k * stride) % n]);
    return {
      id: `photo-where-${p.id}`, topic: "places", text: "Where on the layout was this photo taken?",
      picture: { kind: "photo", photo: p.id },
      options: opts(p.place, wrong).slice(0, 4),
      why: `This is ${p.place}${p.time ? `, photographed in the lab's survey at ${p.time}` : ""}. The lab's photo map shows every photo where it was taken.`,
    };
  }).filter((q) => q.options.length >= 3);
}

/**
 * Check a question bank and the questions made from data: every question has a known topic of its
 * exam, two to five options, an answer among them, a reason, known pictures (a photo of the photo map);
 * no id twice.
 * @param {{questions: object[]}} bank
 * @param {string} examId
 * @param {{photos: object[]}} labMap - the lab's photo map
 * @returns {string[]} the problems (empty: fine)
 */
export function validateBank(bank, examId, labMap) {
  const exam = EXAMS[examId], problems = [];
  if (!exam) return [`unknown exam ${examId}`];
  const topics = new Set(exam.topics.map((t) => t.id)), seen = new Set();
  const qs = poolOf(examId, bank, labMap);
  for (const q of qs) {
    const at = q.id ?? "(no id)";
    if (!q.id) problems.push("a question has no id");
    else if (seen.has(q.id)) problems.push(`${at}: id twice`);
    seen.add(q.id);
    if (!topics.has(q.topic)) problems.push(`${at}: unknown topic ${q.topic}`);
    if (!q.text) problems.push(`${at}: no text`);
    if (!q.why) problems.push(`${at}: no reason (why)`);
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 5) problems.push(`${at}: needs 2 to 5 options`);
    const a = q.answer ?? 0;
    if (!Number.isInteger(a) || a < 0 || a >= (q.options?.length ?? 0)) problems.push(`${at}: the answer is not an option`);
    const keys = (q.options ?? []).map((o) => JSON.stringify(o));
    if (new Set(keys).size !== keys.length) problems.push(`${at}: an option twice`);
    for (const p of [q.picture, ...(q.options ?? []).map((o) => o?.picture)].filter(Boolean)) {
      const bad = pictureProblem(p, labMap);
      if (bad) problems.push(`${at}: ${bad}`);
    }
  }
  for (const t of exam.topics) {
    const n = qs.filter((q) => q.topic === t.id).length;
    if (n < t.count * 2) problems.push(`topic ${t.id}: ${n} questions for ${t.count} drawn; at least twice as many are needed`);
  }
  return problems;
}

/** What is wrong with a picture, or null. */
export function pictureProblem(p, labMap, station = STATION) {
  if (!PICTURE_KINDS.includes(p.kind)) return `unknown picture ${p.kind}`;
  if (p.kind === "photo") {
    if (!labMap?.photos?.some((x) => x.id === p.photo)) return `no photo ${p.photo} in the photo map`;
    const m = p.mark;
    return m && !(m.length === 3 && m.every((v) => v >= 0 && v <= 1)) ? `photo ${p.photo}: a mark is [x, y, r] as shares of the photo` : null;
  }
  if (p.kind === "table") {
    const r = station.routes.find((x) => x.id === p.route);
    if (!r) return `unknown route ${p.route}`;
    return p.hide && p.hide !== "kmh" && !r.points[p.hide] ? `${p.hide} is not in route ${p.route}` : null;
  }
  if (p.kind === "station") {
    const h = p.highlight ?? {};
    if (h.route && !station.routes.some((r) => r.id === h.route)) return `unknown route ${h.route}`;
    if (h.signal && !station.signals[h.signal]) return `unknown signal ${h.signal}`;
    if (h.point && !station.points[h.point]) return `unknown point ${h.point}`;
    if (h.track && !Object.values(station.sections).some((s) => s.track === h.track)) return `unknown track ${h.track}`;
  }
  return null;
}

/**
 * The whole pool of an exam: its bank's questions and those made from data for its topics. A bank's
 * `not_where` lists photos that make no "where" question (one that shows another place's sign, say).
 */
export function poolOf(examId, bank, labMap) {
  const topics = new Set(EXAMS[examId].topics.map((t) => t.id)), skip = new Set(bank?.not_where ?? []);
  const made = [...stationQuestions(), ...photoQuestions(labMap)].filter((q) => topics.has(q.topic) && !skip.has(q.picture?.photo));
  return [...(bank?.questions ?? []), ...made];
}

/** Shuffle a copy (Fisher–Yates) with a random number generator. */
function shuffled(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Draw a test: so many questions of each topic, made questions and written ones alike, in an order
 * that mixes the topics; each question's options shuffled, its answer moved with them.
 * @param {string} examId
 * @param {{questions: object[]}} bank
 * @param {number} seed
 * @param {{photos: object[]}} labMap - the lab's photo map
 * @returns {{exam: string, seed: number, questions: object[]}} each question with `options`, `answer` (index), `topic`
 */
export function drawTest(examId, bank, seed, labMap) {
  const exam = EXAMS[examId], rng = createRng(seed), pool = poolOf(examId, bank, labMap), picked = [];
  for (const t of exam.topics) {
    // questions made from the route table of one kind (gen-points-…) at most a third of the topic's, so a test is not five times the same question
    const kinds = new Map(), most = Math.ceil(t.count / 3);
    for (const q of shuffled(pool.filter((x) => x.topic === t.id), rng)) {
      if (picked.filter((p) => p.topic === t.id).length >= t.count) break;
      const kind = /^gen-/.test(q.id) ? q.id.split("-").slice(0, 2).join("-") : null;
      if (kind && (kinds.get(kind) ?? 0) >= most) continue;
      if (kind) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      picked.push(q);
    }
  }
  const questions = shuffled(picked, rng).map((q) => {
    const order = shuffled(q.options.map((_, i) => i), rng);
    return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer ?? 0) };
  });
  return { exam: examId, seed, questions };
}

/** How many right answers pass a test of so many questions. */
export const passMark = (examId, total) => Math.ceil(EXAMS[examId].pass * total - 1e-9);

/**
 * Score a test: right answers, passed or not, and how each topic went.
 * @param {{exam: string, questions: object[]}} test
 * @param {(number | null)[]} answers - the option chosen for each question
 * @returns {{right: number, total: number, need: number, passed: boolean, topics: {id: string, label: string, right: number, total: number}[], wrong: number[]}}
 */
export function scoreTest(test, answers) {
  const exam = EXAMS[test.exam], total = test.questions.length, wrong = [];
  let right = 0;
  test.questions.forEach((q, i) => (answers[i] === q.answer ? right++ : wrong.push(i)));
  const topics = exam.topics.map((t) => {
    const idx = test.questions.map((q, i) => (q.topic === t.id ? i : -1)).filter((i) => i >= 0);
    return { id: t.id, label: t.label, right: idx.filter((i) => answers[i] === test.questions[i].answer).length, total: idx.length };
  });
  const need = passMark(test.exam, total);
  return { right, total, need, passed: right >= need, topics, wrong };
}
