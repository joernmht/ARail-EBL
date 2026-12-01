/**
 * regelkreis: control loops from JavaScript code, as a block diagram. The API of the package:
 * `analyse` (code → states, updates, thresholds, links), `diagram` (analysis → block diagram),
 * `generate`, `build` and `check` (configuration → model.json and index.html).
 * @module regelkreis
 */
export { analyse, DEFAULTS } from "./extract.js";
export { diagram } from "./diagram.js";
export { build, check, findFiles, generate, globToRegExp, loadConfig, page } from "./build.js";
