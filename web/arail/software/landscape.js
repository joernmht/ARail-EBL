/**
 * Software inside the world: the railway's IT landscape as simulated systems (issue #297).
 *
 * A railway runs on software as much as on track. Here each system is a thing of its own: it has an
 * owner, a purpose, the data it keeps, the roles that use it, a place where it runs and a condition.
 * Systems are joined by interfaces; what one system knows reaches the next as a message that takes
 * its time on the way. So a late train is also a chain of messages, and each link of the chain can
 * fail: a system is down (it hears nothing and says nothing), slow (what it sends comes late) or
 * stale (it goes on sending, but what it knew when it stopped following: wrong data, not no data).
 *
 * The model is abstract and made for teaching: fictional systems, no vendor's product, and no
 * description of how a real system is attacked. It runs without the world and without the DOM, in
 * Node and in the browser, and is deterministic: the same seed, the same sends and the same faults
 * at the same times give the same deliveries.
 * @module arail/software/landscape
 */
import { createRng, hashKey } from "../core/math.js";

/** The conditions of a system: as it should be, slow, stale (it sends what it knew), down. */
export const CONDITIONS = ["running", "slow", "stale", "down"];

/** How much longer a slow system's messages take, unless a fault says otherwise. */
export const SLOW_FACTOR = 12;

/** How many of the last messages a landscape keeps for a page to draw. */
export const TRAIL = 60;

/**
 * @typedef {object} SystemSpec
 * @property {string} id
 * @property {string} name what people at the screens call it
 * @property {string} [name_de] the German term
 * @property {string} owner the party it belongs to (a party of the game's flows: "infrastructure-manager")
 * @property {string} purpose one sentence: what it is for
 * @property {string[]} [data] what it keeps
 * @property {string[]} [users] the roles at its screens (ids of the role catalogue)
 * @property {string} [runs_at] where it runs ("signal-box", "data-centre", "station")
 * @property {string} [version]
 * @property {boolean} [vital] a safety system: it checks what it is told and cannot be exchanged
 * @property {string} [slot] the slot it offers: its logic can be exchanged (slots.js)
 */

/**
 * @typedef {object} InterfaceSpec
 * @property {string} id
 * @property {string} from the system that sends
 * @property {string} to the system that receives
 * @property {string} carries the kind of message ("position", "route-command")
 * @property {"event" | "state"} [mode] an event queues up; of a state only the latest counts
 * @property {number} [latency_s] how long a message is on its way (s)
 * @property {number} [jitter_s] how much longer it may take, drawn by the seed (s)
 */

/** A software system of the landscape, with its condition. */
export class SoftwareSystem {
  /** @param {SystemSpec} spec */
  constructor(spec) {
    this.id = spec.id;
    this.name = spec.name;
    this.name_de = spec.name_de ?? null;
    this.owner = spec.owner;
    this.purpose = spec.purpose;
    this.data = spec.data ?? [];
    this.users = spec.users ?? [];
    this.runs_at = spec.runs_at ?? null;
    this.version = spec.version ?? "1.0";
    this.vital = !!spec.vital;
    this.slot = spec.slot ?? null;
    /** @type {"running" | "slow" | "stale" | "down"} */
    this.condition = "running";
    /** Since when it is in its condition (s), when the condition ends by itself (s, or null), and how much slower it is. */
    this.since = 0;
    this.until = null;
    this.factor = 1;
    /** The last message of each kind it sent while it followed: what a stale system goes on sending. */
    this.last = new Map();
    /** How often it was restarted, and how long it has not been running in all (s). */
    this.restarts = 0;
    this.out_s = 0;
  }

  /** Whether it hears and says anything at all. */
  get up() {
    return this.condition !== "down";
  }
}

/** The systems of a railway with the interfaces between them, and the messages on their way. */
export class Landscape {
  /**
   * @param {{systems: SystemSpec[], interfaces: InterfaceSpec[], seed?: number}} spec
   */
  constructor({ systems, interfaces, seed = 1 }) {
    this.seed = seed;
    /** @type {Map<string, SoftwareSystem>} */
    this.systems = new Map(systems.map((s) => [s.id, new SoftwareSystem(s)]));
    this.interfaces = interfaces.map((i) => ({ mode: "event", latency_s: 1, jitter_s: 0, ...i, sent: 0, delivered: 0, lost: 0, late: 0, last_at: null }));
    for (const i of this.interfaces) for (const end of [i.from, i.to]) if (!this.systems.has(end)) throw new Error(`Interface ${i.id}: no system "${end}"`);
    /** The time of the landscape (s), set by `step`. */
    this.t = 0;
    /** Messages on their way: `{n, via, from, to, kind, payload, sent, due, stale}`. */
    this.queue = [];
    /** The last messages delivered or lost, for a page (`{n, via, from, to, kind, sent, at, lost, stale}`). */
    this.trail = [];
    this._n = 0;
    /** What each system does with what arrives: system id → `(message) => void`. */
    this._handlers = new Map();
    /** What happened to the systems, in order: `{t, system, condition, cause}`. */
    this.history = [];
  }

  /** A system by its id. */
  system(id) {
    const s = this.systems.get(id);
    if (!s) throw new Error(`No system "${id}"`);
    return s;
  }

  /** The interfaces that leave a system (optionally: that carry a kind of message). */
  from(id, kind = null) {
    return this.interfaces.filter((i) => i.from === id && (kind == null || i.carries === kind));
  }

  /** What a system does with a message that arrives (one handler per system). */
  on(id, fn) {
    this.system(id);
    this._handlers.set(id, fn);
  }

  /**
   * A system sends a message of a kind: it goes onto every interface from that system that carries
   * the kind. A system that is down sends nothing; a stale one sends what it sent last while it
   * still followed; a slow one's messages take longer.
   * @param {string} from the sending system
   * @param {string} kind
   * @param {object} payload
   * @returns {number} how many messages went onto their way
   */
  send(from, kind, payload) {
    const sys = this.system(from);
    if (!sys.up) return 0;
    let body = payload, stale = false;
    if (sys.condition === "stale") {
      if (!sys.last.has(kind)) return 0;
      body = sys.last.get(kind);
      stale = true;
    } else sys.last.set(kind, payload);
    let n = 0;
    for (const i of this.from(from, kind)) {
      const jitter = i.jitter_s ? createRng(hashKey(this.seed, "it", i.id, i.sent)).next() * i.jitter_s : 0;
      const due = this.t + (i.latency_s + jitter) * (sys.condition === "slow" ? sys.factor : 1);
      // of a state only the latest is on its way
      if (i.mode === "state") this.queue = this.queue.filter((m) => m.via !== i.id);
      this.queue.push({ n: ++this._n, via: i.id, from, to: i.to, kind, payload: body, sent: this.t, due, stale });
      i.sent++;
      n++;
    }
    return n;
  }

  /**
   * The landscape goes on to a time: conditions that end by themselves end, and what is due arrives,
   * in the order it was sent. A message to a system that is down is lost.
   * @param {number} t the time now (s)
   * @returns {object[]} the messages delivered
   */
  step(t) {
    const dt = Math.max(0, t - this.t);
    this.t = t;
    for (const sys of this.systems.values()) {
      if (sys.condition !== "running") sys.out_s += dt;
      if (sys.until != null && t >= sys.until) this._set(sys, "running", "over");
    }
    const due = this.queue.filter((m) => m.due <= t).sort((a, b) => a.due - b.due || a.n - b.n);
    if (!due.length) return [];
    this.queue = this.queue.filter((m) => m.due > t);
    const out = [];
    for (const m of due) {
      const i = this.interfaces.find((x) => x.id === m.via), to = this.system(m.to), lost = !to.up;
      if (lost) i.lost++;
      else {
        i.delivered++;
        i.last_at = t;
        if (m.due - m.sent > 2 * (i.latency_s + i.jitter_s) + 1e-9) i.late++;
      }
      this.trail.push({ n: m.n, via: m.via, from: m.from, to: m.to, kind: m.kind, sent: m.sent, at: t, lost, stale: m.stale });
      if (this.trail.length > TRAIL) this.trail.splice(0, this.trail.length - TRAIL);
      if (lost) continue;
      out.push(m);
      this._handlers.get(m.to)?.(m);
    }
    return out;
  }

  _set(sys, condition, cause, { until = null, factor = 1 } = {}) {
    sys.condition = condition;
    sys.since = this.t;
    sys.until = until;
    sys.factor = condition === "slow" ? factor : 1;
    this.history.push({ t: this.t, system: sys.id, condition, cause });
  }

  /**
   * A system leaves its normal condition: "down" (an outage), "slow" (latency and queues), "stale"
   * (a bug: it sends what it knew). It stays so until `restore`, a `restart`, or `until`.
   * @param {string} id
   * @param {"slow" | "stale" | "down"} condition
   * @param {{until?: number | null, factor?: number, cause?: string}} [options]
   */
  fail(id, condition, { until = null, factor = SLOW_FACTOR, cause = "fault" } = {}) {
    if (!CONDITIONS.includes(condition) || condition === "running") throw new Error(`No fault "${condition}"`);
    const sys = this.system(id);
    this._set(sys, condition, cause, { until, factor });
    // what a system that is down had still to say is gone with it
    if (condition === "down") this.queue = this.queue.filter((m) => m.from !== id);
  }

  /** A system runs again as it should. */
  restore(id, cause = "restored") {
    const sys = this.system(id);
    if (sys.condition !== "running") this._set(sys, "running", cause);
  }

  /**
   * Restart a system: it is down for a while, and comes up knowing nothing of before (what it would
   * send stale is forgotten). Whatever was wrong with it is gone.
   * @param {string} id
   * @param {number} duration_s how long it is down
   */
  restart(id, duration_s) {
    const sys = this.system(id);
    this._set(sys, "down", "restart", { until: this.t + Math.max(0, duration_s) });
    sys.last.clear();
    sys.restarts++;
    this.queue = this.queue.filter((m) => m.from !== id);
  }

  /** The systems that are not as they should be. */
  get troubled() {
    return [...this.systems.values()].filter((s) => s.condition !== "running");
  }

  /** The landscape as plain data, for a page: the systems with their condition, the interfaces with their counts, the last messages. */
  state() {
    return {
      t: this.t,
      systems: [...this.systems.values()].map((s) => ({
        id: s.id, name: s.name, name_de: s.name_de, owner: s.owner, purpose: s.purpose, data: s.data, users: s.users, runs_at: s.runs_at, version: s.version, vital: s.vital, slot: s.slot,
        condition: s.condition, since: s.since, until: s.until, restarts: s.restarts,
      })),
      interfaces: this.interfaces.map((i) => ({ id: i.id, from: i.from, to: i.to, carries: i.carries, mode: i.mode, latency_s: i.latency_s, sent: i.sent, delivered: i.delivered, lost: i.lost, late: i.late, on_the_way: this.queue.filter((m) => m.via === i.id).length, last_at: i.last_at })),
      trail: this.trail.slice(),
    };
  }
}

/**
 * What is wrong with a landscape's description: ids used twice, interfaces to nowhere, a system
 * nothing leads to or from. Empty when it is sound.
 * @param {{systems: SystemSpec[], interfaces: InterfaceSpec[]}} spec
 * @returns {string[]}
 */
export function validateLandscape({ systems = [], interfaces = [] }) {
  const problems = [], ids = new Set();
  for (const s of systems) {
    if (!s.id || !s.name || !s.owner || !s.purpose) problems.push(`System ${s.id ?? "?"}: needs an id, a name, an owner and a purpose.`);
    if (ids.has(s.id)) problems.push(`System ${s.id}: the id is used twice.`);
    ids.add(s.id);
  }
  const seen = new Set();
  for (const i of interfaces) {
    if (seen.has(i.id)) problems.push(`Interface ${i.id}: the id is used twice.`);
    seen.add(i.id);
    for (const end of [i.from, i.to]) if (!ids.has(end)) problems.push(`Interface ${i.id}: no system "${end}".`);
    if (!i.carries) problems.push(`Interface ${i.id}: it carries nothing.`);
    if (i.latency_s != null && !(i.latency_s >= 0)) problems.push(`Interface ${i.id}: its latency is below zero.`);
  }
  for (const s of systems) if (!interfaces.some((i) => i.from === s.id || i.to === s.id)) problems.push(`System ${s.id}: no interface leads to or from it.`);
  return problems;
}
