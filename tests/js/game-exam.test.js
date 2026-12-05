// The EBL tests (arail/game/exam.js), their tickets (arail/game/ticket.js) and the QR code encoder
// (arail/core/qr.js): the banks are sound and their photos are in the lab's photo map, every survey
// photo asks where it was taken, a test is drawn by its seed with the right mix of topics,
// knowing the answers passes and guessing does not, a ticket checks only as it was signed, and a QR
// code read back from its modules gives the text it was made of.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { qrEncode, qrPath } from "../../web/arail/core/qr.js";
import { createRng } from "../../web/arail/core/math.js";
import { EXAMS, compatible, drawTest, passMark, photoQuestions, pictureProblem, poolOf, scoreTest, stationQuestions, validateBank } from "../../web/arail/game/exam.js";
import { STATION } from "../../web/arail/game/signaller.js";
import { checkTicket, cleanName, dayMark, daysBetween, fromBase64Url, issueTicket, sameName, ticketCode, toBase64Url } from "../../web/arail/game/ticket.js";
import { ROOT } from "./helpers.js";

const bank = (id) => JSON.parse(readFileSync(join(ROOT, "web/game/exam", EXAMS[id].bank), "utf8"));
const LAB = JSON.parse(readFileSync(join(ROOT, "web/lab-map/data.json"), "utf8"));

test("the banks and the questions made from data are sound; every photo is in the lab's photo map", () => {
  for (const id of Object.keys(EXAMS)) assert.deepEqual(validateBank(bank(id), id, LAB), [], id);
  assert.match(pictureProblem({ kind: "photo", photo: "nope" }, LAB), /no photo nope/);
  assert.match(pictureProblem({ kind: "photo", photo: "132504", mark: [0.5, 2, 0.1] }, LAB), /a mark/);
  assert.equal(pictureProblem({ kind: "photo", photo: "132504", mark: [0.5, 0.5, 0.1] }, LAB), null);
  for (const p of LAB.photos) {
    const file = join(ROOT, "web/lab-map", p.image);
    assert.ok(readFileSync(file).length, file);
  }
});

test("every survey photo asks where on the layout it was taken; a photo added to the map is a question", () => {
  const qs = photoQuestions(LAB), survey = LAB.photos.filter((p) => /^\d+$/.test(p.id));
  assert.equal(qs.length, survey.length);
  const first = (s) => s.split(/[\s:,]/)[0];
  for (const q of qs) {
    const ph = LAB.photos.find((p) => p.id === q.picture.photo);
    assert.equal(q.options[0], ph.place);
    assert.ok(q.options.length >= 3);
    for (const o of q.options.slice(1)) assert.notEqual(first(o), first(ph.place), `${q.id}: ${o} is too close to ${ph.place}`);
  }
  // a small lab: with three or six other places every photo still gets three different wrong answers
  for (const n of [4, 5, 7, 10]) {
    const small = { photos: Array.from({ length: n }, (_, i) => ({ id: String(100 + i), place: `Ort${i} Halle`, image: "x.jpg" })) };
    const made = photoQuestions(small);
    assert.equal(made.length, n, `${n} places: a question for every photo`);
    for (const q of made) assert.equal(new Set(q.options).size, 4, `${n} places, ${q.id}: ${q.options.join(" | ")}`);
  }
  const more = { photos: [...LAB.photos, { id: "999999", place: "Neustadt", image: "photos/131720.jpg" }] };
  assert.equal(photoQuestions(more).length, qs.length + 1);
  // a photo a bank keeps out of the "where" questions (it shows another place's sign)
  assert.ok(!poolOf("bahnsteigkarte", bank("bahnsteigkarte"), LAB).some((q) => q.id === "photo-where-131740"));
});

test("every question of a bank names where its facts come from, and the file exists", () => {
  for (const id of Object.keys(EXAMS)) {
    for (const q of bank(id).questions) {
      if (q.source == null) continue;
      assert.ok(readFileSync(join(ROOT, q.source), "utf8").length, `${q.id}: ${q.source}`);
    }
  }
});

test("the made questions say what the station's route table says", () => {
  const qs = stationQuestions();
  for (const r of STATION.routes) {
    const pts = qs.find((q) => q.id === `gen-points-${r.id}`);
    if (pts) assert.match(pts.options[0], new RegExp(Object.entries(r.points).map(([w, p]) => `${w} ${p === "+" ? "\\+" : "−"}`).join(", ")));
    const speed = qs.find((q) => q.id === `gen-speed-${r.id}`);
    assert.equal(speed.options[0], `${Math.round(r.speed * 3.6)} km/h`);
    assert.equal(speed.picture.hide, "kmh", "the table it shows does not print its answer");
    const together = qs.find((q) => q.id === `gen-together-${r.id}`);
    if (together) {
      const byName = (n) => STATION.routes.find((x) => `${x.from} → ${x.to}` === n);
      assert.ok(compatible(r, byName(together.options[0])), `${r.id}: the right answer can be set with it`);
      for (const o of together.options.slice(1)) assert.ok(!compatible(r, byName(o)), `${r.id}: ${o} conflicts`);
    }
  }
});

test("a test is drawn by its seed: the topics' counts, shuffled options, the answer moved with them", () => {
  for (const id of Object.keys(EXAMS)) {
    const b = bank(id), a = drawTest(id, b, 7, LAB), again = drawTest(id, b, 7, LAB), other = drawTest(id, b, 8, LAB);
    assert.deepEqual(a, again);
    assert.notDeepEqual(a.questions.map((q) => q.id), other.questions.map((q) => q.id));
    for (const t of EXAMS[id].topics) assert.equal(a.questions.filter((q) => q.topic === t.id).length, t.count, `${id} ${t.id}`);
    assert.equal(new Set(a.questions.map((q) => q.id)).size, a.questions.length, "no question twice");
    const pool = new Map(poolOf(id, b, LAB).map((q) => [q.id, q]));
    for (const q of a.questions) {
      const orig = pool.get(q.id);
      assert.deepEqual(q.options[q.answer], orig.options[orig.answer ?? 0], `${q.id}: the answer moved with its option`);
    }
  }
});

test("the right answer is not always in the same place", () => {
  const places = new Set();
  for (let seed = 1; seed < 30; seed++) for (const q of drawTest("bahnsteigkarte", bank("bahnsteigkarte"), seed, LAB).questions) places.add(q.answer);
  assert.ok(places.size >= 3);
});

test("whoever knows the answers passes; guessing does not; one slip too many fails", () => {
  for (const id of Object.keys(EXAMS)) {
    const b = bank(id);
    let guessed = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const t = drawTest(id, b, seed, LAB), rng = createRng(seed * 31);
      assert.equal(scoreTest(t, t.questions.map((q) => q.answer)).passed, true);
      if (scoreTest(t, t.questions.map((q) => rng.int(q.options.length))).passed) guessed++;
      const need = passMark(id, t.questions.length), wrongN = t.questions.length - need + 1;
      const slips = t.questions.map((q, i) => (i < wrongN ? (q.answer + 1) % q.options.length : q.answer));
      assert.equal(scoreTest(t, slips).passed, false);
    }
    assert.ok(guessed <= 1, `${id}: guessing passed ${guessed} of 300`);
  }
  assert.equal(passMark("bahnsteigkarte", 10), 8);
  assert.equal(passMark("fuehrerschein", 8), 7);
});

test("a ticket checks as it was signed; a changed name, date or result does not", async () => {
  const t = await issueTicket({ kind: "B", name: "  Lerche   Sperling ", date: "2026-11-30", right: 11, total: 12, serial: "ABC234" });
  assert.equal(t.name, "Lerche Sperling");
  const ok = await checkTicket(t.code, "2026-11-30");
  assert.equal(ok.ok, true);
  assert.equal(ok.days, 0);
  assert.deepEqual([ok.ticket.name, ok.ticket.exam, ok.ticket.right, ok.ticket.total], ["Lerche Sperling", "bahnsteigkarte", 11, 12]);
  assert.equal((await checkTicket(`https://example.org/game/exam/check/#${t.code}`, "2026-12-03")).days, 3);

  const [payload, sig] = t.code.split(".");
  const fields = JSON.parse(fromBase64Url(payload));
  for (const [i, v] of [[2, "Fink Amsel"], [3, "2026-12-01"], [4, 12]]) {
    const forged = fields.slice();
    forged[i] = v;
    const r = await checkTicket(`${toBase64Url(JSON.stringify(forged))}.${sig}`, "2026-12-05");
    assert.equal(r.ok, false, `field ${i} changed`);
    assert.match(r.reason, /signature/);
  }
  assert.equal((await checkTicket(t.code, "2026-11-29")).ok, false, "dated in the future");
  assert.equal((await checkTicket("nonsense")).ok, false);
  assert.equal((await checkTicket(`${payload.slice(0, -2)}.${sig}`)).ok, false);
});

test("names keep their letters; the mark of a day is the same for every ticket of that day", async () => {
  const t = await issueTicket({ kind: "F", name: "Wróbel Sikora", date: "2026-11-30", right: 18, total: 20, serial: "XY2345" });
  assert.equal((await checkTicket(t.code, "2026-11-30")).ticket.name, "Wróbel Sikora");
  assert.deepEqual(t.mark, await dayMark("2026-11-30"));
  const marks = new Set();
  for (let d = 1; d <= 28; d++) marks.add(JSON.stringify(await dayMark(`2026-02-${String(d).padStart(2, "0")}`)));
  assert.ok(marks.size >= 20, "the marks of the days differ");
  assert.equal(cleanName("x".repeat(80)).length, 60);
  // a name pasted in decomposed form (o and a combining mark) is the name typed (ö as one character)
  const typed = "M\u00f6we Zaunk\u00f6nig", pasted = "Mo\u0308we Zaunko\u0308nig";
  assert.notEqual(typed, pasted);
  assert.equal(cleanName(pasted), typed);
  const made = await issueTicket({ kind: "B", name: pasted, date: "2026-11-30", right: 12, total: 12, serial: "NF2345" });
  assert.equal(made.name, typed);
  assert.equal((await checkTicket(made.code, "2026-11-30")).ticket.name, typed);
  assert.equal(sameName(pasted, "m\u00f6we  zaunk\u00f6nig "), true);
  assert.equal(sameName(typed, "Mowe Zaunkonig"), false);
  // the code in what was pasted: itself, or the end of a link to the check page
  assert.equal(ticketCode(`https://example.org/game/exam/check/#${made.code}`), made.code);
  assert.equal(ticketCode(` ${made.code}\n`), made.code);
  assert.equal(ticketCode("nonsense"), null);
  assert.equal(daysBetween("2026-12-31", "2027-01-02"), 2);
  await assert.rejects(issueTicket({ kind: "B", name: " ", date: "2026-11-30", right: 1, total: 1, serial: "A" }));
});

/* ------------------------------------------------------------------ QR codes */

// A reader of what qrEncode makes (byte mode): the format bits, the mask, the codewords in their
// zigzag, the blocks, the Reed–Solomon check (all syndromes zero) and the bytes.
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const gmul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];

function readQr(q, eccPerBlock, blocks) {
  const m = q.modules, size = q.size;
  let fmt = 0;
  for (let i = 0; i <= 5; i++) fmt |= (m[i][8] ? 1 : 0) << i;
  fmt |= (m[7][8] ? 1 : 0) << 6;
  fmt |= (m[8][8] ? 1 : 0) << 7;
  fmt |= (m[8][7] ? 1 : 0) << 8;
  for (let i = 9; i < 15; i++) fmt |= (m[8][14 - i] ? 1 : 0) << i;
  fmt ^= 0x5412;
  const mask = (fmt >> 10) & 7;
  // the function patterns, as qrEncode marks them: made again with an empty text of the same version
  const fn = functionModules(q.version, size);
  const bits = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fn[y][x]) bits.push(m[y][x] !== MASKS[mask](x, y) ? 1 : 0);
    }
  }
  const raw = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) raw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const total = raw.length, nShort = blocks - (total % blocks), shortLen = Math.floor(total / blocks);
  // every block as long as a long one; a short one has a gap where the long ones have their last data codeword
  const bl = Array.from({ length: blocks }, () => new Array(shortLen + 1).fill(0));
  let k = 0;
  for (let i = 0; i <= shortLen; i++) for (let j = 0; j < blocks; j++) {
    if (i === shortLen - eccPerBlock && j < nShort) continue;
    bl[j][i] = raw[k++];
  }
  bl.forEach((b, j) => j < nShort && b.splice(shortLen - eccPerBlock, 1));
  const data = [];
  for (const b of bl) {
    // syndromes of the block (data and error correction): all zero when it is a codeword
    for (let s = 0; s < eccPerBlock; s++) {
      let acc = 0;
      for (const c of b) acc = gmul(acc, EXP[s]) ^ c;
      assert.equal(acc, 0, `syndrome ${s}`);
    }
    data.push(...b.slice(0, b.length - eccPerBlock));
  }
  const bs = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1));
  const num = (at, n) => bs.slice(at, at + n).reduce((a, b) => (a << 1) | b, 0);
  assert.equal(num(0, 4), 4, "byte mode");
  const cb = q.version < 10 ? 8 : 16, len = num(4, cb);
  return new TextDecoder().decode(Uint8Array.from({ length: len }, (_, i) => num(4 + cb + i * 8, 8)));
}

function functionModules(ver, size) {
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const mark = (x, y) => x >= 0 && y >= 0 && x < size && y < size && (fn[y][x] = true);
  for (let i = 0; i < size; i++) mark(6, i), mark(i, 6);
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) mark(cx + dx, cy + dy);
  if (ver > 1) {
    const n = Math.floor(ver / 7) + 2, step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, al = [6];
    for (let pos = size - 7; al.length < n; pos -= step) al.splice(1, 0, pos);
    al.forEach((cx, i) => al.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) mark(cx + dx, cy + dy);
    }));
  }
  for (let i = 0; i < 9; i++) mark(8, i), mark(i, 8);
  for (let i = 0; i < 8; i++) mark(size - 1 - i, 8), mark(8, size - 1 - i);
  if (ver >= 7) for (let i = 0; i < 18; i++) mark(size - 11 + (i % 3), Math.floor(i / 3)), mark(Math.floor(i / 3), size - 11 + (i % 3));
  return fn;
}

// level M: error correction codewords per block and blocks, versions 1–12
const M_ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22], M_BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8];

test("a QR code read back from its modules gives its text, with every block a Reed–Solomon codeword", () => {
  const texts = ["A", "HELLO WORLD", "https://joernmht.github.io/ARail-EBL/game/exam/check/#WyIxIiwiQiIsIkxlcmNoZSBTcGVybGluZyIsIjIwMjYtMTEtMzAiLDExLDEyLCIyRFhMNVoiXQ.NZSUG4Q5886ED2VU", "Grünfink Ä ö ü ß €", "x".repeat(250)];
  for (const text of texts) {
    const q = qrEncode(text, { level: "M" });
    assert.ok(q.version <= 12);
    assert.equal(q.size, q.version * 4 + 17);
    assert.equal(readQr(q, M_ECC[q.version], M_BLOCKS[q.version]), text);
  }
});

test("a QR code's finder patterns, timing and dark module are where the standard puts them", () => {
  const q = qrEncode("finder", { level: "H" }), m = q.modules, s = q.size;
  for (const [x0, y0] of [[0, 0], [s - 7, 0], [0, s - 7]]) {
    for (let i = 0; i < 7; i++) {
      assert.equal(m[y0][x0 + i], true);
      assert.equal(m[y0 + 6][x0 + i], true);
    }
    assert.equal(m[y0 + 3][x0 + 3], true);
    assert.equal(m[y0 + 1][x0 + 1], false);
  }
  for (let i = 8; i < s - 8; i++) assert.equal(m[6][i], i % 2 === 0);
  assert.equal(m[s - 8][8], true);
  assert.match(qrPath(q), /^M4 4h7v1h-7z/);
  assert.throws(() => qrEncode("x".repeat(3000), { level: "H" }));
});
