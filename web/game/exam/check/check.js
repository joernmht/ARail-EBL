// The check page of the EBL tests' tickets (game/exam/check/): the lab staff scan a ticket's QR code,
// which opens this page with the ticket's code after #. It says whether the ticket is genuine (its
// signature, arail/game/ticket.js), whose it is, of which test and day, how many days ago, and the mark
// of that day; above, today's mark, to compare with a student's screen at a glance. A code can also be
// pasted. A genuine ticket can be kept on this device (a student's own phone: the Führerschein opens
// with a Bahnsteigkarte kept).
import { EXAMS } from "../../../arail/game/exam.js";
import { checkTicket, dayMark, localDate, ticketCode } from "../../../arail/game/ticket.js";
import { $, h, mount, storage } from "../../../app/ui.js";
import { dateText } from "../card.js";
import { TICKETS_KEY } from "../keys.js";

/** "today", "yesterday", "5 days ago". */
const ago = (days) => (days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);

/** A mark of the day as a colour and a word. */
const markEl = (m) => h("span", {}, h("span", { class: "check-swatch", style: { background: m.hex }, "aria-hidden": "true" }), `${m.colour} · ${m.word}`);

/** Without Web Crypto (a page not served over https) nothing can be checked: say so. */
function insecure() {
  if (globalThis.crypto?.subtle) return false;
  mount($("#verdict"), h("div", { class: "check-verdict bad" }, h("p", { class: "big" }, "Cannot check here"), h("p", {}, "This page is not opened over https: a browser checks a signature only on a secure page. Open the link on the published site.")));
  return true;
}

async function today() {
  if (insecure()) return;
  const date = localDate(), m = await dayMark(date), el = $("#today");
  el.style.background = m.hex;
  el.classList.toggle("on-light", m.colour === "Gelb");
  mount(el, h("span", {}, h("span", { class: "k" }, `Today's mark, ${dateText(date)}`), h("span", { class: "v", translate: "no" }, `${m.colour} · ${m.word}`)));
}

/** Check a code and show the verdict. */
async function check(code) {
  const out = $("#verdict");
  if (!code) {
    mount(out);
    return;
  }
  if (insecure()) return;
  const r = await checkTicket(code);
  if (!r.ok) {
    mount(out, h("div", { class: "check-verdict bad" }, h("p", { class: "big" }, "Not valid"), h("p", {}, r.reason)));
    return;
  }
  // kept as the bare code, whatever was pasted (a link ends in it): the same ticket is kept once
  const t = r.ticket, exam = EXAMS[t.exam], bare = ticketCode(code);
  const keptNow = () => {
    const stored = storage.get(TICKETS_KEY, []);
    return (Array.isArray(stored) ? stored : []).map((c) => ticketCode(c) ?? c);
  };
  const kept = keptNow();
  const keep = h("button", { class: "btn", type: "button", onclick: () => {
    // (read again: a ticket stored meanwhile, in another tab, stays)
    const codes = [...new Set(keptNow())];
    storage.set(TICKETS_KEY, codes.includes(bare) ? codes : [...codes, bare]);
    keep.replaceWith(h("p", { class: "hint" }, "Kept on this phone: the EBL tests here open the next test for this name."));
  } }, "This is my ticket: keep it on this phone");
  mount(out, h("div", { class: "check-verdict ok" },
    h("p", { class: "big" }, "Genuine"),
    h("dl", {},
      h("dt", {}, "Test"), h("dd", { translate: "no" }, exam.title),
      h("dt", {}, "Name"), h("dd", { class: "name", translate: "no" }, t.name),
      h("dt", {}, "Date"), h("dd", {}, `${dateText(t.date)} (${ago(r.days)})`),
      h("dt", {}, "Result"), h("dd", {}, `${t.right} of ${t.total} right`),
      h("dt", {}, "Mark of its day"), h("dd", { translate: "no" }, markEl(t.mark)),
      h("dt", {}, "Ticket"), h("dd", { translate: "no" }, `No. ${t.serial}`)),
    r.days > 0 ? h("p", { class: "hint" }, `Made ${ago(r.days)}: its mark is that day's, not today's.`) : null,
    kept.includes(bare) ? null : keep));
}

$("#pasteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  check($("#code").value.trim());
});
/** The code after # (a link cut short may hold a broken %-sequence: then it is checked as it is, and found not valid). */
function hashCode() {
  const raw = location.hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

addEventListener("hashchange", () => check(hashCode()));
today();
check(hashCode());
