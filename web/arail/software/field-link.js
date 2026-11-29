/**
 * The line from a station's field to a relay outside the page (issue #298).
 *
 * A page cannot open the ports a control program speaks on. A relay beside it can
 * (tools/fieldbus.mjs --relay): the field of the station (field.js) stays in the page, with the
 * game; what it says goes to the relay as JSON, and what a program commands comes back as a stream.
 * So a mission can be played with a program outside that is neither imported nor imitated: the
 * mission names the relay (`"options": {"field": {"url": "http://localhost:2561"}}`), and whoever
 * plays starts the relay and the program.
 *
 * The line is `arail-field/1` from the station's side: `POST /station/hello` (the plan),
 * `POST /station/events` (what the field said since), `GET /station/commands` (a stream of the
 * program's commands). A relay that is not there costs nothing but the program: the field hears
 * no command, and the game goes on.
 * @module arail/software/field-link
 */

/** How long after a line broke it is tried again (ms). */
export const RETRY_MS = 3000;

/** A station's field joined to a relay. */
export class FieldLink {
  /**
   * @param {import("./field.js").FieldStation} station
   * @param {string} url the relay ("http://localhost:2561")
   * @param {{fetch?: typeof fetch}} [options]
   */
  constructor(station, url, { fetch: f = globalThis.fetch } = {}) {
    this.station = station;
    this.url = String(url).replace(/\/+$/, "");
    this.fetch = f;
    /** "closed", "connecting", "connected" or "lost"; what the field said and the relay has not got yet; commands taken; sends that failed. */
    this.status = "closed";
    this.outbox = [];
    this.stats = { commands: 0, failed: 0 };
    this._abort = null;
    this._timer = null;
    this._sending = null;
    station.onEvent = (e) => this._say(e);
  }

  _post(path, body) {
    return this.fetch(`${this.url}${path}`, { method: "POST", body: JSON.stringify(body), signal: this._abort?.signal });
  }

  /** The field said something: it goes out with what else was said in this moment. */
  _say(e) {
    this.outbox.push(e);
    if (this.status !== "connected" || this._sending) return;
    this._sending = Promise.resolve().then(async () => {
      while (this.outbox.length && this.status === "connected") {
        const events = this.outbox.splice(0);
        try {
          await this._post("/station/events", { events });
        } catch {
          this.stats.failed++;
          break;
        }
      }
      this._sending = null;
    });
  }

  /** Join the relay: tell it the plan, and listen for commands until the line is closed. A relay that is not there is tried again. */
  async open() {
    if (this.status !== "closed") return;
    this._abort = new AbortController();
    await this._join();
  }

  async _join() {
    this.status = "connecting";
    try {
      await this._post("/station/hello", { plan: this.station.plan, state: this.station.state() });
      const res = await this.fetch(`${this.url}/station/commands`, { signal: this._abort.signal });
      if (!res.ok || !res.body) throw new Error(`the relay answered ${res.status}`);
      this.status = "connected";
      if (this.outbox.length) this._say(this.outbox.pop());
      this._listen(res.body.getReader());
    } catch {
      this._lost();
    }
  }

  async _listen(reader) {
    const text = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += text.decode(value, { stream: true });
        for (let i = buffer.indexOf("\n\n"); i >= 0; i = buffer.indexOf("\n\n")) {
          const data = buffer.slice(0, i).split("\n").find((l) => l.startsWith("data: "));
          buffer = buffer.slice(i + 2);
          if (!data) continue;
          try {
            this.station.command(JSON.parse(data.slice(6)));
            this.stats.commands++;
          } catch { /* a line that is no command */ }
        }
      }
    } catch { /* the line broke */ }
    this._lost();
  }

  _lost() {
    if (this.status === "closed") return;
    this.status = "lost";
    this._timer = setTimeout(() => this._join(), RETRY_MS);
    this._timer.unref?.();
  }

  /** Leave the relay. */
  close() {
    this.status = "closed";
    clearTimeout(this._timer);
    this._abort?.abort();
    this._abort = null;
  }
}
