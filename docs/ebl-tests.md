# The EBL tests: Bahnsteigkarte and Führerschein

Two short tests that a student passes before working in the railway operations lab (EBL), made for
a phone and mostly pictures to tap ([#304](https://github.com/joernmht/ARail-EBL/issues/304),
[#305](https://github.com/joernmht/ARail-EBL/issues/305)). Passing gives a ticket with a QR code that
the lab staff check before the exercise ([#306](https://github.com/joernmht/ARail-EBL/issues/306)).

- **The tests**: `game/exam/` ([open them](https://joernmht.github.io/ARail-EBL/game/exam/)), also in
  the game's menu under *Games → EBL tests*.
- **The check of a ticket**: `game/exam/check/`, opened by the ticket's QR code.

## The two tests

| | EBL Bahnsteigkarte (platform ticket) | EBL Führerschein (licence) |
| --- | --- | --- |
| Before | the first exercise in the lab | working the panel |
| Topics, questions drawn | stations and lines 4, control technology 3, basic elements 3, train types 2 | control table 5, signals 6, signalling rules 5, when something fails 4 |
| To pass | 10 of 12 (80 %) | 17 of 20 (85 %) |
| Opens | always | with a Bahnsteigkarte kept on the device, in the name typed |

What each asks about:

- **Bahnsteigkarte.** Where the stations are and how they connect (Bf Neustadt between Bergheim and
  Talsee, its tracks G1 to G3 and platforms, Waldhof and the RB 30, the staging yard, the light rail
  along the windows, the container terminal, the scale); the control technology (mechanical, relay
  and electronic interlockings, how a route is set, what the panel's colours mean, who works the
  interlocking, what it checks); the basic elements (points, buffer stops, level crossings,
  balises, axle counters, the overhead line, a route, an island platform); the train types
  (intercity, Regional-Express, multiple units electric and diesel, freight trains and their
  wagons).
- **Führerschein.** The control table of Bf Neustadt (which route is lit, the points of a route and
  their positions, an empty cell, its speed, which routes can be set together, where a route
  starts); every signal (Hp 0 to Hp 2 as lights and as semaphores, Vr 0 and Vr 1, Ks 1, Ks 1
  flashing, Ks 2, Zs 1, Zs 7, Sh 0, Sh 1, Zs 3 and Zs 3v, Lf 6 and Lf 7, Sh 2, Ra 12): a picture and
  what it tells, or a name and its picture; the rules (a route released behind the train, a locked
  point, flank protection, the overlap, the dispatching rule and the waiting time, a closed track,
  what is reported); and what to do when something fails (a signal that stays at stop and Zs 1, the
  repair team and the closure, a section shown occupied, a point without its end position, a
  signal passed at stop, an obstacle on the track).

## How a test is played

1. Type your name, as on your student ID. It is printed on the ticket and stays on the device.
2. Start a test. One question at a time: a picture, the question, the options as big buttons
   (pictures two by two). Tap one; the page marks it right or wrong and says why. *Next*.
3. The result: right answers by topic, what to look at again with the right answer and why, and,
   when passed, the ticket. Not passed: *Try again* draws another test.

Each attempt draws its questions anew, so two students do not get the same test and a second try
is not the first again. A test begun is kept with its answers: a reload goes on where it was, and an
answer given cannot be taken back. On a keyboard, 1 to 5 choose an option and Enter goes on.

## Where the questions come from

The pool of a test is its **bank**, written by hand (`web/game/exam/bahnsteigkarte.json`,
`web/game/exam/fuehrerschein.json`), and questions **made from data** in
`web/arail/game/exam.js`:

- from the station of the signaller's game (`STATION` of `web/arail/game/signaller.js`): its tracks,
  platforms, signals and route table. When the station changes, these questions change with it.
- from the catalogue of signals (`SIGNALS`): their names, German names and what they tell the
  driver, after the German signalling rules (Ril 301), simplified for teaching. Signals that tell
  the same (Ks 2 and Vr 0, Hp 1 and Ks 1, Hp 0 and Sh 0) are never the wrong answer for each other
  (`SIGNAL_TWINS`).

A question of a bank:

```json
{
  "id": "b-el-points", "topic": "elements",
  "text": "What is shown?",
  "picture": { "kind": "element", "show": "points" },
  "options": ["Points (a switch, Weiche)", "A level crossing", "A buffer stop", "A crossing of two tracks without moving parts"],
  "answer": 0,
  "why": "Points lead a train from one track onto one of two: their blades move to straight (+) or diverging (−).",
  "source": "web/arail/game/signaller.js"
}
```

- `topic`: one of the test's topics. `answer`: the index of the right option (the options are
  shuffled when a test is drawn). `why`: shown after the answer, and in the review.
- `options` are texts, or `{ "picture": {…}, "text": "…" }` for a choice between pictures (the text
  is shown only in the review: a picture is named for screen readers by what it shows, never by its
  name, which would be the answer).
- `picture`: `signal` (`signal`: an id of `SIGNALS`), `station` (`highlight`: a `route`, `track`,
  `signal` or `point`; `labels`: `none`, `tracks`, `signals`, `platforms` or `all`), `table`
  (`route`, `hide`: a point whose cell is left empty), `train`, `element`, `panel`, `interlocking`
  (`show`: one of `PICTURES`).
- `source`: where the fact comes from in this repository. **Questions on the lab come from what
  ARail knows of it** (its layouts and guides), not from the lab's own documents: the lab staff
  should read the banks and correct or add what the lab teaches.

`tests/js/game-exam.test.js` checks the banks with `validateBank` (known topics and pictures, two to
five options, the answer among them, a reason, every id once, at least twice as many questions in a
topic as a test draws from it), that the made questions say what the route table says, that a test
is drawn by its seed with the topics' counts, that knowing the answers passes, that one slip more
than allowed fails and that guessing passes almost never (at most once in 300 tests).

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
  tablet opens nothing for anybody else.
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
