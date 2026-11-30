// The ticket of an EBL test as a card (game/exam/ and its check page): the test, the name, the date,
// the result, the mark of the day and the QR code that opens the check page. Drawn as SVG, so that it
// is sharp on a phone and can be saved as a picture.
import { qrEncode, qrPath } from "../../arail/core/qr.js";
import { EXAMS } from "../../arail/game/exam.js";
import { TICKET_KINDS } from "../../arail/game/ticket.js";
import { svg } from "./pictures.js";

/** The link a ticket's QR code holds: the check page of this site, with the code after #. */
export function checkUrl(code, loc = location) {
  return new URL(`check/#${code}`, new URL("./", loc.href.split("#")[0].replace(/check\/?(\?.*)?$/, ""))).href;
}

/** A date as people read it: 30 Nov 2026. */
export function dateText(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * The card of a ticket.
 * @param {{kind: string, name: string, date: string, right: number, total: number, serial: string, sig: string, code: string, mark: {word: string, colour: string, hex: string}}} t
 * @param {string} url - what the QR code holds
 * @returns {SVGSVGElement}
 */
export function ticketCard(t, url) {
  const exam = EXAMS[TICKET_KINDS[t.kind]], W = 340, qr = qrEncode(url, { level: "M" });
  const side = qr.size + 8, qrPx = 196, qrY = 290;
  const dark = t.mark.word && ["Gelb"].includes(t.mark.colour) ? "#001450" : "#ffffff";
  return svg("svg", { class: `ticket kind-${t.kind}`, viewBox: `0 0 ${W} 520`, role: "img", "aria-label": `${exam.title} of ${t.name}, ${dateText(t.date)}, ${t.right} of ${t.total} right, mark of the day ${t.mark.colour} ${t.mark.word}` },
    svg("rect", { class: "t-paper", x: 1, y: 1, width: W - 2, height: 518, rx: 14 }),
    svg("path", { class: "t-band", d: `M1 15 A14 14 0 0 1 15 1 H${W - 15} A14 14 0 0 1 ${W - 1} 15 V96 H1 Z` }),
    t.kind === "B" ? svg("circle", { class: "t-hole", cx: W - 34, cy: 48, r: 9 }) : null,
    svg("text", { class: "t-eyebrow", x: 20, y: 30 }, "Railway operations lab · ARail"),
    svg("text", { class: "t-title", x: 20, y: 62 }, exam.title),
    svg("text", { class: "t-sub", x: 20, y: 84 }, exam.sub),
    svg("text", { class: "t-k", x: 20, y: 126 }, "Name"),
    svg("text", { class: "t-name", x: 20, y: 152, textLength: t.name.length > 22 ? W - 40 : null, lengthAdjust: "spacingAndGlyphs" }, t.name),
    svg("text", { class: "t-k", x: 20, y: 186 }, "Date"),
    svg("text", { class: "t-v", x: 20, y: 208 }, dateText(t.date)),
    svg("text", { class: "t-k", x: 170, y: 186 }, "Result"),
    svg("text", { class: "t-v", x: 170, y: 208 }, `${t.right} / ${t.total} right`),
    svg("rect", { x: 20, y: 226, width: W - 40, height: 46, rx: 8, fill: t.mark.hex }),
    svg("text", { class: "t-mark-k", x: 34, y: 245, fill: dark }, "Mark of the day"),
    svg("text", { class: "t-mark", x: 34, y: 265, fill: dark }, `${t.mark.colour} · ${t.mark.word}`),
    svg("rect", { x: (W - qrPx) / 2 - 4, y: qrY - 4, width: qrPx + 8, height: qrPx + 8, rx: 6, fill: "#ffffff" }),
    svg("svg", { x: (W - qrPx) / 2, y: qrY, width: qrPx, height: qrPx, viewBox: `0 0 ${side} ${side}`, "shape-rendering": "crispEdges" },
      svg("rect", { width: side, height: side, fill: "#ffffff" }),
      svg("path", { d: qrPath(qr, 4), fill: "#000000" })),
    svg("text", { class: "t-foot", x: W / 2, y: 506, "text-anchor": "middle" }, `No. ${t.serial} · ${t.sig.slice(0, 4)} ${t.sig.slice(4, 8)}`),
  );
}

/** Save a card as a PNG picture (it draws the SVG onto a canvas at twice its size). */
export async function savePng(card, filename) {
  const clone = card.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", "680");
  clone.setAttribute("height", "1040");
  // the styles of the page, inlined: the picture has no stylesheet of its own
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = CARD_CSS;
  clone.prepend(style);
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise((ok, fail) => {
      img.onload = ok;
      img.onerror = fail;
      img.src = url;
    });
    const canvas = Object.assign(document.createElement("canvas"), { width: 680, height: 1040 });
    canvas.getContext("2d").drawImage(img, 0, 0, 680, 1040);
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: filename });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The card's look when it is saved as a picture (in the page, exam.css draws it the same). */
const CARD_CSS = `
.t-paper { fill: #ffffff; stroke: #d6e6e7; }
.kind-B .t-band { fill: #0A777F; } .kind-F .t-band { fill: #001450; }
.t-hole { fill: #f3f7f8; }
text { font-family: "Noto Sans", system-ui, sans-serif; }
.t-eyebrow { fill: #e6f4f4; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
.t-title { fill: #ffffff; font-size: 25px; font-weight: 800; }
.t-sub { fill: #e6f4f4; font-size: 14px; }
.t-k { fill: #566782; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; }
.t-name { fill: #0c1f3a; font-size: 24px; font-weight: 800; }
.t-v { fill: #0c1f3a; font-size: 17px; font-weight: 700; }
.t-mark-k { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; }
.t-mark { font-size: 17px; font-weight: 800; }
.t-foot { fill: #566782; font-size: 11px; font-family: "Noto Sans Mono", ui-monospace, monospace; }
`;
export { CARD_CSS };
