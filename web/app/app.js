// ARail's pages with a stage: camera/photo/video in, markers tracked, virtual layout and simulations
// drawn on top, and the panel with its three chapters: Overview, Interaction and Settings. The app
// (main.js) shows the modules as cases to click through; the game page (../game/main.js) has the games
// and exercises as its cases. A page says which cases it has and its examples (see `Page`).
import * as ARail from "../arail/index.js";
import { VideoDetection } from "./detection.js";
import { Editor } from "./editor.js";
import { Inspector } from "./inspect.js";
import { Interaction, LIST, LIST_ALIASES } from "./interaction.js";
import { drawGrid, drawGroundImage, Flyover, SKY } from "./flyover.js";
import { Overview } from "./overview.js";
import { Panels } from "./panels.js";
import { watchVersion } from "./version.js";
import { SpeedControl } from "./speed.js";
import { TourNav } from "./tour-nav.js";
import { $, h, morph, mount, pageLayout, pulse, reducedMotion, stageMaxHeight, storage, toast } from "./ui.js";
import { addTexts, chooseLanguage, i18n, setLanguage, tr } from "./i18n.js";

const params = new URLSearchParams(location.search);
/**
 * A page with a stage (the app, the game page):
 * - `id`: "app" or "game" (the game page keeps what it remembers in the browser apart);
 * - `cases`: the classes of its cases in Interaction (cases.js): the examples of its list, in their order;
 * - `defaultCase`: the case Interaction shows until another one is chosen (the app: the Introduction),
 *   else the list of examples;
 * - `start`: the chapter shown when the link names none (the app: Interaction), else the Overview;
 * - `examples`: example layouts `{id, label, layout, image?, video?, tab?, layers?, switchOn?, home?}`
 *   (`home`: the layout it is a module of; `image` or `video`: opened with this photo or clip; `tab`: the
 *   case or chapter shown; `layers`: exactly the modules switched on; `switchOn`: the modules it needs,
 *   switched on with those chosen last, so that a module switched off by hand stays off), the first one
 *   opened when nothing else was;
 * - `exampleLayers`: examples that are a module (layer) of another example, opened with it switched on
 *   (with the modules chosen last);
 * - `tour`: the photo tour of the lab ({data: the photo map's data.json}): its buttons on the stage
 *   choose what is shown, and the examples are listed in Settings → View; a page without it has the
 *   list of layouts (Layouts…) in its bar;
 * - `home`: the example the stage goes back to when a scenario is left (the app: the town, Bf
 *   Neustadt, with its photo; see `showHome`); a page without it leaves the stage as it is.
 * @typedef {{id: string, cases: Array<typeof import("./cases.js").Case>, defaultCase?: string, start?: string, examples: object[],
 *   exampleLayers: Object<string, {layout: string, layer: string}>, tour?: {data: string}, home?: string}} Page
 */
/** Former example files that are layers of the lab example now (old links keep working). */
const LEGACY = { "layouts/ebl-operations.json": "operations", "layouts/ebl-infrastructure.json": "infrastructure" };
/** Former tabs that are views of the Settings tab now (their links keep working): tab → [tab, view]. */
const TAB_VIEWS = { view: ["settings", "view"], simulate: ["settings", "simulate"], control: ["settings", "control"] };
/**
 * Modules of the app, offered for every layout next to the layout's own modules (layers): switched
 * on and off in Interaction like those, without loading the layout again. `on`: whether it is on for
 * a layout nobody has switched it for.
 */
const APP_MODULES = [
  {
    id: "build", name: "Build", icon: "build", on: true,
    description: "Place and edit the objects of the layout, its settings and its marker map; survey the markers from a video. Off, nobody changes the layout by mistake.",
  },
  {
    id: "disruptions", name: "Disruptions", icon: "disruptions", on: false,
    description: "Delays, signal failures, cancellations, closures and replacement buses at the stops, and the scenarios of the layout: timelines of disruptions for an exercise.",
  },
];
/** Pitch of the flyover's camera when a scenario shows its place (from above at an angle). */
const PLACE_PITCH = ARail.toRad(48);
/** How long the flyover's camera takes to fly to a scenario's place (ms). */
const PLACE_MS = 1200;
/** How long the stage fades from one picture to the next: another photo, the flyover, another layout (ms). */
const FADE_MS = 700;
/** The full-screen button's icons: the usual corners, pointing out (full screen) and in (leave it). */
const FULLSCREEN_ICONS = {
  enter: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/></svg>',
  leave: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4"/></svg>',
};
/**
 * The camera of the picture shown, its pixels moved by (dx, dy) within a larger canvas (in full
 * screen the photo lies in its middle): what a View needs of a Camera, its size, intrinsics and
 * projection, in the canvas's pixels.
 */
function shiftedCamera(camera, dx, dy, width, height) {
  return {
    width, height,
    get intrinsics() {
      const k = camera.intrinsics;
      return { ...k, cx: k.cx + dx, cy: k.cy + dy };
    },
    project(X) {
      const p = camera.project(X);
      return p && [p[0] + dx, p[1] + dy];
    },
  };
}

/** A homography (layout mm → photo px) followed by a shift of (dx, dy) px: its pose stays the same. */
function shiftedH(H, dx, dy) {
  return [H[0] + dx * H[6], H[1] + dx * H[7], H[2] + dx * H[8], H[3] + dy * H[6], H[4] + dy * H[7], H[5] + dy * H[8], H[6], H[7], H[8]];
}

/** Ease in and out (0 … 1). */
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
/** Lowest and highest resolution (px) of the video frames searched for markers; rolling-stock tags are small. */
const PROC_RANGE = [480, 1600], PROC_RANGE_ROLLING = [1280, 1600];

export class App {
  /** @param {Page} page */
  constructor(page) {
    this.page = page;
    /** The chapters of the page, in their order (Overview, Interaction, Settings). */
    this.tabNames = [...document.querySelectorAll(".tabs [role=tab]")].map((b) => b.id.replace(/^tab-/, ""));
    /** The cases of Interaction (cases.js), in the page's order. @type {import("./cases.js").Case[]} */
    this.cases = [];
    /** What Interaction shows: a case's id, or the list of examples ("examples"). */
    this.activeCase = page.defaultCase ?? LIST;
    /** How much of what the app draws is shown over the camera image (0…1; the introduction fades it). */
    this.fade = 1;
    this.canvas = $("#stage");
    this.ctx = this.canvas.getContext("2d");
    this.proc = document.createElement("canvas");
    this.pctx = this.proc.getContext("2d", { willReadFrequently: true });
    this.camera = new ARail.Camera(1280, 720);
    this.world = ARail.createWorld({});
    // rain and snow stand still for people who asked their system for less motion
    this.world.settings.weatherStill = reducedMotion();
    this.tracker = new ARail.PlaneTracker(this.world.map);
    this.detector = null;
    /** The markers of the camera and of clips: each new frame once, in a worker (?worker=0: on the main thread). */
    this.videoDetection = new VideoDetection({ worker: params.get("worker") !== "0" });
    this.source = null;
    this.detections = {};
    /** Rolling-stock tags of the last frame (image corners by tag ID; see MarkerDetector.detectAll). */
    this.rollingDetections = {};
    /** The View of the last frame drawn (null while the layout is not tracked): for picking on the canvas. */
    this.lastView = null;
    /** Where the camera of the picture shown stood when it was last tracked ({el, pose, focal, height}), or null. */
    this.photoView = null;
    /** Where the picture lies on the canvas (canvas px): beside it, in full screen, its virtual surroundings (sizeCanvas). */
    this.pictureAt = { x: 0, y: 0 };
    this.procMax = 960;
    /** The longest side (px) a picture is worked and drawn in: larger photos and clips are scaled down to it.
     * A video render raises it (tools/video/render.mjs, `source_max`). */
    this.sourceMax = { image: 1600, video: 1280 };
    this.frozen = false;
    this.fps = 0;
    this.clock = 0;
    this.feed = null;
    this.feedUrl = params.get("feed") || storage.get("arail.feedUrl", "ws://localhost:8765/feed");
    this.activeTab = "overview";
    this.display = { markers: false, opacity: 1, gridInCamera: false, flyMarkers: true, flyPhoto: true, ...storage.get("arail.display", {}) };
    /** "camera": the camera image (or photo, video) with AR; "flyover": the virtual camera (see flyover.js). */
    this.mode = "camera";
    /** The app's modules that are on, per layout (see _appModulesKey); also kept in the browser. */
    this.appModules = new Map();
    this.layoutUrl = null;
    this.recorder = null;
    this._loadToken = 0;
    /** Where the HUD's chips lie over the canvas (canvas px, measured with the HUD): the stage's labels keep clear of them. */
    this.hudRects = [];
    /** The modules the home layout had when a scenario was started: they come back when it is left. */
    this._homeLayers = null;
    /** The way back home after a scenario, while it loads (a promise), else null. */
    this._homing = null;
    /** The still that fades out over the stage (crossfade), or null. */
    this._veil = null;
  }

  /* ---------------------------------------------------------------- start */

  async init() {
    setLanguage(chooseLanguage());
    // the tab of the link: read before a layout loads (a layout without the tab shown first selects another one, and the address follows it)
    const linkedTab = location.hash.slice(1);
    try {
      this.detector = new ARail.MarkerDetector({ dictionary: "ARUCO" });
    } catch (err) {
      this.showEmpty(`Marker detection could not be loaded (${err.message}). Check that the files in web/vendor are present.`);
    }
    const cal = storage.get("arail.calibration");
    if (cal) {
      try {
        this.camera.setCalibration(cal);
      } catch {
        storage.remove("arail.calibration");
      }
    }
    this.flyover = new Flyover(this);
    this.editor = new Editor(this);
    this.panels = new Panels(this);
    /** Pause and the speed in the upper right corner of the stage. */
    this.speed = new SpeedControl(this, $("#simClock"));
    this.overview = new Overview(this);
    this.cases = this.page.cases.map((C) => new C(this));
    this.interaction = new Interaction(this);
    const stored = storage.get(this.key("case")), kept = LIST_ALIASES.includes(stored) ? LIST : stored;
    if (kept === LIST || this.caseFor(kept)) this.activeCase = kept === LIST ? LIST : this.caseFor(kept).id;
    this.inspector = new Inspector(this);
    /** The photo tour on the stage (the app), or null (the game page). */
    this.tourNav = this.page.tour && $("#tour") ? new TourNav(this, this.page.tour) : null;
    this._wireUi();
    this._wireEvents();
    const tourReady = this.tourNav?.load();
    // ?photo=: a photo of the photo tour, with the layout of its digital layer
    const photo = params.has("photo") && (await tourReady) ? params.get("photo") : null;
    const tourPhoto = !!photo && this.tourNav.byId.has(photo);
    if (photo && !tourPhoto) toast(`There is no photo “${photo}” on the photo map.`, 7000);
    const photoLayout = tourPhoto ? this.tourNav.layoutOf(photo) : null;
    // ?example=: an example with its own photo or clip (a link from the project page)
    const example = this.page.examples.find((x) => x.id === params.get("example")) || null;
    const layout = photoLayout || example?.layout || params.get("layout") || storage.get(this.key("lastLayout")) || this.page.examples[0].layout;
    const image = params.get("image");
    const media = !image && (example?.image || example?.video) ? example : null;
    const layers = params.has("layers") ? ARail.renameLayers(params.get("layers").split(",").filter(Boolean)) : null;
    await this.loadLayoutFromUrl(layout, { withImage: !tourPhoto && !image && !media && params.get("camera") !== "1", layers });
    if (tourPhoto) this.tourNav.showPhoto(photo);
    else if (image) this.loadImage(new URL(image, location.href).href, "Image");
    else if (media) this._loadExampleMedia(media);
    else if (params.get("camera") === "1") this.startLive();
    if (params.get("mock") === "1") this.panels.startMock();
    else if (params.get("feed")) this.panels.connect();
    const scenario = ARail.renamedScenario(params.get("scenario")); // an old address: the renamed scenario
    if (scenario) {
      this.setAppModule("disruptions", true); // a scenario is played in the module Disruptions
      setTimeout(() => {
        if (this.world.scenarios.scenarios.some((s) => s.id === scenario)) this.world.scenarios.play(scenario);
        else toast(`This layout has no scenario “${scenario}” (see Examples → Disruptions).`, 7000);
      }, 500);
    }
    const tab = linkedTab || example?.tab || this.page.start || "";
    // a link to a case of a module of the app (Build, Disruptions) switches it on
    const linked = this.caseFor(tab)?.constructor.appModule;
    if (linked) this.setAppModule(linked, true);
    if (tab) this.selectTab(tab, { address: tab !== this.page.start });
    if (example && tab === example.tab) this._openedFor(example);
    let last = performance.now(), failing = false;
    const loop = (t) => {
      requestAnimationFrame(loop); // first, so that an error in one frame does not stop the app
      const dt = Math.min(0.1, Math.max(0, (t - last) / 1000));
      last = t;
      try {
        this.frame(dt);
        failing = false;
      } catch (err) {
        if (!failing) console.error("Frame failed:", err);
        failing = true;
      }
    };
    requestAnimationFrame(loop);
    setInterval(() => this.refreshPanels(), 400);
    // a page older than the site offers the new one (its edits saved first)
    this.version = watchVersion({ beforeReload: () => this.flushSave() });
    window.__arail = this; // for debugging and end-to-end tests
  }

  _wireUi() {
    // the chapters
    for (const name of this.tabNames) $(`#tab-${name}`).addEventListener("click", () => this.selectTab(name));
    $(".tabs").addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      // from the tab that has the focus (it may not be the one selected)
      const from = e.target.closest?.("[role=tab]")?.id.replace(/^tab-/, "") ?? this.activeTab;
      const tabs = this.tabNames, i = tabs.indexOf(from) + (e.key === "ArrowRight" ? 1 : -1);
      this.selectTab(tabs[(i + tabs.length) % tabs.length]);
      $(`#tab-${this.activeTab}`).focus();
    });
    // the image sources are in Settings → View (Panels.renderView: openSourceFile, openLive)
    // the list of layouts in the bar (the game page; the app has the photo tour and its examples in Settings → View)
    const sel = $("#exampleSelect");
    if (sel) {
      mount(sel, h("option", { value: "" }, "Layouts…"), this.page.examples.map((x) => h("option", { value: x.id }, x.label)));
      sel.addEventListener("change", async () => {
        if (!sel.value) return;
        const id = sel.value;
        sel.value = "";
        await this.openExample(id);
      });
    }
    $("#btnFreeze").addEventListener("click", () => this.setFrozen(!this.frozen));
    $("#btnFullscreen").addEventListener("click", () => {
      const el = $("#stageWrap");
      if (document.fullscreenElement) document.exitFullscreen?.();
      else el.requestFullscreen?.().catch(() => toast("Full screen is not available here."));
    });
    window.addEventListener("resize", () => {
      this.sizeCanvas(); // in full screen the picture fills the screen's shape
      this.fitCanvas();
    });
    document.addEventListener("fullscreenchange", () => {
      this._syncFullscreen();
      this.sizeCanvas();
      this.fitCanvas();
    });
    new ResizeObserver(() => this.fitCanvas()).observe($("#stageWrap"));
    document.addEventListener("keydown", (e) => this._key(e));
  }

  /** The full-screen button: its corners pointing out (Full screen), in full screen pointing in (Leave full screen). */
  _syncFullscreen() {
    const b = $("#btnFullscreen"), on = !!document.fullscreenElement;
    if (!b) return;
    b.innerHTML = FULLSCREEN_ICONS[on ? "leave" : "enter"];
    const label = tr(on ? "Leave full screen" : "Full screen");
    b.setAttribute("aria-label", label);
    b.title = label;
  }

  _wireEvents() {
    const ev = this.world.events;
    ev.on("scenario.message", (e) => toast(e.text));
    ev.on("disruption.started", (e) => {
      const d = e.disruption;
      // a simulation's own disruptions (the infrastructure's faults at the station) and a story's speak for themselves
      if (d.def.hidden || d.id.startsWith("story:")) return;
      // disruptions of the rail operations say what they did ("3 drivers call in sick: …")
      if (typeof d.result === "string") toast(`${d.def.label}: ${d.result}.`);
      else toast(`${d.def.label} started${d.target !== "*" ? ` at ${this.world.getObject(d.target)?.name || this._trackName(d.target) || d.target}` : ""}.`);
    });
    ev.on("disruption.ended", (e) => !e.disruption.def.hidden && !e.disruption.id.startsWith("story:") && toast(`${e.disruption.def.label} ended.`));
    // a story went on (Play, a clicker, a scenario): its tab shows the new step at once
    ev.on("story.step", () => this.storyPanel()?.stepped());
    // journeys: a traveller at its aim
    ev.on("journeys.traveller.arrived", (e) => {
      const late = e.delay >= 1 ? `, ${e.delay} min late` : e.delay <= -1 ? `, ${-e.delay} min early` : ", on time";
      toast(`${e.traveller.name} arrived${late}.`, 3500, { minor: true });
    });
    ev.on("scenario.started", (e) => toast(`Scenario started: ${e.scenario.name || e.scenario.id}`));
    ev.on("feed.status", () => this.panels.updateControl());
    for (const name of ["disruption.started", "disruption.ended", "scenario.started", "scenario.ended"]) {
      ev.on(name, () => {
        this.panels.updateDisruptions();
        this.panels.updateScenarios();
      });
    }
    ev.on("object.added", () => this.panels.renderNewDisruption());
    ev.on("object.removed", () => this.panels.renderNewDisruption());
    // the container terminal
    const T = ARail.TERMINAL_EVENTS;
    ev.on(T.moveFailed, (e) => toast(`${e.move.id}: ${e.move.reason}`));
    ev.on(T.visitArrived, (e) => toast(`${e.visit.name} arrived.`, 3000, { minor: true }));
    ev.on(T.containerLeft, (e) => toast(e.reason === "truck" && e.visit ? `${e.container.id} left the terminal on ${e.visit.name}.` : `${e.container.id} left the terminal (${e.reason}).`, 3000, { minor: true }));
    ev.on(T.wagonLost, (e) => toast(`${e.carrier.label} is out of view; its containers stay on it.`, 3000, { minor: true }));
    // rail operations
    ev.on("ops.unit.failed", (e) => toast(`${e.unit.id} broke down${e.trip ? ` (${e.trip.lineName})` : ""}.`, 3000, { minor: true }));
  }

  _key(e) {
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "select" || tag === "textarea" || e.metaKey || e.ctrlKey || e.altKey) return;
    // Space and Enter activate focused buttons and links; they are not shortcuts there
    if ((e.key === " " || e.key === "Enter") && e.target.closest?.("button, a, summary, label, [role=button], [role=tab]")) return;
    // a presenter's clicker (Page Down, Page Up) goes through the story of the tab shown
    if (this.storyPanel()?.key(e)) {
      e.preventDefault();
      return;
    }
    if (this.flyover.key(e) || this.tourNav?.key(e)) {
      e.preventDefault();
      return;
    }
    const w = this.world;
    if (e.key === "f" || e.key === "F") {
      this.flyover.toggle();
      e.preventDefault();
    } else if (e.key === "s" || e.key === "S") {
      // the simple view: Shift+S the map, S the 2.5D view (or back to the full flyover)
      this.flyover.simpleButton(e.shiftKey ? "map" : "3d");
      e.preventDefault();
    } else if ((e.key === "r" || e.key === "R") && this.showing("build") && this.editor.selected) {
      if (this.editor.rotateSelected(e.shiftKey ? 90 : 15)) e.preventDefault();
    } else if (e.key === " ") {
      this.speed.setPaused(!w.paused);
      e.preventDefault();
    } else if (/^[1-9]$/.test(e.key)) {
      const area = w.stopAreas()[Number(e.key) - 1];
      if (area && area.docks.length && area.docks.every((d) => d.managed)) toast(`${area.owner.name} is served by its bus lines.`);
      else if (area && area.docks.length && area.docks.every((d) => w.services.docks.get(d.id)?.mode === "plan")) toast(`${area.owner.name}: its trains run to the timetable of the rail operations.`);
      else if (area && area.docks.length && area.docks.every((d) => w.services.docks.get(d.id)?.mode === "line")) toast(`${area.owner.name} is served by its rail line (${area.owner.spec.lines}).`);
      else if (area && !w.services.call(area.id)) toast(`${area.owner.name}: no free ${area.kind === "bus" ? "bay" : "track"} right now.`);
    } else if (e.key === "Escape") {
      if (this.terminal?.cancelPick()) return;
      if (this.inspector.close()) return;
      if (this.showing("terminal") && this.terminal?.selected) this.terminal.select(null);
      else if (this.editor.placing) this.editor.cancel();
      else this.editor.select(null);
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.showing("build") && this.editor.selected) {
      this.editor.deleteSelected();
      e.preventDefault();
    } else if (e.key === "m" || e.key === "M") {
      this.display.markers = !this.display.markers;
      this.panels.renderViewIfShown();
    }
  }

  /** The case of this id, or null. */
  caseById(id) {
    return this.cases.find((c) => c.id === id) ?? null;
  }

  /** The case of an id or of a former tab name (the app: #ops, #infra open its stories), or null. */
  caseFor(name) {
    return this.caseById(name) ?? this.cases.find((c) => c.constructor.aliases.includes(name)) ?? null;
  }

  /** The case shown: Interaction is shown, with a case that has what it needs; else null. */
  get shownCase() {
    const c = this.activeTab === "interaction" ? this.caseById(this.activeCase) : null;
    return c?.ready ? c : null;
  }

  /** Is this case shown? (Build: taps place and select; Terminal: taps pick containers; Hump a train: taps choose cuts.) */
  showing(id) {
    return this.shownCase?.id === id;
  }

  /** The panel of the container terminal, or null. */
  get terminal() {
    return this.caseFor("terminal")?.panel ?? null;
  }

  /** The panel of the hump yard (the app: Hump a train), or null. */
  get hump() {
    return this.caseFor("hump")?.panel ?? null;
  }

  /** The panel of the rail operations (the app: the breakdown story), or null. */
  get operations() {
    return this.caseFor("ops")?.panel ?? null;
  }

  /** The panel of the infrastructure (the app: the maintenance story), or null. */
  get infra() {
    return this.caseFor("infra")?.panel ?? null;
  }

  /** The panel of the journeys, or null. */
  get journeys() {
    return this.caseFor("journeys")?.panel ?? null;
  }

  /** The key of something the page remembers in the browser ("lastLayout": the app's "arail.lastLayout", the game page's "arail.game.lastLayout"). */
  key(name) {
    return this.page.id === "app" ? `arail.${name}` : `arail.${this.page.id}.${name}`;
  }

  /**
   * Show a chapter (overview, interaction, settings), a part of Settings (simulate; view and control,
   * which are folded away below the simulation, opened and scrolled to),
   * or in Interaction a case (its id, or a former tab name: build, terminal, ops, modules, …) or the
   * list of examples ("examples"; the former "scenarios" too). The case shown until then stops. On a page with a home (the
   * app), a scenario that was started and is left for the list or another scenario takes the stage
   * back to the town (`showHome`); another chapter (Overview, Settings) leaves it running, its stage
   * as it is, and one only shown, not started, leaves the stage as it is too. The address links to
   * it, except for the chapter the page starts with (`address` false): a first visit keeps its address.
   */
  selectTab(name, { address = true } = {}) {
    // a part of Settings: the simulation, or a section folded away below it, opened
    const settingsPart = TAB_VIEWS[name]?.[1] ?? null;
    if (settingsPart) {
      this.panels.settingsView = settingsPart;
      if (settingsPart in this.panels.settingsOpen) this.panels.settingsOpen[settingsPart] = true;
      name = TAB_VIEWS[name][0];
    } else if (name === "settings" && !this.panels.settingsOpen[this.panels.settingsView]) this.panels.settingsView = "simulate";
    if (LIST_ALIASES.includes(name)) name = LIST;
    const c = this.caseFor(name);
    let home = false;
    if (c || name === LIST) {
      const id = c?.id ?? LIST;
      if (id !== this.activeCase) {
        const left = this.caseById(this.activeCase);
        home = !!this._scenario(left)?.started;
        left?.stop();
        this._scrollPanelToTop();
      }
      this.activeCase = id;
      storage.set(this.key("case"), id);
      name = "interaction";
    }
    if (!this.tabNames.includes(name)) name = "overview";
    if (home) this.showHome();
    // another chapter opens at its top: the chapters share one scrolling column (on a phone, the page)
    if (name !== this.activeTab) this._scrollPanelToTop();
    this.activeTab = name;
    for (const t of this.tabNames) {
      $(`#tab-${t}`).setAttribute("aria-selected", t === name ? "true" : "false");
      $(`#tab-${t}`).tabIndex = t === name ? 0 : -1;
      $(`#panel-${t}`).hidden = t !== name;
    }
    this._scrollTabIntoView($(`#tab-${name}`));
    this.renderPanel(name);
    if (settingsPart) this.panels.showSettingsView();
    // Settings is linked by its part (#simulate, #view, #control), Interaction by its case (#terminal, #modules)
    if (address) history.replaceState(null, "", `${location.pathname}${location.search}#${name === "settings" ? this.panels.settingsView : name === "interaction" ? this.activeCase : name}`);
  }

  /**
   * Start a scenario (a case of Interaction): it is shown, what it needs is switched on, its task
   * starts and the stage shows its view; started already, it starts again. From the list, its name
   * takes the keyboard focus. The way back home from the scenario before ends first.
   * @returns {Promise<boolean>} whether it started
   */
  async startCase(name) {
    const c = this.caseFor(name);
    if (!c) return false;
    const fromList = this.activeCase !== c.id || this.activeTab !== "interaction", again = c.started;
    this.selectTab(c.id);
    if (c.started) c.stop();
    await this._homing;
    if (this.activeCase !== c.id) return false;
    // its first Start: the town's modules now come back when it is left (Start again keeps them)
    if (!again && this._scenario(c)) this._noteHome(c);
    const ok = await c.start();
    if (this.activeTab === "interaction" && this.activeCase === c.id) {
      this.renderPanel("interaction");
      if (fromList) $("#caseName")?.focus();
    }
    return ok;
  }

  /**
   * Show a place of the layout in the flyover (a scenario's view): these bounds (layout mm; null:
   * the whole layout), from above at an angle. From the photo, the flyover starts where its camera
   * stands and flies there.
   * @param {number[] | null} bounds
   */
  showPlace(bounds) {
    const fly = this.flyover, c = this.canvas;
    if (!fly.active) fly.enter({ fromPhoto: true });
    fly.following = null;
    fly.move((k) => k.set({ pitch: PLACE_PITCH }).fit(bounds ?? fly.sceneBounds(), c.width / Math.max(1, c.height), 0.08), PLACE_MS);
  }

  /** The case if it is a scenario that sets up the stage (not a tool of the layout) on a page with a home, else null. */
  _scenario(c) {
    return this.page.home && c && !c.tags.includes("tools") ? c : null;
  }

  /** The address of the home example's layout (absolute), or null: the page has none. */
  _homeUrl() {
    const x = this.page.home ? this.page.examples.find((e) => e.id === this.page.home) : null;
    return x ? new URL(x.layout, location.href).href : null;
  }

  /**
   * A scenario starts: the modules of the home layout, if it is open, come back when it is left (not
   * while the way home loads); those switched in the Sandbox (`keepModules`) stay.
   * @param {import("./cases.js").Case} c
   */
  _noteHome(c) {
    if (this._homing) return;
    this._homeLayers = !c.constructor.keepModules && this._homeUrl() === this.layoutUrl ? this.layersOn() : null;
  }

  /** Is the source the live camera, or a photo or clip the person opened (it stays when a scenario is left)? */
  _ownSource() {
    const s = this.source;
    return !!s && !s.stale && (s.kind === "live" || !!s.objectUrl);
  }

  /** The layout's own photo (its covered version, if it has one) as an address, or null. */
  _layoutImage() {
    const v = this.world.layout.view, img = v?.image_covered || v?.image;
    return img && this.layoutUrl ? new URL(img, this.layoutUrl).href : null;
  }

  /**
   * Back to the town after a scenario: the page's home example (the app: Bf Neustadt), its layout
   * opened again if the scenario opened another one, with the modules it had when the scenario was
   * started, in the camera view with the layout's own photo, unless the stage shows the live camera
   * or a photo or clip the person opened: that stays. The stage fades over; the address drops the
   * photo or example it named. A picture chosen while it loads (a photo of the tour, a file) stays.
   * A scenario started meanwhile waits for it (`startCase`).
   * @returns {Promise<void>} when the stage is there
   */
  showHome() {
    const url = this._homeUrl(), layers = this._homeLayers;
    if (!url) return Promise.resolve();
    const before = this._homing;
    const run = async () => {
      await before;
      // another picture asked for while the layout loads (loadImage, loadVideo count it) wins
      const token = this._loadToken;
      if (url !== this.layoutUrl) {
        this.stopLive();
        // the photo or clip shown until now belongs to the scenario's layout
        if (this.source) this.source.stale = true;
        await this.loadLayoutFromUrl(url, { withImage: false, layers });
      } else if (layers && (layers.length !== this.layersOn().length || layers.some((l) => !this.layersOn().includes(l)))) {
        await this.chooseModules(layers);
      }
      if (this._loadToken !== token) return;
      const img = this._layoutImage();
      if (!this._ownSource() && img && !(this.source && !this.source.stale && this.source.el?.src === img)) await this.loadImage(img, this.world.layout.name || "Example", null, { known: true });
      this._autoFlyover = false;
      this.flyover.leave();
      const q = new URLSearchParams(location.search), drop = ["photo", "image", "example", "layout", "layers", "camera"].filter((k) => q.has(k));
      for (const k of drop) q.delete(k);
      if (drop.length) history.replaceState(null, "", `${location.pathname}${q.size ? `?${q}` : ""}${location.hash}`);
    };
    const p = run().catch((err) => console.warn("The way back to the town failed:", err)).finally(() => {
      if (this._homing === p) this._homing = null;
    });
    this._homing = p;
    return p;
  }

  /**
   * Fade the stage softly from what it shows now to what comes next (another photo, the flyover,
   * another layout or its modules): a still of the stage as it is seen lies over the canvas and fades
   * out while the next picture is drawn under it; a fade still running is taken into the still. With
   * less motion (the system's setting) the stage cuts.
   */
  crossfade() {
    const wrap = $("#stageWrap"), c = this.canvas;
    if (reducedMotion() || !wrap || c.hidden || !c.width || !c.clientWidth) return;
    const r = wrap.getBoundingClientRect(), cr = c.getBoundingClientRect(), k = Math.min(2, window.devicePixelRatio || 1);
    const still = document.createElement("canvas");
    still.width = Math.max(1, Math.round(r.width * k));
    still.height = Math.max(1, Math.round(r.height * k));
    const g = still.getContext("2d");
    g.fillStyle = getComputedStyle(wrap).backgroundColor;
    g.fillRect(0, 0, still.width, still.height);
    try {
      g.drawImage(c, (cr.left - r.left) * k, (cr.top - r.top) * k, cr.width * k, cr.height * k);
      const old = this._veil;
      if (old?.isConnected) {
        g.globalAlpha = Number(old.style.opacity) || 0;
        g.drawImage(old, 0, 0, still.width, still.height);
      }
    } catch {
      return; // a canvas that cannot be read: the stage cuts
    }
    this._veil?.remove();
    still.className = "stage-fade";
    still.setAttribute("aria-hidden", "true");
    still.style.opacity = "1";
    c.after(still);
    this._veil = still;
    const t0 = performance.now();
    const step = (t) => {
      if (this._veil !== still) return;
      const x = Math.min(1, (t - t0) / FADE_MS);
      still.style.opacity = String(1 - easeInOut(x));
      if (x < 1) requestAnimationFrame(step);
      else {
        still.remove();
        this._veil = null;
      }
    };
    requestAnimationFrame(step);
  }

  /**
   * The photo tour offers the photos of the scenario that runs (those of its task), else all
   * (TourNav#setScope). Also while another chapter is shown: the scenario runs on there, and a photo
   * of another layout would end it. A scenario that plays in an example of its own does so already
   * while it is shown with that example open (Case#scopesTour: the hybrid container train).
   */
  _syncTour() {
    const t = this.tourNav;
    if (!t?.all) return;
    const c = this.caseById(this.activeCase);
    t.setScope(c?.scopesTour ? c.photoScope(t) : null);
  }

  /** Show a chapter or a case after an action elsewhere (e.g. a terminal added): its heading takes the keyboard focus. */
  openTab(name) {
    this.selectTab(name);
    const panel = $(`#panel-${this.activeTab}`);
    const head = panel.querySelector(".case-panel h2") || panel.querySelector("h2");
    if (!head) return;
    if (!head.hasAttribute("tabindex")) head.tabIndex = -1;
    head.focus();
  }

  /** Scroll the panel column back to its top (on a phone: the page, as far as the tabs, if it is scrolled past them). */
  _scrollPanelToTop() {
    const panel = $("#panel");
    panel.scrollTop = 0;
    const top = panel.getBoundingClientRect().top;
    if (top < 0) window.scrollBy(0, top);
  }

  /** On narrow screens the tabs scroll sideways: the selected one is kept in view (the page does not scroll). */
  _scrollTabIntoView(tab) {
    const bar = tab.parentElement;
    if (bar.scrollWidth <= bar.clientWidth) return;
    const left = tab.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft, right = left + tab.offsetWidth;
    if (left < bar.scrollLeft) bar.scrollLeft = left - 16;
    else if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth + 16;
  }

  /** "Platform 1, Track G2" for the id of a platform's track (a dock), or null. */
  _trackName(id) {
    for (const a of this.world.stopAreas()) for (const k of a.docks) if (k.id === id) return `${a.owner.name}, ${k.label}`;
    return null;
  }

  /** The panel of the case shown when it tells a story (the app's stories), or null. */
  storyPanel() {
    const p = this.shownCase?.panel;
    return typeof p?.stepped === "function" ? p : null;
  }

  /**
   * Draw a chapter anew (the one shown). It stays where it was scrolled to: while it is drawn its
   * content is gone for a moment, and the panel would jump to its top (selectTab scrolls to the top
   * before, when another chapter or case is shown).
   */
  renderPanel(name) {
    const el = $(`#panel-${name}`), panel = $("#panel"), top = panel.scrollTop;
    if (name === "overview") this.overview.render(el);
    else if (name === "settings") this.panels.renderSettings(el);
    else this.interaction.render(el);
    if (panel.scrollTop !== top) panel.scrollTop = top;
    this._syncShown();
  }

  /**
   * What the case shown asks of the stage: in Build and Terminal taps on the canvas place, select and
   * pick (elsewhere what was being placed or picked is dropped); a game's wide panel only while it is shown.
   */
  _syncShown() {
    const build = this.showing("build"), terminal = this.showing("terminal");
    this.canvas.classList.toggle("editing", build || terminal);
    if (!build && this.editor.placing) this.editor.cancel();
    if (!terminal) this.terminal?.cancelPick();
    this.terminal?.syncHighlight();
    document.querySelector(".main")?.classList.remove("wide");
    this.shownCase?.panel?.syncWidth?.();
    this._syncTour();
  }

  /** Periodic refresh of live figures in the chapter shown. */
  refreshPanels() {
    this.updateHud();
    this.inspector.update();
    const t = this.activeTab;
    if (t === "overview") this.overview.update();
    else if (t === "settings") this.panels.updateSettings();
    else this.interaction.update();
  }

  /* ---------------------------------------------------------------- layouts */

  /**
   * Open a layout from the list of layouts (or a panel) with its own image; the live camera stops.
   * @param {string[] | null} [layers] the layers to switch on (default: as last time, else as in the file)
   * @param {string[] | null} [switchOn] layers switched on with those (an example's modules)
   */
  async openLayout(url, layers = null, switchOn = null) {
    this.stopLive();
    await this.loadLayoutFromUrl(url, { withImage: true, layers, switchOn });
  }

  /**
   * Open one of the example layouts by its id (e.g. "terminal", or "operations": the lab with that
   * module on), with its own photo or clip if it has one, and its tab.
   */
  async openExample(id) {
    const x = this.page.examples.find((e) => e.id === id);
    if (x && (x.image || x.video)) {
      this.stopLive();
      // the photo or clip shown until now belongs to the previous layout
      if (this.source) this.source.stale = true;
      await this.loadLayoutFromUrl(x.layout, { withImage: false, layers: x.layers ?? null, switchOn: x.switchOn ?? null });
      this._loadExampleMedia(x);
    } else if (x) await this.openLayout(x.layout, x.layers ?? null, x.switchOn ?? null);
    if (x?.tab) this.selectTab(x.tab);
    if (x) return this._openedFor(x);
    const l = this.page.exampleLayers[id];
    if (!l) return;
    // the layout is open already: switch the module on; else open it with the module switched on
    if (this.world.layers().some((y) => y.id === l.layer)) return this.switchOnModule(l.layer);
    return this.openLayout(l.layout, null, [l.layer]);
  }

  /**
   * An example opened for the case of its tab (Settings → View → Layouts, ?example=): when the layout
   * open now is that of the example the case plays in (`opens`; the hybrid container train, with or
   * without its task), the photo tour offers the case's photos before Start (Case#opened), until the
   * case is stopped. A link whose photo (?photo=) chose another layout opens none.
   */
  _openedFor(x) {
    const c = x?.tab ? this.caseFor(x.tab) : null, own = c?.constructor.opens ? this.page.examples.find((e) => e.id === c.constructor.opens) : null;
    if (c && own && new URL(own.layout, location.href).href === this.layoutUrl) c.opened = true;
  }

  /** Is this example (its id) open: its layout, with the modules it names on and no others (those it switches on: with any others)? */
  exampleOpen(id) {
    const x = this.page.examples.find((e) => e.id === id);
    if (!x || !this.layoutUrl || new URL(x.layout, location.href).href !== this.layoutUrl) return false;
    const on = this.layersOn();
    if (x.switchOn && !x.switchOn.every((l) => on.includes(l))) return false;
    return !x.layers || (x.layers.length === on.length && x.layers.every((l) => on.includes(l)));
  }

  /** The photo or clip of an example (shown over the camera image, not in the flyover). */
  _loadExampleMedia(x) {
    if (this._autoFlyover) {
      this._autoFlyover = false;
      this.flyover.leave();
    }
    const src = new URL(x.video || x.image, location.href).href;
    if (x.video) this.loadVideo(src, x.label, null, null, { known: true });
    else this.loadImage(src, x.label, null, { known: true });
  }

  /**
   * Show a photo of the photo tour: with the layout of its digital layer (opened first when another
   * one is open), which tracks it; without a layout (`track: false`) as the photo only: its markers
   * are not looked for, and the layout stays.
   * @param {string} src
   * @param {string} name
   * @param {{layout?: string | null, track?: boolean, current?: () => boolean}} [options] current:
   *   false once another photo was asked for (while the layout loaded)
   * @returns {Promise<boolean>} once it is shown (true), or not: another picture was asked for, or it failed
   */
  async openPhoto(src, name, { layout = null, track = true, current = () => true } = {}) {
    this.stopLive();
    if (layout && layout !== this.layoutUrl) {
      // the photo or clip shown until now belongs to the previous layout
      if (this.source) this.source.stale = true;
      await this.loadLayoutFromUrl(layout, { withImage: false });
      if (!current()) return false;
    }
    if (this._autoFlyover) {
      this._autoFlyover = false;
      this.flyover.leave();
    }
    return this.loadImage(src, name, null, { track, known: true });
  }

  /** The module (layer, off) of this layout that opens an example (e.g. "terminal": the lab's container terminal), or null. */
  moduleOpening(exampleId) {
    const x = this.page.examples.find((e) => e.id === exampleId), id = this.page.exampleLayers[exampleId]?.layer;
    return this.world.layers().find((l) => !l.enabled && (l.id === id || (x && l.layout && new URL(l.layout, this.layoutUrl || location.href).href === new URL(x.layout, location.href).href))) || null;
  }

  /** Ids of the layers (modules) that are on. */
  layersOn() {
    return this.world.layers().filter((l) => l.enabled).map((l) => l.id);
  }

  /**
   * The modules shown in Interaction: the layers of this layout (in a layout that is a module of
   * another one, a layout of its own like the container terminal: the modules of that one), then the
   * app's modules (Build, Disruptions).
   * @returns {Array<{id: string, name: string, description: string, enabled: boolean, exclusive: boolean, layout: string | null, app?: boolean}>}
   */
  modules() {
    const own = this.world.layers(), home = this.moduleHome;
    const layers = own.length || !home ? own : home.modules.map((m) => ({ ...m, enabled: m.id === home.module }));
    return [...layers, ...APP_MODULES.map((m) => ({ ...m, enabled: this.appModuleOn(m.id), exclusive: false, layout: null, app: true }))];
  }

  /** Where the app's modules switched for a layout are kept: per layout, a module layout (the terminal) with its home. */
  _appModulesKey() {
    return `arail.appModules:${this.moduleHome?.url || this.layoutUrl}`;
  }

  /** The ids of the app's modules that are on for this layout: as switched (kept in the browser), else as by default. */
  _appModulesOn() {
    const key = this._appModulesKey();
    if (!this.appModules.has(key)) {
      const saved = storage.get(key, {});
      const switched = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
      this.appModules.set(key, APP_MODULES.filter((m) => (typeof switched[m.id] === "boolean" ? switched[m.id] : m.on)).map((m) => m.id));
    }
    return this.appModules.get(key);
  }

  /** Is this module of the app (e.g. "disruptions") on? */
  appModuleOn(id) {
    return this._appModulesOn().includes(id);
  }

  /**
   * Switch a module of the app on or off. Disruptions off: the disruptions started from its panel and
   * the scenario stop (those the simulations start themselves, e.g. faults of the infrastructure, go on).
   * Build off: an object being placed is dropped, the selection cleared.
   */
  setAppModule(id, on) {
    const m = APP_MODULES.find((x) => x.id === id);
    if (!m || this.appModuleOn(id) === on) return;
    const ids = this._appModulesOn().filter((x) => x !== id);
    if (on) ids.push(id);
    this.appModules.set(this._appModulesKey(), ids);
    // only what differs from the defaults is kept
    storage.set(this._appModulesKey(), Object.fromEntries(APP_MODULES.filter((x) => ids.includes(x.id) !== x.on).map((x) => [x.id, ids.includes(x.id)])));
    if (id === "build" && !on) {
      if (this.editor.placing) this.editor.cancel();
      this.editor.selected = null;
    }
    if (id === "disruptions" && !on) {
      const w = this.world;
      if (w.scenarios.current) w.scenarios.stop();
      for (const d of [...w.disruptions.active]) if (!d.def.hidden) w.disruptions.stop(d.id);
    }
    this.interaction.renderIfShown();
  }

  /**
   * Switch a module on or off (Interaction). Rail operations, infrastructure and journeys are combined;
   * an exclusive module switches the others off, and a module that is a layout of its own (the
   * container terminal) opens that layout. In such a layout, any other choice goes back to its home.
   * The app's modules (Build, Disruptions) go with every choice.
   */
  toggleModule(id) {
    if (APP_MODULES.some((m) => m.id === id)) return this.setAppModule(id, !this.appModuleOn(id));
    const home = this.moduleHome;
    if (home && !this.world.layers().length) return this.openLayout(home.url, ARail.toggleLayer(home.modules, [home.module], id));
    return this.chooseModules(ARail.toggleLayer(this.world.layers(), this.layersOn(), id));
  }

  /** Switch a module of the layout on (Settings, an example), with the others that go with it: an exclusive one alone, or without the exclusive ones. */
  switchOnModule(id) {
    return this.chooseModules(ARail.switchOnLayers(this.world.layers(), this.layersOn(), [id]));
  }

  /** Exactly these modules on (exclusive ones alone); a module that is a layout of its own opens it. */
  chooseModules(ids) {
    const layers = this.world.layers();
    const on = ARail.layerChoice(layers, ids);
    const own = layers.find((l) => l.layout && on.includes(l.id));
    if (own) return this._openModuleLayout(own, { url: this.layoutUrl, name: this.world.layout.name, layers });
    return this.setLayers(on);
  }

  /** Open the layout of a module; its home (the layout whose module it is) is remembered for the way back. */
  _openModuleLayout(layer, home) {
    const url = new URL(layer.layout, home.url).href;
    // the home keeps nothing else on: the module was chosen alone
    storage.set(`arail.layers:${home.url}`, []);
    storage.set(`arail.moduleHome:${url}`, moduleHomeRecord(home, layer.id));
    this.stopLive();
    return this.loadLayoutFromUrl(url, { withImage: true });
  }

  /**
   * Switch the layout's layers: exactly these are on, but for the modules on by default that the layout
   * has got since its choice was kept, which come when an exclusive module chosen alone is left
   * (ARail.layersKnown). Edits are kept; the simulations start again.
   */
  async setLayers(ids) {
    const file = ARail.normalizeLayers(this.originalLayout?.layers), known = ARail.renameLayers(storage.get(this._layersKnownKey()));
    const on = ARail.layerChoice(this.world.layers(), [...ids, ...(known ? ARail.withNewLayers(file, ids, known) : [])]);
    const json = ARail.withLayers(this.world.toJSON(), on);
    storage.set(this._layersKey(), on);
    storage.set(this._layersKnownKey(), ARail.layersKnown(file, on, known ?? file.map((l) => l.id)));
    const edited = this._pendingSave != null || storage.get(this._layoutKey()) != null;
    try {
      await this._applyLayout(json);
    } catch (err) {
      toast(`The modules could not be switched: ${err.message}`, 7000);
      return;
    }
    if (edited) this.saveLayout();
  }

  /**
   * Open a layout file. Its layers: `layers` if given, else the choice kept for it, else as the file has
   * them; with `switchOn` switched on as well (an example's modules, as Examples → Sandbox switches them on).
   * @param {string} url
   * @param {{withImage?: boolean, layers?: string[] | null, switchOn?: string[] | null}} [opts]
   */
  async loadLayoutFromUrl(url, { withImage = !this.source || this.source.kind === "image", layers = null, switchOn = null } = {}) {
    layers = ARail.renameLayers(layers); // renamed modules under their new ids (a module home kept before, an address)
    const legacy = Object.keys(LEGACY).find((f) => url.endsWith(f));
    if (legacy) {
      // a former example file: the lab example with that layer on
      url = url.replace(legacy, "layouts/ebl-lab.json");
      layers = layers || [LEGACY[legacy]];
    }
    this.flushSave(); // pending edits belong to the current layout
    let json;
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      json = await res.json();
      if (!ARail.isLayout(json)) throw new Error("this is not an ARail layout file");
    } catch (err) {
      toast(`Could not load the layout ${url}: ${err.message}`);
      json = {};
    }
    const absolute = new URL(url, location.href).href;
    const fileLayers = ARail.normalizeLayers(json.layers);
    // layers: as asked for, else as last time, else as the file has them; an example's modules switched on with them
    // (beside the file's own modules when the choice before was an exclusive module, which is left for it)
    const saved = layers ? null : ARail.renameLayers(storage.get(this._layersKey(absolute))); // renamed modules under their new ids
    let asked = layers || (Array.isArray(saved) ? saved : null);
    if (switchOn?.length) {
      const alone = asked && ARail.layerChoice(fileLayers, asked).some((id) => fileLayers.find((l) => l.id === id)?.exclusive);
      asked = ARail.switchOnLayers(fileLayers, asked && !alone ? asked : ARail.layersOn(json), switchOn);
    }
    // a module that is a layout of its own (asked for, or chosen last time): that layout, with this one as its home
    const wanted = ARail.layerChoice(fileLayers, asked || []);
    const own = fileLayers.find((l) => l.layout && wanted.includes(l.id));
    if (own) return this._openModuleLayout(own, { url: absolute, name: json.name || "Layout", layers: fileLayers });
    // its modules that are layouts of their own know their home (for the way back)
    for (const l of fileLayers) if (l.layout) storage.set(`arail.moduleHome:${new URL(l.layout, absolute).href}`, moduleHomeRecord({ url: absolute, name: json.name || "Layout", layers: fileLayers }, l.id));
    // another layout: the scenario shown (or started) ends with the one before (Start opens the
    // example it plays in before it starts)
    if (this.layoutUrl && absolute !== this.layoutUrl) for (const c of this.cases ?? []) if (c.started || c.id === this.activeCase) c.stop();
    this.layoutUrl = absolute;
    this.originalLayout = json;
    storage.set(this.key("lastLayout"), url);
    this.moduleHome = await this._moduleHome(absolute);
    // a kept choice gains the modules on by default that the layout has got since (ARail.withNewLayers);
    // an exclusive module chosen alone keeps them for when it is left (ARail.layersKnown). Without the
    // ids kept, a choice saved before they were kept gains those with `since`; any other knows them all.
    const known = ARail.renameLayers(storage.get(this._layersKnownKey())) ?? (Array.isArray(saved) ? null : fileLayers.map((l) => l.id));
    const chosen = asked && (layers ? asked : ARail.withNewLayers(fileLayers, asked, known));
    if (chosen) {
      storage.set(this._layersKey(), chosen);
      storage.set(this._layersKnownKey(), ARail.layersKnown(fileLayers, chosen, known));
    }
    // (an exclusive module alone)
    const pick = (j) => (chosen && Array.isArray(j.layers) ? ARail.withLayers(j, ARail.layerChoice(ARail.normalizeLayers(j.layers), chosen)) : j);
    // a covered photo (the room painted over, made in an image editor) is shown instead of the photo
    const img = json.view?.image_covered || json.view?.image;
    // the layout's own image follows: the photo or video shown until then belongs to the previous
    // layout, and markers detected in it must not be measured into this layout's marker map
    if (withImage && img && this.source) this.source.stale = true;
    // a virtual layout opens in the flyover: the photo or video shown until then does not belong to it
    const virtual = json.view?.start === "flyover";
    if (virtual && this.source) this.source.stale = true;
    let edited = ARail.renameLayoutLayers(storage.get(this._layoutKey())); // renamed modules under their new ids
    // changes saved before the layout had layers: they keep the file's layers
    if (edited && edited.layers == null && Array.isArray(json.layers)) edited = { ...edited, layers: json.layers };
    // the file the edits were made from ({file, stamp}); none: edits saved before the app kept it
    const fileHash = ARail.layoutHash(json), base = storage.get(this._layoutBaseKey());
    this._editBase = null;
    let restored = false, updated = 0;
    if (edited && base?.file !== fileHash) {
      // the file has changed since the edits were saved: its updates come in where nothing was changed
      // here (ARail.mergeLayoutEdits), compared as the world writes the file now
      try {
        await this._applyLayout(pick(json));
        const now = this.world.toJSON();
        ({ layout: edited, updated } = ARail.mergeLayoutEdits(edited, now, base?.stamp ?? null));
        this._editBase = { file: fileHash, stamp: ARail.layoutStamp(now) };
      } catch (err) {
        console.warn("The layout's updates could not be merged with the saved changes:", err);
      }
    }
    if (edited) {
      try {
        await this._applyLayout(pick(edited));
        restored = true;
        if (this._editBase) {
          // kept with the stamp of the file now: the next update is merged from here
          storage.set(this._layoutKey(), this.world.toJSON());
          storage.set(this._layoutBaseKey(), this._editBase);
        } else this._editBase = base;
        toast(updated
          ? "This layout has been updated since your changes: the updates were added, your changes kept. Use Build → Reset to original to discard them."
          : "Your changes to this layout were restored. Use Build → Reset to original to discard them.", updated ? 7000 : 4500);
      } catch (err) {
        console.warn("Saved changes could not be applied:", err);
      }
    }
    if (!restored) {
      try {
        await this._applyLayout(pick(json));
        this._editBase = { file: fileHash, stamp: ARail.layoutStamp(this.world.toJSON()) };
      } catch (err) {
        toast(`The layout ${url} could not be loaded: ${err.message}`, 7000);
        await this._applyLayout({});
      }
    }
    if (virtual) {
      this.flyover.enter();
      this._autoFlyover = true;
    } else if (withImage && img && this._autoFlyover) {
      // back from a virtual layout to one with its own photo: the photo is shown
      this._autoFlyover = false;
      this.flyover.leave();
    }
    if (withImage && img) this.loadImage(new URL(img, this.layoutUrl).href, json.name || "Example", null, { known: true });
  }

  _layoutKey() {
    return `arail.layout:${this.layoutUrl}`;
  }

  /** Where the file the saved edits were made from is kept: its hash and its stamp (ARail.layoutStamp). */
  _layoutBaseKey() {
    return `arail.layoutBase:${this.layoutUrl}`;
  }

  /**
   * The home of a layout that is a module of another one ({url, name, module, modules}), or null: as
   * remembered when it was opened as a module, else for an example its example home.
   */
  async _moduleHome(url) {
    const saved = ARail.renameModuleHome(storage.get(`arail.moduleHome:${url}`)); // renamed modules under their new ids
    if (saved?.url && Array.isArray(saved.modules)) return saved;
    const x = this.page.examples.find((e) => e.home && new URL(e.layout, location.href).href === url);
    if (!x) return null;
    try {
      const homeUrl = new URL(x.home, location.href).href;
      const res = await fetch(homeUrl, { cache: "no-cache" });
      const json = res.ok ? await res.json() : null;
      const layers = ARail.normalizeLayers(json?.layers);
      const layer = layers.find((l) => l.layout && new URL(l.layout, homeUrl).href === url);
      if (!layer) return null;
      const home = moduleHomeRecord({ url: homeUrl, name: json.name || "Layout", layers }, layer.id);
      storage.set(`arail.moduleHome:${url}`, home);
      return home;
    } catch {
      return null;
    }
  }

  /** Where the choice of layers of this layout (or of the one at `url`) is kept (it is no change of the layout). */
  _layersKey(url = this.layoutUrl) {
    return `arail.layers:${url}`;
  }

  /** The layer ids the layout had when its choice of layers was saved (to add those it gains later). */
  _layersKnownKey() {
    return `arail.layersKnown:${this.layoutUrl}`;
  }

  /** Load a layout into the world; on an error the previous layout stays loaded and the error is thrown. */
  async _applyLayout(json) {
    const plugins = ARail.layoutPlugins(json); // also those of layers that are off
    if (plugins.length) {
      const errors = await ARail.loadPlugins(plugins, this.layoutUrl || location.href);
      if (errors.length) toast(`Plugins could not be loaded: ${errors.join("; ")}`, 8000);
      addTexts(); // the plugins' texts in other languages
    }
    const problems = ARail.validateLayout(json, this.world.registry);
    const settings = { ...this.world.settings, ...storage.get("arail.settings", {}) };
    this.editor.reset();
    this.inspector?.reset();
    this.crossfade(); // another layout or other modules: the stage fades over
    const previous = this.world.toJSON();
    try {
      this.world.load(json);
    } catch (err) {
      this.world.load(previous);
      throw err;
    } finally {
      Object.assign(this.world.settings, settings);
      this.tracker = new ARail.PlaneTracker(this.world.map);
      this.applyDictionary();
      this.showLayoutName();
      this.flyover.layoutChanged();
      this.renderPanel(this.activeTab);
      this.sizeCanvas(); // view.extend_below of this layout
      this.redetect();
    }
    if (problems.length) console.warn("Layout problems:", problems);
  }

  async importLayout(text, name) {
    let json;
    try {
      json = JSON.parse(text);
    } catch (err) {
      toast(`${name} is not valid JSON: ${err.message}`);
      return;
    }
    if (!ARail.isLayout(json)) {
      toast(`${name} is not an ARail layout file (expected "format": "${ARail.LAYOUT_FORMAT}"). Nothing was changed.`, 7000);
      return;
    }
    this.flushSave();
    try {
      await this._applyLayout(json);
    } catch (err) {
      toast(`${name} could not be loaded: ${err.message}. Nothing was changed.`, 7000);
      return;
    }
    const problems = ARail.validateLayout(json, this.world.registry);
    this.saveLayout();
    toast(problems.length ? `Layout loaded with warnings: ${problems[0]}` : `Layout “${this.world.layout.name}” loaded.`);
  }

  async resetLayout() {
    this.cancelSave();
    storage.remove(this._layoutKey());
    storage.remove(this._layoutBaseKey());
    const on = this.layersOn();
    await this._applyLayout(ARail.withLayers(this.originalLayout || {}, on));
    this._editBase = { file: ARail.layoutHash(this.originalLayout || {}), stamp: ARail.layoutStamp(this.world.toJSON()) };
    toast("Layout reset to the original file.");
  }

  /** Save the layout in this browser (shortly after the last change). */
  saveLayout() {
    clearTimeout(this._saveTimer);
    const key = this._layoutKey(), baseKey = this._layoutBaseKey(), base = this._editBase; // the layout being edited now, even if another one is loaded meanwhile
    this._pendingSave = () => {
      this._pendingSave = null;
      storage.set(key, this.world.toJSON());
      // the file the edits are made from, for its updates (none known: as before, nothing kept)
      if (base) storage.set(baseKey, base);
    };
    this._saveTimer = setTimeout(this._pendingSave, 300);
  }

  /** Save a pending change now (before another layout is loaded). */
  flushSave() {
    clearTimeout(this._saveTimer);
    this._pendingSave?.();
  }

  cancelSave() {
    clearTimeout(this._saveTimer);
    this._pendingSave = null;
  }

  savePrefs() {
    storage.set("arail.display", this.display);
    const { labels, stopBoards, trails, spaceCircles, showTracks, feedVehicles, lighting, peopleColour, coverMarkers, trackSystems } = this.world.settings;
    // where a train may run belongs to that train: not kept
    storage.set("arail.settings", { labels, stopBoards, trails, spaceCircles, showTracks, feedVehicles, lighting, peopleColour, coverMarkers, trackSystems: trackSystems === "compatibility" ? "" : trackSystems });
  }

  /**
   * Show the app in another language (Settings → View → Language), kept on this device: the page's markup,
   * the panel, the HUD and an open card are made again.
   * @param {string} lang
   */
  changeLanguage(lang) {
    // the control that chose it (Settings → View → Language) keeps the focus in the panel made again
    const focused = document.activeElement?.id;
    setLanguage(lang, { keep: true });
    this.showLayoutName();
    this.renderPanel(this.activeTab);
    this.speed.render();
    this._syncFullscreen();
    this.flyover.syncView();
    if (focused) document.getElementById(focused)?.focus();
    this.updateHud();
    this.inspector.render();
    toast(lang === "de" ? "Die App ist jetzt auf Deutsch. Was noch nicht übersetzt ist, bleibt Englisch." : "The app is in English now.");
  }

  /** The language the app is shown in ("en", "de"). */
  get language() {
    return i18n.lang;
  }

  showLayoutName() {
    const on = this.world.layers().filter((l) => l.enabled).map((l) => tr(l.name));
    $("#layoutName").textContent = [tr(this.world.layout.name), ...on].join(" · ");
    document.title = `${tr(this.world.layout.name)} · ${tr("ARail App")}`;
  }

  /** Follow a traveller of the journeys with the flyover's camera (it opens the flyover). */
  followTraveller(id) {
    const sim = ARail.journeysOf(this.world);
    if (!sim) return;
    sim.selected = id;
    if (!this.flyover.active) this.flyover.enter();
    this.flyover.follow(() => sim.positionOf(id));
  }

  /**
   * Set up the marker detector for the layout: its marker type and number of codes (a locked
   * marker map needs only the codes up to its highest ID, see MarkerMap.detectionCodes). Call it
   * again when the map is locked or unlocked or its moving markers change, with `keepType`: a
   * marker type that was detected automatically is then kept.
   * @param {{keepType?: boolean}} [options]
   */
  applyDictionary({ keepType = false } = {}) {
    if (!this.detector) return;
    const { dictionary: d, rolling: r } = this.world.layout.markers;
    const codes = this.world.map.detectionCodes(this.world.layout.markers.codes);
    const found = keepType && d === "auto" ? this.detector.selected?.name ?? null : null;
    // rolling-stock tags (markers.rolling): a second marker family, read in the same pass
    const rolling = r ? { dictionary: r.dictionary, codes: r.codes, maxBitErrors: r.max_bit_errors } : null;
    if (this.detector.codes !== codes || JSON.stringify(this.detector.rollingOptions ?? null) !== JSON.stringify(rolling)) {
      try {
        this.detector = new ARail.MarkerDetector({ dictionary: "ARUCO", codes, rolling });
      } catch (err) {
        toast(`Marker detection could not be set up for ${codes} codes: ${err.message}`);
      }
    }
    // the small tags need a sharper image
    if (rolling) this.procMax = Math.max(this.procMax, PROC_RANGE_ROLLING[0]);
    try {
      this.detector.setDictionary(d === "auto" ? found : d);
    } catch {
      toast(`Unknown marker type “${d}”; detecting automatically.`);
      this.detector.setDictionary(null);
    }
  }

  /* ---------------------------------------------------------------- sources */

  /**
   * @param {{track?: boolean, known?: boolean}} [options] track: false shows a photo without looking for
   *   its markers (a photo of the photo tour without a digital layer: `source.untracked`); known: a picture
   *   the app comes with for its layout (a photo of the tour, a layout's own photo or clip), in which the
   *   layout is found (`source.registered` at once)
   */
  setSource(el, kind, nw, nh, name, objectUrl = null, { track = true, known = false } = {}) {
    // in the flyover the new source is shown when leaving it (that fades over then)
    if (!this.flyover.active) this.crossfade();
    const old = this.source;
    if (old?.kind === "live" && kind !== "live") this.stopLive();
    const s = Math.min(1, (kind === "image" ? this.sourceMax.image : this.sourceMax.video) / Math.max(nw, nh));
    // registered: the layout is found in it, so that in full screen it fills the screen (fillsScreen): a
    // photo the app comes with (`known`: a photo of the tour with a digital layer, a layout's own photo) at
    // once, without a jump from one photo to the next, until its one look for markers finds none; any other
    // (a clip, a file of one's own, an image of a link) once it is tracked (_registered)
    this.source = { el, kind, nw, nh, w: Math.round(nw * s), h: Math.round(nh * s), name, objectUrl, untracked: !track, registered: track && known && kind === "image" };
    if (old && old.el !== el) this._release(old);
    // in the flyover the canvas belongs to the virtual camera: the new source is shown when leaving it
    if (!this.flyover.active) this.sizeCanvas();
    this.camera.setSize(this.source.w, this.source.h);
    this.tracker.reset();
    this.detections = {};
    this.rollingDetections = {};
    ARail.terminalOf(this.world)?.forgetObservations();
    if (this.world.layout.markers.dictionary === "auto") this.detector?.setDictionary(null);
    // the frames of a video are searched once each, in the worker (started with the first video)
    this.videoDetection.reset();
    this.videoDetection.watch(kind === "image" ? null : el);
    if (kind !== "image") this.videoDetection.start(this.detector);
    this.setFrozen(false);
    $("#emptyStage").hidden = true;
    this.canvas.hidden = false;
    this.fitCanvas();
    if (kind === "image") this.redetect();
  }

  /**
   * Load an image as the source. A source requested later wins, even if it loads faster.
   * @param {string} src URL
   * @param {string} name shown in the app
   * @param {string | null} [objectUrl] object URL to revoke when the source is replaced
   * @param {{track?: boolean, known?: boolean}} [options] track: false shows it without looking for markers;
   *   known: a picture the app comes with for its layout (see setSource)
   * @returns {Promise<boolean>} once it is shown (true), or not: another source was asked for, or it failed
   */
  loadImage(src, name, objectUrl = null, { track = true, known = false } = {}) {
    const token = ++this._loadToken;
    const img = new Image();
    img.crossOrigin = "anonymous"; // images from other sites must allow it, or the canvas cannot be read
    return new Promise((resolve) => {
      img.onload = () => {
        const current = token === this._loadToken;
        if (current) this.setSource(img, "image", img.naturalWidth, img.naturalHeight, name, objectUrl, { track, known });
        else if (objectUrl) URL.revokeObjectURL(objectUrl);
        resolve(current);
      };
      img.onerror = () => {
        if (token === this._loadToken) toast(`The image ${name} could not be loaded.`);
        resolve(false);
      };
      img.src = src;
    });
  }

  /** @param {{known?: boolean}} [options] known: a clip the app comes with for its layout (see setSource) */
  loadVideo(url, name, stream = null, objectUrl = null, { known = false } = {}) {
    const token = ++this._loadToken;
    const v = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.loop = !stream;
    v.setAttribute("playsinline", "");
    if (stream) v.srcObject = stream;
    else v.src = url;
    v.onloadedmetadata = () => {
      if (token !== this._loadToken) return this._release({ el: v, kind: stream ? "live" : "video", objectUrl });
      this.setSource(v, stream ? "live" : "video", v.videoWidth, v.videoHeight, name, objectUrl, { known });
      if (this.flyover.active && !stream) {
        this.flyover.resumeVideoOnLeave(); // shown (and played) when leaving the flyover
        return;
      }
      v.play().catch(() => toast("The video cannot be played here. Take a photo instead."));
    };
    v.onerror = () => token === this._loadToken && toast("The video cannot be played here. Take a photo instead.");
  }

  /**
   * A photo or video chosen in Settings → View → Image source (a file, or one the device's camera app
   * just took): shown at once, in the camera view.
   * @param {HTMLInputElement} input
   */
  openSourceFile(input) {
    const f = input.files && input.files[0];
    input.value = "";
    if (!f) return;
    this.flyover.leave(); // show what was just chosen
    const url = URL.createObjectURL(f);
    if (f.type.startsWith("video")) this.loadVideo(url, f.name, null, url);
    else this.loadImage(url, f.name, url);
  }

  /** Can the live camera be opened here (a browser with a camera, over https)? */
  get liveAvailable() {
    return !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
  }

  /** The live camera, chosen in Settings → View → Image source: shown at once, in the camera view. */
  openLive() {
    this.flyover.leave();
    this.startLive();
  }

  /** Stop a source that is replaced: camera stream, video decoding, object URL. */
  _release(src) {
    if (src.kind !== "image") {
      const v = src.el;
      v.onloadedmetadata = v.onerror = null;
      v.srcObject?.getTracks?.().forEach((t) => t.stop());
      v.pause();
      v.srcObject = null;
      v.removeAttribute("src");
      v.load();
    }
    if (src.objectUrl) URL.revokeObjectURL(src.objectUrl);
  }

  async startLive() {
    if (this._startingLive) return;
    this._startingLive = true;
    try {
      this.stopLive(); // phones cannot open the camera twice
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
      });
      this.loadVideo(null, "Live camera", stream);
      this._wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
    } catch (err) {
      toast(`No access to the camera: ${err.message}. Allow camera access, or use “Take photo”.`, 7000);
    } finally {
      this._startingLive = false;
    }
  }

  stopLive() {
    if (this.source?.kind === "live") this.source.el.srcObject?.getTracks().forEach((t) => t.stop());
    this._wakeLock?.release?.().catch(() => {});
    this._wakeLock = null;
  }

  setFrozen(on) {
    this.frozen = on && !!this.source && this.source.kind !== "image";
    const btn = $("#btnFreeze");
    btn.hidden = !this.source || this.source.kind === "image" || this.flyover.active;
    btn.setAttribute("aria-pressed", this.frozen ? "true" : "false");
    if (this.source?.kind === "video") this.frozen ? this.source.el.pause() : this.source.el.play().catch(() => {});
    if (this.frozen && this.source) {
      // keep a still copy of the current frame
      const still = document.createElement("canvas");
      still.width = this.source.w;
      still.height = this.source.h;
      // the frame shown, with its pose (the frame searched last)
      still.getContext("2d").drawImage(this.videoDetection.picture(this.source), 0, 0, still.width, still.height);
      this.frozenFrame = still;
    } else this.frozenFrame = null;
  }

  showEmpty(text) {
    const el = $("#emptyStage");
    el.textContent = tr(text);
    el.hidden = false;
  }

  /**
   * The canvas for the source: the photo or video, and below it the share of its height that the
   * layout extends the picture by (`view.extend_below`, not for the live camera). The camera stays
   * the source's, so the virtual parts of the layout in front of the table are drawn below it. In
   * full screen a picture with virtual surroundings (`fillsScreen`) fills the screen: the canvas takes
   * the screen's shape, the picture in its middle (`pictureAt`), and the bands above and below it (or at
   * its sides) show the lab around it as its camera sees it.
   */
  sizeCanvas() {
    const s = this.source;
    if (!s || this.flyover.active) return;
    const below = s.kind === "live" ? 0 : Math.round(s.h * ARail.extendBelowOf(this.world.layout));
    let W = s.w, H = s.h + below, x = 0, y = 0;
    if (this.fillsScreen()) {
      const aspect = $("#stageWrap").clientWidth / Math.max(1, window.innerHeight);
      if (W / H < aspect) {
        const wide = Math.round(H * aspect);
        x = Math.round((wide - W) / 2);
        W = wide;
      } else {
        const tall = Math.round(W / aspect);
        y = Math.round((tall - H) / 2);
        H = tall;
      }
    }
    this.pictureAt = { x, y };
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
      this.fitCanvas();
    }
  }

  /**
   * Does the picture fill the screen around it with its virtual surroundings? In full screen, a photo
   * or video the layout was found in (a digital layer: `registered`), not the live camera, nor a photo
   * only, nor a picture of one's own the layout finds no markers in.
   */
  fillsScreen() {
    const s = this.source;
    return !!document.fullscreenElement && !!s && !s.stale && !s.untracked && s.kind !== "live" && !!s.registered;
  }

  /**
   * Whether the layout is found in the picture shown: in full screen a picture it is found in fills the
   * screen. Found once is enough (a video keeps it when its markers are hidden for a moment); a still
   * photo, looked at once (`redetect`), is not found when its markers are not, also one the app comes with
   * (a layout from a link whose own photo does not track keeps its shape).
   * @param {boolean} [found] the layout was found (default: the tracker has a pose)
   */
  _registered(found = !!this.tracker.state.H) {
    const s = this.source;
    if (!s || s.registered === found || (!found && s.kind !== "image")) return;
    s.registered = found;
    this.sizeCanvas();
  }

  /** Fit the canvas into the stage while keeping its aspect ratio (the flyover fills the stage). */
  fitCanvas() {
    if (this.flyover?.active) return this.flyover.resize();
    const wrap = $("#stageWrap");
    const W = this.canvas.width, H = this.canvas.height;
    const maxW = wrap.clientWidth;
    const maxH = document.fullscreenElement ? window.innerHeight : pageLayout() === "side" ? wrap.clientHeight : stageMaxHeight();
    const k = Math.min(maxW / W, maxH / H);
    this.canvas.style.width = `${Math.floor(W * k)}px`;
    this.canvas.style.height = `${Math.floor(H * k)}px`;
  }

  /**
   * The current camera pose: homography layout (mm) -> canvas (px) and its inverse. From the
   * virtual camera in the flyover, else from the marker tracking (H is null while not tracked).
   * @returns {{H: number[] | null, Hinv: number[] | null}}
   */
  pose() {
    return this.flyover.active ? this.flyover.pose() : this.tracker.state;
  }

  /**
   * Layout point (mm) under a pointer event, or null (layout not tracked; the sky of the flyover): on
   * what lies there, a raised table module or a bridge (core/elevation.js), as drawn in the last frame.
   */
  eventToLayout(e) {
    const c = this.canvas, r = c.getBoundingClientRect();
    const u = ((e.clientX - r.left) * c.width) / r.width, v = ((e.clientY - r.top) * c.height) / r.height;
    if (this.flyover.active) return this.flyover.surfacePoint(u, v);
    const Hinv = this.tracker.state.Hinv;
    if (!Hinv) return null;
    const view = this.lastView;
    if (view && view.sourceH === this.tracker.state.H) return ARail.surfacePoint(this.world, view, [u, v]);
    const p = ARail.applyH(Hinv, [u - this.pictureAt.x, v - this.pictureAt.y]);
    return p.every(Number.isFinite) ? p : null;
  }

  /** Is the grid shown? Always in the flyover, in the camera view only if chosen (Settings → View). */
  gridVisible() {
    return this.flyover.active || !!this.display.gridInCamera;
  }

  /** Canvas pixels per CSS pixel (line widths and fonts). */
  px() {
    return Math.max(1, this.canvas.width / Math.max(1, this.canvas.clientWidth));
  }

  /** Detect markers in a still image once, at high resolution. */
  redetect() {
    if (!this.source || !this.detector || this.source.stale || this.source.untracked) return;
    if (this.source.kind !== "image") return; // video frames are processed continuously
    const { el, nw, nh } = this.source;
    toast("Looking for markers…", 1500, { minor: true }); // e.g. "Your changes to this layout were restored" stays
    setTimeout(() => {
      if (this.source?.el !== el || this.source.stale) return;
      const s = Math.min(1, 2000 / Math.max(nw, nh));
      const pw = Math.round(nw * s), ph = Math.round(nh * s);
      this.proc.width = pw;
      this.proc.height = ph;
      this.pctx.drawImage(el, 0, 0, pw, ph);
      try {
        this._detect(this.pctx.getImageData(0, 0, pw, ph), this.source.w / pw);
      } catch (err) {
        toast(`The image cannot be analysed: ${err.message}`, 7000);
        return;
      }
      const st = this.tracker.update(this.detections, this.clock, this.camera, { still: true });
      // a still photo is looked at once: the layout found in it or not decides whether it fills the screen
      this._registered(!!st.H);
      this._observeRolling(true);
      const n = Object.keys(this.detections).length;
      if (!n) toast("No markers found. Get closer, look from above at an angle, use good light, and check the marker type in Build → Layout.", 7000);
      else if (!st.H) toast(`${n} markers found, but none of them is in the marker map of this layout.`, 6000);
      this.world.objectChanged(null);
      this.updateHud();
    }, 30);
  }

  /**
   * The markers of the video: those of the frame searched last are applied (from the worker), and a new
   * frame of the video is searched when there is one and none is being searched (VideoDetection).
   */
  _processVideo() {
    const { el, nw, nh } = this.source, vd = this.videoDetection;
    if (el.readyState < 2 || !this.detector) return;
    const taken = vd.take(this.source, this.detector);
    if (taken) this._applyVideoMarkers(taken);
    if (!vd.wanted()) return;
    const s = Math.min(1, this.procMax / Math.max(nw, nh));
    const pw = Math.round(nw * s), ph = Math.round(nh * s);
    // the frame's pixels, when they are read on the main thread
    const read = () => {
      if (this.proc.width !== pw || this.proc.height !== ph) {
        this.proc.width = pw;
        this.proc.height = ph;
      }
      this.pctx.drawImage(el, 0, 0, pw, ph);
      return this.pctx.getImageData(0, 0, pw, ph);
    };
    let found;
    try {
      found = vd.search(this.source, { w: pw, h: ph }, this.detector, read);
    } catch (err) {
      if (!this._detectError) toast(`The video cannot be analysed: ${err.message}`, 7000);
      this._detectError = true;
      return;
    }
    if (found) this._applyVideoMarkers(found);
  }

  /**
   * The markers of a frame of the video: the pose, the layout found in it, the wagons' tags; the size the
   * frames are searched at follows the time a search takes (45 ms and more: smaller, below 20 ms: larger).
   * @param {{markers: object, rolling: object, ms: number, selected?: string | null}} found
   */
  _applyVideoMarkers(found) {
    this.detections = found.markers;
    this.rollingDetections = found.rolling;
    if (found.selected) this.videoDetection.adopt(this.detector, found.selected);
    const ms = found.ms;
    const [lo, hi] = this.detector.rolling ? PROC_RANGE_ROLLING : PROC_RANGE;
    this.procMax = ms > 45 ? Math.max(lo, this.procMax * 0.9) : ms < 20 ? Math.min(hi, this.procMax * 1.05) : this.procMax;
    this.tracker.update(this.detections, this.clock, this.camera);
    this._registered();
    this._observeRolling(false);
  }

  /** Find the markers in an image: the layout's markers and (with `detectAll`) the rolling-stock tags. */
  _detect(imageData, scale) {
    if (typeof this.detector.detectAll === "function") {
      const found = this.detector.detectAll(imageData, scale);
      this.detections = found.markers;
      this.rollingDetections = found.rolling || {};
    } else {
      this.detections = this.detector.detect(imageData, scale);
      this.rollingDetections = {};
    }
  }

  /**
   * Model wagons: the rolling-stock tags of this frame, lifted to their deck height, go to the
   * terminal. Without a camera pose they go without a pose: they keep a known wagon held.
   */
  _observeRolling(still) {
    const term = ARail.terminalOf(this.world);
    if (!term?.rollingConfig() || typeof this.tracker.liftMarkers !== "function") return;
    const tags = this.tracker.liftMarkers(this.rollingDetections, this.camera, (id) => term.tagHeight(id));
    if (!this.tracker.H) for (const id of Object.keys(this.rollingDetections)) tags[id] ??= { center: null, heading: null, edge_mm: null };
    term.observe(tags, this.clock, { still });
  }

  /* ---------------------------------------------------------------- frame loop */

  frame(dt) {
    this.clock += dt;
    if (dt > 0) this.fps = 0.9 * this.fps + 0.1 / Math.max(dt, 1e-3);
    const fly = this.flyover.active;
    if (!fly && this.source && this.source.kind !== "image" && !this.frozen && !this.source.stale) this._processVideo();
    if (this.feed?.tick) this.feed.tick(dt);
    this.world.step(dt);
    if (fly) this.flyover.step(dt);
    this.render();
  }

  render() {
    if (this.flyover.active) return this.flyover.render();
    this.lastView = null;
    const { ctx, source } = this;
    if (!source || source.stale) return;
    const W = this.canvas.width, Hc = this.canvas.height, { x: ox, y: oy } = this.pictureAt;
    const { H: Hs } = this.pose();
    // the picture on a larger canvas (view.extend_below, full screen): the virtual lab around it
    const shifted = !!(ox || oy), camera = shifted ? shiftedCamera(this.camera, ox, oy, W, Hc) : this.camera;
    const H = shifted && Hs ? shiftedH(Hs, ox, oy) : Hs;
    const labelScale = Math.min(1, Math.max(0.72, this.canvas.clientWidth / 1000));
    const view = H ? new ARail.View({ ctx, camera, H, scale: this.world.scale, px: this.px(), opacity: this.display.opacity * this.fade, time: this.world.time, labelScale, translate: tr, pulse: pulse() }) : null;
    if (W > source.w || Hc > source.h) {
      // the floor (the band of view.extend_below, as ever); filling the screen also the sky and, around a
      // still photo, the real table going on: the layout's orthophoto, as in the flyover
      const filling = this.fillsScreen();
      this._drawSurroundings(ctx, filling ? view?.pose ?? null : null, camera.intrinsics);
      if (filling && view && source.kind === "image") this._drawOrthoAround(ctx, view);
    }
    // behind a covered photo's transparent parts: the floor, as below the photo
    if (source.kind === "image") {
      ctx.fillStyle = SKY.floorNear;
      ctx.fillRect(ox, oy, source.w, source.h);
    }
    ctx.drawImage(this.frozenFrame || this.videoDetection.picture(source), ox, oy, source.w, source.h);
    if (view) {
      view.sourceH = Hs; // the tracker's homography (photo px): picking compares it
      view.placed.push(...this.hudRects); // the labels keep clear of the HUD
      if (this.display.gridInCamera) drawGrid(view, this._cameraGridBounds(), this.world.layout.grid.size_mm, { onImage: true });
      if (this.world.settings.coverMarkers) this._drawMarkerCovers(view);
      this.world.draw(view, { selected: this.showing("build") ? this.editor.selected : null });
      this.editor.drawOverlay(ctx, view);
      this.terminal?.drawOverlay(ctx, view);
      this.lastView = view;
      this.interaction.drawFocus(ctx, view);
      this.inspector.drawOverlay(ctx, view);
      // where the camera of this picture stood: the flyover can start there (also while the
      // layout loads again with other modules and the markers are looked for anew)
      const pv = (this.photoView ||= {});
      Object.assign(pv, { el: source.el, pose: view.pose, focal: this.camera.intrinsics.fy, height: this.camera.height });
    }
    if (this.display.markers) {
      ctx.save();
      ctx.translate(ox, oy); // the markers found are in the photo's pixels
      this._drawMarkers(ctx);
      ctx.restore();
    }
  }

  /**
   * The layout's orthophoto (view.ortho) on the table around a still photo on a larger canvas, under
   * the photo, so that the real table goes on beyond its edges; drawn once for each pose.
   */
  _drawOrthoAround(ctx, view) {
    const o = ARail.orthoOf(this.world.layout), entry = o && this.flyover.orthophoto();
    if (!entry) return;
    const c = this.canvas, key = `${view.H.map((v) => v.toPrecision(8)).join(",")}|${c.width}x${c.height}|${o.bounds_mm.join(",")}|${entry.url}`;
    const cache = (this._orthoAround ||= { canvas: document.createElement("canvas"), key: null });
    if (cache.key !== key) {
      cache.canvas.width = c.width;
      cache.canvas.height = c.height;
      const g = cache.canvas.getContext("2d");
      g.clearRect(0, 0, c.width, c.height);
      drawGroundImage(g, view, entry.img, o.bounds_mm, entry.levels, 0.5);
      cache.key = key;
    }
    ctx.drawImage(cache.canvas, 0, 0);
  }

  /**
   * The lab around the picture where the canvas is larger than it (view.extend_below, full screen):
   * the floor of the flyover, and the sky above the horizon of the picture's camera where that lies on
   * the canvas (its pose and intrinsics in canvas px; without a pose, the floor).
   */
  _drawSurroundings(ctx, pose, K) {
    const W = this.canvas.width, H = this.canvas.height;
    ctx.fillStyle = SKY.floorNear; // the lab floor of the flyover
    ctx.fillRect(0, 0, W, H);
    // the horizon: the pixels whose rays run parallel to the table (n · ray = 0), the sky above it
    const n = pose?.n;
    if (!n || !(n[1] < -1e-6)) return;
    const at = (u) => K.cy - (K.fy * (n[2] + (n[0] * (u - K.cx)) / K.fx)) / n[1];
    const yl = at(0), yr = at(W), low = Math.max(yl, yr);
    if (!(low > 0)) return;
    const sky = ctx.createLinearGradient(0, 0, 0, low);
    sky.addColorStop(0, SKY.top);
    sky.addColorStop(1, SKY.horizon);
    ctx.fillStyle = sky;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(W, 0);
    ctx.lineTo(W, Math.min(H, yr));
    ctx.lineTo(0, Math.min(H, yl));
    ctx.closePath();
    ctx.fill();
  }

  /**
   * Grey plates over the markers of the map, each with its number painted on it (Settings → View → Show →
   * Cover the markers, world setting `coverMarkers`): the stickers disappear from the picture. A
   * plate covers the marker and its white paper (1.6 times the marker's size); it lies on the
   * table, under the virtual objects. A marker under a raised table module needs none: the module
   * covers it.
   */
  _drawMarkerCovers(view) {
    const map = this.world.map, el = this.world.elevation.sync(), fill = ARail.grey(0.62), stroke = ARail.grey(0.5), textColour = ARail.grey(0.93);
    for (const id of map.ids()) {
      const e = map.get(id), s = map.sizeOf(id);
      if (e && !(el.ground(e.x, e.y) > 0.5)) view.plate([e.x, e.y], e.theta, 1.6 * s, 1.6 * s, { fill, stroke, text: String(id), textColour, textSize: 0.7 * s, order: -60 });
    }
  }

  /** Where the grid is drawn over the camera image: around the markers, objects and table modules. */
  _cameraGridBounds() {
    const b = ARail.defaultTableBounds(this.world, 200) || [-500, -300, 500, 300];
    for (const o of this.world.objects) {
      if (o.type !== "tabletop" || !o.geometry) continue;
      for (const p of o.geometry.footprint) {
        b[0] = Math.min(b[0], p[0] - 200);
        b[1] = Math.min(b[1], p[1] - 200);
        b[2] = Math.max(b[2], p[0] + 200);
        b[3] = Math.max(b[3], p[1] + 200);
      }
    }
    return b;
  }

  _drawMarkers(ctx) {
    const px = this.px();
    const used = new Set(this.tracker.state.used);
    for (const [id, c] of Object.entries(this.detections)) {
      ctx.beginPath();
      c.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.lineWidth = 2 * px;
      ctx.strokeStyle = used.has(Number(id)) ? ARail.OVERLAY.tracked : ARail.OVERLAY.selection;
      ctx.stroke();
      const cx = c.reduce((s, p) => s + p[0], 0) / 4, cy = c.reduce((s, p) => s + p[1], 0) / 4;
      ctx.font = `700 ${13 * px}px ${ARail.FONT}`;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.textAlign = "center";
      ctx.fillText(id, cx, cy - 12 * px);
    }
    // rolling-stock tags: dashed, with wagon and slot (W3·1)
    const stride = this.world.layout.markers.rolling?.stride ?? 4;
    ctx.save();
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.strokeStyle = ctx.fillStyle = ARail.OVERLAY.tracked;
    ctx.lineWidth = 2 * px;
    ctx.font = `700 ${12 * px}px ${ARail.FONT}`;
    ctx.textAlign = "center";
    for (const [id, c] of Object.entries(this.rollingDetections)) {
      ctx.beginPath();
      c.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      ctx.closePath();
      ctx.stroke();
      const { number, slot } = ARail.decodeTag(Number(id), stride);
      const cx = c.reduce((s, p) => s + p[0], 0) / 4, cy = c.reduce((s, p) => s + p[1], 0) / 4;
      ctx.fillText(`W${number}·${slot}`, cx, cy - 10 * px);
    }
    ctx.restore();
  }

  /**
   * The chips on the stage say only what needs attention (no image, no markers, a photo without a
   * digital layer, disruptions, recording); Pause and the speed are in its upper right corner.
   */
  updateHud() {
    const st = this.tracker.state, chips = [];
    if (this.flyover.active) {
      // the stage's buttons show the view
    } else if (!this.source) chips.push(["warn", "No image yet"]);
    else if (this.source.untracked) {
      // a photo of the photo tour without a digital layer: its chip says so (TourNav.hudChips)
    } else if (st.holding) chips.push(["warn", "Markers hidden · holding position"]);
    else if (!st.H && st.visible.length) chips.push(["warn", `Markers ${st.visible.join(", ")} seen, ${this.world.map.locked ? "none in the locked marker map" : "none known yet"}`]);
    else if (!st.H) chips.push(["bad", "No markers in view"]);
    // a quiet disruption without a message (a story's train holding its track) is none to speak of
    const disrupted = this.world.disruptions.active.filter((d) => !d.def.quiet || d.def.effects?.(d, null, this.world)?.messages?.length).length;
    if (disrupted) chips.push(["bad", `${disrupted} disruption${disrupted > 1 ? "s" : ""}`]);
    if (this.tourNav && !this.flyover.active) chips.unshift(...this.tourNav.hudChips());
    if (this.recorder) chips.push(["bad", "Recording"]);
    // the clock with the weekday and the weather, when the layout or a scenario has a date or a
    // weather: "Sun 6 Dec · 15:46 · −2 °C · snow"
    const clock = this.world.clock, weather = this.world.weather.describe();
    if (clock.date != null || weather) chips.push(["info weather", [clock.dateLabel(), clock.label(), weather].filter(Boolean).join(" · ")]);
    this.speed.update();
    this.flyover.syncView(); // the camera view is named after its source
    this._syncTour();
    this.tourNav?.sync();
    const hud = $("#hud");
    morph(hud, chips.map(([k, t]) => h("span", { class: `chip ${k}` }, t)));
    // the labels keep clear of the chips and of the buttons on the stage (a label pulled in at the top
    // edge of the picture, a depot's board out of view, goes below the chips; a stop board under a
    // button becomes a badge)
    const c = this.canvas.getBoundingClientRect(), s = this.canvas.width / Math.max(1, c.width);
    const controls = document.querySelectorAll("#tour:not([hidden]) .tour-view, #tour:not([hidden]) .tour-step, #simClock, .stage-tools .btn, #flyNav:not([hidden]) .btn");
    this.hudRects = [...hud.children, ...controls].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => ({ x: (r.left - c.left) * s, y: (r.top - c.top) * s, w: r.width * s, h: r.height * s }));
  }

  /* ---------------------------------------------------------------- recording */

  toggleRecording() {
    // Settings → View may be rendered anew while recording: always use the current button
    const setPressed = (on) => $("#btnRecord")?.setAttribute("aria-pressed", on ? "true" : "false");
    if (this.recorder) {
      this.recorder.stop();
      return;
    }
    if (!this.canvas.captureStream || !window.MediaRecorder) return toast("Recording is not supported by this browser.");
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(this.canvas.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 6e6 } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      this.recorder = null;
      setPressed(false);
      const blob = new Blob(chunks, { type: "video/webm" });
      const url = URL.createObjectURL(blob);
      const a = h("a", { href: url, download: `arail-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.webm` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast("Recording saved.");
    };
    rec.start(1000);
    this.recorder = rec;
    setPressed(true);
    toast("Recording… press the button again to stop.");
  }
}

/** What is kept of the home of a module that is a layout of its own: its address, name and modules. */
function moduleHomeRecord(home, module) {
  const modules = home.layers.map(({ id, name, description, exclusive, layout, simulations }) => ({
    id, name, description, exclusive, layout: layout ?? null,
    // the types of the simulations the module adds (world.layers() has them already; a layout file's layers have the entries)
    simulations: (simulations || []).map((s) => (typeof s === "string" ? s : s.patch === true ? null : s.type)).filter(Boolean),
  }));
  return { url: home.url, name: home.name, module, modules };
}

