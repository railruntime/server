import { useState } from "react";
import { ports, type Drawing, type NamedRoute } from "./geometry";
import { trackName, type Trace } from "./turnouts";
import { Button } from "./ui";

export function RouteBuilder({
  drawing,
  trace,
  count,
  trim,
  add,
}: {
  drawing: Drawing;
  trace: Trace;
  count: number;
  trim: (length: number) => void;
  add: (route: NamedRoute) => void;
}) {
  const [name, rename] = useState("");
  const seen = new Set<number>();
  const end = trace.segments.findIndex((i) => {
    if (seen.has(i)) return true;
    seen.add(i);
    return false;
  });
  const entries = trace.entries.slice(0, end < 0 ? undefined : end);
  const legs = new Set(drawing.turnouts?.flatMap(ports));
  const first = entries.findIndex((p, i) => i > 0 && legs.has(p));
  if (first < 0) return <p>Trace through a named turnout to create a route.</p>;
  const length = Math.min(count, entries.length);
  const duplicate = drawing.routes?.some(
    (r) => r.name.toLowerCase() === name.trim().toLowerCase(),
  );
  return (
    <>
      <label>
        Route name
        <input
          maxLength={48}
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <label>
        End route at
        <select value={length} onChange={(e) => trim(Number(e.target.value))}>
          {entries.map(
            (p, i) =>
              i >= first && (
                <option key={i} value={i + 1}>
                  {trackName(p ^ 1)}
                </option>
              ),
          )}
        </select>
      </label>
      {duplicate && <p role="alert">That route name is already in use.</p>}
      <Button
        disabled={!name.trim() || duplicate}
        onClick={() =>
          add({ name: name.trim(), entries: entries.slice(0, length) })
        }
      >
        Add route
      </Button>
    </>
  );
}

export function SavedRoutes({
  items,
  update,
}: {
  items: NamedRoute[];
  update: (items: NamedRoute[]) => void;
}) {
  const [index, pick] = useState(0);
  const r = items[index] ?? items[0];
  function patch(fields: Partial<NamedRoute>) {
    update(items.map((v) => (v === r ? { ...v, ...fields } : v)));
  }
  if (!r)
    return (
      <p>To create a route, select a track and trace through a turnout.</p>
    );
  return (
    <>
      <h2>Named routes</h2>
      <label>
        Saved path
        <select
          value={items.indexOf(r)}
          onChange={(e) => pick(Number(e.target.value))}
        >
          {items.map((v, i) => (
            <option key={i} value={i}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      <p>
        {trackName(r.entries[0])} →{" "}
        {trackName(r.entries[r.entries.length - 1] ^ 1)} · {r.entries.length}{" "}
        segments
      </p>
      <label>
        Rename route
        <input
          value={r.name}
          maxLength={48}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>
      <label>
        Conflict group
        <input
          placeholder="Optional"
          maxLength={48}
          value={r.group ?? ""}
          onChange={(e) => patch({ group: e.target.value })}
        />
      </label>
      <p>
        Routes sharing track, blocks or turnouts conflict automatically. Use the
        same group for other conflicts such as a crossing.
      </p>
      <label>
        Occupancy rule
        <select
          value={r.allowUnassigned ? "unassigned" : "full"}
          onChange={(e) =>
            patch({ allowUnassigned: e.target.value === "unassigned" })
          }
        >
          <option value="full">Require full coverage</option>
          <option value="unassigned">Allow unassigned track</option>
        </select>
      </label>
      <p>All assigned blocks must report clear to lock or release.</p>
      <Button
        variant="danger"
        onClick={() => update(items.filter((v) => v !== r))}
      >
        Remove route
      </Button>
    </>
  );
}
