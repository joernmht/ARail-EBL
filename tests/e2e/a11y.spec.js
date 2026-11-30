// Accessibility checks (axe-core, WCAG 2.2 AA rules) of the published pages, in light and dark mode.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openCase, openModules, openSettingsPart } from "./ui.js";

const PAGES = [
  ["project page", "/"],
  ["how it works", "/how/"],
  ["marker sheets", "/markers/"],
  ["app, Overview", "/app/?layout=../layouts/ebl-lab.json#overview"],
  ["app, Settings: view", "/app/?layout=../layouts/ebl-lab.json#view"],
  ["app, Interaction: the Introduction (the app's start)", "/app/?layout=../layouts/ebl-neustadt.json"],
  ["app, Interaction: the examples", "/app/?layout=../layouts/ebl-neustadt.json#examples"],
  ["app, Interaction: the Sandbox (#modules)", "/app/?layout=../layouts/ebl-neustadt.json#modules"],
  ["app, Interaction: a case whose module is off", "/app/?layout=../layouts/ebl-neustadt.json#evu-disruption"],
  ["app, Build panel", "/app/?layout=../layouts/ebl-lab.json#build"],
  ["app, Settings: simulation", "/app/?layout=../layouts/ebl-lab.json#simulate"],
  ["app, Disruptions panel", "/app/?layout=../layouts/ebl-lab.json#disrupt"],
  ["app, Settings: control system", "/app/?layout=../layouts/ebl-lab.json#control"],
  ["app, Terminal panel", "/app/?layout=../layouts/container-terminal.json#terminal"],
  ["app, Interaction: the loading task with its work orders", "/app/?layout=../layouts/ebl-container-train.json&layers=task#terminal"],
  ["app, Railway undertaking: Operations", "/app/?layout=../layouts/ebl-neustadt.json&layers=plan#evu-operations"],
  ["app, Infrastructure: Operations", "/app/?layout=../layouts/ebl-neustadt.json&layers=plan#infra-operations"],
  ["app, Operations: the operations story", "/app/?layout=../layouts/ebl-neustadt.json&layers=operations#ops"],
  ["app, Infrastructure: the maintenance story", "/app/?layout=../layouts/ebl-neustadt.json&layers=infrastructure#infra"],
  ["app, Journeys: the journeys story", "/app/?layout=../layouts/ebl-neustadt.json&layers=journeys#journeys"],
  ["game page, the title screen", "/game/"],
  ["game page, Overview", "/game/#overview"],
  ["signaller's game", "/game/signaller/"],
  ["German mode, the signal box", "/game/german/"],
  ["German mode, the container terminal", "/game/german/?game=terminal"],
  ["EBL tests", "/game/exam/"],
  ["EBL tests, a question", "/game/exam/?test=bahnsteigkarte"],
  ["EBL tests, the check of a ticket", "/game/exam/check/#WyIxIiwiQiIsIkxlcmNoZSBTcGVybGluZyIsIjIwMjYtMTEtMzAiLDExLDEyLCIyRFhMNVoiXQ.NZSUG4Q5886ED2VU"],
  ["role catalogue", "/game/roles/#role-signaller-relay"],
  ["career planner", "/game/career/#aim=signaller-relay"],
  ["big game, the missions", "/game/play/"],
  ["big game, a mission chosen with its seats", "/game/play/?mission=neustadt-morning"],
  ["logbook, empty", "/game/logbook/"],
  ["marker sheets, deck cards", "/markers/?kind=rolling"],
  ["photo map", "/lab-map/"],
  ["plan documents", "/plan/"],
  ["builder", "/builder/?layout=../layouts/ebl-lab.json"],
  ["live AR page, settings open", "/live/?source=demo#settings"],
  ["404 page", "/404.html"],
  ["Impressum", "/impressum/"],
  ["Datenschutzerklärung", "/datenschutz/"],
];

for (const scheme of ["light", "dark"]) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });
    for (const [name, path] of PAGES) {
      test(`${name} has no accessibility violations`, async ({ page }) => {
        await page.goto(path);
        // the app and the game page: tracking the layout's photo, or the flyover of a virtual layout (the container terminal)
        if (/^\/(app|game)\/\?layout=..\/layouts\/ebl-|^\/game\/#/.test(path)) await page.waitForFunction(() => window.__arail?.tracker.state.H || (window.__arail?.mode === "flyover" && window.__arail.world.objects.length), null, { timeout: 30_000 });
        if (path === "/game/") await page.waitForSelector(".title-item");
        if (path.startsWith("/live/")) await page.waitForFunction(() => window.__live?.pose);
        if (path.startsWith("/plan/")) await page.waitForFunction(() => window.__plan?.result, null, { timeout: 30_000 });
        if (path.startsWith("/builder/")) await page.waitForFunction(() => window.__builder?.doc && document.querySelector("#panel-element").childElementCount, null, { timeout: 30_000 });
        if (path.startsWith("/game/play/")) await page.waitForFunction(() => window.__play?.ready);
        if (path.startsWith("/game/logbook/")) await page.waitForFunction(() => window.__logbook?.ready);
        if (path.startsWith("/game/exam/?")) {
          await page.evaluate(() => localStorage.setItem("arail.exam.name", JSON.stringify("Lerche Sperling")));
          await page.reload();
        }
        if (path === "/game/exam/" || path.startsWith("/game/exam/?")) await page.waitForFunction(() => window.__exam?.ready);
        if (path.startsWith("/game/exam/check/")) await page.waitForSelector(".check-verdict");
        if (path.startsWith("/game/")) await settled(page);
        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
          .analyze();
        const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")})`);
        expect(summary).toEqual([]);
      });
    }
  });
}

/**
 * The page has come to rest: its animations that end have ended (words coming in one after the other, a box
 * sliding in, stars). Those that go on for ever (a picture drifting) are left alone.
 */
function settled(page) {
  return page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
}

/** Settings → Simulation, which the tab always opens on. */
async function openSimulation(page) {
  await page.locator("#tab-settings").click();
  await expect(page.locator("#panel-settings .situations").first()).toBeVisible(); // the simulation, always shown
}

/** Violations on the page now, labelled with the state they were found in. */
async function violations(page, state, include = null) {
  // the panel from its top, as it opens: scrolled by the clicks before, a control half under its
  // sticky tabs would count as too small a target
  await page.evaluate(() => document.querySelector("#panel")?.scrollTo(0, 0));
  let axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]);
  if (include) axe = axe.include(include);
  const results = await axe.analyze();
  return results.violations.map((v) => `${state}: ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")})`);
}

// The builder while a street is drawn: the settings of the new street (with the standard widths to
// click) and the figure of the street across.
for (const scheme of ["light", "dark"]) {
  test(`builder, the settings of a new street have no accessibility violations (${scheme} mode)`, async ({ page }) => {
    const path = "/builder/?layout=../layouts/ebl-lab.json";
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__builder?.doc && document.querySelector("#panel-element").childElementCount, null, { timeout: 30_000 });
    await page.locator("#plan").focus();
    await page.keyboard.press("s");
    const settings = page.getByRole("group", { name: "The new street" });
    await settings.locator("#new-street-profile").selectOption("bike-lanes");
    await expect(settings.getByRole("group", { name: "Bike lanes or paths: standard values" })).toBeVisible();
    await expect(page.locator("#panel-element figure.cross-section")).toBeVisible();
    expect(await violations(page, "the settings of a new street")).toEqual([]);
  });
}

// The states the new features add: placing (camera view and flyover), the inspector of every new
// object type, a locked marker map with moving markers, the town at night; on a phone screen too.
const STATES = [["light", "desktop", { width: 1440, height: 900 }], ["dark", "desktop", { width: 1440, height: 900 }], ["light", "phone", { width: 390, height: 844 }]];
for (const [scheme, device, viewport] of STATES) {
  test(`app states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto("/app/?layout=../layouts/ebl-lab.json#build");
    await page.evaluate(() => localStorage.clear());
    await page.goto("/app/?layout=../layouts/ebl-lab.json#build");
    await page.waitForFunction(() => window.__arail?.tracker.state.H, null, { timeout: 30_000 });
    const found = [];
    await page.locator(".palette").getByRole("button", { name: /^Street/ }).click();
    await expect(page.locator("#placing")).toBeVisible();
    found.push(...(await violations(page, "placing a street")));
    await page.locator("#btnView").click(); // the photo → the flyover
    await page.waitForFunction(() => window.__arail.mode === "flyover");
    found.push(...(await violations(page, "placing in the flyover")));
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__arail.flyover.showView("photo")); // back to the camera view (the flyover draws a lot)
    await page.waitForFunction(() => window.__arail.mode === "camera");
    for (const type of ["plattenbau", "altbau-block", "house-estate", "office", "school", "supermarket", "factory", "road", "bus-stop", "bus-line", "tabletop"]) {
      await page.evaluate((t) => window.__arail.editor.select(window.__arail.world.objects.find((o) => o.type === t)), type);
      await expect(page.locator("#casePanel h2", { hasText: "Selected:" })).toBeVisible();
      found.push(...(await violations(page, `inspector of ${type}`, "#casePanel")));
    }
    await page.evaluate(() => window.__arail.editor.select(null));
    await page.getByRole("button", { name: "Keep positions" }).click();
    await page.locator("#movingMarkers").fill("40, 41");
    await page.locator("#movingMarkers").press("Enter");
    await expect(page.getByRole("button", { name: "Unlock" })).toBeVisible();
    found.push(...(await violations(page, "locked marker map with moving markers")));
    await page.locator("#tab-settings").click();
    await openSettingsPart(page, "view");
    found.push(...(await violations(page, "Settings → View, locked map with moving markers")));
    await openSimulation(page);
    found.push(...(await violations(page, "Settings → Simulation, the situations")));
    await page.locator("#situation-christmas-market").click();
    await expect(page.locator("#situation-christmas-market")).toHaveAttribute("aria-pressed", "true");
    found.push(...(await violations(page, "Settings → Simulation, the Christmas market set")));
    await page.locator("#simByHand summary").click();
    await page.getByRole("button", { name: "Night 22:30" }).click();
    await expect(page.getByRole("button", { name: "Night 22:30" })).toHaveAttribute("aria-pressed", "true");
    found.push(...(await violations(page, "Settings → Simulation at night")));
    await page.locator("#tab-overview").click();
    await expect(page.locator("#measures [data-measure=town]")).toBeVisible();
    found.push(...(await violations(page, "Overview, what is measured: the town at night")));
    await page.locator("#statesAll").click();
    await expect(page.locator(".kind").nth(2)).toBeVisible();
    found.push(...(await violations(page, "Overview with all kinds")));
    await page.locator("#stateSearch").fill("a");
    await expect(page.locator(".state-items li").first()).toBeVisible();
    found.push(...(await violations(page, "Overview, a search")));
    expect(found).toEqual([]);
  });
}

// Rail operations: every view of the case Operations, the results of a comparison, the wide panel,
// and the case of a layout without rail operations.
for (const [scheme, device, viewport] of STATES) {
  test(`operations states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    test.setTimeout(150_000);
    const path = "/game/?layout=../layouts/ebl-lab.json&layers=operations#ops";
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__arail?.operations.sim?.engine, null, { timeout: 60_000 });
    const found = [];
    for (const view of ["today", "fleet", "workshop", "crews", "money"]) {
      await page.locator(`#opsView-${view}`).click();
      await expect(page.locator(`#opsView-${view}`)).toHaveAttribute("aria-pressed", "true");
      found.push(...(await violations(page, `Operations panel, ${view}`, "#panel")));
    }
    await page.locator("#opsView-compare").click();
    const boxes = page.locator(".ops-choices input[type=checkbox]");
    for (let i = 3, n = await boxes.count(); i < n; i++) await boxes.nth(i).uncheck();
    await page.locator("#opsDays").selectOption("7");
    await page.locator("#opsSeeds").selectOption("1");
    await page.locator("#opsRun").click();
    await expect(page.locator(".ops-results")).toBeVisible({ timeout: 120_000 });
    found.push(...(await violations(page, "Operations panel, comparison results", "#panel")));
    if (device === "desktop") {
      await page.locator("#opsWide").click();
      found.push(...(await violations(page, "Operations panel, wide")));
      await page.locator("#opsWide").click();
    }
    await page.evaluate(() => window.__arail.openLayout("../layouts/ebl-lab.json", [])); // the lab without modules
    await page.waitForFunction(() => !window.__arail.operations.sim && window.__arail.world.objects.length, null, { timeout: 30_000 });
    await openCase(page, "ops");
    await expect(page.locator("#caseAdd")).toBeVisible();
    found.push(...(await violations(page, "Operations off: switch on or add it", "#panel")));
    expect(found).toEqual([]);
  });
}

// Infrastructure: every view of the case Assets with an asset's record, a decision and the
// instructor's controls, and the case of a layout without it.
for (const [scheme, device, viewport] of STATES) {
  test(`infrastructure states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    test.setTimeout(150_000);
    const path = "/game/?layout=../layouts/ebl-lab.json&layers=infrastructure#infra";
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__arail?.infra.sim?.engine, null, { timeout: 60_000 });
    const found = [];
    await page.locator("#infraRole").selectOption("instructor");
    await page.locator("#infraNext").click();
    for (const view of ["overview", "map", "assets", "decisions", "projects", "staff", "results"]) {
      await page.locator(`#infraView-${view}`).click();
      await expect(page.locator(`#infraView-${view}`)).toHaveAttribute("aria-pressed", "true");
      if (view === "assets") await page.locator("#casePanel .infra-assets tbody tr button.link").first().click();
      found.push(...(await violations(page, `Infrastructure panel, ${view}`, "#panel")));
    }
    await page.evaluate(() => window.__arail.openLayout("../layouts/ebl-lab.json", [])); // the lab without modules
    await page.waitForFunction(() => !window.__arail.infra.sim && window.__arail.world.objects.length, null, { timeout: 30_000 });
    await openCase(page, "infra");
    await expect(page.locator("#caseAdd")).toBeVisible();
    found.push(...(await violations(page, "Assets off: switch on or add it", "#panel")));
    expect(found).toEqual([]);
  });
}

// The container terminal: its panel, a selected container with the Move form, a pick on the canvas
// (the placing bar), the crane jobs and the inspectors of the terminal's object types.
for (const [scheme, device, viewport] of STATES) {
  test(`terminal states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    test.setTimeout(150_000);
    const path = "/game/?layout=../layouts/container-terminal.json#terminal";
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__arail?.mode === "flyover" && window.__arail.terminal.sim, null, { timeout: 30_000 });
    const found = [];
    found.push(...(await violations(page, "Terminal panel")));
    await page.locator("#termList button", { hasText: "ARLU 100001 9" }).click();
    await expect(page.locator("#termTarget")).toBeVisible();
    found.push(...(await violations(page, "a container selected, the Move form")));
    await page.getByRole("button", { name: "Pick on the layout" }).click();
    await expect(page.locator("#placing")).toBeVisible();
    found.push(...(await violations(page, "a pick on the canvas")));
    await page.getByRole("button", { name: "To the yard" }).click();
    await expect(page.locator(".term-jobs tbody tr")).toHaveCount(1);
    found.push(...(await violations(page, "the crane jobs with a move")));
    await openCase(page, "build");
    for (const type of ["container-yard", "gantry-crane", "truck-lane", "quay", "reach-stacker"]) {
      await page.evaluate((t) => window.__arail.editor.select(window.__arail.world.objects.find((o) => o.type === t)), type);
      await expect(page.locator("#casePanel h2", { hasText: "Selected:" })).toBeVisible();
      found.push(...(await violations(page, `inspector of ${type}`, "#casePanel")));
    }
    expect(found).toEqual([]);
  });
}

// Journeys: the case Journeys with travel plans found, travellers on their way (one followed, its plan
// and log open), the results and the wide panel; the module boxes of Interaction (also in the
// container terminal, a module of its own), the tool Disruptions of its module and the case
// Journeys offering the journeys.
for (const [scheme, device, viewport] of STATES) {
  test(`journeys and modules states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    test.setTimeout(150_000);
    const path = "/game/?layout=../layouts/ebl-lab.json&layers=journeys#journeys";
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__arail?.journeys?.sim, null, { timeout: 30_000 });
    const found = [];
    found.push(...(await violations(page, "Journeys panel, no travellers", "#panel")));
    await page.locator("#journeyFrom").selectOption("building:plattenbau-2");
    await page.locator("#journeyTo").selectOption("station:waldau");
    await page.locator("#journeyLeave").fill("07:20");
    await page.locator("#journeyFind").click();
    await expect(page.locator(".plan-list .plan").first()).toBeVisible();
    found.push(...(await violations(page, "Journeys panel, travel plans", "#panel")));
    await page.locator("#journeyChoose-0").click();
    await page.locator("#journeyFrom").selectOption("station:altstadt");
    await page.locator("#journeyTo").selectOption("building:school-1");
    await page.locator("#journeyLeave").fill("07:05");
    await page.locator("#journeyFind").click();
    await page.locator("#journeyChoose-0").click();
    await expect(page.locator(".traveller")).toHaveCount(2);
    await page.evaluate(() => (window.__arail.world.speed = 30));
    await page.waitForFunction(() => window.__arail.journeys.sim.travellers.some((t) => t.state === "waiting" || t.state === "train"), null, { timeout: 60_000 });
    await page.locator(".traveller details summary").first().click();
    await page.locator(".traveller").first().getByRole("button", { name: /^Show / }).click();
    found.push(...(await violations(page, "Journeys panel, travellers on their way")));
    await page.waitForFunction(() => window.__arail.journeys.sim.travellers.some((t) => t.state === "arrived"), null, { timeout: 90_000 });
    await expect(page.locator(".journey-results")).toBeVisible();
    found.push(...(await violations(page, "Journeys panel, results", "#panel")));
    if (device === "desktop") {
      await page.locator("#journeysWide").click();
      found.push(...(await violations(page, "Journeys panel, wide", "#panel")));
      await page.locator("#journeysWide").click();
    }
    await openModules(page);
    found.push(...(await violations(page, "Interaction, modules", "#panel")));
    await page.locator(".modules").getByRole("button", { name: "Container terminal", exact: true }).click();
    await page.waitForFunction(() => window.__arail.terminal.sim, null, { timeout: 30_000 });
    await expect(page.locator(".modules")).toBeVisible();
    found.push(...(await violations(page, "Interaction, modules in the container terminal", "#panel")));
    await page.evaluate(() => window.__arail.openLayout("../layouts/ebl-lab.json", [])); // the lab without modules
    await page.waitForFunction(() => /ebl-lab/.test(window.__arail.layoutUrl) && !window.__arail.journeys.sim && window.__arail.world.objects.length, null, { timeout: 30_000 });
    await openCase(page, "journeys");
    await expect(page.locator("#caseAdd")).toBeVisible();
    found.push(...(await violations(page, "Journeys off: switch on or add it", "#panel")));
    await openModules(page);
    await page.locator(".modules").getByRole("button", { name: "Disruptions", exact: true }).click();
    await expect(page.locator(".modules").getByRole("button", { name: "Disruptions", exact: true })).toHaveAttribute("aria-pressed", "true");
    found.push(...(await violations(page, "Interaction, the module Disruptions on", "#panel")));
    await openCase(page, "disrupt");
    await page.selectOption("#disType", "delay");
    await page.getByRole("button", { name: "Start: Delay" }).click();
    await page.locator(".scenario").first().getByRole("button", { name: "Play" }).click();
    await expect(page.locator(".scenario").first().getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(page.locator(".disruption").first()).toBeVisible();
    found.push(...(await violations(page, "Disruptions panel, a disruption and a scenario", "#panel")));
    expect(found).toEqual([]);
  });
}

// The big game (game/play/), on its stage: the briefing and the wiring of a mission; a shift with a decision
// asked and one waiting; the flows and a seat's desk as dialogs, with a move refused; a computer's seat; only the
// picture; the verdict and the full report; a turn that is told line by line, a railway term explained, and its
// decisions. And the logbook with something in it.
for (const [scheme, device, viewport] of STATES) {
  test(`play page states have no accessibility violations (${scheme} mode, ${device})`, async ({ page }) => {
    const path = "/game/play/?mission=neustadt-morning";
    const step = (seconds) => page.evaluate((n) => {
      const p = window.__play;
      for (let i = 0; i < n; i++) p.session.step(1);
      p.draw(true);
    }, seconds);
    /** A state of the page, once it has come to rest. */
    const check = async (state) => {
      await settled(page);
      found.push(...(await violations(page, state)));
    };
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize(viewport);
    await page.goto(path);
    await page.evaluate(() => localStorage.clear());
    await page.goto(path);
    await page.waitForFunction(() => window.__play?.ready);
    const found = [];
    const signaller = page.locator("#seat-signaller-relay");
    await page.locator("#setup summary").click();
    await expect(page.locator("#setup .play-wiring")).toBeVisible();
    await check("the briefing and the wiring of a mission");
    await page.locator("#start").click();
    await page.getByRole("button", { name: "Pause" }).click();
    // somebody of the mission's story speaks first, two seconds into the shift
    await step(3);
    await expect(signaller.locator(".vn-story .vn-line")).toBeVisible();
    await check("a line of the mission's story");
    await signaller.locator(".vn-story .btn").click();
    await step(787);
    await expect(signaller.locator(".play-decision")).toHaveCount(2);
    await check("a shift with a decision asked and one waiting");
    await signaller.getByRole("button", { name: "Report it now" }).click();
    await step(400);
    await page.locator("#showFlows").click();
    await expect(page.locator("#flowList li").first()).toBeVisible();
    await check("what the roles give each other");
    await page.locator("#closeFlows").click();
    // the desk: a move through its form that the game refuses
    await page.locator('.vn-tools[data-seat="signaller-relay"]').getByRole("button", { name: /^Desk/ }).click();
    const desk = signaller.locator("dialog.play-desk");
    await expect(desk).toBeVisible();
    await desk.locator(".play-move").getByRole("button", { name: "Close a track" }).click(); // nothing chosen
    await expect(desk.locator(".play-refused").filter({ hasText: "Choose" })).toBeVisible();
    await check("a seat's desk, a move refused");
    await desk.getByRole("button", { name: "Close", exact: true }).click();
    await page.locator("#tab-maintenance-dispatcher").click();
    await expect(page.locator("#seat-maintenance-dispatcher")).toBeVisible();
    await check("a computer's seat");
    await page.locator("#bare").click();
    await expect(page.locator("#bareBack")).toBeVisible();
    await check("only the picture");
    await page.locator("#bareBack").click();
    await page.evaluate(() => {
      const p = window.__play;
      p.sit("signaller-relay", "computer");
      p.skip();
    });
    await expect(page.locator("#resultTitle")).toBeVisible();
    await check("the verdict");
    await page.locator("#result").getByRole("button", { name: "The full report" }).click();
    await expect(page.locator("#result dialog.play-report")).toBeVisible();
    await check("the full report");
    // a turn: what happened is read first, a railway term in it is explained; then the decisions with their fallback
    await page.goto("/game/play/?mission=budget-years");
    await page.waitForFunction(() => window.__play?.ready);
    await page.locator("#start").click();
    const manager = page.locator("#seat-asset-manager");
    await expect(manager.locator(".vn-story .vn-line")).toBeVisible();
    await manager.locator(".vn-story .term").first().click();
    await expect(manager.locator(".vn-term")).toBeVisible();
    await check("a turn told line by line, a railway term explained");
    for (let i = 0; i < 6 && (await manager.locator(".vn-story .btn").count()); i++) await manager.locator(".vn-story .btn").first().click();
    await expect(manager.locator(".play-decision")).toHaveCount(5);
    await check("a turn with decisions");
    // a decision that is a number: a slider between its ends with an option beside it; and the picture of the tracks with a train chosen
    await page.goto("/game/play/?mission=whose-minutes");
    await page.waitForFunction(() => window.__play?.ready);
    await page.locator("#start").click();
    await page.getByRole("button", { name: "Pause" }).click();
    await step(285);
    const dispatcher = page.locator("#seat-train-dispatcher");
    for (let i = 0; i < 8 && (await dispatcher.locator(".vn-story .btn").count()); i++) await dispatcher.locator(".vn-story .btn").first().click();
    await expect(dispatcher.locator(".play-scale input[type=range]")).toBeVisible();
    await check("a decision that is a number: the slider, and the option beside it");
    await dispatcher.locator(".play-scale .btn").click();
    await page.evaluate(() => window.__play.pick("train-dispatcher", "train-GZ 47"));
    await expect(dispatcher.locator(".play-pick button").first()).toBeVisible();
    await check("the picture of the tracks, a train chosen with its orders");
    // the yard master's shift: three trains to choose from with what each carries, and the picture of the yard with its wagons, the hump chosen
    await page.goto("/game/play/?mission=last-wagon");
    await page.waitForFunction(() => window.__play?.ready);
    await page.locator("#start").click();
    await page.getByRole("button", { name: "Pause" }).click();
    await step(20);
    const yard = page.locator("#seat-yard-master");
    for (let i = 0; i < 8 && (await yard.locator(".vn-story .btn").count()); i++) await yard.locator(".vn-story .btn").first().click();
    await expect(yard.locator(".play-options-row .btn")).toHaveCount(3);
    await check("which train goes over the hump next: three options, each with what it carries");
    await yard.locator(".play-options-row .btn").first().click();
    await step(4);
    await yard.locator(".play-scale .btn").click();
    await step(60);
    for (let i = 0; i < 8 && (await yard.locator(".vn-story .btn").count()); i++) await yard.locator(".vn-story .btn").first().click();
    await page.evaluate(() => window.__play.pick("yard-master", "hump"));
    await expect(yard.locator(".play-pick button").first()).toBeVisible();
    await check("the picture of the yard with a train on the hump, the hump chosen with its speeds");
    // the workshop manager's night: a free track with the units that can go in, and the picture of the depot with a unit chosen
    await page.goto("/game/play/?mission=fit-to-run");
    await page.waitForFunction(() => window.__play?.ready);
    await page.locator("#start").click();
    await page.getByRole("button", { name: "Pause" }).click();
    await step(20);
    const hall = page.locator("#seat-workshop-manager");
    for (let i = 0; i < 8 && (await hall.locator(".vn-story .btn").count()); i++) await hall.locator(".vn-story .btn").first().click();
    await expect(hall.locator(".play-options-row .btn")).toHaveCount(3);
    await check("which unit goes onto the free track: the units with their work, or none yet");
    await hall.locator(".play-options-row .btn").first().click();
    await step(60);
    for (let i = 0; i < 8 && (await hall.locator(".vn-story .btn").count()); i++) await hall.locator(".vn-story .btn").first().click();
    await page.evaluate(() => window.__play.pick("workshop-manager", "unit-101"));
    await expect(hall.locator(".play-pick button").first()).toBeVisible();
    await check("the picture of the depot with a unit on the pit, a unit chosen with its tracks and its release");
    // the district manager's week: the chart of the week with a person chosen, and the possession's length as a number with an option beside it
    await page.goto("/game/play/?mission=short-notice");
    await page.waitForFunction(() => window.__play?.ready);
    await page.locator("#start").click();
    await page.getByRole("button", { name: "Pause" }).click();
    await step(20);
    const week = page.locator("#seat-maintenance-district-manager");
    for (let i = 0; i < 8 && (await week.locator(".vn-story .btn").count()); i++) await week.locator(".vn-story .btn").first().click();
    await page.evaluate(() => window.__play.pick("maintenance-district-manager", "person-p1"));
    await expect(week.locator(".play-pick button").first()).toBeVisible();
    await check("the chart of the week with a person chosen: where they live, their week, the works they can go onto");
    await page.evaluate(() => {
      const p = window.__play;
      for (const id of ["p2", "p5"]) p.session.act("maintenance-district-manager", "assign", "rail", id);
      p.session.act("maintenance-district-manager", "tell", "ops", "rail");
      p.draw(true);
    });
    await expect(week.locator(".play-scale input[type=range]")).toBeVisible();
    await check("for how many hours the possession is registered: a number on a scale, and the welder's look beside it");
    // the logbook, with what such a session leaves in it
    await page.goto("/game/logbook/");
    await page.evaluate(async () => {
      const { PROGRESS_KEY, emptyProgress, record } = await import("/game/progress.js");
      const { TERMS } = await import("/game/glossary.js");
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(record(emptyProgress(), {
        mission: "budget-years", score: 88, passed: true, roles: ["asset-manager"], terms: TERMS.slice(0, 6).map((t) => t.id),
        decisions: [{ who: "Asset manager", title: "Year 1: the maintenance strategy", chose: "Standard: €4.30 M", round: 1 }],
      })));
    });
    // (only the address's end changes: the page is loaded anew to read what was kept)
    await page.goto("/game/logbook/#sheet-budget-years");
    await page.reload();
    await page.waitForFunction(() => window.__logbook?.ready);
    await page.locator("#terms .log-term[data-term]").first().click();
    await page.locator("#quizBtn").click();
    await expect(page.locator("#quiz .log-quiz-options .btn").first()).toBeVisible();
    await check("the logbook: a rank, badges, a card turned, the quiz, a sheet");
    expect(found).toEqual([]);
  });
}
