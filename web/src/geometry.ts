export type Point = { x: number; y: number };
export type Segment = {
  kind: "straight" | "arc" | "flex";
  a: Point;
  b: Point;
  control?: Point;
};
export type Drawing = {
  width: number;
  height: number;
  grid: number;
  segments: Segment[];
  pins: Record<string, Point>;
  opacity: number;
  scale: number;
  offset: Point;
};
export type Plan = { revision: number; drawing: Drawing; image: string | null };
export const distance = (a: Point, b: Point) =>
  Math.hypot(b.x - a.x, b.y - a.y);
export function snap(p: Point, d: Drawing, grid: boolean, tolerance: number) {
  let nearest: Point | undefined;
  for (const s of d.segments)
    for (const q of [s.a, s.b]) {
      const length = distance(p, q);
      if (length < tolerance) {
        nearest = q;
        tolerance = length;
      }
    }
  const step = grid ? d.grid : 0.01;
  const trim = (v: number, max: number) =>
    Math.max(
      0,
      Math.min(max, Number((Math.round(v / step) * step).toFixed(3))),
    );
  return nearest ?? { x: trim(p.x, d.width), y: trim(p.y, d.height) };
}
export function moveJoint(segments: Segment[], from: Point, to: Point) {
  const shift = (p: Point) => (distance(p, from) === 0 ? to : p);
  const moved = segments.map((s) => ({ ...s, a: shift(s.a), b: shift(s.b) }));
  return moved.some((s) => distance(s.a, s.b) === 0) ? segments : moved;
}

// A circular arc passes through the third point, including arcs over 180°.
export function geometry({ kind, a, b, control: c }: Segment) {
  const start = "M" + a.x + " " + a.y + " ",
    end = b.x + " " + b.y;
  const chord = distance(a, b);
  if (c && kind === "arc") {
    const cross = (c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x);
    if (Math.abs(cross) > 1e-7) {
      const radius =
        (distance(a, c) * distance(b, c) * chord) / (2 * Math.abs(cross));
      const major = (a.x - c.x) * (b.x - c.x) + (a.y - c.y) * (b.y - c.y) > 0;
      const minor = 2 * Math.asin(Math.min(1, chord / (2 * radius)));
      const angle = major ? 2 * Math.PI - minor : minor;
      return {
        path:
          start +
          "A" +
          radius +
          " " +
          radius +
          " 0 " +
          Number(major) +
          " " +
          Number(cross > 0) +
          " " +
          end,
        radius,
        length: radius * angle,
        degrees: (angle * 180) / Math.PI,
      };
    }
  }
  if (c && kind === "flex") {
    let length = 0,
      last = a;
    for (let i = 1; i <= 64; i++) {
      const t = i / 64,
        u = 1 - t;
      const next = {
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
      };
      length += distance(last, next);
      last = next;
    }
    return { path: start + "Q" + c.x + " " + c.y + " " + end, length };
  }
  return { path: start + "L" + end, length: chord };
}

// Keep both endpoints fixed. The midpoint of the requested arc is its new
// third point. The short form avoids cancellation for nearly straight arcs.
export function setRadius(
  s: Segment,
  radius: number,
  major: boolean,
  flip: boolean,
) {
  const { a, b, control: c } = s;
  const length = distance(a, b),
    half = length / 2;
  if (!c || !length || !Number.isFinite(radius) || radius < half) return;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const side = Math.sign(dx * (c.y - a.y) - dy * (c.x - a.x)) || 1;
  const offset = Math.sqrt(radius * radius - half * half);
  const sag =
    (major ? radius + offset : (half * half) / (radius + offset)) *
    side *
    (flip ? -1 : 1);
  return {
    ...s,
    control: {
      x: (a.x + b.x) / 2 - (dy * sag) / length,
      y: (a.y + b.y) / 2 + (dx * sag) / length,
    },
  };
}
