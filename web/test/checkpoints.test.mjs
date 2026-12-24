// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  checkpointParameter,
  checkpointPoint,
  distance,
  placeCheckpoint,
  splitSegment,
} from "../src/geometry.ts";

const straight = { kind: "straight", a: { x: 10, y: 20 }, b: { x: 50, y: 20 } };
for (const kind of ["straight", "arc", "flex"]) {
  test(
    kind + " anchors survive a track split, including at the split point",
    () => {
      const segment = {
        ...straight,
        kind,
        control: kind === "straight" ? undefined : { x: 30, y: 40 },
        checkpoints: { a: 0, b: 0.15, c: 0.4, d: 0.8, e: 1 },
      };
      const { segments } = splitSegment(
        { segments: [segment], width: 100, height: 100 },
        0,
        0.4,
      );
      for (const [id, t] of Object.entries(segment.checkpoints)) {
        const p = checkpointPoint(segment, t);
        assert.ok(Math.abs(checkpointParameter(segment, p) - t) < 0.00001);
        const found = segments.filter((s) => Object.hasOwn(s.checkpoints, id));
        assert.equal(found.length, 1);
        assert.ok(
          distance(p, checkpointPoint(found[0], found[0].checkpoints[id])) <
            0.00001,
        );
      }
    },
  );
}

test("move and unpin one checkpoint without changing prior history or neighbors", () => {
  const before = [{ ...straight, checkpoints: { a: 0.3, b: 0.7 } }, straight];
  const moved = placeCheckpoint(before, "a", 1, 0.8);
  assert.deepEqual(moved[0].checkpoints, { b: 0.7 });
  assert.deepEqual(moved[1].checkpoints, { a: 0.8 });
  assert.equal(placeCheckpoint(moved, "a")[1].checkpoints, undefined);
  assert.equal(before[0].checkpoints.a, 0.3);
  assert.ok(
    Math.abs(checkpointParameter(straight, { x: 18, y: 22 }) - 0.2) < 0.00001,
  );
});
