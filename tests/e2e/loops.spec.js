// The hidden page of the control loops (web/loops/): drawn without errors, groups that open and
// close, details with the line of code, zoom, and accessibility in light and dark mode.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

async function open(page, path = "/loops/") {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(path);
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true", null, { timeout: 30_000 });
  return errors;
}

test("the control loops: states as closed subsystems, a group opens and closes, a block shows its code", async ({ page }) => {
  const errors = await open(page);
  await expect(page).toHaveTitle("ARail-EBL: control loops");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  const passengers = page.locator('[data-toggle="st-web-arail-sims-passengers-js-mood"]');
  await expect(passengers).toHaveAttribute("aria-expanded", "false");
  await passengers.click();
  await expect(page.locator('[data-id="st-web-arail-sims-passengers-js-mood.int"]')).toBeVisible();
  await expect(page.locator('[data-toggle="st-web-arail-sims-passengers-js-mood"]').first()).toHaveAttribute("aria-expanded", "true");
  // the integrator: its limits, and where it is in the code
  await page.locator('[data-id="st-web-arail-sims-passengers-js-mood.int"]').click();
  await expect(page.locator("#details")).toContainText("Integrator with limits");
  await expect(page.locator("#details a").first()).toHaveAttribute("href", /github\.com\/joernmht\/ARail-EBL\/blob\/main\/web\/arail\/sims\/passengers\.js#L\d+/);
  // a view can be linked to
  expect(new URL(page.url()).hash).toContain("sel=st-web-arail-sims-passengers-js-mood.int");
  // zoom
  const before = await page.locator("#zoomLevel").textContent();
  await page.locator("#zoomIn").click();
  await expect(page.locator("#zoomLevel")).not.toHaveText(before);
  // everything open, then closed again
  await page.locator("#openAll").click();
  expect(await page.locator("#world .block").count()).toBeGreaterThan(200);
  await page.locator("#closeAll").click();
  expect(await page.locator("#world .block").count()).toBeLessThan(30);
  expect(errors).toEqual([]);
});

test("a loop closed in the code: the dispatcher's goodwill phones below its mark, the answer goes back", async ({ page }) => {
  const g = "st-web-arail-game-dispatcher-js-goodwill-ru";
  const errors = await open(page, `/loops/#open=d-web-arail-game,f-web-arail-game-dispatcher-js,${g}`);
  const decision = page.locator(`[data-id="${g}.dec-call"]`);
  await expect(decision).toBeVisible();
  await decision.click();
  await expect(page.locator("#details")).toContainText("Decision by a person");
  await expect(page.locator("#details")).toContainText("promise");
  expect(errors).toEqual([]);
});

for (const scheme of ["light", "dark"]) {
  test(`the control loops have no accessibility violations (${scheme} mode)`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, "/loops/#open=d-web-arail-sims,f-web-arail-sims-passengers-js,st-web-arail-sims-passengers-js-mood");
    for (const tab of ["Outline", "Notation", "Details"]) await page.getByRole("tab", { name: tab }).click();
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")})`)).toEqual([]);
  });
}
