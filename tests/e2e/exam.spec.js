// End-to-end tests of the EBL tests (game/exam/) on a phone: a test taken by tapping, the ticket with its
// QR code, the check page that says genuine or not, the Führerschein locked until a Bahnsteigkarte is
// kept, and a test that goes on after a reload with its answers.
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

const PAGE = "/game/exam/";

/** Open the page with nothing stored, and a name typed. */
async function open(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(PAGE);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__exam?.ready);
  await page.getByLabel("Your name, as on your student ID").fill("Lerche Sperling");
  return errors;
}

/** Answer the questions of the test shown by tapping: right, except the ones listed. */
async function play(page, wrong = []) {
  await page.waitForFunction(() => window.__exam.test && window.__exam.at === 0 && !window.__exam.answers.length && !document.querySelector("#quiz").hidden);
  const n = await page.evaluate(() => window.__exam.test.questions.length);
  for (let i = 0; i < n; i++) {
    const right = await page.evaluate(() => window.__exam.test.questions[window.__exam.at].answer);
    const count = await page.locator(".exam-option").count();
    await page.locator(".exam-option").nth(wrong.includes(i) ? (right + 1) % count : right).tap();
    await expect(page.locator("#qWhy")).toContainText(wrong.includes(i) ? "Not quite." : "Right.");
    await page.locator("#nextBtn").tap();
  }
}

test("the Bahnsteigkarte: tapped through, passed, a ticket whose QR code opens a check that says genuine", async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator("#homeTitle")).toHaveText("EBL tests");
  // the Führerschein is locked without a Bahnsteigkarte
  await expect(page.locator(".exam-test.kind-F")).toContainText("First pass the EBL Bahnsteigkarte");
  await page.locator(".exam-test.kind-B").getByRole("button", { name: "Start" }).tap();
  await expect(page.locator("#qCount")).toHaveText("Question 1 of 10");
  // no question's options are wider than the phone
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await play(page, [3]);
  await expect(page.locator("#rTitle")).toHaveText("Passed");
  await expect(page.locator("#rLead")).toContainText("9 of 10 right");
  await expect(page.locator("#rReview")).toBeVisible();
  const card = page.locator(".ticket");
  await expect(card).toHaveAttribute("aria-label", /EBL Bahnsteigkarte of Lerche Sperling, .*9 of 10 right/);
  const href = await page.getByRole("link", { name: "Open the check" }).getAttribute("href");
  expect(href).toMatch(/\/game\/exam\/check\/#[\w-]+\.[A-Z2-9]{16}$/);

  await page.goto(href);
  await expect(page.locator(".check-verdict")).toContainText("Genuine");
  await expect(page.locator(".check-verdict")).toContainText("Lerche Sperling");
  await expect(page.locator(".check-verdict")).toContainText("(today)");
  await expect(page.locator("#today")).toContainText("Today's mark");
  // the mark of the ticket's day is today's
  const today = (await page.locator("#today .v").textContent()).trim();
  await expect(page.locator(".check-verdict")).toContainText(today);

  // a name changed in the code: not valid
  const [payload, sig] = href.split("#")[1].split(".");
  const forged = await page.evaluate(([p]) => {
    const f = JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/")));
    f[2] = "Fink Amsel";
    return btoa(JSON.stringify(f)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }, [payload]);
  await page.goto(`${href.split("#")[0]}#${forged}.${sig}`);
  await expect(page.locator(".check-verdict")).toContainText("Not valid");
  expect(errors).toEqual([]);
});

test("failing shows what to look at again and offers another try; passing opens the Führerschein", async ({ page }) => {
  const errors = await open(page);
  await page.locator(".exam-test.kind-B").getByRole("button", { name: "Start" }).tap();
  await play(page, [0, 1, 2]);
  await expect(page.locator("#rTitle")).toHaveText("Not yet");
  await expect(page.locator(".exam-review li")).toHaveCount(3);
  await expect(page.locator(".ticket")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).tap();
  await play(page);
  await expect(page.locator("#rTitle")).toHaveText("Passed");
  await page.getByRole("button", { name: /On to the/ }).tap();
  await expect(page.locator("#qCount")).toHaveText("Question 1 of 8");
  await play(page);
  await expect(page.locator(".ticket")).toHaveAttribute("aria-label", /EBL Führerschein of Lerche Sperling/);
  await page.getByRole("button", { name: "Back to the tests" }).tap();
  await expect(page.locator(".exam-ticket-row")).toHaveCount(2);
  expect(errors).toEqual([]);
});

test("a reload goes on with the same question, and an answer given stays given", async ({ page }) => {
  await open(page);
  await page.locator(".exam-test.kind-B").getByRole("button", { name: "Start" }).tap();
  await page.locator(".exam-option").first().tap();
  const text = await page.locator("#qText").textContent();
  await page.reload();
  await page.waitForFunction(() => window.__exam?.ready);
  await expect(page.locator("#qText")).toHaveText(text);
  await expect(page.locator(".exam-option").first()).toBeDisabled();
  await expect(page.locator("#nextBtn")).toBeVisible();
});

test("a Bahnsteigkarte opened on the check page can be kept, and opens the Führerschein on this device", async ({ page }) => {
  await open(page);
  // a ticket made elsewhere (here: by the page's own module)
  const code = await page.evaluate(async () => {
    const { issueTicket, localDate } = await import("/arail/game/ticket.js");
    return (await issueTicket({ kind: "B", name: "Lerche Sperling", date: localDate(), right: 12, total: 12, serial: "QQ2345" })).code;
  });
  await page.evaluate(() => localStorage.removeItem("arail.exam.tickets"));
  await page.goto(`/game/exam/check/#${code}`);
  await page.getByRole("button", { name: "This is my ticket: keep it on this phone" }).tap();
  await expect(page.locator(".check-verdict")).toContainText("Kept on this phone");
  await page.goto(PAGE);
  await page.waitForFunction(() => window.__exam?.ready);
  await expect(page.locator(".exam-test.kind-F").getByRole("button", { name: "Start" })).toBeVisible();
  // another name typed on the same phone: the Führerschein stays locked, and a start by the address is refused
  await page.getByLabel("Your name, as on your student ID").fill("Fink Amsel");
  await expect(page.locator(".exam-test.kind-F")).toContainText("in the name typed above");
  await page.evaluate(() => window.__exam.start("fuehrerschein"));
  await expect(page.locator("#home")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("arail.exam.current"))).toBeNull();
});

test("every kind of picture is drawn: the lab's photos load, a ring sits on its spot, the table's row says its cells but not the hidden one", async ({ page }) => {
  await page.goto(PAGE);
  await page.waitForFunction(() => window.__exam?.ready);
  const r = await page.evaluate(async () => {
    const { allPictures, picture } = await import("/game/exam/pictures.js");
    const drawn = [];
    for (const p of allPictures(window.__exam.labMap)) {
      const el = picture(p);
      document.body.append(el);
      const img = el.querySelector("img");
      if (img) await img.decode();
      const box = el.getBoundingClientRect();
      drawn.push({ p, label: el.getAttribute("aria-label"), w: box.width, h: box.height, loaded: img ? img.naturalWidth : null, ring: !!el.querySelector(".photo-ring") });
    }
    const cell = picture({ kind: "table", route: "N2-T", hide: "W5" }).getAttribute("aria-label");
    const speed = picture({ kind: "table", route: "A-G1", hide: "kmh" });
    return { drawn, cell, speedLabel: speed.getAttribute("aria-label"), speedText: speed.textContent };
  });
  expect(r.drawn.some((d) => d.p.kind === "photo")).toBe(true);
  for (const d of r.drawn) {
    expect(d.label, JSON.stringify(d.p)).toBeTruthy();
    expect(d.w, JSON.stringify(d.p)).toBeGreaterThan(20);
    expect(d.h, JSON.stringify(d.p)).toBeGreaterThan(20);
    if (d.p.kind === "photo") {
      expect(d.loaded, d.p.photo).toBeGreaterThan(100);
      expect(d.ring).toBe(true);
    }
  }
  expect(r.cell).toContain("W6 plus, straight");
  expect(r.cell).toContain("W4 minus, diverging");
  expect(r.cell).toContain("W5 empty");
  expect(r.cell).not.toMatch(/W5 (plus|minus)/);
  expect(r.speedLabel).toContain("speed empty");
  expect(r.speedText).not.toContain("100");
});

test("a pass on a page that cannot sign is kept apart, survives a new test, and is signed on the next secure load", async ({ page }) => {
  // Web Crypto taken away while the session flag is set (a page served over plain http)
  await page.addInitScript(() => {
    if (sessionStorage.getItem("nosubtle")) Object.defineProperty(globalThis.crypto, "subtle", { value: undefined });
  });
  await page.goto(PAGE);
  await page.evaluate(() => sessionStorage.setItem("nosubtle", "1"));
  await open(page);
  await page.locator(".exam-test.kind-B").getByRole("button", { name: "Start" }).tap();
  await play(page);
  await expect(page.locator("#rTitle")).toHaveText("Passed");
  await expect(page.locator(".exam-error")).toContainText("Your ticket could not be made");
  await expect(page.locator(".exam-error")).toContainText("this same address");
  // no way on into the Führerschein without a ticket
  await expect(page.getByRole("button", { name: /On to the/ })).toHaveCount(0);
  // a new Bahnsteigkarte begun does not take the kept pass
  await page.getByRole("button", { name: "Back to the tests" }).tap();
  await page.locator(".exam-test.kind-B").getByRole("button", { name: "Start" }).tap();
  await page.waitForFunction(() => window.__exam.test && !document.querySelector("#quiz").hidden);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem("arail.exam.pending")))).toMatchObject({ exam: "bahnsteigkarte", name: "Lerche Sperling", right: 10, total: 10 });
  await page.goto("/game/exam/check/#nothing.ABCDEFGHJKLMNPQR");
  await expect(page.locator(".check-verdict")).toContainText("Cannot check here");
  // the page served securely again: the kept pass becomes its ticket
  await page.evaluate(() => sessionStorage.removeItem("nosubtle"));
  await page.goto(PAGE);
  await page.waitForFunction(() => window.__exam?.ready);
  await expect(page.locator(".ticket")).toHaveAttribute("aria-label", /EBL Bahnsteigkarte of Lerche Sperling, .*10 of 10 right/);
  expect(await page.evaluate(() => localStorage.getItem("arail.exam.pending"))).toBeNull();
});

test("a link cut in the middle of a %-sequence is found not valid, not left blank", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/game/exam/check/#WyIxIiwiQiIsIkxlcmNoZSBTcGVybGluZyIsIjIwMjYtMTEtMzAiLDExLDEy%E2");
  await expect(page.locator(".check-verdict")).toContainText("Not valid");
  await page.evaluate(() => (location.hash = "#abc%E2%8"));
  await expect(page.locator(".check-verdict")).toContainText("Not valid");
  expect(errors).toEqual([]);
});
