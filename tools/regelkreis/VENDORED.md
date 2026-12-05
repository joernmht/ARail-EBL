# regelkreis, vendored

This folder is a copy of **regelkreis**, a tool that extracts control loops from JavaScript code and draws them as a block diagram (see [README.md](README.md)). It is kept here so that ARail's tests and `npm run loops` work without access to another repository. Its only dependency, `acorn`, is a development dependency of ARail.

- ARail's configuration: [`tools/loops.config.json`](../loops.config.json)
- The page it writes: `web/loops/` (hidden: linked from no page, not indexed)
- Rebuild: `npm run loops`; check: `tests/js/loops.test.js` (part of `npm test`)
- The tool's own tests (`tools/regelkreis/test/`) run with `npm test` too, and compare its example (`examples/bus-stop/out/`, committed) with what its code gives

To update the copy, replace `src/`, `viewer/`, `bin/` and `docs/` with those of a newer regelkreis, run `npm run loops` and commit `web/loops/` with it. Changes to the tool itself belong in the regelkreis repository first.
