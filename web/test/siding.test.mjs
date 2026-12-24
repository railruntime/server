// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { freightWarnings, projectStops } from "../src/siding.ts";

const equipment = ["engine", "a", "b", "c", "unknown"].map((id) => ({
  id,
  kind: id === "engine" ? "Locomotive" : "Hopper",
}));
const layout = {
  consists: [],
  locations: [
    { id: "yard", name: "Yard", carLimit: 0 },
    { id: "mine", name: "Mine", carLimit: 1 },
    { id: "mill", name: "Mill", carLimit: 1 },
  ],
  positions: ["yard", "yard", "mine", "mill", ""].map((locationId, i) => ({
    equipmentId: equipment[i].id,
    locationId,
  })),
};

test("full and overfull locations use the server forecast, including transfers", () => {
  assert.deepEqual(
    freightWarnings(layout, [
      { locationId: "mine", recorded: 1, planned: 1, limit: 1 },
      { locationId: "mill", recorded: 1, planned: 2, limit: 1 },
      { locationId: "yard", recorded: 1, planned: 2, limit: 3 },
    ]),
    [
      "Mill · 1 recorded, 2 including orders, limit 1",
      "Mine · 1 recorded, 1 including orders, limit 1",
    ],
  );
});
test("local arrivals include parked cars, leave setouts behind and exclude power", () => {
  const tasks = [
    { kind: "pickup", location: "mine", carId: "b" },
    { kind: "load", location: "mine", carId: "b" },
    { kind: "setout", location: "mill", carId: "a" },
    { kind: "visit", location: "mine" },
    { kind: "visit", location: "mill" },
  ];
  const result = projectStops(layout, equipment, ["engine", "a"], tasks);
  assert.deepEqual(
    result.map((p) => p.count),
    [2, 2, 3, 1, 3],
  );
  assert.deepEqual(
    result.map((p) => p.count > p.limit),
    [true, true, true, false, true],
  );
});

test("a changed pickup invalidates subsequent capacity estimates", () => {
  const tasks = [
    { kind: "pickup", location: "mine", carId: "c" },
    { kind: "visit", location: "yard" },
  ];
  const result = projectStops(layout, equipment, ["engine"], tasks);
  assert.equal(result[0].invalidPickup, true);
  assert.equal(result[1].reliable, false);
  assert.equal(result[1].count, 1);
  const coupled = { ...layout, consists: [{ members: ["b"] }] };
  const pickup = [{ kind: "pickup", location: "mine", carId: "b" }];
  assert.equal(
    projectStops(coupled, equipment, [], pickup)[0].invalidPickup,
    true,
  );
  assert.equal(
    projectStops(layout, equipment, [], pickup)[0].invalidPickup,
    false,
  );
});
