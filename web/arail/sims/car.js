/**
 * The car of the road traffic (sims/traffic.js): what kind of vehicle it is, apart from how the
 * traffic moves it. Other simulations drive vehicles of their own through the traffic as subclasses
 * (`TrafficSimulation.send`), e.g. the maintenance van (infra/van.js).
 * @module arail/sims/car
 */
import { grey, shade } from "../core/colors.js";
import { boxFaces } from "../core/transit.js";

/** Labels of the purposes of a trip for the cards. */
export const PURPOSE_WORDS = { work: "to work", shopping: "to the shops", visit: "a visit", home: "home", through: "through the town", service: "on duty" };

/**
 * A car of the road traffic. What the simulation moves is in its fields (its route and driving line
 * `path`, where its front is on it `s`, its speed `v`, its people, its goal: see
 * `TrafficSimulation._car`); the class says what kind of vehicle it is: its size, how it is drawn
 * and what its card shows. A subclass is another vehicle that drives by the same rules (its lane,
 * its distance, lights, giving way, level crossings), e.g. a maintenance van (infra/van.js).
 */
export class Car {
  static label = "Car";
  /** Its length, width and height (m). */
  static length_m = 4.4;
  static width_m = 1.8;
  static height_m = 1.45;

  /** @param {object} [fields] what the simulation keeps for it */
  constructor(fields = {}) {
    Object.assign(this, fields);
  }

  get length_m() {
    return this.constructor.length_m;
  }

  get width_m() {
    return this.constructor.width_m;
  }

  get height_m() {
    return this.constructor.height_m;
  }

  /** Draw it between its rear and its front (layout mm; `pose.dir` the way it faces). */
  draw(view, { front, rear, dir }) {
    const m = (x) => view.m(x);
    const small = view.pxPerMM(front[0], front[1], 0) * m(this.length_m) < 7;
    const body = this.colour;
    const ref = [(front[0] + rear[0]) / 2, (front[1] + rear[1]) / 2, m(0.7)];
    if (small) {
      view.faces(boxFaces(rear, front, m(this.width_m), m(0.2), m(this.height_m), { side: body, top: shade(body, 0.92) }), ref);
      return;
    }
    const glass = grey(0.18);
    const faces = boxFaces(rear, front, m(this.width_m), m(0.25), m(0.95), { side: body, top: body, end: shade(body, 0.9) });
    const c0 = [rear[0] + dir[0] * m(0.9), rear[1] + dir[1] * m(0.9)], c1 = [front[0] - dir[0] * m(1.4), front[1] - dir[1] * m(1.4)];
    faces.push(...boxFaces(c0, c1, m(this.width_m - 0.2), m(0.95), m(this.height_m), { side: glass, top: shade(body, 0.95), end: glass }));
    view.faces(faces, ref);
  }

  /** What it is doing now, in words (for its card). */
  status() {
    const kmh = Math.round(this.v * 3.6);
    return this.passing ? (this.passing.slow ? "Passing a bus at its stop" : "Overtaking a bike") : kmh >= 2 ? `Driving at ${kmh} km/h` : this.behind > 0 ? "Behind a bike" : this.waited > 0 ? "Waiting at a junction" : "Standing";
  }

  /** Its card: who drives it where, with whom, on which route, where it will park; driving or waiting, its speed. */
  card(traffic) {
    const car = this, kmh = Math.round(car.v * 3.6);
    const rows = [["Speed", `${kmh} km/h`]];
    if (car.driver?.name) rows.push(["Driver", car.owner ? `${car.driver.name} (lives in the town)` : car.driver.name]);
    const n = car.passengers?.length ?? 0;
    rows.push(["Riding along", n ? car.passengers.map((p) => p.name).join(", ") : "nobody"]);
    const load = traffic._loadTime(car);
    if (load > 0) rows.push(["At the car", `${Math.round(load)} s to load and unload`]);
    rows.push(["Trip", PURPOSE_WORDS[car.purpose] ?? car.purpose]);
    if (car.destName) rows.push(["To", car.destName]);
    const plan = car.plan;
    if (plan) {
      rows.push(["Planned route", `${plan.km.toFixed(1)} km, about ${Math.max(1, Math.round(plan.minutes))} min`]);
      if (plan.facility) rows.push(["Parks at", `${plan.facility.label}, ${Math.round(plan.walkM)} m to walk`], ["Parking costs", plan.free ? plan.why || "free" : `${plan.fee.toFixed(2)} € (${plan.why})`]);
    }
    const sections = plan?.options?.length > 1 ? [{ title: "Parking on the map", lines: plan.options.map((o) => `${o.label}: ${Math.round(o.minutes * 10) / 10} min, ${Math.round(o.walkM)} m on foot, ${o.fee ? `${o.fee.toFixed(2)} €` : "free"}${o.full ? ", full" : ""}`) }] : [];
    return {
      title: "Car",
      subtitle: "Road traffic",
      status: car.status(),
      rows,
      sections,
      text: "Cars come in where streets end at the edge of the layout, drive through the town or to a building, park and leave again.",
    };
  }
}
