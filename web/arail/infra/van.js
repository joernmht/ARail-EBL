/**
 * The maintenance van: a car of the road traffic (sims/car.js, sims/traffic.js) with the look of a van, its crew
 * and the place it is sent to. In the traffic it drives like every car (its lane, its distance, the
 * lights, giving way, zebra and level crossings); the simulation that sends it (the maintenance
 * story, the infrastructure simulation) says where to and hears when it is there
 * (`TrafficSimulation.send`). At its goal it leaves the lane and stands at the kerb (`way.park`).
 *
 * Where no traffic runs on the layout, the same way (`vanWay`) is driven by the clock of the
 * simulation that owns the van: on its lane, but through whatever is there.
 * @module arail/infra/van
 */
import { CD, grey, shade } from "../core/colors.js";
import { polylineAt } from "../core/math.js";
import { boxFaces } from "../core/transit.js";
import { Car } from "../sims/car.js";

/** The van: its size (m), its colours (white, the roof of an emergency van orange), and how far beside its lane it parks (m). */
/** World steps a van waits for room to pull out into the road traffic before it is put (or the story's step goes on) where it is going. */
export const VAN_TRIES = 600;

export const VAN = { length_m: 5.5, width_m: 2, height_m: 2.4, body: "#f2f2ef", top: CD.orange, park_m: 2.2 };

/** A maintenance van (5.5 m) at a layout point (its middle), heading `dir`. */
export function drawVan(view, at, dir, emergency = false) {
  if (!view.inImage(at[0], at[1], 0, 60)) return;
  const m = (x) => view.m(x), half = VAN.length_m / 2;
  const l = Math.hypot(dir[0], dir[1]) || 1, u = [dir[0] / l, dir[1] / l];
  const rear = [at[0] - u[0] * m(half), at[1] - u[1] * m(half)], front = [at[0] + u[0] * m(half), at[1] + u[1] * m(half)];
  const faces = boxFaces(rear, front, m(VAN.width_m), m(0.3), m(VAN.height_m), { side: VAN.body, top: emergency ? VAN.top : grey(0.85), end: shade(VAN.body, 0.9) });
  view.faces(faces, [at[0], at[1], m(1.2)]);
  if (emergency) view.glow([at[0], at[1], m(2.5)], m(0.6), VAN.top, 0.9);
}

/**
 * A maintenance van in the road traffic. Its fields besides a car's: `emergency` (the emergency
 * team: an orange roof and light), `crew` (what its people are, e.g. "Emergency team · signalling")
 * and `job` (what it is out for, in words).
 */
export class MaintenanceVan extends Car {
  static label = "Maintenance van";
  static length_m = VAN.length_m;
  static width_m = VAN.width_m;
  static height_m = VAN.height_m;

  draw(view, { front, rear, dir }) {
    // (a van that has just pulled out is shorter between its ends than it is long: drawn around its front)
    const half = view.m(VAN.length_m / 2);
    drawVan(view, [front[0] - dir[0] * half, front[1] - dir[1] * half], dir, !!this.emergency);
  }

  card() {
    const kmh = Math.round(this.v * 3.6), rows = [["Speed", `${kmh} km/h`]];
    if (this.driver?.name) rows.push(["Driver", this.driver.name]);
    if (this.passengers?.length) rows.push(["Riding along", this.passengers.map((p) => p.name).join(", ")]);
    if (this.destName) rows.push(["To", this.destName]);
    if (this.job) rows.push(["Job", this.job]);
    const held = { light: "Waiting at a red light", stop: "At a stop sign", yield: "Giving way", room: "Waiting for room behind the junction", zebra: "Waiting at a zebra crossing", rail: "Waiting at the level crossing", people: "Waiting for people on the street" }[this.hold];
    return {
      title: this.constructor.label,
      subtitle: this.crew || "Maintenance staff",
      status: (kmh < 2 && held) || this.status(),
      tone: this.emergency ? "warn" : "",
      rows,
      text: "A maintenance van drives through the traffic like every car: it keeps its lane and its distance, and waits at lights, junctions and level crossings.",
    };
  }
}

/**
 * A van's way over the streets from one place to another and back: the lane it drives out on
 * (`out`) and the one it comes back on (`back`; driving lines of the network: `{points, lengths,
 * length, speeds}`), the street nodes at both ends (`from`, `to`), and where it stands at the far
 * end, beside its lane at the kerb (`park`: `{point, dir}`, its middle and the way it faces).
 * Null where there are no streets for it.
 * @param {object} net the network of the streets (core/network.js)
 * @param {number[]} from layout mm
 * @param {number[] | object} to layout mm, or a node of the network
 */
export function vanWay(net, from, to) {
  const a = net?.nearestNode(from, { mode: "car" }), b = Array.isArray(to) ? net?.nearestNode(to, { mode: "car" }) : to;
  if (!a || !b || a === b) return null;
  const there = net.route(a, b, { mode: "car" }), home = net.route(b, a, { mode: "car" });
  if (!(there?.points?.length >= 2) || !(home?.points?.length >= 2)) return null;
  const out = net.drivingLine(there), back = net.drivingLine(home);
  return { out, back, from: a, to: b, park: parkedAt(out, net.mm(1)) };
}

/** Where a van stands that has driven a lane to its end: beside the lane, on the right (`{point, dir}`; `m`: layout mm per metre). */
export function parkedAt(line, m) {
  const end = polylineAt(line.points, line.length, line.lengths), d = end.dir;
  const back = (VAN.length_m / 2) * m, side = VAN.park_m * m;
  return { point: [end.point[0] - d[0] * back + d[1] * side, end.point[1] - d[1] * back - d[0] * side], dir: d };
}

/** Where a vehicle of the traffic is (`{point, dir}`: its middle and the way it faces), for the camera and for pointing at it. */
export function poseOf(car) {
  const p = car._pose;
  if (!p) return null;
  return { point: [(p.front[0] + p.rear[0]) / 2, (p.front[1] + p.rear[1]) / 2], dir: p.dir };
}
