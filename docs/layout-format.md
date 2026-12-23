# Layout file format

A layout file is a JSON document (format `arail-layout/1`) that describes one physical layout: its scale, the markers on it, the virtual objects placed on it, the timetable, the clock, the simulations and the scenarios. The app reads and writes it (Build → Export/Import layout); the examples are in [`web/layouts/`](../web/layouts).

A shortened version of the EBL example ([`web/layouts/ebl-lab.json`](../web/layouts/ebl-lab.json)):

```json
{
  "format": "arail-layout/1",
  "name": "EBL lab, Beta 0.1 (example)",
  "description": "Two platforms of the railway operations lab ...",
  "scale": 87,
  "markers": { "dictionary": "ARUCO", "size_mm": 30, "codes": 50, "origin": 0,
               "poses": { "0": [0, 0, 0], "1": [700.4, 18.9, 1.47] } },
  "services": { "rail_headway_s": 70, "rail_dwell_s": 24, "bus_headway_s": 80, "auto_interval": true },
  "clock": { "start": "07:00" },
  "simulations": [
    { "type": "passengers" },
    { "type": "town", "people_per_100": 25, "walk_max_m": 80, "stretch": 3 },
    { "type": "traffic", "cars_per_km": 20 }
  ],
  "objects": [
    { "id": "platform-1", "type": "platform", "name": "Platform 1", "number": "1", "between": [0, 1], "width_mm": 70 },
    { "id": "table-lab", "type": "tabletop", "name": "EBL lab table", "kind": "physical", "position": [785, 340], "width_mm": 2170, "depth_mm": 1320 },
    { "id": "road-schulstrasse", "type": "road", "name": "Schulstraße", "points": [[650, -410], [650, -1700]] },
    { "id": "bus-stop-altmarkt", "type": "bus-stop", "name": "Altmarkt", "position": [650, -760], "side": "both" },
    { "id": "bus-line-62", "type": "bus-line", "number": "62", "mode": "loop", "stops": ["bus-terminal-1", "bus-stop-altmarkt"] },
    { "id": "plattenbau-1", "type": "plattenbau", "position": [166, -1844], "rotation_deg": 180, "series": "wbs70" }
  ],
  "scenarios": [],
  "plugins": ["../plugins/windmill.js"],
  "view": { "image": "../media/ebl-lab.jpg",
            "ortho": { "image": "../media/ebl-lab-ortho.jpg", "bounds_mm": [-300, -320.2, 1870.2, 700] } }
}
```

All fields are optional; missing ones get the defaults below.

## Units

- `_mm`: **model millimetres**, measured on the layout (positions, platform widths, marker sizes, table modules).
- `_m`: **prototype metres**, converted with the scale (sizes of buildings, trees, streets, bus stops).
- `_s`: simulated seconds. `_deg`: degrees, counter-clockwise seen from above. `_kmh`: km/h (prototype).

Positions are in the **layout frame**: millimetres on the layout, origin at the origin marker, x along the marker's printed "right", y along its "up" (see [Setting up a lab](lab-setup.md#the-marker-map)).

## Top level

| Field | Default | Meaning |
| --- | --- | --- |
| `format` | `"arail-layout/1"` | format identifier |
| `name`, `description` | `"Untitled layout"`, `""` | shown in the app |
| `scale` | `87` | model scale denominator: 87 = H0, 120 = TT, 160 = N, 220 = Z, 64 = S, 45 = 0, 32 = 1, 22.5 = G |
| `markers` | | the markers and the marker map, see below |
| `services` | | timetable defaults, see below |
| `clock` | `{"start": "07:00", "factor": 12, "profiles": true}` | the fast clock, see below |
| `experience` | | what the town has learned about its modes of transport, worked out ahead, see below |
| `grid` | `{"size_mm": 50, "snap": true}` | grid of the flyover and the editor, see below |
| `simulations` | `[{"type": "passengers"}]` | simulations to run, with their settings, see below |
| `objects` | `[]` | the virtual objects |
| `scenarios` | `[]` | see [Disruptions and scenarios](disruptions-and-scenarios.md#scenarios) |
| `plugins` | `[]` | URLs of plugin modules, relative to the layout file (same origin only), see [Extending](extending.md) |
| `consists` | `[]` | the vehicles of trains, by line or train number: `{id, name, lines, trains, vehicles: [{type, count, loaded, isolated}], brake_position, peak}` (`peak`: coupled that many times in the rush hours); without one, a train of the timetable runs with the default fleet of its line, see [Railway systems](rail-systems.md#vehicles-and-trains) |
| `vehicle_types` | `{}` | vehicle types of the layout's own, as in the catalogue (`{"my-wagon": {label, kind, length_m, mass_t, axles, vmax_kmh, brake_t: {P: 30}}}`); traction vehicles also `power_kw`, `tractive_kn`, `driven_axles`, `regen_kn`, and any vehicle `aux_kw` for its [running dynamics](rail-systems.md#running-dynamics) |
| `layers` | `[]` | parts of the layout that can be switched on and off (the app's modules), see [Layers](#layers) |
| `view.image` | | example image shown when the layout is opened (relative to the layout file) |
| `view.image_covered` | | the same photo with the room painted over (walls, windows, the floor), shown instead of `view.image`; transparent parts show the lab floor. Made by hand and pushed with the [builder](world-builder.md#covered-photos) |
| `view.ortho` | | photo of the table seen from straight above, drawn on the table in the flyover, see below |
| `view.start` | | `"flyover"`: the app opens the layout in the flyover (the [virtual container terminal](container-terminal.md#the-virtual-terminal) does) |

The app writes `clock`, `grid` and all other sections when it exports a layout; `markers.rolling`, `markers.locked` and `markers.moving` only when they are set.

## Layers

One layout can carry several setups of the same lab: the base (the table, the town, the streets) is always there, and **layers** add to it, e.g. rail operations or the infrastructure game on top of the same photo. The app shows them as **modules**: boxes in **Examples → Sandbox** that are clicked on and off (a scenario's Start switches on the one it needs) (or `?layers=id,id` in the address); the choice is kept per layout in the browser. The [lab example](../web/layouts/ebl-lab.json) has the modules `operations`, `infrastructure`, `journeys`, `border`, `wintermarkt`, `market-visitors` (the Christmas market on its market square and its visitors, see [The market square and the Wintermarkt](market.md)) and `terminal` (a layout of its own, see below); [Bf Neustadt](../web/layouts/ebl-neustadt.json) has `infrastructure`, `plan` (Operations), `operations` (Breakdown), `journeys` and `terminal`. Next to a layout's own modules the app offers its modules **Build** (on until switched off) and **Disruptions** for every layout; they are not part of the file.

```json
"layers": [
  {
    "id": "infrastructure", "name": "Infrastructure", "description": "…", "enabled": false,
    "objects": [
      {"id": "track-g1", "built": 1994, "name": "Track 1 (G1)"},
      {"id": "signal-n1", "type": "signal", "position": [775, 150], "…": "…"}
    ],
    "simulations": [{"type": "infrastructure", "…": "…"}],
    "scenarios": [{"id": "infra-faults", "…": "…"}]
  },
  {
    "id": "journeys", "name": "Journeys", "description": "…", "enabled": false,
    "simulations": [
      {"type": "passengers", "patch": true, "others": false},
      {"type": "town", "patch": true, "enabled": false},
      {"type": "journeys", "…": "…"}
    ]
  },
  {"id": "terminal", "name": "Container terminal", "description": "…", "layout": "container-terminal.json"}
]
```

| Field | Default | Meaning |
| --- | --- | --- |
| `id`, `name`, `description` | | the id (unique among the layers), shown in the app; the description is the text of the module's box |
| `enabled` | `false` | on when the layout is opened (unless the browser remembers another choice) |
| `objects` | `[]` | objects the layer adds. An entry whose `id` is already there (in the base or an earlier layer) is a **patch**: its fields are merged into that object, e.g. the year a track was built |
| `simulations` | `[]` | added to those of the base. An entry with `"patch": true` is a **patch** of the simulation of its `type` that is already there (in the base or an earlier layer): its settings are merged into it, e.g. `{"type": "town", "patch": true, "enabled": false}` switches the town off while the layer is on. A patch of a simulation that is not there does nothing. |
| `scenarios`, `plugins` | `[]` | added to those of the base; a scenario with an id that is already there replaces it while the layer is on (the one it replaced stays in the file: switched off, it is back) |
| `exclusive` | `false` | the layer is not combined with others: switching it on switches the others off, and switching on another one switches it off (the app marks its box "alone") |
| `since` | none | the date the layer came into the layout (`YYYY-MM-DD`). The app keeps a choice of modules per layout in the browser and, since 16 November 2026, the layers the layout had then: a layer on by default that comes later is added to a saved choice once. A choice saved before that gains, once, only the layers on by default that have `since` (Bf Neustadt's Wintermarkt and Market visitors); what was switched off by hand stays off. A choice of an exclusive module alone gains them when that module is left. An example that needs a module (the Hump yard) switches it on with the choice kept, so it brings back nothing that was switched off; when the choice kept is an exclusive module alone, the example leaves it for the layout's own modules |
| `layout` | | a **layout of its own** (a path relative to this file): the module opens that layout instead of adding to this one. It is always exclusive, and has no objects, simulations, scenarios or plugins of its own. In that layout, Examples → Sandbox shows the modules of this one, so that clicking any of them comes back. |

The layers that are on are added in their order. Edits in the app go back where they came from: an object to its layer, a field a layer patched to that layer's patch (of an object or a simulation), a new object to the layer chosen in **Build → Layout → New objects go to** (by default the base). Object ids are unique across all layers, also those that are off. `node tools/ops-compare.mjs` takes `--layers id,id` (by default it switches on the layers with rail operations).

## `markers`

| Field | Default | Meaning |
| --- | --- | --- |
| `dictionary` | `"ARUCO"` | marker type: `ARUCO` (ArUco Original), `ARUCO_4X4_1000`, `ARUCO_5X5_1000`, `ARUCO_6X6_1000`, `ARUCO_7X7_1000`, `ARUCO_MIP_36h12`, `APRILTAG_36h11`, or `auto` |
| `size_mm` | `30` | edge of the black square |
| `sizes_mm` | `{}` | sizes of individual markers, e.g. `{"7": 60}` |
| `codes` | `50` | number of codes used: marker IDs `0 … codes-1`. Set it to the number of stickers you printed (IDs 0 … N−1, see [choosing a dictionary and the IDs](lab-setup.md#choosing-a-dictionary-and-the-ids)). Fewer codes mean more correctable bit errors. With a locked map the app reads only the codes up to the highest ID in `poses` and `moving`. |
| `origin` | `null` | marker that defines the layout frame while surveying; usually `0` (`null`: the lowest ID among the first markers seen) |
| `rolling` | | tags on model wagons, a marker family of their own, see [below](#markersrolling) |
| `locked` | `false` | the marker map is complete (**Keep positions** in the app, or `arail-survey`): live tracking surveys nothing, markers that are not in `poses` are ignored, and misread or moved markers are dropped from the pose as outliers |
| `moving` | `[]` | IDs of markers of the layout's type on vehicles, e.g. `[40, 41]` (the older way; model wagons of the container terminal carry tags of their own, see `rolling`): never part of the map and never used for the pose, locked or not (a pose for such an ID is ignored). They must be below `codes`, must not be the origin, and objects cannot be placed relative to them. The tracker reports where they are seen (`tracker.state.moving`, see [Extending](extending.md#tracking-moving-markers)). |
| `poses` | `{}` | known marker positions: `"id": [x_mm, y_mm, rotation_deg]`. Poses in the file are kept fixed; unknown markers are surveyed (unless the map is locked). |

### `markers.rolling`

Rolling-stock markers: the tags on the deck cards of model wagons for the [container terminal](container-terminal.md#markers-on-rolling-stock). They are a marker family of their own, with IDs of their own: never part of the marker map, never used for the pose, and not affected by `codes`, `locked` or `moving`. Tag ID = (wagon number − 1) × `stride` + spot, with spot 0 at the wagon's A end.

```json
"rolling": { "dictionary": "APRILTAG_36h11", "codes": 64, "size_mm": 20, "height_mm": 15, "stride": 4, "max_bit_errors": 3 }
```

| Field | Default | Meaning |
| --- | --- | --- |
| `dictionary` | `"APRILTAG_36h11"` | marker type of the tags; it must differ from `markers.dictionary` (AprilTag 36h11 is the only type never misread as ArUco Original). The marker sheet page prints deck cards only in AprilTag 36h11, so with AprilTag 36h11 layout markers use another layout marker type (e.g. ArUco Original) |
| `codes` | `64` | tag IDs `0 … codes − 1` (1–1000, and at most the IDs of the family: 587 for AprilTag 36h11, 250 for ArUco MIP 36h12; more are reported and count as all of them) |
| `size_mm` | `20` | edge of the black square (5–100; at most 23 mm fit on an H0 deck card) |
| `height_mm` | `15` | height of the tags above the layout plane, measured in the lab (0–200); the terminal's `rolling_stock[].height_mm` overrides it per wagon |
| `stride` | `4` | IDs per wagon (1–8); at least the container spots of every wagon type used (3 for an Sgns, 4 for an Sggrss), so that every spot has a tag; the terminal's validation reports fewer |
| `max_bit_errors` | `3` | most bit errors corrected in a tag (0–6) |

Invalid values fall back to the defaults and are reported. With rolling-stock markers, set `markers.dictionary` to the layout's marker type, not `auto`.

## `services`

The built-in timetable of the platforms and bus terminals (used when no control system is connected):

| Field | Default | Meaning |
| --- | --- | --- |
| `rail_headway_s` | `70` | average time between trains at a platform track (±10 %) |
| `rail_dwell_s` | `24` | how long a train stands at the platform |
| `bus_headway_s` | `90` | average time between buses at a bus bay of a terminal |
| `bus_dwell_s` | `20` | how long a bus stands at a bay; also the dwell time of line buses at bus stops (at least 8 s) |
| `approach_s` | `6` | duration of the arrival and departure animations |
| `auto_interval` | `true` | platforms, bays and bus and tram lines without a `headway_s` of their own run as often as the town simulation says its people need (a regular 5–60 clock minutes, see [Day and night](day-and-night.md#what-the-town-needs-trains-buses-trams-and-other-passengers)); the headways above (lines 240 s, trams 300 s) apply without a town, or when this is `false` |

The defaults without a town are short so that something happens in a demo; Settings → Simulation sets the speed (simulated time per real time). With `clock.profiles` these intervals are the off-peak values: trains and buses run more often in the rush hours and not at all between 01:00 and 04:30. Bus and tram lines have their own interval (`headway_s` of the `bus-line` or `tram-line`; empty: what the town needs, unless `auto_interval` is `false`).

## `clock`

The fast clock (see [Day and night](day-and-night.md)):

| Field | Default | Meaning |
| --- | --- | --- |
| `start` | `"07:00"` | time of day when the layout is opened (`"HH:MM"`) |
| `factor` | `12` | clock seconds per simulated second (1 = real time; 12 = one clock hour in five simulated minutes) |
| `profiles` | `true` | timetables, bus lines, road traffic and random passengers follow the time of day |
| `date` | none | the date the layout starts with (`"YYYY-MM-DD"`, or `"MM-DD"` in 2026): the sun rises and sets as on that day, the trees follow the season, the clock knows the weekday; without it every day is the same day (sun 06:00 to 20:30) |
| `latitude` | `51.05` | °N, for sunrise and sunset by the date (Dresden) |

The app writes the start time and the start date, not those shown when the layout is exported.

## `weather`

The weather of the world, off by default (see [Seasons and weather](weather.md#in-a-layout-file) for the keys): a preset's name (`"weather": "snow"`) or `{"mode": "off" | "typical" | "fixed", "preset": …, "state": {…}, "course": [["HH:MM", {…}], …], "seed": 1}`. `typical` is the typical weather of the clock's date.

## `experience`

What the layout's town has learned about its modes of transport, worked out ahead by `node tools/mobility-learn.mjs <layout> --write` (see [Day and night](day-and-night.md#working-it-out-ahead)): `{"days": 14, "for": "…", "modes": {"car": {"weekday": [24 ratios], "weekend": [24 ratios]}, "walk": …, "bike": …, "transit": …}}`. A ratio is the time trips of the mode took to the time planned, for the hour of the day they began in (1: as planned); `for` is a key of the streets, lines and simulations it was learned for. Without it the town starts knowing nothing and learns in the app. It is not written by hand, and the app does not save what it learns on top.

## `grid`

The flyover (Settings → View → Flyover, key F) shows a grid on the layout plane; placed points, the corners of table modules and dragged objects snap to it (hold Alt/Option to place freely). Over the camera image the grid (and snapping) is only on when "Grid in camera view" is ticked.

| Field | Default | Meaning |
| --- | --- | --- |
| `size_mm` | `50` | spacing of the grid lines (above 0, at most 10000); every tenth line is drawn stronger |
| `snap` | `true` | snap to the grid while it is shown |

## `view.ortho`

```json
"view": { "image": "../media/ebl-lab.jpg", "ortho": { "image": "../media/ebl-lab-ortho.jpg", "bounds_mm": [-300, -320.2, 1870.2, 700] } }
```

An orthophoto of the table (from `arail-survey --ortho`, see [the lab session](lab-session.md); `arail-mosaic` joins the orthophotos of several surveyed parts into one, as for Bf Neustadt): `image` is relative to the layout file, `bounds_mm` = `[xmin, ymin, xmax, ymax]` in the layout frame (xmin < xmax, ymin < ymax). Row 0 of the image is at `ymax`, column 0 at `xmin`; the centre of pixel (u, v) of a W × H image is at x = xmin + (u + 0.5)/W · (xmax − xmin), y = ymax − (v + 0.5)/H · (ymax − ymin). The flyover draws it in perspective on the table; its uncovered (light grey) border is left out. Where it covers platforms and tracks, their virtual surfaces are left out too (the photo shows the real ones). Table modules of the kind `extension` lie above the photo, real tables (`physical`) below it.

## `view.extend_below`

```json
"view": { "image": "../media/ebl-container-train.jpg", "extend_below": 0.5 }
```

The picture goes on below the photo or video by this share of its height (above 0, at most 2; not
for the live camera): room for the virtual parts of a layout in front of the table, such as the
harbour on a module of the hybrid container train example. The camera stays the photo's, so
everything lines up; below the photo only virtual things are drawn, on the grey of the lab floor.

## Positions

A **point** is one of

- `[x, y]`: layout coordinates in mm, or
- `{"marker": 4, "offset": [dx, dy]}`: relative to a marker, offset in the marker's own frame (mm). The object then follows the marker if its position is re-surveyed.

A **segment** (platforms) is `"between": [idA, idB]` (the two marker centres) or `"from": point, "to": point`.

**Polygons and polylines** (`points`) are lists of points. **Rectangles** (table modules) are a `position` (the centre) with `width_mm`, `depth_mm` and `rotation_deg`. **Stops** (bus and tram lines) are `"stops": [objectId, ...]`, the ids of bus stops and bus terminals (tram stops for tram lines).

## Objects

Every object has a unique `id`, a `type` and, except labels, an optional `name`. The other fields depend on the type. Parameters left out take the defaults listed here; when it exports, the app leaves out parameters that are at their default and were set neither in the file nor in the editor.

| Type | Editor label (palette group) | Geometry |
| --- | --- | --- |
| [`platform`](#platform-rail-platform) | Rail platform (Transport) | segment |
| [`bus-terminal`](#bus-terminal) | Bus terminal (Transport) | `position` |
| [`road`](#road-street) | Street (Transport) | `points` (polyline) |
| [`underpass`](#underpass-pedestrian-underpass) | Pedestrian underpass (Transport) | `points` (polyline) |
| [`bus-stop`](#bus-stop) | Bus stop (Transport) | `position` |
| [`bus-line`](#bus-line) | Bus line (Transport) | `stops` |
| [`tram-stop`](#tram-stop) | Tram stop (Transport) | `position` |
| [`tram-line`](#tram-line) | Tram line (Transport) | `stops` |
| [`rail-line`](#rail-line) | Rail line (Transport) | `tracks` |
| [`traffic-sign`](#traffic-sign) | Traffic sign (Transport) | `position` |
| [`traffic-light`](#traffic-light-traffic-lights) | Traffic lights (Transport) | `position` |
| [`zebra-crossing`](#zebra-crossing) | Zebra crossing (Transport) | `position` |
| [`rail-crossing`](#rail-crossing-railway-crossing) | Railway crossing (Transport) | `position` |
| [`parking-lot`](#parking-lot) | Parking lot (Transport) | `position` |
| [`parking-garage`](#parking-garage) | Parking garage (Transport) | `position` |
| [`bike-stand`](#bike-stand-bike-stands) | Bike stands (Transport) | `position` |
| [`building`](#building) | Building (Buildings) | `position` |
| [`station-building`](#station-building) | Station building (Buildings) | `position` |
| [`plattenbau`, `altbau-block`, `house`, `house-estate`, `office`, `school`, `supermarket`, `factory`](#german-house-types) | Plattenbau, Altbau block, Single-family house, Single-family estate, Office building, School, Supermarket, Workshop / factory (Buildings) | `position`; the estate `points` (polygon) |
| [`tree`](#tree) | Tree (Scenery) | `position` |
| [`forest`](#forest) | Forest (Scenery) | `points` (polygon) |
| [`area`](#area) | Landscape area (Scenery) | `points` (polygon) |
| [`track`](#track) | Track (Infrastructure) | `points` (polyline) |
| [`system-change`](rail-systems.md#in-the-layout-file) | System change (Infrastructure) | `position` |
| [`label`](#label) | Label / sign (Infrastructure) | `position` |
| [`tabletop`](#tabletop-table-module) | Table module (Table) | rectangle |
| [`container-yard`](#container-yard-container-yard-block) | Container yard block (Terminal) | rectangle |
| [`gantry-crane`](#gantry-crane) | Gantry crane (Terminal) | rectangle |
| [`truck-lane`](#truck-lane) | Truck lane (Terminal) | `points` (polyline) |
| [`quay`](#quay-quay-and-fairway) | Quay and fairway (Terminal) | `points` (polyline) |
| [`reach-stacker`](#reach-stacker) | Reach stacker (Terminal) | `position` |
| [`hump-yard`](#hump-yard) | Hump yard (Hump yard) | `position` |
| [`depot`](#depot-depot-and-workshop) | Depot and workshop (Transport) | `position` |
| [`workshop-hall`](#workshop-hall-a-workshop-hall-seen-inside) | Workshop hall, inside (Transport) | `position` |
| [`signal`, `switch`, `balise`, `level-crossing`, `gsmr-mast`, `lift`, `passenger-display`, `interlocking`, `maintenance-base`, `crossing-plant`](infrastructure.md#objects) | Signal, Switch, Balise, Level crossing, GSM-R mast, Lift, Passenger display, Interlocking, Maintenance base, Level crossing plant (Infrastructure) | `position` |
| [`catenary`, `cable-route`](infrastructure.md#objects) | Overhead line, Cable route (Infrastructure) | `points` (polyline) |

### `platform`: rail platform

Geometry: `between: [a, b]` or `from`/`to`. Trains stop along the long edges; *left* and *right* are seen from the first towards the second end. The stop area has the id of the platform and one dock per side, `<id>:left` and `<id>:right`.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `number` | `""` | shown on the platform sign and the board |
| `width_mm` | `50` | measured width of the platform (5–400) |
| `offset_mm` | `0` | sideways shift from the line between the ends (positive = left) |
| `extend_mm` | `0` | length added at both ends (negative = shorter) |
| `sides` | `"both"` | where trains stop: `both`, `left`, `right`, `none` |
| `track_left`, `track_right` | `""` | names of the tracks in the control system |
| `lines` | `""` | line names for the timetable trains, comma-separated (`"RE 1, S 2"`) |
| `headway_s` | what the town needs (layout default without a town) | average time between trains |
| `canopy` | `false` | draw a canopy over the middle of the platform |
| `height_m` | `0.76` | height above the rails (0.2–1.2; EBO § 13: 0.38, 0.55, 0.76, the S-Bahn 0.96); where it differs from the floor of the trains (0.76 m) people step up or down, and a wheelchair needs help, see [Passenger mobility](day-and-night.md#passenger-mobility) |
| `assistance` | `false` | station staff help wheelchair users with a ramp or a lift, from 06:00 to 22:00 |

Over the camera image the platform surface is the real one; in the flyover the platform draws a concrete surface with edge stones and a safety line, unless the orthophoto shows it.

### `bus-terminal`

Geometry: `position` (centre). A waiting area with bays along a bus lane on its right side (seen in the direction of `rotation_deg`). The docks are `<id>:bay1`, `<id>:bay2`, … (signs A, B, …).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | direction of the bays (buses drive in this direction) |
| `bays` | `3` | number of bus bays (1–8) |
| `bay_length_m` | `16` | length of a bay |
| `width_m` | `4.5` | width of the waiting area |
| `lane_width_m` | `3.5` | width of the bus lane |
| `lines` | `""` | line names of the timetable buses, e.g. `"305, 328"` |
| `headway_s` | what the town needs (layout default without a town) | average time between timetable buses per bay |
| `shelter` | `true` | shelters at the bays |
| `kerb_m` | `0.18` | kerb height above the road (a raised bus kerb; a plain one 0.12): the step into the buses (a low-floor bus 0.32 m), bridged by their ramp for a wheelchair |

A bus line that has the terminal as a stop gets a bay of its own (the lines share the first bays in the order of their ids; their buses come over the streets to the bus lane); the other bays keep the timetable buses.

### `road`: street

A street (or footpath, pedestrian zone, or tram track of its own). Geometry: `points` (polyline). Streets whose ends meet, that end on another street or that cross are connected (the road network, see [Streets, trams, buses and road traffic](streets-and-buses.md)). An end that meets no other street leads out of the layout, unless the street is a dead end there. The cross-section lays the strips out from the centre line: tram tracks in the middle, the car lanes, bike lanes, parking, the curb, then sidewalks, bike paths or shared paths; see [Cross-sections](streets-and-buses.md#cross-sections) for the standard widths.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `kind` | `"street"` | `street` (50 km/h; the old value `road` means the same), `residential` (30 km/h), `main` (main road, 50 km/h, wider), `path` (footpath, no cars), `pedestrian` (pedestrian zone: paved from house to house, no cars; see [Pedestrian zones](streets-and-buses.md#pedestrian-zones)), `tram` (a tram track of its own, no street) |
| `profile` | by `sidewalk_m` | the cross-section: `plain` (no sidewalks), `sidewalks`, `advisory-lanes` (Schutzstreifen), `bike-lanes` (Radfahrstreifen), `bike-paths` (at sidewalk level), `shared-paths` (Zeichen 240); for footpaths `plain` (people only), `shared-paths`, `bike-paths` (bikes only). Old streets: `sidewalks`, or `plain` where `sidewalk_m` is 0 |
| `width_m` | by kind | the car lanes together (the path of a footpath, from house to house in a pedestrian zone, the track bed of a tram track): 7 street, 6 residential, 10 main road, 3 footpath, 12 pedestrian zone, 6.6 tram track. Bike lanes and paths, tram tracks and parking make the street wider |
| `lanes` | `1` | car lanes in each direction (1–3) |
| `sidewalk_m` | `2.5` | sidewalk width on each side, 0 = none (footpaths have none) |
| `bike_m` | by profile | width of the bike lanes or paths on each side: advisory lane 1.50, bike lane 1.85, bike path 2.00, shared path 2.50 (ERA 2010) |
| `bikes` | `false` | a pedestrian zone: bikes allowed (Radverkehr frei), at walking pace |
| `tram` | `"none"` | tram tracks in the street: `none`, `street` (in the car lanes; in a pedestrian zone in the paving), `lanes` (in lanes of their own in the middle, cars may cross), `median` (on a track bed of their own in the middle) |
| `tram_tracks` | `"double"` | `double` (two tracks), `single` (one track, both directions), `single-oneway` (one track, in the direction the street was drawn); also for `kind: "tram"` |
| `parking` | `"none"` | street parking: `none`, `parallel`, `angled` (45°), `perpendicular` |
| `parking_sides` | `"both"` | `both`, `right`, `left` (seen in the drawing direction) |
| `parking_tariff`, `parking_price_eur` | `"free"`, usual price | what street parking costs: `free`, `hourly` (1 €), `daily` (8 €), `weekly` (20 €), `yearly` (120 €, residents' permit: residents only) |
| `speed_kmh` | by kind | speed limit (in a pedestrian zone: of the trams, 20) |
| `dead_end` | `"none"` | a dead end (Sackgasse) at `end` (the last point), `start` (the first) or `both`: vehicles turn there, nobody comes in from beyond the layout; `none`: a free end leads out of the layout. Streets for cars only; see [Dead ends](streets-and-buses.md#dead-ends) |
| `turning`, `turning_m` | `"circle"`, `22` | the turning area of a dead end: `circle` (Wendekreis), `hammer` (Wendehammer) or `none`, and its size across (8–40 m) |
| `lamps` | `true` | street lamps every 30 m on each side, staggered (lit at night; footpaths: on one side); bikes are locked to them |
| `crossings` | `true` | zebra crossings next to junctions |

Widths below the guidelines' minimum are allowed; the street reports them as problems (see [Cross-sections](streets-and-buses.md#cross-sections)).

### `underpass`: pedestrian underpass

A footpath under the tracks (Personentunnel). Geometry: `points` (polyline); start and end it on streets (on their centre lines, like a street that ends on another). People walk through it like on a footpath, out of sight; it is no junction (no zebra crossings where it meets a street), and stop access points of the platforms above it are connected to it. Drawn are only its stairs: a glass stair housing at the ends that have one, and a stairwell on every platform it passes under.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `width_m` | `4` | width of the tunnel |
| `stairs` | `"both"` | stair housings `both`, at the `start`, at the `end`, or `none` (an end inside a building, e.g. a station hall) |
| `stairs_m` | `8` | where a housing opens, measured from the end of the line (room for the street there); it reaches 7 m further in |

### `bus-stop`

Geometry: `position`, projected onto the nearest street (or the street in `road`; not a footpath). A waiting area on the sidewalk where the buses of bus lines stop. Each side is a stop area with one dock: `<id>:right` (*Stop A*, an A on its sign) and `<id>:left` (*Stop B*); a stop on one side only has no letter. The bus lines serve the docks (`managed`: the timetable leaves them alone). A stop more than 15 m beyond the sidewalk of every street is outlined in red and reports the problem in the inspector.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `road` | nearest street | id of the street |
| `side` | `"right"` | `right`, `left` or `both`, seen in the street's drawing direction; buses on the right side drive in that direction, on the left side in the other one |
| `length_m` | `18` | length of the stop |
| `width_m` | `2.5` | width of the waiting area |
| `shelter` | `true` | a shelter |
| `kerb_m` | `0.18` | kerb height above the road (Kasseler Sonderbord; a plain kerb 0.12): the step into the buses (a low-floor bus 0.32 m), bridged by their ramp for a wheelchair |

### `bus-line`

Buses that run along the streets from stop to stop. Geometry: `stops`, the ids of bus stops (or bus terminals) in the order they are served, at least two.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `number` | `""` | line number on buses and signs (empty: the name, else the number in the id) |
| `color` | `"#0A777F"` | colour of the route and of the stripe on the buses (Türkis) |
| `headway_s` | empty | time between buses outside the rush hours (simulated seconds, 30–3600); more often in the rush hours, none at night. Empty: as often as the town needs, 240 without a town |
| `mode` | `"back-and-forth"` | `back-and-forth` (in order, then in reverse) or `loop` (round, back to the first stop; the signs say *Ring ↻* or *Ring ↺*) |
| `speed_kmh` | `40` | top speed |
| `show_route` | `true` | draw the route |

### `tram-stop`

Geometry: `position`, projected onto the tram tracks of the nearest street with tram tracks (or a tram track of its own; or of the street in `road`). Each side is a stop area with one dock: `<id>:right` (*Stop A*) and `<id>:left` (*Stop B*); a stop on one side only has no letter. The tram lines serve the docks. See [Trams](streets-and-buses.md#trams).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `road` | nearest street with tram tracks | id of the street |
| `kind` | `"cape"` | `road` (on the road, no platform; cars wait), `raised` (raised road, Zeitinsel; cars wait), `island` (between track and car lane; cars drive past), `cape` (curb extension, Haltestellenkap; cars wait behind the tram) |
| `side` | `"both"` | `right`, `left` or `both`, seen in the street's drawing direction; two tracks need both sides, one track one side |
| `length_m` | `40` | length of the stop (20–80; at least the tram, 30 m) |
| `width_m` | `2.5` | width of the platform (at least 2.0 m, BOStrab § 31) |
| `height_m` | by kind | platform height: 0 on the road, 0.25 otherwise (low-floor trams: about 0.30) |
| `tactile` | `true` | tactile paving (DIN 32984) |
| `lights` | `true` | traffic lights where people cross a lane with cars or bikes to the tram (`road`, `raised`) or to an island in a street: red for that traffic while a tram comes and stands there and while people cross; without them cars wait beside the tram while its doors are open |
| `shelter` | `true` | a shelter |

### `tram-line`

Trams that run along the tram tracks from stop to stop. Geometry: `stops`, the ids of tram stops in the order they are served, at least two. Trams never cross a railway at street level, and their tracks bend in arcs of at least 25 m. At the ends of the line they go round a turning loop where there is one (a `road` of `kind: "tram"` with `tram_tracks: "single-oneway"` that comes back to where it began), else they change ends at the end of the tracks (see [Trams](streets-and-buses.md#trams)).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `number` | `""` | line number on trams and signs |
| `color` | `"#00008C"` | colour of the route and of the trams |
| `headway_s` | empty | time between trams outside the rush hours (simulated seconds, 30–3600); more often in the rush hours, none at night. Empty: as often as the town needs, 300 without a town |
| `mode` | `"back-and-forth"` | `back-and-forth` or `loop` |
| `speed_kmh` | `50` | top speed |
| `length_m` | `30` | length of a tram (15–60) |
| `show_route` | `true` | draw the route (and the rails where it turns from one street into another) |

### `rail-line`

Trains that run along the tracks from platform to platform (see [Rail lines](rail-systems.md#rail-lines)). Geometry: `tracks`, the ids of the `track` objects in the order the trains run along them (in the editor: tap the tracks in order). Where two of them meet end to end (within 30 mm) the trains run on; where they do not, the trains run `hidden_km` out of view in between, e.g. where the line leaves the table and comes back. A train comes in at the start of the first track, stops at every platform on its tracks, turns at the last one, runs back and leaves where it came in. A platform whose `lines` name only this line (or only rail lines that all stop there) is its own: the timetable sends no trains there. At the others the timetable never sends a train of its own as a rail line that stops there. The dock's trains of a rail line have the source `rail-line`.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `number` | `"RB"` | the line on the trains and boards, e.g. `"RB 30"`; its letters choose the train (RE, RB, S) unless the layout's `consists` name one for the line |
| `destination`, `origin` | `""` | where the trains go on the way out and back (shown after the line, *RB 30 → Neustadt*); empty: the platform where they turn, the first platform |
| `color` | `"#0A777F"` | colour of the route |
| `headway_s` | `600` | time between trains outside the rush hours (simulated seconds, 60–7200); more often in the rush hours, none at night |
| `speed_kmh` | `120` | top speed |
| `hidden_km` | `2` | kilometres of line out of view between two tracks that do not meet |
| `show_route` | `false` | draw the route over the tracks |

### `traffic-sign`

Geometry: `position`, beside a street: it applies to the traffic on its side (on the right side for the drawing direction, on the left side against it). See [Signs, lights and zebra crossings](streets-and-buses.md#signs-lights-and-zebra-crossings).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `sign` | `"stop"` | `stop` (206), `give-way` (205), `priority` (306), `one-way` (220), `turn` (mandatory direction, 209–214), `lane-arrows` (297), `no-stopping` (283), `restricted-stopping` (286), `bikes-allowed` and `scooters-allowed` (239 with *Radverkehr frei* or *E-Scooter frei*), `bike-path` (237), `shared-path` (240), `separate-paths` (241), `parking` (314) |
| `road` | nearest street | id of the street |
| `turn` | `"right"` | for `turn`: `right`, `left`, `straight`, `straight-right`, `straight-left`, `left-right` |
| `arrows` | `"left \| straight right"` | for `lane-arrows`: the arrows of each lane from the left, lanes separated by `\|` |
| `zone_m` | to the next junction | for no stopping: the length of the zone from the sign on |

### `traffic-light`: traffic lights

Geometry: `position`, on a junction of three or more streets.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `cycle_s` | `60` | the cycle (simulated seconds, 20–180) |
| `split` | `50` | share of the cycle the main street has green (%, 20–80) |
| `main` | the first street at the junction | id of the main street |
| `offset_s` | `0` | shifts the cycle (a green wave) |

### `zebra-crossing`

Geometry: `position`, on a street (Fußgängerüberweg, Zeichen 293). Vehicles stop while people cross; no parking on it or 5 m before it.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `road` | nearest street | id of the street |
| `width_m` | `4` | along the street (3–8) |
| `signs` | `true` | the signs 350 on both sides |

### `rail-crossing`: railway crossing

Geometry: `position`, where a street crosses a track. See [Railway crossings](streets-and-buses.md#railway-crossings). The height of a bridge or an underpass comes from the levels of the table modules (`level_mm`): where they do not make it up, the street ramps. The parameters `terrain` and `lift` of earlier layouts are ignored.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `kind` | `"over"` | `over` (a bridge: the street over the track), `under` (an underpass), `crossbuck` (level crossing with a St Andrew's cross only), `lights`, `half-barriers`, `full-barriers` |
| `road`, `track` | the nearest | ids of the street and the track |
| `trains_per_hour` | `4` | for level crossings with lights or barriers: how often it closes when no train of the control system or the timetable passes |
| `closed_min` | `1.5` | how long it is closed then |

### `parking-lot`

Geometry: `position` (centre); the front, the way in, faces −y at `rotation_deg` 0 and should face the street. Rows of spaces with aisles (EAR 23). See [Parking](streets-and-buses.md#parking).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | |
| `width_m`, `depth_m` | `30`, `17` | size (8–200 m, 6–120 m) |
| `layout` | `"perpendicular"` | `perpendicular` (2.65 × 5.20 m), `angled` (45°), `parallel` |
| `owner` | — | id of a building: a supermarket's lot is free for its customers, a factory's for its employees, a house's for its residents |
| `access` | `"auto"` | who may park: `auto` (by its owner, else everybody), `public`, `residents` (with a permit), `customers`, `employees` (free for them) |
| `tariff`, `price_eur` | `"free"`, usual price | `free`, `hourly` (2 €), `daily` (15 €), `weekly` (25 €), `yearly` (120 €); € per hour, day, week or year |

### `parking-garage`

Geometry: `position` (centre). A multi-storey car park (Parkhaus) or an underground garage (Tiefgarage) under a building, of which only the ramp and the stairs are seen.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `kind` | `"multi-storey"` | `multi-storey` or `underground` |
| `rotation_deg`, `width_m`, `depth_m` | `0`, `32`, `32` | |
| `levels` | `4` | 1–12 |
| `spaces` | by its size | a space per 25 m² of each level (EAR 05) |
| `owner`, `access` | —, `"auto"` | as for a parking lot |
| `tariff`, `price_eur` | `"hourly"`, usual price | as for a parking lot |

### `bike-stand`: bike stands

Geometry: `position` (centre), on a sidewalk. Bike stands (Anlehnbügel), two bikes each.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | along the row |
| `stands` | `5` | 1–60, 1.2 m apart |

### `building`

Geometry: `position` (centre). A generic building; narrower than deep, its gable faces the street. Like all buildings it looks like a white architectural model (neutral greys from mid grey up to white; at night the windows light up, depending on the time of day and on how many people are inside), has a use for the town simulation and a capacity from its size.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | `0`: the front (with the entrance) faces −y |
| `width_m`, `depth_m` | `12`, `9` | footprint (3–120 m, 3–80 m) |
| `floors` | `2` | 1–30 |
| `floor_height_m` | `3` | 2.4–6 |
| `roof` | `"gable"` | `gable` or `flat` |
| `use` | `"residential"` | `residential`, `work`, `school`, `shop`, `other` |
| `shops` | `"none"` | shops on the ground floor of the front (not for `use: "shop"`): `none`, `some` (left of the door), `all`; their jobs and shoppers come on top of the building's use |
| `color`, `roof_color` | `#f2f2f2`, `#a6a6a6` | wall and roof colour (older layouts set their own) |
| `windows` | `true` | |

### `station-building`

A station building of today (Empfangsgebäude): a glass hall in the middle under a cantilevered roof slab, two lower wings with shops on the ground floor and fins in front of the windows upstairs, solar panels on the wing roofs, a canopy along the street front and a clock pylon beside the right wing. Geometry: `position` (centre) and `rotation_deg` (`0`: the street front with the entrance faces −y, the tracks are on the +y side). Use: shop (shops and offices: jobs and shoppers); the hall is lit at night from 05:00 to 01:00.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `length_m` | `66` | along the tracks, hall and both wings (24–160) |
| `depth_m` | `9` | 6–24; shallow enough for a strip between a street and the tracks |
| `hall_m` | `18` | width of the glass hall |
| `floors` | `2` | floors of the wings (1–4); the hall is at least 11 m high |
| `canopy` | `true` | canopy along the street front of the wings |
| `clock` | `true` | clock pylon |

### German house types

Geometry: `position` (centre) and `rotation_deg` (default `0`: the street front with the entrances faces −y); the estate has `points` (polygon) instead. Sizes are prototype metres. All are grey like the generic building. The variation of a building (wall greys, which windows are lit) comes from its id, so neighbours differ; `seed` picks another variant.

| Type | Parameters (defaults) | Use, notes |
| --- | --- | --- |
| `plattenbau` | `series` (`wbs70`: WBS 70 with 6 floors, `wbs70-11`: 11 floors, `qp61`: QP 61 with 8 floors, `p2`: P2 with 5 floors), `sections` (4: entrances of about 12 m each, 1–12; one section with many floors is a point tower), `floors` (empty: the series'; 2–25), `balconies` (true: loggias on the garden side), `shops` (`none`; `all`: on the ground floor beside the stairwells of every section, `some`: of every other one) | residential; GDR slab block |
| `altbau-block` | `width_m` (60), `depth_m` (50), `wing_depth_m` (13), `floors` (5, 3–6), `form` (`closed`, `u`: open at the back, `row`), `rear_wings` (false: side wings and rear buildings in the courtyard), `roof` (`mansard`, `pitched`), `shops` (`some`: in the corner houses and some others; `all`, `none`), `seed` (1) | residential with shops on the ground floor; Gründerzeit perimeter block of parcels; falls back to `row` when no courtyard fits |
| `house` | `style` (`gable`, `hip`: Stadtvilla, `bungalow`, `semi`: semi-detached), `width_m` (10; semi: both halves), `depth_m` (9), `floors` (1.5: a floor and an attic; 1–2 in steps of 0.5), `garage` (true), `chimney` (true) | residential; single-family house |
| `house-estate` | `plot_width_m` (16), `plot_depth_m` (28), `mix` (`mixed`, `gable`, `hip`, `bungalow`), `garages` (true), `density` (0.85: share of the plots built, 0.5–1), `street_m` (12: room for a street between each pair of rows, 0 = none), `seed` (1) | residential; rows of plots along the longest edge of the polygon, only plots completely inside, one entrance per house |
| `office` | `width_m` (30), `depth_m` (15), `floors` (4, 1–20), `shops` (`none`; `all`: on both sides of the hall, `some`: on its left) | work; ribbon windows |
| `school` | `floors` (3, 2–5), `gym` (true) | school; GDR "Typ Erfurt", 60 × 13 m with a stair tower and a gym hall |
| `supermarket` | `width_m` (45), `depth_m` (30), `parking` (true) | shop; glass front, parking lot in front, lit while open |
| `factory` | `width_m` (40), `depth_m` (25), `chimney` (true) | work; sawtooth roof |

### `tree`

Geometry: `position`. Parameters: `kind` (`deciduous`, `conifer`), `height_m` (12), `color` (crown colour; empty = default).

### `forest`

Geometry: `points` (polygon), filled with trees. Parameters: `kind` (`mixed`, `deciduous`, `conifer`), `height_m` (14), `spacing_m` (8, average distance between trees), `seed` (1, change it for another arrangement). At most about 400 trees are drawn.

### `area`

Geometry: `points` (polygon). A coloured area: `kind` (`grass`, `field`, `water`, `sand`, `parking`, `plaza`, `forest`), `opacity` (0.55).

### `track`

Geometry: `points` (polyline along the centre of a real track). Over the camera image it is drawn only when "Tracks" is switched on in Settings → View (the real track is in the image); the flyover draws the track itself (ballast, sleepers, rails) unless the orthophoto shows it. Used to place trains reported as "track + offset" by the control system.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `track_id` | `""` | name of the track in the control system |
| `offset_start_mm` | `0` | the offset the control system reports at the first point |
| `virtual` | `false` | not on the real layout (e.g. on a table module): drawn over the camera image too |
| `country` | `"DE"` | the country of the section: its usual systems fill those left empty |
| `power`, `pantograph_mm`, `train_control`, `etcs`, `signalling`, `radio`, `gauge_mm`, `route_class`, `loading_gauge` | `""` (as usual in the country) | the section's railway systems, see [Railway systems](rail-systems.md) |
| `im` | `""` | infrastructure manager (empty: the country's main one) |
| `max_speed_kmh` | not known | line speed |
| `min_brake_percentage` | not known | the brake percentage trains need here (Mindestbremshundertstel); the train card says whether a train meets it |
| `length_m` | its model length at the scale | the section's length in the prototype: larger where a short track stands for a longer section (shortened distances); the running dynamics and the track ahead of a train use it |
| `gradient_permille` | level | gradient in ‰, rising towards the last point (negative: falling) |
| `curve_radius_m` | straight | curve radius in the prototype (m) |
| `rail_condition` | `"dry"` | the rails: `dry`, `wet`, `leaves`, `ice` (the adhesion for starting and braking) |
| `braking_distance_m` | `"1000"` | the braking distance of the line (Vorsignalabstand): `1000`, `700` or `400` m |

See [Running dynamics](rail-systems.md#running-dynamics) for what the line data are used for.

With an [infrastructure simulation](infrastructure.md) a track is an asset (a track section of the station's line); `name` and `built` (year) are then used too.

### `label`

Geometry: `position`. Parameters: `text` (`"Station"`), `style` (`board`: station name board on posts, `floating`: text only), `height_m` (3).

### `tabletop`: table module

Geometry: a rectangle, `position` (centre). A base plate whose top lies at its level, with an edge 18 mm deep below it, or down to the lower module beside it. In the editor (Build → Table) drag from one corner to the opposite one, or tap both corners; in the flyover the corners snap to the grid. Duplicate puts the copy right beside the original.

Houses, streets and the rest are built on table modules: in a layout with table modules, an object that does not stand on them with its whole footprint (a tree with its trunk, a street or track with all its points) has the problem *Not on a table module*, and the editors do not place a new one there. Floating labels and railway crossings may be anywhere; a layout without table modules is the real table, wherever its objects are.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `kind` | `"extension"` | `extension`: a virtual table module beside the real table, drawn over the camera image too (it covers the floor there) and in the flyover; `physical`: the outline of a real table of the lab, only drawn in the flyover |
| `width_mm`, `depth_mm` | `1000`, `600` | size along its x and y axis (20–20000) |
| `rotation_deg` | `0` | |
| `surface` | `"grey"` | `grey` (light grey), `white`, `green` (model grass), `turquoise` (the lab's painted table) |
| `level_mm` | `0` | height of the top above the track level, the top of the real table (−500 … 500). What stands on the module stands there; streets climb from one level to another at most at 8 % (6 % with tram tracks and on footpaths), and between two raised modules they span what lies lower as a bridge: 80 mm let a street in H0 pass over the tracks (6.7 m above the rails). See [Heights](streets-and-buses.md#heights-table-modules-ramps-and-bridges) |
| `level_end_mm` | | the level at the module's far end (−500 … 500): the top slopes evenly along the module's width, from `level_mm` at one end (the left one before it is turned) to this one at the other. A ramp of the table: the ground there, and what stands or runs on it, follows the slope. Empty: the top is flat |
| `relief` | | the heights of a real table from a 3D survey: `{"cell_mm": 25, "cols": 606, "rows": 62, "unit_mm": 0.5, "heights": […]}`, the height of the top (in `unit_mm`, above the track level) at grid points `cell_mm` apart, row by row from the module's front left corner (before it is turned); `null` where there is no table (what stands there stands on no table module). The ground follows the heights evenly from grid point to grid point: tracks, trains and the rest are lifted by it, and in the flyover the table's photo lies on it. Where no photo shows the table (the layout has none, or **Photo of the table in the flyover** is switched off) the flyover draws the table itself: its top in the module's `surface` colour, on the same heights and with the same edges and sides, and the tracks on it on the bare board. `edges` (optional) are the table's edges as lines, in mm from the same corner: `{"p": [x, y, top, below, …]}` a deck's edge with the heights above (on the left of the line) and below at each point, `{"rim": true, "p": [x, y, top, …]}` the table's rim (the table on the left; a closed one round an opening, a gap between two boards); `"style": "arcades"` makes an edge's side arches instead of a plain board (both dark turquoise), `"style": "bridge"` leaves it open below the deck's board. The height then steps at the edge's line (beside it only the grid points on the same side count), and the flyover draws the photo up to the line and the edge's side below it. `under` (optional) is the deck UNDER a bridge of the table, where one deck lies over another with a track on each: `[{"col": 420, "row": 20, "cols": 40, "rows": 15, "heights": […]}]`, patches of the same grid (from grid point `col`, `row`) with the heights of the deck below, `null` where there is none. The ground there stays the top deck; a track that comes in at the lower deck's height runs on under the bridge on the deck below (a track has no jump in it), and so do its trains, which the flyover hides behind the bridge's deck while they are under it. Which deck a track runs on is told by where it comes from: a track that lies where there are two decks all along (it reaches out from under the bridge at neither end) is on the top deck, so a track for the deck below begins or ends beside the bridge. Written by a survey's tools, not by hand |

Without a `physical` table module and without an orthophoto, the flyover draws a light-grey default table around the markers and the objects (except those on table extensions), with a margin of 100 mm. With an orthophoto the photo shows the real table, and where it shows none (its uncovered grey) the flyover is blank.

### `container-yard`: container yard block

The infrastructure of the [container terminal](container-terminal.md): it needs a `terminal` simulation (below), which reads these objects. Geometry: a rectangle, `position` (centre). Container stacks in a grid: bays of 6.9 m along the rectangle's width, rows of 2.9 m across it, as many as fit (Block A of the example, 952 × 134 mm in H0, has 12 bays and 4 rows).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `width_mm` | `476` | length along the bays (50–5000) |
| `depth_mm` | `134` | depth across the rows (30–2000) |
| `rotation_deg` | `0` | |
| `tiers` | `3` | containers per stack at most (1–5) |

Making a block smaller removes the containers in the cells that disappear.

### `gantry-crane`

A rail-mounted gantry crane. Geometry: a rectangle, `position` (centre): the area between its rails, which run along the width. It reaches its outreach beyond each rail, but not the last 8 m at the ends of the runway. Like table modules, it is picked at its edges unless selected.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `width_mm` | `1150` | runway length, along the rails (100–5000) |
| `depth_mm` | `345` | span between the rails (100–1500) |
| `rotation_deg` | `0` | |
| `outreach_m` | `8` | how far it reaches beyond each rail (0–20) |
| `lift_m` | `15` | lifting height (8–25) |
| `speed` | `1` | speed factor of all its motions (0.25–5) |

### `truck-lane`

The lane of the trucks under the crane. Geometry: `points` (polyline in the driving direction; the first point is the entry). Trucks stop at evenly spaced positions (19 m apart) around its middle; they come and go on a passing lane beside it. Around the positions the lane should bend by at most 10° within a truck length (16.5 m), or trucks passing or turning in overlap there; the editor warns about sharper bends.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `positions` | `3` | truck positions (1–6) |
| `passing_side` | `"left"` | side of the passing lane, `left` or `right`, seen in the driving direction |

### `quay`: quay and fairway

Geometry: `points` (polyline along the middle of the fairway; the first point is where the barges come from). Barges berth with the bow at the last point, beside the quay wall. Picked at its edges unless selected.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `berth_m` | `60` | length of the quay wall before the last point (20–200) |
| `water_m` | `16` | width of the fairway (10–60) |
| `quay_side` | `"right"` | side of the quay wall, `left` or `right`, seen in the sailing direction |

### `reach-stacker`

Geometry: `position`, its parking place. It moves containers where no crane reaches: between wagons, trucks and yard blocks, not barges.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | |
| `tiers` | `3` | the highest tier it stacks to (1–4) |
| `speed` | `1` | speed factor (0.25–5) |

### `hump-yard`

Geometry: `position`, the crest of the hump; the cuts roll away from it in the direction of
`rotation_deg`, the train is pushed towards it from behind. A hump yard with a simulation of its
own: it humps one random train after the other, pushes its tracks up and pulls them out as trains
when they are full (a derailed cut is taken away after five minutes), and draws the yard (the formation, ballast and rails, the retarders, orange
while they brake), every wagon and the locomotive pushing. Its heights are drawn above its lowest
track end: put it on a table module low enough for its push track to meet the table. See
[Hump yard](hump-yard.md#on-the-table).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | where the cuts roll |
| `tracks` | `6` | classification tracks (2–16) |
| `track_m` | `120` | their length (m) |
| `push_m` | `100` | the push track before the crest (m): the train being pushed stands on it |
| `design` | `speed` | the tracks: `speed` (speed-holding units) or `target` (target braking alone) |
| `season` | `summer` | `summer` or `winter` (−10 °C) |
| `push_mps` | `1.2` | pushing speed (m/s) |
| `wagons` | `24` | wagons per train |
| `pull_below_m` | `40` | a track with less room than this at its entrance is pushed up, then pulled out |

### `depot`: depot and workshop

Geometry: `position` (centre). A maintenance depot (Betriebswerk): a glass workshop hall with its
tracks and inspection pits, stabling tracks behind it and the crew room at the front, whose door
(entrance 0) is where crews sign on. With [rail operations](operations.md) it shows the units in
the workshop and on the stabling tracks (a unit outlined in Orange is being worked on, one outlined in Rot has failed)
and a board with the state of the workshop; the operations name it in
`maintenance.workshop.object`. The [operations story](operations.md#the-operations-story) draws its
own units on the first workshop and stabling track and fills the board (its setting `depot`).

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | direction of the tracks |
| `length_m` | `64` | length of the hall and the tracks (30–250) |
| `bays` | `2` | workshop tracks in the hall (1–6); the operations work on as many as `maintenance.workshop.bays` |
| `stabling` | `3` | stabling tracks (0–10), two units each |

### `workshop-hall`: a workshop hall seen inside

Geometry: `position` (the middle of the hall). A depot's workshop hall of 68 m by 27 m without its
roof, its walls drawn from within (each only while the camera looks at its inner side): the
inspection pit with roof platforms on track 1, the lifting jacks along track 2, the underfloor
wheel lathe in track 3, a crane, shelves, the foreman's cabin; beside the hall three stabling
tracks, and beyond its doors the throat in which all six tracks run into one lead track (about
220 m by 55 m in all, the lead track towards +x). The hall is lit: nothing in it is darkened at
night. By itself it shows a quiet night (a unit over the pit, one on the lathe, one outside); a
game's night is shown in it by the game's board, see [The workshop hall](workshop.md). Its size is
fixed: the tracks' places are what the night is played on.

| Parameter | Default | Meaning |
| --- | --- | --- |
| `rotation_deg` | `0` | direction of the tracks (the throat towards +x) |

### Market square and Christmas market

See [The market square and the Wintermarkt](market.md). The goods keep their German names.

| Type | Geometry | Parameters (defaults) |
| --- | --- | --- |
| `market-square` | `points` (polygon) | `paving` (`cobbles`, `slabs`), `gate_m` (25: a side gets gates where a street or footpath passes this close) |
| `market-stall` | `position`, `rotation_deg` (the counter faces −y at 0°; its sign over it shows the goods) | `goods` (`gluehwein`; also `punsch`, `eierpunsch`, `kakao`, `baumstriezel`, `handbrot`, `printen`, `lebkuchen`, `stollen`, `marzipan-luebeck`, `marzipan`, `langos`, `flammlachs`, `maronen`, `pilze`, `strickwaren`, `lederwaren`, `holzkunst`, `kerzen`), `style` (`hut`, `locomotive`: 9 m long), `width_m` (4), `depth_m` (2.5), `tables` (empty: two for drinks and food, none for the others) |
| `market-gate` | `position`, `rotation_deg` (the arch along x) | `text` (`Wintermarkt`: on its board, both sides), `width_m` (5), `height_m` (5); no obstacle, people walk through it |
| `christmas-tree` | `position` | `height_m` (20), `lights` (true), `seed` (1) |
| `ferris-wheel` | `position`, `rotation_deg` (the wheel along x, people get in on −y) | `diameter_m` (24), `gondolas` (16, four places each), `rpm` (1), `board_s` (60), `ride_s` (180) |
| `carousel` | `position`, `rotation_deg` (its gate on −y) | `diameter_m` (10), `seats` (16 horses), `rpm` (4), `board_s` (45), `ride_s` (150) |
| `mini-train` | `position`, `rotation_deg` (its station on −y) | `length_m` (16), `width_m` (7), `cars` (3, four places each), `speed_kmh` (6), `board_s` (45), `ride_s` (150: whole laps, about as long) |

### Objects from plugins

Plugins add their own types (the example plugin [`windmill.js`](../web/plugins/windmill.js) adds `windmill`). If a layout contains a type that is not registered, the object is kept unchanged when the layout is saved, and the app reports the missing plugin.

## `simulations`

A list of `{"type": ..., <settings>}`. The built-in simulations also take `"enabled": false`, which switches them off and keeps their settings. Built in:

| Type | Settings (defaults) | |
| --- | --- | --- |
| `passengers` | `base_rate` (0.5 people per second per 25 m of platform at normal demand, without a town; with a town the other passengers follow its residents), `max_per_area` (140), `others` (true), `people` (the table of the people of the whole layout: per trait its share, walking speed, boarding, room and time at the car; only the cells a layout changes, e.g. `{"wheelchair": {"share": 0.02}}`), `standing_per_m2` (4), `onboard_share` (0.25; see [Passenger mobility](day-and-night.md#settings-of-the-people)) | random passengers at all stops, their moods, boarding and alighting door by door, the room in the vehicles; it also handles the people of the town and the travellers of the journeys at stops. `others: false`: only those use the stops, nobody else comes to wait or gets off the trains and buses |
| `town` | `people_per_100` (12 people shown per 100 residents), `max_people` (300), `walk_max_m` (150: shorter ways are walked, for longer ones people choose their mode), `stretch` (1: how many times as long the ways count in that choice, for a town smaller than a real one), `modes` (the tastes of the choice: a table, only the cells a layout changes, e.g. `{"car": {"constant": 0}}`), `together` (true: households and people going together), `bus_share` and `car_share` (0: nobody takes the bus or tram, or the car; 1: everybody who can; in between, 0.5 by default, people choose), `catchment_m` (1500: the local area whose places the residents fill first), `commuters_out` (0.15 of the workers work elsewhere anyway; those without a job in the town too), `commuters_in` (0.6 of the places left empty are taken by people from elsewhere, by train; values above 1, people per 100 jobs in older layouts, are read as hundredths), `shopping` (0.5 of the adults per day) | residents go to work, school and shopping and come home, on foot, by bike, by bus or tram, by car and by train, as they choose and learn, alone or with their household; each trip recorded from door to door; the people follow the buildings, and the town sets how often trains, buses and trams run, see [Day and night](day-and-night.md#the-town-simulation) |
| `traffic` | `cars_per_km` (20 cars per km of street at normal daytime traffic on streets that flow; fewer where the town has learned that drives take long), `destinations` (0.5 of the cars coming in drive to a building and park there), `parked` (0.7 of the residents' spaces taken at night) | cars with drivers and passengers on the streets, parking near where they go, see [Streets, trams, buses and road traffic](streets-and-buses.md#road-traffic) |
| `cycling` | `riders_per_km` (8 per km of street at normal daytime traffic), `scooters` (0.25 of them e-scooters), `rule_breakers` (0.15), `children` (0.08), `to_buildings` (0.4 lock their bike near a building for a while) | bikes and e-scooters on the streets, bike lanes and paths, see [Bikes and e-scooters](streets-and-buses.md#bikes-and-e-scooters) |
| `market` | `visitors` (240 people on the market at once at the busiest time), `open` (`10:00`), `close` (`22:00`; both `HH:MM`, the layout check reports anything else), `from` and `until` (`11-26` and `12-23`, `MM-DD`: the season; on a date outside it the stalls, the tree, the arches and the rides are not there and nobody comes; without a date every day is in it), `by_train` (0.3 come by train), `from_homes` (0.45 of the others come from the houses of the town, the rest from the ends of the streets), `children` (0.15), `seed` (1) | the visitors of the market squares: they queue at the stalls, stay at the standing tables, look at the tree, take rides and go home, some by train; see [The market square and the Wintermarkt](market.md#the-visitors) |
| `terminal` | `name`, `default_wagon` (`sgns60`), `rolling_stock`, `trains`, `barges`, `trucks`, `containers`, `fill`, `orders` | the container terminal: trains, trucks and barges, cranes and reach stackers moving containers, model wagons with deck cards, work orders; see [Container terminal](container-terminal.md#layout-file) for the keys. One per layout. |
| `operations` | `name`, `stations`, `lines` (default: from the platforms' `lines`), `fleet`, `maintenance`, `parties`, `ecm`, `contracts`, `crew`, `dispatch`, `costs`, `setups`, `stress` | rail operations: units with maintenance and failures, the four ECM functions, penalties between the parties, crews with duties and rosters; its trains run at the platforms of its stations (their tracks are in mode `plan`); see [Rail operations](operations.md#layout-file) for the keys. One per layout. |
| `ops-story` | `name`, `track`, `spare_track`, `depot`, `line`, `destination`, `departure`, `unit`, `spare`, `km`, `steps` | the operations story to click through (the app's example *A train breaks down* in Examples): a train breaks down at the platform, the spare unit comes from the depot, the passengers change trains, the broken unit goes to the workshop; see [Rail operations](operations.md#the-operations-story). |
| `ops-plan` | `name`, `start` (the clock when Run begins), `margin_min` (2: minutes a track stays taken after a train left), `lines` (`{"S 1": {to, away_min}}`: where a line goes, how long a unit and its driver are away), `units` (`{id, type}` or `{id, name, vehicles}`), `drivers` (`{id, name, from, to}`), `trains` (`{id, line, arr, dep, passengers, unit, driver, track}`) | the operations plan (the app's Infrastructure → Operations and Railway undertaking → Operations): units and drivers on the trains, the trains on the platform tracks, the checks, Run; see [Rail operations](operations.md#the-operations-plan). The plan as changed is saved with the layout. |
| `maintenance-story` | `name`, `signal`, `renewal`, `year`, `steps` | the maintenance story to click through (the app's example *A signal fails* in Examples): a signal fails and is exchanged, a track is renewed; see [Infrastructure](infrastructure.md#the-maintenance-story). |
| `infrastructure` | `name`, `placement`, `lines`, `stations`, `assets`, `types`, `budgets`, `funding`, `staff`, `costs`, `hoai`, `procurement`, `contractors`, `factory`, `upgrades`, `roles`, `scenarios`, … | infrastructure asset management: the layout's station in an invented district, assets with their condition, maintenance staff, projects through the HOAI phases; see [Infrastructure](infrastructure.md#layout-file) for the keys. One per layout. |
| `journeys-story` | `name`, `traveller`, `home`, `track`, `bus_terminal`, `bus_street`, `delay_min`, `steps` | the journeys story to click through (the app's example *A traveller's journey* in Examples): a traveller's train is late, her connection lost, she takes a bus; her journey in numbers and her rights as a passenger; see [Journeys](journeys.md#the-journeys-story). |
| `journeys` | `transfer_min` (3), `stations`, `lines` (default: from the platforms' `lines`, as in the rail operations), `start_weekday` (`mon`), `travellers` | travellers made one by one on the game page, each with a start, an aim and a chosen travel plan with transfers; without rail operations its trains run at the platforms of its stations (their tracks are in mode `plan`); see [Journeys](journeys.md#layout-file) for the keys. One per layout. |

The town needs residential buildings and works best with the passenger simulation (for the stops), streets and bus lines. Plugins can add more simulations, e.g. `{"type": "road-traffic", "cars_per_km": 30, "speed_kmh": 40}` from the example plugin [`road-traffic.js`](../web/plugins/road-traffic.js). Settings of a simulation whose plugin is missing are kept when the layout is saved.

## Validation

The app and `validateLayout()` report:

- an unknown `format` and a scale that is not a positive number;
- malformed marker poses, a `locked` that is not true or false, a `moving` that is not a list of marker IDs, moving markers at or above `codes`, a moving origin marker, poses given for moving markers, and a locked map without poses;
- objects without an id, duplicate ids, objects without a type, unknown types (missing plugin?) and objects placed relative to a moving marker;
- a malformed `grid` or `view.ortho`, a `clock.date` that is no date (`"02-29"` without its year is in 2026, which has none), a `weather` whose mode, preset, course or precipitation is none or that sets a course or the ground (`wet`, `snow_cm`) with mode `off`, and scenarios without an id or steps, or with a step's `set.time`, `set.date` or `set.weather` that is none (a step's `"02-29"` is taken: the year it runs in decides, see [Seasons and weather](weather.md#in-a-layout-file));
- in `markers.rolling`: a value that is not an object, an unknown marker type, the layout's own marker type, a type that is misread as ArUco Original (`ARUCO_4X4_1000`, `ARUCO_MIP_36h12` on an ArUco Original layout), numbers out of range, and `markers.dictionary: "auto"` together with rolling-stock markers;
- the settings of simulations that check them (`static validate`, see [Extending](extending.md#checking-the-settings)), prefixed with `simulations[i] (type): `. The terminal reports lists that are not lists, missing or duplicate visit ids, ids with `/` or like `W1`, tracks, quays, truck lanes and yards that do not exist, unknown wagon types and sizes, wrong check digits, containers that cannot stand where they are (e.g. `simulations[0] (terminal): containers[13] (ARLU 100007 1): Nothing to stand on`), work orders without a container, for one that is not in `containers` or has an order already, or with an unknown target (`orders[2] (TUDU 601001 1): unknown target "Container trian"`; a model wagon needs its `rolling_stock` entry or a container on it), fill shares outside 0–1, model wagons whose tag IDs exceed `markers.rolling.codes`, `rolling_stock` without `markers.rolling`, and a second terminal. The operations report stations, platforms, docks, parties, vehicle types and depots that do not exist, malformed times and day sets, contracts whose payer is their payee, and setups and stress events without an id or type (e.g. `simulations[3] (operations): lines[0] (RE 1): no station "altstadt"`). The infrastructure reports unknown lines, stations, asset types, objects and roles (e.g. `simulations[4] (infrastructure): asset q: unknown type "teleporter"`). The journeys report stations and platforms that do not exist, lines with unknown stations or malformed times, and travellers without an id, with a start or aim that is not a building or station, or without a plan (e.g. `simulations[3] (journeys): travellers[0] (Ada): to: no building "gone" on the layout`).
- in `layers`: a value that is not a list, layers without an id or with the same id, objects without an id, simulations without a type, an `exclusive` or `patch` that is not true or false, a `since` that is no date, a `layout` that is not a path, and a layout of its own with objects, simulations, scenarios or plugins.

The layout loads anyway, with unusable entries left out; the app logs the problems and shows the first one when a layout is imported. The tests check the example layouts, so a broken example layout fails CI.
