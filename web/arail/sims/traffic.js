/**
 * Road traffic (simulation type `traffic`): cars on the streets of the road network, with drivers,
 * passengers and parking.
 *
 * Every car has a **driver** (a person), sometimes **passengers** (by the purpose of the trip:
 * 1.1 people per car to work, about 1.5 to the shops, MiD 2017), a **start** and a **goal** and a
 * **planned route**: the driver plans the drive on the map before leaving (`planDrive`): the
 * fastest route on the streets, and for a goal in the town a parking space near it, chosen by the
 * drive, the walk from the space and what it costs (a supermarket is free for its customers, a
 * factory for its employees, residents' parking needs a permit; core/parking.js, objects/parking.js).
 *
 * - **Through traffic** enters where streets end at the edge of the layout (their free ends,
 *   `boundaryNodes()`; not the dead ends, where cars turn), drives to another street end on the
 *   fastest route (sometimes with a detour) and leaves the layout again. On streets without free
 *   ends (a ring) cars appear on the streets and drive from place to place.
 * - **Destination traffic** (`destinations`, a share of the cars coming in) drives to a building in
 *   the town: to work, shopping or a visit by the time of day. At the space the car parks and pays,
 *   its people walk to the building and come back after their stay; then the car leaves. A full
 *   facility makes the driver look for the next one.
 * - **Residents' cars** (`parked`, the share of residents' spaces taken at night) stand in the
 *   residential streets and garages; many leave in the morning and come back in the evening.
 *
 * Cars keep to the right lane and the speed limit, keep their distance to the vehicle ahead (cars,
 * buses, trams, bikes that hold them up), obey traffic lights, Stop and give way, wait for people on
 * zebra crossings and at closed level crossings, wait beside a tram at a stop without an island,
 * give way at junctions (first come, first served, at most 4 s, so nothing gets stuck) and overtake
 * a bike only when the other lane is free (StVO § 5: 1.5 m in towns). Their number follows
 * `cars_per_km` and the time of day (`clock.demand("car")`).
 *
 * The people of a car have profiles (core/mobility.js): the driver an adult or old person with a
 * driving licence and a car, those riding along anybody (children too). They walk to and from the
 * car at the pace of the slowest of them, and loading and unloading at the car takes its time
 * (`carLegTime`: luggage into the boot, a pram folded, a wheelchair user into the seat).
 *
 * A car is a `Car` (car.js): what it looks like, how long it is and what its card says. Another simulation
 * drives a vehicle of its own through the traffic as a subclass of it (`TrafficSimulation.send`:
 * the maintenance vans of infra/van.js): from a place to a place, under the same rules as every car.
 *
 * The example plugin `web/plugins/road-traffic.js` is a simpler version (cars per street, no
 * junctions); both can run side by side.
 * @module arail/sims/traffic
 */
import { Simulation } from "../core/simulation.js";
import { createRng, dist2, dot2, pointSegment, polylineAt, polylinePoint, polylineProject, rectBetween, sub2 } from "../core/math.js";
import { CD, grey, mix } from "../core/colors.js";
import { APPROACH_M, approachPrio, blockerAfter, entering, followSpeed, junctionAhead, junctionPatience, leaderAhead, lightAt, mustYield, RoadUsers, speedAlong, squeezing, waitFor } from "../core/transit.js";
import { hiddenAt, joinPaths } from "../core/network.js";
import { Person, Population } from "../core/people.js";
import { carLegTime, drawProfile, mobilityOf, walkingSpeed } from "../core/mobility.js";
import { DEFAULT_TASTE, carShare } from "../core/modes.js";
import { NEAR_MISS_BRAKE, peopleAhead } from "../core/walking.js";
import { parkingTerms } from "../objects/parking.js";
import { hasShops } from "../objects/building-kit.js";
import { drawPerson, personLooks } from "./passengers.js";
import { Car } from "./car.js";

/** Muted CD colours, and many greys, white and black (most cars are). */
export const CAR_COLOURS = [
  grey(0.94), grey(0.9), grey(0.72), grey(0.55), grey(0.38), grey(0.16), grey(0.1),
  mix(CD.tuerkis, grey(0.5), 0.3), mix(CD.dunkelblau, grey(0.5), 0.2), mix(CD.rot, grey(0.45), 0.35),
  mix(CD.brillantblau, grey(0.5), 0.4), mix(CD.orange, grey(0.5), 0.4),
];

/**
 * How many passengers ride with the driver, by the purpose of the trip: shares of 0, 1, 2, 3
 * passengers (MiD 2017: 1.1 people per car to work, about 1.5 for shopping and leisure, 1.4 overall).
 */
export const OCCUPANCY_BY_PURPOSE = {
  work: [0.92, 0.07, 0.01],
  shopping: [0.6, 0.3, 0.07, 0.03],
  visit: [0.55, 0.32, 0.09, 0.04],
  home: [0.8, 0.15, 0.04, 0.01],
  through: [0.68, 0.24, 0.06, 0.02],
};

const LENGTH_M = Car.length_m;
const ACCEL = 2.0; // m/s²
const BRAKE = 2.5; // comfortable braking (m/s²)
const HARD = 7; // hardest braking (m/s²)
const GAP_M = 2.5; // distance to the vehicle ahead when standing (m)
const PEOPLE_GAP_M = 2; // distance kept to a person on the street ahead (m)
const WALK_MPS = 1.3; // walking speed of drivers and passengers (m/s)
const MAX_WALK_M = 400; // the farthest a driver parks from the goal (m)
const DOOR_M = 150; // the farthest the town's people walk from a door to where their car comes out (m)
const OWN_STAY_MIN = 480; // the town's own people plan their parking for a working day (min)
const EUR_PER_MIN = 0.2; // what a minute is worth to a driver (12 € an hour): weighs fees against time
const PASS_AFTER_S = 2; // a car behind a bike waits this long before it looks for a chance to overtake
const ONCOMING_M = 60; // overtaking needs the other lane free this far ahead (m)
const BIKE_TO_CAR = 0.35; // the bikes are about a third as many as the cars: so much the cyclists who switch add to them
const PASS_BUS_KMH = 20; // past a bus standing at a stop: slowly, people may step out in front of it (StVO § 20)
const PASS_BUS_AFTER_S = 3; // a car behind a bus at a stop waits this long before it looks for a chance to pass
const SHIFT_MS = 1.2; // how fast a car moves over to the other lane and back (m/s)

/**
 * What a drive takes on empty streets besides the way at the speed limit (s): starting off and
 * braking at its ends, and at each junction on the way slowing down, giving way or a red light.
 * (Fitted so that the cars of a quiet night take about what they planned.)
 */
const TRIP_ENDS_S = 6;
const JUNCTION_S = 4;
/** How much of the speed limit drivers use on average (their `factor` is 0.85 to 1.05). */
const CRUISE = 0.92;
/** A drive that takes this many times its plan and is still not over is learned from as it is (and again at each multiple). */
const OVERDUE = 3;
/** The traffic news count the cars that have been on their way this long (s); a car counts at most this many times its plan. */
const LIVE_AFTER_S = 12;
const LIVE_MAX = 6;

/** Kilometres of street for cars per network: {scale, km} (see `targetCount`). */
const STREET_KM = new WeakMap();

function hash(...parts) {
  let h = 2166136261;
  for (const c of parts.join("|")) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

let nextCarId = 1;

/** The network, or null (while it is built, or without streets). */
function networkOf(world) {
  try {
    return world.network?.() || null;
  } catch {
    return null;
  }
}

/** The entrances of a building: [{pos, key}]. */
function entrancesOf(world, id) {
  const o = world.getObject(id);
  const list = o?.geometry && typeof o.entrances === "function" ? o.entrances() : [];
  return list.map((e, i) => ({ pos: e.pos, key: `building:${o.id}:${i}` }));
}

/**
 * Plan a drive on the map: the fastest route from a node of the road network to a goal, and for a
 * building as the goal a parking space near it. The parking spaces are ranked by the drive, the
 * walk from the space to the building (counted 1.5 times) and the fee for the stay (12 € an hour
 * of time); spaces the driver may not use (customers, employees, residents only) are left out,
 * full ones count as a long search.
 * @param {import("../core/world.js").World} world
 * @param {{from: number | object, to: string | number | {node: number}, purpose?: string, driver?: object,
 *   stayMin?: number, avoid?: string[]}} o from: a node (or its id); to: a building id or a node;
 *   driver: {purpose, destId, home, permits} for parkingTerms; avoid: facilities tried already
 * @returns {{route: object, minutes: number, km: number, facility: object | null, fee: number, walkM: number,
 *   free: boolean, why: string, options: object[]} | null}
 */
export function planDrive(world, { from, to, purpose = "visit", driver = {}, stayMin = 60, avoid = [] }) {
  const net = networkOf(world);
  if (!net || net.empty) return null;
  const a = net.node(from);
  if (!a) return null;
  const minutesOf = (route) => (route ? net.distance(a, route.nodes[route.nodes.length - 1], "car") / 60 : Infinity);
  const kmOf = (route) => (route ? net.meters(route.length) / 1000 : 0);
  if (typeof to !== "string") {
    const b = net.node(to?.node ?? to);
    const route = b ? net.route(a, b, { mode: "car" }) : null;
    return route ? { route, minutes: minutesOf(route), km: kmOf(route), facility: null, fee: 0, walkM: 0, free: true, why: "", options: [] } : null;
  }
  const doors = entrancesOf(world, to);
  if (!doors.length) return null;
  const who = { ...driver, purpose, destId: to };
  const options = [];
  for (const f of world.parking?.facilities?.() || []) {
    if (avoid.includes(f.id)) continue;
    const terms = parkingTerms(f, who);
    if (!terms.allowed) continue;
    const exit = f.exit || f.entry || f.spots[0]?.pos;
    if (!exit) continue;
    const door = doors.reduce((b, d) => (dist2(d.pos, exit) < dist2(b.pos, exit) ? d : b), doors[0]);
    const straight = net.meters(dist2(door.pos, exit));
    if (straight > MAX_WALK_M) continue;
    const entry = net.nearestNode(f.entry || exit, { mode: "car" });
    if (!entry) continue;
    const time = net.distance(a, entry, "car");
    if (!Number.isFinite(time)) continue;
    const walkM = Math.max(straight, net.meters(net.walk(exit, door.pos, { toKey: door.key }).length));
    const fee = terms.fee(stayMin), full = (world.parking?.free?.(f.id) ?? 1) <= 0;
    const cost = time / 60 + (1.5 * walkM) / WALK_MPS / 60 + fee / EUR_PER_MIN + (full ? 10 : 0);
    options.push({ facility: f, entry, door, walkM, fee, free: terms.free, why: terms.why, full, cost, minutes: time / 60 });
  }
  if (!options.length) return null;
  options.sort((x, y) => x.cost - y.cost);
  const best = options[0];
  const route = net.route(a, best.entry, { mode: "car" });
  if (!route) return null;
  return {
    route, minutes: best.minutes, km: kmOf(route), facility: best.facility, entry: best.entry, door: best.door, fee: best.fee, walkM: best.walkM, free: best.free,
    why: best.why, options: options.slice(0, 3).map((o) => ({ label: o.facility.label, minutes: o.minutes, walkM: o.walkM, fee: o.fee, full: o.full })),
  };
}

export class TrafficSimulation extends Simulation {
  static type = "traffic";
  static label = "Road traffic";
  static description = "Cars with drivers and passengers: they come in where streets end at the edge of the layout, drive through the town or to a building, park there and pay, keep their distance, obey signs and lights, and leave again.";
  static params = [
    { key: "cars_per_km", label: "Cars", type: "number", unit: "per km of street", min: 0, max: 200, step: 5, default: 20, help: "Driving at normal daytime traffic; more in the rush hours, few at night." },
    { key: "destinations", label: "Cars to the town", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.5, help: "Share of the cars coming in that drive to a building and park there (when there is parking); the others drive through." },
    { key: "parked", label: "Residents' cars", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.7, help: "Share of the residents' parking spaces taken at night; many of them leave in the morning." },
  ];

  constructor(world, config) {
    super(world, config);
    /** Driving cars: {id, driver, passengers, purpose, path (driving line), s (front, mm), v (m/s), ...}. */
    this.cars = [];
    /** Parked cars: {car, facility, slot, spot, until (absolute clock minutes)}. */
    this.parkedCars = [];
    /** People on foot between a car and a building: {car, people, walk, s, speed, back}. */
    this.walkers = [];
    this._net = null;
    this._spawn = 0;
    /** Drives finished since the layout was loaded, and those that were a jam (see `_finish`). */
    this.drives = 0;
    this.jams = 0;
    this._users = [];
    this._filledParking = false;
    /** Cars made so far (their `seq`, the order at junctions when two arrive at once). */
    this._seq = 0;
    this.rng = createRng(hash(world.seed, "traffic"));
    this.people = new Population(world.seed, "drivers");
    this._off = world.events.on("clock.set", () => this._resetParking());
  }

  dispose() {
    this._off?.();
    for (const p of this.parkedCars) this.world.parking?.release(p.facility.id, p.car);
  }

  clear() {
    for (const p of this.parkedCars) this.world.parking?.release(p.facility.id, p.car);
    this.cars = [];
    this.parkedCars = [];
    this.walkers = [];
    this._users = [];
    this._filledParking = false;
  }

  get scale() {
    return this.world.scale;
  }

  mm(m) {
    return (m * 1000) / this.world.scale;
  }

  meters(mm) {
    return (mm * this.world.scale) / 1000;
  }

  /** Absolute clock minutes (days count on). */
  _now() {
    const c = this.world.clock;
    return (c?.day ?? 0) * 1440 + (c?.minutes ?? 0);
  }

  /**
   * How drivers take a slow drive: the town's own settings where a town is simulated (its table of
   * the modes, row everybody: `quit`, the ratio at which half give up the car, and `jam`, the ratio
   * from which a drive counts as a jam), else the defaults (core/modes.js).
   */
  _taste() {
    const town = this.world.simulations?.find((sim) => sim.constructor.type === "town" && sim.enabled !== false);
    return town?.taste?.everybody ?? DEFAULT_TASTE.everybody;
  }

  /**
   * The share of the people who would drive on empty streets and do so now: fewer the longer the
   * town's drives take at this hour, as the town has learned (core/modes.js `carShare`,
   * `world.experience`); a few more in rain and cold, when fewer cycle.
   */
  share() {
    const w = this.world;
    const ratio = this.expectedRatio();
    // a third of the cyclists the weather keeps off the bike take the car instead (estimate)
    const wet = w.weather?.on ? 1 + 0.3 * (1 - w.weather.cycleShare()) * BIKE_TO_CAR : 1;
    return carShare(ratio, this._taste().quit) * wet;
  }

  /**
   * How many times its plan a drive is expected to take now: what the town has learned of this hour
   * (`world.experience`) and what the traffic news say (`liveRatio`), each half.
   */
  expectedRatio() {
    const clock = this.world.clock;
    const learned = this.world.experience?.ratio("car", clock.minutes, clock.weekend()) ?? 1;
    return (learned + this.liveRatio()) / 2;
  }

  /**
   * The traffic news: how many times their plan the cars on the streets now have taken for the way
   * they have made so far (1 on empty streets), worked out once per simulated second.
   */
  liveRatio() {
    const now = this.world.time;
    if (this._live && now - this._live.t < 1) return this._live.ratio;
    let sum = 0, n = 0;
    for (const car of this.cars) {
      if (car.t0 == null || !(car.free > TRIP_ENDS_S)) continue;
      const elapsed = now - car.t0;
      if (elapsed < LIVE_AFTER_S) continue;
      // the plan for the way made so far: all of it but what the rest would take
      const made = car.free - this._freeSeconds(car);
      sum += Math.min(LIVE_MAX, elapsed / Math.max(LIVE_AFTER_S / 2, made + TRIP_ENDS_S));
      n++;
    }
    const ratio = n >= 3 ? Math.max(1, sum / n) : 1;
    this._live = { t: now, ratio };
    return ratio;
  }

  /** Cars wanted on the streets now: those of empty streets (`targetCount`) × `share`. */
  wanted(net = networkOf(this.world)) {
    return this.targetCount(net) * this.share();
  }

  /** The cars on the streets that are not the town's own people's (those have an `owner`, see `drive`). */
  _background() {
    let n = 0;
    for (const car of this.cars) if (!car.owner) n++;
    return n;
  }

  /** Cars on empty streets now: density × street length × demand at this time of day. */
  targetCount(net = networkOf(this.world)) {
    if (!net) return 0;
    // the streets' length, summed once per network and scale (the network does not change once built)
    let known = STREET_KM.get(net);
    if (!known || known.scale !== this.world.scale) {
      let km = 0;
      for (const e of net.edges) if (e.kind === "road" && e.car) km += this.meters(e.length) / 1000;
      STREET_KM.set(net, (known = { scale: this.world.scale, km }));
    }
    return Math.round((+this.config.cars_per_km || 0) * known.km * this.world.clock.demand("car"));
  }

  /** Front, rear and direction of every car (for gaps; transit reads them for its buses). */
  roadUsers() {
    return this._users;
  }

  /** The people of the cars walking to or from a building (zebra crossings ask for them). */
  pedestrians() {
    return this.walkers.map((w) => ({ pos: w.pos || w.walk.points[0], dir: w.dir || [1, 0], agent: w }));
  }

  _pose(car) {
    const p = car.path;
    let front = polylinePoint(p.points, car.s, p.lengths);
    let rear = polylinePoint(p.points, Math.max(0, car.s - this.mm(car.length_m)), p.lengths);
    const d = sub2(front, rear);
    // (unit2(d), with the length worked out once)
    const l = Math.hypot(d[0], d[1]);
    const dir = l > 1e-6 ? [d[0] / l, d[1] / l] : polylineAt(p.points, car.s, p.lengths).dir;
    // overtaking a bike: on the other lane for a while
    if (car.shift) {
      const n = [-dir[1] * car.shift, dir[0] * car.shift];
      front = [front[0] + n[0], front[1] + n[1]];
      rear = [rear[0] + n[0], rear[1] + n[1]];
    }
    // the junction it is about to enter (others give way to the first, or to a green light)
    const j = junctionAhead(car.junctions, car.s);
    const approach = j && car.s < j.s - j.r && j.s - car.s < this.mm(APPROACH_M) ? { key: j.key, d: j.s - car.s, prio: approachPrio(j, this.world.time) } : null;
    const pose = { vehicle: car, front, rear, dir, speed: car.v, approach, move: j };
    car._pose = pose;
    return pose;
  }

  /* ---------------------------------------------------------------- people and trips */

  /**
   * A driver and the passengers for a trip of this purpose (their names and profiles stay the same
   * for a seed and car): the driver with a licence and a car, those riding along anybody.
   */
  _crew(purpose) {
    const n = this.rng.weighted(OCCUPANCY_BY_PURPOSE[purpose] || OCCUPANCY_BY_PURPOSE.through);
    // by the order the cars come (their seq), not by their program-wide id
    const id = this._seq + 1, mob = mobilityOf(this.world);
    const person = (key, role) => {
      const p = new Person({ id: key.join("-"), ...this.people.name(key), role });
      p.profile = drawProfile(this.people.rng(key, "profile"), { driver: role === "driver", km: purpose === "through" ? 20 : 8, purpose }, mob);
      return p;
    };
    return { driver: person(["car", id, "driver"], "driver"), passengers: Array.from({ length: n }, (_, k) => person(["car", id, "passenger", k], "passenger")) };
  }

  /** What draws people into the town now: buildings by purpose ([{id, name, purpose, weight}]). */
  _goals() {
    const minutes = this.world.clock.minutes, h = minutes / 60, out = [];
    for (const o of this.world.objects) {
      if (!o.geometry || typeof o.capacity !== "function" || typeof o.entrances !== "function" || !o.entrances().length) continue;
      const cap = o.capacity() || {}, use = typeof o.use === "function" ? o.use() : o.constructor.use;
      if (hasShops(o) && h >= 7.5 && h < 20.5) out.push({ id: o.id, name: o.name, purpose: "shopping", weight: 1 + (cap.visitors || 0) / 50 });
      if ((cap.jobs || 0) > 0 && h >= 5.5 && h < 10) out.push({ id: o.id, name: o.name, purpose: "work", weight: (cap.jobs || 0) / 10 });
      if (use === "residential" && h >= 9 && h < 22) out.push({ id: o.id, name: o.name, purpose: "visit", weight: 0.3 + (cap.residents || 0) / 100 });
      if (use === "residential" && h >= 15.5 && h < 21) out.push({ id: o.id, name: o.name, purpose: "home", weight: (cap.residents || 0) / 40 });
    }
    return out;
  }

  /** How long people stay at their goal (clock minutes), by purpose. */
  _stay(purpose) {
    const r = this.rng;
    if (purpose === "work") return r.uniform(420, 540);
    if (purpose === "shopping") return r.uniform(20, 60);
    if (purpose === "home") return r.uniform(600, 840);
    return r.uniform(60, 180);
  }

  /* ---------------------------------------------------------------- routes */

  /** A route for a car from a node to a destination, sometimes via a detour. */
  _route(net, from, to) {
    const direct = net.route(from, to, { mode: "car" });
    if (!direct || !this.rng.chance(0.3)) return direct;
    const nodes = net.nodes.filter((n) => n.carDegree >= 2);
    if (!nodes.length) return direct;
    const via = this.rng.pick(nodes);
    const a = net.route(from, via, { mode: "car" }), b = net.route(via, to, { mode: "car" });
    if (!a || !b || a.length + b.length > 1.5 * direct.length) return direct;
    if (a.edges.length && b.edges.length && a.edges[a.edges.length - 1].edge === b.edges[0].edge) return direct; // would turn back
    return joinPaths([a, b]);
  }

  /** Make a car (of the class `Type`) for a route (centre-line path); null if the route is too short. */
  _car(net, route, dest, s0 = 0, crew = null, Type = Car) {
    if (!route || route.length < this.mm(LENGTH_M * 2)) return null;
    const path = net.drivingLine(route);
    const junctions = net.junctionsAlong(route, path);
    const crossings = net.crossingsAlong(route, path);
    const people = crew || this._crew("through");
    return new Type({
      id: `car${nextCarId++}`, seq: ++this._seq, kind: "car", path, route, dest, destPos: net.nodes[dest]?.pos, junctions, crossings, s: s0, v: 0, waited: 0,
      factor: this.rng.uniform(0.85, 1.05), colour: this.rng.pick(CAR_COLOURS), net, purpose: "through", shift: 0,
      driver: people.driver, passengers: people.passengers, origin: net.nodes[route.nodes[0]]?.pos ?? null,
    });
  }

  /** Point a car (or a new one) at a new route. */
  _setRoute(car, net, route, dest) {
    const next = this._car(net, route, dest, 0, car);
    if (!next) return false;
    Object.assign(car, { path: next.path, route, junctions: next.junctions, crossings: next.crossings, dest, destPos: next.destPos, s: 0, net, passing: null, shift: 0, behind: 0 });
    return true;
  }

  /**
   * What the rest of a car's route takes on empty streets (s): the way at the speed limits (as much
   * of them as drivers use), the junctions on it, starting off and stopping.
   */
  _freeSeconds(car) {
    const p = car.path;
    let t = 0;
    for (let i = Math.max(1, segmentIndex(p.lengths, car.s) + 1); i < p.lengths.length; i++) {
      const from = Math.max(car.s, p.lengths[i - 1]);
      t += this.meters(p.lengths[i] - from) / (Math.max(1, p.speeds[i - 1] ?? 8) * CRUISE);
    }
    for (const j of car.junctions || []) {
      if (j.s <= car.s) continue;
      // at traffic lights the wait of one who comes at any time; else slowing down and giving way
      t += j.signal?.obj?.expectedWait ? j.signal.obj.expectedWait(j.signal.group) + JUNCTION_S / 2 : JUNCTION_S;
    }
    return t + TRIP_ENDS_S;
  }

  /**
   * A drive begins (or goes on, `more`: on to the next car park): when, and what it should take on
   * empty streets. The town learns from how long it really takes (`_finish`).
   */
  _begin(car, more = false) {
    const clock = this.world.clock;
    if (!more || car.t0 == null) Object.assign(car, { t0: this.world.time, free: 0, began: clock.minutes, weekend: clock.weekend(), overdue: OVERDUE, told: null });
    car.free += this._freeSeconds(car);
    return car;
  }

  /**
   * A drive is over (at a parking space, at the edge of the layout): the town learns how long it took
   * against its plan (`world.experience`), and so do the people in the car (their `onDrive`).
   * @returns {number} the ratio (1 where it is not known)
   */
  _finish(car) {
    if (car.t0 == null || !(car.free > TRIP_ENDS_S)) return 1;
    const ratio = (this.world.time - car.t0) / car.free;
    this._learn(car, ratio);
    this.drives++;
    if (ratio >= this._taste().jam) this.jams++;
    car.ratio = ratio;
    car.t0 = null;
    return ratio;
  }

  /**
   * The town hears how long a drive takes against its plan. A drive that was told of while it was
   * still on the way (`car.told`) is told of again in the place of that, not as one more drive.
   */
  _learn(car, ratio) {
    this.world.experience?.learn("car", car.began, car.weekend, ratio, car.told ?? null);
    car.told = ratio;
  }

  /**
   * What a drive between two places takes on empty streets (s), as a person plans it before they
   * choose the car (sims/town.js): the fastest way at the speed limits drivers use, and its ends.
   * Null where there is no way by car (no streets, a place too far from them).
   * @param {number[]} from layout mm
   * @param {number[]} to layout mm
   */
  planSeconds(from, to) {
    const net = networkOf(this.world);
    if (!this.enabled || !net || net.empty) return null;
    const a = net.nearestNode(from, { mode: "car" }), b = net.nearestNode(to, { mode: "car" });
    if (!a || !b || a === b || net.meters(dist2(a.pos, from)) > DOOR_M || net.meters(dist2(b.pos, to)) > MAX_WALK_M) return null;
    const t = net.distance(a, b, "car");
    return Number.isFinite(t) ? t / CRUISE + TRIP_ENDS_S : null;
  }

  /**
   * A drive of the town's own people (sims/town.js): a car with them in it, from where they are (or
   * from where their car is parked) to a parking space near a building, as the driver plans it
   * (`planDrive`); where the building has no parking within reach, to the street before it. The car
   * comes on top of the cars from beyond the layout: its people chose it themselves.
   * @param {{people: object[], from: number[], to: string, purpose?: string, parked?: object | null,
   *   onArrive: (at: {pos: number[] | null, parked: object | null, ratio: number}) => void}} o
   *   people: the driver first; from: where they are (layout mm); to: a building's id; parked: where
   *   their car stands (what an earlier drive gave `onArrive`); onArrive: when the car stands: `pos`
   *   where they get out (null: at the door), `parked` its space (null: out of sight), `ratio` the
   *   time the drive took to its plan
   * @returns {object | null} the car, or null where no car can be driven (the caller counts the time instead)
   */
  drive({ people, from, to, purpose = "visit", parked = null, onArrive }) {
    const net = networkOf(this.world);
    if (!this.enabled || !net || net.empty || !people?.length) return null;
    const entry = parked && this.parkedCars.includes(parked) ? parked : null;
    const at = entry ? entry.spot?.pos ?? entry.facility.entry ?? entry.facility.exit : from;
    const a = at ? net.nearestNode(at, { mode: "car" }) : null;
    if (!a || (!entry && net.meters(dist2(a.pos, from)) > DOOR_M)) return null;
    const who = purpose === "home" ? { home: to, resident: true } : {};
    const plan = planDrive(this.world, { from: a, to, purpose, driver: who, stayMin: OWN_STAY_MIN });
    let route = plan?.route ?? null, dest = plan?.entry.id ?? null;
    if (!route) {
      // no parking within reach of the building: to the street before its door
      const door = entrancesOf(this.world, to)[0], b = door ? net.nearestNode(door.pos, { mode: "car" }) : null;
      if (!b || b === a || net.meters(dist2(b.pos, door.pos)) > MAX_WALK_M) return null;
      route = net.route(a, b, { mode: "car" });
      dest = b.id;
    }
    const car = route ? this._car(net, route, dest, 0, { driver: people[0], passengers: people.slice(1) }) : null;
    if (!car) return null;
    if (entry) {
      // out of its space: the same car
      this.world.parking?.release(entry.facility.id, entry.car);
      this.parkedCars = this.parkedCars.filter((x) => x !== entry);
      Object.assign(car, { id: entry.car.id, colour: entry.car.colour });
    }
    Object.assign(car, { purpose, destId: to, destName: this.world.getObject(to)?.name ?? null, plan: plan ?? null, stay: OWN_STAY_MIN, tried: [], who, owner: people[0], onArrive });
    this.cars.push(this._begin(car));
    return car;
  }

  /** The drive of one of the town's own people is over: they get out (`drive`'s `onArrive`). */
  _arrived(car, pos, parked) {
    const ratio = this._finish(car), then = car.onArrive;
    car.onArrive = null;
    then?.({ pos: pos ?? null, parked: parked ?? null, ratio });
  }

  /**
   * A vehicle of another simulation on a trip of its own (a maintenance van on its way to an asset):
   * a car of the class `type` with its people in it, from the street nearest `from` to the street
   * nearest `to`, through the traffic like every car. It comes on top of the cars from beyond the
   * layout, and the town learns from its drive as from any other.
   * @param {{type?: typeof Car, people: object[], from: number[], to: number[], purpose?: string, fields?: object,
   *   onArrive?: (at: {pos: number[] | null, parked: null, ratio: number}) => void}} o
   *   people: the driver first; from, to: layout mm; fields: more of its own; onArrive: when it stands
   *   at the end of its way (or the streets changed under it: then it is not at the end of its `path`)
   * @returns {Car | null} the vehicle; null where it cannot start now: no streets, no way, or another
   *   vehicle stands where it would pull out (ask again)
   */
  send({ type = Car, people, from, to, purpose = "service", fields = {}, onArrive = null }) {
    const net = networkOf(this.world);
    if (!this.enabled || !net || net.empty || !people?.length || !from || !to) return null;
    const a = net.nearestNode(from, { mode: "car" }), b = net.nearestNode(to, { mode: "car" });
    if (!a || !b || a === b) return null;
    const clear = this.mm(LENGTH_M + 6);
    for (const u of this._allUsers()) if (dist2(u.front, a.pos) < clear || dist2(u.rear, a.pos) < clear) return null;
    const route = net.route(a, b, { mode: "car" });
    const car = route ? this._car(net, route, b.id, 0, { driver: people[0], passengers: people.slice(1) }, type) : null;
    if (!car) return null;
    Object.assign(car, { purpose, owner: people[0], sent: true, onArrive, ...fields });
    this.cars.push(this._begin(car));
    // (the others, and the next vehicle sent from the same place, see it at once)
    this._users.push(this._pose(car));
    return car;
  }

  /**
   * Could a vehicle sent with `send` drive from `from` to `to` at all: streets, two different nodes nearest
   * them, a way between them at least two cars long? false: `send` never takes it (put it there by other
   * means); true: it may still have to wait for room to pull out.
   */
  drivable(from, to) {
    const net = networkOf(this.world);
    if (!this.enabled || !net || net.empty || !from || !to) return false;
    const a = net.nearestNode(from, { mode: "car" }), b = net.nearestNode(to, { mode: "car" });
    if (!a || !b || a === b) return false;
    const route = net.route(a, b, { mode: "car" });
    return !!route && route.length >= this.mm(LENGTH_M * 2);
  }

  /** Take a vehicle off the streets at once (one sent with `send` whose trip is called off); nobody is told. */
  withdraw(car) {
    if (!this.cars.includes(car)) return false;
    car.onArrive = null;
    this.cars = this.cars.filter((c) => c !== car);
    return true;
  }

  /** A new car where a street ends at the edge of the layout (or anywhere on a ring): through the town or to a building in it. */
  _enter(net) {
    const ends = net.boundaryNodes();
    const anywhere = net.nodes.filter((n) => n.carDegree >= 1);
    if (!anywhere.length) return false;
    const from = ends.length ? this.rng.pick(ends) : this.rng.pick(anywhere);
    const clear = this.mm(LENGTH_M + 6);
    for (const u of this._allUsers()) if (dist2(u.front, from.pos) < clear || dist2(u.rear, from.pos) < clear) return false;
    // to the town: a building to drive to, and a parking space near it
    if (this.rng.chance(+this.config.destinations || 0)) {
      const goals = this._goals();
      if (goals.length) {
        const goal = goals[this.rng.weighted(goals.map((g) => g.weight))];
        const crew = this._crew(goal.purpose);
        const stay = this._stay(goal.purpose);
        // residents coming home have a permit for the residents' parking near their house
        const driver = goal.purpose === "home" ? { home: goal.id, resident: true } : {};
        const plan = planDrive(this.world, { from, to: goal.id, purpose: goal.purpose, driver, stayMin: stay });
        if (plan) {
          const car = this._car(net, plan.route, plan.entry.id, 0, crew);
          if (car) {
            Object.assign(car, { purpose: goal.purpose, destId: goal.id, destName: goal.name, plan, stay, tried: [], who: driver });
            car.v = Math.min(8, car.path.speeds[0] || 8) * 0.6;
            this.cars.push(this._begin(car));
            return true;
          }
        }
      }
    }
    const pool = (ends.length > 1 ? ends : anywhere).filter((n) => n !== from);
    if (!pool.length) return false;
    const to = this.rng.pick(pool);
    const car = this._car(net, this._route(net, from, to), to.id);
    if (!car) return false;
    car.v = Math.min(8, car.path.speeds[0] || 8) * 0.6;
    this.cars.push(this._begin(car));
    return true;
  }

  /** Fill the streets at once (a new layout or new streets): cars spread over random routes. */
  _fill(net, n) {
    const anywhere = net.nodes.filter((x) => x.carDegree >= 1);
    const ends = net.boundaryNodes();
    // the poses of the cars there are (they stand still while the streets fill)
    const poses = this.cars.map((c) => this._pose(c));
    for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
      const from = this.rng.pick(ends.length > 1 ? ends : anywhere), to = this.rng.pick(ends.length > 1 ? ends : anywhere);
      if (!from || !to || from === to) continue;
      const route = this._route(net, from, to);
      if (!route) continue;
      const car = this._car(net, route, to.id);
      if (!car) continue;
      car.s = this.rng.uniform(this.mm(LENGTH_M), car.path.length - this.mm(LENGTH_M));
      const pose = this._pose(car);
      const clear = this.mm(LENGTH_M + 8);
      const others = poses.concat(this.world.transit?.roadUsers?.() || []);
      if (others.some((q) => dist2(q.front, pose.front) < clear || dist2(q.rear, pose.front) < clear || dist2(q.front, pose.rear) < clear || dist2(midpoint(q), pose.front) < clear)) continue;
      car.v = (car.path.speeds[0] || 8) * 0.7;
      this.cars.push(this._begin(car));
      poses.push(this._pose(car));
      k++;
    }
  }

  /**
   * Residents' cars in the residents' spaces (permits, the garages of houses) and some cars at the
   * other facilities, by the time of day; each with its driver and when it leaves.
   */
  _fillParking() {
    const parking = this.world.parking;
    if (!parking) return;
    const now = this._now(), h = this.world.clock.minutes / 60;
    // residents are home at night, many away at work in the day
    const home = (+this.config.parked || 0) * (h < 6 || h >= 19 ? 1 : h < 8.5 ? 0.85 : h < 16 ? 0.55 : 0.75);
    for (const f of parking.facilities()) {
      const residents = f.access === "residents";
      // the others came by car during the day: few stand there early in the morning and at night; fewer
      // where the town has learned that drives take long
      const share = residents ? home : (f.access === "public" ? 0.35 : 0.25) * visitorsParked(h) * this.share();
      const n = Math.min(f.spaces, Math.round(f.spaces * Math.min(0.95, share) + this.rng.uniform(-0.5, 0.5)));
      for (let k = 0; k < n; k++) {
        const purpose = residents ? "home" : f.access === "employees" ? "work" : f.access === "customers" ? "shopping" : "visit";
        const crew = this._crew(purpose);
        const car = new Car({
          id: `car${nextCarId++}`, seq: ++this._seq, kind: "car", colour: this.rng.pick(CAR_COLOURS), purpose, driver: crew.driver, passengers: crew.passengers,
          destName: f.for ? this.world.getObject(f.for)?.name ?? null : null, permits: residents ? new Set([f.id]) : null, fee: 0, why: "",
        });
        const slot = parking.take(f.id, car, f.spots[this.rng.int(Math.max(1, f.spots.length))]?.pos ?? null);
        if (!slot) break;
        // residents leave in the morning rush or stay; the others by their purpose
        const until = residents ? (h < 8.5 && this.rng.chance(0.5) ? now + this.rng.uniform(0, Math.max(5, (8.5 - h) * 60)) : now + this.rng.uniform(120, 900)) : now + this._stay(purpose) * this.rng.uniform(0.1, 1);
        this.parkedCars.push({ car, facility: f, slot: slot.slot, spot: slot.spot, until });
      }
    }
  }

  /** The clock was set: parked cars and walkers go, the parking fills anew. */
  _resetParking() {
    for (const p of this.parkedCars) this.world.parking?.release(p.facility.id, p.car);
    this.parkedCars = [];
    this.walkers = [];
    this._filledParking = false;
  }

  /**
   * The streets changed (or the scale): put the cars on the new network where they are, or let
   * them go. A car keeps its place when a route from the node behind it passes there; else it
   * moves on to the node ahead. Cars never end up on top of each other (they would block each
   * other for good).
   */
  _rebind(net) {
    const out = [], placed = (this.world.transit?.roadUsers?.() || []).slice();
    const len = this.mm(LENGTH_M);
    const ends = net.boundaryNodes();
    for (const car of this.cars) {
      // one of the town's own people: they get out where they are and walk on
      if (car.owner) {
        this._arrived(car, null, null);
        continue;
      }
      const pose = this._pose(car);
      const oldDest = car.destPos;
      const ahead = [pose.front[0] + pose.dir[0] * this.mm(6), pose.front[1] + pose.dir[1] * this.mm(6)];
      // the nearest nodes behind the car (one of them begins the street it is on), then the node ahead
      const behind = net.nodes.filter((n) => n.carDegree > 0 && dot2(sub2(n.pos, pose.rear), pose.dir) < 0)
        .map((n) => ({ n, d: dist2(n.pos, pose.rear) })).sort((x, y) => x.d - y.d).slice(0, 3).map((x) => [x.n, true]);
      let next = null;
      for (const [start, keep] of [...behind, [null, false]]) {
        const from = start || net.nearestNode(ahead, { mode: "car" });
        if (!from || dist2(from.pos, keep ? pose.rear : ahead) > this.mm(keep ? 400 : 40)) continue;
        let to = null;
        for (const n of ends.length ? ends : net.nodes) if (n !== from && n.carDegree && (!to || dist2(n.pos, oldDest || from.pos) < dist2(to.pos, oldDest || from.pos))) to = n;
        const route = to ? net.route(from, to, { mode: "car" }) : null;
        const c = route ? this._car(net, route, to.id, 0, car) : null;
        if (!c) continue;
        if (keep) {
          // where the car is on the new route (it must pass there, in the same direction)
          const pr = polylineProject(c.path.points, pose.front, c.path.lengths);
          const dir = polylineAt(c.path.points, pr.s, c.path.lengths).dir;
          if (pr.distance > this.mm(2.5) || pr.s < len || dot2(dir, pose.dir) < 0.7) continue;
          c.s = pr.s;
        } else c.s = Math.min(len, c.path.length - this.mm(0.5));
        next = c;
        break;
      }
      if (!next) continue;
      const np = this._pose(next);
      if (placed.some((u) => overlapping(u, np, this.mm(1.2)))) continue;
      placed.push(np);
      // the car and its people stay the same; it now drives out of the layout
      Object.assign(next, { id: car.id, colour: car.colour, factor: car.factor, v: car.v, driver: car.driver, passengers: car.passengers, purpose: "through" });
      out.push(this._begin(next));
    }
    this.cars = out;
  }

  /** Every road user the cars keep their distance to: the cars, the buses and trams, other simulations' (bikes that hold cars up). */
  _allUsers() {
    const others = [...(this.world.transit?.roadUsers?.() || [])];
    for (const s of this.world.simulations || []) if (s !== this && s.enabled !== false && typeof s.roadUsers === "function") others.push(...s.roadUsers());
    return others.length ? this._users.concat(others) : this._users;
  }

  /* ---------------------------------------------------------------- step */

  step(dt) {
    if (!this.enabled) return;
    const net = networkOf(this.world);
    if (!net || net.empty) {
      this.cars = [];
      this._users = [];
      this._net = net;
      return;
    }
    if (net !== this._net && this._net && net.carKey === this._net.carKey) {
      // only buildings or other things changed: the cars drive on (their destination is found by position)
      this._net = net;
    }
    if (net !== this._net) {
      const first = !this._net || this._net.empty || !this.cars.length;
      if (this.cars.length) this._rebind(net);
      this._net = net;
      this._users = this.cars.map((c) => this._pose(c));
      if (first) this._fill(net, Math.round(this.wanted(net)));
    }
    if (!this._filledParking) {
      this._filledParking = true;
      this._fillParking();
    }
    // cars whose space is gone (the street changed) drive off
    const evicted = new Set(this.world.parking?.evicted || []);
    if (evicted.size) {
      this.world.parking.evicted = [];
      this.parkedCars = this.parkedCars.filter((p) => !evicted.has(p.car));
    }
    this._users = this.cars.map((c) => this._pose(c));
    // cars come in while fewer are on the streets than want to be there now: as many as on empty
    // streets, less those the town has learned to leave at home at this hour (`share`). The cars of
    // the town's own people (`owner`, see `drive`) come on top: they chose the car themselves.
    this._spawn -= dt;
    if (this._spawn <= 0 && this._background() < this.wanted(net)) {
      if (this._enter(net)) this._users = this.cars.map((c) => this._pose(c));
      this._spawn = 1.5 / Math.max(1, net.boundaryNodes().length);
    }
    this._leaveParking(net);
    this._walk(dt);
    const users = new RoadUsers(this._allUsers(), this.mm(25));
    const gone = new Set();
    for (const car of this.cars) {
      if (this._drive(car, dt, users, net)) gone.add(car);
    }
    if (gone.size) this.cars = this.cars.filter((c) => !gone.has(c));
  }

  /** Parked cars whose stay is over: their people come back (a walk), then they drive out of the layout. */
  _leaveParking(net) {
    const now = this._now();
    const keep = [];
    for (const p of this.parkedCars) {
      if (now < p.until || p.leaving) {
        keep.push(p);
        continue;
      }
      // the people walk back from the building to the car, if they came on foot from it
      if (p.back && !p.walked) {
        p.leaving = true;
        p.walked = true;
        this._walkers(p.car, p.back.door, p.spot?.pos ?? p.facility.exit, () => {
          p.leaving = false;
          p.until = this._now() - 1;
        }, { after: this._loadTime(p.car) });
        keep.push(p);
        continue;
      }
      if (!this._depart(p, net)) {
        // no way out right now (the exit is blocked): try again in a minute
        p.until = now + 1;
        keep.push(p);
      }
    }
    this.parkedCars = keep;
  }

  /** A parked car drives out of the layout (or to a node on a ring). */
  _depart(p, net) {
    const exit = p.spot?.pos ?? p.facility.entry ?? p.facility.exit;
    const from = exit ? net.nearestNode(exit, { mode: "car" }) : null;
    if (!from) return false;
    const clear = this.mm(LENGTH_M + 3);
    for (const u of this._users) if (dist2(u.front, from.pos) < clear || dist2(u.rear, from.pos) < clear) return false;
    const ends = net.boundaryNodes().filter((n) => n !== from);
    const pool = ends.length ? ends : net.nodes.filter((n) => n.carDegree >= 1 && n !== from);
    if (!pool.length) return false;
    const to = this.rng.pick(pool);
    const car = p.car;
    if (!this._setRoute(Object.assign(car, { factor: car.factor ?? this.rng.uniform(0.85, 1.05), v: 0, waited: 0 }), net, this._route(net, from, to), to.id)) return false;
    this.world.parking?.release(p.facility.id, car);
    car.purpose = car.purpose === "home" ? "work" : "home";
    car.destName = null;
    car.plan = null;
    this.cars.push(this._begin(car));
    return true;
  }

  /** Seconds the people of a car take at it to load or unload (luggage, a pram, a wheelchair: core/mobility.js carLegTime). */
  _loadTime(car) {
    return carLegTime([car.driver, ...(car.passengers || [])].map((p) => p?.profile), mobilityOf(this.world));
  }

  /**
   * The people of a car walk from a point to another (on the sidewalks) at the pace of the slowest of
   * them; `then` when they are there. `wait`: seconds at the start first (unloading the car),
   * `after`: seconds at the end (loading it).
   */
  _walkers(car, from, to, then, { wait = 0, after = 0 } = {}) {
    const net = networkOf(this.world);
    if (!net || !from || !to) return then();
    const walk = net.walk(from.pos ?? from, to.pos ?? to, { fromKey: from.key ?? null, toKey: to.key ?? null });
    if (!walk || walk.offstage) return then();
    const people = [car.driver, ...(car.passengers || [])].filter(Boolean), mob = mobilityOf(this.world);
    const mps = Math.min(...people.map((p) => (p.profile ? walkingSpeed(p.profile, mob) : WALK_MPS)), WALK_MPS * 2);
    this.walkers.push({ car, people, walk, path: walk, s: 0, mps, speed: mps, lat: 0, wait, after, then, pos: walk.points[0], dir: [1, 0] });
  }

  _walk(dt) {
    if (!this.walkers.length) return;
    const done = [];
    for (const w of this.walkers) {
      // unloading the car before the walk, loading it after
      if (w.wait > 0) {
        w.wait -= dt;
        continue;
      }
      if (w.s >= w.walk.length && w.after > 0) {
        w.after -= dt;
        if (w.after > 0) continue;
        done.push(w);
        continue;
      }
      // among the others and the vehicles: at the kerb until there is a gap (core/walking.js)
      this.world.walking.advance(w, dt, this.world.weather.walkFactor());
      if (w.s >= w.walk.length && !(w.after > 0)) done.push(w);
    }
    if (!done.length) return;
    this.walkers = this.walkers.filter((w) => !done.includes(w));
    for (const w of done) w.then();
  }

  /** At the end of its route a car with a goal parks: a free space, else it looks for the next one. */
  _park(car, net) {
    const plan = car.plan, parking = this.world.parking;
    const f = plan?.facility ? parking?.facility(plan.facility.id) : null;
    const slot = f ? parking.take(f.id, car, plan.door?.pos ?? null) : null;
    if (!slot) {
      // full (or gone): the driver looks for the next space on the map
      car.tried = [...(car.tried || []), plan?.facility?.id].filter(Boolean);
      const from = net.nodes[car.dest] || net.nearestNode(car.path.points[car.path.points.length - 1], { mode: "car" });
      const next = car.tried.length < 3 && from ? planDrive(this.world, { from, to: car.destId, purpose: car.purpose, driver: car.who || {}, stayMin: car.stay, avoid: car.tried }) : null;
      if (next && this._setRoute(car, net, next.route, next.entry.id)) {
        car.plan = next;
        this._begin(car, true);
        return false;
      }
      // one of the town's own people gives up: the car is left somewhere out of sight, they walk on
      if (car.owner) {
        this._arrived(car, null, null);
        return true;
      }
      // gives up: drives out of the layout
      car.plan = null;
      const ends = net.boundaryNodes().filter((n) => n !== from);
      const to = ends.length ? this.rng.pick(ends) : null;
      if (!(from && to && this._setRoute(car, net, this._route(net, from, to), to.id))) return true;
      this._begin(car, true);
      return false;
    }
    const terms = parkingTerms(f, { ...(car.who || {}), purpose: car.purpose, destId: car.destId, permits: car.permits });
    car.fee = Math.round(terms.fee(car.stay) * 100) / 100;
    car.why = terms.why;
    if (car.owner) {
      // the town's own people: the car stays until they come back for it (`drive` with `parked`)
      const kept = { car, facility: f, slot: slot.slot, spot: slot.spot, until: Infinity, owner: car.owner };
      this.parkedCars.push(kept);
      this._arrived(car, slot.spot?.pos ?? f.exit ?? null, kept);
      return true;
    }
    this._finish(car);
    const entry = { car, facility: f, slot: slot.slot, spot: slot.spot, until: Infinity, back: { door: plan.door } };
    this.parkedCars.push(entry);
    // the people walk to the building; their stay begins when they are there
    this._walkers(car, slot.spot?.pos ?? f.exit, plan.door, () => {
      entry.until = this._now() + car.stay;
    }, { wait: this._loadTime(car) });
    return true;
  }

  /** Move one car; true when it has left the road (out of the layout, or parked). */
  _drive(car, dt, users, net) {
    const p = car.path;
    const me = car._pose || this._pose(car);
    const seg = segmentIndex(p.lengths, car.s);
    let vT = (p.speeds[seg] ?? 8) * car.factor;
    // the end of the route: slow down a little where the street leaves the layout, stop at a parking space
    const toEnd = this.meters(p.length - car.s);
    vT = Math.min(vT, Math.sqrt(2 * BRAKE * toEnd) + (car.plan ? 0.5 : 4));
    // the vehicle ahead; a bike that holds the car up is overtaken when the other lane is free
    const look = this.mm((car.v * car.v) / (2 * BRAKE) + GAP_M + 12);
    const skip = car.passing ? new Set([car.passing.who]) : null;
    // (cars that wait for each other in a circle squeeze past after a while: see waitFor)
    const lead = squeezing(car) ? { gap: Infinity, user: null } : leaderAhead(car, me.front, me.dir, users, look, this.mm(1.3), skip);
    const gap = lead.gap;
    const ahead = lead.user?.vehicle;
    if (ahead && (ahead.kind === "bike" || ahead.kind === "scooter") && !car.passing) {
      car.behind = (car.behind || 0) + dt;
      if (car.behind > PASS_AFTER_S && this._mayPass(car, me, users, net, lead)) {
        car.passing = { who: ahead, until: car.s + gap + this.mm(LENGTH_M + 12) };
        car.behind = 0;
      }
    } else if (ahead && ahead.kind === "bus" && ahead.phase === "dwelling" && !car.passing) {
      // a bus at its stop (doors open, or laying over): past it when the other lane is free
      car.behind = (car.behind || 0) + dt;
      const past = this.meters(gap + dist2(lead.user.front, lead.user.rear)) + LENGTH_M + 6;
      if (car.behind > PASS_BUS_AFTER_S && this._mayPass(car, me, users, net, lead, past)) {
        car.passing = { who: ahead, until: car.s + this.mm(past), slow: PASS_BUS_KMH / 3.6 };
        car.behind = 0;
      }
    } else if (!lead.user) car.behind = 0;
    if (car.passing && car.s > car.passing.until) car.passing = null;
    if (car.passing?.slow) vT = Math.min(vT, car.passing.slow);
    const laneShift = car.passing ? this._passShift(car) : 0;
    car.shift = approach(car.shift || 0, laneShift, this.mm(SHIFT_MS) * dt);
    if (gap < Infinity) vT = Math.min(vT, followSpeed(this.meters(gap) - GAP_M, speedAlong(lead.user, me.dir), BRAKE));
    // where it has to stand: before a junction, a zebra crossing with people on it, a closed level crossing
    let stopAt = Infinity, why = null, heldBy = null;
    const hold = (mm, reason) => {
      vT = Math.min(vT, Math.sqrt(2 * BRAKE * Math.max(0, this.meters(mm))));
      if (mm < stopAt) why = reason;
      stopAt = Math.min(stopAt, Math.max(0, mm));
    };
    const now = this.world.time;
    const j = junctionAhead(car.junctions, car.s);
    if (j) {
      const line = j.s - j.r - this.mm(1) - car.s, dStop = this.meters(line);
      const light = lightAt(j, now), prio = approachPrio(j, now);
      if (dStop < -1) {
        car.waited = 0;
        car.stopped = null;
      } else if (light === "red" || light === "red-amber" || (light === "amber" && dStop > (car.v * car.v) / (2 * BRAKE))) hold(line, "light");
      else if (j.rule?.stop && car.stopped !== j.key) {
        hold(line, "stop");
        if (car.v < 0.2 && dStop < 2) car.stopped = j.key;
      } else if (dStop < (car.v * car.v) / (2 * BRAKE) + 3 && car.waited < junctionPatience(prio) && mustYield(car, j, j.s - car.s, users, prio)) {
        hold(line, "yield");
        if (car.v < 0.3) car.waited += dt;
      }
      // keep the junction clear (StVO § 11): not into it while the way out is blocked (in a ring of
      // vehicles that wait for each other's room, one goes in after a while: see waitFor)
      if (!entering(car) && dStop >= 0 && dStop < (car.v * car.v) / (2 * BRAKE) + 3 && j.s + j.r < p.length - this.mm(LENGTH_M)) {
        const out = polylineAt(p.points, j.s + j.r, p.lengths);
        const blocker = blockerAfter(car, out.point, out.dir, users, this.mm(LENGTH_M + GAP_M), this.mm(1.3));
        if (blocker) {
          hold(line, "room");
          heldBy = blocker;
        }
      }
    }
    for (const x of car.crossings || []) {
      const e = x.s - x.half - this.mm(1) - car.s;
      if (e < -this.mm(0.5) || e > look + this.mm(10)) continue;
      if (x.kind === "zebra" ? x.obj.busy() : x.obj.closed(now)) hold(e - this.mm(x.kind === "rail" ? 3 : 0.5), x.kind);
      else if (e >= 0 && e < look && !entering(car) && x.s + x.half < p.length - this.mm(LENGTH_M)) {
        // not onto a crossing while there is no room behind it: nobody stands on a zebra or on the rails (StVO § 11, § 19)
        const out = polylineAt(p.points, x.s + x.half, p.lengths);
        const blocker = blockerAfter(car, out.point, out.dir, users, this.mm(LENGTH_M + GAP_M), this.mm(1.3));
        if (blocker) {
          hold(e - this.mm(x.kind === "rail" ? 3 : 0.5), "room");
          heldBy = blocker;
        }
      }
    }
    // people on the street ahead (they cross, or a gap was misjudged): stop before them
    const person = this.world.walking.onRoad.length ? peopleAhead(this.world, me.front, me.dir, look, this.mm(car.width_m / 2 + 0.6), car.shift ? null : { points: p.points, lengths: p.lengths, length: p.length, s: car.s }) : Infinity;
    if (person < Infinity) {
      // a near miss: only the hardest braking stops the car before them (counted once)
      if (!car.braking && car.v > 2 && this.meters(person) - PEOPLE_GAP_M < (car.v * car.v) / (2 * NEAR_MISS_BRAKE)) this.world.walking.nearMisses++;
      car.braking = true;
      hold(person - this.mm(PEOPLE_GAP_M), "people");
    } else car.braking = false;
    // who it waits for: the vehicle ahead, or the one that leaves no room behind the junction
    waitFor(car, lead.user || heldBy, dt, !lead.user);
    /** Why the car is held now ("light", "stop", "yield", "room", "zebra", "rail"), or null. */
    car.hold = stopAt < this.mm(1.5) ? why : null;
    /** How long it has stood for people crossing (s): after a while those who come to the kerb let it go first (core/walking.js). */
    car.yielded = car.hold === "people" || car.hold === "zebra" ? (car.yielded || 0) + dt : 0;
    car.v = vT > car.v ? Math.min(vT, car.v + ACCEL * dt) : Math.max(vT, car.v - HARD * dt, 0);
    let move = Math.min(this.mm(car.v * dt), stopAt);
    // never into the vehicle ahead
    if (gap < Infinity && move > gap - this.mm(0.3)) {
      move = Math.max(0, gap - this.mm(0.3));
      car.v = Math.min(car.v, this.meters(move) / Math.max(dt, 1e-6));
    }
    car.s = Math.min(p.length, car.s + move);
    if (car.s >= p.length - this.mm(0.5)) {
      // arrived: park at the goal, leave at the edge of the layout, or drive on to another place (ring roads)
      if (car.plan?.facility) return this._park(car, net);
      if (car.owner) {
        // no parking there: out of sight before the door
        this._arrived(car, null, null);
        return true;
      }
      this._finish(car);
      const node = car.net === net ? net.nodes[car.dest] : net.nearestNode(car.destPos, { mode: "car" });
      if (!node || node.carDegree <= 1 || car.owner || this._background() > this.wanted(net)) return true;
      const pool = net.nodes.filter((n) => n.carDegree >= 1 && n !== node);
      const to = this.rng.pick(pool);
      if (!to || !this._setRoute(car, net, this._route(net, node, to), to.id)) return true;
      this._begin(car);
    }
    // still on the way long after it should have been there: the town hears of it now, not only when it arrives
    if (car.t0 != null && car.free > TRIP_ENDS_S && this.world.time - car.t0 > car.overdue * car.free) {
      this._learn(car, car.overdue);
      car.overdue += OVERDUE;
    }
    return false;
  }

  /**
   * May a car overtake the bike ahead (StVO § 5)? On a street with one lane each way, with no
   * vehicle coming the other way for 60 m and no junction just ahead; not a bike that stands (in a
   * queue, at a light), and not where the car would still be on the other lane at the traffic lights
   * of a tram stop (core/stop-signals.js): it passes the bike, then moves back.
   */
  _mayPass(car, me, users, net, lead, pastM = 0) {
    // a bike that stands is not overtaken; a bus at its stop is passed (`pastM`: how far that is, m)
    if (!pastM && (lead.user.vehicle.v ?? 0) < 1) return false;
    const at = net.edgeAt(car.route, this._centreS(car));
    const e = at?.edge;
    if (!e || e.carDir || (e.lanes ?? 1) > 1 || e.laneOffset <= 0) return false;
    const j = junctionAhead(car.junctions, car.s);
    if (j && j.s - j.r - car.s < this.mm(Math.max(30, pastM + 8))) return false;
    // no zebra or level crossing on the way past (people step out from behind the bus there)
    if (pastM) for (const x of car.crossings || []) if (x.s > car.s && x.s - car.s < this.mm(pastM + 8)) return false;
    const back = pastM ? pastM + 10 : this.meters(lead.gap) + LENGTH_M + 12 + (Math.max(car.v, 5) * this.meters(this._passShift(car))) / SHIFT_MS + 10;
    for (const sig of this.world.transit?.signals?.list() || []) {
      const d = sub2(sig.line[sig.line.length >> 1], me.front), along = this.meters(dot2(d, me.dir));
      if (dot2(sig.dir, me.dir) > 0.7 && along > 0 && along < back && this.meters(Math.abs(d[0] * me.dir[1] - d[1] * me.dir[0])) < 25) return false;
    }
    // the other lane free: as far as a vehicle coming at 50 km/h drives while the car is over there
    const far = this.mm(pastM ? Math.max(ONCOMING_M, pastM + (pastM / (PASS_BUS_KMH / 3.6)) * 13.9) : ONCOMING_M), left = [-me.dir[1], me.dir[0]];
    for (const u of users.near ? users.near(me.front, far) : users) {
      if (u.vehicle === car || dot2(u.dir, me.dir) > -0.5) continue;
      const d = sub2(u.front, me.front), along = dot2(d, me.dir), side = dot2(d, left);
      if (along > -this.mm(5) && along < far && side > -this.mm(1) && side < 4 * e.laneOffset) return false;
    }
    return true;
  }

  /** How far to the left (mm) a car moves while overtaking: onto the other lane. */
  _passShift(car) {
    const at = car.net?.edgeAt(car.route, this._centreS(car));
    return 2 * (at?.edge.laneOffset || this.mm(1.75));
  }

  /** The arc length on the car's centre-line route of its front. */
  _centreS(car) {
    const C = car.path.centre, L = car.path.lengths;
    if (!C?.length) return car.s;
    let k = 0;
    while (k < L.length - 1 && L[k + 1] < car.s) k++;
    return C[k] ?? car.s;
  }

  /* ---------------------------------------------------------------- pointing at cars */

  /** The cars as pickables (core/pick.js). */
  pickables(view) {
    if (!this.enabled) return [];
    return this.cars.map((car) => {
      const { front, rear } = this._pose(car);
      return { key: `car:${car.id}`, kind: "car", label: car.constructor.label, outline: rectBetween(rear, front, this.mm(car.width_m)), z0: 0, z1: this.mm(car.height_m), owner: this, ref: car };
    });
  }

  /** The card of a car (`Car.card`; a vehicle of another simulation writes its own). */
  card(hit) {
    return hit.ref.card(this);
  }

  /* ---------------------------------------------------------------- drawing */

  draw(view) {
    if (!this.enabled) return;
    const m = (x) => view.m(x);
    for (const car of this.cars) {
      const pose = this._pose(car), { front, rear, dir } = pose;
      if (!view.inImage(front[0], front[1], 0, 60)) continue;
      car.draw(view, pose);
      if (view.darkness > 0.05) {
        const n = [-dir[1], dir[0]];
        for (const k of [-1, 1]) {
          view.glow([front[0] + n[0] * k * m(0.7), front[1] + n[1] * k * m(0.7), m(0.65)], m(0.7), "#fff3d6", 0.85);
          view.glow([rear[0] + n[0] * k * m(0.7), rear[1] + n[1] * k * m(0.7), m(0.7)], m(0.35), CD.rot, 0.8);
        }
        view.lightPool([front[0] + dir[0] * m(4), front[1] + dir[1] * m(4)], m(3), "#fff1c9", 0.3);
      }
    }
    // drivers and passengers on foot
    for (const w of this.walkers) {
      if (!w.pos || hiddenAt(w.walk, w.s) || !view.inImage(w.pos[0], w.pos[1], 0, 40)) continue;
      w.people.forEach((p, i) => {
        const back = i * m(0.7);
        const at = polylineAt(w.walk.points, Math.max(0, Math.min(w.s, w.walk.length) - back), w.walk.lengths).point;
        const still = w.wait > 0 || w.held || w.s >= w.walk.length;
        drawPerson(view, at, { dir: w.dir, speed: still ? 0 : w.mps, phase: (this.world.time * 2 + i) % 1, colour: w.car.colour, ...personLooks(this.world, p.profile) });
      });
    }
  }
}

/**
 * How full the parking of visitors, customers and employees is at an hour of the day, against the
 * middle of the day (1): nearly empty at night, filling from 6 to 9, emptying from 17 to 21.
 */
function visitorsParked(h) {
  const points = [[0, 0.08], [6, 0.08], [9, 1], [17, 1], [21, 0.25], [24, 0.08]];
  for (let i = 1; i < points.length; i++) {
    const [h0, v0] = points[i - 1], [h1, v1] = points[i];
    if (h <= h1) return v0 + ((v1 - v0) * (h - h0)) / (h1 - h0);
  }
  return 0.08;
}

/** Move a value towards a target by at most `step`. */
function approach(v, target, step) {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

function midpoint(u) {
  return [(u.front[0] + u.rear[0]) / 2, (u.front[1] + u.rear[1]) / 2];
}

/** Do two road users ({front, rear}) overlap (closer than `tol` mm between their centre lines)? */
function overlapping(a, b, tol) {
  return pointSegment(a.front, b.rear, b.front).distance < tol || pointSegment(b.front, a.rear, a.front).distance < tol
    || pointSegment(a.rear, b.rear, b.front).distance < tol || pointSegment(b.rear, a.rear, a.front).distance < tol;
}

/** Index of the polyline segment containing arc length s. */
function segmentIndex(lengths, s) {
  let lo = 0, hi = Math.max(0, lengths.length - 2);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lengths[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
