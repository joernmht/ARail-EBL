// End-to-end tests of the mission On trial (game/play/?mission=on-trial): the signaller in an
// electronic interlocking with a route-setting program on trial. Its stop on the line of missions;
// the lead as a number on a slider and the program as a choice; the panel with the six systems,
// a train taken out of the program and given back there, the route setting restarted from its
// box; on the table the trains with their rings and the systems' lamps, a train and a lamp chosen
// there; a stale train describer, which the panel does not show and the table does; a morning
// played through to its verdict.
import { expect, test } from "@playwright/test";

import { inPicture } from "./picture.js";

const MISSION = "/game/play/?mission=on-trial", ROLE = "signaller-electronic", SEAT = `#seat-${ROLE}`;

/** Open the mission with nothing stored and no sound, start it and pause it. `live`: on the table. */
async function start(page, { live = false } = {}) {
  const errors = [], url = live ? `${MISSION}&live` : MISSION;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem("arail.game.sound", "false");
  });
  await page.goto(url);
  await page.waitForFunction(() => window.__play?.ready);
  if (live) {
    await page.evaluate(async () => {
      (await import("/game/live.js")).LIVE.slow_ms = 1e9;
    });
  }
  await page.locator("#start").click();
  await page.waitForFunction(() => window.__play.session);
  await page.getByRole("button", { name: "Pause" }).click();
  return errors;
}

/** The game, as plain data. */
const game = (page) => page.evaluate((role) => {
  const p = window.__play, g = p.session.seat(role).game;
  return {
    t: g.t, open: g.open.map((d) => d.id), lead: g.lead, program: g.slot.filler.id, auto: g.auto, manual: [...g.manual], lost: [...g.lost()],
    patience: ["owner", "dispatcher", "platform"].map((id) => g.patience(id)), systems: Object.fromEntries([...g.it.systems.values()].map((s) => [s.id, s.condition])),
    routes: [g.trial.program, g.trial.hand], fault: g.fault && { kind: g.fault.kind, started: g.fault.started, seen: g.fault.seen }, diary: p.diary.map((x) => [x.title, x.chose]),
  };
}, ROLE);

/** Answer what somebody says, as long as they speak. */
const heard = (page) => page.evaluate(() => {
  for (const story of document.querySelectorAll(".vn-story")) for (let i = 0; i < 50 && !story.hidden; i++) story.querySelector(".btn.primary")?.click();
  window.__play.draw(true);
});

/**
 * Let the shift run to `t` s of it: what `answers` name is decided so (a decision's id → an option or a number), the
 * rest stays open until its time is up; what is said on the way is answered. `stop`: stop where one of these is asked.
 */
async function advance(page, t, answers = {}, stop = []) {
  for (let k = 0; k < 400; k++) {
    const done = await page.evaluate(([role, to, ans, halt]) => {
      const p = window.__play, s = p.session, g = s.seat(role).game;
      const decide = () => {
        for (const d of [...g.open]) if (d.id in ans) s.act(role, "decide", d.id, ans[d.id]);
      };
      for (let i = 0; i < 40 && g.t < to && !s.over && !p.listening() && !g.open.some((d) => halt.includes(d.id)); i++) {
        decide();
        s.step(0.5);
      }
      decide();
      p.draw(true);
      return g.t >= to || s.over || g.open.some((d) => halt.includes(d.id));
    }, [ROLE, t, answers, stop]);
    await heard(page);
    if (done) break;
  }
}

/** Where something of the board is on the page (client px): a train, a system's lamp. */
const onPage = (page, item) => page.evaluate((id) => {
  const live = window.__play.live, p = live.board.placeOf(id), q = live.view.project(p[0], p[1], 0), r = live.canvas.getBoundingClientRect();
  const { width, height } = live.canvas, k = Math.max(r.width / width, r.height / height);
  return [r.left + (r.width - width * k) * 0.5 + q[0] * k, r.top + (r.height - height * k) * 0.8 + q[1] * k];
}, item);

test("the mission's stop on the line: the signaller's seat for a person, its place and its facts", async ({ page }) => {
  await page.goto(MISSION);
  await page.evaluate(() => localStorage.clear());
  await page.goto(MISSION);
  await page.waitForFunction(() => window.__play?.ready);
  await expect(page.locator("#setup h2, #setup h1").first()).toHaveText("On trial");
  await expect(page.locator("#setup")).toContainText("A program sets your routes this morning. It never tires, and it never looks out of the window.");
  await expect(page.locator(`#by-${ROLE}`)).toBeChecked();
  await expect(page.locator("#setup")).toContainText("1 role");
  await expect(page.locator("#setup")).toContainText("40 min on the clock");
  expect(await page.evaluate(() => window.__play.problems ?? [])).toEqual([]);
});

test("a number, then a choice: how early a route is released, on a slider; which program, when the intercity is announced late", async ({ page }) => {
  const errors = await start(page);
  await advance(page, 30, {}, ["lead"]);
  const asked = page.locator(`${SEAT} .play-decision:not(.waiting)`), slider = asked.locator(".play-scale input[type=range]");
  await expect(asked.locator("h5")).toHaveText("How early shall the program get a train's route? The timetable system releases it so many seconds before the train is expected.");
  // the dilemma is in the first sentence; the rest is behind More
  await expect(asked.locator(".text")).toContainText("Too late, and a train that comes earlier than announced brakes at the distant signal or stands at the entry signal.");
  await expect(asked.locator(".play-scale label")).toHaveText("A route is released");
  await expect(slider).toHaveAttribute("min", "20");
  await expect(slider).toHaveAttribute("max", "200");
  await expect(slider).toHaveAttribute("step", "10");
  await expect(slider).toHaveValue("60");
  await expect(asked.locator(".play-scale-end")).toHaveText(["20 s", "200 s"]);
  await slider.focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press("ArrowLeft");
  await expect(asked.locator(".play-scale output")).toHaveText("40 s");
  await page.keyboard.press("Enter");
  let g = await game(page);
  expect(g.lead).toBe(40);
  expect(g.program).toBe("timetable");
  // the intercity is announced: one of two programs
  await advance(page, 400, {}, ["program"]);
  await expect(asked.locator("h5")).toHaveText("IC 2045 is announced about 1.5 min late, and GZ 47 comes into G3 to let it pass. Which program sets the routes from here?");
  await expect(asked.locator(".play-scale")).toHaveCount(0);
  await expect(asked.locator(".play-options-row .btn span")).toHaveText(["By the timetable: the plan's order, the freight train waits", "First come, first served: whoever is ready goes"]);
  await asked.locator(".play-options-row .btn").nth(1).click();
  g = await game(page);
  expect(g.program).toBe("first-come");
  expect(g.diary).toEqual([
    ["How early shall the program get a train's route? The timetable system releases it so many seconds before the train is expected.", "A route is released 40 s"],
    ["IC 2045 is announced about 1.5 min late, and GZ 47 comes into G3 to let it pass. Which program sets the routes from here?", "First come, first served: whoever is ready goes"],
  ]);
  // the freight train goes on at once: it has passed before its time
  await advance(page, 560, {});
  expect(await page.evaluate((role) => {
    const tr = window.__play.session.seat(role).game.trains.find((x) => x.id === "GZ 47");
    return tr.passed != null && tr.passed < tr.due;
  }, ROLE)).toBe(true);
  expect(errors).toEqual([]);
});

test("the panel and its systems: a train is taken out of the program and given back; the route setting is restarted from its box", async ({ page }) => {
  const errors = await start(page);
  // (no fault of the morning's own in this test)
  await page.evaluate((role) => (window.__play.session.seat(role).game.fault = null), ROLE);
  await advance(page, 100, { lead: 60 });
  const board = page.locator(`${SEAT} .play-board`), pick = page.locator(`${SEAT} .play-pick`), item = (id) => board.locator(`.pick[data-id="${id}"]`);
  await expect(page.locator(`${SEAT} .play-sketch h4`)).toHaveText("The panel and its systems");
  await expect(board).toHaveAttribute("aria-label", /below it the six systems of the signal box, from the timetable system to the passenger information/);
  for (const id of ["timetable", "describer", "route-setting", "interlocking", "dispatching", "passenger-information"]) await expect(item(`system-${id}`)).toHaveCount(1);
  // the program has set the first routes itself
  let g = await game(page);
  expect(g.routes[0]).toBeGreaterThanOrEqual(2);
  expect(g.routes[1]).toBe(0);
  // a train: whose it is, and out of the program
  await item("train-RB 31").click({ force: true });
  await expect(item("train-RB 31")).toHaveAttribute("aria-pressed", "true");
  await expect(pick.locator(".play-picked")).toHaveText("RB 31: the program's");
  await expect(pick.locator("button")).toHaveText(["Take it out of the program"]);
  await pick.getByRole("button", { name: "Take it out of the program" }).click();
  g = await game(page);
  expect(g.manual).toEqual(["RB 31"]);
  expect(g.patience[0]).toBe(95);
  await item("train-RB 31").click({ force: true });
  await expect(pick.locator(".play-picked")).toHaveText("RB 31: yours, its routes are set by hand");
  await pick.getByRole("button", { name: "Give it back to the program" }).click();
  expect((await game(page)).manual).toEqual([]);
  // the route setting's box: what it is, and its moves
  await item("system-route-setting").click({ force: true });
  await expect(pick.locator(".play-picked")).toContainText("Route setting: runs. Asks the interlocking for the routes of the trains: which route, for which train, when. Program: By the timetable.");
  await expect(pick.locator("button")).toHaveText(["Have it restarted", "Switch the program off", "Program: First come, first served"]);
  await pick.getByRole("button", { name: "Have it restarted" }).click();
  g = await game(page);
  expect(g.systems["route-setting"]).toBe("down");
  await item("system-route-setting").click({ force: true });
  await expect(pick.locator(".play-picked")).toContainText("Route setting: restarting.");
  await expect(pick.getByRole("button", { name: "Have it restarted" })).toBeDisabled();
  // the interlocking is nobody's to restart: it has no moves
  await item("system-interlocking").click({ force: true });
  await expect(pick.locator("button")).toHaveCount(0);
  // it comes up again by itself
  await advance(page, 260, { lead: 60 });
  expect((await game(page)).systems["route-setting"]).toBe("running");
  // the same moves are a form of the desk
  await page.keyboard.press("d");
  const desk = page.locator(`${SEAT} dialog[open]`);
  await expect(desk.locator(".play-move legend")).toContainText(["Set a route by hand", "Take a train out of the program", "Have a system restarted"]);
  expect(errors).toEqual([]);
});

test("on the table: the trains with their rings and the systems' lamps; a stale train describer, which the panel does not show and the table does", async ({ page }) => {
  const errors = await start(page, { live: true });
  await page.waitForFunction(() => window.__play.tabled && window.__play.live?.view && window.__play.live.board?.constructor.type === "auto-board");
  expect(await page.evaluate(() => [...window.__play.live.boards.keys()])).toEqual(["route-setting"]);
  expect(await inPicture(page)).toEqual([]);
  // the train describer goes stale at 08:03:20, whatever the seed drew
  await page.evaluate((role) => (window.__play.session.seat(role).game.fault = { kind: "numbers-stale", system: "describer", at: 200, started: null, seen: null, restart_s: 70 }), ROLE);
  await advance(page, 120, { lead: 60 });
  // a train on the table is chosen there, as in the panel
  await page.waitForFunction(() => window.__play.live.board.where("RB 31"));
  await page.mouse.click(...(await onPage(page, "train-RB 31")));
  const board = page.locator(`${SEAT} .play-board`), pick = page.locator(`${SEAT} .play-pick`);
  await expect(board.locator('.pick[data-id="train-RB 31"]')).toHaveAttribute("aria-pressed", "true");
  await expect(pick.locator(".play-picked")).toHaveText("RB 31: the program's");
  // a system's lamp is chosen there too
  await page.mouse.click(...(await onPage(page, "system-describer")));
  await expect(board.locator('.pick[data-id="system-describer"]')).toHaveAttribute("aria-pressed", "true");
  await expect(pick.locator(".play-picked")).toContainText("Train describer: runs.");
  await expect(pick.locator("button")).toHaveText(["Have it restarted"]);
  // the fault: the system still says that it runs, and trains are where the describer does not have them
  const said = [];
  for (let t = 220; t <= 420 && !said.some((x) => /no train number steps on/.test(x)); t += 20) {
    await page.evaluate(([role, to]) => {
      const p = window.__play, s = p.session, g = s.seat(role).game;
      while (g.t < to && !s.over && !p.listening()) s.step(0.5);
      p.draw(true);
    }, [ROLE, t]);
    const line = await page.evaluate(() => [...document.querySelectorAll(".vn-story")].find((el) => !el.hidden)?.querySelector(".vn-line")?.textContent ?? null);
    if (line) said.push(line);
    await heard(page);
  }
  let g = await game(page);
  expect(g.fault.started).toBe(200);
  expect(g.systems.describer).toBe("stale");
  expect(g.lost.length).toBeGreaterThan(0);
  expect(said.some((x) => /^A section is occupied on .+, and no train number steps on with it\./.test(x))).toBe(true);
  // (its lamp is still chosen: a second click would let go of it)
  await expect(board.locator('.pick[data-id="system-describer"]')).toHaveAttribute("aria-pressed", "true");
  await expect(pick.locator(".play-picked")).toContainText("Train describer: runs.");
  // restarted from its lamp on the table: seen, and down for its time
  await pick.getByRole("button", { name: "Have it restarted" }).click();
  g = await game(page);
  expect(g.systems.describer).toBe("down");
  expect(g.fault.seen).not.toBeNull();
  // while it is down the panel has no numbers at all: every train on it is a mark without one
  await page.evaluate(() => window.__play.draw(true));
  const marks = await board.locator('.pick[data-id^="train-"] text').allTextContents();
  expect(marks.length).toBeGreaterThan(0);
  expect(marks.every((x) => x === "?")).toBe(true);
  // back after its time: the numbers follow the trains again
  await advance(page, g.t + 80, { lead: 60, program: "timetable" });
  g = await game(page);
  expect(g.systems.describer).toBe("running");
  expect(g.lost).toEqual([]);
  expect(await inPicture(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("a morning played through: hands off whatever comes, the station supervisor phones, and the verdict has the stars and the decisions", async ({ page }) => {
  const errors = await start(page);
  await page.evaluate((role) => (window.__play.session.seat(role).game.fault = null), ROLE);
  const said = [];
  for (let k = 0; k < 600; k++) {
    const state = await page.evaluate((role) => {
      const p = window.__play, g = p.session.seat(role).game;
      for (let i = 0; i < 40 && !g.open.length && !p.session.over && !p.listening(); i++) p.session.step(0.5);
      p.draw(true);
      const line = [...document.querySelectorAll(`#seat-${role} .vn-story`)].find((el) => !el.hidden)?.querySelector(".vn-line")?.textContent ?? null;
      return { over: p.session.over, open: g.open.map((d) => d.id), line };
    }, ROLE);
    if (state.over) break;
    if (state.line) said.push(state.line);
    await heard(page);
    const asked = page.locator(`${SEAT} .play-decision:not(.waiting)`);
    for (const id of state.open) {
      await page.evaluate(([role, x]) => window.__play.look(role, x), [ROLE, id]);
      if (id === "lead") await asked.locator(".play-scale .btn").click();
      else if (id === "program") await asked.locator(".play-options-row .btn").first().click();
      else if (id.startsWith("call-")) {
        await expect(asked.locator("h5")).toContainText("is on the phone: “");
        await asked.locator(".play-options-row .btn", { hasText: /Explain/ }).click();
      } else await asked.locator(".play-options-row .btn").last().click();
    }
  }
  // the signaller beside you spoke first; what did not go to plan was said by who it concerns
  expect(said[0]).toContain("Route setting is on trial today");
  expect(said.some((x) => /the people off RB 33 are standing on my platform/.test(x))).toBe(true);
  const g = await page.evaluate((role) => {
    const d = window.__play.session.seat(role).game, a = d.account();
    return { called: [...d.called], through: a.through, hand: a.routes_hand, share: a.share, kept: a.kept, patience: a.patience, stuck: d.result().stuck };
  }, ROLE);
  expect(g.called).toContain("platform");
  expect([g.through, g.hand, g.share, g.stuck]).toEqual([9, 0, 1, []]);
  expect(g.patience.owner).toBe(100);
  expect(g.patience.platform).toBeLessThan(80);
  // the verdict, with the decisions on the sheet
  await expect(page.locator("#result")).toBeVisible();
  await expect(page.locator("#result h2, #result h1").first()).toContainText("On trial");
  const diary = await page.evaluate(() => window.__play.diary.map((x) => x.chose));
  expect(diary).toContain("A route is released 60 s");
  expect(diary).toContain("By the timetable: the plan's order, the freight train waits");
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("arail.game.progress")));
  expect(kept.missions["on-trial"].plays).toBe(1);
  expect(kept.roles).toContain(ROLE);
  expect(errors).toEqual([]);
});
