// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  endpoint,
  findPresets,
  keyOf,
  kindOf,
  snapshot,
} from "../src/presetModel.ts";

const profile = [
  { label: "Ditch lights", enabled: true },
  { label: "Aux", enabled: false },
];
const performance = {
  maximum: 50,
  acceleration: 8,
  braking: 10,
  momentum: true,
};
const drive = { id: "steam", name: "Steam", performance };
const functions = { name: "Steam", profile };
const combined = { ...drive, id: "preset:steam", profile };
const local = { ...combined, name: "  Valley 2 ", id: "saved", revision: 3 };

test("catalog distinguishes identical built-in names and puts shared copies first", () => {
  const items = catalog([drive, functions], [combined, local]);
  assert.equal(items[0], local);
  assert.equal(new Set(items.map(keyOf)).size, 4);
  assert.deepEqual([drive, functions, combined].map(kindOf), [
    "Performance",
    "Functions",
    "Locomotives",
  ]);
});
test("search stays within a type and matches only enabled labels", () => {
  const items = [local, combined, drive, functions];
  assert.deepEqual(findPresets(items, "Locomotives", " VALLEY "), [local]);
  assert.deepEqual(findPresets(items, "Functions", "ditch"), [functions]);
  assert.deepEqual(findPresets(items, "Functions", "aux"), []);
  assert.deepEqual(findPresets(items, "Performance", "steam"), [drive]);
});
test("duplicate and type conversions omit source identity and unrelated fields", () => {
  assert.deepEqual(snapshot(local, "Performance", false), {
    name: "Valley 2",
    performance,
  });
  assert.deepEqual(snapshot(local, "Functions", false), {
    name: "Valley 2",
    profile,
  });
  assert.deepEqual(snapshot(combined, "Locomotives", false), {
    name: "Steam",
    profile,
    performance,
  });
  assert.equal(local.revision, 3);
});
test("updates include the original revision and use the correct library", () => {
  assert.deepEqual(snapshot(local, "Locomotives", true), {
    ...local,
    name: "Valley 2",
  });
  assert.equal(endpoint("Functions"), "function-templates");
  for (const kind of ["Locomotives", "Performance"])
    assert.equal(endpoint(kind), "driving-templates");
});
