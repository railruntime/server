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

export function fitGrid(cells: Cell[], width: number, height: number) {
  if (!cells.length) return { scale: 1, x: 0, y: 0 };
  const box = bounds(cells);
  return {
    scale: Math.min(1, width / box.width, height / box.height),
    x: box.left * W + box.width / 2,
    y: box.top * H + box.height / 2,
  };
}
