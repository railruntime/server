import { BoardButton } from "./board";
import { Planner } from "./schematic";
import { Button, PageHeading } from "./ui";
import { useState } from "react";
import { request } from "./request";
import type { Equipment } from "./main";
import { Pencil, Trash2 } from "lucide-react";

import {
  newTrack,
  label,
  locationName,
  type Layout,
  type Track,
  type Place,
} from "./layoutModel";
export * from "./layoutModel";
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
  const [coordinates, setCoordinates] = useState<{ x: string; y: string }>();
  const [track, setTrack] = useState<Track>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [locationForm, setLocationForm] = useState(0);
  const cell = freeCell(locations);
  const line =
    track ?? newTrack(locations[0]?.id ?? "", locations[1]?.id ?? "");
  function changeCoordinate(key: "x" | "y", value: string) {
    const next = {
      ...(coordinates ?? { x: String(cell.x), y: String(cell.y) }),
      [key]: value,
    };
    setCoordinates(next);
    if (!place) return;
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
        setCoordinates(undefined);
        if (body) setLocationForm((n) => n + 1);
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
      <PageHeading title="Track layout">
        <BoardButton layout={layout} equipment={equipment} />
      </PageHeading>
      <Planner
        equipment={equipment}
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
            key={place?.id ?? "new-" + locationForm}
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
                    value={coordinates?.[k] ?? cell[k]}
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
                <Button
                  disabled={busy}
                  onClick={() => {
                    setPlace(undefined);
                    setCoordinates(undefined);
                  }}
                >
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
              onSubmit={(e) => {
                e.preventDefault();
                const { id, ...body } = line;
                void save("tracks", id, body);
              }}
            >
              <label>
                Track name
                <input
                  name="name"
                  value={line.name}
                  onChange={(e) => setTrack({ ...line, name: e.target.value })}
                  placeholder="Main line"
                  maxLength={80}
                />
              </label>
              {(["a", "b"] as const).map((k) => (
                <label key={k}>
                  Endpoint {k.toUpperCase()}
                  <select
                    name={k}
                    value={line[k]}
                    onChange={(e) => setTrack({ ...line, [k]: e.target.value })}
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <div className="lineOptions">
                <label>
                  Rail color
                  <input
                    name="color"
                    type="color"
                    value={line.color}
                    onChange={(e) =>
                      setTrack({ ...line, color: e.target.value })
                    }
                  />
                </label>
                <label>
                  Curve <output>{line.bend}</output>
                  <input
                    type="range"
                    min="-100"
                    max="100"
                    name="bend"
                    value={line.bend}
                    onChange={(e) =>
                      setTrack({ ...line, bend: e.target.valueAsNumber })
                    }
                  />
                </label>
                <Button onClick={() => setTrack({ ...line, bend: 0 })}>
                  Reset curve
                </Button>
              </div>
              <label className="clear">
                <input
                  name="showLabel"
                  type="checkbox"
                  checked={line.showLabel}
                  onChange={(e) =>
                    setTrack({ ...line, showLabel: e.target.checked })
                  }
                />
                Show track name on schematic
              </label>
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
                <strong>
                  <i className="railSwatch" style={{ background: t.color }} />
                  {t.name || "Track"}
                </strong>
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
