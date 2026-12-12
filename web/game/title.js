// The title screen of the game page (game/): what the page opens with when it is called without a
// layout or a case (a bare game/, or game/?lang=de). The photos of the lab, full screen, drift and
// fade into each other, as a game's title does; beside them the main menu, never more than five
// choices (MAX_CHOICES), the rest in submenus: to go on with the game played last; Games (the big game's
// missions, German mode, the EBL tests, and free play, a submenu of its own with the game page's cases); Career (the
// logbook, the career planner, the role catalogue); the options (language, a moving background, full
// screen); and the way back to the project page. A link of the menu opens its page (coming back to the
// title in the same tab, the submenu it was opened from is open again); free play opens this page again
// with a layout and a case, which goes straight into the app's shell.
import { UI_LANGUAGES } from "../arail/index.js";
import { chooseLanguage, i18n, setLanguage, tr, translateDocument } from "../app/i18n.js";
import { $, h, mount } from "../app/ui.js";
import { PROGRESS_KEY, rankOf, readProgress, totalStars } from "./progress.js";

/** The photos behind the menu, in their order; the first one is in the page (index.html). */
export const SLIDES = [
  { src: "../assets/ebl-lab-ar.jpg", caption: "Bf Neustadt in the EBL lab, with its digital layer" },
  { src: "../media/ebl-container-train.jpg", caption: "A container train and the intercity in the lab" },
  { src: "../assets/town-day.jpg", caption: "The town around the layout, in the flyover" },
  { src: "../media/ebl-terminal.jpg", caption: "The container terminal and the line to Pirna" },
  { src: "../media/ebl-neustadt.jpg", caption: "Bf Neustadt, as the camera sees it" },
  { src: "../assets/town-night.jpg", caption: "The town at night" },
  { src: "places/night-platform-fly.jpg", caption: "Bf Neustadt at night, in the flyover" },
  { src: "places/terminal-fly.jpg", caption: "The crane, the train and the barge at the container terminal" },
  { src: "places/tram-fly.jpg", caption: "A tram in Bahnhofstraße" },
  { src: "places/night-crossing-fly.jpg", caption: "The level crossing at night" },
];

/** How long a photo stays (ms) before the next one fades in; the drift lasts a little longer. */
export const SLIDE_MS = 9000;

/** How long a photo may take to load before it is left out like one that failed (ms). */
export const STUCK_MS = 30000;

/** What the browser keeps: the game played last (Continue) and whether the background moves. */
const LAST = "arail.game.continue", MOTION = "arail.game.motion";

/**
 * What this tab keeps while it is open: the submenu a page of the menu was opened from, and its item, so that
 * coming back to the title opens that submenu again (a new visit opens the main menu, with Continue).
 */
const MENU = "arail.game.menu";

/** What the app's shell on this page remembers (App.key): its last layout and the case shown. */
const SHELL_LAYOUT = "arail.game.lastLayout", SHELL_CASE = "arail.game.case";

/**
 * The app's shell was played last (started by Free play, a link or an address): Continue goes back
 * to where it was left, its layout and case as the shell remembers them.
 */
export function rememberShell() {
  store.set(LAST, { shell: true });
}

/**
 * A link to this page with a layout or a case (?layout=…#case), with the address's language
 * (?lang=, e.g. for a projector) carried along; other links as they are.
 * @param {string} href
 * @param {{search: string}} [loc]
 */
export function withLang(href, loc = location) {
  const lang = new URLSearchParams(loc.search).get("lang");
  if (!lang || !href.startsWith("?")) return href;
  const [query, hash] = href.split("#");
  const q = new URLSearchParams(query);
  q.set("lang", lang);
  return `?${q}${hash != null ? `#${hash}` : ""}`;
}

/**
 * What the app's shell acts on in the address (app.js): with one of them, or a #case, the page opens
 * the shell instead of the title screen. The script in index.html decides with the same list
 * (tests/js/game-title.test.js checks it).
 */
export const SHELL_KEYS = ["layout", "layers", "example", "photo", "image", "camera", "scenario", "feed", "mock", "worker", "pure"];

/** The pages the main menu opens, which Continue may open again. */
export const PAGES = ["play/", "german/", "exam/", "career/", "roles/", "logbook/"];

/** Pages the menu opened once and Continue still opens for who played them last: the signaller's page. */
export const FORMER_PAGES = ["signaller/"];

/** The heading of each menu; a submenu's is also the label of the item that opens it. */
const HEADINGS = { main: "Main menu", play: "Games", free: "Free play", career: "Career", options: "Options" };

/** The menu each submenu goes back to (Back, Escape, the left arrow). */
const PARENT = { play: "main", free: "play", career: "main", options: "main" };

/** A menu offers at most this many choices (Back not counted); what does not fit goes into a submenu. */
export const MAX_CHOICES = 5;

/** A storage of the browser (`localStorage`, or `sessionStorage` for this tab), read and written as JSON; where it is unavailable, nothing is kept. */
const kept = (area) => ({
  get(key, fallback) {
    try {
      const v = JSON.parse(area().getItem(key));
      return v ?? fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      area().setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable: for this page only */
    }
  },
});
const store = kept(() => localStorage), tab = kept(() => sessionStorage);

/**
 * @typedef {{id?: string, label: string, sub?: string, href?: string, go?: string, back?: boolean, act?: () => void, pressed?: boolean, lang?: string, keep?: boolean}} MenuItem
 * href: a page to open; go: a menu to show (back: the one this submenu came from); act: an option
 * (pressed: whether it is on; lang: a language's name, in that language). keep: not remembered as the
 * game played last.
 */

/** The title screen: the photos, the menu and its submenus. */
export class TitleScreen {
  /**
   * Whether the page opens with the title screen: no case and nothing the app's shell acts on asked
   * for (SHELL_KEYS); other keys (?lang=, a link's tracking tags) leave it.
   * @param {{search: string, hash: string}} [loc]
   */
  static wanted(loc = location) {
    const keys = [...new URLSearchParams(loc.search).keys()];
    return !loc.hash.replace(/^#/, "") && !keys.some((k) => SHELL_KEYS.includes(k));
  }

  /**
   * @param {{freePlay: MenuItem[]}} options freePlay: the game page's cases, each with its layout
   */
  constructor({ freePlay }) {
    this.root = $("#title");
    this.freePlay = freePlay;
    /** The menu shown: "main", "play", "free", "career" or "options". */
    this.view = "main";
    this.slide = 0;
    /** The photo being loaded to be shown next, or null. */
    this.coming = null;
    /** How long a photo may take to load (STUCK_MS; shorter in tests). */
    this.stuckMs = STUCK_MS;
    /** The photos' elements by their index in SLIDES (made when first shown), null for one that failed to load. */
    this.imgs = [this.root.querySelector(".title-slide")];
    // its first photo is set by the page when it opens with the title (index.html); here in case it was not
    if (this.imgs[0] && !this.imgs[0].getAttribute("src")) this.imgs[0].src = SLIDES[0].src;
    if (this.imgs[0]) this.watch(this.imgs[0], 0);
    this.timer = null;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
    /** What the motion follows while the title is open (removed when it closes). */
    /** The item the cursor was on last (the focus), for Enter when the focus has left the menu. */
    this.cursor = null;
    /** Closed for the app's shell: late loads and failures of photos do nothing more. */
    this.closed = false;
    this.track = (e) => e.target.closest?.(".title-item") && (this.cursor = e.target.closest(".title-item"));
    this.hold = (e) => !e.target.closest("a, button") && e.preventDefault();
    this.follow = () => this.setMotion(this.motion);
    this.back = (e) => e.persisted && !this.closed && this.redraw();
    this.keys = (e) => this.onKey(e);
    // full screen left with Esc or F11 (the browser's): Options shows it
    this.fullscreen = () => this.view === "options" && this.redraw();
  }

  /** Show it: the menu, the photos moving (unless motion is off), the keys. */
  open() {
    setLanguage(chooseLanguage());
    this.translateStatic();
    document.documentElement.classList.add("titled");
    this.root.hidden = false;
    // the menu's keys work wherever the focus is while the title is open (a click on the photo leaves it on the page)
    document.addEventListener("keydown", this.keys);
    this.root.addEventListener("focusin", this.track);
    // a click on the photo keeps the cursor where it is (the focus stays in the menu)
    this.root.addEventListener("mousedown", this.hold);
    // back from a page opened from a submenu: that submenu again (a page this tab left the title for)
    const left = tab.get(MENU, null);
    if (Object.hasOwn(PARENT, left?.view)) this.view = left.view;
    this.render();
    this.setMotion(this.motion);
    // the first photo (in the page) gets the same time to load as the others
    const first = this.imgs[0];
    if (first && !(first.complete && first.naturalWidth)) {
      const stuck = setTimeout(() => this.imgs[0] === first && !first.naturalWidth && first.dispatchEvent(new Event("error")), this.stuckMs);
      first.addEventListener("load", () => clearTimeout(stuck), { once: true });
    }
    this.reduced.addEventListener?.("change", this.follow);
    document.addEventListener("visibilitychange", this.follow);
    // back from a page opened from the menu (the browser's back/forward cache keeps this page as it was): Continue anew
    addEventListener("pageshow", this.back);
    document.addEventListener("fullscreenchange", this.fullscreen);
    // the menu's first item takes the focus, as a game's menu has its cursor on it; back in a submenu, the item chosen there
    if (this.view !== "main" && typeof left?.label === "string") this.focusLabel(left.label);
    else this.focusFirst();
  }

  /** Leave it for the app's shell (the page was given a case without loading again). */
  close() {
    this.reduced.removeEventListener?.("change", this.follow);
    document.removeEventListener("visibilitychange", this.follow);
    document.removeEventListener("fullscreenchange", this.fullscreen);
    document.removeEventListener("keydown", this.keys);
    removeEventListener("pageshow", this.back);
    this.root.removeEventListener("focusin", this.track);
    this.root.removeEventListener("mousedown", this.hold);
    this.closed = true;
    clearInterval(this.timer);
    this.timer = null;
    this.root.hidden = true;
    document.documentElement.classList.remove("titled");
  }

  /** Whether the background moves: the choice of Options, else not when the system asks for less motion. */
  get motion() {
    return store.get(MOTION, !this.reduced.matches);
  }

  /** Let the background move (drift and fade from photo to photo) or keep it still. */
  setMotion(on) {
    this.root.classList.toggle("still", !on);
    clearInterval(this.timer);
    this.timer = null;
    if (on && !document.hidden && !this.root.hidden) this.timer = setInterval(() => this.next(), SLIDE_MS);
  }

  /** The next photo: loaded first, then it fades in and drifts. */
  next() {
    if (this.closed) return;
    // the next photo that has not failed to load (none left: the one shown stays)
    let i = this.slide;
    do i = (i + 1) % SLIDES.length;
    while (this.imgs[i] === null && i !== this.slide);
    if (i === this.slide) return;
    let img = this.imgs[i];
    if (!img) {
      img = this.imgs[i] = h("img", { class: "title-slide", alt: "", src: SLIDES[i].src, decoding: "async", "data-i": String(i) });
      this.watch(img, i);
      $(".title-slides", this.root).append(img);
    }
    if (img.dataset.waiting) return; // still loading since an earlier tick
    const show = () => {
      // a photo given up meanwhile (it failed, or took too long) is not shown when it arrives late
      if (this.closed || this.imgs[i] !== img) return;
      clearTimeout(stuck);
      delete img.dataset.waiting;
      if (this.coming === i) this.coming = null;
      for (const s of this.imgs) s?.classList.remove("on", "last");
      this.imgs[this.slide]?.classList.add("last");
      void img.offsetWidth; // the drift starts again from its beginning
      img.classList.add("on");
      this.slide = i;
      this.caption();
    };
    let stuck = null;
    if (img.complete && img.naturalWidth) show();
    else {
      img.dataset.waiting = "1";
      this.coming = i;
      img.addEventListener("load", show, { once: true });
      // a request that never ends (a stuck connection) counts as failed, also with the background still
      stuck = setTimeout(() => this.imgs[i] === img && img.dispatchEvent(new Event("error")), this.stuckMs);
    }
  }

  /**
   * A photo that cannot be loaded (missing, offline) is left out. When it is the one shown (the
   * first), the next one is shown at once, even with the background still; otherwise the next one is
   * tried while the photos move.
   */
  watch(img, i) {
    const failed = () => {
      if (this.closed) return;
      this.imgs[i] = null;
      img.remove();
      // the one shown, the one about to be shown, or while the photos move: try the next one
      const coming = i === this.coming;
      if (coming) this.coming = null;
      if (i === this.slide || coming || this.timer) this.next();
    };
    if (img.complete && img.getAttribute("src") && !img.naturalWidth) queueMicrotask(failed);
    else img.addEventListener("error", failed, { once: true });
  }

  /** The caption of the photo shown. */
  caption() {
    const el = $("#titleCaption");
    if (el) el.textContent = tr(SLIDES[this.slide].caption);
  }

  /* ------------------------------------------------------------------ the menu */

  /** The items of the menu shown. @returns {MenuItem[]} */
  items() {
    const back = { label: "Back", go: PARENT[this.view], back: true };
    if (this.view === "play") {
      return [
        { label: "Missions", sub: "A line of missions, played on the lab's table: take a seat, collect your stars", href: "play/" },
        { label: "German mode", sub: "More and more load on the same tracks, until nothing moves: how far do you get?", href: "german/" },
        { label: "EBL tests", sub: "Bahnsteigkarte and Führerschein: picture quizzes before your first exercise in the lab", href: "exam/" },
        { label: "Free play", sub: "Assets, operations and journeys on the lab's layout; the container terminal", go: "free" },
        back,
      ];
    }
    if (this.view === "free") return [...this.freePlay, back];
    if (this.view === "career") {
      return [
        { label: "Logbook", sub: this.rankLine() ?? "Your stars, your rank, the railway terms you met", href: "logbook/" },
        { label: "Career planner", sub: "A working life through the roles of the railway", href: "career/" },
        { label: "Roles", sub: "Every role of the railway, with its decisions and limits", href: "roles/" },
        back,
      ];
    }
    if (this.view === "options") {
      const lang = i18n.lang, motion = this.motion;
      return [
        ...Object.entries(UI_LANGUAGES).map(([code, name]) => ({ label: name, sub: "Language", pressed: lang === code, lang: code, act: () => this.setLanguage(code) })),
        { label: "Moving background", sub: motion ? "On" : "Off", pressed: motion, act: () => this.toggleMotion() },
        document.fullscreenEnabled ? { label: "Full screen", sub: document.fullscreenElement ? "On" : "Off", pressed: !!document.fullscreenElement, act: () => this.toggleFullscreen() } : null,
        back,
      ].filter(Boolean);
    }
    return [
      this.continued(),
      { label: "Games", sub: "Missions, German mode, the EBL tests, free play on the lab's layout", go: "play" },
      { label: "Career", sub: this.rankLine() ?? "Your logbook, the career planner, every role of the railway", go: "career" },
      { label: "Options", sub: "Language, moving background, full screen", go: "options" },
      { label: "Leave", sub: "To the project page", href: "../", keep: true },
    ].filter(Boolean);
  }

  /** What the player has reached, for the lines of Career and its Logbook (progress.js): the stars and the rank; null before the first mission. */
  rankLine() {
    const p = readProgress(store.get(PROGRESS_KEY, null)), n = totalStars(p);
    return Object.keys(p.missions).length ? `★ ${n} · ${tr(rankOf(n).title)}` : null;
  }

  /**
   * Continue: the page opened last from here, or, when the app's shell was played last, the shell
   * where it was left: its last layout and case (its modules are kept with the layout), else nothing.
   * @returns {MenuItem | null}
   */
  continued() {
    const last = store.get(LAST, null);
    // only the pages the menu opens (the browser's storage is shared by the whole site: nothing else becomes a link)
    if (PAGES.includes(last?.href) || FORMER_PAGES.includes(last?.href)) return { label: "Continue", sub: typeof last.label === "string" ? last.label : "", href: last.href, keep: true };
    // the shell played last; also a game kept from before the title screen (no record of what was played last)
    const layout = last?.shell || last == null ? store.get(SHELL_LAYOUT, null) : null;
    if (typeof layout !== "string" || !layout) return null;
    const id = store.get(SHELL_CASE, null);
    const known = this.freePlay.find((it) => it.id === id);
    const hash = typeof id === "string" && id ? id : "overview";
    return { label: "Continue", sub: known ? `Free play · ${known.label}` : "Free play", href: `?${new URLSearchParams({ layout })}#${hash}`, keep: true };
  }

  /** The heading of the menu shown. */
  heading() {
    return HEADINGS[this.view];
  }

  /** Draw the menu (again: after a submenu or another language). */
  render() {
    const menu = $("#titleMenu");
    const item = (it) => {
      const label = [
        h("span", { class: "title-label", translate: it.lang ? "no" : null, lang: it.lang || null }, it.label),
        it.sub ? h("span", { class: "title-sub" }, it.sub) : null,
      ];
      // one cursor, as in a game's menu: the mouse moves it too, when it moves (not when a menu is drawn under it)
      const hover = (e) => {
        if ((e.movementX || e.movementY) && document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true });
      };
      if (it.href) {
        // a middle click (a new tab) opens it too
        return h("a", { class: "title-item", href: withLang(it.href), onclick: () => this.remember(it, true), onauxclick: (e) => e.button === 1 && this.remember(it), onpointermove: hover }, label);
      }
      const go = !!it.go;
      return h("button", {
        class: `title-item${it.back ? " back" : go ? " more" : ""}`,
        type: "button",
        "aria-pressed": it.pressed == null ? null : String(it.pressed),
        onclick: () => (go ? this.go(it.go) : it.act()),
        onpointermove: hover,
      }, label);
    };
    mount(menu,
      h("h2", { class: "title-menu-head", id: "titleMenuHead" }, this.heading()),
      h("ul", { class: "title-list", "aria-labelledby": "titleMenuHead" }, this.items().map((it) => h("li", {}, item(it)))));
    menu.dataset.view = this.view;
    menu.setAttribute("aria-label", tr("Main menu"));
    this.caption();
  }

  /** Draw the menu again, the cursor kept on its item. */
  redraw() {
    const label = (el) => el?.querySelector(".title-label")?.textContent ?? null;
    const at = this.root.contains(document.activeElement) ? label(document.activeElement) : null;
    const cursor = label(this.cursor);
    this.render();
    const items = [...this.root.querySelectorAll(".title-item")];
    // the cursor stays on its item (drawn anew), also with the focus off the menu
    this.cursor = items.find((el) => label(el) === cursor) ?? null;
    if (at) items.find((el) => label(el) === at)?.focus({ preventScroll: true });
  }

  /** Open a submenu, with the focus on its first item, or go back to the menu it came from, with the focus on the item that led there. */
  go(view) {
    const from = this.view;
    this.view = view;
    this.render();
    if (PARENT[from] === view) this.focusLabel(HEADINGS[from]);
    else this.focusFirst();
  }

  /** Put the focus on the item of that (English) label, else on the first one. */
  focusLabel(label) {
    const items = [...this.root.querySelectorAll(".title-item")];
    (items.find((el) => el.querySelector(".title-label")?.textContent === tr(label)) || items[0])?.focus({ preventScroll: true });
  }

  firstItem() {
    return this.root.querySelector(".title-item");
  }

  focusFirst() {
    this.firstItem()?.focus({ preventScroll: true });
  }

  /**
   * The game opened from the menu, for Continue next time. Left for it in this tab (`left`; not a middle click), the tab keeps
   * the submenu it was opened from when it is a page of the menu (PAGES), to come back to; else (a case of Free play,
   * Continue, Leave) the main menu.
   * @param {MenuItem} it
   * @param {boolean} [left]
   */
  remember(it, left = false) {
    if (left) tab.set(MENU, this.view !== "main" && PAGES.includes(it.href) ? { view: this.view, label: it.label } : null);
    if (it.keep) return;
    // a case of Free play opens the app's shell, which remembers where it is left
    if (this.view === "free") rememberShell();
    else store.set(LAST, { href: it.href, label: it.label });
  }

  setLanguage(lang) {
    setLanguage(lang, { keep: true });
    this.translateStatic();
    this.render();
    this.focusLabel(UI_LANGUAGES[lang]);
  }

  /** The title screen's own markup (index.html) in the language shown; the menu is drawn in it. */
  translateStatic() {
    document.title = tr("ARail Game");
    translateDocument(["#title > .title-top", "#title .title-name", "#title > .title-foot"]);
  }

  toggleMotion() {
    const on = !this.motion;
    store.set(MOTION, on);
    this.setMotion(on);
    this.render();
    this.focusLabel("Moving background");
  }

  async toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      /* refused: nothing changes */
    }
    this.redraw();
  }

  /** The keys of a game's menu: the arrows move, Enter chooses (the item's own), Escape goes back one menu. */
  onKey(e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const items = [...this.root.querySelectorAll(".title-item")];
    const focused = items.indexOf(document.activeElement);
    // with the focus off the menu, the cursor is the item it was on last
    const at = focused >= 0 ? focused : items.indexOf(this.cursor);
    const move = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" }[e.key];
    if (move != null) {
      e.preventDefault();
      const i = move === "first" ? 0 : move === "last" ? items.length - 1 : at < 0 ? (move > 0 ? 0 : items.length - 1) : (at + move + items.length) % items.length;
      items[i]?.focus();
    } else if (e.key === "Enter" && focused < 0 && !document.activeElement?.closest?.("a, button, input, select, textarea, summary, [tabindex], [contenteditable]")) {
      // the focus on nothing that takes Enter itself (the page, the photo): the cursor's item, or the first one;
      // a link of the foot (Impressum, …) keeps its own Enter
      e.preventDefault();
      (this.cursor && this.root.contains(this.cursor) ? this.cursor : items[0])?.click();
    } else if (e.key === "Escape" && this.view !== "main") {
      e.preventDefault();
      this.go(PARENT[this.view]);
    } else if (e.key === "ArrowRight" && document.activeElement?.classList.contains("more")) {
      e.preventDefault();
      document.activeElement.click();
    } else if (e.key === "ArrowLeft" && this.view !== "main") {
      e.preventDefault();
      this.go(PARENT[this.view]);
    }
  }
}
