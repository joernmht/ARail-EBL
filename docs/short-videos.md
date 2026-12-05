# Short videos: the story, the design, the steps

The project page opens with a short video that tells what ARail is without a word of explanation
around it. This guide describes its concept and its design, so that more short videos can be made
the same way: for a talk, a fair, a social post, one module of ARail. The tools behind it are
described in [Videos of the lab](videos.md).

## The concept

A short video is a story in four parts. Every line of it gets exactly two views, and the two are
different perspectives ([Two views a line](#two-views-a-line)):

1. **The hook: the real lab** (about 5 s). The model railway as it is, real footage, moving trains:
   the phone panning along the table, then the phone down at the tracks as a train passes. The first
   line, in the first row: *A real lab is awesome.*
2. **The turn** (about 6 s). *But what if…* is typed into the second row while the real picture
   fades into ARail, once: the one transition from real to virtual in the whole video. The viewer
   sees that the same table gets a second layer. Its second view is the same town from above.
3. **The ideas** (most of the video). In the third row, one line per idea, each fitting the pictures
   it is typed over: *…there are houses.*, *…there are trees.*, *…there are cars.*, *…there are ways to
   the office.*, *…there is a container terminal.*, *…the crane loads a real truck.*, *…night falls.*
   An idea gets its two views of ARail. No more real pictures here, no more fades from real to
   virtual: the viewer has understood the trick.
4. **The question** (about 15 s). The town in the chair's blue. The three rows are typed anew, each
   over its two views: *What if all that is possible?* / *What if all this is customizable
   overnight?* / *Would your work still be the same?*, the last in orange: it turns the video to the
   viewer, and ends on the whole town, wide and slowly turning.

Then the video loops back to the real lab.

### Two views a line

**Every line gets exactly two views, and the two are different perspectives: never one view, never
three, never two of the same.** A line is what is typed into one row of the terminal box (each row
starts with `>`); its views are the shot it is typed over and the shot after it. Seen twice from
different places, an idea is understood: the houses from over the table and from their street, the
travellers from the platform and from above it.

A perspective is where the camera is and what kind of camera it is. Each shot of a plan says its own
(`view`):

| `view` | The camera | Examples |
| --- | --- | --- |
| `phone` | the phone over the table: the lab filmed or photographed from standing height, with or without ARail drawn in | the station clip, a photo of the photo map in ARail, a frame of a clip held |
| `phone-ground` | the phone down at the tracks: the lab filmed from the height of its trains | a train passing the signals, close |
| `above` | the flyover from above: the virtual camera looking down on the town | the travellers on the platforms, the whole town |
| `ground` | the flyover from the ground: the virtual camera at the eye height of the model's people or lower | on a platform, at the kerb as a tram passes, among the stalls |
| `page` | a page of the site, recorded as it is used | the game's title, a mission chosen |

Whether ARail is drawn into the phone's picture is not a perspective: the real curve and the same
curve in ARail are one view, with the fade in it. `arail-compose <plan> --check` refuses a plan in
which a line has not exactly two shots, both shots carry the same `view`, or a shot has none; it
names the line and its shots. Two lines typed over one shot leave the first of them with one view:
give each line its own two shots.

### Rules of thumb

- **A view lasts 2 to 3 s, never more than 6 s;** a part of a view (the real picture, the fade,
  ARail) at most 3 s. With two views a line, short views keep the video moving; the slow push or pan
  within each makes a held picture alive. In a flyover shot the camera itself moves a little
  (`fly` from one value to another), and the crop stays the whole frame.
- **Day and night.** A night sequence (the clock held at 22:30: lit windows, street lamps, the
  lights of the traffic) shows that the town lives around the clock.
- **Steady pictures only.** ARail drawn over a moving phone clip jitters unless its poses are
  stabilized ([the town video](videos.md#the-stabilization-step-by-step)). Every other view is one
  picture held, a frame of a clip with the app's Freeze or a photo, with the simulation running on,
  or a flyover shot.
- **Close-ups for people.** Travellers, riders and crowds need a camera close to them (the
  flyover, 200–300 mm of model from the target, or among them at their eye height): in a wide view
  they are dots.
- **From the ground, keep clear of trees.** A camera at eye height that stands in a tree's crown,
  or within a few centimetres of one, shows the crown and nothing else.
- **Two views an idea**, the line at the start of the first. A line stays until the next one
  replaces it, so a new line comes every 5 s or so.
- **The real lab only at the start.** After the turn, every view shows ARail.
- **No views that look wrong:** a photo seen at a steep angle (its buildings lean), a pose the app
  did not find, a crowd of red (angry) people because the scene was overfilled.

## The design

### The terminal box

The lines are typed into a box like an old computer's terminal (`tools/video/typewriter.mjs`):

| | |
| --- | --- |
| Place | the top edge of the picture, over its whole width; the text a column in the middle |
| Size | fixed: 3 rows, lines of up to 56 characters; it does not change with its text |
| Box | dark blue `rgba(0, 12, 48, .84)`, a teal line along its bottom `rgba(54, 184, 191, .65)`, a faint teal glow, the lines of an old screen |
| Type | the site's Noto Sans Mono, 600, 24 px, line height 1.5 |
| Rows | each with the prompt `>` in teal `#36b8bf` |
| Text | the newest line `#e3f7f8` with a teal glow and the cursor; the older rows `#9fbccb` |
| Question | the orange of the departure boards, `#f0922e` (`"style": "accent"`) |
| Cursor | a teal block; it blinks while it waits, steady while typing |
| Typing | 20 characters a second; the line it replaces is backspaced first, at 60 a second |

Each line goes into a row (`"row"`: 1 to 3, default 3) and stays until the next line of that row
replaces it. The first two lines (*A real lab is awesome.*, *But what if…*) stay in the top rows
until the end, where the three rows are typed anew. The box stays from the first line to the end.

### The pictures

| | |
| --- | --- |
| Size | 16:9, 1920 × 1080, 30 fps; the project page shows it over its whole width |
| Views | held pictures with a slow push (the crop shrinks by about 10 %) or a pan across |
| Between views | a crossfade of 0.4 s (12 frames) |
| The turn | the real picture fades into ARail over 0.8 s (`bare` with `fade`) |
| The question | its views tinted from `#000a2e` to `#6f9fcf` (`tint`); the last is the town in the flyover, wide (about 4 m of model from the target), turning slowly |
| Labels in a video | none: the name tags are off, the markers covered with grey plates |

### Writing the lines

Short, each a fragment of the question *what if…* and about what the picture shows: *…there are
travellers.*, *…there are trams and buses.*, *…there is a game.*, *…there are tailor-made missions.*
The three lines at the end widen it (all that is possible, customizable overnight) and ask the viewer
about their own work. No line longer than the box (56 characters).

## The shots there are

Each shot is a plan in `tools/video/plans/` and renders into `build/video/<name>/`:

| Shot | Plan | `view` | What it shows |
| --- | --- | --- | --- |
| the real lab | (the clip itself) | `phone` | the station clip, the phone panning along Bf Neustadt |
| the real lab, close | (the clip itself) | `phone-ground` | `examples/media/ebl-track-level.mp4`: a regional train passing Waldhof's signals, from the height of the tracks |
| the turn | `town-pass1.json`, `town-pass2.json` | `phone` | the curve with a freight train, then the town and its sky (stabilized, moving) |
| Bf Neustadt's town | `photos/132513.json`, `132542`, `132748`, `132537` | `phone` | photos of the photo map in ARail |
| Bf Neustadt's station | `station.json`, `station-b.json`, `station-c.json`, `photos/132504.json`, `132517`, `132501`, `132758`, `132510` | `phone` | frames of the station clip and photos |
| the container terminal | `terminal-photo.json`, `terminal-wagons-0.json`, `terminal-wagons.json`, `terminal-truck.json`, `crane-terminal.json`, `photos/141012.json`, `132253`, `132257` | `phone` | the hybrid container train, the crane loading the truck |
| night | `night-town.json` | `phone` | the town (photo 132542) at 22:30 |
| the wide hall | `photos/132821.json`, `132826` | `phone` | the lab's hall with the town on the tables |
| travellers, close | `platform-people.json`, `platform-people-2.json` | `above` | busy platforms, a train boarding |
| bikes, close | `bikes.json` | `above` | riders on a bike lane beside a tram |
| trams and buses, close | `trams-buses.json` | `above` | the station square, a tram coming in |
| the town, close | `above-curve.json`, `above-trees.json`, `above-ways.json`, `above-station.json`, `above-terminal.json` | `above` | the town at the curve, the Stadtpark, the Markt, Bf Neustadt, the container terminal with its crane |
| night | `night-station.json`, `above-night.json` | `above` | the station square and the town at 22:30: lit windows, lamps, the traffic's lights |
| the whole town | `city-wide.json` | `above` | the town, wide, turning |
| streets | `ground-houses.json`, `ground-cars.json`, `ground-ways.json`, `ground-trams.json`, `ground-bikes.json`, `ground-square.json` | `ground` | the pedestrian zone, the level crossing, the Markt, the kerb of Bahnhofstraße as a tram passes, the bike lane, the bus station |
| platforms | `ground-platform.json`, `ground-morning.json`, `ground-end.json` | `ground` | among the travellers beside a train; along platforms 1 and 2 |
| the terminal | `ground-crane.json` | `ground` | on the truck lane beside the gantry crane |
| night | `ground-night.json` | `ground` | Bahnhofstraße at 22:30 |
| the Wintermarkt | `wintermarkt.json` | `ground` | the Christmas market at dusk, in snow, from among its stalls; the camera does not move, the people do |
| the game | `screens/game-title.json` | `page` | the game page's title, its menu opened |
| the missions | `screens/missions.json` | `page` | the big game's missions, one chosen, Play, the briefing |
| the builder | `screens/builder.json` | `page` | the layout builder, an element of the town picked |

The shots from above and from the ground are flyover shots of the drawn table, without its photo
(`app.flyover.orthophoto = () => null` in the plan's `eval`), at 1920 × 1080. The phone's shots are
rendered over the copies of the photos and clips in the repository, or over
[full-size material](videos.md#full-size-material) where the lab's originals are at hand.

The rendered shots of the project page's video, each on its own and without lines, are kept with
the chair's presentations (`visuals/arail-shots/`), to cut into talks. The Wintermarkt is such a shot
of its own (a loop of 12 s for a talk or a post); as a view of a story it is `ground`.

## Making a short video

1. **Pick the story.** One idea, or a few: a module (the terminal, the town, the operations), a
   question for one audience. Write the lines first.
2. **Pick or make the shots.** Use the table above. A new view:
   - a photo of the photo map with a digital layer: copy a plan in `plans/photos/` and change the id;
   - a frame of a lab clip: as `station.json` (`clip`, `start`, `track`, `freeze`);
   - a flyover close-up from above: as `platform-people.json` (`fly` with target, distance, yaw and
     pitch, each a value or `[from, to]`; `eval` for more people or riders, said in the plan's
     `about`). With the `viewport` `[2310, 1142]` its frames are 1920 × 1080, the size of the video:
     the crop is the whole frame (`[0, 0, 1, 1]`), and the camera's own path is the slow move;
   - a flyover from the ground: as `ground-trams.json`. The camera stands where its eye is: the
     target lies ahead of it on the table, `distance` × sin(`pitch_deg`) is its height over the
     table. An eye 20 mm high that looks almost level: pitch 3°, distance 382. The app's own flyover
     stops at 8°; a plan may go lower. Look at a frame first (`--only 0,60`): a camera inside a
     house or a tree shows one colour.
     The first frames of a flyover can be odd (the camera inside a building, the night lighting
     still settling): start the part later (`first`);
   - a page of the site: as `plans/screens/missions.json` (`goto`, `hover`, `click`, `wait`).

   Render it: `node tools/video/render.mjs <plan>` or `node tools/video/screen.mjs <plan>`; check a
   few frames first with `--only 0,90`.
3. **Write the plan.** Copy `tools/video/plans/story-template.json` (the hook, the turn, one idea
   in two lines and the question, about 35 s). Each part names its shot (`frames`, `first`, `count`),
   its perspective (`view`), its slow move (`crop` from one box to another, in shares of the frame:
   `[0, 0.125, 1, 0.875]`), its fade from the part before (`fade`), and its lines (`say`: text, the
   second it starts at within the part, its `row`, `style`). A line is typed over the first of its
   two parts. Set `out`, and `overlay`, the
   folder the lines are typed into (`build/video/<name>-text`); `arail-compose <plan> --check` says at
   once whether every line has its two views of different perspectives and every part lies within
   the frames its shot renders.
4. **Build it:** `sh tools/video/story.sh <plan> [shots-dir]`. It writes the lines' cues, types the
   box frame by frame, composes the video and, with a folder, each shot on its own.
5. **Watch it, then tighten it:** too long a gap between two lines, a view that lingers, a line
   that cannot be read before it goes. The rules above are the checklist.

### Sound

`arail-compose` mixes a sound track when the plan has sounds: `sounds` of each part (a file, when it
starts within the part, how long, how loud) and `typing` of the plan (a key-click recording under
every typed line). Use only recordings in the public domain, CC0 or CC BY (and name their authors in
`THIRD_PARTY_NOTICES.md`); share-alike licences would put their terms on the whole video. The
project page's video has no sound yet: Wikimedia Commons, where suitable recordings were found,
refused the downloads from the build environment.
