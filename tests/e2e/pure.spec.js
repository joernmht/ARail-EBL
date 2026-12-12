// Pure: only the real lab (Settings → View → Show, ?pure=1). What it leaves out is neither drawn nor
// clicked nor grabbed in Build; the address and the box switch it, and the browser keeps it.
import { expect, test } from "@playwright/test";
import { openSettingsPart } from "./ui.js";

const LAB = "/app/?layout=../layouts/ebl-lab.json";

async function openApp(page, path) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(LAB);
  await page.evaluate(() => localStorage.clear());
  await page.goto(path);
  await page.waitForFunction(() => window.__arail?.tracker.state.H, null, { timeout: 30_000 });
  return errors;
}

/** What the editor grabs at an object's anchor (layout mm), by id; null for nothing. */
const grabbed = (page, id) => page.evaluate((i) => {
  const a = window.__arail, o = a.world.getObject(i);
  return a.editor.hitTest(o.anchorPoint())?.id ?? null;
}, id);

test("?pure=1 switches it on, kept in the browser; Build does not grab a house it hides; ?pure=0 switches it off", async ({ page }) => {
  const errors = await openApp(page, `${LAB}&pure=1#build`);
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(true);
  expect(await grabbed(page, "plattenbau-1")).toBeNull();
  // the box in Settings → View shows it
  await page.locator("#tab-settings").click();
  await openSettingsPart(page, "view");
  await expect(page.locator("#optPure")).toBeChecked();
  // kept: the next visit without the key is pure too
  await page.goto(`${LAB}#build`);
  await page.waitForFunction(() => window.__arail?.tracker.state.H, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(true);
  // ?pure=0: everything again, and the house is grabbed
  await page.goto(`${LAB}&pure=0#build`);
  await page.waitForFunction(() => window.__arail?.tracker.state.H, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(false);
  expect(await grabbed(page, "plattenbau-1")).toBe("plattenbau-1");
  expect(errors).toEqual([]);
});

test("the box in Settings → View switches it, and lets go of a selected house it hides", async ({ page }) => {
  const errors = await openApp(page, `${LAB}#build`);
  await page.evaluate(() => window.__arail.editor.select(window.__arail.world.getObject("plattenbau-1")));
  await page.locator("#tab-settings").click();
  await openSettingsPart(page, "view");
  const box = page.locator("#optPure");
  await expect(box).not.toBeChecked();
  await box.check();
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(true);
  expect(await page.evaluate(() => window.__arail.editor.selected)).toBeNull();
  await box.uncheck();
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(false);
  expect(errors).toEqual([]);
});

test("a chip on the stage says it is on; the Build list marks what it hides and selects it to change it", async ({ page }) => {
  const errors = await openApp(page, `${LAB}&pure=1#build`);
  const chip = page.locator("#hud .chip", { hasText: "Pure: only the real lab" });
  await expect(chip).toBeVisible();
  // the list of the layout's objects (Build → Objects), not the palette
  const name = await page.evaluate(() => window.__arail.world.getObject("plattenbau-1").name);
  const house = page.locator("ul.list button", { hasText: name }).first();
  await expect(house).toContainText("hidden");
  // selected from the list (to change or remove it), though it is not on the stage
  await house.click();
  expect(await page.evaluate(() => window.__arail.editor.selected?.id)).toBe("plattenbau-1");
  await page.evaluate(() => window.__arail.setPure(false));
  await expect(chip).toHaveCount(0);
  await expect(house).not.toContainText("hidden");
  expect(errors).toEqual([]);
});

test("kept per page: pure in the app does not empty the game's stage", async ({ page }) => {
  const errors = await openApp(page, `${LAB}&pure=1`);
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(true);
  await page.goto("/game/?layout=../layouts/ebl-lab.json");
  await page.waitForFunction(() => window.__arail?.tracker.state.H, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__arail.world.settings.pure)).toBe(false);
  await expect(page.locator("#hud .chip", { hasText: "Pure: only the real lab" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("an edit that pure hides the selected object by says so and keeps it selected: an interlocking no longer on the real layout", async ({ page }) => {
  const errors = await openApp(page, `${LAB}&layers=infrastructure&pure=1#build`);
  const id = await page.evaluate(() => {
    const a = window.__arail, box = a.world.objects.find((o) => o.type === "interlocking");
    box.set({ real: true });
    a.editor.select(box);
    return box.id;
  });
  expect(await page.evaluate((i) => window.__arail.editor.selected?.id === i, id)).toBe(true);
  await page.getByRole("checkbox", { name: "On the real layout" }).uncheck();
  // still selected, to tick it again; the list marks it hidden and a message says so
  expect(await page.evaluate((i) => window.__arail.editor.selected?.id === i, id)).toBe(true);
  await expect(page.locator("#toast")).toContainText("is not shown any more");
  const name = await page.evaluate((i) => window.__arail.world.getObject(i).name, id);
  await expect(page.locator("ul.list button", { hasText: name }).first()).toContainText("hidden");
  expect(errors).toEqual([]);
});

test("an open card about what pure hides (a person, a vehicle) is closed when it is switched on", async ({ page }) => {
  const errors = await openApp(page, LAB);
  // (a card about an object closes by itself once findPickable no longer finds it; one about what moves would stay)
  await page.waitForFunction(async () => {
    const { movingPickables } = await import("/arail/index.js");
    const a = window.__arail;
    return !!a.lastView && movingPickables(a.world, a.lastView).length > 0;
  }, null, { timeout: 30_000 });
  await page.evaluate(async () => {
    const { movingPickables } = await import("/arail/index.js");
    const a = window.__arail;
    a.inspector.show(movingPickables(a.world, a.lastView)[0]);
  });
  await expect(page.locator("#infoCard")).toBeVisible();
  await page.evaluate(() => window.__arail.setPure(true));
  await expect(page.locator("#infoCard")).toBeHidden({ timeout: 1000 });
  expect(errors).toEqual([]);
});

test("a card about a hidden object opened from outside the stage (Overview) stays open", async ({ page }) => {
  const errors = await openApp(page, `${LAB}&pure=1`);
  await page.evaluate(async () => {
    const { objectPickable } = await import("/arail/index.js");
    const a = window.__arail;
    a.inspector.show(objectPickable(a.world.getObject("bus-stop-altmarkt")));
  });
  await expect(page.locator("#infoCard")).toBeVisible();
  await page.waitForTimeout(1500); // a few refreshes of the card
  await expect(page.locator("#infoCard")).toBeVisible();
  // an object removed from the layout closes its card
  await page.evaluate(() => window.__arail.world.removeObject("bus-stop-altmarkt"));
  await expect(page.locator("#infoCard")).toBeHidden();
  expect(errors).toEqual([]);
});
