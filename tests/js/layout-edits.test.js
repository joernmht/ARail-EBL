// Edits kept in a browser and the layout file updated since (core/layers.js mergeLayoutEdits): the
// file's updates come in where nothing was changed, what was changed is kept. A browser that kept
// Bf Neustadt edited before the Wintermarkt came gets the market all the same.
import assert from "node:assert/strict";
import test from "node:test";

import { createWorld, layoutHash, layoutStamp, mergeLayoutEdits, withLayers } from "../../web/arail/index.js";
import { readJSON } from "./helpers.js";

const tree = (id, position, extra = {}) => ({ id, type: "tree", position, ...extra });
const ids = (objects) => (objects || []).map((o) => o.id);

const FILE = {
  name: "Town",
  clock: { start: "07:30" },
  objects: [tree("a", [0, 0]), tree("b", [100, 0]), tree("c", [200, 0]), tree("d", [300, 0])],
  layers: [{ id: "park", name: "Park", enabled: true, objects: [tree("p1", [0, 500])] }],
};

test("a part left as it was takes the file's update; a part changed here is kept", () => {
  const edited = structuredClone(FILE);
  edited.objects[0].position = [5, 5]; // a moved here
  edited.objects.splice(1, 1); // b taken out here
  edited.objects.push(tree("mine", [900, 0])); // made here
  const file = structuredClone(FILE);
  file.objects[0].position = [7, 7]; // a moved in the file too: the change here wins
  file.objects[2].height_m = 20; // c changed in the file
  file.objects = file.objects.filter((o) => o.id !== "d"); // d taken out of the file
  file.objects.push(tree("e", [400, 0])); // e new in the file
  file.layers[0].objects.push(tree("p2", [0, 600]));
  file.layers.push({ id: "market", name: "Market", enabled: true, objects: [tree("m1", [0, 900])] });
  file.clock = { start: "16:00" };

  const { layout, updated } = mergeLayoutEdits(edited, file, layoutStamp(FILE));
  const at = (id) => layout.objects.find((o) => o.id === id);
  assert.deepEqual(at("a").position, [5, 5]);
  assert.equal(at("b"), undefined, "taken out here, it stays out");
  assert.equal(at("c").height_m, 20);
  assert.equal(at("d"), undefined, "taken out of the file, untouched here");
  assert.ok(at("e") && at("mine"));
  assert.deepEqual(ids(layout.layers.find((l) => l.id === "park").objects), ["p1", "p2"]);
  assert.deepEqual(ids(layout.layers.find((l) => l.id === "market").objects), ["m1"]);
  assert.deepEqual(layout.clock, { start: "16:00" });
  assert.equal(updated, 7); // c, d, e, p2, the layer market and its m1, clock
});

test("nothing changed in the file: the edits come back as they are", () => {
  const edited = structuredClone(FILE);
  edited.objects[0].position = [5, 5];
  const { layout, updated } = mergeLayoutEdits(edited, FILE, layoutStamp(FILE));
  assert.equal(updated, 0);
  assert.equal(layoutHash(layout), layoutHash(edited));
});

test("whether a layer is on stays as the edits have it", () => {
  const edited = withLayers(FILE, []);
  const { layout } = mergeLayoutEdits(edited, FILE, layoutStamp(FILE));
  assert.equal(layout.layers[0].enabled, false);
});

test("edits saved without a stamp: what the file gained is added, nothing taken out or replaced", () => {
  const edited = structuredClone(FILE);
  edited.objects[0].position = [5, 5];
  const file = structuredClone(FILE);
  file.objects[1].height_m = 20;
  file.objects.pop();
  file.objects.push(tree("e", [400, 0]));
  file.layers.push({ id: "market", name: "Market", enabled: true, objects: [tree("m1", [0, 900])] });
  const { layout } = mergeLayoutEdits(edited, file, null);
  assert.deepEqual(ids(layout.objects), ["a", "b", "c", "e", "d"]);
  assert.deepEqual(layout.objects[0].position, [5, 5]);
  assert.equal(layout.objects[1].height_m, undefined);
  assert.ok(layout.layers.some((l) => l.id === "market"));
});

test("edits without a stamp that are no copy of the file: only its new layers come", () => {
  const edited = { name: "Mine", objects: [tree("mine", [0, 0])], layers: structuredClone(FILE.layers) };
  const file = structuredClone(FILE);
  file.layers.push({ id: "market", name: "Market", enabled: true, objects: [tree("m1", [0, 900])] });
  const { layout } = mergeLayoutEdits(edited, file, null);
  assert.deepEqual(ids(layout.objects), ["mine"]);
  assert.deepEqual(layout.layers.map((l) => l.id), ["park", "market"]);
  assert.deepEqual(ids(layout.layers[1].objects), ["m1"]);
  assert.equal(layout.name, "Mine");
});

test("the fingerprint does not depend on the order of keys", () => {
  assert.equal(layoutHash({ a: 1, b: [1, { c: 2, d: 3 }] }), layoutHash({ b: [1, { d: 3, c: 2 }], a: 1 }));
  assert.notEqual(layoutHash({ a: 1 }), layoutHash({ a: 2 }));
});

/** Bf Neustadt as it was before the Wintermarkt: without the market's modules, square and table module. */
function neustadtBefore(now) {
  const old = structuredClone(now);
  old.layers = old.layers.filter((l) => !["wintermarkt", "market-visitors"].includes(l.id));
  old.objects = old.objects.filter((o) => !["market-square", "table-markt-am-wall"].includes(o.id));
  return old;
}

for (const stamped of [true, false]) {
  test(`Bf Neustadt edited before the Wintermarkt came gets the market (${stamped ? "with" : "without"} a stamp)`, () => {
    const NOW = readJSON("web/layouts/ebl-neustadt.json"), OLD = neustadtBefore(NOW);
    // the app: the old file loaded, its stamp, an object moved, the layout saved
    const before = createWorld(OLD);
    const stamp = layoutStamp(before.toJSON());
    const moved = before.objects.find((o) => o.constructor.type === "tree");
    moved.set({ position: [moved.spec.position[0] + 100, moved.spec.position[1]] });
    const edited = before.toJSON();
    // the file now, as the world writes it, and the edits merged into it
    const file = createWorld(NOW).toJSON();
    const { layout, updated } = mergeLayoutEdits(edited, file, stamped ? stamp : null);
    assert.ok(updated >= 4);
    const world = createWorld(layout);
    const layers = world.layers().map((l) => l.id);
    assert.ok(layers.includes("wintermarkt") && layers.includes("market-visitors"), layers.join(", "));
    assert.ok(world.objects.some((o) => o.id === "market-square"));
    assert.deepEqual(world.objects.find((o) => o.id === moved.id).spec.position, moved.spec.position);
  });
}
