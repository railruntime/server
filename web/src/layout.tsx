import { Planner } from "./schematic";
import { Button, PageHeading } from "./ui";
import { useState } from "react";
import { request } from "./request";
import type { Equipment } from "./main";
import { Pencil, Trash2 } from "lucide-react";

export type Place = {
  id: string;
  name: string;
  kind: string;
  x: number;
  y: number;
};
export type Track = { id: string; name: string; a: string; b: string };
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

function freeCell(locations: Place[]) {
  const used = new Set(locations.map((l) => l.x + "," + l.y));
  for (let y = 1; y <= 100; y++)
    for (let x = 1; x <= 5; x++) if (!used.has(x + "," + y)) return { x, y };
  for (let y = 1; y <= 100; y++)
    for (let x = 6; x <= 100; x++) if (!used.has(x + "," + y)) return { x, y };
  return { x: 1, y: 1 };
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
  const [coordinates, setCoordinates] = useState({ x: "", y: "" });
  const [track, setTrack] = useState<Track>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cell = freeCell(locations);
  function changeCoordinate(key: "x" | "y", value: string) {
    if (!place) return;
    const next = { ...coordinates, [key]: value };
    setCoordinates(next);
    const x = Number(next.x),
      y = Number(next.y);
    if ([x, y].every((n) => Number.isInteger(n) && n >= 1 && n <= 100))
      setPlace({ ...place, x, y });
  }
  function editTrack(t: Track) {
    setTrack(t);
    setError("");
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>("#trackForm input")?.focus(),
    );
  }
  function editPlace(l: Place) {
    setPlace(l);
    setCoordinates({ x: String(l.x), y: String(l.y) });
    setError("");
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>("#locationForm input")?.focus(),
    );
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
      if (resource === "locations") {
        setPlace(undefined);
        if (!body && (track?.a === id || track?.b === id)) setTrack(undefined);
      } else setTrack(undefined);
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
        <Button
          disabled={busy}
          aria-label={"Edit " + name}
          onClick={() => {
            if (isPlace) editPlace(l);
            else editTrack(l);
          }}
        >
          <Pencil size={16} />
        </Button>
        <Button
          disabled={busy}
          variant="danger"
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
        </Button>
      </div>
    );
  }
  return (
    <>
      <PageHeading title="Track layout" />
      <Planner
        layout={layout}
        place={place}
        track={track}
        busy={busy}
        onPlace={editPlace}
        onTrack={editTrack}
      />
      <div id="layoutError">{error && <p role="alert">{error}</p>}</div>
      <div className="panels">
        <section id="locationForm">
          <h2>{place?.id ? "Edit location" : "Add location"}</h2>
          <form
            className="stack"
            key={place?.id ?? "new-" + locations.length}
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
                    value={place ? coordinates[k] : undefined}
                    defaultValue={place ? undefined : cell[k]}
                    onChange={(e) => changeCoordinate(k, e.target.value)}
                  />
                </label>
              ))}
            </div>
            <div className="actions">
              <Button type="submit" variant="primary" disabled={busy}>
                {place?.id ? "Save location" : "Add location"}
              </Button>
              {place && (
                <Button disabled={busy} onClick={() => setPlace(undefined)}>
                  Cancel
                </Button>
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
          <h2>{track?.id ? "Edit track" : "Connect locations"}</h2>
          {locations.length < 2 ? (
            <p>Add two locations to define your first connection.</p>
          ) : (
            <form
              className="stack"
              key={track?.id ?? "new-" + tracks.length}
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
                  <select
                    name={k}
                    value={track?.[k]}
                    defaultValue={track ? undefined : locations[i].id}
                    onChange={(e) => {
                      if (track) setTrack({ ...track, [k]: e.target.value });
                    }}
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="actions">
                <Button type="submit" variant="primary" disabled={busy}>
                  {track?.id ? "Save track" : "Add track"}
                </Button>
                {track && (
                  <Button disabled={busy} onClick={() => setTrack(undefined)}>
                    Cancel
                  </Button>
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
