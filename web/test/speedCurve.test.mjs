import test from "node:test";
import assert from "node:assert/strict";
import { groupLimit, linear, project, straight } from "../src/speedCurve.ts";
test("identity, zero, interpolation, compensation and caps match decoder vectors", () => {
  const u = { maximum: 100, calibration: linear };
  for (let i = -1000; i <= 1000; i++) assert.equal(project(u, straight, i), i);
  u.calibration = {
    curve: [18, 39, 65, 90],
    minimum: 6,
    forward: 5,
    reverse: -10,
  };
  for (const [input, expected] of [
    [0, 0],
    [1, 60],
    [-1, -60],
    [250, 189],
    [-500, -351],
    [375, 299],
    [1000, 945],
    [-1000, -810],
  ])
    assert.equal(project(u, straight, input), expected);
  const mount = { trim: 10, reversed: true };
  assert.equal(groupLimit(u, mount), 909);
  assert.equal(project(u, mount, 909), -810);
  u.maximum = 40;
  u.calibration.curve = [40, 65, 80, 100];
  assert.equal(project(u, straight, 250), 400);
  assert.equal(project(u, straight, -250), -360);
});
