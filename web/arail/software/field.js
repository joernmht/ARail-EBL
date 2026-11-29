/**
 * The field side of a station for a program with a user interface of its own (issue #298).
 *
 * A control program with its own screen (a track diagram, points and signals to click, routes of
 * its own) does not wait to be asked. It expects a railway to talk to: it is told which sections
 * are occupied, and it commands points and signals. Here ARail plays that railway. The program is
 * not imported and not imitated: it runs beside ARail, connected by a protocol it already speaks
 * or by ARail's API, and what it does reaches the interlocking through the route-setting slot
 * like any other program (slots.js): checked, counted, refusable.
 *
 * Three things, none of which knows a network:
 * - `fieldPlan`: the station as addresses (points, signals, feedback pins), from what a slot's
 *   program is told at the start (`hello`).
 * - `FieldStation`: what fills the slot. Commands for points and signals come in whenever the
 *   program sends them; with every cycle the station says what changed (`feedback`, `signal`,
 *   `point`, `refused`) and turns "signal to clear" into the route the points lie for.
 * - `dccex`: the commands and messages of a DCC-EX command station as text, the protocol the open
 *   control programs speak to one (RailControl's "DCC-EX TCP" was read for what it sends and
 *   understands; nothing of it is copied).
 *
 * The API of the same thing is `arail-field/1`: the plan, the state, the events and the commands
 * as JSON. tools/fieldbus.mjs serves both.
 * @module arail/software/field
 */

/** The format of the field interface's messages. */
export const FIELD_FORMAT = "arail-field/1";

/** Where the addresses of the points and of the signals start, and the first feedback pin. */
export const ADDRESSES = { points: 1, signals: 11, feedback: 1 };

/**
 * What the two states of an accessory command mean: 1 is a point straight ("+") and a signal at
 * clear, 0 a point diverging ("-") and a signal at stop. It is what RailControl sends; a program
 * that has it the other way round for points is served with `{ straight: 0 }`.
 */
export const STATES = { straight: 1, clear: 1 };

/**
 * The station as a program with its own screen addresses it.
 * @param {{station?: string, blocks: Array<{id: string, name?: string}>, points?: Array<{id: string, section: string}>, signals?: Array<{id: string, block: string, kind?: string}>,
 *   routes: Array<{id: string, signal: string, from: string, to: string, sections: string[], points?: Record<string, string>}>}} hello what a slot's program is told at the start
 * @param {{straight?: number}} [options] the state that means "straight" for a point (1)
 * @returns {{format: string, station: string, states: {straight: number, clear: number},
 *   points: Array<{id: string, address: number, section: string}>, signals: Array<{id: string, address: number, block: string, kind: string, routes: string[]}>,
 *   feedback: Array<{pin: number, section: string, name: string}>, routes: Array<{id: string, signal: string, from: string, to: string, points: Record<string, string>}>}}
 */
export function fieldPlan(hello, { straight = STATES.straight } = {}) {
  const routes = hello.routes.map((r) => ({ id: r.id, signal: r.signal, from: r.from, to: r.to, points: { ...(r.points ?? {}) } }));
  const points = (hello.points ?? []).map((p, i) => ({ id: p.id, address: ADDRESSES.points + i, section: p.section }));
  const signals = (hello.signals ?? []).map((s, i) => ({ id: s.id, address: ADDRESSES.signals + i, block: s.block, kind: s.kind ?? "main", routes: routes.filter((r) => r.signal === s.id).map((r) => r.id) }));
  // every section that reports whether it is occupied: the blocks, then the sections of the points
  const names = new Map(hello.blocks.map((b) => [b.id, b.name ?? b.id]));
  const sections = [...hello.blocks.map((b) => b.id), ...points.map((p) => p.section)];
  for (const r of hello.routes) for (const s of r.sections) if (!sections.includes(s)) sections.push(s);
  const feedback = sections.map((section, i) => ({ pin: ADDRESSES.feedback + i, section, name: names.get(section) ?? points.find((p) => p.section === section)?.id ?? section }));
  return { format: FIELD_FORMAT, station: hello.station ?? "", states: { straight: straight ? 1 : 0, clear: STATES.clear }, points, signals, feedback, routes };
}

/**
 * The plan as a table to build the program's own panel from (Markdown).
 * @param {ReturnType<typeof fieldPlan>} plan
 * @returns {string}
 */
export function planTable(plan) {
  const s = plan.states.straight, lines = [`# ${plan.station}: the addresses of its field`, ""];
  lines.push("| Point | Address | Straight (+) | Diverging (-) |", "| --- | ---: | ---: | ---: |");
  for (const p of plan.points) lines.push(`| ${p.id} | ${p.address} | ${s} | ${1 - s} |`);
  lines.push("", "| Signal | Address | Clear | Stop | Its routes (the points decide which) |", "| --- | ---: | ---: | ---: | --- |");
  for (const g of plan.signals) lines.push(`| ${g.id} | ${g.address} | ${plan.states.clear} | ${1 - plan.states.clear} | ${g.routes.join(", ")} |`);
  lines.push("", "| Feedback pin | Section | Name |", "| ---: | --- | --- |");
  for (const f of plan.feedback) lines.push(`| ${f.pin} | ${f.section} | ${f.name} |`);
  lines.push("", "| Route | Signal | Points |", "| --- | --- | --- |");
  for (const r of plan.routes) lines.push(`| ${r.id} | ${r.signal} | ${Object.entries(r.points).map(([p, v]) => `${p} ${v}`).join(", ") || "none"} |`);
  return lines.join("\n");
}

/**
 * The field of a station as what fills the route-setting slot: a program outside commands its
 * points and signals, and is told what its sections report.
 *
 * The points lie as they were last commanded; they start straight. A signal commanded to clear
 * asks the interlocking for the route from that signal that the points lie for, once; commanded
 * to stop, it takes that route back if no train is on it. A point under a route that stands is
 * locked: its command is refused. Whatever the interlocking refuses is said as an event.
 */
export class FieldStation {
  /**
   * @param {{id?: string, title?: string, source?: string, straight?: number, onEvent?: ((event: object) => void) | null}} [options] `title`: what the
   *   program outside is called; `onEvent`: told every event (`feedback`, `signal`, `point`, `refused`, `ignored`)
   */
  constructor({ id = "field", title = "A program with its own screen", source = "outside", straight = STATES.straight, onEvent = null } = {}) {
    this.id = id;
    this.title = title;
    this.about = "A control program outside ARail commands the points and signals of the station and is told which sections are occupied.";
    this.source = source;
    this.straight = straight ? 1 : 0;
    this.onEvent = onEvent;
    this.plan = null;
    /** The points as they lie ("+" or "-"), the signals as they were commanded ("stop" or "clear"), the sections that reported occupied. */
    this.points = new Map();
    this.signals = new Map();
    this.occupied = new Set();
    /** Whether the program has the power on (it says so; nothing depends on it). */
    this.power = true;
    /** What the program sent and the station has not looked at yet. */
    this.queue = [];
    /** The route each signal's clear asked for, until it is gone again: signal id → route id. */
    this.asked = new Map();
    this.t = 0;
    /** Counts: commands taken, refused here (a locked point, no route for the points as they lie), commands for locomotives (not obeyed: the trains run by the signals). */
    this.stats = { commands: 0, refused: 0, locos: 0, events: 0 };
  }

  /** Told once what does not change: the plan of addresses is made from it, and the field is as at the start. */
  start(hello) {
    this.plan = fieldPlan(hello, { straight: this.straight });
    this.points = new Map(this.plan.points.map((p) => [p.id, "+"]));
    this.signals = new Map(this.plan.signals.map((s) => [s.id, "stop"]));
    this.occupied = new Set();
    this.asked = new Map();
    this.queue = [];
  }

  _emit(event) {
    this.stats.events++;
    this.onEvent?.({ t: this.t, ...event });
  }

  /**
   * A command of the program outside: `{point, position: "+" | "-"}`, `{signal, aspect: "clear" |
   * "stop"}`, `{accessory: address, state: 0 | 1}` (a point or a signal by its address), `{power:
   * boolean}`, `{loco: address, speed}` (counted, not obeyed). It is looked at with the next cycle.
   * @param {object} c
   * @returns {{ok: boolean, reason?: string}}
   */
  command(c) {
    if (!this.plan) return { ok: false, reason: "The station has not started." };
    if (c?.power != null) {
      this.power = !!c.power;
      return { ok: true };
    }
    if (c?.loco != null) {
      this.stats.locos++;
      if (this.stats.locos === 1) this._emit({ type: "ignored", what: "loco", reason: "The trains of this station run by its signals: a command for a locomotive is counted, not obeyed." });
      return { ok: true };
    }
    let cmd = null;
    if (c?.accessory != null) {
      const address = Number(c.accessory), state = Number(c.state) ? 1 : 0;
      const p = this.plan.points.find((x) => x.address === address), s = this.plan.signals.find((x) => x.address === address);
      if (p) cmd = { point: p.id, position: state === this.plan.states.straight ? "+" : "-" };
      else if (s) cmd = { signal: s.id, aspect: state === this.plan.states.clear ? "clear" : "stop" };
      else return { ok: false, reason: `No point and no signal has the address ${c.accessory}.` };
    } else if (typeof c?.point === "string" && (c.position === "+" || c.position === "-")) {
      if (!this.points.has(c.point)) return { ok: false, reason: `There is no point ${c.point}.` };
      cmd = { point: c.point, position: c.position };
    } else if (typeof c?.signal === "string" && (c.aspect === "clear" || c.aspect === "stop")) {
      if (!this.signals.has(c.signal)) return { ok: false, reason: `There is no signal ${c.signal}.` };
      cmd = { signal: c.signal, aspect: c.aspect };
    } else return { ok: false, reason: "Not a command of the field: a point with a position, a signal with an aspect, or an accessory with a state." };
    // (a program may send one click several times over: the same command twice in a cycle is one)
    if (!this.queue.some((q) => q.point === cmd.point && q.signal === cmd.signal && q.position === cmd.position && q.aspect === cmd.aspect)) this.queue.push(cmd);
    return { ok: true };
  }

  /** The route from a signal that the points lie for, or null. */
  routeFor(signal) {
    return this.plan.routes.find((r) => r.signal === signal && Object.entries(r.points).every(([p, v]) => this.points.get(p) === v)) ?? null;
  }

  /**
   * A cycle: say what the sections report and what was refused, look at the commands that came,
   * and answer the slot with the routes they ask for.
   * @param {{t?: number, occupied?: string[], locked?: string[], routes?: Array<{id: string, from: string, train?: string | null, passed?: boolean}>, trains?: Array<{id: string, at: string | null}>,
   *   requests?: Array<{id: string, from: string, train: string}>, refused?: Array<{route: string, cancel?: boolean, reason: string}>}} o what the route setting knows now
   * @returns {{commands: object[]}}
   */
  decide(o) {
    this.t = o.t ?? this.t;
    const plan = this.plan, commands = [];
    if (!plan) return { commands };
    // what the sections report
    const now = new Set(o.occupied ?? []);
    for (const f of plan.feedback) {
      if (now.has(f.section) === this.occupied.has(f.section)) continue;
      this._emit({ type: "feedback", pin: f.pin, section: f.section, occupied: now.has(f.section) });
    }
    this.occupied = now;
    for (const r of o.refused ?? []) this._emit({ type: "refused", route: r.route, cancel: !!r.cancel, reason: r.reason });
    // a route asked for by a signal's clear that is gone again (its train has run, or it was taken back): the signal can ask anew
    const standing = new Map((o.routes ?? []).map((r) => [r.id, r]));
    for (const [signal, route] of [...this.asked]) if (!standing.has(route.id) && this.t - route.t > 4) this.asked.delete(signal);
    const locked = new Set(o.locked ?? []);
    for (const c of this.queue.splice(0)) {
      this.stats.commands++;
      if (c.point) {
        const p = plan.points.find((x) => x.id === c.point);
        if (this.points.get(c.point) === c.position) continue;
        if (locked.has(p.section) || now.has(p.section)) {
          this.stats.refused++;
          this._emit({ type: "refused", point: c.point, reason: `${c.point} is locked: ${now.has(p.section) ? "a train is on it" : "a route stands over it"}.` });
          continue;
        }
        this.points.set(c.point, c.position);
        this._emit({ type: "point", id: c.point, address: p.address, position: c.position });
        continue;
      }
      const s = plan.signals.find((x) => x.id === c.signal);
      this.signals.set(c.signal, c.aspect);
      this._emit({ type: "signal", id: c.signal, address: s.address, aspect: c.aspect });
      if (c.aspect === "stop") {
        const route = this.asked.get(c.signal);
        if (route && standing.has(route.id)) commands.push({ cancel: route.id });
        this.asked.delete(c.signal);
        continue;
      }
      if (this.asked.has(c.signal)) continue;
      const route = this.routeFor(c.signal);
      if (!route) {
        this.stats.refused++;
        this._emit({ type: "refused", signal: c.signal, reason: `No route from ${c.signal} for the points as they lie.` });
        continue;
      }
      // the train it is for: the one in the block before the signal, else the one the timetable released first from there
      const here = (o.trains ?? []).find((tr) => tr.at === s.block)?.id, q = (o.requests ?? []).find((x) => x.from === s.block && (!here || x.train === here));
      commands.push({ set: route.id, request: q?.id ?? (here ? `${here}/field` : "") });
      this.asked.set(c.signal, { id: route.id, t: this.t });
    }
    return { commands };
  }

  /** The field as it is: for the API's `state`. */
  state() {
    return {
      format: FIELD_FORMAT, t: this.t, power: this.power, points: Object.fromEntries(this.points), signals: Object.fromEntries(this.signals),
      occupied: this.plan ? this.plan.feedback.filter((f) => this.occupied.has(f.section)).map((f) => f.section) : [], stats: { ...this.stats },
    };
  }
}

/**
 * The text protocol of a DCC-EX command station, as far as a control program uses it against a
 * station: its commands read, and the station's messages written. A command is `<` a letter, its
 * numbers, `>`; several may come in one piece, or one in several.
 */
export const dccex = {
  /** The TCP port a DCC-EX command station listens on. */
  PORT: 2560,

  /**
   * Read what a program sent.
   * @param {string} text what came, with what was left over of the piece before in front
   * @returns {{commands: object[], rest: string}} the commands as the field takes them (`{power}`, `{accessory, state}`, `{loco, speed, forward}`), `{status: true}` for a
   *   question about the station, `{unknown}` for anything else; and the beginning of a command that is not complete yet
   */
  parse(text) {
    const commands = [];
    let rest = String(text);
    for (;;) {
      const a = rest.indexOf("<");
      if (a < 0) return { commands, rest: "" };
      const b = rest.indexOf(">", a);
      if (b < 0) return { commands, rest: rest.slice(a, a + 200) };
      const body = rest.slice(a + 1, b).trim(), op = body[0] ?? "", n = body.slice(1).trim().split(/\s+/).filter(Boolean).map(Number);
      rest = rest.slice(b + 1);
      if (op === "1" || op === "0") commands.push({ power: op === "1" });
      else if (op === "s") commands.push({ status: true });
      else if ((op === "a" || op === "T") && n.length === 2 && n.every(Number.isFinite)) commands.push({ accessory: n[0], state: n[1] ? 1 : 0 });
      // (an accessory by its decoder's address and output: four outputs to a decoder)
      else if (op === "a" && n.length === 3 && n.every(Number.isFinite)) commands.push({ accessory: (n[0] - 1) * 4 + n[1] + 1, state: n[2] ? 1 : 0 });
      else if (op === "t" && n.length >= 3 && n.every(Number.isFinite)) commands.push(n.length >= 4 ? { loco: n[1], speed: n[2], forward: !!n[3] } : { loco: n[0], speed: n[1], forward: !!n[2] });
      // (an output pin and a function of a locomotive are nothing of the field's)
      else if (op === "Z" || op === "F" || op === "f") commands.push({ nothing: op });
      else commands.push({ unknown: body.slice(0, 40) });
    }
  },

  /** A section reports occupied (`<Q pin>`) or free (`<q pin>`). */
  feedback(pin, occupied) {
    return `<${occupied ? "Q" : "q"} ${pin}>`;
  },

  /** The power, as the station says it. */
  power(on) {
    return `<p${on ? 1 : 0}>`;
  },

  /** What the station answers when asked what it is: a DCC-EX command station by its protocol, ARail by its name. */
  status(station) {
    return `<iDCC-EX V-0.0.0 / ARail ${String(station).replace(/[<>]/g, "")} / ${FIELD_FORMAT}>`;
  },
};
