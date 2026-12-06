# Configuration

`regelkreis.config.json`. Paths (`root`, `out`) are taken from where the file is; globs and file names in it are relative to `root`.

| Key | Default | What it is |
|---|---|---|
| `title` | "Control loops" | the page's title |
| `description` | | a line under the title |
| `root` | "." | the repository's root: file names in the diagram are relative to it |
| `include` | `["**/*.js"]` | the files to read (globs: `*` within a folder, `**` across) |
| `exclude` | `[]` | files to leave out |
| `out` | "regelkreis" | where `index.html` and `model.json` go |
| `states` | `[]` | the names of the states (globs: `mood`, `patience-*`) |
| `ignore` | `[]` | what to leave out, as `file:name` (globs: `src/effects.js:bonus-*`) or `{ "state": "file:name", "why": "…" }`. `file:name` covers every write of that name in the file; `file:name@via` only those through that receiver (`src/a.js:mood@fx` is `fx.mood`, not `p.mood`). They are properties that are not states of the diagram, also those the audit finds updated like one. A name of `states` is left out through its receiver only: `file:name` for it is refused, because it would take the file's state with it; so is a glob like `src/a.js:*` once the file writes a state (to leave out a whole file, use `exclude`). An `ignore` that leaves out nothing fails the audit: one that matches no write, or only writes that are not updated like a state (a name that is only set by now) |
| `open` | `{}` | states acknowledged as open, `{ "file:name": "why" }`: in no loop and feeding none, on purpose (the audit fails on any other open state, and on an acknowledgement of a state that is not open) |
| `time` | `["dt"]` | the names of the time step: a write with one of them is a rate |
| `random` | `["rng", "random"]` | what a random generator is called |
| `randomMethods` | `["next", "chance", "uniform", "normal", "int", "pick", "poisson", "random", "gauss"]` | its methods |
| `clamp` | `{"clamp": [1, 2], "clamp01": [0, 1]}` | saturating functions: the argument index of the lower and the upper limit, or the limits themselves |
| `generic` | `["value"]` | property names that say nothing: the state is named by the getter it comes from |
| `getters` | `["get"]` | getters that name a state (`this.resources.get("goodwill")`) |
| `decide` | `["ask"]` | functions that ask a person to decide |
| `titles` | `{}` | titles of states, by their id (`"src/sim.js:mood": "Passenger mood"`) |
| `blocks` | `[]` | blocks the code does not show, declared: `{ "id", "kind", "label", "tf", "text" }` |
| `links` | `[]` | signals declared: `{ "from", "to", "label", "sign" }`; an end is a state id (its output, or its summing point as a target) or a declared block's id |
| `declaredTitle` | "Declared by hand" | the title of the group of declared blocks |
| `depth` | 2 | how deep the groups are open when the page opens |
| `repo`, `rev` | | where the code is on GitHub (`https://github.com/owner/name`, `main`): the details link to the line |
| `hidden` | false | `noindex, nofollow` for search engines |
| `footer` | | HTML at the bottom of the panel (written by the page's owner, like the theme) |
| `theme` | | colours: `{ "light": { "accent": "#0a777f", … }, "dark": { … } }`, the tokens of `viewer/viewer.css` without `--` |

The kinds of a declared block are those of the viewer:

- `fn`: a function;
- `P`: a gain;
- `I`, `Isat`, `Iz`: integrators;
- `relay`: a threshold;
- `human`: a person;
- `random`;
- `impulse`;
- `sum`;
- `terminal`: a signal's name.
