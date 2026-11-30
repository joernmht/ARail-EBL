/**
 * The EBL tests: short quizzes a student passes before working in the railway operations lab (EBL),
 * mostly pictures and multiple choice, played on a phone (game/exam/).
 *
 * - **EBL Bahnsteigkarte** (the platform ticket): the stations and their connections, the control
 *   technology, the basic elements of the railway and the train types.
 * - **EBL Führerschein** (the licence), only with a Bahnsteigkarte: the control table of Bf Neustadt,
 *   the signals, the rules of signalling and what to do when something fails.
 *
 * A test is drawn from a pool for each attempt: so many questions of each topic (EXAMS), their options
 * shuffled, all by the seed. The pool is the exam's question bank (web/game/exam/*.json, written by
 * hand) and the questions made here from data: from the station of the signaller's game (STATION:
 * its tracks, signals, points and route table, so that they stay true when the station changes) and
 * from the catalogue of signals (SIGNALS). Questions on the lab itself come from what ARail knows of it
 * (its layouts and guides), not from the lab's own documents.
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
    hook: "Before your first exercise in the lab: where the stations are, how they are worked, what is on the tracks and what runs on them.",
    aim: "What you show: you can find your way round the lab's layout, tell the interlockings apart, name the elements of the railway and the trains.",
    topics: [
      { id: "stations", label: "Stations and lines", count: 4 },
      { id: "control", label: "Control technology", count: 3 },
      { id: "elements", label: "Basic elements", count: 3 },
      { id: "trains", label: "Train types", count: 2 },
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
    hook: "Before you work the panel: the control table, every signal, the rules that keep trains apart, and what to do when something fails.",
    aim: "What you show: you can read the control table of Bf Neustadt, name every signal and what it tells the driver, and handle a failed signal, a section shown occupied and a point that does not move.",
    topics: [
      { id: "tables", label: "Control table", count: 5 },
      { id: "signals", label: "Signals", count: 6 },
      { id: "rules", label: "Signalling rules", count: 5 },
      { id: "problems", label: "When something fails", count: 4 },
    ],
    pass: 0.85,
    needs: "bahnsteigkarte",
    bank: "fuehrerschein.json",
  },
};

/** The kinds of pictures a question can show (drawn by game/exam/pictures.js). */
export const PICTURE_KINDS = ["signal", "station", "table", "train", "element", "panel", "interlocking"];

/**
 * The signals a picture can show, with their name, German name and what they tell the driver (after
 * the German signalling rules, Ril 301, simplified for teaching). `light`: a light signal, `form`: a
 * semaphore, `board`: a sign. Ids with a number (zs3-6) show that speed in tens of km/h.
 */
export const SIGNALS = {
  hp0: { name: "Hp 0", de: "Halt", look: "light", meaning: "Stop." },
  hp1: { name: "Hp 1", de: "Fahrt", look: "light", meaning: "Proceed, at the speed of the line." },
  hp2: { name: "Hp 2", de: "Langsamfahrt", look: "light", meaning: "Proceed slowly: 40 km/h through the points ahead, unless a speed indicator says another speed." },
  vr0: { name: "Vr 0", de: "Halt erwarten", look: "light", meaning: "Expect stop at the next main signal." },
  vr1: { name: "Vr 1", de: "Fahrt erwarten", look: "light", meaning: "Expect proceed at the next main signal." },
  ks1: { name: "Ks 1", de: "Fahrt", look: "light", meaning: "Proceed; the next main signal shows proceed too." },
  "ks1-flash": { name: "Ks 1 flashing", de: "Fahrt, Geschwindigkeitsbeschränkung erwarten", look: "light", meaning: "Proceed; expect a speed limit at the next main signal, shown by the speed pre-indicator below." },
  ks2: { name: "Ks 2", de: "Halt erwarten", look: "light", meaning: "Proceed; expect stop at the next main signal." },
  zs1: { name: "Zs 1", de: "Ersatzsignal", look: "light", meaning: "Pass the main signal at stop or failed without a written order; at most 40 km/h through the points behind it." },
  zs7: { name: "Zs 7", de: "Vorsichtsignal", look: "light", meaning: "Pass the main signal at stop and drive on sight: be able to stop before any obstacle." },
  sh0: { name: "Sh 0", de: "Halt! Fahrverbot", look: "light", meaning: "Stop: no shunting movement beyond this signal." },
  sh1: { name: "Sh 1", de: "Fahrverbot aufgehoben", look: "light", meaning: "The shunting movement may pass." },
  "hp0-sh1": { name: "Hp 0 with Sh 1", de: "Halt, Rangierfahrt erlaubt", look: "light", meaning: "Stop for trains; a shunting movement may pass." },
  "zs3-6": { name: "Zs 3", de: "Geschwindigkeitsanzeiger", look: "light", meaning: "From this signal on, at most 60 km/h through the points: the number times ten." },
  "zs3v-6": { name: "Zs 3v", de: "Geschwindigkeitsvoranzeiger", look: "light", meaning: "Expect at most 60 km/h from the next main signal on." },
  "lf7-6": { name: "Lf 7", de: "Geschwindigkeitssignal", look: "board", meaning: "From here a permanent limit of 60 km/h on the line." },
  "lf6-6": { name: "Lf 6", de: "Geschwindigkeits-Ankündesignal", look: "board", meaning: "Expect a permanent limit of 60 km/h on the line ahead." },
  sh2: { name: "Sh 2", de: "Schutzhaltsignal", look: "board", meaning: "Stop: the end of a track or a track closed." },
  ra12: { name: "Ra 12", de: "Grenzzeichen", look: "board", meaning: "Clearance point: a vehicle standing beyond it may be hit by movements on the other track." },
  "form-hp0": { name: "Hp 0 (semaphore)", de: "Halt", look: "form", meaning: "Stop." },
  "form-hp1": { name: "Hp 1 (semaphore)", de: "Fahrt", look: "form", meaning: "Proceed, at the speed of the line." },
  "form-hp2": { name: "Hp 2 (semaphore)", de: "Langsamfahrt", look: "form", meaning: "Proceed slowly: 40 km/h through the points ahead, unless a speed indicator says another speed." },
};

/**
 * Signals whose meanings overlap (Ks 2 tells what Vr 0 tells, Hp 0 stops as Sh 0 does): never offered
 * as the wrong meaning of each other.
 */
export const SIGNAL_TWINS = [["hp0", "form-hp0", "sh0", "sh2"], ["hp1", "form-hp1", "ks1", "vr1"], ["sh1", "hp0-sh1"], ["ks2", "vr0"], ["hp2", "form-hp2"], ["zs3v-6", "ks1-flash"], ["lf7-6", "zs3-6"]];

/** Whether two signals' meanings overlap. */
const twins = (a, b) => SIGNAL_TWINS.some((g) => g.includes(a) && g.includes(b));

/** What the other pictures can show (the kinds besides signal, station and table). */
export const PICTURES = {
  train: ["ic", "re", "emu", "dmu", "freight", "wagon-container", "wagon-tank", "wagon-open", "wagon-covered"],
  element: ["points", "buffer-stop", "level-crossing", "balise", "axle-counter", "platform", "catenary"],
  panel: ["clear", "occupied", "locked", "closed"],
  interlocking: ["mechanical", "relay", "electronic"],
};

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
 * The questions made from a station of the signaller's game: its tracks, signals and route table.
 * Topic `tables` for the Führerschein, `stations` and `elements` for the Bahnsteigkarte.
 * @param {typeof STATION} [station]
 * @returns {object[]} questions in the bank's shape (the right option first)
 */
export function stationQuestions(station = STATION) {
  const out = [], routes = station.routes, by = (id) => routes.find((r) => r.id === id);
  const tracks = [...new Set(Object.values(station.sections).filter((s) => s.track).map((s) => s.track))];
  const platformOf = (t) => Object.values(station.sections).find((s) => s.track === t)?.platform;
  const entries = Object.entries(station.signals).filter(([, s]) => s.kind === "entry");
  const sideOf = (id) => (station.signals[id].dir > 0 ? station.west : station.east);
  const outTo = (id) => (station.signals[id].dir > 0 ? station.east : station.west);

  // --- Bahnsteigkarte: where things are
  out.push({
    id: "gen-west", topic: "stations", text: `The panel of ${station.name} shows west on the left. Which station lies at its west end?`,
    picture: { kind: "station", labels: "none" },
    options: opts(station.west, station.east, "Waldhof", "Adorf"),
    why: `${station.west} lies west of ${station.name}, ${station.east} east of it: the line runs ${station.west} – ${station.name.replace(/^Bf /, "")} – ${station.east}.`,
  });
  for (const t of tracks) {
    const p = platformOf(t), mates = tracks.filter((u) => platformOf(u) === p);
    out.push({
      id: `gen-track-${t}`, topic: "stations", text: "Which track is lit?",
      picture: { kind: "station", highlight: { track: t }, labels: "none" },
      options: opts(t, tracks.filter((u) => u !== t)),
      why: `${t} lies at platform ${p}${mates.length > 1 ? `, which it shares with ${mates.filter((u) => u !== t).join(" and ")} (an island platform)` : ""}.`,
    });
  }
  const shared = [...new Set(tracks.map(platformOf))].map((p) => [p, tracks.filter((t) => platformOf(t) === p)]).find(([, ts]) => ts.length > 1);
  if (shared) {
    const [p, ts] = shared;
    out.push({
      id: "gen-island", topic: "stations", text: `Which tracks lie at platform ${p}, the island platform?`,
      picture: { kind: "station", labels: "platforms" },
      options: opts(ts.join(" and "), tracks.filter((t) => !ts.includes(t)).map((t) => `${t} and ${ts[0]}`), `${tracks[0]} only`),
      why: `An island platform has tracks on both sides: at platform ${p} these are ${ts.join(" and ")}.`,
    });
  }
  for (const [id] of entries) {
    out.push({
      id: `gen-entry-${id}`, topic: "elements", text: "What is the signal that is lit?",
      picture: { kind: "station", highlight: { signal: id }, labels: "tracks" },
      options: opts(`The entry signal from ${sideOf(id)}`, `The exit signal to ${sideOf(id)}`, `The entry signal from ${outTo(id)}`, `A distant signal for ${sideOf(id)}`),
      why: `Signal ${id} stands where the line from ${sideOf(id)} enters the station: an entry signal (Einfahrsignal). Exit signals (Ausfahrsignale) stand at the end of the platform tracks.`,
    });
  }
  const startTrack = (r) => station.sections[station.signals[r.from].section]?.track;
  const noWest = tracks.filter((t) => !routes.some((r) => r.to === station.west && startTrack(r) === t));
  if (noWest.length === 1) {
    out.push({
      id: "gen-no-west", topic: "stations", text: `From which track can no train leave towards ${station.west}?`,
      picture: { kind: "station", labels: "tracks" },
      options: opts(noWest[0], tracks.filter((t) => t !== noWest[0])),
      why: `${noWest[0]} has no exit signal towards ${station.west}: its trains leave only towards ${station.east}.`,
    });
  }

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
 * The questions made from the catalogue of signals: a picture and what it tells, and the other way.
 * @returns {object[]}
 */
export function signalQuestions() {
  const out = [], ids = Object.keys(SIGNALS);
  const others = (id, n, same) => ids.filter((o) => o !== id && !twins(o, id) && SIGNALS[o].meaning !== SIGNALS[id].meaning && (!same || SIGNALS[o].look === SIGNALS[id].look)).slice(0, n);
  // the distractors are the signals nearest in the list: ones of the same kind, to be told apart
  const near = (id, n, same = true) => {
    const i = ids.indexOf(id), pool = others(id, ids.length, same);
    return pool.sort((a, b) => Math.abs(ids.indexOf(a) - i) - Math.abs(ids.indexOf(b) - i)).slice(0, n);
  };
  for (const [id, s] of Object.entries(SIGNALS)) {
    out.push({
      id: `sig-what-${id}`, topic: "signals", text: "What does this signal tell the driver?",
      picture: { kind: "signal", signal: id },
      options: opts(s.meaning, near(id, 3, false).map((o) => SIGNALS[o].meaning)),
      why: `${s.name} (${s.de}): ${s.meaning}`,
    });
    if (s.look !== "form") {
      out.push({
        id: `sig-which-${id}`, topic: "signals", text: `Which picture shows ${s.name} (${s.de})?`,
        options: opts({ picture: { kind: "signal", signal: id }, text: s.name }, near(id, 3).map((o) => ({ picture: { kind: "signal", signal: o }, text: SIGNALS[o].name }))),
        why: `${s.name}: ${s.meaning}`,
      });
    }
  }
  return out;
}

/**
 * Check a question bank and the questions made from data: every question has a known topic of its
 * exam, two to five options, an answer among them, a reason, known pictures; no id twice.
 * @param {{questions: object[]}} bank
 * @param {string} examId
 * @returns {string[]} the problems (empty: fine)
 */
export function validateBank(bank, examId) {
  const exam = EXAMS[examId], problems = [];
  if (!exam) return [`unknown exam ${examId}`];
  const topics = new Set(exam.topics.map((t) => t.id)), seen = new Set();
  const qs = poolOf(examId, bank);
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
      const bad = pictureProblem(p);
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
export function pictureProblem(p, station = STATION) {
  if (!PICTURE_KINDS.includes(p.kind)) return `unknown picture ${p.kind}`;
  if (p.kind === "signal") return SIGNALS[p.signal] ? null : `unknown signal ${p.signal}`;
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
    return null;
  }
  return PICTURES[p.kind].includes(p.show) ? null : `unknown ${p.kind} picture ${p.show}`;
}

/** The whole pool of an exam: its bank's questions and those made from data for its topics. */
export function poolOf(examId, bank) {
  const topics = new Set(EXAMS[examId].topics.map((t) => t.id));
  const made = [...stationQuestions(), ...signalQuestions()].filter((q) => topics.has(q.topic));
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
 * @returns {{exam: string, seed: number, questions: object[]}} each question with `options`, `answer` (index), `topic`
 */
export function drawTest(examId, bank, seed) {
  const exam = EXAMS[examId], rng = createRng(seed), pool = poolOf(examId, bank), picked = [];
  for (const t of exam.topics) {
    // made questions of one kind (gen-points-…, sig-what-…) at most a third of the topic's, so a test is not five times the same question
    const kinds = new Map(), most = Math.ceil(t.count / 3);
    for (const q of shuffled(pool.filter((x) => x.topic === t.id), rng)) {
      if (picked.filter((p) => p.topic === t.id).length >= t.count) break;
      const kind = /^(gen|sig)-/.test(q.id) ? q.id.split("-").slice(0, 2).join("-") : null;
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
