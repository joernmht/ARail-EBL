/**
 * The game of the signaller in an electronic interlocking (Fahrdienstleiter/in im ESTW), "On
 * trial": the morning of the signaller's game (08:00 to 08:40 at Bf Neustadt) with automatic route
 * setting (Zuglenkung) on trial. A program sets the routes; the signaller supervises it.
 *
 * The program is one system among six (the landscape of arail/software/neustadt.js): the
 * interlocking reports which sections are occupied, the train describer steps the train numbers
 * on, the timetable system releases a request for each train before it is expected, the route
 * setting asks the interlocking for a route, and the interlocking sets it or refuses. Every
 * message takes its time, and every system can fail. The route setting is a slot
 * (arail/software/slots.js): two programs of ARail can fill it (by the timetable; first come,
 * first served, after the dispatcher of tc49), and so can a program from outside.
 *
 * What the player decides: how early a route is released (a number: too late, and a train that
 * comes earlier than announced brakes; too early, and the route of a train that comes late holds
 * its track), which program takes the morning once the intercity is announced late, and from then
 * on, by their own timing on the table: take a train out of the program and set its routes by
 * hand, cancel a route that stands for a train that does not come, switch the program off, have a
 * system restarted. The panel shows what the software believes; the table shows the trains.
 *
 * Three people count what comes of it, and want different things: the program's product owner
 * (hands off: a trial run by hand says nothing), the train dispatcher (the trains on time), the
 * station supervisor on the platform (the trains where the display says, the connections kept).
 * Their patience falls, they phone, and what is promised to one of them another one pays.
 *
 * Simplified for teaching: six systems stand for a railway's IT, three faults for all that can go
 * wrong with it (stale data, a slow program, a silent one), and none of them is a way to attack
 * anything. The interlocking is safe whatever a program asks for.
 * @module arail/game/route-setting
 */
import { FieldLink } from "../software/field-link.js";
import { FieldStation } from "../software/field.js";
import { Landscape } from "../software/landscape.js";
import { CYCLE_S, FAULTS, neustadtLandscape } from "../software/neustadt.js";
import { PROGRAMS } from "../software/route-setting.js";
import { Slot, makeFiller } from "../software/slots.js";
import { Player, clockAt } from "./core.js";
import { behind } from "./dispatcher.js";
import { CONNECTIONS, STATION, SignallerAutopilot, SignallerGame, TRANSFER_OTHER_S, TRANSFER_SAME_S, clockOf } from "./signaller.js";

/** How early a route is released before its train is expected (s): the ends of the scale, its step, and where it stands when asked. */
export const LEAD = { min: 20, max: 200, step: 10, value: 60 };
/** A departure's route is released this long before the train's time (s). */
export const EXIT_LEAD_S = 20;
/** Time to decide (s): the lead, the program, on the phone. */
export const DECIDE_S = { lead: 100, program: 110, call: 75 };
/** A late train is announced this long before its planned time (s); the program question is asked when the intercity is. */
export const ANNOUNCE_S = 120;
/** A train with passengers that stands at a signal this long is somebody's complaint (s). */
export const STOOD_S = 60;
/** A route for a train that is now expected this much later is an early route (s). */
export const EARLY_S = 120;
/** A promise of a clear run is kept when the train gets no more than this (min). */
export const PROMISE_MIN = 1;
/** The longest hands-off time that can be promised (min). */
export const HANDS_OFF_MAX_MIN = 10;
/** The delay added in the station, as an average over its trains, that leaves nothing of that objective (min). */
export const DELAY_NONE_MIN = 2.5;
/** A system out of order this long without a restart leaves nothing of that part of the trial's objective (s). */
export const UNSEEN_NONE_S = 300;
/** The computer's signaller sees that a system is out of order after this long (s). */
export const NOTICE_S = 45;
/** The computer's signaller sees that a route stands for no train after this long (s). */
export const GHOST_S = 20;
/** A train whose number is missing on the panel this long is worth a word (s). */
export const LOST_S = 20;
/** A train that has stood at a signal this long may be helped by hand whatever was promised (s). */
export const HELP_S = 15;
/** A game whose program is elsewhere waits for its answer when it is this far behind (s). */
export const LAG_S = 4;

/**
 * The people who count: who they are (people are named with birds, see CONTRIBUTING.md), and what
 * they want of a signaller who has a program on trial.
 */
export const PEOPLE = {
  owner: { name: "V. Eisvogel", role: "Product owner of the route setting, IT", short: "IT", wants: "the program left to work: every route set by hand is a hole in the trial's log" },
  dispatcher: { name: "R. Dohle", role: "Train dispatcher, on the line", short: "Dispatcher", wants: "the trains on time, and somebody at the desk when one stands" },
  platform: { name: "K. Ammer", role: "Station supervisor, on platform 2", short: "Platform", wants: "the trains at the platform the display shows, and the connections kept" },
};

/**
 * Patience (0 to 100): where it starts, below which each of them phones and below which each acts; what a
 * promise, an explanation that is taken, one that is not, a shrug and a broken promise are worth;
 * what costs the product owner's (a route by hand, a train taken out, a route cancelled, the
 * program switched off, each minute it stays off; a train the program ran alone gives some back),
 * the dispatcher's (a minute added to a train, by its kind; a train with passengers left standing
 * at a signal; a train on time gives some back) and the station supervisor's (a connection missed,
 * a train at the other platform, on the other side of its platform).
 */
export const MOOD = {
  start: 100, call: { owner: 86, dispatcher: 72, platform: 80 }, act: { owner: 55, dispatcher: 35, platform: 45 },
  promise: 12, explained: 10, refused: -6, sorry: 3, broken: -24, kept: 6,
  hand: -6, take: -5, cancel: -3, off: -12, off_min: -6, alone: 1.5,
  minute: { IC: 10, RB: 7, GZ: 4 }, stood: -6, on_time: 2,
  missed: -22, across: -12, side: -3,
};

/** How often an explanation is taken: when what is explained did happen, and when it did not. */
const ACCEPT = { true: 0.85, false: 0.25 };

/**
 * Levels: which trains come late (seconds), how far each forecast may be off (seconds either way),
 * and whether a system fails (when, at the earliest and at the latest, s). The fault's kind and
 * time are drawn by the seed.
 */
export const LEVELS = {
  training: { label: "Training: a late intercity, the forecast holds, no fault", late: { "IC 2045": 120 }, spread: {}, fault: null },
  normal: { label: "Normal: three late trains, forecasts that may be off, a system that fails", late: { "IC 2045": 90, "RB 33": 240, "RB 35": 150 }, spread: { "IC 2045": 90, "RB 33": 120, "RB 35": 90 }, fault: [620, 1320] },
  hard: { label: "Hard: later trains, wider forecasts, an earlier fault", late: { "IC 2045": 120, "RB 33": 270, "RB 35": 180 }, spread: { "IC 2045": 120, "RB 33": 150, "RB 35": 120 }, fault: [540, 1100] },
};

/** The platform tracks by their name ("G2" → its section), the platform of each, and the blocks of the station (where a train can stand). */
const TRACKS = Object.fromEntries(Object.entries(STATION.sections).filter(([, s]) => s.track).map(([id, s]) => [s.track, id]));
const PLATFORM = Object.fromEntries(Object.values(STATION.sections).filter((s) => s.track).map((s) => [s.track, s.platform]));
const isBlock = (section) => !!(STATION.sections[section]?.track || STATION.sections[section]?.line);
/** The line a train comes in on and the one it leaves by, by its direction. */
const lineIn = (dir) => (dir > 0 ? "aw" : "ae"), lineOut = (dir) => (dir > 0 ? "be" : "bw");

/** Minutes as they are said: "2", "2.5". */
const mins = (s) => String(Math.round(s / 6) / 10);
/** A time of day without its seconds. */
const hm = (t) => clockAt(t).slice(0, 5);

/**
 * The station as a program in the slot is told it (the `hello` of arail-slot/1): the blocks, the
 * routes from block to block, and the timetable.
 * @param {Array<object>} trains the trains of the morning
 */
export function helloOf(trains) {
  return {
    station: STATION.name,
    blocks: Object.entries(STATION.sections).filter(([id]) => isBlock(id)).map(([id, s]) => ({ id, kind: s.track ? "track" : "line", name: s.track ?? s.label })),
    routes: STATION.routes.map((r) => ({ id: r.id, signal: r.from, from: STATION.signals[r.from].section, to: r.sections.at(-1), sections: r.sections.slice(), points: { ...r.points } })),
    // (the field, for a program that commands points and signals instead of asking for routes: software/field.js)
    points: Object.entries(STATION.points).map(([id, p]) => ({ id, section: p.section })),
    signals: Object.entries(STATION.signals).map(([id, s]) => ({ id, block: s.section, kind: s.kind })),
    timetable: trains.map((tr) => ({ train: tr.id, kind: tr.kind, dir: tr.dir, from: lineIn(tr.dir), to: lineOut(tr.dir), via: TRACKS[tr.plan], stops: tr.stops, enter: tr.enter, due: tr.due, yields: tr.kind === "GZ" })),
  };
}

/**
 * The computer's signaller with a program on trial, by the book: the reference program, the lead
 * as it stands, an explanation on the phone and no promise; hands off while the systems run; a
 * system that is out of order is restarted once it is seen, and until it runs again the routes are
 * set by hand as the timetable has them; a route that stands for a train that has passed is cancelled;
 * a train it finds taken out of the program is given back.
 */
export class RouteSettingPlayer extends Player {
  constructor() {
    super();
    this.pilot = new SignallerAutopilot();
    /** Whether it keeps the trains that are taken out of the program (one who holds a train by hand does). */
    this.keeps = false;
  }

  /** @param {RouteSettingGame} g */
  think(g) {
    for (const d of g.open) g.act("decide", d.id, g.advice(d.id));
    this.hands(g);
  }

  /** What is done without being asked. */
  hands(g) {
    const sick = g.sick();
    for (const s of sick) if (s.until == null && g.t - s.since >= NOTICE_S) g.act("restart", s.id);
    // a route that stands for a train that has passed its signal already is taken back: the program never does
    for (const r of [...g.routes.values()]) if (r.ghost && !r.train && g.t - r.since >= GHOST_S) g.act("cancelRoute", r.id);
    // while a system does not run, or the program is off by somebody's order: the routes by hand, as planned
    if (sick.length || !g.auto) this.pilot.think(g);
    // (a train it finds taken out of the program, by whoever sat here before, is given back)
    else if (!this.keeps) for (const id of [...g.manual]) g.act("handBack", id);
  }
}

export class RouteSettingGame extends SignallerGame {
  static id = "route-setting";
  static title = "On trial";
  static role = "signaller-electronic";
  static kind = "simulation";
  static description = "A program sets the routes of the morning at Bf Neustadt, on trial. Supervise it: decide how early it gets its routes and which program runs, take a train out when it gets it wrong, and see it when the software behind it fails.";
  static scale = "seconds";
  static clock = "08:00";
  static takes = [{ flow: "dispatching-order", from: ["train-dispatcher"] }];
  static gives = [
    { flow: "delay-notice" },
    { flow: "track-closure" },
    { flow: "incident-report", to: ["operations-district-manager"] },
    { flow: "performance-report" },
  ];
  static actions = {
    decide: { label: "Decide" },
    setRoute: { label: "Set a route by hand" },
    cancelRoute: { label: "Cancel a route" },
    takeOver: { label: "Take a train out of the program" },
    handBack: { label: "Give a train back to the program" },
    switchProgram: { label: "Switch the program on or off" },
    restart: { label: "Have a system restarted" },
    chooseProgram: { label: "Put another program into the slot" },
    closeTrack: { label: "Close a track" },
    openTrack: { label: "Open a track" },
  };
  static player = RouteSettingPlayer;
  /**
   * What does not go to plan (`irregular`, with the texts a mission's story names): the signaller's
   * (a train announced late, held at an entry signal, still at its exit signal after its time, on
   * another track than planned, a connection missed), and the software's: a route meant for one
   * train taken by another (`train`, `meant`, `route`); a route that stands for a train that has passed
   * its signal already (`train`, `route`); a route that stands for a train now expected
   * much later (`train`, `route`, `min`); a train on the panel without its number (`track`); a
   * program that does not answer (`s`); a train that runs behind a slower one beyond the station
   * (`train`, `slow`, `min`); a promise not kept (`who`); somebody who acts (`who`, `what`).
   */
  static irregularities = ["came-late", "held-at-entry", "late-departure", "wrong-track", "connection-missed", "wrong-train", "ghost-route", "early-route", "unnumbered", "program-silent", "followed", "promise-broken", "acted"];

  /**
   * @param {{seed?: number, level?: keyof LEVELS, conditions?: object, wired?: Iterable<string>, program?: string, lead?: number,
   *   filler?: import("../software/slots.js").Filler, settings?: object, fault?: false | {kind: keyof FAULTS, at: number}}} [options]
   *   `program`: the program that runs the whole morning (then it is not asked for); `filler`: a program from outside in
   *   its place; `lead`: the lead (then it is not asked for); `settings`: what the program is told as its settings;
   *   `fault`: no fault, or this one (else the level's, drawn by the seed); `people`: false for a morning nobody phones
   *   in and nobody acts (a test run of a program: the test bed's); `field`: a program outside with a screen of its own
   *   sets the routes, by the points and signals of the station (`{url, title}`: the relay it is behind, what it is called)
   */
  constructor(options = {}) {
    const level = LEVELS[options.level] ? options.level : "normal", lv = LEVELS[level];
    super({ ...options, level: "training", late: lv.late, spread: lv.spread });
    this.level = level;
    /** The software of the signal box, and what each system knows of what it was told. */
    this.it = new Landscape(neustadtLandscape(this.seed));
    this.knows = { describer: null, timetable: null, panel: null, numbers: null, state: null, requests: [] };
    this.it.on("describer", (m) => this._described(m));
    this.it.on("timetable", (m) => (this.knows.timetable = m.payload));
    this.it.on("route-setting", (m) => this._told(m));
    this.it.on("interlocking", (m) => (m.kind === "train-numbers" ? (this.knows.panel = m.payload) : this._commanded(m.payload)));
    this.it.on("dispatching", (m) => this.it.send("dispatching", "forecast", { t: m.payload.t }));
    /** How early a route is released (s); whether it and the program are the player's to decide. */
    this.lead = Number.isFinite(options.lead) ? options.lead : LEAD.value;
    this.fixed = { lead: Number.isFinite(options.lead), program: !!(options.program || options.filler || options.field) };
    this.settings = options.settings ?? {};
    this.people = options.people !== false;
    /** The slot with the program in it; before anybody decides, ARail's own. */
    this.slot = null;
    /** With a program outside that has a screen of its own: the field of the station it commands, and the line to the relay it is behind. */
    this.field = options.field ? new FieldStation({ title: options.field.title ?? "A program with its own screen" }) : null;
    this.link = this.field && options.field.url ? new FieldLink(this.field, options.field.url) : null;
    this._fill(options.filler ?? this.field ?? makeFiller("route-setting", options.program ?? "timetable", this.settings));
    this.link?.open();
    /** Whether the program is on; who switched it off ("you", or the person whose order it was); the trains taken out of it. */
    this.auto = true;
    this.offBy = null;
    this.manual = new Set();
    /** An answer of a program that is elsewhere, on its way (`{t, promise}`), and the answers that have come. */
    this._pending = null;
    this._answers = [];
    /** What the interlocking refused since it last said so. */
    this._refused = [];
    /** Counts of the trial: routes the program set and the signaller set, commands refused, routes the signaller cancelled and routes the program took back, seconds the program was off. */
    this.trial = { program: 0, hand: 0, refused: 0, cancelled: 0, withdrawn: 0, off_s: 0, unseen_s: 0, taken: 0 };
    /** The fault of the morning: `{kind, system, at, started, seen, restart_s}`, or null. */
    this.fault = this._drawFault(options.fault, lv);
    for (const id of Object.keys(PEOPLE)) this.resource(`patience-${id}`, `${PEOPLE[id].short}: patience`, MOOD.start);
    /** Who phoned, who acted, what was promised (`{to, kind, train?, until?, kept}`), and what each could be told truthfully. */
    this.called = new Set();
    this.acted = new Set();
    this.promises = [];
    this.erred = 0;
    /** What each train got here: `{added_min, knock_s, slow, alone}` by its id, once it has left. */
    this.left = new Map();
    this.last = {};
    this.log(`${clockOf(0)} Route setting is on trial this morning: the program "${this.slot.filler.title}" sets the routes.`, "info");
  }

  /** The fault of the morning: the one asked for, none, or the level's, drawn by the seed. */
  _drawFault(asked, lv) {
    const make = (kind, at) => {
      const f = FAULTS[kind], r = this.rng("fault", "restart");
      return { kind, system: f.system, at, started: null, seen: null, restart_s: Math.round(f.restart_s[0] + r.next() * (f.restart_s[1] - f.restart_s[0])) };
    };
    if (asked === false || (asked == null && !lv.fault)) return null;
    if (asked?.kind && FAULTS[asked.kind]) return make(asked.kind, asked.at ?? 900);
    const r = this.rng("fault"), kinds = Object.entries(FAULTS), total = kinds.reduce((s, [, f]) => s + f.weight, 0);
    let pick = r.next() * total, kind = kinds[0][0];
    for (const [id, f] of kinds) {
      if (pick < f.weight) {
        kind = id;
        break;
      }
      pick -= f.weight;
    }
    return make(kind, Math.round(lv.fault[0] + r.next() * (lv.fault[1] - lv.fault[0])));
  }

  /** Put a program into the slot and tell it what does not change. */
  _fill(filler) {
    this.slot?.stop();
    this.slot = new Slot("route-setting", filler);
    this._start();
  }

  /**
   * Tell the program in the slot what does not change: when it is put in, and again after a restart
   * of the route setting. A program that is elsewhere takes its time to start: until it has, it is
   * not asked, and whoever steps the game waits for it (`sync`).
   */
  _start() {
    const started = this.slot.start({ ...helloOf(this.trains), settings: { ...this.settings, lead_s: this.lead } });
    if (!started?.then) return;
    const slot = this.slot, pending = (this._pending = { t: this.t, promise: Promise.resolve(started).catch((e) => slot._fault(pending.t, `start: ${e?.message ?? "failed"}`)).then(() => {
      if (this._pending === pending) this._pending = null;
    }) });
  }

  /** A train that passes through on another track than planned is nobody's irregularity: no passenger waits for it. */
  irregular(kind, key, data = {}) {
    if (kind === "wrong-track" && !this.trains.find((tr) => tr.id === data.train)?.stops) return null;
    return super.irregular(kind, key, data);
  }

  /** A dispatcher's order: kept as the signaller's game keeps it; the minutes of a wait that was ordered are not the dispatcher's complaint. */
  take(msg) {
    super.take(msg);
    const p = msg.payload ?? {}, tr = msg.flow === "dispatching-order" && p.hold && Number(p.minutes ?? 3) > 0 ? this.trains.find((x) => x.id === p.hold) : null;
    if (tr) tr.ordered = true;
  }

  /** The patience of one of the three (0 to 100). */
  patience(id) {
    return Math.round(this.value(`patience-${id}`));
  }

  _mood(id, by) {
    const r = this.resources.get(`patience-${id}`);
    r.value = Math.max(0, Math.min(100, r.value + by));
  }

  /**
   * The trains the train describer does not have where they are (by what it tells the panel): the
   * trains on the panel whose number is missing there, or stands in another block.
   * @returns {Set<string>} their ids
   */
  lost() {
    const shown = new Map((this.it.system("describer").up ? this.knows.panel?.trains ?? [] : []).map((x) => [x.id, x])), out = new Set();
    for (const w of this._whereabouts()) if (w.at != null && !w.gone && shown.get(w.id)?.at !== w.at) out.add(w.id);
    return out;
  }

  /** The systems of the signal box that are out of order (not the ones somebody restarts just now: those too). */
  sick() {
    return this.it.troubled.filter((s) => s.id === "describer" || s.id === "route-setting");
  }

  /* ---------------------------------------------------------------- what the systems tell each other */

  /** Where a train is, as the interlocking's sections say: its block, the section of its head, whether it stands, whether it has gone. */
  _whereabouts() {
    return this.trains.map((tr) => {
      if (tr.state === "coming") return { id: tr.id, at: null, standing: false, gone: false, head: null };
      if (tr.state === "gone") return { id: tr.id, at: lineOut(tr.dir), standing: false, gone: true, head: null };
      const starts = tr.starts, i = Math.max(0, starts.findLastIndex((x) => x < tr.head));
      let at = null;
      for (let j = i; j >= 0 && at == null; j--) if (isBlock(tr.path[j])) at = tr.path[j];
      return { id: tr.id, at, standing: tr.state === "dwelling", gone: false, head: { section: tr.path[i], frac: Math.min(1, (tr.head - starts[i]) / STATION.sections[tr.path[i]].len) } };
    });
  }

  /** The describer was told which sections are occupied: it steps the numbers on and tells the others. */
  _described(m) {
    this.knows.describer = m.payload;
    this.it.send("describer", "train-numbers", m.payload);
  }

  /** The route setting was told something: train numbers, the state of the routes, the requests released. */
  _told(m) {
    if (m.kind === "train-numbers") this.knows.numbers = m.payload;
    else if (m.kind === "route-state") this.knows.state = m.payload;
    else if (m.kind === "requests") this.knows.requests = m.payload.requests;
  }

  /**
   * The interlocking is asked by the program: for a route, which it checks, and sets or refuses; or
   * to take one back, which it does only with a route the program in the slot asked for itself and
   * no train is on or coming to (a route the signaller set is the signaller's, and one of the
   * program that was in the slot before is not this one's). What it refuses, it says with
   * the next state of the routes.
   */
  _commanded(c) {
    // (switched off at the desk, the route setting is not obeyed: not what it had sent a moment before either)
    if (!this.auto) return;
    const id = c.set ?? c.cancel;
    if (c.cancel) {
      const r = this.routes.get(id);
      const why = !r ? "There is no such route." : r.by !== "program" ? "The route was set at the panel: only the signaller cancels it."
        : r.asker !== this.slot.filler ? "The route was asked for by the program that was in the slot before." : r.train ? `${r.train} is on this route.` : null;
      if (why) {
        this.trial.refused++;
        this._refused.push({ route: id, cancel: true, reason: why });
        return;
      }
      this._release(r);
      this.trial.withdrawn++;
      this.log(`${clockOf(this.t)} Route ${r.def.from} → ${r.def.to} taken back by the program.`, "route");
      return;
    }
    const why = this.blocked(id);
    if (why) {
      this.trial.refused++;
      this._refused.push({ route: id, reason: why });
      return;
    }
    super.setRoute(id);
    const r = this.routes.get(id);
    Object.assign(r, { by: "program", asker: this.slot.filler, meant: String(c.request ?? "").split("/")[0] || null, expected: this._expected(String(c.request ?? "").split("/")[0]) });
    this.trial.program++;
  }

  /** When a train is expected at the station, as the timetable system knows it: by the plan, or by the forecast once it is announced (s). */
  _expected(id) {
    const tr = this.trains.find((x) => x.id === id);
    return tr ? tr.enter + (tr.forecast ? tr.told : 0) : null;
  }

  /** A train's wait for another, ordered by a dispatcher, that is not over. */
  _held(tr) {
    const by = new Map(this.trains.map((x) => [x.id, x]));
    return this.holdsOf(tr.id).some((hold) => this.t < hold.until && !(by.get(hold.for) && this.waitedFor(tr, by.get(hold.for))));
  }

  /**
   * The requests the timetable system has released: for every train that is not through and not
   * taken out of the program, its next leg, from the lead before it is expected (a departure:
   * shortly before its time). It knows where the trains are from the describer, and how late from
   * the forecast.
   * @returns {object[]} in the order they were released
   */
  requests() {
    const seen = new Map((this.knows.timetable?.trains ?? []).map((x) => [x.id, x])), out = [];
    for (const tr of this.trains) {
      if (this.manual.has(tr.id)) continue;
      const k = seen.get(tr.id) ?? { at: null }, from = lineIn(tr.dir), to = lineOut(tr.dir), via = TRACKS[tr.plan];
      if (k.gone || k.at === to) continue;
      const expected = this._expected(tr.id), inside = k.at != null && k.at !== from, common = { train: tr.id, expected, ahead: [...tr.ahead] };
      if (!inside && (tr.stops || this._held(tr))) out.push({ id: `${tr.id}/in`, from, to: [via], via, released: expected - this.lead, ...common });
      else if (!inside || (!tr.stops && !this._held(tr))) out.push({ id: `${tr.id}/thru`, from, to: [to], via, released: expected - this.lead, ...common });
      else if (tr.stops && !this._held(tr)) out.push({ id: `${tr.id}/out`, from: k.at, to: [to], via: null, released: tr.dep - EXIT_LEAD_S, ...common });
    }
    return out.filter((q) => q.released <= this.t).sort((a, b) => a.released - b.released || (a.id < b.id ? -1 : 1));
  }

  /** What the route setting knows now, as its program is told it (the `observe` of arail-slot/1). */
  observation() {
    const s = this.knows.state ?? {};
    return {
      t: Math.round(this.t * 10) / 10,
      trains: (this.knows.numbers?.trains ?? []).map(({ id, at, standing, gone }) => ({ id, at, standing, gone })),
      requests: this.knows.requests ?? [],
      routes: s.routes ?? [], occupied: s.occupied ?? [], locked: s.locked ?? [], closed: s.closed ?? [], refused: s.refused ?? [],
    };
  }

  /** A cycle of the landscape: every system says what it knows, and the program is asked. */
  _cycle() {
    const it = this.it, occ = this.occupancy();
    it.send("interlocking", "occupancy", { t: this.t, trains: this._whereabouts() });
    it.send("interlocking", "route-state", {
      routes: [...this.routes.values()].map((r) => ({ id: r.id, from: STATION.signals[r.def.from].section, state: r.state, train: r.train, passed: !!r.passed })),
      occupied: [...occ.keys()], locked: [...new Set([...this.routes.values()].flatMap((r) => [...r.sections]))], closed: [...this.closed.keys()], refused: this._refused.splice(0),
    });
    it.send("timetable", "requests", { requests: this.requests() });
    const program = it.system("route-setting");
    if (!this.auto || program.condition === "down" || this._pending) return;
    const asked = this.t, began = Date.now(), reply = this.slot.ask(this.observation());
    if (reply?.then) {
      const pending = (this._pending = { t: asked, promise: Promise.resolve(reply).catch((e) => ({ error: e?.message ?? "no answer" })).then((r) => {
        // (an answer to a program that was restarted meanwhile is nobody's any more)
        if (this._pending !== pending) return;
        this._answers.push({ reply: r, t: asked, ms: Date.now() - began });
        this._pending = null;
      }) });
    } else if (reply) this._answers.push({ reply, t: asked, ms: Date.now() - began });
  }

  /** The program's answers that have come: its commands go to the interlocking. An answer that comes once the program is switched off is nobody's. */
  _obey() {
    if (!this.auto) return void this._answers.splice(0);
    for (const a of this._answers.splice(0)) for (const c of this.slot.take(a.reply, { t: a.t, ms: a.ms })) this.it.send("route-setting", "route-command", c);
  }

  /**
   * A program that is elsewhere is asked between the steps: whoever steps the game waits for its
   * answer here (Session.sync, the test bed's trial), and its commands go out at the time of the step
   * that asked, as those of a program of this page do: where a program runs makes no difference to
   * the morning.
   */
  async sync() {
    await this._pending?.promise;
    this._obey();
  }

  /** The clock waits for a program that is elsewhere and has not answered. */
  get holding() {
    return !!this._pending && this.t - this._pending.t > LAG_S;
  }

  async leave() {
    this.link?.close();
    await this.slot?.stop();
  }

  /* ---------------------------------------------------------------- the player's moves */

  /** A route set at the panel: by hand. While the systems run, the product owner counts it. */
  setRoute(routeId) {
    const res = super.setRoute(routeId);
    if (res.ok) {
      const r = this.routes.get(routeId);
      r.by = "hand";
      this.trial.hand++;
      // (the train it is for: the one that stands at its signal, or comes to it)
      this._hands(MOOD.hand, `a route set by hand (${routeId})`, this.trains.find((tr) => tr.state !== "gone" && tr.state !== "coming" && this.nextSignal(tr) === r.def.from) ?? null);
    }
    return res;
  }

  /** A route cancelled at the panel (ARail's programs never take one back; one that does is counted apart: `trial.withdrawn`). */
  cancelRoute(routeId) {
    const r = this.routes.get(routeId), res = super.cancelRoute(routeId);
    if (res.ok) {
      this.trial.cancelled++;
      // (a route that stood for no train, or for one that comes much later, was the program's mistake: nobody counts its cancelling)
      if (r.by === "program" && !r.ghost && !r.early) this._hands(MOOD.cancel, `a route of the program cancelled (${routeId})`);
    }
    return res;
  }

  /**
   * Take a train out of the program: the timetable system releases no request for it any more, and
   * its routes are the signaller's to set.
   * @param {string} train
   * @returns {{ok: boolean, reason?: string}}
   */
  takeOver(train) {
    const tr = this.trains.find((x) => x.id === train);
    if (!tr) return { ok: false, reason: "There is no such train." };
    if (tr.state === "gone") return { ok: false, reason: `${tr.id} has left.` };
    if (this.manual.has(tr.id)) return { ok: false, reason: `${tr.id} is yours already.` };
    this.manual.add(tr.id);
    this.trial.taken++;
    this.log(`${clockOf(this.t)} ${tr.id} is taken out of the program: its routes are set by hand.`, "request");
    this._hands(MOOD.take, `${tr.id} taken out of the program`, tr);
    return { ok: true };
  }

  /** Give a train back to the program. */
  handBack(train) {
    if (!this.manual.has(train)) return { ok: false, reason: `${train} is not taken out of the program.` };
    this.manual.delete(train);
    this.log(`${clockOf(this.t)} ${train} is the program's again.`, "request");
    return { ok: true };
  }

  /**
   * Switch the program off or on. Off, it asks for no route: every route is set by hand.
   * @param {boolean | "on" | "off"} on
   */
  switchProgram(on) {
    const want = on === true || on === "on";
    if (want === this.auto) return { ok: false, reason: `The program is ${this.auto ? "on" : "off"} already.` };
    if (want && this.offBy && this.offBy !== "you") return { ok: false, reason: `${PEOPLE[this.offBy].name} has ordered it off: the trial is over for today.` };
    this.auto = want;
    this.offBy = want ? null : "you";
    this.log(`${clockOf(this.t)} The program is switched ${want ? "on" : "off"}${want ? "" : ": every route is set by hand"}.`, "request");
    if (!want) this._hands(MOOD.off, "the program switched off");
    return { ok: true };
  }

  /**
   * Have a system restarted (the train describer, the route setting): it is down for a while, how
   * long shows only then, and comes up knowing nothing of before.
   * @param {string} system
   */
  restart(system) {
    if (system !== "describer" && system !== "route-setting") return { ok: false, reason: "Only the train describer and the route setting are restarted from the desk." };
    const sys = this.it.system(system);
    if (sys.condition === "down" && sys.until != null) return { ok: false, reason: `${sys.name} is restarting.` };
    const f = this.fault, mine = f?.started != null && f.seen == null && f.system === system;
    const s = mine ? f.restart_s : Math.round(FAULTS[system === "describer" ? "numbers-stale" : "program-down"].restart_s[0] + this.rng("restart", system, sys.restarts).next() * 60);
    const healthy = sys.condition === "running";
    this.it.restart(system, s);
    if (system === "route-setting") {
      // (what it was told before is gone with it: it is asked again with what reaches it once it is up)
      Object.assign(this.knows, { numbers: null, state: null, requests: [] });
      this._start();
    }
    this.log(`${clockOf(this.t)} ${sys.name} is restarted${healthy ? ", though nothing was wrong with it" : ""}: IT says about ${mins(s)} min.`, "fault");
    if (mine) {
      f.seen = this.t;
      this.give("incident-report", { fault: f.kind, system: sys.name, place: STATION.name, since_s: Math.round(this.t - f.started), text: `${sys.name}: ${FAULTS[f.kind].looks} Restarted after ${mins(this.t - f.started)} min; the routes were set by hand meanwhile.` });
    } else if (healthy) this._mood("owner", MOOD.take);
    return { ok: true };
  }

  /**
   * Put another of ARail's programs into the slot. It starts knowing nothing: the trains that are
   * on their way are its from where they are.
   * @param {string} id a program of the slot ("timetable", "first-come")
   */
  chooseProgram(id) {
    if (this.fixed.program) return { ok: false, reason: "The program of this morning is fixed." };
    if (!PROGRAMS[id]) return { ok: false, reason: "There is no such program." };
    if (this.slot.filler.id === id) return { ok: false, reason: `"${PROGRAMS[id]}" is the program in the slot.` };
    this.withdraw("program");
    this._program(id);
    return { ok: true };
  }

  /**
   * Something done by hand: while every system runs, the product owner counts it, and a promise of
   * hands off is broken by it, unless it helps a train that stands at a signal.
   * @param {number} by what it costs the product owner's patience
   * @param {string} what in words, for the log
   * @param {object | null} [train] the train it is done for
   */
  _hands(by, what, train = null) {
    if (this.sick().length || (this.offBy && this.offBy !== "you")) return;
    this._mood("owner", by);
    const p = this.promises.find((x) => x.to === "owner" && x.kept == null && this.t < x.until);
    if (p && !(train?.heldSince != null && this.t - train.heldSince >= HELP_S)) {
      p.kept = false;
      this._mood("owner", MOOD.broken);
      this.violate("promise", `${clockOf(this.t)} Hands off was promised to ${PEOPLE.owner.name} until ${hm(p.until)}: ${what}.`, 2);
      this.irregular("promise-broken", `promise:owner:${p.until}`, { who: PEOPLE.owner.name });
    }
    this._calls("owner");
  }

  /* ---------------------------------------------------------------- the decisions */

  /** What the computer's signaller would decide, by the book. */
  advice(id) {
    const d = this.open.find((x) => x.id === id);
    if (id === "lead") return LEAD.value;
    if (id === "program") return "timetable";
    if (id.startsWith("call-")) return "explain";
    return d?.fallback ?? d?.options?.[0]?.id ?? d?.scale?.value ?? null;
  }

  _askLead() {
    this.ask({
      id: "lead", title: "How early shall the program get a train's route? The timetable system releases it so many seconds before the train is expected.",
      text: "Too late, and a train that comes earlier than announced brakes at the distant signal or stands at the entry signal. Too early, and the route of a train that then comes late holds its track and its points while other trains wait. "
        + `A late train is announced ${mins(ANNOUNCE_S)} min before its planned time, and how late is a forecast that may be off. The program knows a train only by what the train describer says, and its time only by the timetable system. `
        + "Automatic route setting never takes a route back; you can cancel one at its signal.",
      scale: { min: LEAD.min, max: LEAD.max, step: LEAD.step, unit: "s", value: LEAD.value, label: "A route is released" },
      within: DECIDE_S.lead, fallback: LEAD.value,
      then: (n) => {
        this.lead = Number(n);
        this.log(`${clockOf(this.t)} A route is released ${this.lead} s before its train is expected.`, "request");
      },
    });
  }

  _askProgram() {
    const ic = this.trains.find((x) => x.id === "IC 2045"), gz = this.trains.find((x) => x.id === "GZ 47"), next = this.trains.find((x) => x.id === "RB 34");
    if (!ic || !gz) return;
    const programs = Object.keys(PROGRAMS);
    this.ask({
      id: "program", title: `IC 2045 is announced about ${mins(ic.told)} min late, and GZ 47 comes into G3 to let it pass. Which program sets the routes from here?`,
      text: `By the timetable, GZ 47 waits in G3 until IC 2045 has passed, however late it comes${next ? `; ${next.id} is due on G3 at ${hm(next.arr)}` : ""}. `
        + "First come, first served lets GZ 47 go on at once: if IC 2045 is not far behind, it catches up beyond the station and crawls behind the freight train to the next loop. "
        + `${ic.spread ? `The forecast may be off: IC 2045 may come ${mins(Math.max(0, ic.told - ic.spread))} to ${mins(ic.told + ic.spread)} min late. ` : ""}`
        + "Neither program knows of a connection, and neither takes a route back. You can change the program later at its box.",
      options: programs.map((p) => ({ id: p, label: p === "timetable" ? "By the timetable: the plan's order, the freight train waits" : "First come, first served: whoever is ready goes" })),
      within: DECIDE_S.program, fallback: "timetable",
      then: (o) => this._program(o),
    });
  }

  /** Another program takes the slot. */
  _program(id) {
    if (this.slot.filler.id === id) return void this.log(`${clockOf(this.t)} The program "${this.slot.filler.title}" stays.`, "request");
    this._fill(makeFiller("route-setting", id, this.settings));
    this.log(`${clockOf(this.t)} The program "${this.slot.filler.title}" sets the routes from now on.`, "request");
  }

  /** Somebody below their mark phones (once), or acts (once). */
  _calls(id) {
    if (!this.people) return;
    const p = this.value(`patience-${id}`);
    if (p < MOOD.act[id] && !this.acted.has(id)) this._acts(id);
    else if (p < MOOD.call[id] && !this.called.has(id) && !this.acted.has(id)) this._call(id);
  }

  _call(id) {
    const who = PEOPLE[id], key = `call-${id}`, tr = this.trains.find((x) => x.id === this.last[id]);
    this.called.add(id);
    this.log(`${clockOf(this.t)} ${who.name}, ${who.role.toLowerCase()}, is on the phone.`, "request");
    const about = { id: key, within: DECIDE_S.call };
    if (id === "owner") {
      this.ask({
        ...about, title: `${who.name}, the program's product owner, is on the phone: “${this.trial.hand + this.trial.taken} times by hand already. What shall I learn from a trial you run yourself?” How long do you promise hands off?`,
        // (the first sentence is what the page shows before More: no initial in it, which would end it)
        text: `The product owner's patience is at ${this.patience(id)} of 100; below ${MOOD.act.owner} the trial is written off as not evaluable. A promise helps now, the more the longer it is, and binds you: until it is over you touch no route and no train, unless it is a train that stands at a signal, or a system is out of order. `
          + `An explanation is taken where the program did get something wrong this morning (${this.erred ? `it did, ${this.erred} times` : "so far it did not"}), mostly.`,
        scale: { min: 0, max: HANDS_OFF_MAX_MIN, step: 1, unit: "min", value: 3, label: "Hands off for" },
        options: [{ id: "explain", label: "Explain what the program got wrong" }],
        fallback: 0,
        then: (o) => {
          if (o === "explain") return void this._explained(id, this.erred > 0);
          if (!o) return void this._sorry(id, "“Then I cannot use this morning.”");
          this.promises.push({ to: id, kind: "hands-off", until: this.t + o * 60, kept: null });
          this._mood(id, MOOD.promise * Math.min(1.5, o / 4));
          this.log(`${clockOf(this.t)} Promised to ${who.name}: hands off until ${hm(this.t + o * 60)}.`, "request");
        },
      });
      return;
    }
    const got = tr ? this.left.get(tr.id) : null;
    const says = id === "dispatcher"
      ? (!tr ? "A train stands at your signal. Is anybody at that desk?" : got?.slow ? `${tr.id} is crawling behind ${got.slow}. Who decided that?` : `${tr.id} got ${mins((got?.added_min ?? 0) * 60)} min in your station. Is anybody at that desk?`)
      : (!tr ? "People are standing on the wrong platform." : got?.missed ? `${tr.id} left, and the people off ${got.missed} stood on the platform and watched.` : `${tr.id} came in on ${tr.track}. My display said ${tr.plan}.`);
    const next = this.trains.find((x) => x.state === "coming" && x.enter > this.t + 30 && (id === "dispatcher" || x.stops) && !this.promises.some((y) => y.train === x.id));
    this.ask({
      ...about, title: `${who.name}, ${who.role.toLowerCase()}, is on the phone: “${says}”`,
      text: `The ${id === "dispatcher" ? "dispatcher" : "station supervisor"}'s patience is at ${this.patience(id)} of 100; below ${MOOD.act[id]} ${id === "dispatcher" ? "the program is ordered off" : "it goes to the station manager in writing"}. What is wanted there: ${who.wants}. `
        + `A promise helps now, and binds you: ${next ? (id === "dispatcher" ? `${next.id} must get through with no more than ${PROMISE_MIN} min added` : `${next.id} must stop at ${next.plan}, and its connection must hold`) : "there is no later train to promise for"}. To keep it you may have to take that train yourself, which ${PEOPLE.owner.name} counts. `
        + "That the program set the routes is an explanation, and it is taken about every other time.",
      options: [
        ...(next ? [{ id: "promise", label: id === "dispatcher" ? `Promise ${next.id} a clear run` : `Promise ${next.id} at its platform, with its connection` }] : []),
        { id: "explain", label: "Explain: it is the trial, the program set the routes" },
        { id: "sorry", label: "Say sorry and get back to the panel" },
      ],
      fallback: "sorry",
      then: (o) => {
        if (o === "promise" && next) {
          this.promises.push({ to: id, kind: id === "dispatcher" ? "clear-run" : "platform", train: next.id, kept: null });
          this._mood(id, MOOD.promise);
          this.log(`${clockOf(this.t)} Promised to ${who.name}: ${next.id} ${id === "dispatcher" ? "gets a clear run" : `stops at ${next.plan}, with its connection`}.`, "request");
        } else if (o === "explain") this._explained(id, this.sick().length > 0 || this.rng("explain", id).next() < 0.5);
        else this._sorry(id, id === "dispatcher" ? "“Sorry does not move my trains.”" : "“Tell that to the people on the platform.”");
      },
    });
  }

  _explained(id, fair) {
    const who = PEOPLE[id], taken = this.rng("call", id).next() < ACCEPT[fair];
    this._mood(id, taken ? MOOD.explained : MOOD.refused);
    this.log(`${clockOf(this.t)} ${who.name}: ${taken ? "“All right. Write it into the trial's log.”" : "“The program does not sign the log. You do.”"}`, "request");
  }

  _sorry(id, says) {
    this._mood(id, MOOD.sorry);
    this.log(`${clockOf(this.t)} ${PEOPLE[id].name}: ${says}`, "request");
  }

  /** Somebody's patience is at its end: the product owner writes the trial off, the dispatcher orders the program off, the station supervisor writes to the station manager. */
  _acts(id) {
    const who = PEOPLE[id];
    this.acted.add(id);
    this.withdraw(`call-${id}`);
    let what;
    if (id === "owner") what = "writes the trial off as not evaluable";
    else if (id === "dispatcher") {
      what = "orders the program off";
      if (this.auto || this.offBy === "you") {
        this.auto = false;
        this.offBy = id;
      }
    } else {
      what = "writes to the station manager";
      this.violate("passengers", `${clockOf(this.t)} ${who.name} writes to the station manager: passengers were sent across the station and left behind.`, 1);
    }
    this.log(`${clockOf(this.t)} ${who.name} ${what}${id === "dispatcher" ? ": every route is set by hand from now on" : ""}.`, "fault");
    this.irregular("acted", `acted:${id}`, { who: who.name, what });
  }

  /* ---------------------------------------------------------------- the game's step */

  tick(dt) {
    super.tick(dt);
    const t0 = this.t - dt;
    this.it.step(this.t);
    this._obey();
    if (Math.floor(this.t / CYCLE_S) !== Math.floor(t0 / CYCLE_S)) this._cycle();
    this._obey();
    this._morning(dt);
  }

  /** What the morning brings: the questions, the fault, what the routes and the trains come to, the people. */
  _morning(dt) {
    if (!this.fixed.lead && !this._askedLead && this.t >= 4) {
      this._askedLead = true;
      this._askLead();
    }
    const ic = this.trains.find((x) => x.id === "IC 2045");
    if (!this.fixed.program && !this._askedProgram && ic?.forecast) {
      this._askedProgram = true;
      this._askProgram();
    }
    const f = this.fault;
    if (f && f.started == null && this.t >= f.at) {
      f.started = this.t;
      const def = FAULTS[f.kind];
      this.it.fail(f.system, def.condition, { factor: def.factor, cause: f.kind });
    }
    const sick = this.sick();
    if (sick.some((s) => s.until == null)) this.trial.unseen_s += dt;
    if (!this.auto) {
      this.trial.off_s += dt;
      if (this.offBy === "you" && !sick.length) this._mood("owner", (MOOD.off_min * dt) / 60);
    }
    this._routes();
    for (const tr of this.trains) this._watch(tr);
    this._signs();
    for (const p of this.promises) {
      if (p.kind === "hands-off" && p.kept == null && this.t >= p.until) {
        p.kept = true;
        this._mood("owner", MOOD.kept);
        this.log(`${clockOf(this.t)} Hands off until ${hm(p.until)}: the promise to ${PEOPLE.owner.name} is kept.`, "request");
      }
    }
    for (const id of Object.keys(PEOPLE)) this._calls(id);
  }

  /** The routes the program set: one taken by another train than it was meant for, one that stands for a train that has passed its signal already, one that stands for a train now expected much later. */
  _routes() {
    for (const r of this.routes.values()) {
      if (r.by !== "program" || !r.meant) continue;
      if (r.train && r.train !== r.meant && !r.wrong) {
        r.wrong = true;
        this.erred++;
        this.log(`${clockOf(this.t)} ${r.train} runs on the route ${r.def.from} → ${r.def.to}, which the program had set for ${r.meant}.`, "fault");
        this.irregular("wrong-train", `wrong:${r.id}:${r.train}`, { train: r.train, meant: r.meant, route: `${r.def.from} → ${r.def.to}` });
      }
      const meant = this.trains.find((x) => x.id === r.meant);
      if (!r.train && !r.ghost && meant && (meant.state === "gone" || meant.routes.some((x) => x !== r && x.def.from === r.def.from))) {
        r.ghost = true;
        this.erred++;
        this.log(`${clockOf(this.t)} The route ${r.def.from} → ${r.def.to} stands for ${r.meant}, which has passed that signal already.`, "fault");
        this.irregular("ghost-route", `ghost:${r.id}:${r.meant}:${Math.round(r.since)}`, { train: r.meant, route: `${r.def.from} → ${r.def.to}` });
      }
      const now = this._expected(r.meant);
      if (!r.train && !r.ghost && !r.early && now != null && r.expected != null && now - r.expected >= EARLY_S) {
        r.early = true;
        this.erred++;
        this.irregular("early-route", `early:${r.id}:${r.meant}`, { train: r.meant, route: `${r.def.from} → ${r.def.to}`, min: mins(now - r.expected) });
      }
    }
  }

  /** A train: when it has left, what it got here; while it stands with passengers at a signal, whose complaint that is. */
  _watch(tr) {
    if (tr.state === "coming") return;
    if (tr.kind !== "GZ" && tr.heldSince != null && this.t - tr.heldSince >= STOOD_S && !tr.stoodTold) {
      tr.stoodTold = true;
      this.last.dispatcher = tr.id;
      this._mood("dispatcher", MOOD.stood);
    }
    const out = tr.stops ? tr.departed : tr.passed;
    if (out == null || this.left.has(tr.id)) return;
    // behind a slower train beyond the station, as far as the next loop
    let knock = 0, slow = null;
    for (const x of this.trains) {
      const xo = x.stops ? x.departed : x.passed;
      if (x === tr || x.dir !== tr.dir || xo == null || xo > out) continue;
      const lost = behind(x.kind, tr.kind, out - xo);
      if (lost > knock) {
        knock = Math.round(lost + this.rng("behind", tr.id).int(40));
        slow = x.id;
      }
    }
    const here = Math.max(0, out - tr.due - Math.max(0, tr.enterAt - tr.enter)), added = (here < 30 ? 0 : here) / 60 + knock / 60;
    const alone = !this.manual.has(tr.id) && tr.routes.every((r) => r.by === "program");
    const pair = CONNECTIONS.find((c) => c[1] === tr.id), feeder = pair ? this.trains.find((x) => x.id === pair[0]) : null;
    const missed = feeder && (feeder.arrived == null || out < feeder.arrived + (PLATFORM[feeder.track] === PLATFORM[tr.track] ? TRANSFER_SAME_S : TRANSFER_OTHER_S)) ? feeder.id : null;
    this.left.set(tr.id, { added_min: added, knock_s: knock, slow, alone, missed });
    if (knock >= 30) {
      this.log(`${clockOf(this.t)} ${tr.id} runs behind ${slow} as far as the next loop: about ${mins(knock)} min more.`, "train");
      this.irregular("followed", `followed:${tr.id}`, { train: tr.id, slow, min: mins(knock) });
    }
    if (added < 0.5) this._mood("dispatcher", MOOD.on_time);
    else if (!tr.ordered) {
      this.last.dispatcher = tr.id;
      this._mood("dispatcher", -added * MOOD.minute[tr.kind]);
    }
    if (alone && !this.sick().length) this._mood("owner", MOOD.alone);
    if (tr.stops) {
      const across = tr.track !== tr.plan && PLATFORM[tr.track] !== PLATFORM[tr.plan], side = tr.track !== tr.plan && !across;
      if (missed || across || side) this.last.platform = tr.id;
      this._mood("platform", (missed ? MOOD.missed : 0) + (across ? MOOD.across : 0) + (side ? MOOD.side : 0) + (!missed && !across && !side ? MOOD.on_time : 0));
    }
    // what was promised for this train
    for (const p of this.promises.filter((x) => x.train === tr.id && x.kept == null)) {
      p.kept = p.kind === "clear-run" ? added <= PROMISE_MIN : tr.track === tr.plan && !missed && !this._breaks(tr);
      if (p.kept) {
        this._mood(p.to, MOOD.kept);
        this.log(`${clockOf(this.t)} ${tr.id}: the promise to ${PEOPLE[p.to].name} is kept.`, "request");
      } else {
        this._mood(p.to, MOOD.broken);
        this.violate("promise", `${clockOf(this.t)} ${tr.id}: the promise to ${PEOPLE[p.to].name} is not kept.`, 2);
        this.irregular("promise-broken", `promise:${p.to}:${tr.id}`, { who: PEOPLE[p.to].name });
      }
    }
  }

  /** Whether a feeder has left its own connection behind: the train its passengers change to went without them. */
  _breaks(tr) {
    const pair = CONNECTIONS.find((c) => c[0] === tr.id), to = pair ? this.trains.find((x) => x.id === pair[1]) : null;
    return !!to && to.departed != null && (tr.arrived == null || to.departed < tr.arrived + (PLATFORM[tr.track] === PLATFORM[to.track] ? TRANSFER_SAME_S : TRANSFER_OTHER_S));
  }

  /** What the desk shows of a software fault: a train on the panel without its number, a program that does not answer. */
  _signs() {
    // (a system that somebody has restarted is seen: while it comes up again, nothing more is said of it)
    const describer = this.it.system("describer"), lost = describer.until != null ? new Set() : this.lost();
    this._lost ??= new Map();
    for (const id of [...this._lost.keys()]) if (!lost.has(id)) this._lost.delete(id);
    for (const w of this._whereabouts()) {
      if (!lost.has(w.id)) continue;
      if (!this._lost.has(w.id)) this._lost.set(w.id, this.t);
      if (this.t - this._lost.get(w.id) >= LOST_S) this.irregular("unnumbered", `unnumbered:${this.it.system("describer").restarts}`, { track: STATION.sections[w.at].track ?? STATION.sections[w.at].label });
    }
    const program = this.it.system("route-setting"), waiting = this.it.queue.filter((m) => m.kind === "route-command" && this.t - m.sent >= 15).length;
    if (this.auto && program.until == null && (program.condition === "down" || waiting)) this.irregular("program-silent", `silent:${program.restarts}`, { s: String(Math.round(this.t - program.since)) });
  }

  /* ---------------------------------------------------------------- the account */

  /** The minutes added to a train in the station and beyond it, behind a slower one (min); while it is still here: so far. */
  added(tr) {
    const got = this.left.get(tr.id);
    if (got) return got.added_min;
    if (tr.state === "coming" || this.t < tr.due) return 0;
    const here = Math.max(0, this.t - tr.due - Math.max(0, tr.enterAt - tr.enter));
    return (here < 30 ? 0 : here) / 60;
  }

  /** The morning in numbers: minutes added, connections, platforms, the trial's counts, the three's patience. */
  account() {
    const added = this.trains.reduce((s, tr) => s + this.added(tr), 0), cons = this.connections().filter((c) => c.kept != null);
    const moved = this.trains.filter((tr) => tr.stops && tr.track && tr.track !== tr.plan), routes = this.trial.program + this.trial.hand;
    const patience = Object.fromEntries(Object.keys(PEOPLE).map((id) => [id, this.patience(id)])), round = (v) => Math.round(v * 10) / 10;
    return {
      trains: this.trains.length, through: this.trains.filter((tr) => tr.state === "gone").length, added_min: round(added),
      connections: cons.length, kept: cons.filter((c) => c.kept).length, across: moved.filter((tr) => PLATFORM[tr.track] !== PLATFORM[tr.plan]).length, moved: moved.length,
      program: this.slot.filler.id, lead_s: this.lead, routes_program: this.trial.program, routes_hand: this.trial.hand, share: routes ? round(this.trial.program / routes) : 1,
      refused: this.trial.refused, cancelled: this.trial.cancelled, withdrawn: this.trial.withdrawn, taken: this.trial.taken, off_s: Math.round(this.trial.off_s), unseen_s: Math.round(this.trial.unseen_s), erred: this.erred,
      fault: this.fault?.started != null ? this.fault.kind : null, slot: { ...this.slot.stats },
      patience, lowest: Math.min(...Object.values(patience)), promises: this.promises.length, broken: this.promises.filter((p) => p.kept === false).length,
    };
  }

  finish() {
    const a = this.account();
    this.give("performance-report", {
      scope: STATION.name, kind: "operations", trains: a.trains, delay_min: a.added_min, late: this.trains.filter((tr) => this.added(tr) >= 3).length,
      connections: a.connections, connections_kept: a.kept, faults: a.fault ? 1 : 0, restore_min: this.fault?.seen != null ? Math.round((this.fault.seen - this.fault.started) / 6) / 10 : null,
      program: a.program, routes_program: a.routes_program, routes_hand: a.routes_hand, violations: this.violations.length, score: this.score().total,
    });
  }

  objectives() {
    const a = this.account(), p = Object.values(a.patience), mean = p.reduce((s, v) => s + v, 0) / p.length;
    const sev = this.violations.reduce((s, v) => s + (v.severity >= 3 ? 1 : v.severity === 2 ? 0.5 : 0.15), 0);
    const names = Object.entries(PEOPLE).map(([id, who]) => `${who.short} ${a.patience[id]}`).join(", ");
    // what the trial can say: the share of the routes the program set itself, less the time a fault went unseen
    const trial = (this.acted.has("owner") ? 0.5 : 1) * a.share - a.unseen_s / UNSEEN_NONE_S;
    return [
      { id: "delay", label: "Delay added", weight: 30, value: 1 - a.added_min / a.trains / DELAY_NONE_MIN, note: `${a.added_min} min added to ${a.trains} trains in your station and behind slower trains beyond it` },
      { id: "passengers", label: "Connections and platforms", weight: 20, value: (a.connections ? a.kept / a.connections : 1) - 0.15 * a.across - 0.05 * (a.moved - a.across), note: `${a.kept} of ${a.connections} connections kept, ${a.across} trains at the other platform` },
      // the one who is worst off counts most: a morning that is good for two of three is not good enough
      { id: "people", label: "The three on the phone", weight: 25, value: (0.6 * a.lowest + 0.4 * mean) / 100, note: `patience of 100: ${names}` },
      { id: "trial", label: "What the trial can say", weight: 15, value: trial, note: `the program set ${a.routes_program} of ${a.routes_program + a.routes_hand} routes${a.unseen_s ? `; a system was out of order for ${mins(a.unseen_s)} min before it was restarted` : ""}` },
      { id: "rules", label: "Promises", weight: 10, value: 1 - sev, note: `${a.broken} of ${a.promises} promises not kept` },
    ];
  }

  /* ---------------------------------------------------------------- for a page */

  view() {
    const a = this.account(), st = this.state();
    const tone = (v, id) => (v < MOOD.act[id] ? "bad" : v < MOOD.call[id] ? "warn" : "ok");
    const here = this.trains.filter((tr) => tr.state !== "gone");
    const can = STATION.routes.filter((r) => !this.blocked(r.id)).map((r) => ({ id: r.id, label: `${r.from} → ${r.to}` }));
    const set = st.routes.filter((r) => !r.train).map((r) => ({ id: r.id, label: `${r.from} → ${r.to}` }));
    const word = { running: "runs", slow: "slow", stale: "runs", down: "down" };
    const where = (tr) => (tr.state === "coming" ? (st.t >= tr.due - 240 ? "due" : "later") : tr.state === "gone" ? "gone" : tr.state === "dwelling" ? `at ${tr.track}` : !tr.speed && tr.next ? `stands at ${tr.next}` : tr.next ? `to ${tr.next}` : "running");
    const trains = {
      // the timetable, kept in view at work: each train with its track and times, who sets its routes, where it is, what it got here
      id: "trains", title: "Timetable", window: true, columns: ["Train", "From", "Track", "Arr", "Dep", "Routes", "Now", "Added"],
      rows: st.trains.map((tr) => {
        const spec = this.trains.find((x) => x.id === tr.id), added = this.added(spec);
        return [
          tr.id, tr.dir > 0 ? STATION.west : STATION.east, tr.track && tr.track !== tr.plan ? `${tr.plan} (${tr.track})` : tr.plan,
          spec.arr != null ? clockOf(spec.arr).slice(0, 5) : "–", tr.stops ? clockOf(tr.due).slice(0, 5) : `${clockOf(tr.due).slice(0, 5)} pass`,
          this.manual.has(tr.id) ? "yours" : "program", where(tr), added >= 0.5 ? `+${mins(added * 60)}` : "–",
        ];
      }),
    };
    return {
      sketch: this._sketch(st),
      figures: [
        { label: "Trains through", value: `${a.through} of ${a.trains}` },
        { label: "Delay added", value: a.added_min, unit: "min", tone: a.added_min / a.trains > 1.5 ? "bad" : a.added_min >= 1 ? "warn" : "ok" },
        ...Object.entries(PEOPLE).map(([id, who]) => ({ label: who.short, value: a.patience[id], tone: tone(a.patience[id], id) })),
        // every system's condition, on its box in the panel (a stale system says that it runs)
        ...[...this.it.systems.values()].map((s) => {
          const off = s.id === "route-setting" && !this.auto;
          return { label: s.id === "route-setting" ? `${s.name} (${this.slot.filler.title})` : s.name, value: s.until != null && s.condition === "down" ? "restarting" : off ? "switched off" : word[s.condition], tone: s.condition === "down" ? "bad" : s.condition === "slow" || off ? "warn" : "ok", asset: `system-${s.id}` };
        }),
      ],
      tables: [
        trains,
        {
          id: "systems", title: "The systems", columns: ["System", "What it does", "State"],
          rows: [...this.it.systems.values()].map((s) => [s.name, s.purpose, s.until != null && s.condition === "down" ? "restarting" : s.id === "route-setting" && !this.auto ? "switched off" : word[s.condition]]),
        },
        {
          id: "requests", title: "What the program is asked for", columns: ["Request", "From", "To", "Released", "Expected"],
          rows: this.requests().map((q) => [q.id, q.from, q.to.join(" or "), clockOf(q.released).slice(0, 8), clockOf(q.expected).slice(0, 5)]), empty: "Nothing is released just now.",
        },
        {
          id: "people", title: "The three on the phone", columns: ["Who", "Wants", "Patience", "Promised"],
          rows: Object.entries(PEOPLE).map(([id, who]) => [`${who.name}, ${who.role.toLowerCase()}`, who.wants, `${a.patience[id]} of 100`, this.promises.filter((p) => p.to === id).map((p) => `${p.kind === "hands-off" ? `hands off until ${hm(p.until)}` : p.train}: ${p.kept == null ? "open" : p.kept ? "kept" : "not kept"}`).join("; ") || "–"]),
        },
        { id: "routes", title: "Routes set", columns: ["Route", "By", "State"], rows: [...this.routes.values()].map((r) => [`${r.def.from} → ${r.def.to}`, r.by === "program" ? `the program${r.meant ? `, for ${r.meant}` : ""}` : "hand", r.train ? r.train : r.state === "locked" ? "locked" : "points moving"]), empty: "No route set." },
      ],
      actions: [
        { name: "setRoute", label: "Set a route by hand", fields: [{ id: "route", label: "From → to", options: can }], disabled: can.length ? undefined : "No route can be set now." },
        ...(set.length ? [{ name: "cancelRoute", label: "Cancel a route", fields: [{ id: "route", label: "Route", options: set }] }] : []),
        ...(here.some((tr) => !this.manual.has(tr.id)) ? [{ name: "takeOver", label: "Take a train out of the program", fields: [{ id: "train", label: "Train", options: here.filter((tr) => !this.manual.has(tr.id)).map((tr) => ({ id: tr.id, label: tr.id })) }] }] : []),
        ...(this.manual.size ? [{ name: "handBack", label: "Give a train back to the program", fields: [{ id: "train", label: "Train", options: [...this.manual].map((id) => ({ id, label: id })) }] }] : []),
        { name: "switchProgram", label: this.auto ? "Switch the program off" : "Switch the program on", args: [this.auto ? "off" : "on"], disabled: !this.auto && this.offBy && this.offBy !== "you" ? "It is off by order." : undefined },
        { name: "restart", label: "Have a system restarted", fields: [{ id: "system", label: "System", options: ["describer", "route-setting"].map((id) => ({ id, label: this.it.system(id).name })) }] },
      ],
    };
  }

  /** The moves offered from a train: out of the program, or back. */
  _trainMenu(tr) {
    return this.manual.has(tr.id) ? [{ label: "Give it back to the program", name: "handBack", args: [tr.id] }] : [{ label: "Take it out of the program", name: "takeOver", args: [tr.id] }];
  }

  /**
   * The panel of the electronic interlocking as a sketch: the relay panel's track diagram, with the
   * trains where the train describer has them (a train it has lost is a mark without a number at
   * the section the interlocking shows occupied), and below it the systems as boxes joined by their
   * interfaces: a box in the colour of its system's condition, with its moves.
   */
  _sketch(st) {
    const base = super._sketch(st), X = (x) => 30 + x * 40, Y = (y) => y * 70 - 25;
    const items = base.items.filter((it) => it.kind !== "tag");
    const shown = new Map((this.knows.panel?.trains ?? []).map((x) => [x.id, x])), described = this.it.system("describer").up;
    for (const w of this._whereabouts()) {
      const tr = this.trains.find((x) => x.id === w.id);
      if (w.at == null || w.gone) continue;
      const k = described ? shown.get(w.id) : null, known = !!k?.head, head = known ? k.head : w.head;
      const [[x1, y1], [x2, y2]] = STATION.sections[head.section].draw[0], f = tr.dir > 0 ? head.frac : 1 - head.frac;
      const mine = this.manual.has(tr.id), late = this.t > tr.due + 60;
      items.push({
        id: `train-${tr.id}`, kind: "tag", x: X(x1 + (x2 - x1) * f), y: Y(y1 + (y2 - y1) * f), anchor: tr.dir > 0 ? "end" : "start",
        text: known ? `${tr.dir > 0 ? "" : "← "}${tr.id}${tr.dir > 0 ? " →" : ""}` : "?", tone: !known ? "bad" : mine ? "idle" : late ? "warn" : "train", alert: !known ? "bad" : undefined,
        title: known ? `${tr.id}: ${mine ? "yours, its routes are set by hand" : "the program's"}${late ? ", late" : ""}` : "A section is occupied and the train describer has no number for it",
        menu: this._trainMenu(tr),
      });
    }
    // the systems, below the tracks: from the interlocking to the platform display
    const order = ["timetable", "describer", "route-setting", "interlocking", "dispatching", "passenger-information"], top = 262, w = 168, h = 44, gap = 26, x0 = 30;
    const at = Object.fromEntries(order.map((id, i) => [id, { x: x0 + i * (w + gap), y: top }]));
    for (const i of this.it.interfaces) {
      const a = at[i.from], b = at[i.to];
      if (!a || !b) continue;
      const waiting = this.it.queue.filter((m) => m.via === i.id && this.t - m.sent >= 10).length, forward = b.x > a.x, near = Math.abs(order.indexOf(i.from) - order.indexOf(i.to)) === 1;
      const y = near ? top + h / 2 + (forward ? -7 : 7) : top + h + 10 + 7 * (order.indexOf(i.from) % 3);
      const tone = !this.it.system(i.from).up || !this.it.system(i.to).up ? "bad" : waiting ? "warn" : "muted";
      if (near) items.push({ kind: "line", x1: forward ? a.x + w : a.x, y1: y, x2: forward ? b.x : b.x + w, y2: y, tone, thin: true });
      else {
        const xa = a.x + w / 2 + (forward ? 20 : -20), xb = b.x + w / 2 + (forward ? -20 : 20);
        items.push({ kind: "line", x1: xa, y1: top + h, x2: xa, y2: y, tone, thin: true }, { kind: "line", x1: xa, y1: y, x2: xb, y2: y, tone, thin: true }, { kind: "line", x1: xb, y1: y, x2: xb, y2: top + h, tone, thin: true });
      }
    }
    for (const id of order) {
      const s = this.it.system(id), p = at[id], restarting = s.condition === "down" && s.until != null, off = id === "route-setting" && !this.auto;
      // (a stale system looks as if it ran: that is what makes it hard to see)
      const tone = s.condition === "down" ? "bad" : s.condition === "slow" ? "warn" : off ? "idle" : "ok";
      const state = restarting ? "restarting" : s.condition === "down" ? "down" : s.condition === "slow" ? "slow" : off ? "switched off" : "runs";
      const menu = [];
      if (id === "describer" || id === "route-setting") menu.push({ label: `Have it restarted`, name: "restart", args: [id], disabled: restarting ? "It is restarting." : undefined });
      if (id === "route-setting") {
        menu.push({ label: this.auto ? "Switch the program off" : "Switch the program on", name: "switchProgram", args: [this.auto ? "off" : "on"], disabled: !this.auto && this.offBy && this.offBy !== "you" ? "It is off by order." : undefined });
        for (const [pid, title] of Object.entries(PROGRAMS)) if (pid !== this.slot.filler.id && !this.fixed.program) menu.push({ label: `Program: ${title}`, name: "chooseProgram", args: [pid] });
      }
      items.push({ kind: "box", x: p.x, y: p.y, w, h, tone });
      items.push({
        id: `system-${id}`, kind: "text", x: p.x + w / 2, y: p.y + 19, anchor: "middle", text: s.name, tone: tone === "ok" ? undefined : tone, alert: s.condition === "down" && !restarting ? "bad" : s.condition === "slow" ? "warn" : undefined,
        title: `${s.name}: ${state}. ${s.purpose}${id === "route-setting" ? ` Program: ${this.slot.filler.title}.` : ""}`, menu: menu.length ? menu : undefined,
      });
      items.push({ kind: "text", x: p.x + w / 2, y: p.y + 36, anchor: "middle", small: true, tone: "muted", text: id === "route-setting" ? (off ? "switched off" : `${this.slot.filler.title}: ${state}`) : state });
    }
    return { ...base, title: "The panel and its systems", height: 345, label: `${base.label}; below it the six systems of the signal box, from the timetable system to the passenger information, each in the colour of its condition`, items };
  }
}
