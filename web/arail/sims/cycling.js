/**
 * Bikes and e-scooters (simulation type `cycling`): riders on the streets, bike lanes and paths of
 * the road network.
 *
 * Where a rider rides follows the rules (`ridingSurface`): on a bike lane, a bike path or a shared
 * foot and bike path where the street has one (with the signs 237, 240, 241 they must, StVO § 2
 * Abs. 4); else on the road, near the curb. The sidewalk is for people on foot: bikes may use it
 * only where a sign allows it ("Radverkehr frei"), e-scooters only with "E-Scooter frei" (eKFV § 10;
 * "Radverkehr frei" covers them only from March 2027), children under 10 on bikes may and under 8
 * must (StVO § 2 Abs. 5). In a pedestrian zone bikes ride where "Radverkehr frei" allows it, at
 * walking pace; e-scooters go round it. A share of the riders breaks the rules (`rule_breakers`):
 * they ride on the sidewalk anyway and now and then through a red light.
 *
 * - **Bikes hold up cars** where a car cannot pass them at 1.5 m (StVO § 5) within its lane: on a
 *   narrow street without a bike lane, next to an advisory lane that is too narrow, on a bike lane
 *   below the minimum (`obstruct` of the street, objects/street-profile.js). There the riders are
 *   road users for the cars (`roadUsers()`), which follow them or overtake when the other lane is free.
 * - **Riders among themselves**: on the road and on a bike lane a rider pulls out beside a slower
 *   one ahead and passes; at a stand (a red light, people crossing) riders wait two abreast, so a
 *   queue of bikes is half as long and gets away in half the time ({@link ABREAST}).
 * - **Riders and people on foot** get in each other's way on shared paths, on sidewalks and next to
 *   narrow bike paths: the narrower, the more often (`conflict` of the street). A rider then slows
 *   to walking pace, and both get angry (the rider's mood, and that of the town's people:
 *   `annoy()`); the streets count the conflicts of the last hour.
 * - **Parking**: a rider who goes to a building locks the bike to a street lamp (two bikes each) or a
 *   bike stand near it (core/parking.js) and rides on after the stay.
 * @module arail/sims/cycling
 */
import { Simulation } from "../core/simulation.js";
import { createRng, dist2, polylineAt, polylinePoint, rectBetween, sub2 } from "../core/math.js";
import { CD, OVERLAY, grey, mix, moodColor } from "../core/colors.js";
import { APPROACH_M, approachPrio, followSpeed, junctionAhead, junctionPatience, leaderAhead, lightAt, mustYield, RoadUsers, speedAlong, squeezing, waitFor } from "../core/transit.js";
import { CALM } from "../core/modes.js";
import { Person, Population } from "../core/people.js";
import { bikeColour, drawBike } from "../core/vehicles.js";
import { peopleAhead } from "../core/walking.js";

/** The riders: label, top speed (km/h, e-scooters at most 20, eKFV), length and width of the vehicle (m). */
export const RIDERS = {
  bike: { label: "Bike", speed_kmh: [14, 22], length_m: 1.8, width_m: 0.65 },
  scooter: { label: "E-scooter", speed_kmh: [15, 20], length_m: 1.2, width_m: 0.5 },
};

/** Speeds (km/h): walking pace where riding on the sidewalk is allowed and in a pedestrian zone, rule-breakers on a sidewalk, a shared path, behind people on foot. */
const SIDEWALK_KMH = 7;
const ILLEGAL_SIDEWALK_KMH = 11;
const SHARED_KMH = 15;
const BEHIND_PEOPLE_KMH = 5;
const ACCEL = 1.2; // m/s²
const BRAKE = 2.0;
const GAP_M = 1.5;
/**
 * Riders beside each other on the road or a bike lane: how far to the left the second one rides
 * (`beside_m`), how fast a rider moves across (`shift_mps`), how near the other line counts as
 * taken (`line_m`), how much slower the one ahead is before a rider pulls out (`slower_mps`) and how
 * near (`near_m`), the room on the other line a rider needs to move over (`behind_m` behind it and
 * `ahead_m` ahead), the room ahead on the curb side before a rider goes back to it (`back_m`), and
 * a car or bus coming from behind beside the rider that keeps it in (`car_behind_m`, within `car_side_m`).
 */
export const ABREAST = Object.freeze({ beside_m: 0.75, shift_mps: 1, line_m: 0.3, slower_mps: 0.5, near_m: 6, behind_m: 2.5, ahead_m: 2.5, back_m: 8, car_behind_m: 10, car_side_m: 2.6 });
/** Two riders and a person closer than this sideways (m, plus the street's `conflict` × 1.5 m) are in each other's way. */
const NEAR_M = 0.9;
/** The farthest the town's own people walk from a door to a way for bikes, and from where they lock the bike (m). */
const OWN_REACH_M = 120;
/** Colours of the riders' clothes and bikes. */
const RIDER_COLOURS = [CD.tuerkis, CD.orange, CD.brillantblau, grey(0.25), grey(0.6), mix(CD.rot, grey(0.5), 0.3), mix(CD.gelb, grey(0.4), 0.3)];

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

let nextRiderId = 1;

/**
 * Where a rider rides on an edge of the road network: "lane" (a bike lane or path, a shared path),
 * "road" (on the carriageway near the curb) or "sidewalk", by the rules and whether the rider keeps
 * to them.
 * @param {object} edge an edge of core/network.js
 * @param {{kind: "bike" | "scooter", compliant: boolean, child?: boolean}} rider
 */
export function ridingSurface(edge, rider) {
  const way = edge.bikeWay || "none";
  if (edge.kind !== "road") return way === "none" ? "sidewalk" : "lane";
  if (way !== "road") return "lane";
  if (rider.kind === "bike" && rider.child) return "sidewalk";
  const allowed = rider.kind === "scooter" ? edge.sidewalkScooters : edge.sidewalkBikes;
  if (allowed) return "sidewalk-allowed";
  return rider.compliant ? "road" : "sidewalk";
}

export class CyclingSimulation extends Simulation {
  static type = "cycling";
  static label = "Bikes and e-scooters";
  static description = "Riders on bikes and e-scooters: on bike lanes and paths where there are some, else on the road; on the sidewalk only where a sign allows it (or when they break the rules). Bikes in a narrow lane hold up the cars; riders and people on foot get in each other's way on shared paths. Bikes are locked to street lamps and bike stands.";
  static params = [
    { key: "riders_per_km", label: "Riders", type: "number", unit: "per km of street", min: 0, max: 200, step: 1, default: 8, help: "At normal daytime traffic; more in the rush hours, few at night." },
    { key: "scooters", label: "E-scooters", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.25 },
    { key: "rule_breakers", label: "Rule-breakers", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.15, help: "Riders who ride on sidewalks where it is not allowed and now and then through a red light." },
    { key: "children", label: "Children", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.08, help: "Children under 10 on bikes may (under 8 must) ride on the sidewalk (StVO § 2 Abs. 5)." },
    { key: "to_buildings", label: "Riders to buildings", type: "number", unit: "share", min: 0, max: 1, step: 0.05, default: 0.4, help: "They lock their bike near a building for a while." },
  ];

  constructor(world, config) {
    super(world, config);
    /** Riders on the way: {id, kind, person, compliant, child, colour, route, line, s, v, vmax, ...}. */
    this.riders = [];
    /** Bikes locked near a building: {rider, until (absolute clock minutes)}. */
    this.locked = [];
    /** Conflicts between riders and people on foot: [{at (clock minutes), road, pos, t (simulated s)}]. */
    this.conflicts = [];
    this._net = null;
    this._spawn = 0;
    this._users = [];
    this._road = [];
    /** Riders made so far (their `seq`, the order at junctions when two arrive at once). */
    this._seq = 0;
    this.rng = createRng(hash(world.seed, "cycling"));
    this.people = new Population(world.seed, "riders");
  }

  clear() {
    for (const l of this.locked) this.world.parking?.unlockBike(l.rider);
    this.riders = [];
    this.locked = [];
    this.conflicts = [];
    this._users = [];
    this._road = [];
  }

  dispose() {
    this.clear();
  }

  mm(m) {
    return (m * 1000) / this.world.scale;
  }

  meters(mm) {
    return (mm * this.world.scale) / 1000;
  }

  _now() {
    const c = this.world.clock;
    return (c?.day ?? 0) * 1440 + (c?.minutes ?? 0);
  }

  _network() {
    try {
      return this.world.network?.() || null;
    } catch {
      return null;
    }
  }

  /** Riders wanted now: density × street length × the hour's demand × the weather's share (fewer in the cold, in rain, on snow). */
  targetCount(net = this._network()) {
    if (!net) return 0;
    // the streets' length, summed once per network and scale (the network does not change once built)
    let known = STREET_KM.get(net);
    if (!known || known.scale !== this.world.scale) {
      let km = 0;
      for (const e of net.edges) if (e.kind === "road" && e.car) km += this.meters(e.length) / 1000;
      STREET_KM.set(net, (known = { scale: this.world.scale, km }));
    }
    return Math.round((+this.config.riders_per_km || 0) * known.km * this.world.clock.demand("car") * this.world.weather.cycleShare());
  }

  /** The riders that hold up cars (in a car lane too narrow to pass them): road users for the cars and buses. */
  roadUsers() {
    return this._road;
  }

  /* ---------------------------------------------------------------- riders */

  /** A new rider: a person, bike or e-scooter, keeping the rules or not, a child or not. */
  _rider() {
    const r = this.rng, kind = r.chance(+this.config.scooters || 0) ? "scooter" : "bike";
    // the id is unique in the program, the name stays the same for a seed (by the order the riders come)
    const id = nextRiderId++, seq = ++this._seq;
    const person = new Person({ id: `rider-${seq}`, ...this.people.name(["rider", seq]), role: "rider" });
    const child = kind === "bike" && r.chance(+this.config.children || 0);
    const R = RIDERS[kind];
    const kmh = child ? r.uniform(10, 14) : r.uniform(R.speed_kmh[0], R.speed_kmh[1]);
    return {
      id: `${kind}${id}`, seq, kind, person, child, compliant: child || !r.chance(+this.config.rule_breakers || 0), colour: r.pick(RIDER_COLOURS),
      vmax: kmh / 3.6, v: 0, s: 0, mood: CALM, met: new Set(), waited: 0,
    };
  }

  /** The lateral position (mm, right of the direction of travel) of a rider on an edge. */
  _offset(e, rider) {
    const where = ridingSurface(e, rider);
    if (where === "sidewalk" || where === "sidewalk-allowed") return e.walkOffset > 0 ? e.walkOffset - this.mm(0.4) : this.mm(0.4);
    if (e.kind !== "road") return e.bikeWay === "shared" || e.bikeWay === "zone" ? e.bikeOffset || this.mm(0.5) : this.mm(0.4);
    return e.bikeOffset || e.laneOffset;
  }

  /** Give a rider a route from a node to a node: its riding line, junctions, crossings and the surface of each part. */
  _route(rider, net, from, to) {
    const route = net.route(from, to, { mode: rider.kind === "scooter" ? "scooter" : "bike" });
    if (!route || route.length < this.mm(8)) return false;
    const line = net.drivingLine(route, { offsetKey: (e) => this._offset(e, rider), minLoop: this.mm(1.5) });
    // the surface and speed of each segment of the riding line
    const surfaces = [], limits = [];
    for (let i = 1; i < line.points.length; i++) {
      const c = (line.centre[i - 1] + (line.centre[i] ?? line.centre[i - 1])) / 2;
      const e = net.edgeAt(route, c)?.edge;
      const where = e ? ridingSurface(e, rider) : "road";
      surfaces.push({ where, edge: e });
      // a pedestrian zone with "Radverkehr frei": at walking pace, as on a sidewalk where bikes are allowed
      const kmh = where === "sidewalk-allowed" || e?.bikeWay === "zone" ? SIDEWALK_KMH : where === "sidewalk" ? ILLEGAL_SIDEWALK_KMH : e?.bikeWay === "shared" ? SHARED_KMH : Infinity;
      limits.push(Math.min(rider.vmax, kmh / 3.6, e?.car ? e.speed : Infinity));
    }
    Object.assign(rider, {
      route, line, surfaces, limits, s: 0, dest: route.nodes[route.nodes.length - 1], net,
      junctions: net.junctionsAlong(route, line), crossings: net.crossingsAlong(route, line), passed: new Set(),
    });
    return true;
  }

  /** A new rider where a street ends at the edge of the layout, or riding off from a building where the bike was locked. */
  _enter(net) {
    const ends = net.boundaryNodes(), anywhere = net.nodes.filter((n) => n.edges.some((id) => net.edges[id].bike));
    if (!anywhere.length) return;
    const from = ends.length ? this.rng.pick(ends) : this.rng.pick(anywhere);
    const rider = this._rider();
    // to a building (the bike is locked near it), or through
    let to = null;
    if (this.rng.chance(+this.config.to_buildings || 0)) {
      const goal = this._goal(net);
      if (goal) {
        to = goal.node;
        rider.goal = goal;
      }
    }
    if (!to) to = this.rng.pick((ends.length > 1 ? ends : anywhere).filter((n) => n !== from));
    if (!to || !this._route(rider, net, from, to)) return;
    for (const u of this._users) if (dist2(u.front, from.pos) < this.mm(4)) return;
    rider.v = rider.vmax * 0.6;
    this.riders.push(rider);
  }

  /**
   * What a ride between two places takes (s), as a person plans it before they choose the bike
   * (sims/town.js): the shortest way for bikes at `kmh`. Null where there is no way for a bike.
   */
  planSeconds(from, to, kmh = 16) {
    const net = this._network();
    if (!this.enabled || !net || net.empty) return null;
    const a = net.nearestNode(from, { mode: "bike" }), b = net.nearestNode(to, { mode: "bike" });
    if (!a || !b || a === b || this.meters(dist2(a.pos, from)) > OWN_REACH_M || this.meters(dist2(b.pos, to)) > OWN_REACH_M) return null;
    const route = net.route(a, b, { mode: "bike" });
    return route ? this.meters(route.length) / (kmh / 3.6) : null;
  }

  /**
   * A ride of one of the town's own people (sims/town.js): from where they are to a building, where
   * the bike is locked to a street lamp or bike stand nearby. The rider comes on top of the riders
   * from beyond the layout. It sets out in the person's mood (`mood`), and what the ride does to it
   * (people in the way) is the person's again when it arrives (`rider.mood`): there it is remembered
   * with the bike and weighed in the next choice of the mode.
   * @param {{person: object, from: number[], to: number[], kmh?: number, child?: boolean, name?: string, mood?: number,
   *   onArrive: (at: {pos: number[], spot: object | null, rider: object}) => void}} o to: the door (layout mm);
   *   onArrive: when the bike is locked: `pos` where the rider gets off, `spot` where the bike stands (null:
   *   nowhere to lock it nearby: it leans somewhere out of sight)
   * @returns {object | null} the rider, or null where no bike can be ridden
   */
  ride({ person, from, to, kmh = 16, child = false, name = null, mood = CALM, onArrive }) {
    const net = this._network();
    if (!this.enabled || !net || net.empty) return null;
    const a = net.nearestNode(from, { mode: "bike" }), b = net.nearestNode(to, { mode: "bike" });
    if (!a || !b || a === b) return null;
    const id = nextRiderId++, seq = ++this._seq;
    const rider = {
      id: `bike${id}`, seq, kind: "bike", person, child, compliant: true, colour: this.rng.pick(RIDER_COLOURS),
      vmax: kmh / 3.6, v: 0, s: 0, mood: Math.min(1, Math.max(0, Number.isFinite(mood) ? mood : CALM)), met: new Set(), waited: 0, owner: person, onArrive, goal: { id: null, name, node: b, pos: to },
    };
    if (!this._route(rider, net, a, b)) return null;
    this.riders.push(rider);
    return rider;
  }

  /** The bike of one of the town's own people is taken from where it was locked (`ride`'s `spot`). */
  unlock(rider) {
    this.world.parking?.unlockBike(rider);
  }

  /** A building to ride to, with the node next to it: {id, name, node, pos}. */
  _goal(net) {
    const list = this.world.objects.filter((o) => o.geometry && typeof o.entrances === "function" && typeof o.capacity === "function" && o.entrances().length);
    if (!list.length) return null;
    const o = this.rng.pick(list), e = o.entrances()[0];
    const node = net.place(`building:${o.id}:0`) ? net.nearestNode(e.pos, { mode: "bike" }) : null;
    return node ? { id: o.id, name: o.name, node, pos: e.pos } : null;
  }

  /** Fill the streets at once: riders spread over routes. */
  _fill(net, n) {
    const ends = net.boundaryNodes(), anywhere = net.nodes.filter((x) => x.edges.some((id) => net.edges[id].bike));
    const pool = ends.length > 1 ? ends : anywhere;
    for (let k = 0, tries = 0; k < n && tries < n * 6; tries++) {
      const from = this.rng.pick(pool), to = this.rng.pick(pool);
      if (!from || !to || from === to) continue;
      const rider = this._rider();
      if (!this._route(rider, net, from, to)) continue;
      rider.s = this.rng.uniform(0, rider.line.length * 0.9);
      rider.v = rider.vmax * 0.7;
      this.riders.push(rider);
      k++;
    }
  }

  _pose(rider) {
    const L = rider.line, R = RIDERS[rider.kind];
    let front = polylinePoint(L.points, rider.s, L.lengths);
    let rear = polylinePoint(L.points, Math.max(0, rider.s - this.mm(R.length_m)), L.lengths);
    const d = sub2(front, rear);
    // (unit2(d), with the length worked out once)
    const l = Math.hypot(d[0], d[1]);
    const dir = l > 1e-6 ? [d[0] / l, d[1] / l] : polylineAt(L.points, rider.s, L.lengths).dir;
    // beside another rider: to the left of its line
    if (rider.lat) {
      const nx = -dir[1] * rider.lat, ny = dir[0] * rider.lat;
      front = [front[0] + nx, front[1] + ny];
      rear = [rear[0] + nx, rear[1] + ny];
    }
    const j = junctionAhead(rider.junctions, rider.s);
    const approach = j && rider.s < j.s - j.r && j.s - rider.s < this.mm(APPROACH_M) ? { key: j.key, d: j.s - rider.s, prio: approachPrio(j, this.world.time) } : null;
    const pose = { vehicle: rider, front, rear, dir, speed: rider.v, approach, move: j };
    rider._pose = pose;
    return pose;
  }

  /** The segment of a rider's line it is on: {where, edge}. */
  _surface(rider) {
    const i = segmentIndex(rider.line.lengths, rider.s);
    return rider.surfaces[Math.min(i, rider.surfaces.length - 1)] || { where: "road", edge: null };
  }

  /* ---------------------------------------------------------------- step */

  step(dt) {
    if (!this.enabled) return;
    const net = this._network();
    if (!net || net.empty) {
      this.riders = [];
      this._users = [];
      this._road = [];
      this._net = net;
      return;
    }
    if (net !== this._net) {
      const first = !this._net || this._net.empty;
      // the streets changed: riders ride on to where they wanted to go, from where they are
      if (this._net && net.carKey !== this._net.carKey) {
        this.riders = this.riders.filter((r) => {
          if (this._reroute(r, net)) return true;
          // one of the town's own people: off the bike where they are
          if (r.onArrive) r.onArrive({ pos: (r._pose || this._pose(r)).front, spot: null, rider: r });
          return false;
        });
      }
      this._net = net;
      if (first) this._fill(net, this.targetCount(net));
    }
    this._users = this.riders.map((r) => this._pose(r));
    this._road = this._users.filter((u) => {
      const sf = this._surface(u.vehicle);
      return sf.edge?.obstruct && (sf.where === "road" || sf.where === "lane") && sf.edge.kind === "road";
    });
    // (the riders of the town's own people come on top: they chose the bike themselves)
    const target = this.targetCount(net);
    this._spawn -= dt;
    if (this.riders.reduce((n, r) => n + (r.owner ? 0 : 1), 0) < target && this._spawn <= 0) {
      this._enter(net);
      this._spawn = 2 / Math.max(1, net.boundaryNodes().length);
    }
    this._unlock(net);
    const others = [...(this.world.transit?.roadUsers?.() || [])];
    for (const s of this.world.simulations || []) if (s !== this && s.enabled !== false && typeof s.roadUsers === "function") others.push(...s.roadUsers());
    this._others = others;
    this._dt = dt;
    const users = new RoadUsers(this._users.concat(others), this.mm(25));
    const people = [];
    for (const s of this.world.simulations || []) if (s.enabled !== false && typeof s.pedestrians === "function") for (const p of s.pedestrians()) people.push({ ...p, sim: s });
    // the riders on the curb side and those beside them: a rider follows only those on its own line
    this._sides = [new Set(), new Set()];
    for (const r of this.riders) this._sides[r.side ? 1 : 0].add(r);
    const gone = new Set();
    for (const r of this.riders) if (this._ride(r, dt, users, people, net)) gone.add(r);
    if (gone.size) this.riders = this.riders.filter((r) => !gone.has(r));
    // conflicts older than an hour are forgotten
    const now = this._now();
    if (this.conflicts.length && now - this.conflicts[0].at > 60) this.conflicts = this.conflicts.filter((c) => now - c.at <= 60);
    // anger passes slowly (a rider who set out in a better mood keeps it)
    for (const r of this.riders) if (r.mood < CALM) r.mood = Math.min(CALM, r.mood + 0.002 * dt);
  }

  /** A rider whose streets changed rides on from the nearest node; false if there is no way. */
  _reroute(rider, net) {
    const pose = rider._pose || this._pose(rider);
    const from = net.nearestNode(pose.front, { mode: "bike" }), to = net.nearestNode(rider.net?.nodes[rider.dest]?.pos ?? pose.front, { mode: "bike" });
    return !!(from && to && from !== to && this._route(rider, net, from, to));
  }

  /** Bikes locked near buildings whose riders come back: they ride on to the edge of the layout. */
  _unlock(net) {
    const now = this._now(), keep = [];
    for (const l of this.locked) {
      if (now < l.until) {
        keep.push(l);
        continue;
      }
      const from = net.nearestNode(l.spot.pos, { mode: "bike" }), ends = net.boundaryNodes().filter((n) => n !== from);
      const to = ends.length ? this.rng.pick(ends) : null;
      if (!from || !to || !this._route(l.rider, net, from, to)) {
        keep.push(Object.assign(l, { until: now + 5 }));
        continue;
      }
      this.world.parking?.unlockBike(l.rider);
      l.rider.goal = null;
      l.rider.v = 0;
      this.riders.push(l.rider);
    }
    this.locked = keep;
  }

  /** Move one rider; true when it has left (out of the layout, or locked the bike). */
  _ride(rider, dt, users, people, net) {
    const L = rider.line, me = rider._pose || this._pose(rider);
    const seg = segmentIndex(L.lengths, rider.s), sf = rider.surfaces[Math.min(seg, rider.surfaces.length - 1)] || { where: "road" };
    let vT = rider.limits[Math.min(seg, rider.limits.length - 1)] ?? rider.vmax;
    vT = Math.min(vT, Math.sqrt(2 * BRAKE * Math.max(0, this.meters(L.length - rider.s))) + 0.5);
    const look = this.mm((rider.v * rider.v) / (2 * BRAKE) + GAP_M + 6);
    let lead = squeezing(rider) ? { gap: Infinity, user: null } : this._leader(rider, me, users, look);
    if (this._besides(rider, me, sf, lead, vT)) lead = this._leader(rider, me, users, look);
    const gap = lead.gap;
    waitFor(rider, lead.user, dt);
    if (gap < Infinity) vT = Math.min(vT, followSpeed(this.meters(gap) - GAP_M, speedAlong(lead.user, me.dir), BRAKE));
    let stopAt = Infinity, why = null;
    const hold = (mm, reason) => {
      vT = Math.min(vT, Math.sqrt(2 * BRAKE * Math.max(0, this.meters(mm))));
      if (mm < stopAt) why = reason;
      stopAt = Math.min(stopAt, Math.max(0, mm));
    };
    // junctions: lights (rule-breakers now and then ride through red), Stop, give way
    const now = this.world.time;
    const j = junctionAhead(rider.junctions, rider.s);
    if (j && sf.where !== "sidewalk" && sf.where !== "sidewalk-allowed") {
      const line = j.s - j.r - this.mm(0.5) - rider.s, dStop = this.meters(line);
      const light = lightAt(j, now), prio = approachPrio(j, now);
      if (dStop < -1) {
        rider.waited = 0;
        rider.stopped = null;
      } else if (light !== "green" && !(light === "amber" && dStop < (rider.v * rider.v) / (2 * BRAKE))) {
        // decided once per light: rule-breakers ride through every other red light
        if (!rider.passed.has(j.key)) {
          rider.passed.add(j.key);
          rider.redRun = !rider.compliant && this.rng.chance(0.5);
        }
        if (!rider.redRun) hold(line, "light");
      } else if (j.rule?.stop && rider.stopped !== j.key) {
        hold(line, "stop");
        if (rider.v < 0.2 && dStop < 1.5) rider.stopped = j.key;
      } else if (dStop < (rider.v * rider.v) / (2 * BRAKE) + 2 && rider.waited < junctionPatience(prio) && mustYield(rider, j, j.s - rider.s, users, prio)) {
        hold(line, "yield");
        if (rider.v < 0.3) rider.waited += dt;
      }
    }
    for (const x of rider.crossings || []) {
      const e = x.s - x.half - this.mm(0.5) - rider.s;
      if (e < -this.mm(0.3) || e > look + this.mm(6)) continue;
      if (x.kind === "zebra" ? sf.where === "road" && x.obj.busy() : x.obj.closed(now)) hold(e, x.kind === "zebra" ? "zebra" : "rail");
    }
    // people crossing the street ahead: stop before them
    if (sf.where === "road" || sf.where === "lane") {
      const person = this.world.walking.onRoad.length ? peopleAhead(this.world, me.front, me.dir, look, this.mm(0.9), { points: L.points, lengths: L.lengths, length: L.length, s: rider.s }) : Infinity;
      if (person < Infinity) hold(person - this.mm(1.2), "people");
    }
    // people on foot in the way on a sidewalk or a shared path: walking pace behind them, and anger
    if (sf.where !== "road" && sf.edge && people.length) this._meetPeople(rider, me, sf, people, () => (vT = Math.min(vT, BEHIND_PEOPLE_KMH / 3.6)));
    /** Why the rider is held now ("light", "stop", "yield", "zebra", "rail", "people"), or null. */
    rider.hold = stopAt < this.mm(1.5) ? why : null;
    /** How long it has stood for people crossing (s): after a while those who come to the kerb let it go first (core/walking.js). */
    rider.yielded = rider.hold === "people" || rider.hold === "zebra" ? (rider.yielded || 0) + dt : 0;
    rider.v = vT > rider.v ? Math.min(vT, rider.v + ACCEL * dt) : Math.max(vT, rider.v - 2 * BRAKE * dt, 0);
    let move = Math.min(this.mm(rider.v * dt), stopAt);
    if (gap < Infinity && move > gap - this.mm(0.2)) {
      move = Math.max(0, gap - this.mm(0.2));
      rider.v = Math.min(rider.v, this.meters(move) / Math.max(dt, 1e-6));
    }
    rider.s = Math.min(L.length, rider.s + move);
    if (rider.s < L.length - this.mm(0.3)) return false;
    // one of the town's own people: the bike is locked near the door, they walk on (`ride`)
    if (rider.onArrive) {
      const spot = this.world.parking?.lockBike(rider, rider.goal.pos, this.mm(OWN_REACH_M)) ?? null;
      const then = rider.onArrive;
      rider.onArrive = null;
      then({ pos: spot?.pos ?? (rider._pose || this._pose(rider)).front, spot, rider });
      return true;
    }
    // arrived: lock the bike near the building for a while, or leave the layout
    if (rider.goal) {
      const spot = this.world.parking?.lockBike(rider, rider.goal.pos, this.mm(60));
      if (spot) {
        const stay = rider.child ? this.rng.uniform(30, 120) : this.rng.uniform(20, 240);
        this.locked.push({ rider, spot, until: this._now() + stay });
      }
    }
    return true;
  }

  /** The road user a rider follows: any on its line; of the riders only those on its own side, once it is there. */
  _leader(rider, me, users, look) {
    const side = rider.side ? 1 : 0, there = Math.abs((rider.lat || 0) - side * this.mm(ABREAST.beside_m)) < this.mm(ABREAST.line_m);
    return leaderAhead(rider, me.front, me.dir, users, look, this.mm(0.9), there ? this._sides?.[1 - side] : null);
  }

  /**
   * Riders beside each other ({@link ABREAST}): on the road or a bike lane a rider behind a slower
   * or standing rider pulls out to the left where there is room and no car comes from behind, and
   * goes back to the curb side when that is free ahead (not at a stand: they wait two abreast).
   * Moves the rider across towards its side; true when it changed sides (its leader is another now).
   */
  _besides(rider, me, sf, lead, vT) {
    const A = ABREAST, mm = (m) => this.mm(m), side = rider.side ? 1 : 0;
    const onLane = sf.where === "road" || sf.where === "lane";
    let to = side;
    // how far ahead (front to front, mm) the nearest rider of a side is within [-behind, ahead]; null: nobody
    const taken = (which, behind, ahead) => {
      let best = null;
      for (const o of this._sides[which]) {
        if (o === rider || !o._pose) continue;
        const dx = o._pose.front[0] - me.front[0], dy = o._pose.front[1] - me.front[1];
        if (Math.abs(dx) > ahead + behind || Math.abs(dy) > ahead + behind) continue;
        const along = dx * me.dir[0] + dy * me.dir[1];
        if (along < -behind || along > ahead || Math.abs(dx * me.dir[1] - dy * me.dir[0]) > mm(1.6)) continue;
        if (o._pose.dir[0] * me.dir[0] + o._pose.dir[1] * me.dir[1] < 0.5) continue;
        if (best == null || Math.abs(along) < Math.abs(best)) best = along;
      }
      return best;
    };
    if (side === 0) {
      const ahead = lead.user?.vehicle;
      if (onLane && ahead && this._sides[0].has(ahead) && this.meters(lead.gap) < A.near_m && ahead.v < Math.min(vT, rider.vmax) - A.slower_mps
        && taken(1, mm(A.behind_m), lead.gap + mm(RIDERS[ahead.kind].length_m + A.ahead_m)) == null && !this._carBehind(rider, me)) to = 1;
    } else if (!onLane || rider.v > 0.5) {
      if (taken(0, mm(A.behind_m), mm(onLane ? A.back_m : A.ahead_m)) == null) to = 0;
    }
    const target = to * mm(A.beside_m), step = mm(A.shift_mps) * (this._dt || 0.1);
    if (to !== side) {
      this._sides[side].delete(rider);
      this._sides[to].add(rider);
      rider.side = to;
    }
    const lat = rider.lat || 0;
    rider.lat = Math.abs(target - lat) <= step ? target : lat + Math.sign(target - lat) * step;
    return to !== side;
  }

  /** Does a car, a bus or a tram come from behind on the left, where a rider would pull out? */
  _carBehind(rider, me) {
    const A = ABREAST, back = this.mm(A.car_behind_m);
    for (const u of this._others || []) {
      const dx = u.front[0] - me.front[0], dy = u.front[1] - me.front[1];
      if (Math.abs(dx) > back || Math.abs(dy) > back) continue;
      const along = dx * me.dir[0] + dy * me.dir[1], left = -dx * me.dir[1] + dy * me.dir[0];
      if (along < -back || along > this.mm(1) || left < -this.mm(0.5) || left > this.mm(A.car_side_m)) continue;
      if (u.dir[0] * me.dir[0] + u.dir[1] * me.dir[1] > 0.5) return true;
    }
    return false;
  }

  /**
   * Riders meeting people on foot on a sidewalk, a shared path or next to a narrow bike path: the
   * rider slows down behind them; once per person, by the street's `conflict` (and always where the
   * rider should not be on the sidewalk), both get angry and the street counts it.
   */
  _meetPeople(rider, me, sf, people, slow) {
    const e = sf.edge, tol = this.mm(NEAR_M + 1.5 * (e.conflict || 0)), ahead = this.mm(4), behind = -this.mm(0.5);
    // (the vector sums of sub2 and dot2 written out: no array for each person)
    const fx = me.front[0], fy = me.front[1], ux = me.dir[0], uy = me.dir[1];
    for (const p of people) {
      const dx = p.pos[0] - fx, dy = p.pos[1] - fy, along = dx * ux + dy * uy;
      if (along < behind || along > ahead) continue;
      if (Math.abs(dx * uy - dy * ux) > tol) continue;
      slow();
      const key = p.agent?.id ?? `${Math.round(p.pos[0])},${Math.round(p.pos[1])}`;
      if (rider.met.has(key)) continue;
      rider.met.add(key);
      const chance = sf.where === "sidewalk" ? 0.9 : sf.where === "sidewalk-allowed" ? 0.4 : Math.max(0.1, e.conflict || 0);
      if (!this.rng.chance(chance)) continue;
      rider.mood = Math.max(0, rider.mood - 0.25);
      p.sim?.annoy?.(p.agent, 0.25);
      this.conflicts.push({ at: this._now(), road: e.road, pos: p.pos.slice(), t: this.world.time, illegal: sf.where === "sidewalk" });
    }
  }

  /* ---------------------------------------------------------------- cards */

  /** The riders as pickables (core/pick.js). */
  pickables() {
    if (!this.enabled) return [];
    return this.riders.map((r) => {
      const { front, rear } = r._pose || this._pose(r);
      return { key: `${r.kind}:${r.id}`, kind: r.kind, label: RIDERS[r.kind].label, outline: rectBetween(rear, front, this.mm(1)), z0: 0, z1: this.mm(1.9), owner: this, ref: r };
    });
  }

  /** The card of a rider: who, where it rides (and whether it may), its speed and mood. */
  card(hit) {
    const r = hit.ref, sf = this._surface(r), kmh = Math.round(r.v * 3.6);
    const where = { lane: sf.edge?.bikeWay === "shared" ? "on the shared path" : sf.edge?.bikeWay === "zone" ? "in the pedestrian zone (allowed, at walking pace)" : sf.edge?.kind === "road" ? "on the bike lane or path" : "on the path", road: "on the road", "sidewalk-allowed": "on the sidewalk (allowed by a sign)", sidewalk: r.child ? "on the sidewalk (a child may)" : "on the sidewalk (not allowed)" }[sf.where] || sf.where;
    const rows = [["Rider", r.person.name], ["Riding", where], ["Speed", `${kmh} km/h`], ["Keeps the rules", r.compliant ? "yes" : "no"], ["Mood", `${Math.round(r.mood * 100)} %`]];
    if (r.child) rows.push(["Age", "a child under 10"]);
    if (sf.edge?.obstruct && sf.where !== "sidewalk" && sf.where !== "sidewalk-allowed") rows.push(["Cars behind", "cannot pass it at 1.5 m: they wait"]);
    if (r.goal) rows.push(["To", r.goal.name]);
    return { title: RIDERS[r.kind].label, subtitle: "Bikes and e-scooters", status: kmh >= 2 ? `Riding at ${kmh} km/h` : "Waiting", tone: r.mood < 0.4 ? "bad" : r.mood < 0.65 ? "warn" : "ok", rows };
  }

  /** On a street's card: riders and people on foot in each other's way in the last hour; whether bikes hold up cars. */
  describeObject(o, card) {
    if (o.type !== "road") return;
    const n = this.conflicts.filter((c) => c.road === o.id).length;
    if (n) card.rows.push(["Riders and people on foot", `${n} ${n === 1 ? "conflict" : "conflicts"} in the last hour`]);
    const locked = this.locked.filter((l) => l.spot.key?.startsWith(`${o.id}:`)).length;
    if (locked) card.rows.push(["Bikes at the lamps", locked]);
  }

  /* ---------------------------------------------------------------- drawing */

  draw(view) {
    if (!this.enabled) return;
    const m = (x) => view.m(x);
    for (const r of this.riders) {
      const { front, rear } = r._pose || this._pose(r);
      if (!view.inImage(front[0], front[1], 0, 40)) continue;
      // the bike or e-scooter with its rider, pedalling (a turn of the cranks every 4.5 m)
      const colour = this.world.settings.peopleColour === "mood" ? moodColor(r.mood) : r.colour;
      drawBike(view, rear, front, { kind: r.kind, colour: bikeColour(r), scale: r.child ? 0.78 : 1, rider: { colour, phase: (this.meters(r.s) / 4.5) * 2 * Math.PI } });
    }
    // a short "!" where riders and people on foot just got in each other's way
    for (const c of this.conflicts) {
      if (this.world.time - c.t > 4 || !view.inImage(c.pos[0], c.pos[1], 0, 40)) continue;
      view.label([c.pos[0], c.pos[1], m(2.4)], "!", { size: 12, background: c.illegal ? OVERLAY.dangerLabel : OVERLAY.label, order: 3 });
    }
  }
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
