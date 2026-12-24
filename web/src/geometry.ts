export type Point = { x: number; y: number };
export type Segment = {
  id?: string;
  sectionId?: string;
  checkpoints?: Record<string, number>;
  block?: string;
  section?: string;
  kind: "straight" | "arc" | "flex";
  a: Point;
  b: Point;
  control?: Point;
};
export type NamedRoute = {
  name: string;
  entries: number[];
  group?: string;
  allowUnassigned?: boolean;
  releaseMode?: "sequence" | "overlap";
};
export function routeSequence(route: NamedRoute, segments: Segment[]) {
  const seen = new Set<string>();
  const labels: string[] = [];
  let previous = "";
  for (const entry of route.entries) {
    const { block, section } = segments[Math.floor(entry / 2)];
    if (!block || !section) return [];
    const key = JSON.stringify([block, section]);
    if (key === previous) continue;
    if (seen.has(key)) return [];
    seen.add(key);
    labels.push(block + " / " + section);
    previous = key;
  }
  return labels;
}

export type Drawing = {
  routes?: NamedRoute[];
  signals?: Signal[];
  turnouts?: Turnout[];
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

export type Turnout = {
  id?: string;
  name: string;
  common: number;
  through: number;
  branch: number;
  position: "normal" | "reverse";
};
export const ports = (t: Turnout) => [t.common, t.through, t.branch];
export function endpoint(d: Drawing, port: number) {
  return d.segments[Math.floor(port / 2)][port % 2 ? "b" : "a"];
}
export function junctions(d: Drawing) {
  const joints = new Map<string, number[]>();
  d.segments.forEach(({ a, b }, i) =>
    [a, b].forEach((point, j) => {
      const key = point.x + "," + point.y;
      if (!joints.has(key)) joints.set(key, []);
      joints.get(key)!.push(i * 2 + j);
    }),
  );
  const named = new Map(
    (d.turnouts ?? []).flatMap((t) => ports(t).map((p) => [p, t] as const)),
  );
  return Array.from(joints.values())
    .filter((group) => group.length >= 3)
    .map((group) => ({
      group,
      at: endpoint(d, group[0]),
      turnout: named.get(group[0]),
    }));
}

function remap(t: Turnout, map: (p: number) => number): Turnout {
  return {
    ...t,
    common: map(t.common),
    through: map(t.through),
    branch: map(t.branch),
  };
}
export function removeSegment(d: Drawing, index: number) {
  return {
    ...d,
    routes: d.routes
      ?.filter((r) => !r.entries.some((p) => Math.floor(p / 2) === index))
      .map((r) => ({
        ...r,
        entries: r.entries.map((p) => (p > 2 * index ? p - 2 : p)),
      })),
    segments: d.segments.filter((_, i) => i !== index),
    turnouts: (d.turnouts ?? [])
      .filter((t) => !ports(t).some((p) => Math.floor(p / 2) === index))
      .map((t) => remap(t, (p) => (p > 2 * index ? p - 2 : p))),
  };
}

const lerp = (a: Point, b: Point, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
// Split at a curve parameter, keeping the original outer ports attached.
export function divide(segment: Segment, t: number) {
  const { a, b, kind, control: c } = segment;
  if (!(t > 0 && t < 1)) return;
  let mid = lerp(a, b, t);
  let first: Point | undefined, second: Point | undefined;
  if (c && kind === "flex") {
    first = lerp(a, c, t);
    second = lerp(c, b, t);
    mid = lerp(first, second, t);
  } else if (c && kind === "arc") {
    const arc = geometry(segment);
    if (!arc.radius || !arc.degrees) return;
    const sign = Math.sign(
      (c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x),
    );
    const angle = (sign * arc.degrees * Math.PI) / 180;
    const h = 0.5 / Math.tan(angle / 2);
    const cx = (a.x + b.x) / 2 - (b.y - a.y) * h,
      cy = (a.y + b.y) / 2 + (b.x - a.x) * h;
    function point(f: number) {
      const cos = Math.cos(f * angle),
        sin = Math.sin(f * angle);
      return {
        x: cx + (a.x - cx) * cos - (a.y - cy) * sin,
        y: cy + (a.x - cx) * sin + (a.y - cy) * cos,
      };
    }
    mid = point(t);
    first = point(t / 2);
    second = point((1 + t) / 2);
  }
  return { mid, first, second };
}
export function checkpointPoint(s: Segment, t: number) {
  return divide(s, t)?.mid ?? lerp(s.a, s.b, t);
}

// Search the full curve first, including both ends of tight bends.
export function checkpointParameter(s: Segment, p: Point) {
  const error = (t: number) => distance(checkpointPoint(s, t), p);
  let best = 0;
  for (let i = 1; i <= 64; i++) if (error(i / 64) < error(best)) best = i / 64;
  let lo = Math.max(0, best - 1 / 64),
    hi = Math.min(1, best + 1 / 64);
  for (let i = 0; i < 28; i++) {
    const step = (hi - lo) / 3;
    if (error(lo + step) < error(hi - step)) hi -= step;
    else lo += step;
  }
  const mid = (lo + hi) / 2;
  return error(mid) < error(best) ? mid : best;
}

export function placeCheckpoint(
  segments: Segment[],
  id: string,
  index?: number,
  at = 0.5,
) {
  return segments.map((s, i) => {
    if (i !== index && !Object.hasOwn(s.checkpoints ?? {}, id)) return s;
    const checkpoints = { ...s.checkpoints };
    delete checkpoints[id];
    if (i === index) checkpoints[id] = at;
    return {
      ...s,
      checkpoints: Object.keys(checkpoints).length ? checkpoints : undefined,
    };
  });
}

export function splitSegment(d: Drawing, index: number, t: number) {
  const parts = divide(d.segments[index], t);
  if (!parts) return;
  const { mid, first, second } = parts;
  const { a, b } = d.segments[index];
  for (const p of [mid, first, second]) {
    if (!p) continue;
    p.x = Number(p.x.toFixed(9));
    p.y = Number(p.y.toFixed(9));
    if (p.x < 0 || p.y < 0 || p.x > d.width || p.y > d.height) return;
  }
  if (!distance(a, mid) || !distance(b, mid)) return;
  const segments = [...d.segments];
  const left: Segment = { ...segments[index], b: mid, control: first };
  const right: Segment = { ...segments[index], a: mid, control: second };
  delete right.id;
  if (left.checkpoints) {
    const entries = Object.entries(left.checkpoints);
    left.checkpoints = Object.fromEntries(
      entries.filter(([, v]) => v <= t).map(([id, v]) => [id, v / t]),
    );
    right.checkpoints = Object.fromEntries(
      entries
        .filter(([, v]) => v > t)
        .map(([id, v]) => [id, (v - t) / (1 - t)]),
    );
  }
  segments.splice(index, 1, left, right);
  return {
    ...d,
    segments,
    routes: d.routes?.map((r) => ({
      ...r,
      entries: r.entries.flatMap((p) => {
        if (Math.floor(p / 2) !== index) return [p > 2 * index ? p + 2 : p];
        return p % 2 ? [p + 2, p] : [p, p + 2];
      }),
    })),
    turnouts: (d.turnouts ?? []).map((sw) =>
      remap(sw, (p) => (p > index * 2 ? p + 2 : p)),
    ),
  };
}

export type Signal = {
  name: string;
  at: Point;
  block: string;
  next?: string;
  turnout?: string;
  position?: Turnout["position"];
};
export function aspect(
  s: Signal,
  positions: ReadonlyMap<string, string>,
  readings: ReadonlyMap<string, string>,
) {
  if (s.turnout && (!s.position || positions.get(s.turnout) !== s.position))
    return "Stop";
  if (readings.get(s.block) !== "clear") return "Stop";
  if (s.next && readings.get(s.next) !== "clear") return "Approach";
  return "Clear";
}

// Join the directed segments as a single SVG subpath for distance-based motion.
export function routePath(route: NamedRoute, segments: Segment[]) {
  return route.entries
    .map((port, i) => {
      const s = segments[Math.floor(port / 2)];
      const path = geometry(port % 2 ? { ...s, a: s.b, b: s.a } : s).path;
      return i ? path.slice(path.search(/[LAQ]/)) : path;
    })
    .join(" ");
}

// A rename keeps a detector only when the entire section moves together.
// Adding to another section uses that destination detector instead.
export function assignSection(
  segments: Segment[],
  selected: Set<number>,
  block: string,
  section: string,
) {
  const first = segments[Array.from(selected)[0]];
  const source = first?.sectionId;
  const existing = segments.find(
    (s) => s.block === block && s.section === section,
  );
  const whole =
    source &&
    segments.every((s, i) => selected.has(i) === (s.sectionId === source));
  const sectionId = section
    ? existing
      ? existing.sectionId
      : whole
        ? source
        : undefined
    : undefined;
  return segments.map((s, i) =>
    selected.has(i)
      ? {
          ...s,
          block: block || undefined,
          section: section || undefined,
          sectionId,
        }
      : s,
  );
}
