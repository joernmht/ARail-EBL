/**
 * The tickets of the EBL tests (exam.js): an EBL Bahnsteigkarte or an EBL Führerschein, with the
 * student's name, the date, the result and a QR code. The code is a link to the check page
 * (game/exam/check/), which says whether the ticket is genuine.
 *
 * What the code holds is signed (HMAC-SHA-256 with a key kept in this file, a little hidden): a name,
 * date or result changed by hand fails the check. That is enough for students who are not out to
 * break it, and no more: whoever reads this file can sign. A lab that wants its own tickets changes
 * KEY_PARTS on its copy of the site (and its tickets then check only there).
 *
 * The date is checked twice: it is in the signed code (the check page says how many days ago the
 * ticket was made), and every ticket carries the **mark of its day**: a word and a colour drawn from
 * the date with the same key. The check page shows today's mark, so the staff can see at a glance,
 * without scanning, that a ticket was made today.
 *
 * Runs in the browser and in Node.js (Web Crypto); without DOM.
 * @module arail/game/ticket
 */

/** The version of the code, its first field. */
export const TICKET_FORMAT = "1";

/** The tests a ticket can be for: their letter in the code. */
export const TICKET_KINDS = { B: "bahnsteigkarte", F: "fuehrerschein" };

/** The longest name a ticket takes (characters). */
export const NAME_MAX = 60;

/** The words and colours of the marks of the day (16 × 6 marks). */
export const MARK_WORDS = ["Weiche", "Signal", "Prellbock", "Schranke", "Bahnsteig", "Stellwerk", "Kurbel", "Hebel", "Formsignal", "Kelle", "Pfeife", "Laterne", "Fahrkarte", "Gleis", "Drehscheibe", "Lokschuppen"];
export const MARK_COLOURS = [
  { name: "Türkis", hex: "#0A777F" },
  { name: "Blau", hex: "#00008C" },
  { name: "Rot", hex: "#D20F41" },
  { name: "Orange", hex: "#C85000" },
  { name: "Gelb", hex: "#FFC700" },
  { name: "Dunkelblau", hex: "#001450" },
];

// the key, in parts: each part XOR its index and the word below, then hashed
const KEY_PARTS = [[19, 61, 47, 104, 120, 2, 23, 91], [55, 112, 9, 30, 88, 66, 17, 4], [101, 7, 73, 28, 46, 93, 120, 61], [14, 82, 39, 117, 5, 70, 33, 99]];
const KEY_WORD = "Eisenbahnbetriebslabor";

const enc = new TextEncoder();
let keyPromise = null;

/** The signing key (made once). */
function key() {
  keyPromise ??= (async () => {
    const raw = KEY_PARTS.flatMap((part, i) => part.map((b, j) => b ^ (i * 31 + j * 7) ^ KEY_WORD.charCodeAt((i * 8 + j) % KEY_WORD.length)));
    const material = await crypto.subtle.digest("SHA-256", new Uint8Array(raw));
    return crypto.subtle.importKey("raw", material, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  })();
  return keyPromise;
}

/** The HMAC of a text, as bytes. */
async function mac(text) {
  return new Uint8Array(await crypto.subtle.sign("HMAC", await key(), enc.encode(text)));
}

const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // without I, O, 0, 1: nothing to misread

/** Bytes as base-32 letters (5 bits each). */
export function base32(bytes) {
  let out = "", bits = 0, acc = 0;
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(acc >>> (bits - 5)) & 31];
      bits -= 5;
    }
    acc &= (1 << bits) - 1;
  }
  return bits ? out + B32[(acc << (5 - bits)) & 31] : out;
}

/** UTF-8 text as base64url, and back. */
export function toBase64Url(text) {
  let bin = "";
  for (const b of enc.encode(text)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromBase64Url(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/**
 * A name as a ticket keeps it: its letters in one form (NFC: "ö" as one character, however it was typed
 * or pasted), spaces folded, cut to NAME_MAX.
 */
export const cleanName = (name) => String(name ?? "").normalize("NFC").replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

/** Whether two names are one person's: the same letters, in whatever form and case (a ticket made before names were kept in one form too). */
export const sameName = (a, b) => cleanName(a).toLocaleLowerCase() === cleanName(b).toLocaleLowerCase();

/** A date as YYYY-MM-DD in the local time of the device. */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Days from one YYYY-MM-DD to another. */
export function daysBetween(from, to) {
  const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  return Math.round((t(to) - t(from)) / 86400000);
}

/**
 * The mark of a day: a word and a colour, drawn from the date with the key.
 * @param {string} date - YYYY-MM-DD
 * @returns {Promise<{word: string, colour: string, hex: string}>}
 */
export async function dayMark(date) {
  const m = await mac(`day|${date}`);
  const c = MARK_COLOURS[m[1] % MARK_COLOURS.length];
  return { word: MARK_WORDS[m[0] % MARK_WORDS.length], colour: c.name, hex: c.hex };
}

/**
 * Make a ticket.
 * @param {{kind: "B" | "F", name: string, date: string, right: number, total: number, serial: string}} t - serial: a few letters the page draws, so that two tickets of one person differ
 * @returns {Promise<{kind: string, name: string, date: string, right: number, total: number, serial: string, sig: string, code: string, mark: {word: string, colour: string, hex: string}}>}
 */
export async function issueTicket(t) {
  if (!TICKET_KINDS[t.kind]) throw new Error(`unknown ticket kind ${t.kind}`);
  const name = cleanName(t.name);
  if (!name) throw new Error("a ticket needs a name");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) throw new Error("a ticket needs a date as YYYY-MM-DD");
  const payload = JSON.stringify([TICKET_FORMAT, t.kind, name, t.date, t.right, t.total, t.serial]);
  const sig = base32((await mac(payload)).slice(0, 10));
  return { kind: t.kind, name, date: t.date, right: t.right, total: t.total, serial: t.serial, sig, code: `${toBase64Url(payload)}.${sig}`, mark: await dayMark(t.date) };
}

/** A ticket's code where it stands at the end of a text: its fields, a dot, its signature. */
const CODE = /([A-Za-z0-9_-]+)\.([A-Z2-9]{16})\s*$/;

/**
 * The ticket code in what was pasted or scanned: the code itself, or the end of a link to the check
 * page. Null when there is none.
 * @param {string} text
 * @returns {string | null}
 */
export function ticketCode(text) {
  const m = String(text ?? "").trim().match(CODE);
  return m ? `${m[1]}.${m[2]}` : null;
}

/**
 * Read and check a ticket's code (or a link that ends in it).
 * @param {string} code
 * @param {string} [today] - YYYY-MM-DD of the device that checks
 * @returns {Promise<{ok: boolean, reason?: string, ticket?: object, days?: number}>} ok: genuine; reason: why not
 */
export async function checkTicket(code, today = localDate()) {
  const m = String(code ?? "").trim().match(CODE);
  if (!m) return { ok: false, reason: "This is no ticket code." };
  let fields;
  try {
    fields = JSON.parse(fromBase64Url(m[1]));
  } catch {
    return { ok: false, reason: "The code is damaged." };
  }
  if (!Array.isArray(fields) || fields[0] !== TICKET_FORMAT || fields.length !== 7) return { ok: false, reason: "This ticket is of an unknown format." };
  const [, kind, name, date, right, total, serial] = fields;
  const sig = base32((await mac(JSON.stringify(fields))).slice(0, 10));
  if (sig !== m[2]) return { ok: false, reason: "The signature does not match: the ticket was changed or made elsewhere." };
  if (!TICKET_KINDS[kind] || typeof name !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, reason: "The ticket is incomplete." };
  const ticket = { kind, exam: TICKET_KINDS[kind], name, date, right, total, serial, sig, mark: await dayMark(date) };
  const days = daysBetween(date, today);
  if (days < 0) return { ok: false, reason: "The ticket is dated in the future.", ticket, days };
  return { ok: true, ticket, days };
}
