# The EBL tests: Bahnsteigkarte and Führerschein

Two short tests that a student passes before working in the railway operations lab (EBL), made for
a phone and built on **the lab's own photos** ([#304](https://github.com/joernmht/ARail-EBL/issues/304),
[#305](https://github.com/joernmht/ARail-EBL/issues/305)). Passing gives a ticket with a QR code that
the lab staff check before the exercise ([#306](https://github.com/joernmht/ARail-EBL/issues/306)).

**A proof of concept.** The tests ask about the lab, not about railways in general: where on the
layout a photo was taken, what is to be seen there, and the control table of the station the
students work. Today they use the 126 photos of the survey of 9 October 2026; every photo added to
the lab's photo map is one more question ([Adding photos](#adding-photos)).

- **The tests**: `game/exam/` ([open them](https://joernmht.github.io/ARail-EBL/game/exam/)), also in
  the game's menu under *Games → EBL tests*.
- **The check of a ticket**: `game/exam/check/`, opened by the ticket's QR code.

## The two tests

| | EBL Bahnsteigkarte (platform ticket) | EBL Führerschein (licence) |
| --- | --- | --- |
| Before | the first exercise in the lab | working the panel of Bf Neustadt |
| Topics, questions drawn | where on the layout 8, in the lab 2 | control table 6, in the lab 2 |
| To pass | 8 of 10 (80 %) | 7 of 8 (85 %) |
| Opens | always | with a Bahnsteigkarte kept on the device, in the name typed |

What each asks about:

- **Bahnsteigkarte.** A photo of the layout: *where was it taken?* Neustadt, Waldhof (south, north
  and the goods yard), Adorf and the test track, the corner by Hp Papiermühle, the left end with
  Bk Klausenburg and Bk Feldberg, the door and the swing bridge, the curve at the Neustadt end. And
  what is to be seen in the lab: the sign of Hp Papiermühle (what a Haltepunkt is), the left end
  (what a Blockstelle is), the gantry crane at Neustadt, the markers on the hybrid container train.
- **Führerschein.** The control table of Bf Neustadt, as the signaller's game has it (which route is
  lit, the points of a route and their positions, an empty cell, its speed, which routes can be set
  together, where a route starts), and the lab around the student: the full-size signal in the
  corner by Hp Papiermühle, the screens with the statistics of the lab's operation, Bf Neustadt on
  the table and how it is worked in the game.

## How a test is played

1. Type your name, as on your student ID. It is printed on the ticket and stays on the device.
2. Start a test. One question at a time: a picture, the question, the options as big buttons
   (pictures two by two). Tap one; the page marks it right or wrong and says why. *Next*.
3. The result: right answers by topic, what to look at again with the right answer and why, and,
   when passed, the ticket. Not passed: *Try again* draws another test.

Each attempt draws its questions anew, so two students do not get the same test and a second try
is not the first again. A test begun is kept with its answers: a reload goes on where it was, and an
answer given cannot be taken back. On a keyboard, 1 to 5 choose an option and Enter goes on.

If the questions cannot be loaded (the lab's Wi-Fi is gone, say), the page says so and offers *Try
again*. A test that was being taken stays kept on the device and goes on from its question then;
*Start* on the same test in the same name goes on with it too. Another test, or the same one in
another name (a shared tablet), takes its place, and *Discard the test* throws it away (after
asking), so a file that stays away blocks nothing else.

For screen readers every picture says what it shows. The plan of the station says where a lit route
runs by places (*from signal A at the left end of the station, over 3 points, 2 of them diverging,
into the middle of the 3 platform tracks*) and never by the name the question asks for, then the
names the picture writes, each with its place.

## Where the questions come from

The pool of a test is its **bank**, written by hand (`web/game/exam/bahnsteigkarte.json`,
`web/game/exam/fuehrerschein.json`), and questions **made from data** in `web/arail/game/exam.js`:

- from the **lab's photo map** (`web/lab-map/data.json`, the photos and where each was taken, made by
  the survey): every survey photo asks *where on the layout was this photo taken?* The right answer
  is its part of the layout; the wrong ones are other parts that do not share its first word (never
  *Adorf* against *Adorf east and test track*).
- from the station of the signaller's game (`STATION` of `web/arail/game/signaller.js`): its route
  table. When the station changes, these questions change with it.

A question of a bank, on a photo of the photo map:

```json
{
  "id": "b-crane", "topic": "lab",
  "text": "What is the orange frame across the tracks at Neustadt?",
  "picture": { "kind": "photo", "photo": "132513", "mark": [0.43, 0.84, 0.11] },
  "options": ["A gantry crane that loads containers between trains and trucks", "A signal bridge", "A footbridge for passengers", "The support of the overhead line"],
  "answer": 0,
  "why": "The container terminal at Neustadt: a gantry crane over the loading tracks moves containers between trains, trucks and the yard.",
  "source": "web/layouts/ebl-neustadt.json"
}
```

- `topic`: one of the test's topics. `answer`: the index of the right option (the options are
  shuffled when a test is drawn). `why`: shown after the answer, and in the review.
- `picture`: `photo` (`photo`: the id of a photo in the photo map; `mark`: `[x, y, r]`, a ring round
  what the question is about, as shares of the photo's width and height), `station` (the plan of
  Bf Neustadt; `highlight`: a `route`, `track`, `signal` or `point`; `labels`: `none`, `tracks`,
  `signals`, `platforms` or `all`), `table` (a row of its control table; `hide`: a point's cell or
  `kmh`, left empty).
- `options` are texts, or `{ "picture": {…}, "text": "…" }` for a choice between pictures (two photos
  to tell apart, say); the text is shown in the review only.
- `not_where` (of a bank): photos that make no *where* question. 131740 was taken from Adorf but shows
  the sign of Hp Papiermühle: a student who reads the sign would be marked wrong.
- `source`: where the fact comes from in this repository.

`tests/js/game-exam.test.js` checks the banks with `validateBank` (known topics, every photo in the
photo map, a ring inside its photo, two to five options, the answer among them, a reason, every id
once, at least twice as many questions in a topic as a test draws from it), that every survey photo
makes its question, that the route table's questions say what the table says, that a test is drawn by
its seed, that knowing the answers passes, that one slip more than allowed fails and that guessing
passes almost never (at most once in 300 tests).

## Adding photos

The tests grow with the photos; the lab adds them, nobody needs to write code:

1. **A photo of the layout**: add it to the photo map (`web/lab-map/photos/` and its entry in
   `web/lab-map/data.json` with its `place`, as the survey writes them). It is a *where* question at
   once. If it shows another place's sign, put its id in the bank's `not_where`.
2. **A question about what is in a photo** (a signal, a panel, a desk, a sign, a procedure): add it
   to a bank with `"picture": { "kind": "photo", "photo": "<id>", "mark": [x, y, r] }`. Find `x` and
   `y` as shares of the photo's width and height (0.5, 0.5 is its middle) and `r` as a share of its
   width. Write `why` so that it teaches; name the `source`.
3. A topic draws only when it has at least twice as many questions as it draws: with more photos of
   the workplaces, the Führerschein can draw more of *In the lab* (`count` in `EXAMS`).

What the lab knows best, and ARail does not, belongs in the banks: the lab's own control tables,
the panels and desks of its interlockings, its rules for a session. Photos of these, with questions
from the lab's staff, turn this proof of concept into the lab's Führerschein.

## The tickets

A passed test gives a ticket: the test, the name, the date, the result, a serial, the **mark of the
day** and a QR code. The QR code holds a link to the check page with the ticket's code after `#`:
any phone camera opens it.

- **Signed.** The code is the ticket's fields (as JSON, in base64url) and their HMAC-SHA-256, cut to
  80 bits in base 32 (`web/arail/game/ticket.js`, Web Crypto). A name, date or result changed by
  hand no longer matches the signature: the check says *Not valid*.
- **The date, checked twice.** The date is in the signed code, and the check page says how many
  days ago the ticket was made. And every ticket carries the mark of its day, a word and a colour
  drawn from the date with the same key (*Dunkelblau · Fahrkarte*): the check page shows today's
  mark at its top, so the staff see at a glance, without scanning, that a ticket on a student's
  screen was made today.
- **What to look at** on the check page: *Genuine*; the name (the student's ID); the date; the mark.
- **Kept on the device.** The tickets are kept in the browser and listed on the tests' page. A
  genuine ticket opened on the check page can be kept on that device (*This is my ticket: keep it on
  this phone*): a Bahnsteigkarte passed on a laptop opens the Führerschein on the phone. It opens
  it only for the name on the ticket, so a ticket kept by mistake on a staff phone or a shared
  tablet opens nothing for anybody else. The name counts by its letters, not by how they were
  typed: "ö" pasted as "o" with a combining mark and "ö" from the phone's keyboard are the same
  name, in capitals or not. A ticket is kept once, whether its link or its bare code was opened or
  pasted.
- **Save as picture** saves the card as a PNG.

How hard it is to forge: the key is in the published code, hidden in parts. That stops a changed
name or date and a ticket made up by hand, which is what the tests need; it does not stop somebody
who reads the source and signs a ticket of their own. A lab that wants tickets only it can check
changes `KEY_PARTS` in its copy of the site: its tickets then check only there. Everything runs in
the browser; nothing is sent anywhere. Web Crypto needs a secure page: the published site
(https) or `localhost`. On a page served over plain http (a lab's LAN address) the tests run, but a
ticket cannot be signed: the page says so and keeps the pass in this browser, apart from any test
begun afterwards, and makes its ticket when the page is next loaded securely at the same address.
The browser keeps it per address: the published site does not see a pass kept at a lab's http
address. The check page says it cannot check there.

The QR code is made by ARail's own encoder (`web/arail/core/qr.js`, byte mode, level M), without a
library; its test reads every code back from its modules and checks each block's Reed–Solomon
syndromes.

## Not a mission

A test has right answers; a mission has decisions without them
([How to develop the game](mission-design.md)). The tests check what a student must know before
the missions and the exercises in the lab, and say why after every answer; they are not in the line
of missions and give no stars.

## The code

`web/arail/game/exam.js` (the tests, the made questions, drawing and scoring), `web/arail/game/ticket.js`
(tickets and the mark of the day), `web/arail/core/qr.js` (QR codes); the page `web/game/exam/`
(`exam.js`, the pictures `pictures.js`, the ticket's card `card.js`, the check `check/check.js`).
Tests: `tests/js/game-exam.test.js`, `tests/e2e/exam.spec.js`.
