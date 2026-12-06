# regelkreis, vendored

This folder is a copy of **regelkreis**, a tool that extracts control loops from JavaScript code and draws them as a block diagram (see [README.md](README.md)). It is kept here so that ARail's tests and `npm run loops` work without access to another repository. Its only dependency, `acorn`, is a development dependency of ARail.

- ARail's configuration: [`tools/loops.config.json`](../loops.config.json)
- The page it writes: `web/loops/` (hidden: linked from no page, not indexed)
- Rebuild: `npm run loops`; check: `tests/js/loops.test.js` (part of `npm test`)
- The tool's own tests (`tools/regelkreis/test/`) run with `npm test` too, and compare its example (`examples/bus-stop/out/`, committed) with what its code gives

## Which regelkreis

The copy is regelkreis at commit `ab4622e7bc32d1f862029e7b9cf8b31446506ee9` (5 December 2026, "Audit: every state in a loop or feeding one, every mechanism known"), with the changes below. To see what differs, compare this folder (without `VENDORED.md`) with a checkout of that commit: `diff -r <regelkreis> tools/regelkreis`.

Changed here and not in regelkreis yet (take them there before the next update, or they are lost with it):

- `src/extract.js`: an `ignore` for a whole name (`file:name`) that is one of the `states` is refused, and the message names every receiver of that name in the file; an `ignore` counts as used only when what it leaves out is a write of a state or is updated like one.
- `src/audit.js`: the wording of the problem for an `ignore` that leaves out nothing.
- `src/build.js`: every `<` of the model is written as `\u003c` in the page; the title is put in by a function.
- `test/audit.test.js`, `test/build.test.js`: the tests of these.
- `README.md`, `docs/configuration.md`: what they say about `ignore`.
- `examples/bus-stop/out/index.html`: built again.

## Updating

To update the copy, replace `src/`, `viewer/`, `bin/`, `docs/`, `test/` and `examples/` (and `README.md`, `package.json`) with those of a newer regelkreis, run `npm run loops` and commit `web/loops/` with it. Write the new commit above and empty the list of what was changed here. Changes to the tool itself belong in the regelkreis repository first.
