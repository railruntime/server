import { useState } from "react";
import { request } from "./request";
import type { Equipment } from "./main";
import { Pencil, Trash2 } from "lucide-react";

type Place = { id: string; name: string; kind: string; x: number; y: number };
type Track = { id: string; name: string; a: string; b: string };
export type Consist = {
  id: string;
  name: string;
  revision: number;
  members: string[];
};
export type Commodity = {
  id: string;
  name: string;
  revision: number;
  unit: string;
};
export type Industry = Omit<Commodity, "unit"> & {
  locationId: string;
  produces: string[];
  consumes: string[];
};
export type Layout = {
  commodities: Commodity[];
  industries: Industry[];
  consists: Consist[];
  locations: Place[];
  tracks: Track[];
  positions: { equipmentId: string; locationId: string; revision: number }[];
};
export const label = (e: Equipment) =>
  [e.kind, e.reportingMark, e.roadNumber].filter(Boolean).join(" ");
export function locationName(layout: Layout, id: string) {
  return layout.locations.find((l) => l.id === id)?.name ?? "Unknown";
}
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

export function Diagram({
  layout,
  select,
}: {
  layout: Layout;
  select: (place: Place) => void;
}) {
  const { locations, tracks } = layout;
  const width = Math.max(...locations.map((l) => l.x)) * 182;
  const height = Math.max(...locations.map((l) => l.y)) * 106;
  const centers = new Map(
    locations.map((l) => [l.id, { x: l.x * 182 - 91, y: l.y * 106 - 53 }]),
  );
  const pairs = new Map<string, number>();
  return (
    <div className="mapWindow" tabIndex={0} aria-label="Track schematic">
      <div className="mapGrid" style={{ width, height }}>
        <svg width={width} height={height} aria-hidden="true">
          {tracks.map((t) => {
            const [first, last] = [t.a, t.b].sort();
            const a = centers.get(first)!,
              b = centers.get(last)!;
            const key = first + last;
            const index = pairs.get(key) ?? 0;
            pairs.set(key, index + 1);
            const offset = (index % 2 ? 1 : -1) * Math.ceil(index / 2) * 60;
            const distance = Math.hypot(b.x - a.x, b.y - a.y);
            const cx = (a.x + b.x) / 2 + (offset * (a.y - b.y)) / distance;
            const cy = (a.y + b.y) / 2 + (offset * (b.x - a.x)) / distance;
            const d =
              "M" +
              a.x +
              " " +
              a.y +
              " Q" +
              cx +
              " " +
              cy +
              " " +
              b.x +
              " " +
              b.y;
            return (
              <g key={t.id}>
                <title>{t.name}</title>
                <path
                  d={d}
                  stroke="#a4adb0"
                  strokeWidth="12"
                  strokeDasharray="2 7"
                />
                <path d={d} stroke="#384452" strokeWidth="7" />
                <path d={d} stroke="#f9f8f4" strokeWidth="3" />
              </g>
            );
          })}
        </svg>
        {locations.map((l) => {
          const c = centers.get(l.id)!;
          const count = layout.positions.filter(
            (p) => p.locationId === l.id,
          ).length;
          return (
            <button
              type="button"
              key={l.id}
              className="node"
              style={{ left: c.x, top: c.y }}
              title={l.name}
              onClick={() => select(l)}
            >
              <strong>{l.name}</strong>
              <span>
                {l.kind} · {count} listed
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function freeCell(locations: Place[]) {
  const used = new Set(locations.map((l) => l.x + "," + l.y));
  for (let y = 1; y <= 100; y++)
    for (let x = 1; x <= 5; x++) if (!used.has(x + "," + y)) return { x, y };
  return { x: 6, y: 1 };
}
export function LayoutEditor({
  layout,
  refresh,
  equipment,
}: {
  layout: Layout;
  refresh: () => Promise<void>;
  equipment: Equipment[];
}) {
  const { locations, tracks } = layout;
  const [place, setPlace] = useState<Place>();
  const [track, setTrack] = useState<Track>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cell = freeCell(locations);
  function editPlace(l?: Place) {
    setPlace(l);
    setError("");
    document
      .getElementById("locationForm")
      ?.scrollIntoView({ block: "center" });
  }
  async function save(resource: string, id: string | undefined, body?: object) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(
        resource + (id ? "/" + id : ""),
        body ?? {},
        body ? (id ? "PUT" : "POST") : "DELETE",
      );
      if (resource === "locations") setPlace(undefined);
      else setTrack(undefined);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      document
        .getElementById("layoutError")
        ?.scrollIntoView({ block: "center" });
    } finally {
      setBusy(false);
    }
  }
  function actions(l: Place | Track, name: string) {
    const isPlace = "x" in l;
    return (
      <div className="actions">
        <button
          disabled={busy}
          aria-label={"Edit " + name}
          onClick={() => {
            if (isPlace) editPlace(l);
            else {
              setTrack(l);
              document
                .getElementById("trackForm")
                ?.scrollIntoView({ block: "center" });
            }
          }}
        >
          <Pencil size={16} />
        </button>
        <button
          disabled={busy}
          className="delete"
          aria-label={"Delete " + name}
          onClick={() => {
            if (
              confirm(
                "Delete " + name + "? Recorded movement history will remain.",
              )
            )
              void save(isPlace ? "locations" : "tracks", l.id);
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>
    );
  }
  return (
    <>
      <h1>Track layout</h1>
      <section className="list">
        <div className="tools">
          <h2>Track schematic</h2>
          <small>
            {locations.length}{" "}
            {locations.length === 1 ? "location" : "locations"} ·{" "}
            {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
          </small>
        </div>
        {locations.length ? (
          <Diagram layout={layout} select={editPlace} />
        ) : (
          <p className="empty">
            Start with a yard and an industry, then connect them with a track.
          </p>
        )}
        <p className="caption">
          Select a location to edit its grid position. Counts reflect manual
          records only. Lines connect at shared endpoints.
        </p>
      </section>
      <div id="layoutError">{error && <p role="alert">{error}</p>}</div>
      <div className="panels">
        <section id="locationForm">
          <h2>{place ? "Edit location" : "Add location"}</h2>
          <form
            className="stack"
            key={place?.id ?? locations.length}
            onSubmit={(e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              void save("locations", place?.id, {
                ...f,
                x: Number(f.x),
                y: Number(f.y),
              });
            }}
          >
            <label>
              Location name
              <input
                name="name"
                placeholder="North Yard"
                maxLength={80}
                defaultValue={place?.name}
                required
              />
            </label>
            <label>
              Location type
              <select name="kind" defaultValue={place?.kind}>
                {[...new Set([...kinds, place?.kind ?? "Yard"])].map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <div className="coords">
              {(["x", "y"] as const).map((k) => (
                <label key={k}>
                  {k === "x" ? "Column" : "Row"}
                  <input
                    type="number"
                    min="1"
                    max="100"
                    name={k}
                    required
                    defaultValue={(place ?? cell)[k]}
                  />
                </label>
              ))}
            </div>
            <div className="actions">
              <button className="primary" disabled={busy}>
                {place ? "Save location" : "Add location"}
              </button>
              {place && (
                <button type="button" onClick={() => setPlace(undefined)}>
                  Cancel
                </button>
              )}
            </div>
          </form>
          {locations.map((l) => (
            <div className="item" key={l.id}>
              <div>
                <strong>{l.name}</strong>
                <div className="meta">
                  {l.kind} · {l.x}, {l.y}
                </div>
                {layout.industries
                  .filter((i) => i.locationId === l.id)
                  .map((i) => (
                    <div key={i.id} className="meta">
                      Serves {i.name}
                    </div>
                  ))}
                {equipment
                  .filter((e) =>
                    layout.positions.some(
                      (p) => p.equipmentId === e.id && p.locationId === l.id,
                    ),
                  )
                  .map((e) => (
                    <div className="meta" key={e.id}>
                      {label(e)}
                    </div>
                  ))}
              </div>
              {actions(l, l.name)}
            </div>
          ))}
        </section>
        <section id="trackForm">
          <h2>{track ? "Edit track" : "Connect locations"}</h2>
          {locations.length < 2 ? (
            <p>Add two locations to define your first connection.</p>
          ) : (
            <form
              className="stack"
              key={track?.id ?? tracks.length}
              onSubmit={(e) => {
                e.preventDefault();
                void save(
                  "tracks",
                  track?.id,
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
              }}
            >
              <label>
                Track name
                <input
                  name="name"
                  defaultValue={track?.name}
                  placeholder="Main line"
                  maxLength={80}
                />
              </label>
              {(["a", "b"] as const).map((k, i) => (
                <label key={k}>
                  Endpoint {k.toUpperCase()}
                  <select name={k} defaultValue={track?.[k] ?? locations[i].id}>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="actions">
                <button className="primary" disabled={busy}>
                  {track ? "Save track" : "Add track"}
                </button>
                {track && (
                  <button type="button" onClick={() => setTrack(undefined)}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          )}
          {tracks.map((t) => (
            <div className="item" key={t.id}>
              <div>
                <strong>{t.name || "Track"}</strong>
                <div className="meta">
                  {locationName(layout, t.a)} ↔ {locationName(layout, t.b)}
                </div>
              </div>
              {actions(t, t.name || "track")}
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
