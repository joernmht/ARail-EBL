#!/usr/bin/env node
// ARail as the railway of a control program with a screen of its own (docs/software.md).
//
// A morning of Bf Neustadt runs here at the speed of a clock, and its field is served two ways:
// as a DCC-EX command station on a TCP port, which open control programs speak (RailControl's
// "DCC-EX TCP" control), and as an API of JSON over HTTP (`arail-field/1`). The program runs beside
// ARail, with its own window; nothing of it is imported.
//
//   node tools/fieldbus.mjs --plan                      # the addresses to build the program's panel from
//   node tools/fieldbus.mjs                             # a morning; the program connects to 127.0.0.1:2560
//   node tools/fieldbus.mjs --seed 3 --speed 2 --name "RailControl"
//   curl localhost:2561/state                           # the API: /plan, /state, /events (a stream), POST /command
//   node tools/fieldbus.mjs --relay                     # no morning here: the station is a mission's, played in a page
//
// Options: --seed N (the morning, default 1), --level training|normal|hard, --speed X (how many
// times faster than a clock, default 1), --faults (the level's software fault happens too),
// --dccex PORT (default 2560; 0 for none), --api PORT (default 2561; 0 for none), --host ADDRESS
// (default 127.0.0.1: only this computer; 0.0.0.0 lets the network in, and anybody on it can then
// set this station's routes), --name TEXT (what the program outside is called), --straight 0|1
// (the state that means a point straight, default 1 as RailControl has it), --plan (print the
// addresses and end), --relay (run no morning: wait for the station of a mission whose game has the
// option `field` with this relay's address, and pass on what it says and what the program commands),
// --quiet.
//
// The program commands points and signals; the trains run by the signals. A signal commanded to
// clear asks the interlocking for the route its points lie for, and the interlocking checks it as
// it checks every program's. Commands for locomotives are counted, not obeyed.
import { createServer as createHttp } from "node:http";
import { createServer as createTcp } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { LEVELS, RouteSettingGame, helloOf } from "../web/arail/game/route-setting.js";
import { FIELD_FORMAT, FieldStation, dccex, fieldPlan, planTable } from "../web/arail/software/field.js";

/** The longest body of a command the API reads (bytes), and how many events it keeps for one who asks for the state. */
export const BODY_MAX = 10000;
export const TRAIL = 200;

/**
 * A station that is elsewhere: in a page, with the game of a mission. It tells the relay its plan
 * and what its field says (`took`), and is sent what the programs command as a stream. Here it is
 * what a `FieldServer` serves in place of a station of its own.
 */
export class RemoteStation {
  constructor() {
    this.plan = null;
    /** What the station said of itself last: its points and signals, the sections occupied, its time. */
    this.points = {};
    this.signals = {};
    this.occupied = new Set();
    this.power = true;
    this.t = 0;
    /** The station's open streams of commands; who is told its events (the server). */
    this.streams = new Set();
    this.onEvent = null;
    this.stats = { commands: 0, events: 0 };
  }

  /** The station has joined: its plan, and its field as it is. */
  hello({ plan, state = {} }) {
    if (!plan || !Array.isArray(plan.points) || !Array.isArray(plan.signals) || !Array.isArray(plan.feedback)) return { ok: false, reason: "A station joins with its plan." };
    this.plan = plan;
    this.points = { ...(state.points ?? {}) };
    this.signals = { ...(state.signals ?? {}) };
    this.occupied = new Set(state.occupied ?? []);
    return { ok: true };
  }

  /** What the station's field said. */
  took(events) {
    for (const e of Array.isArray(events) ? events.slice(0, 500) : []) {
      if (!e || typeof e !== "object") continue;
      this.stats.events++;
      this.t = Number(e.t) || this.t;
      if (e.type === "feedback") this.occupied[e.occupied ? "add" : "delete"](e.section);
      else if (e.type === "point") this.points[e.id] = e.position;
      else if (e.type === "signal") this.signals[e.id] = e.aspect;
      this.onEvent?.(e);
    }
    return { ok: true };
  }

  /** A program's command: on to the station, if one is there. */
  command(c) {
    if (!this.plan || !this.streams.size) return { ok: false, reason: "No station is connected to this relay." };
    if (c?.power != null) this.power = !!c.power;
    this.stats.commands++;
    for (const res of this.streams) res.write(`data: ${JSON.stringify(c)}\n\n`);
    return { ok: true };
  }

  state() {
    return { format: FIELD_FORMAT, t: this.t, power: this.power, points: { ...this.points }, signals: { ...this.signals }, occupied: [...this.occupied], connected: this.streams.size > 0, stats: { ...this.stats } };
  }
}

/**
 * A game with the field of its station in the route-setting slot, served to programs outside: as a
 * DCC-EX command station over TCP, and as the API `arail-field/1` over HTTP (the plan, the state,
 * a stream of events, commands). With a `RemoteStation` in place of a game it is a relay: the
 * station is a mission's, in a page, and joins by `/station/hello`, `/station/events` and
 * `/station/commands`.
 */
export class FieldServer {
  /**
   * @param {{game: object | null, station: FieldStation | RemoteStation, host?: string, dccex?: number | null, api?: number | null, log?: ((line: string) => void) | null}} options
   *   `game`: a game with `station` as the program in its slot; a port of 0 takes a free one, null serves nothing there
   */
  constructor({ game, station, host = "127.0.0.1", dccex: dccexPort = dccex.PORT, api = 2561, log = null }) {
    this.game = game;
    this.station = station;
    this.host = host;
    this.ports = { dccex: dccexPort, api };
    this.log = log;
    /** The programs connected as to a command station; those that listen to the API's events; the last events. */
    this.clients = new Set();
    this.listeners = new Set();
    this.trail = [];
    this.tcp = null;
    this.http = null;
    this.timer = null;
    /** Counts: connections, commands heard on the TCP port, and those among them that were no command of the protocol. */
    this.stats = { connections: 0, heard: 0, unknown: 0 };
    station.onEvent = (e) => this._event(e);
  }

  /** An event of the field: to every program on the TCP port as its protocol has it, to every listener of the API as JSON. */
  _event(e) {
    this.trail.push(e);
    if (this.trail.length > TRAIL) this.trail.shift();
    if (e.type === "feedback") for (const c of this.clients) c.write(dccex.feedback(e.pin, e.occupied));
    for (const res of this.listeners) res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    if (e.type === "refused") this.log?.(`refused: ${e.reason}`);
  }

  /** What a program sent on the TCP port. */
  _heard(socket, text) {
    const { commands, rest } = dccex.parse(socket.rest + text);
    socket.rest = rest;
    this.stats.heard += commands.length;
    for (const c of commands) {
      if (c.status) socket.write(dccex.status(this.station.plan?.station ?? "") + dccex.power(this.station.power));
      else if (c.unknown != null) this.stats.unknown++;
      else if (c.nothing) continue;
      else {
        const res = this.station.command(c);
        if (c.power != null) socket.write(dccex.power(this.station.power));
        if (!res.ok) this.log?.(`not taken: ${res.reason}`);
      }
    }
  }

  /** What the API answers. */
  async _asked(req, res) {
    const send = (code, body) => {
      res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
      res.end(`${JSON.stringify(body)}\n`);
    };
    const path = new URL(req.url, "http://localhost").pathname;
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" });
      return void res.end();
    }
    if (req.method === "GET" && path === "/") return send(200, { format: FIELD_FORMAT, station: this.station.plan?.station, get: ["/plan", "/state", "/events"], post: ["/command"] });
    if (req.method === "GET" && path === "/plan") return send(200, this.station.plan);
    if (req.method === "GET" && path === "/state") return send(200, this.state());
    if (req.method === "GET" && path === "/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(`event: hello\ndata: ${JSON.stringify({ type: "hello", format: FIELD_FORMAT, plan: this.station.plan })}\n\n`);
      this.listeners.add(res);
      req.on("close", () => this.listeners.delete(res));
      return;
    }
    const remote = this.station instanceof RemoteStation ? this.station : null;
    if (remote && req.method === "GET" && path === "/station/commands") {
      res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", Connection: "keep-alive" });
      res.write(": the commands of the programs\n\n");
      remote.streams.add(res);
      this.log?.("a station has joined");
      req.on("close", () => remote.streams.delete(res));
      return;
    }
    if (req.method === "POST" && (path === "/command" || (remote && (path === "/station/hello" || path === "/station/events")))) {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > (path === "/command" ? BODY_MAX : BODY_MAX * 20)) return send(413, { ok: false, reason: "The message is too long." });
      }
      let c;
      try {
        c = JSON.parse(body);
      } catch {
        return send(400, { ok: false, reason: "The message is no JSON." });
      }
      const out = path === "/command" ? this.station.command(c) : path === "/station/hello" ? remote.hello(c ?? {}) : remote.took(c?.events);
      if (out.ok && path === "/station/hello") for (const socket of this.clients) for (const f of remote.plan.feedback) socket.write(dccex.feedback(f.pin, remote.occupied.has(f.section)));
      return send(out.ok ? 200 : 400, out);
    }
    send(404, { ok: false, reason: "There is nothing here. See / for what there is." });
  }

  /** The field and the morning as they are, for the API. */
  state() {
    const g = this.game, o = g?.observation?.() ?? {};
    if (!g) return { ...this.station.state(), events: this.trail.slice(-20) };
    return {
      ...this.station.state(), seconds: g.t, over: !!g.over, trains: o.trains ?? [], routes: o.routes ?? [], requests: (o.requests ?? []).map((q) => ({ id: q.id, train: q.train, from: q.from, to: q.to, expected: q.expected })),
      events: this.trail.slice(-20),
    };
  }

  /** Listen on the ports. @returns {Promise<{dccex: number | null, api: number | null}>} the ports taken */
  async listen() {
    const up = (server, port) => new Promise((done, fail) => {
      server.once("error", fail);
      server.listen(port, this.host, () => done(server.address().port));
    });
    if (this.ports.dccex != null) {
      this.tcp = createTcp((socket) => {
        this.stats.connections++;
        socket.rest = "";
        socket.setEncoding("utf8");
        socket.setNoDelay(true);
        this.clients.add(socket);
        this.log?.(`a program has connected as to a DCC-EX command station (${socket.remoteAddress})`);
        // (what is occupied now, so that its picture starts right)
        for (const f of this.station.plan?.feedback ?? []) if (this.station.occupied.has(f.section)) socket.write(dccex.feedback(f.pin, true));
        socket.on("data", (d) => this._heard(socket, d));
        socket.on("error", () => {});
        socket.on("close", () => this.clients.delete(socket));
      });
      this.ports.dccex = await up(this.tcp, this.ports.dccex);
    }
    if (this.ports.api != null) {
      this.http = createHttp((req, res) => this._asked(req, res).catch(() => res.end()));
      this.ports.api = await up(this.http, this.ports.api);
    }
    return { ...this.ports };
  }

  /** A step of the morning (s of its time). */
  step(dt) {
    if (this.game && !this.game.over) this.game.step(dt);
  }

  /**
   * Run the morning at the speed of a clock, to its end.
   * @param {{speed?: number, tick?: number}} [options] `speed`: times faster than a clock; `tick`: the game's step (s)
   * @returns {Promise<void>}
   */
  run({ speed = 1, tick = 0.5 } = {}) {
    return new Promise((done) => {
      this.timer = setInterval(() => {
        this.step(tick);
        if (this.game.over) {
          clearInterval(this.timer);
          this.timer = null;
          done();
        }
      }, (tick * 1000) / speed);
    });
  }

  /** Stop listening, and let everybody go. */
  async close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const c of this.clients) c.destroy();
    for (const res of this.listeners) res.end();
    this.listeners.clear();
    const down = (server) => new Promise((done) => (server ? server.close(() => done()) : done()));
    this.http?.closeAllConnections?.();
    await Promise.all([down(this.tcp), down(this.http)]);
    this.tcp = this.http = null;
  }
}

/**
 * A morning of Bf Neustadt with the field in the route-setting slot.
 * @param {{seed?: number, level?: string, faults?: boolean, title?: string, straight?: number}} [options]
 * @returns {{game: RouteSettingGame, station: FieldStation}}
 */
export function fieldMorning({ seed = 1, level = "normal", faults = false, title = "A program with its own screen", straight = 1 } = {}) {
  const station = new FieldStation({ title, straight });
  const game = new RouteSettingGame({ seed, level, filler: station, people: false, ...(faults ? {} : { fault: false }) });
  return { game, station };
}

async function main(args) {
  const fail = (message) => {
    console.error(message);
    process.exit(1);
  };
  const opt = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    if (i < 0) return fallback;
    const v = args[i + 1];
    if (v == null || v.startsWith("--")) fail(`--${name} needs a value`);
    return v;
  };
  if (args.includes("--help")) {
    console.log("Usage: node tools/fieldbus.mjs [--plan] [--seed 1] [--level normal] [--speed 1] [--faults] [--dccex 2560] [--api 2561] [--host 127.0.0.1] [--name TEXT] [--straight 1] [--relay] [--quiet]");
    return;
  }
  const straight = Number(opt("straight", 1)), quiet = args.includes("--quiet");
  if (straight !== 0 && straight !== 1) fail("--straight must be 0 or 1");
  if (args.includes("--plan")) {
    console.log(planTable(fieldPlan(helloOf([]), { straight })));
    return;
  }
  const say0 = quiet ? null : (line) => console.log(line);
  if (args.includes("--relay")) {
    const p = (name, fallback) => Number(opt(name, fallback)) || null;
    const relay = new FieldServer({ game: null, station: new RemoteStation(), host: opt("host", "127.0.0.1"), dccex: p("dccex", dccex.PORT), api: p("api", 2561), log: say0 });
    let at;
    try {
      at = await relay.listen();
    } catch (e) {
      fail(`Cannot listen: ${e.message}`);
    }
    say0?.(`A relay for a station played in a page: its game's option is field.url = "http://localhost:${at.api}".${at.dccex ? ` A DCC-EX command station at port ${at.dccex} for the program.` : ""} Ctrl+C ends it.`);
    process.on("SIGINT", () => relay.close().then(() => process.exit(0)));
    return void (await new Promise(() => {}));
  }
  const seed = Number(opt("seed", 1)), level = opt("level", "normal"), speed = Number(opt("speed", 1)), host = opt("host", "127.0.0.1");
  const port = (name, fallback) => {
    const n = Number(opt(name, fallback));
    if (!Number.isInteger(n) || n < 0 || n > 65535) fail(`--${name} must be a port (0 for none)`);
    return n || null;
  };
  if (!Number.isInteger(seed) || seed < 0) fail("--seed must be a whole number");
  if (!LEVELS[level]) fail(`--level must be one of ${Object.keys(LEVELS).join(", ")}`);
  if (!(speed > 0 && speed <= 100)) fail("--speed must be a number above 0, at most 100");
  const { game, station } = fieldMorning({ seed, level, faults: args.includes("--faults"), title: opt("name", "A program with its own screen"), straight });
  const say = quiet ? null : (line) => console.log(line);
  const server = new FieldServer({ game, station, host, dccex: port("dccex", dccex.PORT), api: port("api", 2561), log: say });
  if (!quiet) game.on((name, line) => name === "log" && console.log(line.text));
  let ports;
  try {
    ports = await server.listen();
  } catch (e) {
    fail(`Cannot listen: ${e.message}`);
  }
  say?.(`${station.plan.station}, seed ${seed}, ${speed} × the clock.${ports.dccex ? ` A DCC-EX command station at ${host}:${ports.dccex}.` : ""}${ports.api ? ` The API (${FIELD_FORMAT}) at http://${host}:${ports.api}/.` : ""}`);
  process.on("SIGINT", () => server.close().then(() => process.exit(0)));
  await server.run({ speed });
  const a = game.account();
  say?.(`The morning is over: ${a.through} of ${a.trains} trains through, ${a.added_min} min added, ${a.routes_program} routes asked for by the program, ${a.refused} refused.`);
  await server.close();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
