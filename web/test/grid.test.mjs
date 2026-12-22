import test from "node:test";
import assert from "node:assert/strict";
import { W, H, SIZE, gridCell, fitGrid } from "../src/grid.ts";

test("grid edges belong to the cell on the right and below", () => {
  assert.deepEqual(gridCell(0, 0, 1), { x: 1, y: 1 });
  assert.deepEqual(gridCell(W, H, 1), { x: 2, y: 2 });
  assert.deepEqual(gridCell(SIZE * W - 1, SIZE * H - 1, 1), { x: 100, y: 100 });
  for (const [x, y] of [
    [-1, 0],
    [0, -1],
    [SIZE * W, 0],
    [0, SIZE * H],
  ])
    assert.equal(gridCell(x, y, 1), undefined);
});
test("scrolled pixels map back to the correct cell at fractional zoom", () => {
  const zoom = 0.8;
  const scrollLeft = 3 * W * zoom,
    scrollTop = 8 * H * zoom;
  assert.deepEqual(gridCell(scrollLeft + 52, scrollTop + 18, zoom), {
    x: 4,
    y: 9,
  });
});
test("fit covers both outer cells on a phone", () => {
  const box = fitGrid(
    [
      { x: 1, y: 1 },
      { x: 100, y: 100 },
    ],
    320,
    288,
  );
  assert.equal(box.scale, 320 / (100 * W));
  assert.equal(box.x, 50 * W);
  assert.equal(box.y, 50 * H);
});
test("fit handles an empty railroad and a single distant location", () => {
  assert.deepEqual(fitGrid([], 900, 300), { scale: 1, x: 0, y: 0 });
  assert.deepEqual(fitGrid([{ x: 90, y: 83 }], 900, 300), {
    scale: 1,
    x: 89.5 * W,
    y: 82.5 * H,
  });
});
