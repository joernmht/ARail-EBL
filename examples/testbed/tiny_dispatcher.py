#!/usr/bin/env python3
"""A tiny dispatcher for ARail's route-setting slot: the smallest program that gets the trains through.

It speaks arail-slot/1 (docs/software.md): one line of JSON in, one line of JSON out.

    node tools/testbed.mjs --external "python3 examples/testbed/tiny_dispatcher.py" --seeds 1-20

Its rule: every released request in the order it was released; a train gets the next route towards
where it must get to as soon as that route is free. No timetable, no priorities, no look ahead: a
place to start from. It needs nothing but Python's standard library.
"""

import json
import sys


def decide(hello, obs, sent):
    """The commands for one observation: the next free route of every request, in their order."""
    routes = {r["id"]: r for r in hello["routes"]}
    kind = {b["id"]: b["kind"] for b in hello["blocks"]}
    at = {t["id"]: t for t in obs["trains"]}
    busy = set(obs["occupied"]) | set(obs["locked"]) | set(obs["closed"])
    taken = {r["from"] for r in obs["routes"] if not r.get("passed")}
    # the train that is next at each entry signal: the one in the block, else the one expected first
    head = {}
    for q in obs["requests"]:
        here = (at.get(q["train"]) or {}).get("at")
        if kind.get(q["from"]) != "line" or (here is not None and here != q["from"]):
            continue
        rank = (0 if here == q["from"] else 1, q["expected"], q["id"])
        if q["from"] not in head or rank < head[q["from"]][0]:
            head[q["from"]] = (rank, q["id"])
    commands = []
    for q in obs["requests"]:
        here = (at.get(q["train"]) or {}).get("at") or q["from"]
        if here in q["to"]:
            continue
        if here == q["from"] and kind.get(here) == "line" and head.get(here, (None, None))[1] != q["id"]:
            continue
        # towards where it must get to: straight there, else by the planned track
        want = q["to"] + ([q["via"]] if q.get("via") and here != q["via"] else [])
        for r in routes.values():
            if r["from"] != here or r["to"] not in want or r["from"] in taken:
                continue
            if any(s in busy for s in r["sections"]) or obs["t"] - sent.get(r["id"], -1e9) < 8:
                continue
            sent[r["id"]] = obs["t"]
            taken.add(r["from"])
            busy.update(r["sections"])
            commands.append({"set": r["id"], "request": q["id"]})
            break
    return commands


def main():
    hello, sent = None, {}
    for line in sys.stdin:
        msg = json.loads(line)
        if msg["type"] == "hello":
            hello, sent = msg, {}
            reply = {"ready": True, "name": "tiny dispatcher"}
        elif msg["type"] == "observe":
            reply = {"commands": decide(hello, msg, sent)}
        else:
            break
        # every line has a number: said back, the answer is known for that line's
        if "n" in msg:
            reply["n"] = msg["n"]
        sys.stdout.write(json.dumps(reply) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
