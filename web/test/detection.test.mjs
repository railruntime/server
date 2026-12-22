import test from "node:test";
import assert from "node:assert/strict";
import { latestDetection } from "../src/detectionModel.ts";

test("delayed reads and writes cannot roll back detection", () => {
  const first = { revision: 2, version: 8 };
  const move = { revision: 2, version: 9 };
  const redraw = { revision: 3, version: 0 };
  assert.equal(latestDetection(undefined, first), first);
  assert.equal(latestDetection(first, move), move);
  assert.equal(latestDetection(move, first), move);
  assert.equal(latestDetection(move, redraw), redraw);
  assert.equal(latestDetection(redraw, move), redraw);
});
