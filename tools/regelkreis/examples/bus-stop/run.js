// Runs the bus stop of sim.js for a day and prints what happened: the example's code is real code.
//   node examples/bus-stop/run.js [seed]
import { BusStop } from "./sim.js";

const stop = new BusStop({ seed: Number(process.argv[2] || 1) });
for (let i = 0; i < 6 * 3600; i++) stop.step(1);
const moods = stop.people.map((p) => p.mood);
console.log(stop.log.join("\n"));
console.log(`after 6 h: ${stop.people.length} waiting, mean mood ${(moods.reduce((a, b) => a + b, 0) / Math.max(1, moods.length)).toFixed(2)}, the operator expects a wait of ${Math.round(stop.expected)} s, the council's patience is ${Math.round(stop.patience)}`);
