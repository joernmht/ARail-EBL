// End-to-end tests of the game page's title screen (game/title.js): it opens without a layout or a
// case, the photos fill the screen, the menu with its cursor and at most five choices, Games (with
// Free play in it), Career and Options as submenus, the
// language (also from the address), Continue, the app's shell for an address with a case or given
// only a #case, a photo that fails to load, and a phone.
import { expect, test } from "@playwright/test";

/** Open the title screen; it is ready when its menu is drawn. */
async function open(page, path = "/game/") {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(path);
  await page.waitForSelector(".title-item");
  return errors;
}

const labels = (page) => page.locator(".title-item .title-label").allTextContents();

test("the game page opens with its title screen: the photos full screen and the main menu", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#title")).toBeVisible();
  await expect(page.locator(".app")).toBeHidden();
  // the photo fills the screen
  const size = await page.locator(".title-slide.on").boundingBox();
  const vp = page.viewportSize();
  expect(size.width).toBeGreaterThanOrEqual(vp.width);
  expect(size.height).toBeGreaterThanOrEqual(vp.height);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ARail");
  expect(await labels(page)).toEqual(["Games", "Career", "Options", "Leave"]);
  await expect(page.getByRole("link", { name: /Leave/ })).toHaveAttribute("href", "../");
  // the cursor starts on the first item and moves with the arrows, round the end
  await expect(page.locator(".title-item").first()).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("link", { name: /Leave/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /Career/ })).toBeFocused();
  // a click on the photo keeps the cursor; with the focus elsewhere the keys still move it, and Enter chooses
  await page.mouse.click(vp.width - 40, vp.height / 2);
  await expect(page.getByRole("button", { name: /Career/ })).toBeFocused();
  // with the focus off the menu the arrows move on from the cursor's item
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: /Games/ })).toBeFocused();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("link", { name: /Leave/ })).toBeFocused();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /Games/ })).toBeFocused();
  await page.getByRole("button", { name: /Options/ }).focus();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("Enter");
  await expect(page.locator(".title-menu-head")).toHaveText("Options");
  await page.keyboard.press("Escape");
  // a link of the foot keeps its own Enter
  await page.locator(".title-foot a", { hasText: "Impressum" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/impressum\//);
  await page.goBack();
  await page.waitForSelector(".title-item");
  // the app's shell is not started behind it
  expect(await page.evaluate(() => window.__arail)).toBeUndefined();
  expect(errors).toEqual([]);
});

test("no menu offers more than five choices: the games and the career are submenus, Free play one of the games", async ({ page }) => {
  // with something to go on with, the main menu is at its longest
  await page.addInitScript(() => localStorage.setItem("arail.game.continue", JSON.stringify({ href: "play/", label: "Missions" })));
  const errors = await open(page);
  const choices = async () => (await labels(page)).filter((l) => l !== "Back");
  expect(await choices()).toEqual(["Continue", "Games", "Career", "Options", "Leave"]);
  // Games: the big game's missions, German mode, the EBL tests, and Free play, a submenu of its own
  await page.getByRole("button", { name: /Games/ }).click();
  await expect(page.locator(".title-menu-head")).toHaveText("Games");
  expect(await labels(page)).toEqual(["Missions", "German mode", "EBL tests", "Free play", "Back"]);
  await expect(page.getByRole("link", { name: /Missions/ })).toHaveAttribute("href", "play/");
  await expect(page.getByRole("link", { name: /German mode/ })).toHaveAttribute("href", "german/");
  await expect(page.getByRole("link", { name: /EBL tests/ })).toHaveAttribute("href", "exam/");
  await page.getByRole("button", { name: /Free play/ }).click();
  await expect(page.locator(".title-menu-head")).toHaveText("Free play");
  expect((await choices()).length).toBeLessThanOrEqual(5);
  // Back goes one menu back, the cursor on the item that led there
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.locator(".title-menu-head")).toHaveText("Games");
  await expect(page.getByRole("button", { name: /Free play/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".title-menu-head")).toHaveText("Main menu");
  await expect(page.getByRole("button", { name: /Games/ })).toBeFocused();
  // Career: the logbook, the career planner, the roles
  await page.getByRole("button", { name: /Career/ }).click();
  await expect(page.locator(".title-menu-head")).toHaveText("Career");
  expect(await labels(page)).toEqual(["Logbook", "Career planner", "Roles", "Back"]);
  await expect(page.getByRole("link", { name: /Logbook/ })).toHaveAttribute("href", "logbook/");
  await expect(page.getByRole("link", { name: /Career planner/ })).toHaveAttribute("href", "career/");
  await expect(page.getByRole("link", { name: /Roles/ })).toHaveAttribute("href", "roles/");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("button", { name: /Career/ })).toBeFocused();
  await page.getByRole("button", { name: /Options/ }).click();
  expect((await choices()).length).toBeLessThanOrEqual(5);
  expect(errors).toEqual([]);
});

test("the title screen is there from the first paint, before the scripts; the photo only for it", async ({ page }) => {
  // the page's scripts never arrive: the name, the photo and the shade are shown all the same
  await page.route("**/game/main.js", (route) => route.abort());
  await page.goto("/game/");
  await expect(page.locator("#title")).toBeVisible();
  await expect(page.locator(".title-name h1")).toBeVisible();
  await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../assets/ebl-lab-ar.jpg");
  await expect(page.locator(".app")).toBeHidden();
  await page.unroute("**/game/main.js");
  // an address with a case: no title, its photo not fetched
  const photos = [];
  page.on("request", (r) => r.url().includes("ebl-lab-ar.jpg") && photos.push(r.url()));
  await page.goto("/game/?layout=../layouts/ebl-lab.json#overview");
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await expect(page.locator("#title")).toBeHidden();
  expect(photos).toEqual([]);
  expect(await page.locator(".title-slide").first().getAttribute("src")).toBeNull();
});

test("a shared link's tracking tags still open the title screen; the shell's keys open the shell", async ({ page }) => {
  const errors = await open(page, "/game/?utm_source=newsletter&fbclid=abc");
  await expect(page.locator("#title")).toBeVisible();
  expect(await page.evaluate(() => window.__arail)).toBeUndefined();
  await page.goto("/game/?mock=1");
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await expect(page.locator("#title")).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe("with the background still", () => {
  test.use({ reducedMotion: "reduce" });
  test("the first two photos cannot be loaded: the third is shown", async ({ page }) => {
    await page.route("**/assets/ebl-lab-ar.jpg", (route) => route.abort());
    await page.route("**/media/ebl-container-train.jpg", (route) => route.abort());
    const errors = await open(page);
    await page.waitForFunction(() => window.__title.slide === 2);
    expect(await page.evaluate(() => window.__title.timer)).toBeNull();
    await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../assets/town-day.jpg");
    await expect(page.locator("#titleCaption")).toHaveText("The town around the layout, in the flyover");
    expect(errors).toEqual([]);
  });
});

test("Continue opens only the menu's pages: anything else in the storage becomes no link", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("arail.game.continue", JSON.stringify({ href: "javascript:window.__ran=1", label: "Missions" }));
  });
  const errors = await open(page);
  expect(await labels(page)).not.toContain("Continue");
  expect(await page.locator('#title a[href^="javascript:"]').count()).toBe(0);
  await expect(page.locator(".title-item .title-label").first()).toHaveText("Games");
  expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(errors).toEqual([]);
});

test("a game kept from before the title screen is offered as Continue", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("arail.game.lastLayout", JSON.stringify("../layouts/ebl-neustadt.json"));
    localStorage.setItem("arail.game.case", JSON.stringify("terminal"));
  });
  const errors = await open(page);
  const cont = page.locator(".title-item").first();
  await expect(cont.locator(".title-label")).toHaveText("Continue");
  await expect(cont.locator(".title-sub")).toHaveText("Free play · Terminal");
  await expect(cont).toHaveAttribute("href", "?layout=..%2Flayouts%2Febl-neustadt.json#terminal");
  expect(errors).toEqual([]);
});

test("back from a page opened from the menu (restored from the browser's cache), Continue is drawn anew", async ({ page }) => {
  const errors = await open(page);
  expect(await labels(page)).not.toContain("Continue");
  // as the click on Roles records it before the page is left; then the page comes back from the cache
  await page.evaluate(() => {
    localStorage.setItem("arail.game.continue", JSON.stringify({ href: "roles/", label: "Roles" }));
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await expect(page.locator(".title-item").first()).toHaveAttribute("href", "roles/");
  expect(errors).toEqual([]);
});

test.describe("the first photo takes too long, with the background still", () => {
  test.use({ reducedMotion: "reduce" });
  test("it is left out and the second one shown", async ({ page }) => {
    await page.route("**/assets/ebl-lab-ar.jpg", () => {}); // never answered
    await page.addInitScript(() => {
      Object.defineProperty(window, "__title", {
        configurable: true,
        set(t) {
          t.stuckMs = 300;
          Object.defineProperty(window, "__title", { value: t, writable: true, configurable: true });
        },
      });
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/game/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".title-item");
    await page.waitForFunction(() => window.__title.slide === 1, null, { timeout: 15_000 });
    expect(await page.evaluate(() => window.__title.imgs[0])).toBeNull();
    await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../media/ebl-container-train.jpg");
    expect(errors).toEqual([]);
  });
});

test("the cursor keeps its item when the menu is drawn anew with the focus off it", async ({ page }) => {
  const errors = await open(page);
  await page.getByRole("button", { name: /Career/ }).focus();
  await page.evaluate(() => document.activeElement.blur());
  // drawn anew (as after Back from the browser's cache, or full screen left) while the focus is on the page
  await page.evaluate(() => window.__title.redraw());
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: /Options/ })).toBeFocused();
  expect(errors).toEqual([]);
});

test.describe("a photo that takes too long, with the background still", () => {
  test.use({ reducedMotion: "reduce" });
  test("it is left out, the next one shown, and when it arrives late it is not shown", async ({ page }) => {
    // the first photo fails; the second answers only after the title has given up on it
    await page.route("**/assets/ebl-lab-ar.jpg", (route) => route.abort());
    let release;
    const late = new Promise((r) => (release = r));
    await page.route("**/media/ebl-container-train.jpg", async (route) => {
      await late;
      await route.continue();
    });
    await page.addInitScript(() => {
      // STUCK_MS made short for the test, as soon as main.js hands over the title (before the first photo's failure asks for the next one)
      Object.defineProperty(window, "__title", {
        configurable: true,
        set(t) {
          t.stuckMs = 300;
          Object.defineProperty(window, "__title", { value: t, writable: true, configurable: true });
        },
      });
    });
    // the page's load waits for the photo held back: only its DOM is waited for
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/game/", { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".title-item");
    await page.waitForFunction(() => window.__title.slide === 2, null, { timeout: 15_000 });
    expect(await page.evaluate(() => window.__title.timer)).toBeNull();
    expect(await page.evaluate(() => window.__title.imgs[1])).toBeNull();
    // the late photo arrives: nothing changes
    release();
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.__title.slide)).toBe(2);
    await expect(page.locator(".title-slide.on")).toHaveCount(1);
    await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../assets/town-day.jpg");
    await expect(page.locator("#titleCaption")).toHaveText("The town around the layout, in the flyover");
    expect(errors).toEqual([]);
  });
});

test("the first photo, if it cannot be loaded, is left out: the next one is shown at once", async ({ page }) => {
  await page.route("**/assets/ebl-lab-ar.jpg", (route) => route.abort());
  const errors = await open(page);
  await page.waitForFunction(() => window.__title.slide === 1);
  expect(await page.evaluate(() => window.__title.imgs[0])).toBeNull();
  await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../media/ebl-container-train.jpg");
  await expect(page.locator("#titleCaption")).toHaveText("A container train and the intercity in the lab");
  expect(errors).toEqual([]);
});

test("the menu's keys: Home and End, the right arrow into a submenu, the left arrow back", async ({ page }) => {
  const errors = await open(page);
  await page.keyboard.press("End");
  await expect(page.getByRole("link", { name: /Leave/ })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.getByRole("button", { name: /Games/ })).toBeFocused();
  await page.getByRole("button", { name: /Options/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".title-menu-head")).toHaveText("Options");
  await expect(page.locator(".title-item").first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".title-menu-head")).toHaveText("Main menu");
  await expect(page.getByRole("button", { name: /Options/ })).toBeFocused();
  // the right arrow on an item without a submenu does nothing
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".title-menu-head")).toHaveText("Main menu");
  await expect(page.getByRole("link", { name: /Leave/ })).toBeFocused();
  expect(errors).toEqual([]);
});

test.describe("with less motion asked for by the system", () => {
  test.use({ reducedMotion: "reduce" });
  test("the photos stay still until Options turns the background on", async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator("#title")).toHaveClass(/\bstill\b/);
    expect(await page.evaluate(() => window.__title.timer)).toBeNull();
    await page.getByRole("button", { name: /Options/ }).click();
    await expect(page.getByRole("button", { name: /Moving background/ })).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("button", { name: /Moving background/ }).click();
    await expect(page.locator("#title")).not.toHaveClass(/\bstill\b/);
    expect(await page.evaluate(() => window.__title.timer)).not.toBeNull();
    expect(errors).toEqual([]);
  });
});

test("Free play lists the page's cases, each with its layout; Escape goes back; Continue", async ({ page }) => {
  const errors = await open(page);
  await page.getByRole("button", { name: /Games/ }).click();
  await page.getByRole("button", { name: /Free play/ }).click();
  await expect(page.locator(".title-menu-head")).toHaveText("Free play");
  expect(await labels(page)).toEqual(["Sandbox", "Assets", "Operations", "Terminal", "Journeys", "Back"]);
  await expect(page.locator(".title-item").first()).toBeFocused();
  await expect(page.getByRole("link", { name: /Assets/ })).toHaveAttribute("href", "?layout=../layouts/ebl-lab.json&layers=infrastructure#infra");
  await page.keyboard.press("Escape");
  await expect(page.locator(".title-menu-head")).toHaveText("Games");
  await expect(page.getByRole("button", { name: /Free play/ })).toBeFocused();
  // a case opens the app's shell with it, and is offered as Continue afterwards
  await page.getByRole("button", { name: /Free play/ }).click();
  await page.getByRole("link", { name: /Journeys/ }).click();
  await page.waitForFunction(() => window.__arail?.journeys, null, { timeout: 60_000 });
  await expect(page.locator("#title")).toBeHidden();
  await expect(page.locator("#bar .menu-link")).toHaveAttribute("href", "./");
  await page.locator("#bar .menu-link").click();
  await page.waitForSelector(".title-item");
  const cont = page.locator(".title-item").first();
  await expect(cont.locator(".title-label")).toHaveText("Continue");
  await expect(cont.locator(".title-sub")).toHaveText("Free play · Journeys");
  // where the shell was left: its layout and case (its modules are kept with the layout, not in the link)
  await expect(cont).toHaveAttribute("href", "?layout=..%2Flayouts%2Febl-lab.json#journeys");
  // it opens the journeys again: their module, kept with the layout, and their case
  await cont.click();
  await page.waitForFunction(() => window.__arail?.journeys?.sim, null, { timeout: 60_000 });
  expect(await page.evaluate(() => window.__arail.activeCase)).toBe("journeys");
  await expect(page.locator("#tab-interaction")).toHaveAttribute("aria-selected", "true");
  // another layout chosen in the shell: Continue follows it
  await page.evaluate(() => window.__arail.openExample("neustadt"));
  await page.waitForFunction(() => /ebl-neustadt\.json$/.test(window.__arail.layoutUrl), null, { timeout: 30_000 });
  await page.goto("/game/");
  await page.waitForSelector(".title-item");
  await expect(page.locator(".title-item").first()).toHaveAttribute("href", /^\?layout=..%2Flayouts%2Febl-neustadt\.json#/);
  // a page opened from a submenu: coming back, that submenu is open again with the cursor on it, and the page is
  // Continue in the main menu
  await page.getByRole("button", { name: /Career/ }).click();
  await page.getByRole("link", { name: /Roles/ }).click();
  await page.waitForURL(/\/game\/roles\//);
  await page.goto("/game/");
  await page.waitForSelector(".title-item");
  await expect(page.locator(".title-menu-head")).toHaveText("Career");
  await expect(page.getByRole("link", { name: /Roles/ })).toBeFocused();
  // (a new visit, in another tab, opens the main menu with Continue)
  const other = await page.context().newPage();
  await other.goto("/game/");
  await other.waitForSelector(".title-item");
  await expect(other.locator(".title-menu-head")).toHaveText("Main menu");
  await expect(other.locator(".title-item").first()).toHaveAttribute("href", "roles/");
  await other.close();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /Career/ })).toBeFocused();
  await expect(page.locator(".title-item").first()).toHaveAttribute("href", "roles/");
  // also one opened with a middle click (in a new tab); this tab has not left the title for it
  await page.getByRole("button", { name: /Career/ }).click();
  await page.getByRole("link", { name: /Career planner/ }).evaluate((a) => {
    a.addEventListener("auxclick", (e) => e.preventDefault(), { once: true }); // no new tab in the test
    a.dispatchEvent(new MouseEvent("auxclick", { button: 1, bubbles: true, cancelable: true }));
  });
  await page.reload();
  await page.waitForSelector(".title-item");
  await expect(page.getByRole("link", { name: /Roles/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".title-item").first()).toHaveAttribute("href", "career/");
  // Continue chosen in the main menu: coming back, the main menu
  await page.locator(".title-item").first().click();
  await page.waitForURL(/\/game\/career\//);
  await page.goto("/game/");
  await page.waitForSelector(".title-item");
  await expect(page.locator(".title-menu-head")).toHaveText("Main menu");
  await expect(page.locator(".title-item").first()).toBeFocused();
  expect(errors).toEqual([]);
});

test("Options: the language, the moving background, kept on the device", async ({ page }) => {
  const errors = await open(page);
  await page.getByRole("button", { name: /Options/ }).click();
  await page.getByRole("button", { name: /Deutsch/ }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.locator(".title-menu-head")).toHaveText("Optionen");
  await expect(page.getByRole("button", { name: /Deutsch/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".title-tagline")).toContainText("Eine Bahn betreiben");
  const motion = page.getByRole("button", { name: /Bewegter Hintergrund/ });
  const was = await motion.getAttribute("aria-pressed");
  await motion.click();
  await expect(page.getByRole("button", { name: /Bewegter Hintergrund/ })).toHaveAttribute("aria-pressed", was === "true" ? "false" : "true");
  expect(await page.locator("#title").evaluate((el) => el.classList.contains("still"))).toBe(was === "true");
  await page.reload();
  await page.waitForSelector(".title-item");
  await expect(page.locator(".title-item .title-label").first()).toHaveText("Spiele");
  expect(errors).toEqual([]);
});

test("an address given only a #case leaves the title for the app's shell, and the title stops", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => (location.hash = "overview"));
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await expect(page.locator("#title")).toBeHidden();
  await expect(page.locator("#stage")).toBeVisible();
  // its photos do not start again behind the app (a tab switch, the system's motion setting, a late failure)
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(await page.evaluate(() => window.__title.timer)).toBeNull();
  const before = await page.locator(".title-slide").count();
  await page.evaluate(() => window.__title.imgs[0]?.dispatchEvent(new Event("error")));
  await page.evaluate(() => window.__title.next());
  expect(await page.locator(".title-slide").count()).toBe(before);
  // the arrows are the app's again: the title's handler is not called any more
  await page.evaluate(() => (window.__title.onKey = () => (window.__titleKeyed = true)));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__titleKeyed ?? false)).toBe(false);
  expect(errors).toEqual([]);
});

test("Back from the shell to the bare address shows the title screen again", async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => (location.hash = "overview"));
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await page.goBack();
  await page.waitForSelector(".title-item");
  await expect(page.locator("#title")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  expect(errors).toEqual([]);
});

test("Options shows full screen as it is, also when it is left with the browser's key", async ({ page }) => {
  const errors = await open(page);
  test.skip(!(await page.evaluate(() => document.fullscreenEnabled)), "no full screen in this browser");
  await page.getByRole("button", { name: /Options/ }).click();
  await page.getByRole("button", { name: /Full screen/ }).click();
  await page.waitForFunction(() => !!document.fullscreenElement);
  await expect(page.getByRole("button", { name: /Full screen/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /Full screen/ })).toBeFocused();
  // left without the menu (Esc, F11)
  await page.evaluate(() => document.exitFullscreen());
  await expect(page.getByRole("button", { name: /Full screen/ })).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("a ?lang= of the address goes along into the games and back to the title", async ({ page }) => {
  const errors = await open(page, "/game/?lang=de");
  await expect(page.locator(".title-item .title-label").first()).toHaveText("Spiele");
  await page.getByRole("button", { name: /Spiele/ }).click();
  await page.getByRole("button", { name: /Freies Spiel/ }).click();
  await expect(page.getByRole("link", { name: /Reisen/ })).toHaveAttribute("href", "?layout=..%2Flayouts%2Febl-lab.json&layers=journeys&lang=de#journeys");
  await page.goto("/game/?layout=../layouts/ebl-lab.json&lang=de#overview");
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await expect(page.locator("#bar .menu-link")).toHaveAttribute("href", "?lang=de");
  // the language changed in the shell (as Settings → View does): Menu follows it, also before a click (a new tab)
  await page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set("lang", "en");
    history.replaceState(history.state, "", url);
  });
  await page.locator("#bar .menu-link").hover();
  await expect(page.locator("#bar .menu-link")).toHaveAttribute("href", "?lang=en");
  await page.locator("#bar .menu-link").click();
  await page.waitForSelector(".title-item");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(new URL(page.url()).search).toBe("?lang=en");
  await page.goto("/game/?layout=../layouts/ebl-lab.json&lang=de#overview");
  await page.waitForFunction(() => window.__arail?.layoutUrl, null, { timeout: 30_000 });
  await page.locator("#bar .menu-link").click();
  await page.waitForSelector(".title-item");
  // the shell was played last: Continue first, in German
  expect(await page.locator(".title-item .title-label").allTextContents()).toEqual(expect.arrayContaining(["Weiterspielen", "Spiele"]));
  expect(errors).toEqual([]);
});

test("a photo that cannot be loaded is left out; the photos go on", async ({ page }) => {
  await page.route("**/media/ebl-container-train.jpg", (route) => route.abort());
  const errors = await open(page);
  await page.evaluate(() => window.__title.setMotion(true));
  await page.evaluate(() => window.__title.next());
  await page.waitForFunction(() => window.__title.slide === 2);
  expect(await page.evaluate(() => window.__title.imgs[1])).toBeNull();
  await expect(page.locator(".title-slide.on")).toHaveAttribute("src", "../assets/town-day.jpg");
  expect(errors).toEqual([]);
});

test("an address with a case still opens the app's shell directly", async ({ page }) => {
  await page.goto("/game/?layout=../layouts/ebl-lab.json#overview");
  await page.waitForFunction(() => window.__arail?.layoutUrl);
  await expect(page.locator("#title")).toBeHidden();
  await expect(page.locator("#stage")).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true });
  test("the photo fills the screen and the whole menu fits", async ({ page }) => {
    const errors = await open(page);
    const box = await page.locator(".title-slide.on").boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(390);
    expect(box.height).toBeGreaterThanOrEqual(664);
    const last = await page.getByRole("link", { name: /Leave/ }).boundingBox();
    expect(last.y + last.height).toBeLessThanOrEqual(664);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    expect(errors).toEqual([]);
  });
});
