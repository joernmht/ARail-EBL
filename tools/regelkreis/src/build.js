/**
 * The whole way from a configuration to the page: find the files, analyse them, make the diagram,
 * write `model.json` and a self-contained `index.html` (the viewer and the model inline: it opens from
 * the disk, from any web server, or as one attachment). `check` builds in memory and tells whether
 * the files on disk are what the code gives now.
 * @module regelkreis/build
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { diagram } from "./diagram.js";
import { audit } from "./audit.js";
import { analyse } from "./extract.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const VIEWER = join(HERE, "..", "viewer");

/** A glob (`*` within a folder, `**` across folders) as a regular expression on paths with `/`. */
export function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*";
      i += glob[i + 2] === "/" ? 2 : 1;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** The files under `root` that match one of `include` and none of `exclude`, sorted. */
export function findFiles(root, include, exclude = []) {
  const inc = include.map(globToRegExp), exc = exclude.map(globToRegExp);
  const out = [];
  const walkDir = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(dir, name);
      const rel = relative(root, p).split(sep).join("/");
      if (statSync(p).isDirectory()) walkDir(p);
      else if (inc.some((r) => r.test(rel)) && !exc.some((r) => r.test(rel))) out.push(rel);
    }
  };
  walkDir(root);
  return out;
}

/**
 * Reads a configuration file (JSON). Paths in it (`root`, `out`) are taken from where the file is.
 * @returns {object} the configuration, with `root` and `out` as absolute paths
 */
export function loadConfig(file) {
  const cfg = JSON.parse(readFileSync(file, "utf8"));
  const base = dirname(resolve(file));
  return { ...cfg, root: resolve(base, cfg.root ?? "."), out: resolve(base, cfg.out ?? "regelkreis") };
}

/**
 * Builds the model and the page from a configuration, in memory.
 * @param {object} cfg from `loadConfig`
 * @returns {{files: string[], analysis: object, model: object, json: string, html: string}}
 */
export function generate(cfg) {
  checkConfig(cfg);
  const files = findFiles(cfg.root, cfg.include || ["**/*.js"], cfg.exclude || []);
  if (!files.length) throw new Error(`No files match ${JSON.stringify(cfg.include)} under ${cfg.root}`);
  const sources = files.map((file) => ({ file, source: readFileSync(join(cfg.root, file), "utf8") }));
  const analysis = analyse(sources, cfg);
  const audited = audit(analysis, cfg);
  const model = { ...diagram(analysis, cfg, audited), open: cfg.depth ?? 2, description: cfg.description || null, files, diagnostics: analysis.diagnostics };
  const json = `${JSON.stringify(model, null, 1)}\n`;
  return { files, analysis, audit: audited, model, json, html: page(model, cfg) };
}

/**
 * Fails, with what to change, on a configuration of an earlier version: `open` was the depth the
 * groups start open to (now `depth`), and is the map of the states acknowledged as open.
 */
export function checkConfig(cfg) {
  if (typeof cfg.open === "number") throw new Error(`"open": ${cfg.open} is the depth of an earlier version: it is called "depth" now ("depth": ${cfg.open}). "open" acknowledges open states: { "file:name": "why" }.`);
  if (cfg.open != null && (typeof cfg.open !== "object" || Array.isArray(cfg.open))) throw new Error(`"open" must be a map of the states acknowledged as open: { "file:name": "why" }`);
  if (cfg.depth != null && !Number.isInteger(cfg.depth)) throw new Error(`"depth" must be a whole number: how deep the groups start open`);
}

/** The page: the template with the viewer's style, its script and the model inline. */
export function page(model, cfg = {}) {
  const tpl = readFileSync(join(VIEWER, "template.html"), "utf8");
  const css = readFileSync(join(VIEWER, "viewer.css"), "utf8");
  const layout = readFileSync(join(VIEWER, "layout.js"), "utf8").replace(/^export /gm, "");
  const viewer = readFileSync(join(VIEWER, "viewer.js"), "utf8").replace(/^import .*$/m, "").replace(/^export /gm, "");
  const theme = cfg.theme ? `<style>:root{${Object.entries(cfg.theme.light || {}).map(([k, v]) => `--${k}:${v};`).join("")}}`
    + `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){${Object.entries(cfg.theme.dark || {}).map(([k, v]) => `--${k}:${v};`).join("")}}}</style>` : "";
  // the viewer's own code: only the end of its element is to be kept out of it
  const safe = (s) => s.replace(/<\/(script|style)/gi, "<\\/$1");
  // the model holds text printed from the analysed code (labels, conditions): no "<" of it reaches the HTML parser,
  // which a "<!--<script" would otherwise send into a state the inline script does not come out of
  const data = (o) => JSON.stringify(o).replace(/</g, "\\u003c");
  return tpl
    .replace("<!--ROBOTS-->", cfg.hidden ? '<meta name="robots" content="noindex, nofollow">' : "")
    .replace("<title>Control loops</title>", () => `<title>${escapeHtml(model.title)}</title>`)
    .replace("/*CSS*/", () => css)
    .replace("<!--THEME-->", () => theme)
    // (the footer is HTML from the configuration: the page's owner writes it, like the theme)
    .replace("<!--FOOTER-->", () => (cfg.footer ? `<footer class="page-footer">${cfg.footer}</footer>` : ""))
    .replace("/*MODEL*/null", () => data(model))
    .replace("/*JS*/", () => safe(`${layout}\n${viewer}`));
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** Writes model.json and index.html into `cfg.out`. */
export function build(cfg) {
  const g = generate(cfg);
  mkdirSync(cfg.out, { recursive: true });
  writeFileSync(join(cfg.out, "model.json"), g.json);
  writeFileSync(join(cfg.out, "index.html"), g.html);
  return g;
}

/**
 * Are the files on disk what the code gives now?
 * @returns {{ok: boolean, stale: string[]}} the files that differ (or are missing)
 */
export function check(cfg) {
  const g = generate(cfg);
  const stale = [];
  for (const [name, text] of [["model.json", g.json], ["index.html", g.html]]) {
    const p = join(cfg.out, name);
    if (!existsSync(p) || readFileSync(p, "utf8") !== text) stale.push(relative(process.cwd(), p) || p);
  }
  return { ok: !stale.length, stale, generated: g };
}
