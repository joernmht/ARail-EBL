# Videos of the lab: rendering and stabilizing

The videos on the project page are drawn by the app itself, frame by frame, over clips of the lab
filmed with a phone. This guide describes how they are made, how the town video was stabilized in
several steps, and which of those steps could run live in the app.

The tools are in the repository: `tools/video/render.mjs` renders the app frame by frame after a
plan, `arail-stabilize` makes the poses of a clip steadier, `arail-compose` joins the shots into a
video. The plans of the project page's videos are in `tools/video/plans/`, and
`sh tools/video/page-videos.sh` makes both videos again (see [The tools](#the-tools)).

## Rendering a clip frame by frame

- The app runs in headless Chromium (Playwright) with the layout of the clip
  (`app/?layout=…` or `app/?example=…`).
- `requestAnimationFrame` is replaced by a stepper. For output frame *i* the video is set to
  (*i* + 0.5) / 30 s, then the app runs one frame of 1/30 s: marker detection, tracking, the
  simulation and the drawing. The canvas is saved as a JPEG. So the result does not depend on how
  fast the machine is, and every frame sees the simulation at the same time as the picture.
- The clip is converted to WebM (VP9) with a key frame on every frame (`-g 1`): seeking is then exact
  (and headless Chromium cannot play H.264).
- The name tags are switched off and the markers covered (Settings → View → Show → Cover the markers).
- The sky and the horizon of the town video are drawn by a script added to the page for the video;
  they are not part of the app.

## Why the overlay slides

Each frame's pose comes from the markers seen in that frame (see
[Tracking without calibration](architecture.md#tracking-without-calibration)). In the town clip they
are few, small and far away: their pose jitters by a few pixels from frame to frame. Near the end of
the clip, only two markers are seen, and their pose wanders. The tracker's smoothing damps small
changes and follows large ones at once. That removes the jitter. But it can only follow the markers,
so where their pose is wrong, the town slides against the picture, and it snaps back when they agree
again.

The measure used is the **slip**: how far a point of the layout, as the overlay draws it, moves
against the picture. The picture's own motion of the table plane is step 3 below. The slip is taken
per frame, and as the sum over one second, because a slow slide is what the eye sees.

## The stabilization, step by step

1. **Raw poses.** A first pass through the clip records, for every frame, the homography from the
   markers of that frame only (no smoothing), the tracker's smoothed pose and the focal length the
   camera has learned.
2. **One focal length.** The second pass uses the focal length learned by the end of the clip for
   all frames. The focal length decides how heights are drawn, so if it changes, buildings seem to
   breathe.
3. **The picture's motion.** For each pair of frames, the motion of the table plane in the image:
   - a mask of the pixels that see the table plane inside the tables and modules of the layout
     (through the raw pose);
   - up to 1500 corners in the mask (Shi–Tomasi), followed into the next frame with pyramidal
     Lucas–Kanade, and back again; a corner counts only if it comes back within 0.7 px;
   - one homography from the corners that are left, with RANSAC (1.5 px); a train passing through is
     left out as outliers.

   This gives *g<sub>i</sub>*, the motion of the table from frame *i* to *i* + 1. It is precise from
   one frame to the next, but adding up many steps makes it drift. The markers are the other way
   round: they are right on average, but noisy in each frame.
4. **Joining the two.** Take the four corners of a rectangle of the layout, the part the clip shows
   (−2000 to −500 × −300 to 600 mm). Their image paths *x<sub>i</sub>* are found as one
   least-squares problem over all frames:

   > Σ *w<sub>i</sub>* ‖*x<sub>i</sub>* − *r<sub>i</sub>*‖² + λ Σ ‖*x*<sub>*i*+1</sub> − *g<sub>i</sub>*(*x<sub>i</sub>*)‖²

   Here *r<sub>i</sub>* is where the markers' pose of frame *i* puts the corner, and λ = 2000. The
   weight is *w<sub>i</sub>* = 1 / (1 + (*e<sub>i</sub>* / 1.5 px)²), where *e<sub>i</sub>* is how
   far the markers' pose is from where the picture's motion carries the neighbouring frames
   (averaged over 9 frames). So the markers count only where they agree with the picture.
   The problem is solved with Gauss–Newton (the *g<sub>i</sub>* linearised at the last solution).
   For each corner this is one block-tridiagonal system of 2*n* unknowns. The homography of each
   frame then follows from its four corners. The result: the overlay moves with the picture, and the
   markers decide where it sits on average.
5. **Rendering again.** The second pass draws every frame with its solved pose (the tracker is
   skipped) and the fixed focal length.
6. **Composing.** The frames are cropped to 16:9 and joined with the other cameras (see
   [The project page's video](#the-project-pages-video)). The last frames fade into the first, so
   the loop has no seam. Then they are encoded as H.264 (CRF 25, `-movflags +faststart`).

Before step 4, two simpler ways were tried; the table shows them too. Smoothing the corner paths
over time (a median of 5, then a Gaussian) removes the jitter, but without the picture's motion it
cannot tell a camera move from a marker error: the town still slides. A complementary filter follows
the picture's motion and pulls towards the markers by a fixed share; it slides less, but where the
markers are wrong for a while, it still pulls the town off the picture. The weight of step 4 is
what fixes that.

Measured on the town clip (300 frames, processed at 720 × 1280; four points along the curve):

| Poses | Slip per frame | Slip within 1 s (most) | Away from the markers' pose |
| --- | --- | --- | --- |
| markers of each frame | 2.9 px | 31.6 px | 0 |
| the app's tracker (live) | 1.7 px | 25.3 px | 1.4 px |
| median of 5, then Gaussian | 0.5 px | 19.4 px | 2.5 px |
| causal filter, fixed share 0.06 | 0.2 px | 15.7 px | 2.7 px |
| causal filter, share weighted by agreement | 0.01 px | 0.5 px | 4.5 px |
| **least squares (used)** | 0.01 px | 1.0 px | 4.6 px |

The two causal filters are explained under [What could run live](#what-could-run-live). The last
three rows follow the same image motion that the slip is measured against, so check them by eye too:
the town's rails on the curve's rails, frame by frame. The last column shows how far the overlay
moves away from the markers to stay steady (a few pixels).

## The project page's video

The video spans the whole width of the project page, 16:9 (1920 × 1080, 83 s, looping). It is a
short story told after the concept of [Short videos](short-videos.md): the real lab (*A real lab is
awesome.*), the one fade from the real lab into ARail (*But what if…*), then views of ARail, each
idea with its line typed into a terminal box: houses, trees, cars, the ways to the office, the
container terminal, travellers, trams and buses, bikes, the night, the game, the missions; at the end
the town in the chair's blue: *What if all that is possible? What if all this is customizable
overnight? Would your work still be the same?*

Every line has exactly two views, and the two are different perspectives
([Two views a line](short-videos.md#two-views-a-line)): the phone over the table, the phone at the
tracks, the flyover from above, the flyover from the ground, a page of the site. The plan's parts
say theirs (`view`), and `arail-compose --check` refuses a plan that breaks the rule.

Only the curve is shown moving in ARail over a real clip: its poses are stabilized as above. The
other clips are drawn with the app's tracker alone, which is not steady enough for a moving shot. So
each of them, like each photo, is one picture held: the simulation runs on (trains, buses, people),
and a slow move within the picture (the `crop` from one box to another: a push in, or a pan) keeps it
alive. The views from above and from the ground are flyover shots of the drawn table, without its
photo; there the camera itself moves a little, and the crop is the whole frame.

### Full-size material

The photos and clips in the repository are small copies (photos 1200 or 1600 px wide, clips 1920 px),
and the app works a photo at 1600 px and a clip at 1280 px at most. For a video both limits are
lifted where the lab's originals are at hand (the phone's files of 9 October 2026: photos of
8160 × 6144, clips of 3840 × 2160; they are not in the repository):

- `ARAIL_ORIGINALS=<dir> sh tools/video/originals.sh` writes copies of the photos the videos use at
  3840 px, the frame of the container train's photo, and cuts of the real lab's clips at their own
  size, to `build/video/originals/` and `build/video/clips/`, without metadata. Without the
  originals it copies the clips of `examples/media/`, and the photos of `web/` are used.
- A plan's `serve` puts such a copy in place of the file of `web/` (`"lab-map/photos/132513.jpg":
  "build/video/originals/132513.jpg"`); if the copy is not there, the file of `web/` is served. The
  photo's pose and its digital layer are found by the photo's name, so they are those of the small
  copy.
- A plan's `source_max` raises the size the app works and draws the picture in (`app.sourceMax`;
  the longest side in px). The frames then have the size of the picture: 3840 × 2892 for a photo.
- The crops of a story are written in shares of the frame (`[0, 0.125, 1, 0.875]`), so one plan fits
  the frames of the full-size copy and of the small one.
- The flyover's canvas is at most 1920 px wide: flyover shots are rendered at 1920 × 1080
  (`viewport` `[2310, 1142]`), the size of the video.
- A recorded page is laid out for 1280 × 720 and recorded at 1.5 pixels per pixel (`scale` in
  `screen.mjs`'s plan): 1920 × 1080.

**Look at every picture of full-size material at 1:1 before it goes into a public video.** The
videos show the table only, and an original shows more than its small copy did: people, screens,
papers, signs on the wall, the room. Crop it, or leave the picture out. Photos 132504 (a sign on the
wall, a lit screen) and 132821 (monitors, posters) are left out for this reason; of the station
clip the video keeps the left four fifths, of the upright clip at the tracks a band without the wall.

A clip is loaded into the render's browser whole, from a small server of the render's own (every
frame of the converted clip is a key frame: 6 s at 2160 × 3840 are 110 MB). So cut a clip at full
size to what the shot needs, as `originals.sh` does with the curve of the turn (its first 6 s). The
clips whose frames are held (the station, the container train; `station.json`,
`terminal-wagons.json`) are not in the page's video and are still rendered from copies at 1280 px.

The video has no sound yet; see [Sound](short-videos.md#sound).

### The shots on their own

`arail-compose tools/video/plans/hero.json --shots <dir>` writes each view as a video of its own
(`01-real-lab.mp4`, `02-real-lab-tracks.mp4` …): its crop, its fade from the real picture into ARail, no
lines, no sound, no crossfade into its neighbours. The shots of this video are kept with the chair's
presentations (`visuals/arail-shots/` in the presentations repository), to cut them into talks or
combine them again after an update: a shot rendered anew replaces its file, a plan of `clip` parts
joins them.

### The material

What there is to cut from, and what the video uses (the clips are described in
[examples/README.md](../examples/README.md)):

| Material | Size | In the video |
| --- | --- | --- |
| `examples/media/ebl-station-trains.mp4` | 10 s, 1920 × 1080 (original 3840 × 2160) | the real lab at the start, the left four fifths of the picture |
| `examples/media/ebl-track-level.mp4` | 3.6 s, 1920 × 1080 (original 2160 × 1215, a band of an upright clip) | the real lab from the height of its trains: the hook's second view |
| `examples/media/ebl-curve-trains.mp4` | 10 s, 1080 × 1920 (original 2160 × 3840) | the turn: the real curve fading into the town, moving (frames 20–149) |
| `examples/media/ebl-terminal-wagons.mp4` | 10 s, 1920 × 1080 | not in this video: its held frames cut off the truck's trailers (and at frame 200 its markers are not found) |
| `examples/media/ebl-terminal-truck.mp4` | 10 s, 1920 × 1080 (there is no larger original) | frame 230, held: the crane loads the truck |
| `web/media/ebl-container-train.jpg` | photo, 1600 × 900 (original: a frame of 3840 × 2160) | the hybrid container train, the crane working |
| `web/lab-map/photos/` | 125 photos, 35 with a digital layer (originals 8160 × 6144) | 4 in this video (132542 also at night) (`plans/photos/`, each in the app with the layout of its digital layer, `?photo=`); 132730 is left out (seen from the far left, its buildings lean), 132504 and 132821 show more than the table at full size, the others of Waldhof show little of ARail |
| the game page, the big game, the builder | pages of this site | recorded as they are used (`screen.mjs`) |
| the flyover from above | rendered, 1920 × 1080 | the town at the curve, the Stadtpark, the Markt, the terminal, the travellers on the platforms, trams and buses at the station square, the bikes, the station, the town at night; the whole town at the end |
| the flyover from the ground | rendered, 1920 × 1080 | at the eye height of the model's people: the pedestrian zone, the level crossing, the Markt, beside the crane, on the platforms, the kerb as a tram passes, the bike lane, the street at night, the bus station |
| `examples/media/ebl-lab-video.mp4` | 16 s, 1920 × 1080 | not used: it carries an editor's watermark |
| the hump simulation's diagrams | `tools/hump.mjs --svg` | not used: the hump is not in the app yet |
| the EBL's digital twin (screen recording from the deck of 22 October 2026) | 70 s, 1600 × 900 | not used: the twin is the lab's own project, not ARail. Its first 14 s are on How it works (`web/media/ebl-twin.mp4`) |

How to make another short video, and the shots there are: [Short videos](short-videos.md). A new clip or photo of the lab joins as a new view: a clip goes to `examples/media/` and
its README; write a plan for its shot (a frame held with `freeze`, as `station.json`, or a photo, as
the plans in `plans/photos/`), render it, and add a part with `bare` to `hero.json`, keeping each part
to 3 s or less. A photo of the photo map needs only its plan; a page of the site, a plan in
`plans/screens/`.

## The terminal scene: one fixed frame

The terminal scene's second camera is a phone clip beside the model truck. There the camera moves a
lot, and only one layout marker (131) is seen. The model wagons' tags give the wagons' poses through
the camera's pose, so every error of the camera's pose moves the wagons, their plates and their
containers too. The method above would have to cope with the wagons and the truck close to the
camera, which stand out from the table plane. Instead, the scene uses one frame of the clip, held
with the app's **Freeze**: the pose of that frame is kept, the simulation runs on, and the crane
lifts the container off the wagon and sets it down on the truck while the picture stands still. A
slow push towards the truck in the composition keeps the picture alive.

The frame matters too. The app draws over the photo and knows nothing of what stands in front:
a grey plate on the truck's front trailer is drawn over the real cab wherever the cab hides the
trailer from the camera. Seen low from in front, the cab hides much of the trailer, and the plate
lies over the cab. Frame 230, from higher up in front of the truck, sees the trailers past the cab:
the plates cover the trailers' labels, the cab stays clear, and the container comes down onto the
rear trailer in full view. (Seen straight from above, the crane's trolley would hide the container.)

## The tools

Rendering needs Node with the dev dependencies (`npm install`: Playwright with Chromium), the
Python tools with OpenCV (`pip install -e "tools[headless]"`) and ffmpeg.

**`node tools/video/render.mjs <plan.json>`** renders the frames of one shot. It serves `web/` and
the clip itself, steps the app by hand (one step of 1/30 s per frame) and writes `f0000.jpg`, … to
`out`. A plan (JSON, paths from the repository) says what to render; the keys are listed at the top
of `render.mjs`. The main ones:

| Key | What it does |
| --- | --- |
| `page` | the app's address after `app/?`: `example=neustadt`, `layout=../layouts/x.json` |
| `clip`, `start`, `frames` | the clip (converted once for exact seeking) and the frames to render |
| `eval`, `setup`, `each` | JavaScript with `app` and `term`: once the app is up, after tracking, before every frame |
| `warm_s`, `speed` | the simulation runs a while first; its speed during the shot |
| `track`, `freeze` | the clip tracked up to `start`, then held; the app's Freeze |
| `until`, `wait` | the simulation runs on (the picture held) until a moment, e.g. `h.phase === 'lower'` (the crane) |
| `fly` | a flyover camera path: target, distance, yaw and pitch, each a value or `[from, to]`; a pitch under the app's 8° puts the camera at the eye height of the model's people (its height is distance × sin(pitch)) |
| `serve`, `source_max` | [full-size material](#full-size-material): a larger copy in place of a file of `web/`, and the size the app works the picture in |
| `record` | pass 1: the raw pose of each frame, for `arail-stabilize` |
| `poses` | pass 2: each frame drawn with these poses and one focal length |
| `inject` | scripts for the video only, e.g. `tools/video/sky.js` (the town's sky) |

`--frames N` renders fewer frames, `--only 0,90,180` writes only those (for a quick look).

**`arail-stabilize <record> -o <poses> --ref=X0,Y0,X1,Y1 [--plane=…] [--method ls|causal]`** does
steps 2 to 4: the picture's motion from the clip (`--plane`: the rectangles of the layout where the
table plane is, default `--ref`), the solve (or `--method causal`, the filter that could run live),
and a report of the slip of the markers' poses, the app's tracker and the result (on four points of
the `--ref` rectangle). Write the rectangles with `=`: they start with a minus sign. `--motion
file` keeps the picture's motion, so trying other settings is quick.

**`node tools/video/screen.mjs <plan.json>`** records a page of the site as it is used: the plan's
steps go to a page, move the mouse, click, type and wait, a cursor is drawn into the page, and the
picture is captured as it changes (Chrome's screencast, at `scale` pixels per pixel of the window)
and resampled to 30 frames a second. A page
that only runs CSS animations sends the screencast nothing: its `animate` step steps them frame by
frame instead. The plans are in `plans/screens/`.

**`node tools/video/typewriter.mjs <cues.json> <dir>`** draws the lines of a video's story into a
terminal box of a fixed size (three rows, over the whole width at the top): a prompt per row, the text typed at 20
letters a second behind a block cursor; each line stays in its row (`row`) until the next line of
that row backspaces it; one PNG with alpha per frame, in the site's Noto Sans Mono. The cues
come from the plan's `say` (`arail-compose <plan> --cues <file>`); `sh tools/video/story.sh <plan>`
runs both and composes the video. The design: [Short videos](short-videos.md#the-design).

**`arail-compose <plan.json>`** joins rendered shots into a video: each shot (a directory of
frames, or a `clip`, from frame `first`) cropped (a box in px or in shares of the frame, or `[from, to]` for a slow push), faded in
from the one before (`fade`, frames), over the bare picture (`bare`: the photo or the clip without
the overlay, faded in; `still` holds one frame of the clip, for a shot with the app's Freeze), the
last frames into the first (`loop`); then H.264 for
the web and a poster frame (`out`, `crf`, `poster`). The frames go to `build/video/<plan>-frames`.
A shot can also be tinted in one colour (`tint`, the blue of the end), carry lines (`say`: the
text, when and how long; the PNGs of `typewriter.mjs` in the plan's `overlay` are laid over) and
sounds (`sounds`, mixed into an AAC track with the plan's `typing` under each line). `--shots
<dir>` writes each shot on its own; `--cues <file>` only the lines' cues; `--check` only checks,
before anything is rendered, that every line has exactly two views of different perspectives (the
parts' `view`), that every shot lies within the frames its plan in `tools/video/plans`
renders (`first` + `count`; a page's recording at the least its steps' times), that no two plans
render into the same shot's frames, and that every clip is long enough.

For the town video:

```bash
node tools/video/render.mjs tools/video/plans/town-pass1.json
arail-stabilize build/video/town-raw.json -o build/video/town-poses.json --motion build/video/town-motion.json \
  --ref=-2000,-300,-500,600 --plane=-2400,-60,6000,640 --plane=-2400,-560,-450,-60 --plane=-2500,640,-100,1480
node tools/video/render.mjs tools/video/plans/town-pass2.json
```

`tools/video/page-videos.sh` runs `originals.sh`, all shots of the videos (the town at the curve; the photos of the photo map, the terminal's photo and the frame beside the truck; the flyover from above and from the ground; the pages) and both compositions (`hero.json`, the project page's
video, and `terminal-card.json`); it takes about two hours. It checks both compositions first
(`arail-compose --check`), so a shot longer than what its plan renders fails at once, not at the end.

## What could run live

| Step | Live? | How |
| --- | --- | --- |
| Marker detection, pose of each frame | yes | that is the app today |
| One focal length | yes | calibrate the camera ([Camera calibration](calibration.md)), or, once it is learned, keep it with − and + in Settings → View → Camera (set by hand, it no longer changes) |
| The picture's motion (step 3) | yes, at a reduced size | it needs only the last frame and this one. Natively (OpenCV, 4 threads) it takes 5–6 ms at 360 × 640 with 200 to 300 corners, and 35 ms at 720 × 1280 with 900 corners. In the browser (WebAssembly or JavaScript), expect two to four times as long, so 10–25 ms at the reduced size. That fits next to the detection on a laptop (the app keeps the detection at 20–45 ms by its resolution) but is tight on a phone; run it in a Web Worker. On a phone, the gyroscope can give the camera's turning. |
| Joining (step 4) as one solve | no | it uses the frames after each frame |
| Joining as a causal filter | yes (try it with `arail-stabilize --method causal`) | each frame: carry the last corner positions with the picture's motion, then move them a small share (0.06) towards the markers' pose, less when the markers disagree with the motion (the weight of step 4, from past frames only). One step per frame, no cost worth mentioning. On the town clip it is as steady as the solve (table above). It can only correct with what it has seen: after a stretch with bad markers, it catches up slowly instead of spreading the correction over both sides. A fixed-lag smoother lies between the two: it solves over the last ten frames and shows the picture one to three frames late. |
| Rendering with the solved pose | yes | the app draws live already; the video render is slow only because every frame is saved |
| The video's sky | yes | it only draws; a display option would need the horizon from the camera's pose |
| One fixed frame (Freeze) | yes | a button of the app already |

To bring it into the app, in this order:

1. A fixed focal length from calibration.
2. The picture's motion at a reduced size, in a worker.
3. The weighted causal filter in place of the tracker's present smoothing (`PlaneTracker._smooth`).

The tracker's accuracy thresholds (`tests/js/tracker.test.js`) and the slip on the lab's clips show
whether it is better.
