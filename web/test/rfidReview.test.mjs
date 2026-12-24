// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { comparePassage } from "../src/rfidReview.ts";

const engine = { equipmentId: "e", label: "PRR 81" };
const car = { equipmentId: "c", label: "PRR 301" };
const matches = { AA: engine, BB: car, CC: engine };

test("counts distinct equipment and unknown tags separately", () => {
  assert.deepEqual(
    comparePassage(["e", "x"], ["BB", "AA", "FF", "BB", "FF", "CC"], matches),
    { observed: ["e"], unobserved: ["x"], unexpected: [car], unknown: ["FF"] },
  );
});

test("an empty window leaves every member unobserved", () => {
  assert.deepEqual(comparePassage(["e", "c"], [], matches), {
    observed: [],
    unobserved: ["e", "c"],
    unexpected: [],
    unknown: [],
  });
});

test("uses stable IDs and consist order even with identical labels and reversed reads", () => {
  const sameLabel = { ...car, label: engine.label };
  assert.deepEqual(
    comparePassage(["e", "c"], ["BB", "AA"], { AA: engine, BB: sameLabel }),
    {
      observed: ["e", "c"],
      unobserved: [],
      unexpected: [],
      unknown: [],
    },
  );
});

test("changing the comparison leaves the original observations intact", () => {
  const reads = Object.freeze(["AA", "00"]);
  assert.deepEqual(comparePassage(["e"], reads, matches).observed, ["e"]);
  assert.deepEqual(comparePassage(["c"], reads, matches), {
    observed: [],
    unobserved: ["c"],
    unexpected: [engine],
    unknown: ["00"],
  });
});
