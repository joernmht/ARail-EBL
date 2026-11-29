/**
 * Software inside the world: the railway's IT landscape as simulated systems, the slots where a
 * system's logic can be exchanged, the programs for the route-setting slot, and the test bed that
 * runs a program against the simulated railway, and the field of a station for a program with a
 * screen of its own. It needs no world and no DOM.
 * @module arail/software
 */
export { CONDITIONS, Landscape, SLOW_FACTOR, SoftwareSystem, TRAIL, validateLandscape } from "./landscape.js";
export { COMMANDS_MAX, SLOTS, SLOT_FORMAT, Slot, checkReply, fillersOf, makeFiller, registerFiller } from "./slots.js";
export { DEFAULT_K, PROGRAMS, RESEND_S, candidates, firstComeProgram, heads, obstacleOf, safe, timetableProgram } from "./route-setting.js";
export { CYCLE_S, FAULTS, NEUSTADT_INTERFACES, NEUSTADT_SYSTEMS, neustadtLandscape } from "./neustadt.js";
export { METRICS, compare, report, trial } from "./testbed.js";
export { FieldLink, RETRY_MS } from "./field-link.js";
export { ADDRESSES, FIELD_FORMAT, FieldStation, STATES, dccex, fieldPlan, planTable } from "./field.js";
