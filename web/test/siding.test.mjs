// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { freightWarnings, projectStops } from "../src/siding.ts";

const equipment = ["engine", "a", "b", "c", "unknown"].map((id) => ({
  id,
  kind: id === "engine" ? "Locomotive" : "Hopper",
}));
const layout = {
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

test("orders count each car once per stop and skip completed pickups", () => {
  const orders = [
    { carId: "b", stage: "assigned", pickup: "mine", dropoff: "mill" },
    { carId: "a", stage: "loaded", pickup: "mine", dropoff: "yard" },
  ];
  assert.deepEqual(freightWarnings(layout, equipment, orders), [
    "Mill · 1 recorded, 2 including orders, limit 1",
  ]);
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
