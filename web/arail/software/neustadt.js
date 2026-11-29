/**
 * The software of Bf Neustadt's signal box and what it talks to: a small IT landscape for teaching
 * (landscape.js). Six systems, each with one job; what a train does reaches the platform display
 * only through them. The names are generic terms, no vendor's products.
 *
 * The chain that sets a route: the interlocking reports which sections are occupied; the train
 * describer steps the train numbers along with them; the timetable system releases a request for
 * each train some time before it is expected; the route setting asks the interlocking for a route;
 * the interlocking checks it and sets it, or refuses.
 * @module arail/software/neustadt
 */

/** How often the systems talk to each other (s): the cycle of the landscape. */
export const CYCLE_S = 2;

/** The systems of Bf Neustadt. `runs_at`: a place of the station ("signal-box", "station") or beyond it ("operations-centre", "data-centre"). */
export const NEUSTADT_SYSTEMS = [
  {
    id: "interlocking", name: "Interlocking", name_de: "Stellwerk (ESTW)", owner: "infrastructure-manager", vital: true, runs_at: "signal-box", version: "4.2",
    purpose: "Sets and locks routes, moves the points, clears the signals, and refuses whatever is not safe.",
    data: ["routes", "points", "signals", "track vacancy"], users: ["signaller-electronic"],
  },
  {
    id: "describer", name: "Train describer", name_de: "Zugnummernmeldeanlage", owner: "infrastructure-manager", runs_at: "signal-box", version: "2.7",
    purpose: "Knows which train is in which section: it steps each train number on as the sections report occupied.",
    data: ["train numbers by section"], users: ["signaller-electronic", "train-dispatcher"],
  },
  {
    id: "timetable", name: "Timetable system", name_de: "Fahrplansystem", owner: "infrastructure-manager", runs_at: "data-centre", version: "11.0",
    purpose: "Holds the day's timetable with its tracks and times, and releases a route request for each train before it is expected.",
    data: ["the day's timetable", "forecasts", "route requests"], users: ["timetable-planner", "train-dispatcher"],
  },
  {
    id: "route-setting", name: "Route setting", name_de: "Zuglenkung", owner: "infrastructure-manager", runs_at: "signal-box", version: "trial", slot: "route-setting",
    purpose: "Asks the interlocking for the routes of the trains: which route, for which train, when.",
    data: ["requests waiting", "routes asked for"], users: ["signaller-electronic"],
  },
  {
    id: "dispatching", name: "Dispatching system", name_de: "Dispositionssystem", owner: "infrastructure-manager", runs_at: "operations-centre", version: "6.3",
    purpose: "Shows the dispatcher where the trains are and how late, and passes the forecast on.",
    data: ["train positions", "delays", "forecasts"], users: ["train-dispatcher", "network-controller"],
  },
  {
    id: "passenger-information", name: "Passenger information", name_de: "Reisendeninformation", owner: "passenger-undertaking", runs_at: "station", version: "3.1",
    purpose: "Tells the passengers on the displays and in the app when their train comes and where.",
    data: ["departure times", "platforms"], users: ["passenger-information-dispatcher", "platform-dispatcher", "commuter"],
  },
];

/** The interfaces between them: what flows, and how long it is on its way. */
export const NEUSTADT_INTERFACES = [
  { id: "vacancy", from: "interlocking", to: "describer", carries: "occupancy", mode: "state", latency_s: 0.5 },
  { id: "numbers-panel", from: "describer", to: "interlocking", carries: "train-numbers", mode: "state", latency_s: 0.5 },
  { id: "numbers", from: "describer", to: "route-setting", carries: "train-numbers", mode: "state", latency_s: 1 },
  { id: "numbers-timetable", from: "describer", to: "timetable", carries: "train-numbers", mode: "state", latency_s: 1.5 },
  { id: "numbers-dispatching", from: "describer", to: "dispatching", carries: "train-numbers", mode: "state", latency_s: 2 },
  { id: "requests", from: "timetable", to: "route-setting", carries: "requests", mode: "state", latency_s: 1 },
  { id: "commands", from: "route-setting", to: "interlocking", carries: "route-command", mode: "event", latency_s: 1, jitter_s: 0.5 },
  { id: "route-state", from: "interlocking", to: "route-setting", carries: "route-state", mode: "state", latency_s: 0.5 },
  { id: "forecast", from: "dispatching", to: "passenger-information", carries: "forecast", mode: "state", latency_s: 4 },
];

/** The landscape of Bf Neustadt, as `new Landscape(...)` takes it. */
export const neustadtLandscape = (seed = 1) => ({ systems: NEUSTADT_SYSTEMS, interfaces: NEUSTADT_INTERFACES, seed });

/**
 * The faults a morning can bring (issue #299), by kind: the system, what happens to it, how long a
 * restart takes (s, drawn by the seed between the two), and what it looks like from the desk.
 * None of them ends by itself: somebody must see it.
 */
export const FAULTS = {
  "numbers-stale": {
    system: "describer", condition: "stale", restart_s: [60, 150], weight: 4,
    looks: "The train numbers on the panel stop stepping on: sections go red without a number, and a number stands where no train is.",
  },
  "program-slow": {
    system: "route-setting", condition: "slow", factor: 70, restart_s: [45, 120], weight: 3,
    looks: "The program answers late: routes come half a minute after the train needs them, and commands pile up.",
  },
  "program-down": {
    system: "route-setting", condition: "down", restart_s: [45, 120], weight: 3,
    looks: "The program is silent: no route is asked for any more.",
  },
};
