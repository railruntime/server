// Coordinates stored in PostgreSQL are one-based. Pixel offsets start at zero.
export const W = 182,
  H = 106,
  SIZE = 100;
export type Cell = { x: number; y: number };

export function gridCell(x: number, y: number, zoom: number) {
  const column = Math.floor(x / (W * zoom)) + 1;
  const row = Math.floor(y / (H * zoom)) + 1;
  if (column >= 1 && row >= 1 && column <= SIZE && row <= SIZE)
    return { x: column, y: row };
}

export function bounds(cells: Cell[]) {
  const xs = cells.map((p) => p.x),
    ys = cells.map((p) => p.y);
  const left = Math.min(...xs) - 1,
    top = Math.min(...ys) - 1;
  return {
    left,
    top,
    width: (Math.max(...xs) - left) * W,
    height: (Math.max(...ys) - top) * H,
  };
}

export function fitGrid(
  cells: Cell[],
  width: number,
  height: number,
  box = cells.length ? bounds(cells) : undefined,
) {
  if (!box) return { scale: 1, x: 0, y: 0 };
  return {
    scale: Math.min(1, width / box.width, height / box.height),
    x: box.left * W + box.width / 2,
    y: box.top * H + box.height / 2,
  };
}

// Parallel tracks alternate sides. The user's adjustment is measured at the
// midpoint, where a quadratic Bézier has half its control point's offset.
export function railCurve(
  a: Cell,
  b: Cell,
  index: number,
  bend: number,
  width: number,
  height: number,
) {
  const distance = Math.hypot(b.x - a.x, b.y - a.y);
  if (!distance) return;
  const offset = (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 60 + 2 * bend;
  const mx = (a.x + b.x) / 2,
    my = (a.y + b.y) / 2;
  const cx = Math.max(
    12,
    Math.min(width - 12, mx + (offset * (a.y - b.y)) / distance),
  );
  const cy = Math.max(
    12,
    Math.min(height - 12, my + (offset * (b.x - a.x)) / distance),
  );
  return {
    cx,
    cy,
    path: `M${a.x} ${a.y} Q${cx} ${cy} ${b.x} ${b.y}`,
    x: (mx + cx) / 2,
    y: (my + cy) / 2,
  };
}

type NodePoint = Cell & { id: string };
type Link = { a: string; b: string; bend: number };
export function trackPaths<T extends Link>(places: NodePoint[], tracks: T[]) {
  const centers = new Map(
    places.map((p) => [p.id, { x: (p.x - 0.5) * W, y: (p.y - 0.5) * H }]),
  );
  const pairs = new Map<string, number>();
  return tracks.flatMap((track) => {
    const [first, last] = [track.a, track.b].sort();
    const a = centers.get(first),
      b = centers.get(last);
    if (!a || !b) return [];
    const key = first + ":" + last,
      index = pairs.get(key) ?? 0;
    pairs.set(key, index + 1);
    const curve = railCurve(a, b, index, track.bend, SIZE * W, SIZE * H);
    return curve ? [{ track, curve }] : [];
  });
}

// Crop only after computing paths in the same world coordinates as the editor.
export function trackBounds(places: NodePoint[], tracks: Link[]) {
  const box = bounds(places);
  let left = box.left * W,
    top = box.top * H,
    right = left + box.width,
    bottom = top + box.height;
  for (const { curve } of trackPaths(places, tracks)) {
    left = Math.min(left, curve.cx - 10);
    right = Math.max(right, curve.cx + 10);
    top = Math.min(top, curve.cy - 10);
    bottom = Math.max(bottom, curve.cy + 10);
  }
  return {
    left: left / W,
    top: top / H,
    width: right - left,
    height: bottom - top,
  };
}

export function captionPoint(
  mid: Cell,
  nodes: Iterable<Cell>,
  labels: Cell[],
  width: number,
  height: number,
) {
  const x = Math.min(width - 82, Math.max(82, mid.x));
  const near = Array.from(nodes).filter((n) => Math.abs(n.x - x) < 160);
  for (const offset of [
    -13, 13, -9, 9, 0, -24, 24, -36, 36, -44, 44, -58, 58,
  ]) {
    const y = mid.y + offset;
    if (y < 9 || y > height - 9) continue;
    if (near.some((n) => Math.abs(n.y - y) < 44)) continue;
    if (labels.some((p) => Math.abs(p.x - x) < 155 && Math.abs(p.y - y) < 17))
      continue;
    return { x, y };
  }
  return { x, y: mid.y };
}
