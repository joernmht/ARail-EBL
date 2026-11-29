/**
 * Programs for the slot "route-setting" (slots.js): which route the interlocking is asked for, for
 * which train, when.
 *
 * Two of them, made to differ:
 *
 * - `timetable` is ARail's own and the reference: the routes in the order of the plan. The next
 *   train of each direction gets its entry route into its planned track; a train that stops leaves
 *   at its time; a freight train lets the trains planned before it go first. It knows the timetable
 *   and nothing else: a train that comes late is waited for.
 * - `first-come` is a port of the dispatching rules of tc49 (https://github.com/rails49/control,
 *   MIT licence, © 2026 Bernhard Boser; see THIRD_PARTY_NOTICES.md), a dispatcher for model
 *   railroads: requests are served in the order they arrive; a route is chosen among the candidates
 *   to where the train must get to (fewest moves, then least congested, then by name); a move is
 *   granted when what it needs is free and the state after it is safe, by a banker's check over the
 *   trains' remaining routes (`safe`), so that no order of arrival ends in a deadlock. It knows
 *   where each train must get to and nothing of the timetable's order, of a train's class or of a
 *   connection. This is the rules, written again in JavaScript for ARail's stations, not that
 *   program: the program itself can fill the slot from outside (tools/testbed.mjs).
 *
 * Both are told the same (the slot's `hello` and `observe`) and answer the same (`{commands}`).
 * A station is blocks (where a train can stand: a platform track, a stretch of open line) and
 * routes between them (each from one block into the next, over its points).
 * @module arail/software/route-setting
 */
import { registerFiller } from "./slots.js";

/** A command is not sent again for a route this long (s): the first one may still be on its way. */
export const RESEND_S = 8;

/** How many candidate routes the first-come program tries for a request (tc49's `k`). */
export const DEFAULT_K = 3;

/** ARail's programs for the slot, by their id: what a page calls them. */
export const PROGRAMS = { timetable: "By the timetable", "first-come": "First come, first served" };

/* ------------------------------------------------------------------ what both programs read */

/** The station as a program is told it: its routes by id and by the block they leave, its blocks. */
function stationOf(hello) {
  const routes = new Map(hello.routes.map((r) => [r.id, r])), leaving = new Map(), blocks = new Map(hello.blocks.map((b) => [b.id, b]));
  for (const r of hello.routes) leaving.set(r.from, [...(leaving.get(r.from) ?? []), r]);
  return { routes, leaving, blocks, sinks: new Set(hello.blocks.filter((b) => b.kind === "line" && !(leaving.get(b.id)?.length)).map((b) => b.id)) };
}

/** What an observation says about the routes and sections now. */
function nowOf(o) {
  return {
    occupied: new Set(o.occupied ?? []), locked: new Set(o.locked ?? []), closed: new Set(o.closed ?? []),
    // a route a train has passed its signal on no longer stands in the way of the next one from that signal
    fromSet: new Set((o.routes ?? []).filter((r) => !r.passed).map((r) => r.from)),
    set: new Map((o.routes ?? []).map((r) => [r.id, r])),
    at: new Map((o.trains ?? []).map((x) => [x.id, x])),
  };
}

/**
 * The request at the head of each block's queue, for the blocks trains come in on (the open line):
 * the train that is in the block, else the one expected first. A route from the signal at the end of
 * that block is taken by whichever train reaches it, so it can only be asked for the head.
 * @returns {Map<string, object>} block → request
 */
export function heads(o, st, now) {
  const out = new Map();
  for (const q of o.requests) {
    if (st.blocks.get(q.from)?.kind !== "line") continue;
    const here = now.at.get(q.train)?.at ?? null;
    if (here != null && here !== q.from) continue;
    const best = out.get(q.from), rank = (x) => [(now.at.get(x.train)?.at ?? null) === x.from ? 0 : 1, x.expected ?? 0, x.id];
    const less = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1);
    if (!best || less(rank(q), rank(best)) < 0) out.set(q.from, q);
  }
  return out;
}

/** Why a route cannot be asked for now, as far as the program knows: "closed", "held" (a section is occupied or locked), "signal" (a route from its signal is set), or null. */
export function obstacleOf(route, now) {
  if (now.closed.has(route.to)) return "closed";
  if (now.fromSet.has(route.from)) return "signal";
  for (const s of route.sections) if (now.occupied.has(s) || now.locked.has(s)) return "held";
  return null;
}

/* ------------------------------------------------------------------ the reference: by the timetable */

/**
 * ARail's own route setting, by the timetable.
 * @returns {import("./slots.js").Filler}
 */
export function timetableProgram() {
  let st = null, plan = new Map(), sent = new Map();
  return {
    id: "timetable",
    title: PROGRAMS.timetable,
    about: "The routes in the order of the plan: the next train of each direction into its planned track, a departure at its time, a freight train after the trains planned before it.",
    source: "ARail",
    licence: "Apache-2.0",
    start(hello) {
      st = stationOf(hello);
      plan = new Map(hello.timetable.map((x) => [x.train, x]));
      sent = new Map();
    },
    decide(o) {
      const now = nowOf(o), commands = [];
      const ask = (route, q) => {
        if (!route || obstacleOf(route, now) || now.set.has(route.id) || o.t - (sent.get(route.id) ?? -Infinity) < RESEND_S) return;
        sent.set(route.id, o.t);
        // (a route asked for in this answer stands in the way of the next one)
        now.fromSet.add(route.from);
        for (const s of route.sections) now.locked.add(s);
        commands.push({ set: route.id, request: q.id });
      };
      const head = heads(o, st, now);
      for (const q of o.requests) {
        const here = now.at.get(q.train)?.at ?? null, p = plan.get(q.train), entering = st.blocks.get(q.from)?.kind === "line";
        if (entering && (here == null || here === q.from)) {
          // an entry route only for the next train at that signal
          if (head.get(q.from) !== q) continue;
          const want = q.via ?? q.to[0];
          let route = st.leaving.get(q.from)?.find((r) => r.to === want);
          // its track is closed: the first other track from that signal
          if (route && now.closed.has(route.to)) route = st.leaving.get(q.from).find((r) => r.to !== want && st.blocks.get(r.to)?.kind === "track" && !now.closed.has(r.to)) ?? route;
          ask(route, q);
          continue;
        }
        if (here == null || q.to.includes(here) || st.blocks.get(here)?.kind !== "track") continue;
        // from a platform track on: a wait that was ordered; a train that stops only once it stands; a freight train after the trains planned before it
        if (q.held || (p?.stops && !now.at.get(q.train)?.standing)) continue;
        if (p?.yields && [...plan.values()].some((x) => x.train !== q.train && x.dir === p.dir && x.due < p.due && !(q.ahead ?? []).includes(x.train) && x.via !== here && !left(now.at.get(x.train), x))) continue;
        ask(st.leaving.get(here)?.find((r) => q.to.includes(r.to)), q);
      }
      return { commands };
    },
  };
}

/** Whether a train of the timetable has left the station: it is gone, or on the line it leaves by. */
function left(tr, p) {
  return !!tr && (tr.gone || tr.at === p.to);
}

/* ------------------------------------------------------------------ first come: the rules of tc49 */

/**
 * The route-aware banker's safety check of tc49 (`safe()` in its dispatcher/safety.py). A state is
 * safe when some ordering of the active trains lets each traverse its exact remaining route, with
 * earlier trains parked on their destinations and later trains frozen in place. Idle trains are
 * permanent obstacles.
 *
 * One thing is ARail's: `sinks`, the blocks at the edge of the station (the open line a train
 * leaves by). A train that arrives there has left: it parks on nothing.
 * @param {Record<string, string>} cur each active train's occupied block
 * @param {Record<string, string[]>} rem the blocks of its route strictly after `cur`, ending at its destination
 * @param {Iterable<string>} idle the blocks held by idle trains
 * @param {Record<string, string[]>} held the blocks of `rem` it has already locked
 * @param {Set<string>} [sinks]
 * @returns {boolean}
 */
export function safe(cur, rem, idle, held, sinks = new Set()) {
  const active = Object.keys(cur).sort(), idleBlocks = new Set(idle), memo = new Map();
  const dest = Object.fromEntries(active.map((t) => [t, rem[t].length ? rem[t].at(-1) : cur[t]]));
  const feasible = (t, done) => {
    const frozen = new Set(), parked = new Set();
    for (const u of active) {
      if (u === t) continue;
      if (done.has(u)) {
        if (!sinks.has(dest[u])) parked.add(dest[u]);
      } else for (const b of [cur[u], ...(held[u] ?? [])]) frozen.add(b);
    }
    return rem[t].every((b) => !frozen.has(b) && !parked.has(b) && !idleBlocks.has(b));
  };
  const safeFrom = (done) => {
    if (done.size === active.length) return true;
    const key = [...done].sort().join("|");
    if (!memo.has(key)) memo.set(key, active.some((t) => !done.has(t) && feasible(t, done) && safeFrom(new Set([...done, t]))));
    return memo.get(key);
  };
  return safeFrom(new Set());
}

/**
 * The route chooser of tc49 (`candidates()` in its dispatcher/routing.py): the simple paths from a
 * block to any of the arrival blocks, ordered by the number of moves, then by how many of their
 * blocks are congested, then by the smallest sequence of block ids, and capped at `k`.
 * @param {Map<string, Array<{id: string, from: string, to: string}>>} leaving the routes that leave each block
 * @param {string} origin
 * @param {string[]} arrivals
 * @param {number} k
 * @param {Set<string>} [congested]
 * @param {Set<string>} [closed] blocks out of use: no route through them
 * @returns {Array<{blocks: string[], transits: string[]}>}
 */
export function candidates(leaving, origin, arrivals, k, congested = new Set(), closed = new Set()) {
  const out = [];
  const extend = (block, blocks, transits) => {
    for (const r of leaving.get(block) ?? []) {
      if (transits.includes(r.id) || blocks.includes(r.to) || closed.has(r.to)) continue;
      const path = { blocks: [...blocks, r.to], transits: [...transits, r.id] };
      if (arrivals.includes(r.to)) out.push(path);
      extend(r.to, path.blocks, path.transits);
    }
  };
  extend(origin, [origin], []);
  const busy = (p) => p.blocks.slice(1).filter((b) => congested.has(b)).length;
  out.sort((a, b) => a.transits.length - b.transits.length || busy(a) - busy(b) || (a.blocks.join("\u0000") < b.blocks.join("\u0000") ? -1 : a.blocks.join("\u0000") > b.blocks.join("\u0000") ? 1 : 0));
  return out.slice(0, k);
}

/**
 * Route setting by the rules of tc49: first come, first served, and never into a deadlock.
 * @param {{locking?: "incremental" | "full-route", k?: number}} [settings] `locking`: a move at a
 *   time, each checked by `safe` and one more asked for ahead (tc49's `Incremental`), or the whole
 *   route at the launch or not at all (its `FullRoute` baseline); `k`: how many candidates a launch tries
 * @returns {import("./slots.js").Filler}
 */
export function firstComeProgram({ locking = "incremental", k = DEFAULT_K } = {}) {
  let st = null, sent = new Map();
  /** The requests launched and not yet arrived: request id → `{train, blocks, transits, at}` (`at`: how far along the train is). */
  let active = new Map();
  return {
    id: "first-come",
    title: PROGRAMS["first-come"],
    about: "Requests in the order they arrive; the freest route to where the train must get to; a move only when it is free and no deadlock can follow. After the dispatcher of tc49.",
    source: "https://github.com/rails49/control",
    licence: "MIT (the rules ported; this code Apache-2.0)",
    start(hello) {
      st = stationOf(hello);
      sent = new Map();
      active = new Map();
    },
    decide(o) {
      const now = nowOf(o), commands = [], open = new Map(o.requests.map((q) => [q.id, q]));
      // where the trains are: a run whose request is over (arrived, or taken away) is over
      for (const [id, a] of [...active]) {
        const here = now.at.get(a.train)?.at ?? null, i = here == null ? -1 : a.blocks.lastIndexOf(here);
        if (i > a.at) a.at = i;
        if (!open.has(id) || a.at >= a.blocks.length - 1 || now.at.get(a.train)?.gone) active.delete(id);
      }
      const running = () => new Map([...active.values()].map((a) => [a.train, a]));
      const have = (route) => now.set.has(route) || o.t - (sent.get(route) ?? -Infinity) < RESEND_S;
      const ask = (route, q) => {
        if (have(route)) return;
        const r = st.routes.get(route);
        sent.set(route, o.t);
        now.fromSet.add(r.from);
        for (const s of r.sections) now.locked.add(s);
        commands.push({ set: route, request: q });
      };
      /** tc49's safety view: every active train but `skip`, where it stands, what is left of its route and what it holds of it; the standing trains and the closed blocks as obstacles. */
      const view = (skip) => {
        const cur = {}, rem = {}, held = {}, idle = [...now.closed], by = running();
        for (const [train, a] of by) {
          if (train === skip) continue;
          cur[train] = a.blocks[Math.max(0, a.at)];
          rem[train] = a.blocks.slice(Math.max(0, a.at) + 1);
          held[train] = rem[train].filter((b, j) => have(a.transits[Math.max(0, a.at) + j]));
        }
        for (const x of o.trains ?? []) if (x.at != null && !x.gone && !by.has(x.id) && x.id !== skip && !st.sinks.has(x.at)) idle.push(x.at);
        return { cur, rem, held, idle };
      };
      const safeWith = (train, at, rest, holding) => {
        const v = view(train);
        v.cur[train] = at;
        v.rem[train] = rest;
        v.held[train] = holding;
        return safe(v.cur, v.rem, v.idle, v.held, st.sinks);
      };
      /** Why a train cannot take a move (a route with the block it leads into), or null. */
      const obstacle = (transit, train) => {
        const r = st.routes.get(transit);
        // its own route, set already, is no obstacle
        if (now.set.get(transit) && [...active.values()].some((a) => a.train === train && a.transits.includes(transit))) return null;
        return obstacleOf(r, now);
      };
      /** tc49's grant: the active train's next move, and one more asked for ahead. A move is granted to a train that is there: one still to come holds what its launch locked, and no more. */
      const grant = (id, a) => {
        const i = Math.max(0, a.at);
        if (i >= a.transits.length || (now.at.get(a.train)?.at ?? null) == null) return;
        if (locking === "full-route") {
          // the whole route was asked for at the launch: what the interlocking refused then is asked for again
          for (let j = i; j < a.transits.length; j++) if (!have(a.transits[j]) && !obstacle(a.transits[j], a.train)) ask(a.transits[j], id);
          return;
        }
        if (!have(a.transits[i])) {
          if (obstacle(a.transits[i], a.train) || !safeWith(a.train, a.blocks[i + 1], a.blocks.slice(i + 2), [])) return;
          ask(a.transits[i], id);
        }
        // the second increment: asked for, not required
        if (i + 1 < a.transits.length && !have(a.transits[i + 1]) && !obstacle(a.transits[i + 1], a.train) && safeWith(a.train, a.blocks[i + 1], a.blocks.slice(i + 2), [a.blocks[i + 2]])) ask(a.transits[i + 1], id);
      };
      for (const [id, a] of active) grant(id, a);
      // the waiting requests, in the order they arrived; of one train only its first
      const busy = new Set([...active.values()].map((a) => a.train)), head = heads(o, st, now);
      for (const q of o.requests) {
        if (active.has(q.id) || busy.has(q.train)) continue;
        busy.add(q.train);
        if (q.held) continue;
        // a train is launched from where it is: where its request starts (on the open line: there or still to come, and the
        // next at that signal), or a platform track it has got to since (the program came to it on its way)
        const here = now.at.get(q.train)?.at ?? null;
        let origin = q.from;
        if (here != null && here !== q.from) {
          if (st.blocks.get(here)?.kind !== "track" || q.to.includes(here)) continue;
          origin = here;
        } else if (st.blocks.get(origin)?.kind === "line" ? head.get(origin) !== q : here == null) continue;
        // the congested blocks route selection steers around: held by another train, or on another's committed route
        const congested = new Set([...now.occupied, ...now.locked].filter((b) => st.blocks.has(b)));
        for (const a of active.values()) for (const b of a.blocks.slice(Math.max(0, a.at))) congested.add(b);
        for (const x of o.trains ?? []) if (x.at != null && !x.gone && x.id !== q.train) congested.add(x.at);
        for (const route of candidates(st.leaving, origin, q.to, k, congested, now.closed)) {
          const whole = locking === "full-route";
          const need = whole ? route.transits : route.transits.slice(0, 1);
          if (need.some((t) => obstacle(t, q.train))) continue;
          if (!whole && !safeWith(q.train, route.blocks[1], route.blocks.slice(2), [])) continue;
          const a = { train: q.train, blocks: route.blocks, transits: route.transits, at: 0 };
          active.set(q.id, a);
          for (const t of need) ask(t, q.id);
          // the first move follows in the same sweep
          grant(q.id, a);
          break;
        }
      }
      return { commands };
    },
  };
}

registerFiller("route-setting", "timetable", timetableProgram);
registerFiller("route-setting", "first-come", firstComeProgram);
