/**
 * Slots: the places of the IT landscape where a system's logic can be exchanged (issue #298).
 *
 * A slot belongs to one system of a landscape (landscape.js) and has an interface: what the program
 * in it is told, and what it may answer. ARail's own logic fills every slot and stays the reference;
 * another program that speaks the interface can take its place: a module of this page (a student's
 * algorithm), or a program outside the browser that is asked line by line (tools/testbed.mjs).
 * Whatever fills a slot reaches the railway only through it: its answers are checked here (a
 * command the interface does not know is dropped and counted), a program that throws or answers
 * nonsense is counted and treated as silent, and the system behind the slot is still only one
 * system among others (the interlocking checks every route it is asked for).
 *
 * The interface `arail-slot/1` is three messages, as plain JSON:
 * - `hello`: once, what does not change (the station's blocks and routes, the timetable, settings);
 * - `observe`: with every cycle, what the system knows now; the answer is `{commands: [...]}`;
 * - `bye`: the run is over.
 * See docs/software.md for the fields.
 * @module arail/software/slots
 */

/** The format of the slot interface. */
export const SLOT_FORMAT = "arail-slot/1";

/** The most commands one answer may hold: more are dropped (a program that floods is not obeyed). */
export const COMMANDS_MAX = 12;

/**
 * The slots of ARail's landscapes: the system each belongs to, what its program is told, and the
 * commands it may give (each with the fields it must have).
 */
export const SLOTS = {
  "route-setting": {
    id: "route-setting",
    system: "route-setting",
    title: "Automatic route setting",
    title_de: "Zuglenkung",
    about: "Asks the interlocking for the routes of the trains: which route, for which train, when. The interlocking checks each one and refuses what is not safe.",
    told: ["trains", "requests", "routes", "occupied", "locked", "closed", "refused"],
    commands: { set: ["set"], cancel: ["cancel"] },
  },
};

/**
 * @typedef {object} Filler what fills a slot
 * @property {string} id
 * @property {string} title
 * @property {string} [about] what it does, in a sentence
 * @property {string} [source] where it comes from (a repository, "ARail")
 * @property {string} [licence]
 * @property {(hello: object) => (void | Promise<void>)} [start] told once what does not change
 * @property {(observation: object) => ({commands: object[]} | Promise<{commands: object[]}>)} decide asked with every cycle
 * @property {() => (void | Promise<void>)} [stop] the run is over
 */

/** The programs that can fill each slot, by the slot's id and their own: a function that makes one. */
const FILLERS = new Map();

/**
 * Add a program that can fill a slot.
 * @param {string} slot a slot's id
 * @param {string} id the program's id
 * @param {(settings?: object) => Filler} make makes one (each run gets its own)
 */
export function registerFiller(slot, id, make) {
  if (!SLOTS[slot]) throw new Error(`No slot "${slot}"`);
  if (!FILLERS.has(slot)) FILLERS.set(slot, new Map());
  FILLERS.get(slot).set(id, make);
}

/** The ids of the programs that can fill a slot, in the order they were added. */
export const fillersOf = (slot) => [...(FILLERS.get(slot)?.keys() ?? [])];

/**
 * Make a program for a slot.
 * @param {string} slot
 * @param {string} id
 * @param {object} [settings]
 * @returns {Filler}
 */
export function makeFiller(slot, id, settings = {}) {
  const make = FILLERS.get(slot)?.get(id);
  if (!make) throw new Error(`No program "${id}" for the slot "${slot}"`);
  return make(settings);
}

/**
 * An answer as the slot takes it: the commands the interface knows, with what was wrong with the
 * rest. Nothing a program answers can throw here.
 * @param {string} slot
 * @param {unknown} reply
 * @param {{routes?: Array<{id: string}>}} [hello] what the program was told at the start (a route must be one of these)
 * @returns {{commands: object[], problems: string[]}}
 */
export function checkReply(slot, reply, hello = {}) {
  // (what was answered, to say what was wrong with it: an answer that cannot be written as JSON is named as that)
  const shown = (c) => {
    try {
      return JSON.stringify(c)?.slice(0, 80);
    } catch {
      return "something that is no JSON";
    }
  };
  const def = SLOTS[slot], problems = [], commands = [];
  if (!def) return { commands, problems: [`No slot "${slot}"`] };
  const list = reply && typeof reply === "object" && Array.isArray(reply.commands) ? reply.commands : null;
  if (!list) return { commands, problems: ["The answer has no list of commands."] };
  const routes = hello.routes ? new Set(hello.routes.map((r) => r.id)) : null;
  for (const c of list.slice(0, COMMANDS_MAX)) {
    const kind = c && typeof c === "object" ? Object.keys(def.commands).find((k) => def.commands[k].every((f) => typeof c[f] === "string")) : null;
    if (!kind) problems.push(`Not a command of this slot: ${shown(c)}`);
    else if (routes && !routes.has(c[kind])) problems.push(`No such route: ${c[kind]}`);
    else commands.push({ [kind]: c[kind], ...(typeof c.request === "string" ? { request: c.request } : {}) });
  }
  if (list.length > COMMANDS_MAX) problems.push(`${list.length} commands in one answer: only the first ${COMMANDS_MAX} are taken.`);
  return { commands, problems };
}

/** A slot with the program in it, and the count of what the program did. */
export class Slot {
  /**
   * @param {string} id the slot's id (SLOTS)
   * @param {Filler} filler the program in it
   */
  constructor(id, filler) {
    if (!SLOTS[id]) throw new Error(`No slot "${id}"`);
    if (typeof filler?.decide !== "function") throw new Error(`The program for the slot "${id}" needs a decide(observation)`);
    this.id = id;
    this.def = SLOTS[id];
    this.filler = filler;
    this.hello = null;
    /** Calls, commands taken, answers with something wrong, errors and silences, and the time the program took (ms of the computer's clock: not part of the simulation). */
    this.stats = { calls: 0, commands: 0, problems: 0, errors: 0, ms: 0, slowest_ms: 0 };
    /** What was wrong, the last few: `{t, text}`. */
    this.faults = [];
  }

  /**
   * Tell the program once what does not change.
   * @param {object} hello
   * @returns {void | Promise<void>}
   */
  start(hello) {
    this.hello = { format: SLOT_FORMAT, slot: this.id, ...hello };
    try {
      return this.filler.start?.(this.hello);
    } catch (e) {
      this._fault(0, `start: ${e.message}`);
      return undefined;
    }
  }

  /**
   * Ask the program. An answer comes back at once (a program of this page) or as a promise (one
   * that is elsewhere); either way it goes through `take`, which checks it.
   * @param {object} observation
   * @returns {{commands: object[]} | Promise<unknown> | null} null: the program threw
   */
  ask(observation) {
    this.stats.calls++;
    try {
      return this.filler.decide(observation);
    } catch (e) {
      this._fault(observation?.t ?? 0, e.message);
      return null;
    }
  }

  /**
   * Take an answer: the commands the interface knows.
   * @param {unknown} reply
   * @param {{t?: number, ms?: number}} [options] when it was asked (s of the run), how long the program took (ms)
   * @returns {object[]}
   */
  take(reply, { t = 0, ms = 0 } = {}) {
    this.stats.ms += ms;
    this.stats.slowest_ms = Math.max(this.stats.slowest_ms, ms);
    if (reply && typeof reply === "object" && typeof reply.error === "string") {
      this._fault(t, reply.error);
      return [];
    }
    const { commands, problems } = checkReply(this.id, reply, this.hello ?? {});
    for (const p of problems) {
      this.stats.problems++;
      this._note(t, p);
    }
    this.stats.commands += commands.length;
    return commands;
  }

  /** The program did not answer, or threw: it is silent for this cycle. */
  _fault(t, text) {
    this.stats.errors++;
    this._note(t, text);
  }

  _note(t, text) {
    this.faults.push({ t, text: String(text).slice(0, 200) });
    if (this.faults.length > 20) this.faults.shift();
  }

  /** The run is over. */
  stop() {
    try {
      return this.filler.stop?.();
    } catch {
      return undefined;
    }
  }
}
