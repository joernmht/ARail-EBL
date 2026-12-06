// The page of the EBL tests (game/exam/): the EBL Bahnsteigkarte and the EBL Führerschein, played on a
// phone. Three screens: the tests with the student's name and tickets (home), one question at a time
// with its picture and options and, once answered, why (quiz), the result with the ticket or what to
// look at again (result). The tests themselves are arail/game/exam.js, the tickets arail/game/ticket.js,
// the pictures pictures.js, the ticket's card card.js. ?test=bahnsteigkarte|fuehrerschein opens a test.
//
// A test begun is kept in the browser with its seed and answers: a reload goes on with the same
// questions, and an answer given stays given. The tickets are kept too; the Führerschein opens only
// with a genuine Bahnsteigkarte among them (its link opened on the check page can be kept here).
import { EXAMS, drawTest, scoreTest } from "../../arail/game/exam.js";
import { base32, checkTicket, cleanName, issueTicket, localDate, sameName, ticketCode } from "../../arail/game/ticket.js";
import { $, h, mount, storage } from "../../app/ui.js";
import { checkUrl, dateText, savePng, ticketCard } from "./card.js";
import { CURRENT_KEY, NAME_KEY, PENDING_KEY, TICKETS_KEY } from "./keys.js";
import { picture, usePhotos } from "./pictures.js";

/** The lab's photo map: its photos with where on the layout each was taken (the "where" questions). */
const LAB_MAP = "../../lab-map/data.json";


/** Whether the page may sign and check tickets: Web Crypto's subtle part exists only on a secure page (https, localhost). */
export const secure = () => !!globalThis.crypto?.subtle;

/** A random number from the browser's generator (the seed of a test, a ticket's serial). */
const random = (n) => crypto.getRandomValues(new Uint8Array(n));

class ExamPage {
  constructor() {
    this.banks = {};
    this.test = null;
    this.answers = [];
    this.at = 0;
    this.tickets = [];
    const name = $("#name");
    name.value = storage.get(NAME_KEY, "") ?? "";
    name.addEventListener("input", () => {
      storage.set(NAME_KEY, name.value);
      this.drawTests();
    });
    $("#nameForm").addEventListener("submit", (e) => e.preventDefault());
    $("#nextBtn").addEventListener("click", () => this.next());
    $("#leaveBtn").addEventListener("click", () => this.leave());
    addEventListener("keydown", (e) => this.key(e));
  }

  async init() {
    this.labMap = await fetch(LAB_MAP).then((r) => r.json()).catch(() => ({ photos: [] }));
    usePhotos(this.labMap);
    await this.loadTickets();
    if (await this.signPending()) {
      this.ready = true;
      return;
    }
    const cur = this.kept();
    const want = new URLSearchParams(location.search).get("test");
    if (cur) await this.resume(cur);
    else {
      this.home();
      if (want && EXAMS[want] && this.open(want)) await this.start(want);
    }
    this.ready = true;
  }

  /** The test being taken, as this device keeps it between visits; null when there is none. */
  kept() {
    const cur = storage.get(CURRENT_KEY, null);
    return cur && EXAMS[cur.exam] && Number.isInteger(cur.seed) ? cur : null;
  }

  /**
   * A pass kept because its ticket could not be signed: signed now, with the day it was passed, if
   * this page can (Web Crypto). The browser keeps it per address, so it comes back only here.
   * @returns {Promise<boolean>} whether a ticket was made and is shown
   */
  async signPending() {
    const p = storage.get(PENDING_KEY, null);
    if (!p || !secure() || !EXAMS[p.exam]) return false;
    try {
      const t = await this.store(p);
      this.showTicket({ ...t, exam: p.exam });
      return true;
    } catch {
      return false;
    }
  }

  /** Make and keep a ticket of a pass; the pass kept for later is then let go. */
  async store(p) {
    const t = await issueTicket({ kind: EXAMS[p.exam].code, name: p.name, date: p.date, right: p.right, total: p.total, serial: base32(random(4)).slice(0, 6) });
    const codes = storage.get(TICKETS_KEY, []);
    storage.set(TICKETS_KEY, [...(Array.isArray(codes) ? codes : []), t.code]);
    storage.remove(PENDING_KEY);
    await this.loadTickets();
    return t;
  }

  /** A test's bank of questions (loaded once); it throws when the file cannot be had or read. */
  async bank(id) {
    if (!this.banks[id]) {
      const r = await fetch(EXAMS[id].bank);
      if (!r.ok) throw new Error(`${EXAMS[id].bank}: ${r.status}`);
      this.banks[id] = await r.json();
    }
    return this.banks[id];
  }

  /**
   * The questions could not be loaded (no network, the file not there): the home screen says so and
   * offers to try again. A test that was being taken stays kept on this device and goes on then;
   * the student can discard it instead (its questions may stay away), or start another test.
   */
  failed(cur) {
    this.test = null;
    this.home();
    // the test kept on this device, or a new one that never began (nothing of it is kept)
    const k = this.kept(), isKept = k?.exam === cur.exam && k?.seed === cur.seed;
    const again = h("button", { class: "btn primary", type: "button", onclick: () => this.resume(cur) }, "Try again");
    const drop = isKept ? h("button", { class: "btn", type: "button", onclick: () => this.discard() }, "Discard the test") : null;
    mount($("#loadError"), h("p", {}, isKept ? "The questions could not be loaded. Check the connection and try again; a test you were taking is kept." : "The questions could not be loaded. Check the connection and try again."), again, drop);
    $("#loadError").hidden = false;
    again.focus();
  }

  /** The test kept on this device thrown away from the home screen (its questions could not be loaded). */
  discard() {
    if (!confirm("Discard the test you were taking? Your answers so far are lost.")) return;
    storage.remove(CURRENT_KEY);
    $("#loadError").hidden = true;
  }

  /** The tickets kept, checked again (a damaged one is dropped). */
  async loadTickets() {
    const codes = storage.get(TICKETS_KEY, []);
    const out = [];
    // without Web Crypto (a page not served over https) no ticket can be checked: none is known, the tests still run
    if (secure()) {
      for (const code of Array.isArray(codes) ? codes : []) {
        const r = await checkTicket(code, "9999-12-31");
        // (a ticket kept twice, once as its code and once as its link, is one ticket)
        if (r.ok && !out.some((t) => t.sig === r.ticket.sig)) out.push({ ...r.ticket, code: ticketCode(code) });
      }
    }
    this.tickets = out;
  }

  /**
   * Whether a test may be taken here: the one it needs passed, by a ticket kept on this device in the
   * name typed (a ticket of somebody else, kept on a shared phone, opens nothing for another name).
   */
  open(id) {
    const needs = EXAMS[id].needs, me = this.name();
    return !needs || this.tickets.some((t) => t.exam === needs && sameName(t.name, me));
  }

  name() {
    return cleanName($("#name").value);
  }

  show(screen) {
    for (const id of ["home", "quiz", "result"]) $(`#${id}`).hidden = id !== screen;
    $("#loadError").hidden = true;
    scrollTo({ top: 0 });
  }

  /* ------------------------------------------------------------------ home */

  home() {
    this.show("home");
    this.drawTests();
    this.drawTickets();
  }

  drawTests() {
    const named = this.name().length >= 2;
    mount($("#tests"), Object.values(EXAMS).map((x) => {
      const ok = this.open(x.id), have = this.tickets.filter((t) => t.exam === x.id).length;
      const n = x.topics.reduce((a, t) => a + t.count, 0);
      return h("article", { class: `exam-card exam-test kind-${x.code}` },
        h("p", { class: "eyebrow" }, x.sub, have ? " · passed" : ""),
        h("h2", { translate: "no" }, x.title),
        h("p", {}, x.hook),
        h("ul", { class: "exam-topics" }, x.topics.map((t) => h("li", {}, `${t.label} (${t.count})`))),
        h("p", { class: "hint" }, `${n} questions; ${Math.round(x.pass * 100)} % right to pass.`),
        ok
          ? h("button", { class: "btn primary big", type: "button", disabled: !named, onclick: () => this.start(x.id) }, have ? "Take it again" : "Start")
          : h("p", { class: "exam-locked" }, `First pass the ${EXAMS[x.needs].title} in the name typed above, on this device. Have one from another device? Open its QR code on this one and keep it.`),
        ok && !named ? h("p", { class: "hint" }, "Type your name above first.") : null,
      );
    }));
  }

  drawTickets() {
    $("#tickets").hidden = !this.tickets.length;
    mount($("#ticketList"), this.tickets.slice().reverse().map((t) =>
      h("button", { class: `exam-ticket-row kind-${t.kind}`, type: "button", onclick: () => this.showTicket(t) },
        h("strong", { translate: "no" }, EXAMS[t.exam].title), " ", h("span", { translate: "no" }, t.name), " · ", dateText(t.date), " · ", `${t.right}/${t.total}`)));
  }

  /** A ticket kept, on the result screen. */
  showTicket(t) {
    this.show("result");
    $("#rEyebrow").textContent = "Your ticket";
    $("#rTitle").textContent = EXAMS[t.exam].title;
    $("#rLead").textContent = "Show it to the lab staff: they scan the QR code with their phone.";
    mount($("#rTopics"));
    $("#rTopics").hidden = true;
    $("#rReview").hidden = true;
    this.drawTicket(t);
    mount($("#rActions"), h("button", { class: "btn", type: "button", onclick: () => this.home() }, "Back to the tests"));
  }

  /* ------------------------------------------------------------------ the test */

  async start(id) {
    const name = this.name();
    if (name.length < 2) {
      $("#name").focus();
      return;
    }
    if (!this.open(id)) {
      this.home();
      return;
    }
    this.test = null;
    // the test kept on this device goes on when it is the one started, by the same name (a shared tablet:
    // somebody else's test is not theirs to finish); another one started takes its place
    const kept = this.kept();
    if (kept?.exam === id && sameName(kept.name ?? "", name)) return this.resume(kept);
    const seed = new DataView(random(4).buffer).getUint32(0) || 1;
    await this.resume({ exam: id, seed, answers: [], at: 0, name });
  }

  async resume(cur) {
    let bank;
    try {
      bank = await this.bank(cur.exam);
    } catch {
      return this.failed(cur);
    }
    this.test = drawTest(cur.exam, bank, cur.seed, this.labMap);
    this.answers = Array.isArray(cur.answers) ? cur.answers.slice(0, this.test.questions.length) : [];
    this.at = Math.min(cur.at ?? 0, this.test.questions.length - 1);
    this.taker = cur.name ?? this.name();
    this.persist();
    this.show("quiz");
    this.drawQuestion();
  }

  persist() {
    storage.set(CURRENT_KEY, { exam: this.test.exam, seed: this.test.seed, answers: this.answers, at: this.at, name: this.taker });
  }

  drawQuestion() {
    const q = this.test.questions[this.at], n = this.test.questions.length, answered = this.answers[this.at] != null;
    const topic = EXAMS[this.test.exam].topics.find((t) => t.id === q.topic);
    $("#qExam").textContent = EXAMS[this.test.exam].title;
    $("#qCount").textContent = `Question ${this.at + 1} of ${n}`;
    $("#qTopic").textContent = topic.label;
    $("#qBar").style.width = `${((this.at + (answered ? 1 : 0)) / n) * 100}%`;
    $("#qText").textContent = q.text;
    mount($("#qPic"), q.picture ? picture(q.picture) : null);
    $("#qPic").hidden = !q.picture;
    const pics = q.options.some((o) => o?.picture);
    $("#qOptions").className = `exam-options${pics ? " pictures" : ""}`;
    mount($("#qOptions"), q.options.map((o, i) => {
      const chosen = this.answers[this.at] === i, right = i === q.answer;
      const state = !answered ? "" : right ? " right" : chosen ? " wrong" : " dim";
      const label = typeof o === "string" ? o : o.text;
      return h("button", { class: `exam-option${state}`, type: "button", disabled: answered, "aria-pressed": answered ? String(chosen) : null, "data-key": String(i + 1), onclick: () => this.answer(i) },
        h("span", { class: "key", "aria-hidden": "true" }, String(i + 1)),
        // a picture is named by what it shows (its aria-label), not by the option's name: that would be the answer
        o?.picture ? picture(o.picture) : h("span", { class: "text" }, label),
        answered && (right || chosen) ? h("span", { class: "verdict" }, right ? "Right" : "Your answer") : null);
    }));
    const why = $("#qWhy");
    if (answered) {
      const ok = this.answers[this.at] === q.answer;
      mount(why, h("p", { class: ok ? "ok" : "bad" }, h("strong", {}, ok ? "Right. " : "Not quite. "), q.why));
    } else mount(why);
    $("#nextBtn").hidden = !answered;
    $("#nextBtn").textContent = this.at + 1 < n ? "Next" : "See the result";
    if (answered) $("#nextBtn").focus({ preventScroll: true });
  }

  answer(i) {
    if (this.answers[this.at] != null) return;
    this.answers[this.at] = i;
    this.persist();
    this.drawQuestion();
    $("#qWhy").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  next() {
    if (this.answers[this.at] == null) return;
    if (this.at + 1 < this.test.questions.length) {
      this.at++;
      this.persist();
      this.drawQuestion();
      scrollTo({ top: 0 });
    } else this.finish();
  }

  leave() {
    if (!confirm("Leave the test? Your answers so far are lost.")) return;
    storage.remove(CURRENT_KEY);
    this.test = null;
    this.home();
  }

  key(e) {
    if ($("#quiz").hidden || e.target.closest?.("input, textarea")) return;
    const n = Number(e.key);
    if (n >= 1 && n <= 5 && this.answers[this.at] == null && n <= this.test.questions[this.at].options.length) this.answer(n - 1);
    else if (e.key === "Enter" && this.answers[this.at] != null && document.activeElement?.id !== "nextBtn") this.next();
  }

  /* ------------------------------------------------------------------ the result */

  async finish() {
    const s = scoreTest(this.test, this.answers), exam = EXAMS[this.test.exam];
    storage.remove(CURRENT_KEY);
    this.show("result");
    $("#rEyebrow").textContent = exam.title;
    $("#rTitle").textContent = s.passed ? "Passed" : "Not yet";
    $("#rLead").textContent = s.passed
      ? `${s.right} of ${s.total} right. Here is your ticket: show it to the lab staff before the exercise.`
      : `${s.right} of ${s.total} right; ${s.need} are needed. Look at what went wrong, then try again: the next test has other questions.`;
    $("#rTopics").hidden = false;
    mount($("#rTopics"), h("h2", {}, "By topic"), h("ul", { class: "exam-bars" }, s.topics.map((t) => h("li", {},
      h("span", {}, t.label), h("span", { class: "num" }, `${t.right}/${t.total}`),
      h("span", { class: "bar-track", "aria-hidden": "true" }, h("span", { class: `bar-fill${t.right === t.total ? "" : " part"}`, style: { width: `${t.total ? (t.right / t.total) * 100 : 0}%` } }))))));
    const review = $("#rReview");
    review.hidden = !s.wrong.length;
    mount(review, h("h2", {}, "To look at again"), h("ol", { class: "exam-review" }, s.wrong.map((i) => {
      const q = this.test.questions[i], right = q.options[q.answer];
      return h("li", {}, h("p", { class: "q" }, q.text), q.picture ? h("div", { class: "exam-pic small" }, picture(q.picture)) : null,
        h("p", {}, h("strong", {}, "Right: "), typeof right === "string" ? right : right.text),
        h("p", { class: "hint" }, q.why));
    })));
    mount($("#rTicket"));
    let stored = false;
    if (s.passed) {
      // the pass is kept apart from the test under way (which a new test replaces) until its ticket is stored
      const pass = { exam: exam.id, name: this.taker, date: localDate(), right: s.right, total: s.total };
      storage.set(PENDING_KEY, pass);
      try {
        const t = await this.store(pass);
        this.drawTicket({ ...t, exam: exam.id });
        stored = true;
      } catch (e) {
        mount($("#rTicket"), h("div", { class: "exam-card exam-error", role: "alert" },
          h("h2", {}, "Your ticket could not be made"),
          h("p", {}, secure() ? `The browser refused to sign it (${e?.message ?? e}).` : "This page is not served over https, and a browser signs tickets only on a secure page."),
          h("p", {}, "Your result is kept in this browser, for this address only: reload this page once it is served over https at this same address, and the ticket is made. Another address (the published site, localhost) does not see it: there, take the test again.")));
      }
    }
    const next = stored && exam.id === "bahnsteigkarte" ? EXAMS.fuehrerschein : null;
    mount($("#rActions"),
      s.passed ? null : h("button", { class: "btn primary big", type: "button", onclick: () => this.start(exam.id) }, "Try again"),
      next ? h("button", { class: "btn primary big", type: "button", onclick: () => this.start(next.id) }, h("span", {}, "On to the "), h("span", { translate: "no" }, next.title)) : null,
      h("button", { class: "btn", type: "button", onclick: () => this.home() }, "Back to the tests"));
  }

  /** A ticket's card with its buttons. */
  drawTicket(t) {
    const url = checkUrl(t.code), card = ticketCard(t, url);
    mount($("#rTicket"), card,
      h("div", { class: "exam-actions" },
        h("button", { class: "btn", type: "button", onclick: () => savePng(card, `${EXAMS[t.exam].id}-${t.date}.png`) }, "Save as picture"),
        h("a", { class: "btn", href: url, target: "_blank", rel: "noopener" }, "Open the check")),
      h("p", { class: "hint" }, "The QR code holds your name, the date and the result, signed: changed by hand, the check fails. The mark of the day is the same on every ticket made today."));
  }
}

const page = new ExamPage();
window.__exam = page; // for end-to-end tests
page.init();
