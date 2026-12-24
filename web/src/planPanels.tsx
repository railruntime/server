import { recordedCars } from "./siding";
import { useState } from "react";
import { MapPin, Pencil } from "lucide-react";
import { useNetworkRequest } from "./network";
import { Button } from "./ui";
import type { Layout, Place } from "./layoutModel";
import {
  distance,
  geometry,
  setRadius,
  type Segment,
  type Plan,
  type Point,
} from "./geometry";
const kinds = [
  "Yard",
  "Siding",
  "Industry",
  "Station",
  "Mainline",
  "Junction",
  "Turnout",
  "Staging",
  "Interchange",
  "Engine terminal",
  "Other",
];
export function Dimensions({
  d,
  update,
}: {
  d: Plan["drawing"];
  update: (v: { width: number; height: number; grid: number }) => void;
}) {
  const [error, report] = useState("");
  return (
    <form
      className="planFields"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const width = Number(form.get("width")),
          height = Number(form.get("height")),
          grid = Number(form.get("grid"));
        const points = [
          ...Object.values(d.pins),
          ...d.segments.flatMap((s) => [
            s.a,
            s.b,
            ...(s.control ? [s.control] : []),
          ]),
        ];
        if (points.some((p) => p.x > width || p.y > height)) {
          report("Move the track or pins inside the new dimensions first.");
          return;
        }
        report("");
        update({ width, height, grid });
      }}
    >
      <h2>Table dimensions</h2>
      {(["width", "height", "grid"] as const).map((k, i) => (
        <label key={k}>
          {["Width", "Depth", "Grid spacing"][i]} (in)
          <input
            name={k}
            type="number"
            required
            min={i === 2 ? 0.25 : 1}
            max={5000}
            step="any"
            defaultValue={d[k]}
          />
        </label>
      ))}
      {error && <div role="alert">{error}</div>}
      <Button type="submit">Apply dimensions</Button>
    </form>
  );
}
export function Locations({
  equipment,
  layout,
  refresh,
  pins,
  pin,
  pick,
  unpin,
}: {
  layout: Layout;
  refresh: () => Promise<void>;
  equipment: import("./main").Equipment[];
  pins: Record<string, Point>;
  pin: string;
  pick: (id: string) => void;
  unpin: (id: string) => void;
}) {
  const counts = recordedCars(layout, equipment);
  const [edit, set] = useState<Place>();
  const request = useNetworkRequest();
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  async function save(body?: object) {
    if (busy) return;
    wait(true);
    report("");
    try {
      const next = await request<Place>(
        "locations" + (edit ? "/" + edit.id : ""),
        body ?? {},
        body ? (edit ? "PUT" : "POST") : "DELETE",
      );
      await refresh();
      if (!body && edit && pins[edit.id]) unpin(edit.id);
      if (body && !edit) pick(next.id);
      set(undefined);
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h2>Location pins</h2>
      <p>
        Location records save immediately. Place or move a pin, then save the
        plan. Removing a pin keeps the location.
      </p>
      {layout.locations.map((l) => (
        <div className="flex gap-1" key={l.id}>
          <Button
            className="grow"
            aria-pressed={pin === l.id}
            onClick={() => pick(l.id)}
          >
            {pins[l.id] && <MapPin size={15} />}
            {l.name}
            {l.carLimit > 0 && (
              <span
                className={
                  (counts.get(l.id)?.size ?? 0) > l.carLimit
                    ? "text-amber-800 font-bold"
                    : "text-stone-600"
                }
              >
                {counts.get(l.id)?.size ?? 0}/{l.carLimit} cars
              </span>
            )}
          </Button>
          <Button aria-label={"Edit " + l.name} onClick={() => set(l)}>
            <Pencil size={14} />
          </Button>
          {pins[l.id] && (
            <Button aria-label={"Unpin " + l.name} onClick={() => unpin(l.id)}>
              Unpin
            </Button>
          )}
        </div>
      ))}
      <form
        key={edit?.id ?? layout.locations.length}
        className="planFields"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const spots = (key: string) =>
            String(data.get(key) ?? "")
              .split(",")
              .map((n) => n.trim())
              .filter(Boolean);
          void save({
            ...Object.fromEntries(data),
            x: edit?.x,
            y: edit?.y,
            carLimit: Number(data.get("carLimit")),
            loadSpots: spots("loadSpots"),
            unloadSpots: spots("unloadSpots"),
          });
        }}
      >
        <label>
          Location name
          <input
            name="name"
            maxLength={80}
            required
            defaultValue={edit?.name}
          />
        </label>
        <label>
          Location type
          <select name="kind" defaultValue={edit?.kind}>
            {kinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Car limit
          <input
            name="carLimit"
            type="number"
            min={0}
            max={9999}
            placeholder="No limit"
            defaultValue={edit?.carLimit || ""}
          />
        </label>
        <p className="text-xs">
          Counts cars, excluding locomotives. Leave blank for no warning.
        </p>
        <label>
          Loading spots
          <input
            name="loadSpots"
            defaultValue={edit?.loadSpots.join(", ")}
            placeholder="Tipple 1, Tipple 2"
          />
        </label>
        <label>
          Unloading spots
          <input
            name="unloadSpots"
            defaultValue={edit?.unloadSpots.join(", ")}
            placeholder="Receiving dock"
          />
        </label>
        <p className="text-xs">
          Separate names with commas. Use the same name to share a spot. Leave
          blank for unrestricted handling.
        </p>
        {error && <div role="alert">{error}</div>}
        <Button disabled={busy} type="submit" variant="primary">
          {edit ? "Save location" : "Add location"}
        </Button>
        {edit && (
          <>
            <Button disabled={busy} onClick={() => set(undefined)}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              variant="danger"
              onClick={() => {
                if (confirm("Delete " + edit.name + " from the railroad?"))
                  void save();
              }}
            >
              Delete location
            </Button>
          </>
        )}
      </form>
    </>
  );
}

export function Radius({
  segment,
  drawing,
  update,
}: {
  segment: Segment;
  drawing: Plan["drawing"];
  update: (next: Segment) => void;
}) {
  const [error, report] = useState("");
  const min = distance(segment.a, segment.b) / 2;
  const measure = geometry(segment);
  return (
    <form
      className="planFields"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const next = setRadius(
          segment,
          Number(data.get("radius")),
          data.has("major"),
          data.has("flip"),
        );
        if (!next) {
          report("Radius must be at least half the endpoint spacing.");
          return;
        }
        const { x, y } = next.control;
        if (x < 0 || y < 0 || x > drawing.width || y > drawing.height) {
          report("The new curve handle would fall outside the table.");
          return;
        }
        report("");
        update(next);
      }}
    >
      <label>
        Radius (in)
        <input
          type="number"
          name="radius"
          min={min}
          max="10000"
          step="any"
          required
          defaultValue={Math.max(
            min,
            Number((measure.radius ?? min).toFixed(4)),
          )}
        />
      </label>
      <label className="arcOption">
        <input
          type="checkbox"
          name="major"
          defaultChecked={(measure.degrees ?? 0) > 180}
        />
        Over 180°
      </label>
      <label className="arcOption">
        <input type="checkbox" name="flip" />
        Flip side
      </label>
      {error && <div role="alert">{error}</div>}
      <Button type="submit">Apply radius</Button>
    </form>
  );
}
