import test from "node:test";
import assert from "node:assert/strict";
import {
  W,
  H,
  SIZE,
  gridCell,
  fitGrid,
  trackPaths,
  trackBounds,
  captionPoint,
} from "../src/grid.ts";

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

const stops = [
  { id: "a", x: 2, y: 3 },
  { id: "b", x: 5, y: 3 },
];
const main = { a: "a", b: "b", bend: 0 };
test("automatic spacing separates parallel links even with reversed endpoints", () => {
  const lines = trackPaths(stops, [main, { ...main, a: "b", b: "a" }]);
  assert.notEqual(lines[0].curve.path, lines[1].curve.path);
  assert.equal(trackPaths(stops, [{ a: "a", b: "a", bend: 10 }]).length, 0);
});
test("fit includes the control point and the complete bend", () => {
  const links = [{ ...main, bend: -100 }];
  const [{ curve }] = trackPaths(stops, links);
  const box = trackBounds(stops, links);
  assert.equal(curve.y, 2.5 * H - 100);
  assert.ok(box.top * H < curve.cy);
  assert.ok(box.top * H + box.height > 2.5 * H);
});
test("track captions clear adjacent locations and prior captions", () => {
  const nodes = [
    { x: 91, y: 53 },
    { x: 273, y: 159 },
  ];
  const mid = { x: 182, y: 106 };
  const first = captionPoint(mid, nodes, [], 364, 212);
  assert.ok(nodes.every((p) => Math.abs(p.y - first.y) >= 44));
  const second = captionPoint(mid, nodes, [first], 364, 212);
  assert.ok(Math.abs(first.y - second.y) >= 17);
});
