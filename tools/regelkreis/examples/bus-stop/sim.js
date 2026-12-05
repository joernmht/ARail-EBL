/**
 * A bus stop, its passengers and the town council: a small simulation with the control mechanisms
 * regelkreis finds by itself. Run it with `node examples/bus-stop/run.js`.
 *
 * - Each passenger's **mood** falls while they wait (faster in a crowd), jumps up when they board and
 *   down when a full bus leaves them behind (rates, impulses, saturation).
 * - The operator **learns** how long people wait, as a smoothed value (a first-order lag), and plans
 *   the next bus by it.
 * - The council's **patience** falls with every complaint. Below one mark the council phones and the
 *   operator decides what to say (a person in the loop); below another it acts. Whether an
 *   explanation is accepted is drawn at random.
 */

/** A small deterministic random number generator (mulberry32). */
export function createRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, chance: (p) => next() < p, uniform: (lo, hi) => lo + (hi - lo) * next() };
}

/** How a passenger's mood changes: per second while waiting, and at events. */
export const MOOD = { wait: 0.0005, crowd: 0.00004, long_wait_s: 600, long: 0.001, board: 0.1, left_behind: -0.2, cancelled: -0.15 };
/** The council's patience: where it starts, its two marks, and what moves it. */
export const PATIENCE = { start: 100, call: 70, act: 40, complaint: -8, promise: 15, explained: 10, refused: -5, quiet: 0.01 };
/** How often an explanation is accepted, when it is true and when it is not. */
const ACCEPT = { true: 0.8, false: 0.3 };
/** How much one wait counts in what the operator expects. */
const LEARN = 0.2;
/** Places on a bus. */
const SEATS = 30;

export class Passenger {
  constructor(id, mood) {
    this.id = id;
    this.mood = Math.min(1, Math.max(0, mood));
    this.waited = 0;
  }
}

export class BusStop {
  /**
   * @param {object} [opts]
   * @param {number} [opts.seed]
   * @param {(question: object) => string | number} [opts.answer] the operator's answer to a call (default: the fallback)
   */
  constructor({ seed = 1, answer = null } = {}) {
    this.rng = createRng(seed);
    this.people = [];
    this.t = 0;
    this.nextBus = 480;
    this.expected = 300; // what the operator expects a wait to be (s)
    this.patience = PATIENCE.start;
    this.called = false;
    this.acted = false;
    this.answer = answer;
    this.log = [];
    this.n = 0;
  }

  /** One step of `dt` seconds. */
  step(dt) {
    this.t += dt;
    if (this.rng.chance(0.03 * dt)) this.people.push(new Passenger(++this.n, this.rng.uniform(0.6, 0.95)));
    const crowd = this.people.length;
    for (const p of this.people) {
      p.waited += dt;
      p.mood -= (MOOD.wait + MOOD.crowd * crowd + (p.waited > MOOD.long_wait_s ? MOOD.long : 0)) * dt;
      p.mood = Math.min(1, Math.max(0, p.mood));
    }
    // a quiet stop gives the council some patience back
    if (!crowd) this.patience = Math.min(100, this.patience + PATIENCE.quiet * dt);
    if (this.t >= this.nextBus) this._arrive();
  }

  /** A bus comes: some board, the others are left behind; the operator learns the wait. */
  _arrive() {
    if (this.rng.chance(0.1)) {
      for (const p of this.people) p.mood = Math.max(0, p.mood - 0.15);
      this.log.push(`${this.t}s: the bus is cancelled`);
    } else {
      const on = this.people.slice(0, SEATS);
      for (const p of on) {
        p.mood = Math.min(1, p.mood + MOOD.board);
        this.expected += LEARN * (p.waited - this.expected);
      }
      const left = this.people.slice(SEATS);
      for (const p of left) this._leftBehind(p);
      this.people = left;
      this._report(on);
    }
    // the operator's controller: the longer the learned wait, the sooner the next bus
    this.nextBus = this.t + Math.max(180, Math.min(900, 1200 - 2 * this.expected));
  }

  _leftBehind(p) {
    p.mood = Math.max(0, p.mood + MOOD.left_behind);
  }

  /** Unhappy people write to the council. */
  _report(on) {
    const unhappy = on.filter((p) => p.mood < 0.3).length;
    if (unhappy > 3) this._patience(PATIENCE.complaint * Math.min(3, unhappy / 4));
    this._check();
  }

  /** The council's patience moves (clamped to 0 … 100). */
  _patience(by) {
    this.patience = Math.max(0, Math.min(100, this.patience + by));
  }

  /** Below its marks the council acts, or phones. */
  _check() {
    if (this.patience < PATIENCE.act && !this.acted) this._acts();
    else if (this.patience < PATIENCE.call && !this.called) this._call();
  }

  _call() {
    this.called = true;
    this.ask({
      id: "council", title: "The council is on the phone: people are left standing at the stop.",
      options: [{ id: "promise", label: "Promise a bus every ten minutes" }, { id: "explain", label: "Explain: the buses were full" }],
      fallback: "explain",
      then: (o) => {
        if (o === "promise") {
          this._patience(PATIENCE.promise);
          this.expected = Math.min(this.expected, 300);
        } else {
          const taken = this.rng.next() < ACCEPT[this.people.length > SEATS];
          this._patience(taken ? PATIENCE.explained : PATIENCE.refused);
        }
      },
    });
  }

  _acts() {
    this.acted = true;
    this.log.push(`${this.t}s: the council orders a second bus line`);
  }

  /** A question for the operator: answered at once (by `answer`, else by the fallback). */
  ask(q) {
    const a = this.answer ? this.answer(q) : q.fallback;
    this.log.push(`${this.t}s: ${q.title} → ${a}`);
    q.then(a);
  }
}
