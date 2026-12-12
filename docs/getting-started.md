# Getting started

The app runs in any current browser (Chrome, Edge, Firefox, Safari) on phones, tablets and PCs. Open it at <https://joernmht.github.io/ARail-EBL/app/>, or locally with `npm start` (then <http://localhost:8000/app/>).

The app is an **interactive presentation** of the lab: the chapter **Examples** lists examples to start: each sets up the stage and gives you a small task to try. It opens with the **Introduction**, a short film of the layout: what is real in the lab and what the app adds. The **Sandbox** lets you look around freely; the other examples, by side (the infrastructure manager and the railway undertaking), are stories to click through on the layout of the lab survey (Bf Neustadt), the operations plan of a morning, and the hybrid container train whose real wagons the crane loads with virtual containers. The **games and exercises** (asset management of the infrastructure, the railway undertaking's fleet, workshop and crews, journeys for a class, the terminal's arrivals) are on the **game page** beside it: <https://joernmht.github.io/ARail-EBL/game/> (see [The game page](#the-game-page)). Both share the stage, the flyover, Build and Settings described here.

The live camera needs a secure page: https (GitHub Pages) or `localhost`. Photos and videos work everywhere.

**New versions.** Each deploy stamps the commit it publishes (`version.json`, and the meta `arail-version` of the app and the game page). An open page asks for it when it starts, every ten minutes and when it is shown again. If the page is older (a tab left open, or files the browser kept in its cache), a notice at the top says *A new version of ARail is available*. **Reload** saves the layout's edits, fetches the page's files again past the cache and loads the new version; **Later** hides it for ten minutes, counted from the click. A screen reader reads the notice out when it comes. A page served locally (`dev`) checks nothing.

![The app in the flyover: the example town on its table modules in front of the lab table at 17:01, with the panel beside it](assets/app-screenshot.jpg)

The app wears the corporate design of the Chair of Railway Operations (TU Dresden): a Türkis app bar with the chair's logo, Noto Sans, Orange for what you are working on (pressed buttons, placing), Rot for disruptions and Dunkelblau boards. It follows the light or dark mode of your device.

## Image sources

**Settings → View → Image source** chooses what the app looks at, besides the photo tour and the examples (the top bar keeps only the chair's logo, ARail and the layout's name). What you choose there is shown at once, in the camera view:

| Button | What it does |
| --- | --- |
| **Live camera** | Uses the rear camera (phones) or the default webcam. Keeps the screen awake. Offered where the browser can open the camera (over https). |
| **Take photo** | Opens the camera app of a phone; the photo is analysed once at high resolution. |
| **Record video** | Records a video with the phone's camera app and plays it in a loop. |
| **Open file** | A photo or video from the device. |

The markers of the live camera and of a video are found in a worker beside the page, so the app goes on drawing and simulating while a frame is searched; each new frame of the video is searched once. The picture shown is the frame searched last, with the pose found in it, so the layout and the picture always fit together (the picture is a moment behind the camera). Where the browser cannot run the worker, the markers are found on the page itself, as with `?worker=0`.

The stage itself walks round the lab from photo to photo: the [photo tour](#the-photo-tour). The examples with a clip, a case or a layout of their own are in **Settings → View → Layouts** (on the game page in the list **Layouts…** of the top bar).

### The photo tour

The photos of the lab survey of 9 October 2026 (the [photo map](lab-session.md#the-photo-map)) as a Street View of the layout. They are grouped into parts of the table (the 15 marker groups of the survey: the curve at the Neustadt end, Bf Neustadt in four parts, Waldhof south, Waldhof, Waldhof north with the goods yard, the corner by Hp Papiermühle, Adorf and the test track in four parts, the door with the swing bridge, the left end), in their order round the ring of tables, and each part keeps at most **six photos: one from each perspective**: from the front, from the back and from the four diagonals (front left, front right, back left, back right). The front is the side of the middle of the hall, where visitors stand; left and right are as seen from the front.

| Control | What it does |
| --- | --- |
| **Perspective** (the button in the upper left corner of the stage) | Each click looks at the part from its next side, round the table: from the front, front right, back right, back, back left, front left, then the front again, only the sides it has a photo from. The icon shows where the camera stands: the table from above (its front below) and the camera, a dot with its view towards the table. With no other side to go to (a part with one photo) the button is off. |
| **‹ ›** (the arrows at the left and right edges of the stage), keys **←** and **→** | The next part to the left or the right, as the camera sees it: from the front, → goes clockwise round the ring (along the windows towards Waldhof), from the back the other way. The perspective stays where the next part has a photo from that side, else the nearest one is shown, and the next step again looks for the one you chose. |

While an [example](#examples) runs, also while the Overview or Settings is open, the tour offers only the photos of its task: those of its layout's digital layer, on the parts of the table where it happens (Bf Neustadt's four parts for the examples at the station; for the loading task at the hybrid container train the photos in which the app reads its model wagons, so that the terminal and the real train are in every picture: its own photo from the front, the one it opens with, and one along the train from the front left). The loading task does so already when you open its example layout (Settings → View → Layouts, or a link), before Start, until you leave it; only selected in the list, it leaves the tour alone. The perspective button goes only to the sides it has a photo from, and where it has only one part the arrows are hidden. The stage fades softly from one photo to the next.

Where a photo has a **digital layer** (Bf Neustadt and Waldhof, the goods yard with the hybrid container train), its layout opens with it and tracks it, as any photo. The others are shown as the photo only: the HUD says *Photo only: no digital layer for this part yet*, no markers are looked for, and the layout open until then stays (also in the flyover). A photo with a covered version (the room painted over, pushed with the [builder](world-builder.md#covered-photos)) is shown covered. The perspective button's icon says where the photo was taken; the address follows the tour (`app/?photo=132526`), and the photo map's **Open with the digital layer** opens the tour at that photo. In the flyover the tour's buttons are hidden; the arrow keys pan there.

### The example layouts

| Settings → View → Layouts | Layout | Image | What it shows |
| --- | --- | --- | --- |
| **Bf Neustadt** | `ebl-neustadt.json` | a photo of Bf Neustadt | the app's first example: 6 m of the lab table surveyed on 9 October 2026, the station with its two platforms, passengers and the station building on a town module in front of the table; the modules infrastructure, operations and journeys with their stories (the maintenance, a train breaking down, a traveller's journey) and the terminal |
| **Bf Neustadt, video** | `ebl-neustadt.json` | a clip panning from the terminal to the station | the same layout over a moving camera |
| **Terminal at the crane** | `ebl-neustadt.json` | a photo of the terminal tracks | the container terminal on the real terminal tracks (module Terminal on, the terminal's panel shown in Examples) |
| **Hybrid container train** | `ebl-container-train.json` | a frame of a clip of the tagged train | real wagons and a real truck with AprilTag labels carry virtual containers, grey placeholders on their free spots; a crane over the four tracks, a yard, and a harbour in front of the table, shown below the photo (`view.extend_below`); Railway undertaking → Terminal loads and unloads the real train and truck |
| **Loading task at the hybrid container train** | `ebl-container-train.json` | the same | the same layout with its module *Loading task*: a full yard and train and the crane's work orders, for **Load the hybrid train** in Examples |
| **Container terminal (virtual)** | `container-terminal.json` | none (flyover) | a terminal of its own, also a module of the lab example |
| **Hump yard (virtual)** | `ebl-neustadt.json` | none (flyover) | Bf Neustadt with its module *Hump yard* switched on (the other modules as you chose them): a hump yard on a virtual table module in the aisle in front of Waldhof, fed from Waldhof's track 5, where train after train is broken up into six classification tracks ([Hump yard](hump-yard.md)); **Hump a train** shown in Examples |
| **Beta 0.1 (EBL lab photo, older)** | `ebl-lab.json` | the lab photo of 30 September 2026, the first example | two platforms, the town on table modules in front of the table, and the modules rail operations, infrastructure, journeys and container terminal, whose games are on the game page |

The clips play in a loop; in browsers that cannot play MP4 (H.264) use **Open file** (Settings → View → Image source) with your own video. The original photos and clips are in [`examples/media`](../examples/media) (see [examples/README.md](../examples/README.md)): open them with **Open file** over any of these layouts. The layouts of Bf Neustadt and the hybrid train come from `arail-survey` (see [Lab session](lab-session.md#the-examples-of-9-october-2026)); their marker maps are locked.

Photos are the easiest way to start: detection runs once at full resolution, and objects can be placed precisely. The buttons at the bottom right of the stage:

| Button | What it does |
| --- | --- |
| **View** (it shows the view: *Photo*, *Flyover*, *Map*, *2.5D*) | Each click the next view: the camera image (named after its source: *Photo*, *Video* or *Camera*), the [flyover](#the-flyover) with a virtual camera (key F), its [simple view](#the-simple-view-map-and-25d) from straight above (*Map*, Shift+S) and tilted (*2.5D*, S), then the camera image again. Its title says where the next click goes. |
| **Freeze** | Keeps the current video frame for editing (videos and the live camera only). |
| Full screen (the icon with four corners) | The stage alone, e.g. for a projector; in full screen the corners point in, to leave it. A photo or video the layout tracks (with a digital layer) fills the screen: the bands above and below it (on a tablet or phone held upright) or at its sides (on a wide screen) show the lab around it as its camera sees it, the real table going on from the layout's orthophoto and the virtual parts of the layout (the hybrid container train's harbour below the table, the town around Bf Neustadt). The live camera, a photo without a digital layer and a photo of your own the layout finds no markers in keep their shape. |

## The flyover

**Flyover** (the view button, or key F) replaces the camera image by a virtual camera that flies around the layout. You see the lab floor, the table, its photo from above (the orthophoto in `view.ortho`, if the layout has one; for Bf Neustadt one solid orthophoto of the table of all the linked parts of the lab, from the curve to Waldhof south, its outline in straight lines, see [Lab session](lab-session.md#one-orthophoto-of-the-linked-parts); where there is no table the lab is blank), a grid, the marker stickers with their IDs and everything virtual, by day and by night. Video processing pauses meanwhile; press F again to return to the camera image (or video) you had before. The camera position is kept per layout in the browser.

| Input | Mouse and keyboard | Touch |
| --- | --- | --- |
| Turn the view | drag (outside Build and Terminal) | one finger (outside Build and Terminal) |
| Pan | Shift-drag, right-drag or middle-drag; in Build also a drag on empty space; in Terminal any drag | two fingers |
| Zoom | scroll wheel (at the pointer), double-click (outside Build and Terminal) | pinch |
| Rotate | Q, E | twist two fingers |
| Tilt | Page Up, Page Down | |
| Show the whole layout | Home | |

The keys work while the stage has the focus (click on it, or switch the flyover on with F); arrows pan, + and − zoom, and Shift makes arrows, Q/E and Page Up/Down take bigger steps. The buttons at the right of the stage zoom, rotate, switch to the **plan view** (straight down; press it again to tilt back) and show the whole layout.

In Build, everything works as on the camera image, and placed points, the corners of table modules and dragged objects **snap to the grid** (hold Alt/Option to place freely). Placing also works with the keyboard: pick the type in the palette, go back to the stage (Shift+Tab), move the view with the arrow keys and press **Enter** to put a point at the cross in the middle of the view (for a bus line: to pick the stop under the cross). **Build → Table → Table module** extends the tabletop with virtual table modules: drag from one corner to the opposite one, or tap both corners. A table module of the kind *real table* draws the outline of the lab's real table; once there is one, the flyover no longer draws its own light-grey default table around the markers and objects. Houses, streets and the rest are built on table modules: a tap beside them places nothing. A table module's *Level* raises it (or lowers it) above the track level; what stands on it stands up there, and between two raised modules a street spans the tracks as a bridge ([Heights](streets-and-buses.md#heights-table-modules-ramps-and-bridges)).

**Settings → View → Grid** has the grid spacing (10, 25, 50, 100 or 250 mm), **Snap to the grid**, **Grid in camera view** (shows the grid over the camera image too, and snapping to it there), **Markers in the flyover** and **Photo of the table in the flyover**. Switched off, the flyover shows no photo of the real table: it draws the table from the layout, its top in its colour on its heights, with its tracks (dark sleepers and bright rails on the board), platforms and signals. Nothing in it is a picture, so it is drawn exactly while the camera moves too (the photo is laid on roughly while it moves and exactly once it stands).

### The simple view: Map and 2.5D

For running operations quickly, **Map** and **2.5D** (the view button after Flyover, or the keys Shift+S and S; pressed again, the key goes back to the full flyover) draw the flyover with little detail. Everything on the layout is flat: each object is its footprint in one colour per kind (tables, streets, platforms, tracks, buildings, trees, areas, yard blocks, …), bus lines show their route. Everything that moves is a plain block: trains, buses, cars, people, cranes, containers, wagons, trucks, barges and vans are the outline of each part, extruded from its lowest to its highest point, without windows, doors or wheels. There are no lights and no night, and the orthophoto is left out. Boards and signs stay.

**Map** looks straight down: a map of the layout. **2.5D** tilts the view, so the moving things stand up from the flat layout. All camera controls work as in the flyover (the plan-view button switches between the two), and so do Build (placing, selecting, dragging, snapping) and picking in the Terminal panel. The choice is kept in the browser.

## What you see

The stage stays calm: a chip at its top left appears only when something needs attention.

| Chip | Meaning |
| --- | --- |
| *No markers in view* | the layout is not registered: point the camera at the markers |
| *Markers hidden · holding position* | all markers are hidden for a moment; the last pose is kept for 1.5 s |
| *Markers 7, 9 seen, none known yet* | markers are in view, but none is in the marker map yet (*none in the locked marker map* when it is locked) |
| *Photo only: no digital layer for this part yet* | a photo of the photo tour without a layout |
| *1 disruption*, *Recording* | disruptions running, the stage being recorded |

**Pause** and the **speed** are two buttons in the upper right corner of the stage, over the photo and the flyover alike (also in full screen). Pause is Orange while paused; Space pauses too. The speed button shows the speed (simulated time per real time, also an example's own while it runs, e.g. *10×* in the loading task), and each click makes it faster: **1×**, **2×**, **5×**, **10×**, **30×**, then **1×** again (a speed of an example's own goes on to the next one above it). The time of day of the fast clock is in **Settings → Simulation** (see [Day and night](day-and-night.md)). While you place something in Build or pick a container's place, the corner steps aside, so that a tap there reaches the picture. How the tracking goes (the markers seen, how many give the pose, its error in pixels) is measured in **Overview → Measured → Tracking**; where a story is, in its case.

Every stop (platform, bus terminal, bus stop) has a **badge** above it: the stop sign (platform number or "H") and the number of people waiting, red during a disruption. The card of a stop lists the next events (*Next train in 12 s*, *RE 1 boarding (Track 2)*, *Bus 62 Ring ↺ in 3 min*, or a disruption message such as *Signal failure (4 min left)*) and, under *Call*, a button per track or bay that sends a train or bus of the timetable there now, beside the key that does the same (*Key 3*; a stop on both sides of the street has a key for each side) (off, with the reason in its tooltip, where the rail operations, a rail line or the bus lines run it, or the track is closed or kept for a story); the **Overview** measures the people waiting at all stops and their mood, and rates each stop. **Settings → View → Show → Departure boards at the stops** puts the full **board** over each stop instead: the name, the people waiting and their average mood, e.g. *Altmarkt · 7 people · 70 %*, and the next events. A bus stop on both sides of the street has one board for both sides. Seen from far away (the stop shorter than 60 px on the screen, e.g. in the flyover's overview or on a phone) the board shrinks to a badge with the stop sign and the number of people waiting; zoom in for the full board. Where the picture is crowded, the boards of the stops largest in the picture are shown in full and the others as badges: once the labels cover a tenth of the picture, and where a board would cover another label, a chip or a button on the stage (on a phone one board is shown in full). Tap a stop for its card with everything on the board. The labels of buses and trams standing at a stop are left out where they would cover another label.

People at stops are coloured by their mood: Türkis = happy, Gelb = so-so, Rot = annoyed. People of the [town simulation](day-and-night.md#colours) are coloured by the purpose of their trip. Buildings look like a white architectural model in greys; at night their windows light up when people are inside.

### Pointing at things

Everything on the stage can be pointed at, over the camera image and in the flyover: people, trains, buses, cars, the staff's vans and drones, containers and wagons, buildings, stops, streets, tracks, signals and the other assets.

- **Hover** with the mouse: a tooltip names it, says what it is and what it is doing (*S. Fink · Town · commuter · Walking to the train*, *RE 1 · Train · timetable · Boarding · Platform 1, Track 2*).
- **Tap or click** it (outside Build and Terminal, where taps select and pick): the **info card** opens at the top left of the stage. It says more, from every part that knows something about it, and stays up to date: a building its use, floors, the people it holds and how many are inside now; a stop the people waiting, their mood, its bus lines and the next departures; a train its stop, doors and delay (with rail operations its trip, units and driver) and its **train data**: its vehicles as a strip, length, mass, axles, top speed, brake position and brake percentage (against the one its track requires), axle and metre loads (see [Railway systems](rail-systems.md#vehicles-and-trains)), and on which tracks of the layout it may run: **Show where it may run** colours the tracks by it ([May this train run here?](rail-systems.md#may-this-train-run-here)); and its running dynamics in sections that fold (*Run*, *Braking and train protection*, *Adhesion and forces*, *Energy and driving style*, with charts), while its track ahead is drawn on the table: its expected speed, its braking distance against the next signal, the PZB magnets ([Running dynamics](rail-systems.md#running-dynamics)); a person where it lives and works, what it is waiting for, its mood and its plan for today; an asset of the infrastructure its condition as it is known, its age and its interlocking. What it relates to is outlined too (the stop of a train, the interlocking of a signal, the bus lines of a stop). **Follow** lets the flyover's camera follow a person.
- **Keyboard**: in the flyover, move the view so that the cross in the middle is on it and press **Enter**; the card is read out to screen readers and the arrow keys go on moving the view. **Esc** closes the card.

In Build the tooltip shows too, and a tap selects the object for editing as before.

## Panels

Three chapters, always there: **Overview**, **Examples** and **Settings**. No module shows or hides one.

### Overview

- *Measured*: what the app measures, each in one figure with a short note, and only what the layout has and what runs: the **Weather** (the rails, the ground, sunrise and sunset), the **Town** (its people, how many are on their way, on the bus, by car), **Door to door** (the mean minutes of the town's trips, with **Download the trips (CSV)** for all of them), **At the stops** (the people waiting and their mood), the **Control system** (the trains it reports), **Tracking** (the markers seen, how many give the pose and its error in pixels) and the **Model wagons** seen by their tags.
- *State*: how good the state of the layout is, from what its simulations keep. Each item gets a score from 0 % (worst) to 100 % (as good as new): an asset of the infrastructure by its condition (grade 1 … 6; a fault is 0 %), a stop by its load and the mood of the people waiting there (the mean of both; the load is the people waiting against what the stop holds at 2 people per m², easy going up to a quarter of that, 0 % when full), a person waiting by their mood, a resident of the town by theirs, a unit of the rail operations by the wear left to its next inspection. The large figure is the mean of all **kinds** (Signal, Track section, Stops, Residents, …), each kind counting once however many items it has. Below it the worst and the best kind, each with its mean, how many there are, a **histogram** (across: the score, 0–100 % in ten steps; up: how many items, the fullest step at the top; hover a bar for its count) and its worst item; **Show all kinds** lists them all, from the worst. The **search** finds items by name or kind (*signal*, *N2*, a person's name), the worst first; a kind of that name (every word of the search in it) shows its histogram too. Click an item for its info card on the stage.

### Examples

The **examples** to start, as cards in a list; each sets up the stage and gives you a small task to try. Pills above it filter the list: **All**, **First steps**, **Infrastructure**, **Railway undertaking**, **Passengers**, **Freight** and **Tools** (the pill chosen is kept). A card says the example's side, its name and what it is about; a click (or Enter) **starts** it:

1. what it needs is switched on: its module of the layout, the example layout that has it, or the example layout it plays in (the hybrid container train);
2. the stage shows its place: the flyover over the station, the camera following a story, the photo of the real wagons;
3. its **task** starts.

An example shown is light in text, without boxes: **← Examples** (back to the list), its name, and **Start** until it is started; then the bar of its task, how far it is (*2 of 3*, and *Done* beside it at its end, which screen readers announce) and its figures (the time, the moves), and below it only what is needed to play it. What the example is about is said by its card in the list, not again here. A story and the film show only the step they are at, its title and text; below it the bar of their steps, a segment per step (a click on a segment goes to that step, its title is the tooltip; the bar is one slider, whose arrow keys, Home and End step along it; the step shown stays as it is, so that a finished story stays done), with *Step 3 of 12* beside it; then **Back**, **Next**, **Play** and **Restart** in one row. **Restart** in the example's panel (the story's, the film's, the plan's, the terminal's) starts it anew; the Sandbox has none (**Whole layout** brings the whole layout back into view). One example runs at a time: going back to the list, another example shown or another layout opened ends it (a faster clock as before, unless you chose another speed meanwhile; the film stopped; a story that was started back at its beginning, not playing (the journeys story also sets the clock back to its first step, 07:30), while one only shown is left as it is; the film shown again at its first scene; the infrastructure of the Sandbox back to today; shown again, a story's panel shows its first step, where Start begins). Another chapter (Overview, Settings, also the time in the corner of the stage) leaves it running as it is, to come back to. An example whose task was done is marked *Done* in the list.

Going back to the list from an example you started takes the stage back to **the town**: Bf Neustadt with its photo, in the camera view, with the modules it had when you started the example (the layout opened again if the example played in another one, such as the hybrid container train); the Sandbox keeps the modules you switched in it. The live camera, or a photo or video you opened yourself, stays, and so does a photo you choose while the town loads; an example only shown, not started, leaves the stage as it is. While an example runs, the photo tour offers only the photos of its task (see [The photo tour](#the-photo-tour)).

The stage changes softly: it fades from one picture to the next (another photo, the flyover and back, another layout or its modules), and from a photo an example's flyover starts where the photo's camera stood and flies to its place; a story's camera flies from step to step. With *reduce motion* set in the system, the stage cuts instead and nothing pulses.

| Pill | Example | Its task |
| --- | --- | --- |
| First steps | **Introduction** | the layout in a short film (see below); the app opens with it |
| First steps | **Sandbox** | none: look around freely (see below) |
| Infrastructure | **Trains on tracks** | every train of the morning on a track that is free and long enough (Bf Neustadt's module Operations; Start puts the plan back as the layout has it) |
| Infrastructure | **A signal fails** | the maintenance story to its end: a signal fails and is exchanged, a worn track is renewed (module Infrastructure) |
| Railway undertaking | **Units and drivers** | every train of the same morning with a unit that has enough places and a driver on shift (module Operations) |
| Railway undertaking | **A train breaks down** | the operations story to its end: a train breaks down at the platform, the spare unit takes over (module Breakdown) |
| Railway undertaking, Freight | **Load the hybrid train** | the crane's six work orders in a full terminal: three containers onto the real container train (one from the bottom of a stack, one from the real truck), a big one off it into the yard, two onto the real truck; the time and the moves count. Start opens the example *hybrid container train* with its module *Loading task* and its photo, where the camera finds the tagged model wagons, and runs the clock 10 times as fast |
| Railway undertaking, Freight | **Hump a train** | one train of its own broken up over the hump yard into empty tracks: every cut standing; the time on the yard's clock counts, with the cuts in the wrong track and the impacts too hard (module Hump yard, see below) |
| Railway undertaking, Passengers | **A traveller's journey** | the journeys story to its end: a traveller's train is late (module Journeys) |
| Tools | **Build**, **Disruptions** | none: the tools of the layout (see below) |

A story's task counts its steps; **Start** opens the flyover, and while the example runs its camera always follows the story (there is no switch). A photo you choose by hand stays, with the story drawn on the real table, until you open the flyover again. A step chosen before **Start** starts the example first, and the bar keeps the keyboard focus. Back and Next say their keys as their tooltip (Page Up, Page Down: a presenter's clicker). An example shown by a link, or after a reload, waits for **Start**; until then the stage stays as it is. An example whose module is not in the layout says so, with the way to it: **Switch on “…”**, **Open the example**, or **Add to this layout** (on the game page its games).

**Introduction.** The layout in a short film, made from the layout itself, so every layout gets its own: its name and scale; *What is real*: the photo alone, with the real tables, tracks and platforms outlined in Türkis, and the markers; *What the app adds*: the photo with everything the app draws; then in the flyover the tracks and platforms, the signals and the interlocking, the virtual table modules, the town, the streets with their bus and tram lines, the people, the container terminal and the model wagons, each outlined (virtual things in Orange) with its figures; the modules of the layout; *Your turn*. **Play** goes on from scene to scene by itself while the camera turns slowly, the scene's segment of the bar filling as it runs; **Back**, **Next** and the bar of the scenes step and jump; a presenter's clicker works too (Page Down, Page Up). Below the bar only the scene shown: real, virtual or both, its title, its text and its figures. Tap anything on the stage to see what it is: the film waits while its card is open.

**Sandbox.** The layout to look around freely in the flyover (or the photos, with the arrows at their edges); its panel has only its controls: **Look around** (Flyover, Whole layout, Photo); **Modules**, boxes to click, one per module, with its name, orange when on (its description is the tooltip); and **Show**: *Infrastructure aging*, the signals, tracks and platforms of the station in the colour of their condition (from grade 1, Türkis, as new, to grade 5, Rot), up to 50 years ahead without renewals (the slider; Bf Neustadt's module Infrastructure, switched on from there; leaving the Sandbox brings the station back to today); *People*, coloured by the purpose of their trip or by their mood, their walking trails and the room they take; the signs and boards, and the tracks coloured by one of their railway systems.

The layout's own modules add to the base (the table, the town, the streets, which are always there). On Bf Neustadt: **S-Bahn**, **Waldhof**, **Wintermarkt** and **Market visitors** (on by default; the Christmas market on the Bahnhofsplatz in front of the station, see [The Wintermarkt](market.md)), **Infrastructure**, **Operations** (the operations plan of a morning; marked *alone*: it runs the trains of the platforms while it plays), **Breakdown** (marked *alone*: its story takes over platform 2), **Journeys** and **Terminal**; on the lab example: **Rail operations**, **Infrastructure**, **Journeys** and **Border station** (track G3 Czech, see [Railway systems](rail-systems.md)) can be combined, and **Container terminal** is a layout of its own, marked *alone*: choosing it opens the terminal (in the flyover) and switches the others off, and there the boxes show the lab's modules again, so that clicking the terminal once more, or another module, goes back to the lab. Switching these starts the simulations again; your changes are kept. See [Layers](layout-format.md#layers). **Build** and **Disruptions** are modules of the app, offered for every layout: Build is on until you switch it off, so that for an exercise nobody changes the layout by mistake; switching Disruptions off stops the disruptions started there and the scenario. The choice is kept per layout in the browser.

Examples remembers the example shown. Links: `#examples` (the list; the former `#scenarios` opens it too), `#intro`, `#sandbox` (also the former `#modules`), `#infra-operations`, `#infra-disruption`, `#evu-operations`, `#evu-disruption`, `#terminal`, `#hump`, `#journeys`, `#build`, `#disrupt`; the former `#infra` and `#ops` open the stories. A link shows the example; Start starts it.

### Build

The layout editor, a tool of Examples. It works with the module **Build**, which is on until you switch it off (Examples → Sandbox; a link with `#build` switches it on).

- *Add to the layout*: the palette, in six groups. Pick a type, then tap on the image (or on the table in the flyover). The small text under each type says how it is placed.

  | Group | Types | Placing |
  | --- | --- | --- |
  | Transport | Rail platform, Bus terminal, Street, Bus stop, Bus line | platform: two taps (tap a marker to anchor the end to it); street: points along it, then **Finish**; bus line: tap its stops in order, then **Finish**; the others: one tap |
  | Buildings | Building, Plattenbau, Altbau block, Single-family house, Single-family estate, Office building, School, Supermarket, Workshop / factory | one tap; the estate: its outline, then **Finish** |
  | Scenery | Tree, Forest, Landscape area (and plugin types such as the Windmill) | tree: one tap; forest and area: the outline, then **Finish** |
  | Infrastructure | Track, Label / sign | track: points along the real track, then **Finish**; label: one tap |
  | Table | Table module | drag from one corner to the opposite one, or tap both corners |
  | Terminal | Container yard block, Gantry crane, Truck lane, Quay and fairway, Reach stacker | yard and crane: drag from corner to corner; truck lane and quay: points along it, then **Finish**; reach stacker: one tap (see [Container terminal](container-terminal.md#building-a-terminal-in-build)) |

  While placing, the bar over the stage has **Finish**, **Undo point** and **Cancel**. A point of a street snaps onto the end or corner of another street or onto its centre line, so streets connect (see [Streets, trams, buses and road traffic](streets-and-buses.md)). A new object that can be turned gets the direction of the nearest platform (if there is one).
- *Objects*: tap a name or tap the object on the image to select it. Drag a selected object to move it. A platform anchored to markers moves sideways (its offset changes). Table modules are picked at their edges, so that a drag over a table pans the flyover.
- *Selected*: all settings of the object, generated from the object type's parameters, and its problems (e.g. a bus stop away from the streets). **↺ 90°** and **↻ 90°** turn it (keys R and Shift+R: 15° and 90°). **Redraw position** places it again (**Pick the stops again** for a bus line), **Duplicate** puts a copy beside it (a table module right next to it), **Delete** and **Done** do what they say.
- *Layout*: name, model scale, marker size and marker type, **Export layout** (downloads the JSON file), **Import layout**, **Reset to original**.
- *Marker map*: the marker positions (ID, x, y, rotation; status *origin*, *fixed* or *surveyed*).
  - **Keep positions** fixes all positions and **locks** the map: from then on only these markers are used, new markers are ignored.
  - **Unlock** opens a locked map again: unknown markers are measured when they are seen together with known ones.
  - **Measure again** forgets the positions (and unlocks the map), for after markers were moved.
  - **Moving markers**: the IDs of markers on vehicles, e.g. `40, 41` for container wagons. They are never part of the map nor used for the pose. The app refuses the origin marker, IDs beyond `markers.codes` (they would never be detected) and markers that objects are placed relative to. A marker taken out by mistake gets its position back when you remove it from the list.
  - **Survey a video…**: measures every marker from a video of the whole layout, frame by frame, with a progress bar and a plot of the markers. Afterwards press **Keep positions** and **Export layout**. A locked map is unlocked for the run and locked again if nothing was measured. See the [lab session](lab-session.md).

Changes are kept in the browser (per layout file). Export the layout to share it or to keep it in your repository.

### Settings

The tab opens on **Simulation**. Below it, folded away because they are seldom needed, **View** and **Control system**: click a title to open it. They are closed each time the app starts. `#simulate` in the app URL opens Settings; `#view` and `#control` open it with that section open and scrolled to (and the URL names the section opened last that is still open, also when you come back to Settings from another chapter; with none open it is `#simulate`).

**View**

- *Image source*: **Live camera**, **Take photo**, **Record video** and **Open file** (see [Image sources](#image-sources)).
- *Layouts* (the app): the example layouts with a clip, a case or a layout of their own (see [The example layouts](#the-example-layouts)); what the stage shows is otherwise chosen by the [photo tour](#the-photo-tour).
- *Show*: **Pure: only the real lab** (off by default; `?pure=1` in the address switches it on, `?pure=0` off; kept per page, so the app's does not empty a case of the game; a chip on the stage says it is on): only the lab's railway is drawn, its tracks and platforms, the railway assets on them (signals, switches, balises, catenary, masts, level crossings, displays) and its real tables, and only that can be clicked or grabbed in Build; no streets, stops, bus and tram lines, no virtual table modules, no buildings (an interlocking or a maintenance base neither, unless it is marked *On the real layout*), no houses, trees, landscape or market, nobody and nothing that moves (people, cars, buses, trams, trains, also those of the control system) and no weather. Disruptions are shown at the lab's platforms (a closed track, a warning), not at the stops it hides. In Build it is never grabbed on the stage, and an object selected there when it is switched on is let go; Build's list of objects marks it *hidden* and selects it, to change or remove it. What is placed or copied while it is on and is not part of the lab is added to the layout and selected, but not shown (a message says so). The simulations go on underneath, and an object's card still says what they know of it. Then signs and boards, the departure boards at the stops (off: badges), walking trails, *The room people take* (off by default: a circle on the ground whose area is the space a person takes, larger with a pram, a wheelchair or a suitcase, and over each vehicle at a stop its load in spaces; see [Day and night](day-and-night.md#passenger-mobility)), marker outlines (key M; markers used for the pose light Türkis, the others Orange), *Cover the markers* (on by default: a grey plate with its number over each marker of the map and over the labels of model wagons, so the stickers vanish from the picture; switch it off to see them), tracks (the `track` objects over the camera image), the opacity of virtual objects, **Colour the tracks by** one of their railway systems (traction power, train protection, ETCS, signals, radio, gauge, line category, loading gauge, country, infrastructure manager), or where a train may run (after *Show where it may run* on its card), with a legend (see [Railway systems](rail-systems.md)), and **Colour of people** (town people by purpose and passengers by mood, or everybody by purpose or by mood).
- *Grid*: see [The flyover](#the-flyover).
- *Camera*: the focal length (estimated automatically; adjust it with − and + if people or buildings lean), loading a [camera calibration](calibration.md) and recording the stage as a WebM video. How well the markers are tracked is measured in the Overview (*Tracking*).
- *Language*: **English** or **Deutsch**, at once and kept on this device (without a choice, the browser's language). German covers the frame, Overview, Settings, Build, Disruptions, the info cards and the labels on the stage; see [Languages](languages.md).

**Simulation**

Situations: each a characteristic combination of what the simulation can be set to, in one click. What it measures is in the [Overview](#overview).

- *Situations*: days, each with its weekday, time, weather and demand, and events. The situation set is pressed while it holds: until the time, the date, the weather or the demand is set otherwise (on its own here, or by a scenario, a story or a plugin) or another layout opens; the clock running on and the weather changing by itself leave it pressed. An event the layout lacks the modules for is shown, but off (*Not in this layout*). A situation is checked before anything is set: one that does not fit changes nothing.

  | Situation | Day and time | Weather | Demand |
  | --- | --- | --- | --- |
  | **Winter weekday, morning rush** | Tuesday 13 January 2026, 07:15 | frost | × 2 |
  | **Foggy Monday in November** | Monday 16 November 2026, 06:45 | fog | × 2 |
  | **Spring Sunday** | Sunday 19 April 2026, 11:00 | cloudy | × 1 |
  | **Thunderstorm on an autumn night** | Friday 23 October 2026, 22:30 | thunderstorm | × 0.5 |
  | **Hot weekend in the summer of 2050** | Saturday 16 July 2050, 15:00 | heat, 39 °C | × 1 |
  | **Christmas market** (event) | Saturday 5 December 2026, 16:30 | snowfall | × 2, with the modules *Wintermarkt* and *Market visitors* (the lab example) |
  | **After the football match** (event) | Saturday 19 September 2026, 17:20 | cloudy | × 1, and a crowd surge (× 6, 20 min) at every stop |

  On a Saturday or Sunday there is no rush hour (see [Day and night](day-and-night.md#demand-over-the-day)). A stadium of its own is planned ([#264](https://github.com/joernmht/ARail-EBL/issues/264)).
- *Clock*: the **Fast clock** ratio (1:1 real time … 1:60; 1:12 = one clock hour in five simulated minutes), **Day and night lighting**, **Stop the clock** and **Clear passengers** (removes everybody waiting; the town and the cars start afresh). **Pause** and the speed are in the upper right corner of the stage (see [What you see](#what-you-see)).
- *Each on its own* (folded away): the **Time of day** (**Morning 06:30**, **Noon 12:00**, **Evening 17:00**, **Night 22:30**; the part of the day it is is pressed), the **Season** (**No date**, or a day of each: **Spring**, 15 April; **Summer**, 15 July; **Autumn**, 15 October; **Winter**, 15 December; a date a scenario set shows as an option of its own), the **Weather** (off, typical for the date, or one of its presets) and the **Demand** (**Quiet** × 0.5, **Normal** × 1, **Busy** × 2, **Rush hour** × 4). See [Day and night](day-and-night.md) and [Seasons and weather](weather.md).

**Control system**

Connect to a control-system bridge (WebSocket address), or start the simulated control system, and choose how its trains are drawn; how many trains it reports is measured in the Overview. See [Control-system interface](control-system-interface.md).

### Load the hybrid train (the container terminal)

This example plays in the example layout *hybrid container train* with its module *Loading task*: Start opens it with its photo, where the camera finds the real model wagons by their tags; the containers on them and the crane are virtual. The yard is full (its stacks at most three high), the train too, and the crane has six work orders: three containers onto the real container train, one of them from the bottom of a stack and one from the real truck; the big 40 ft container off the train into the yard, where it has no place until the crane clears two bays side by side; two containers onto the real truck. The bar above the panel counts the work orders done, with the time on the terminal's clock and the moves beside it; the best is 11 moves (see [The loading task](container-terminal.md#the-loading-task)). Shown by a link (`#terminal`), the panel works with any layout that has a container terminal (Bf Neustadt's module **Terminal**, **Settings → View → Layouts → Example: terminal at the crane**, or the virtual **Example: container terminal**; see [Container terminal](container-terminal.md)): the containers on the trains, trucks and barges and in the yard, moved one by one by the cranes and reach stackers.

- In the loading task (once it is started), light in text: **Restart** (the task anew, as Start: the terminal as the task starts, the time and the moves from 0, the clock 10 times as fast again), the work orders, the containers and the move, and until a model wagon is seen in the picture shown the links to print their deck cards; nothing else. Without a task: the terminal's state, **Reset terminal** and **Save as start state**; before the task's Start the same, but no **Save as start state** (it would change the task's start).
- *Work orders* (in the loading task): numbered as on the stage, with where each container goes and how many containers are on top of it; choosing one chooses its container, with the order's place first in **Move to**, or offers the container on top that has to go first. On the stage the container of each open order glows in yellow (pulsing, steady with *reduce motion*), with a yellow badge of its number and where it goes, also one deep in a stack.
- *Containers*: choose a container, then its place in **Move to** (or a quick button such as **To the yard**) and press **Move**; while it moves, the line of its job, and **Cancel** before the crane locks it.
- *Model wagons* (with rolling-stock markers): the wagons seen by their deck cards (type, tags seen, state, containers), and links to print their cards, one per wagon type. In the loading task only until a wagon is seen in the picture shown (again after **Restart** or in another picture, such as the live camera): the hint and the links (how many of them are seen is also measured in **Overview → Measured → Model wagons**).

On the stage, tap a container, then one of its outlined places. In the flyover a drag pans the view in this panel; with the keyboard, move the view so that the cross in the middle lies on the container, press **Enter**, then do the same for the place. Esc cancels the pick. The game page's case Terminal has the arrivals, new arrivals and crane jobs too (see [The game page](#the-game-page)).

### Hump a train (the hump yard)

You are the hump master of Bf Neustadt's hump yard ([Hump yard](hump-yard.md)). **Start** switches its module *Hump yard* on (on another layout it opens the example *hump yard*), empties the classification tracks, puts a train on the push track (as many wagons as the yard's setting *Wagons per train*: 24 on Bf Neustadt) and shows the yard in the flyover; the world runs four times as fast. The locomotive pushes the train over the crest, and each cut runs free, through the retarders and the switches into its track, while the automation throws the switches and works the retarders.

What you decide is how fast the train is pushed: **Slower** and **Faster** change the pushing speed by 0.2 m/s (0.4 to 3 m/s, 1.2 at the start), **Stop** holds the train before the crest and **Push on** pushes it again; cuts already free roll on. Pushed fast, the train is broken up sooner, but the cuts follow each other more closely: a switch has no time to be thrown between two of them (a cut in the wrong track) and the retarders cannot part them (impacts too hard). Good and bad runners after each other need more room than two good runners. **Restart** pushes the same train again into empty tracks.

**The train** lists its cuts from the hump end: their number, their track, their wagons, how well they roll (the line at their side has the colour of the band on their wagons: Türkis good, Brillantblau medium, Orange bad runners), and where they are: waiting, on the hump, rolling, in their track, in the wrong track, short of their track, derailed at a switch (it reached the switch while it was being thrown), or met the wagons too hard. Choose a cut in the list, or tap one of its wagons in the flyover (Enter at the cross in the middle), to follow it: the yard outlines it in Orange. **Classification tracks** says for each track how many of its wagons are in it and how much room is left.

The task is done when every cut stands, and its time stops then; the time counts on the yard's clock, beside it the cuts in the wrong track and the impacts too hard. Pushed far too fast, the cuts can stand back up to the crest: the hump is blocked, the rest of the train stays on it, and the task ends with the cuts not humped (Slower, Faster and Stop are off then). Leaving the example switches the module off again, and the yard humps train after train by itself.

### Trains on tracks and Units and drivers (the operations plan)

Normal operations at Bf Neustadt on a weekday morning, the same six trains of S 1, RB 71 and RE 2 for both sides (Bf Neustadt's module **Operations**, switched on by Start, Examples → Sandbox, or `app/?layout=../layouts/ebl-neustadt.json&layers=plan#evu-operations`). The plan comes as drafted, with mistakes in it; see [The operations plan](operations.md#the-operations-plan).

- **Run**, **Restart** and how many problems the side's part of the plan has; then the trains, each marked by a line at its side (Türkis when it works, Rot when not).
- **Railway undertaking**: a unit and a driver for each train, chosen in its two lists (a unit with its places, a driver with the shift). What does not work is shown at once under the train: too few places for the people expected, a unit or driver still out with another train, a train outside the driver's shift. The chart *Units and drivers* shows when each is out, red where it does not work.
- **Infrastructure**: a track for each train (its platform time and length are shown). What does not work: the track is still taken by another train, the train is longer than the platform. The chart *Tracks* shows the occupation of G1, G2 and G3.
- **Run** plays the plan on the layout from 07:00 (faster with the speed button in the stage's upper right corner): the trains come to their tracks with their units (as long as they are), the unit and driver on their label; a train waits for its track, unit or driver (late), one without them is cancelled (on the board), one with too few places leaves people behind. At the end the panel shows how it went: on time, late, cancelled, left behind. **Restart** brings back the draft.

### A train breaks down

Works when the layout has the operations story (Bf Neustadt's module **Breakdown**, switched on by Start, Examples → Sandbox, or `app/?layout=../layouts/ebl-neustadt.json&layers=operations#evu-disruption`): a train that breaks down, in ten steps. RB 31 to Talsee reports a fault at track G3, the driver calls the operations control, the spare unit comes from the depot to track G2, the passengers change trains and RB 31 leaves 25 minutes late; the broken unit runs empty to the workshop and is repaired, and the penalties are counted. See [The operations story](operations.md#the-operations-story).

- The same controls as *A signal fails* (below): the step it is at, the bar of the steps, **Back**, **Next**, **Play** and **Restart**, a presenter's clicker.
- The camera follows: the flyover's camera looks at a slant along the platform, so that the train at the near track does not hide the passengers, and goes with the spare unit and the broken unit to the depot and back.
- The module is marked *alone* in Examples → Sandbox: its story takes over platform 2, so it does not run together with the modules Infrastructure and Operations.

### A signal fails

Works when the layout has the maintenance story (Bf Neustadt's module **Infrastructure**, switched on by Start, Examples → Sandbox, or `app/?layout=../layouts/ebl-neustadt.json&layers=infrastructure#infra-disruption`): a maintenance case at the station in twelve steps. Signal N2 fails, track G2 is closed, the repair team drives out from the maintenance base, repairs the signal and exchanges it, the track reopens; then track G3 is closed and renewed with a construction train. See [The maintenance story](infrastructure.md#the-maintenance-story).

- The current step: its title and what happens.
- Below it the bar of the steps, a segment per step: those before full, the current one filling as its animation runs; a click on a segment goes to that step (with the keyboard: the arrow keys on the bar).
- Then **Back**, **Next**, **Play** (step after step, with a pause between them) and **Restart** in one row; a presenter's clicker works too (Page Down, Page Up).
- The camera follows: the flyover's camera goes where the story happens (the van on its way, the signal from above, the works).

### A traveller's journey

Works when the layout has the journeys story (Bf Neustadt's module **Journeys**, switched on by Start, Examples → Sandbox, or `app/?layout=../layouts/ebl-neustadt.json&layers=journeys#journeys`): a traveller's view of the station in eleven steps. Ada, a student, walks from her flat to platform 1; her RB 31 to Talsee is 20 minutes late, her connection in Talsee is lost, her app finds a bus; she takes it, the late train comes in without her; then her journey in numbers and her rights as a passenger. See [The journeys story](journeys.md#the-journeys-story).

- The same controls as *A signal fails*: the step it is at, the bar of the steps, **Back**, **Next**, **Play** and **Restart**, a presenter's clicker.
- The camera follows: the flyover's camera goes with Ada (on the sidewalks, through the underpass, on the platform), with her bus over the streets and to the late train; at the end it shows her whole way. Her walk from home it sees from the street, facing her front door; the rest facing the station's front.
- Each step sets the clock to its time (07:30 when she leaves home, 08:00 when the late train comes in), when the clock is more than five minutes away; the first step as soon as the story begins.

### Disruptions

A tool of Examples; it works with the module **Disruptions** (switched on by Start, Examples → Sandbox; a link with `#disrupt` or `?scenario=` switches it on): start a disruption (kind, where, duration and options), see the active ones and stop them, and play scenarios stored in the layout. See [Disruptions and scenarios](disruptions-and-scenarios.md).

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | pause / resume the simulation |
| 1 … 9 | send a vehicle to the stop with that number, in the order of the layout (its card says its key; stops served by bus lines or by the rail operations say so) |
| M | marker outlines on/off |
| F | flyover on/off |
| S, Shift+S | the simple view tilted (2.5D) or from above (map); again: the full flyover |
| ← → | the photo tour (the app, not in the flyover): the next part to the left or the right (on the stage or with nothing focused) |
| ← ↑ → ↓, + −, Q E, Page Up/Down, Home | flyover: pan, zoom, rotate, tilt, show the whole layout (while the stage has the focus; Shift: bigger steps) |
| Enter | flyover, while placing (Build, the stage has the focus): put a point at the cross in the middle of the view; in Terminal: pick the container or place at the cross; elsewhere: the info card of what is at the cross |
| R, Shift+R | turn the selected object by 15° or 90° counter-clockwise (Build) |
| Delete, Backspace | delete the selected object (Build) |
| Alt (Option) | hold while placing or dragging: no snapping to the grid or to streets |
| Esc | cancel placing or a pick in Terminal, close the info card, or deselect |
| Page Down, Page Up | the next step of the story, or the one before (an example with a story); the next scene of the Introduction, or the one before (not while the stage has the focus) |
| ←, →, Home, End | on the bar of the steps of a story or of the Introduction: the step or scene before or after, the first, the last |
| ← → | the chapters (when a chapter's tab has the focus) |
| Tab, Enter | Examples: the filter pills and the examples' cards (Enter on a card starts it) |

## The game page

The game page (`game/`, locally <http://localhost:8000/game/>) opens like a game: the lab's photos full screen and a main menu of at most five choices. **Continue** goes back to what was played last; **Games** holds **Missions** (the big game: missions as stops on a line, played on a stage with stars to earn), the **Signaller** and Free play; **Career** holds the **Logbook** (what you have reached), the **Career planner** and the **Roles**; **Options** chooses the language, the moving background and full screen; **Leave** goes to the project page.

**Free play** (in Games) opens the app with the games and exercises in place of the examples, in the same list with its filter pills: the **Sandbox**, **Infrastructure → Assets**, and **Railway undertaking → Operations** and **Journeys** on the lab example Beta 0.1, whose modules (Examples → Sandbox) have them, and **Terminal** on the virtual container terminal (no example tasks: the games have their own). It remembers its last layout and what Interaction showed apart from the app; Continue opens them again, and the bar's **Menu** leads back to the title screen. A link with a layout or a case (`game/?layout=../layouts/ebl-lab.json#infra`) skips the title screen and opens it directly.

### Infrastructure → Assets (game)

Works when the layout has an [infrastructure simulation](infrastructure.md#the-asset-management-game) (the lab example's module **Infrastructure**): the station on the layout as part of an infrastructure district, a game for teams of students in roles.

- **Your role** (asset manager, ALV, maintenance dispatcher, planner, construction supervision, funding authority, instructor) decides what may be done; **Run to the next decision** and **Run to the year's end** run fast.
- **Overview**, **Line map** (the network by km; GeoJSON for QGIS), **Assets** (the register with each asset's record and the inspection plan), **Decisions**, **Projects** (through the HOAI phases), **Staff** (shifts, on call, drone pilots, the level crossing plant), **Results** (per year, the score; saving and loading a game).
- On the layout the assets are coloured by their known condition (or the last check), faults pulse, vans drive out from the maintenance base and drones fly.

### Railway undertaking → Operations (game)

Works when the layout has [rail operations](operations.md) (the lab example's module **Rail operations**): units with maintenance and failures, the workshop and the parties in charge of maintenance, crews with duties, and the penalties between the parties.

- **Today**: key figures of the day, what happened, and short-term changes (a driver calls in sick, a unit breaks down or gets a defect).
- **Fleet**: every unit, where it is, its next maintenance and its defects.
- **Workshop**: who does which function of the entity in charge of maintenance (ECM), the workshop's tracks and jobs.
- **Crews**: today's duties, their drivers and states; a driver calls in sick.
- **Penalties**: per contract, the net per party and the largest causes.
- **Compare**: setups under a stress test over days or weeks, with the key figures, cancelled trains per day, the penalties per party and a CSV file.

**Wide panel** (large screens) makes the panel wider for the tables.

### Railway undertaking → Journeys (exercise)

Works when the layout has [journeys](journeys.md) (the lab example's module **Journeys**): travellers made one by one, for an exercise.

- **New traveller**: a name, where it starts and where it goes (a building or a station beyond the layout), when it leaves and its transfer time; **Find travel plans** lists plans with walks, buses and trains and the time for each change; **Choose** makes the traveller.
- **Travellers**: what each one is doing, its planned and expected arrival, **Show** (the flyover's camera follows it), **Start again**, **Remove**, and its plan and log.
- **Results**: planned and real arrivals, delays and missed trains; **Download results (CSV)**, **Start all again**, **Remove all**.
- *Generated people too*: the town's residents and other passengers back on (the module switches them off).

**Wide panel** (large screens) makes the panel wider for the results.

### Railway undertaking → Terminal (game)

As in the app, and: *Arrivals* (every train, barge and truck with its state and load, **Call** and **Depart**; for a train or barge at the terminal also **Unload to yard** and **Load from yard**); *New arrival* (call a train or a barge, or send a truck); *Crane jobs* (the moves with their state; queued moves can be cancelled); for a unit of model wagons **Unload to yard** and **Load from yard**.

## URL options

Parameters can be combined, e.g. `app/?layout=../layouts/ebl-lab.json&scenario=closure#disrupt`.

| Parameter | Effect |
| --- | --- |
| `layout=<url>` | load a layout file (relative to the app); without it the app opens the last layout, or Bf Neustadt (the game page: the lab example Beta 0.1) |
| `example=<id>` | open an example (Settings → View → Layouts; the game page: its Layouts menu) with its photo or clip, its modules and case: `neustadt`, `neustadt-video`, `crane-terminal`, `container-train`, `container-task`, `terminal`, `lab` |
| `photo=<id>` | the app: a photo of the [photo tour](#the-photo-tour) by its id (the time it was taken, `hhmmss`, as on the photo map), with the layout of its digital layer |
| `image=<url>` | load this image instead of the layout's example image |
| `camera=1` | start the live camera |
| `worker=0` | find the markers of the live camera and of videos on the page's main thread instead of in a worker (for comparison; see [Image sources](#image-sources)) |
| `feed=<ws url>` | connect to a bridge, e.g. `ws://localhost:8765/feed` |
| `mock=1` | start the simulated control system |
| `lang=de`, `lang=en` | the app in German or English for this link (e.g. the projector), without changing the choice of the device |
| `scenario=<id>` | play a scenario of the layout (switches the module Disruptions on) |
| `layers=<id>,<id>` | switch on these modules of the layout, e.g. `app/?layout=../layouts/ebl-neustadt.json&layers=infrastructure#infra-disruption` or `app/?layout=../layouts/ebl-neustadt.json&layers=terminal#terminal`, or on the game page `game/?layout=../layouts/ebl-lab.json&layers=operations,journeys#journeys` (a module that is a layout of its own, such as `terminal`, opens that layout) |
| `#overview`, `#interaction`, `#settings` | open a chapter (without one, the app opens Examples with the Introduction; the game page the Overview) |
| `#examples` | open Examples with the list of examples (the former `#scenarios` still works) |
| `#intro`, `#sandbox` (`#modules`), `#infra-operations`, `#infra-disruption`, `#evu-operations`, `#evu-disruption`, `#terminal`, `#journeys`, `#build`, `#disrupt` | open Examples with that example, shown without starting it (Start starts it), e.g. `app/?layout=../layouts/container-terminal.json#terminal` (a case whose module is off offers to switch it on; `#build` and `#disrupt` switch the modules Build and Disruptions on; the former `#infra` and `#ops` open the stories; the game page: `#infra`, `#ops`, `#terminal`, `#journeys`) |
| `#simulate`, `#view`, `#control` | open Settings; `#view` and `#control` with that section (View, Control system) open and scrolled to |

## Tips for good tracking

- Look at the layout from above at an angle (30–70° from horizontal). Straight from above works too, but the focal length cannot be estimated then.
- Several markers in view make the pose steadier; three or more spread over the image also let ARail estimate the focal length.
- Markers must be at least about 20 pixels large in the image. Get closer, use a higher resolution, or print larger markers (see [Setting up a lab](lab-setup.md)).
- Avoid glare on the markers and motion blur (hold still for a moment, or use a stand).
- Once all markers are measured, lock the marker map (**Keep positions**): misread and moved markers can then no longer disturb the pose.
