// The version of the site, so that nobody keeps working with an old one. The deploy
// (.github/workflows/pages.yml) writes the commit it publishes into version.json and into the page's
// <meta name="arail-version">; here, the page left as it was is "dev" and checks nothing. A page older
// than the site (a tab left open for days, or files the browser kept in its cache: GitHub Pages lets it
// keep them for ten minutes) says so, and Reload fetches the page's files anew, past the cache, before
// it loads the page again.
import { h } from "./ui.js";

/** How often an open page asks for the version of the site, and when it is shown again. */
const EVERY_MS = 10 * 60 * 1000;
/** How long the notice is in the page before its sentence is written into its live region (which is read out when it changes). */
const SAY_MS = 100;

/** The version the page was published with ("dev": not published, nothing is checked). */
export function pageVersion(doc = document) {
  return doc.querySelector('meta[name="arail-version"]')?.content || "dev";
}

/** Whether a page of this version is older than the site's: a published page, a version the site says, and another one. */
export function isOutdated(page, site) {
  return typeof page === "string" && page !== "" && page !== "dev" && typeof site === "string" && site !== "" && site !== page;
}

/** The version of the site (version.json, never from the cache), or null when it cannot be read. */
export async function siteVersion(url) {
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json?.version === "string" ? json.version : null;
  } catch {
    return null;
  }
}

/**
 * The page's own files (its address, scripts, modules and style sheets of this site) fetched anew past
 * the cache, so that the browser keeps the new ones for the reload.
 */
export async function refreshFiles() {
  const own = new Set([location.href.split("#")[0]]);
  for (const e of performance.getEntriesByType("resource")) {
    const url = new URL(e.name, location.href);
    if (url.origin === location.origin && /\.(m?js|css|html)$/.test(url.pathname)) own.add(url.href);
  }
  await Promise.all([...own].map((u) => fetch(u, { cache: "reload" }).catch(() => null)));
}

/**
 * The notice of a new version: Reload (after `beforeReload`, e.g. the layout's edits saved) or Later (`later`).
 * Its sentence is there twice: to be seen, and for screen readers in a live region that comes into the page
 * empty and is filled a moment later. They read out what changes in a live region, and often say nothing
 * about one that appears with its text.
 */
function showNotice(beforeReload, later) {
  const reload = h("button", {
    class: "btn small", type: "button",
    onclick: async () => {
      reload.disabled = true;
      try {
        beforeReload?.();
      } catch (err) {
        console.warn("Before the reload:", err);
      }
      await refreshFiles();
      location.reload();
    },
  }, "Reload");
  const text = h("span", { "aria-hidden": "true" }, "A new version of ARail is available.");
  const say = h("span", { class: "visually-hidden", role: "status" });
  const el = h("div", { class: "update-notice", id: "updateNotice" },
    text,
    say,
    reload,
    h("button", { class: "btn small", type: "button", onclick: () => { el.remove(); later?.(); } }, "Later"));
  document.body.append(el);
  setTimeout(() => (say.textContent = text.textContent), SAY_MS);
  return el;
}

/**
 * Ask the site for its version now, every ten minutes and when the page is shown again; a page older
 * than it shows the notice. After Later it is quiet for ten minutes, also when the page is shown again
 * (`check(true)` asks all the same), and asks again when they are over: the ten minutes count from Later.
 * Nothing on a page that was not published.
 * @param {{url?: string, every?: number, beforeReload?: () => void}} [opts]
 * @returns {{check: (now?: boolean) => Promise<boolean>, stop: () => void} | null}
 */
export function watchVersion({ url = new URL("../version.json", import.meta.url).href, every = EVERY_MS, beforeReload = null } = {}) {
  const page = pageVersion();
  if (page === "dev") return null;
  let quietUntil = 0, timer = null;
  const check = async (now = false) => {
    if (document.getElementById("updateNotice")) return true;
    if (now !== true && Date.now() < quietUntil) return false;
    const outdated = isOutdated(page, await siteVersion(url));
    if (outdated && !document.getElementById("updateNotice")) showNotice(beforeReload, later);
    return outdated;
  };
  // the regular question, counted from now
  const restart = () => {
    clearInterval(timer);
    timer = setInterval(() => check(), every);
  };
  // Later: quiet until the next regular question, which comes `every` from now and is no longer quiet
  const later = () => {
    quietUntil = Date.now() + every - 1000;
    restart();
  };
  const visible = () => document.visibilityState === "visible" && check();
  check(true);
  restart();
  document.addEventListener("visibilitychange", visible);
  return { check, stop: () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); } };
}
