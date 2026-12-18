/**
 * ARail: augmented-reality framework for model railway laboratories.
 *
 * Public API. Typical use (see web/app/app.js for the complete app):
 *
 *   import * as ARail from "../arail/index.js";
 *   const world = ARail.createWorld(layoutJson);
 *   const detector = new ARail.MarkerDetector({ dictionary: "ARUCO" });
 *   const camera = new ARail.Camera(width, height);
 *   const tracker = new ARail.PlaneTracker(world.map);
 *   // per frame:
 *   const state = tracker.update(detector.detect(imageData), timeSeconds, camera);
 *   world.step(dtSeconds);
 *   if (state.H) world.draw(new ARail.View({ ctx, camera, H: state.H, scale: world.scale }));
 *
 * Extend it with plugins: see docs/extending.md.
 * @module arail
 */
import { Registry } from "./core/registry.js";
import { World } from "./core/world.js";
import { BUILTIN_DISRUPTIONS } from "./core/disruptions.js";
import { STORY_DISRUPTIONS } from "./core/story.js";
import { BUS, TRAIN, TRAM } from "./core/vehicles.js";
import { registerObjects } from "./objects/index.js";
import { registerSimulations } from "./sims/index.js";
import { registerTerminal } from "./terminal/index.js";
import { registerHump } from "./hump/index.js";
import { registerOperations } from "./ops/index.js";
import { registerInfrastructure } from "./infra/index.js";
import { registerJourneys } from "./journeys/index.js";
import { registerRail } from "./rail/index.js";
import { EN as TEXTS_EN } from "./i18n/en.js";
import { DE as TEXTS_DE } from "./i18n/de.js";

export const VERSION = "0.1.0";

export * from "./core/math.js";
export * from "./core/geometry.js";
export { Camera, parseCalibration, CALIBRATION_FORMAT } from "./core/camera.js";
export { MarkerDetector, DICTIONARIES, markerBits, refineCorners } from "./core/detector.js";
export { MarkerMap, PlaneTracker } from "./core/tracker.js";
export { EventBus } from "./core/events.js";
export { Registry } from "./core/registry.js";
export { World, LAB_CATEGORIES, inLab, offModules } from "./core/world.js";
export { View, LAYER, LABEL_SHARE, prismFaces, rectFootprint } from "./core/view.js";
export { SimpleView, drawFlat, simpleStyle, convexHull, SIMPLE_STYLES, CATEGORY_STYLES as SIMPLE_CATEGORY_STYLES } from "./core/simple.js";
export { FlyCamera, FLYCAM_DEFAULTS, PITCH_MIN, PITCH_MAX, gridLines, snapToGrid } from "./core/flycam.js";
export { Elevation, streetGradient } from "./core/elevation.js";
export { TRAM_CURVES, roundCorners } from "./core/curves.js";
export { LayoutObject, UnknownObject } from "./core/object.js";
export { PICK_TOLERANCE, cardOf, findPickable, groundPoint, movingPickables, objectPickable, pickAt, pickObject, planePoint, projectedHull, surfacePoint } from "./core/pick.js";
export { Simulation } from "./core/simulation.js";
export { STATE_BINS, clampScore, overallState, searchKinds, searchStates, stateGroups, summarizeStates } from "./core/states.js";
export { StopArea } from "./core/stops.js";
export { STOP_SIGNAL, StopSignals } from "./core/stop-signals.js";
export { ServiceManager, Vehicle } from "./core/services.js";
export { RoadNetwork, dockPose, driveS, hiddenAt, joinPaths, PLACE_MAX_M, straightWalk } from "./core/network.js";
export { accessProblems, applyFix, carGroups, insideLayout, layoutBounds, nearestStreet, nameOf } from "./core/access.js";
export {
  Transit, LineBus, RoadUsers, LINE_TYPES, linesServing, boxFaces, gapAhead, leaderAhead, mustYield, lightAt, approachPrio, junctionPatience, ringName, turningNumber,
  singleTrack, reversals, waitFor, squeezing, entering, roomAfter, blockerAfter, movesConflict, followSpeed, speedAlong, GRIDLOCK_S, JUNCTION_WAIT_S, FOLLOW_TAU_S,
} from "./core/transit.js";
export {
  MODES, MODE_KEYS, MODE_TABLE, DEFAULT_TASTE, EXPOSURE, LEARNING, DAY_KINDS, CAR_SHARE_MIN, CALM, Experience, TripMemory, carShare, chooseMode, choiceShares, experienceProblems,
  exposure, modeProblems, modeSettings, moodCost, perceived, personFactors, typicalParts, typicalShares,
} from "./core/modes.js";
export { Walking, WALKING, NEAR_MISS_BRAKE, peopleAhead } from "./core/walking.js";
export { ParkingSpaces, PARKED_CAR } from "./core/parking.js";
export { DisruptionManager, BUILTIN_DISRUPTIONS, affectedAreas, drawnAreas, dockOf } from "./core/disruptions.js";
export { ScenarioPlayer } from "./core/scenarios.js";
export { Story, storyOf, STORY_PAUSE_S, STORY_DISRUPTIONS } from "./core/story.js";
export { introScenes, sceneSeconds, boundsOf, SCENE_SECONDS } from "./core/intro.js";
export {
  Clock, DEFAULT_CLOCK, PROFILES, WEEKEND_PROFILES, SUN, MONTHS, MONTH_NAMES, DAYS, DAY_NAMES, YEAR_DAYS, DEFAULT_YEAR, parseTime, formatTime, parseDate, parseDay, dayOfYear, dayOfWeek, commonDay, dateFits, dateProblem,
  isLeapYear, yearDays, formatDate, monthDay, seasonOf, summerTime, sunTimes, profileAt, daylightAt, DAY_MINUTES,
} from "./core/clock.js";
export {
  Weather, WEATHER_MODES, WEATHER_PRESETS, WEATHER_EFFECTS, CLIMATE, MILD, SKY_WORDS, SNOW_COVER_CM, typicalAir, leafState, normalizeWeather, weatherProblems,
  leafTone, drawWeather, PRECIPITATION_LAYERS, layerParticles, lightningAt,
} from "./core/weather.js";
export { TrainRegistry, parseFeedMessage, FEED_PROTOCOL } from "./core/trains.js";
export { composeLayout, decomposeLayout, normalizeLayers, layersOn, withLayers, toggleLayer, layerChoice, withNewLayers, renameLayers, renameLayoutLayers, renameModuleHome, renamedLayer, renamedScenario, RENAMED_LAYERS, RENAMED_SCENARIOS, layersKnown, switchOnLayers, layoutPlugins, layerProblems } from "./core/layers.js";
export { LAYOUT_FORMAT, DEFAULT_SERVICES, DEFAULT_GRID, normalizeLayout, normalizeGrid, validateLayout, isLayout, orthoOf, extendBelowOf, EXTEND_BELOW_MAX, markerIds, DEFAULT_ROLLING, normalizeRollingMarkers } from "./core/layout.js";
export { resolvePoint, resolvePoints, resolveSegment, translatePoint, pointRelativeTo, markersUsed } from "./core/anchors.js";
export { moodColor, shade, mix, rgba, parseColor, parseRgba, grey, PALETTE, CD, CD_LIGHT, OVERLAY, FONT } from "./core/colors.js";
export { TRAIN, BUS, TRAM, BIKE_COLOURS, bikeColour, drawBike } from "./core/vehicles.js";
export { LANGUAGES, Person, Population, pickHome, residentialBuildings } from "./core/people.js";
export {
  AGES, AIDS, LUGGAGE, MOBILITY_PARAMS, MOBILITY_KEYS, PEOPLE, DEFAULT_MOBILITY, GROUPS as MOBILITY_GROUPS, MIN_MPS, MAX_MPS,
  mobilitySettings, mobilityOf, peopleProblems, drawProfile, normalizeProfile, aidShares, luggageShares, speedFactor, walkingSpeed, isLevel, boardingTime,
  spaceOf, carLegTime, canDrive, profileWords, drivingWords, profileGroups,
} from "./core/mobility.js";
// the object types and simulations of the layout, one area each (objects/index.js, sims/index.js); a name
// they share with the core would be dropped silently, tests/js/world.test.js checks that none is
export * from "./objects/index.js";
export * from "./sims/index.js";
// container terminal (named exports only: no `export *`, so no name can collide with the core's)
export {
  TERMINAL_EVENTS, TERMINAL_REQUESTS, PHASE_LABELS,
  CONTAINER_SIZES, CONTAINER_WIDTH_M, CONTAINER_HEIGHT_M, HIGH_CUBE_HEIGHT_M, BAY_M, ROW_M, CARRIER_TYPES, yardType, bargeType,
  bicCheckDigit, parseBic, bicProblem, makeBic, Container, Carrier, Inventory,
  yardGrid, ContainerYard, GantryCrane, TruckLane, Quay, ReachStacker,
  trapezoid, PathMover, TerminalSimulation, terminalOf,
  CONTAINER_COLOURS, TERMINAL_COLOURS, colourFor, boxCorners, drawContainers, drawYardStacks, drawWagon, drawLocomotive, drawTruck,
  drawBarge, drawCrane, drawReachStacker, drawYardGround, drawYardLabels, drawCraneRails, drawTruckLane, drawQuay, drawHighlights,
  drawGhost, pickBoxes,
  ROLLING_DEFAULTS, decodeTag, encodeTag, RollingStock, registerTerminal,
} from "./terminal/index.js";
// the hump yard: the object on the table and its simulation (named exports only; its figures stay in hump/index.js)
export { HumpYardObject, HumpSimulation, HumpYard, standardYard, humpDiagrams, registerHump, TASK_PUSH, CLASS_LABELS as HUMP_CLASS_LABELS } from "./hump/index.js";
// rail operations: fleet, maintenance (ECM), crews and penalties (named exports only, like the terminal)
export {
  OPS_DEFAULTS, DEFAULT_PROGRAM, DEFAULT_SOFT, DEFAULT_VEHICLE, DEFAULT_PARTIES, DEFAULT_CONTRACTS, PRESET_SETUPS, PRESET_STRESS,
  autoNetwork, normalizeOps, validateOps, applySetup, setupsOf, stressOf, normalizeProgram, platformDocks,
  tripTemplates, planRotations, planPieces, dayKind, lineProfile, emptyRunMin, emptyRunKm, deadheadMin,
  Unit, UNIT_STATES, expectedFailures, wearInterval,
  buildDuties, reserveDuties, makeStaff, contractMix, shiftOf, SHIFT_LABELS, WORK_RULES, commuteOf, shortName, pieceBounds,
  CrewDesk, Ledger, CAUSE_FUNCTION, CAUSE_LABELS, FUNCTION_LABELS, OpsEngine, causeWord, jobWord,
  KPIS, kpis, runOne, runExperiment, summarize, toCSV, weekOvertime, causeKeyLabel,
  normalizeHours, isOpen, nextOpen, addWork, workBetween, hoursLabel, weekdaySet, weekdayIndex, clockMinutes, dayTime, durationLabel,
  WEEKDAYS, WEEKDAY_LABELS, Depot, WorkshopHall, HALL_PLAN, OperationsSimulation, opsOf, CREW_COLOURS, OPS_DISRUPTIONS, OpsStory, OpsPlan, planOf, PLAN_KEYS, PLAN_SIDES, registerOperations,
} from "./ops/index.js";
// infrastructure: assets, maintenance, projects (named exports only; names that the core or the
// operations use too get an "infra" prefix)
export {
  GRADES, gradeValue, gradeOf, healthOf, gradeLabel, gradeColour, DISCIPLINES, DISCIPLINE_IDS, GENERATIONS, GENERATION_IDS, REPORTS,
  ASSET_TYPES, TYPE_IDS, hazardFactor, repairCap, METHODS, MEASURES,
  ROLES, ROLE_IDS, DEFAULT_NETWORK, DEFAULT_PLACEMENT, INFRA_DEFAULTS, PRESET_SCENARIOS, normalizeInfra, applyScenario, scenariosOf, validateInfra,
  Network, utmToLonLat, utmZone, kmLabel, Asset, generateAssets, healthAtAge, healthAfter, wearRate, ifcGuid,
  StaffMember, makePeople, shiftOf as infraShiftOf, onCallPerson, weekdayOf, roleLabel, SHIFTS, Plant, PLANT_STAGES,
  ProjectDesk, PROJECT_STAGES, PROCEDURES, QUALITY, SUPERVISION, annuityFactor, eur,
  InfraEngine, INFRA_ACTIONS, TASK_WORDS, YEAR, durationText, toGeoJSON, assetRecord,
  AssetObject, LinearAssetObject, Signal, Switch, Balise, LevelCrossing, GsmrMast, Lift, PassengerDisplay, Catenary, CableRoute, Interlocking,
  MaintenanceBase, CrossingPlant, ASSET_OBJECTS, INFRA_OBJECTS, drawAssetState, drawLinearState,
  InfrastructureSimulation, infraOf, STAFF_COLOURS, drawVan, drawDrone, INFRA_DISRUPTIONS, MaintenanceStory, registerInfrastructure,
  MaintenanceVan, VAN, VAN_TRIES, vanWay, parkedAt,
} from "./infra/index.js";
// journeys: travellers with a start, an aim and a travel plan with transfers; the journeys story (named exports only)
export {
  TimetableRail, OperationsRail, worldNow, stopIndex, reaches, depAt, arrAt, sameLine, Planner, WALK_MPS, walkPath, placePoint, areaName,
  JourneysSimulation, JOURNEY_PARTS, Traveller, TRAVELLER_COLOURS, TRAVELLER_STATES, placeName, validateJourneys, journeysOf, registerJourneys,
  JourneyStory, JOURNEY_PLAN, journeyTimes, refundShare,
} from "./journeys/index.js";
// railway systems of the track sections, vehicles and trains (named exports only)
export {
  POWER, PANTOGRAPH, TRAIN_CONTROL, ETCS, SIGNALLING, RADIO, GAUGE, AXLE_LOADS_T, METRE_LOADS_T, ROUTE_CLASS, LOADING_GAUGE, COUNTRIES,
  SYSTEMS, SYSTEM_OVERLAYS, SYSTEM_PARAMS, routeClassLimits, sectionSystems, systemValue, systemRows, systemChanges, worldSystemChanges,
  drawSystemBand, drawSystemChange, CHANGE_KINDS, SystemChange, registerRail, LINE_SOURCE, MEET_MM, RailLine, railLinesAt,
  BRAKE_POSITIONS, VEHICLE_KINDS, VEHICLE_TYPES, Consist, consistRows, vehicleTypes, layoutVehicleTypes, consistFor, consistOfHit, consistProblems, trainCard,
  DEFAULT_FLEET, PEAK_DEMAND, fleetEntry, trainConsist, LIVERIES, carsLength, drawTrain, turnCars,
  LOOKS, RAIL_TRAIN, STOP_MARGIN_M, carsOf, dockLine, trainDoors, trainOutline, trainPose,
  COMPATIBILITY, checkSection, checkTracks, compatibilitySection, drawCompatibilityBand,
  G, MASS_FACTORS, STRAHL, RAIL_CONDITIONS, SANDING, SERVICE_BRAKE, MINDEN, BRAKE_FILL_S, BRAKE_SIGNAL_MPS, COUPLER_KN, START_RESISTANCE, ENERGY, SUPPLEMENT,
  trainModel, adhesion, tractiveEffort, slips, runningResistance, curveResistance, lineResistance, regenForce, brakingDistance, brakingSpeed,
  requiredBrakePercentage, fullBraking, serviceDeceleration, sectionAt, runProfile, receptivity, coastingRun, couplerForces, startingForces, runInForce, loadLimit,
  PZB, PZB_RULES, ETCS_CURVES, REACTION_S, pzbType, pzb1000, pzb500, supervision, pzbApproach, etcsCurves,
  LINE_PARAMS, NEXT_STOP_M, OPEN_LINE_KMH, MAGNET_MATCH_M, trackLength, lineBrakingDistance, railCondition, pathAhead, pathPoint, lineAlong, signalsAhead, magnetsAhead,
  trainOnTrack, trackAheadOf, speedAt, drawTrackAhead, formatDistance, REFERENCE_GRADIENT, minutesSeconds, runningCard, approachFactor, lineRunningTime, drivingStyles, runEnergyPerKm, lineConsist, unitConsist, LOW_ADHESION, SLOW,
} from "./rail/index.js";
// plans: the infrastructure as rail-infra/1 data (shared with the EBL's digital twin), plan sheets and DXF
export { INFRA_FORMAT, FRAME_UNITS, ELEMENT_TYPES, markerMapOf, layoutToInfra, infraProblems, cleanInfra, infraBounds } from "./plan/infra.js";
export { PAPERS, SCALES, LANE_SCALES, LANE_AUTO_MM, OVERLAP_MM, FIT_PAD_MM, MAX_SHEETS, DRAWING_LAYERS, LINE_MM, sheetLayout, fitScale, drawSheet } from "./plan/drawing.js";
export { DXF_LAYERS, dxfText, toDXF } from "./plan/dxf.js";
export { Translator, UI_LANGUAGES, placeholders } from "./i18n/index.js";
export { WebSocketFeed } from "./feeds/websocket.js";
export { MockFeed } from "./feeds/mock.js";

/** Register all built-in object types, simulations, disruptions, vehicles, card providers, checks and texts. */
export function registerBuiltins(registry) {
  registerObjects(registry);
  registerSimulations(registry);
  for (const def of [...BUILTIN_DISRUPTIONS, ...STORY_DISRUPTIONS]) registry.registerDisruption(def);
  registry.registerVehicle(TRAIN);
  registry.registerVehicle(BUS);
  registry.registerVehicle(TRAM);
  registerTerminal(registry);
  registerHump(registry);
  registerOperations(registry);
  registerInfrastructure(registry);
  registerJourneys(registry);
  registerRail(registry);
  registry.registerTexts("en", TEXTS_EN);
  registry.registerTexts("de", TEXTS_DE);
  return registry;
}

/** The default registry with all built-ins; plugins register into it. */
export const registry = registerBuiltins(new Registry());

/**
 * Create a world for a layout with the default registry.
 * @param {object} [layout] layout file contents
 * @param {{seed?: number, registry?: Registry}} [options]
 */
export function createWorld(layout = {}, { seed, registry: reg = registry } = {}) {
  return new World({ registry: reg, layout, seed });
}

/**
 * Load plugin modules. A plugin is an ES module whose default export is a function that
 * receives this API: `export default function (arail) { arail.registry.registerObject(...) }`.
 * Only same-origin URLs are loaded unless `allowCrossOrigin` is set.
 * @param {string[]} urls module URLs, relative to `base`
 * @param {string} base base URL (e.g. the layout file URL)
 * @param {{allowCrossOrigin?: boolean, registry?: Registry}} [options] registry: where the
 *   plugins register (default: the default registry)
 * @returns {Promise<string[]>} errors (empty if all plugins loaded)
 */
export async function loadPlugins(urls, base, { allowCrossOrigin = false, registry: reg } = {}) {
  const errors = [];
  const module = await import("./index.js");
  const api = reg && reg !== registry ? { ...module, registry: reg } : module;
  for (const u of urls || []) {
    try {
      const url = new URL(u, base);
      if (!allowCrossOrigin && globalThis.location && url.origin !== globalThis.location.origin) {
        throw new Error("cross-origin plugins are disabled");
      }
      const mod = await import(url.href);
      if (typeof mod.default !== "function") throw new Error("a plugin needs a default export function");
      await mod.default(api);
    } catch (err) {
      errors.push(`${u}: ${err.message}`);
    }
  }
  return errors;
}
