import { useChanges } from "./live";
import { Button, RefreshButton, PageHeading } from "./ui";
import { useEffect, useState } from "react";
import type { Equipment } from "./main";
import { label, locationName, type Layout } from "./layout";
import { request } from "./request";
export type Movement = {
  seq: number;
  consistName: string;
  equipmentId: string;
  label: string;
  origin: string;
  destination: string;
  source: string;
  note: string;
  recordedAt: string;
  recordedBy: string;
};

function Journal({ filter }: { filter: string }) {
  const [events, setEvents] = useState<Movement[]>([]);
  const [more, setMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [retryLatest, setRetryLatest] = useState(false);
  async function load(latest = false) {
    const params = new URLSearchParams();
    if (filter) params.set("equipmentId", filter);
    if (!latest && events.length)
      params.set("before", String(events[events.length - 1].seq));
    setLoading(true);
    setError("");
    try {
      const chunk = await request<Movement[]>("movements?" + params);
      // Preserve expanded history if the newest page overlaps it.
      const overlap =
        latest && events.length
          ? chunk.findIndex((row) => row.seq === events[0].seq)
          : -1;
      if (overlap >= 0) {
        setEvents([...chunk.slice(0, overlap), ...events]);
      } else {
        setEvents(latest ? chunk : [...events, ...chunk]);
        setMore(chunk.length === 50);
      }
      setRetryLatest(false);
    } catch (e) {
      setRetryLatest(latest);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useChanges(["railroad"], () => void load(true), loading);
  useEffect(() => {
    void load();
  }, []);
  return (
    <>
      {events.map((event) => (
        <article className="event" key={event.seq}>
          <div>
            <strong>
              {event.label}
              {event.consistName && " · " + event.consistName}
            </strong>
            <time dateTime={event.recordedAt}>
              {new Date(event.recordedAt).toLocaleString()}
              {event.recordedBy && " · " + event.recordedBy}
            </time>
          </div>
          <div className="route">
            {event.origin} → {event.destination}
          </div>
          {event.note && <p>{event.note}</p>}
        </article>
      ))}
      {!loading && !error && !events.length && (
        <p className="empty">No moves recorded yet.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p>Loading history…</p>
      ) : (
        (more || error) && (
          <Button onClick={() => void load(retryLatest)}>
            {error ? "Retry" : "Older movements"}
          </Button>
        )
      )}
    </>
  );
}
type Props = {
  viewer?: boolean;
  layout: Layout;
  equipment: Equipment[];
  selected: string;
  select: (id: string) => void;
  refresh: () => Promise<void>;
  showLayout: () => void;
};
export function Movements({
  viewer,
  layout,
  equipment,
  selected,
  select,
  refresh,
  showLayout,
}: Props) {
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);

  const [all, setAll] = useState(!selected);
  const item = equipment.find((e) => e.id === selected);
  const train = layout.consists.find((c) => c.members.includes(selected));
  const pos = layout.positions.find((p) => p.equipmentId === selected);
  const filter = all ? "" : selected;
  async function record(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (train || !pos || !item || busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const choice = data.get("destination");
    if (!choice || choice === "choose") {
      setError("Choose a destination.");
      return;
    }
    const destination = choice === "unknown" ? "" : String(choice);
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await request("movements", {
        equipmentId: selected,
        destination,
        revision: pos.revision,
        note: data.get("note"),
      });
      form.reset();
      setSaved(
        label(item) + " recorded at " + locationName(layout, destination) + ".",
      );
      setVersion((v) => v + 1);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (viewer)
    return (
      <>
        <PageHeading
          title="Movements"
          description="Recorded positions do not establish track occupancy."
        />
        <section className="movements">
          <h2>Movement history</h2>
          <Journal filter="" />
        </section>
      </>
    );
  return (
    <>
      <PageHeading
        title="Movements"
        description="Record where you placed equipment. Manual entries do not indicate live track occupancy or control trains."
      />
      <div className="panels movements">
        <section>
          <h2>Record a move</h2>
          {!equipment.length ? (
            <a href="#/roster">Add equipment to the roster first</a>
          ) : !layout.locations.length ? (
            <>
              <p>Define a location before recording your first move.</p>
              <Button onClick={showLayout}>Open track layout</Button>
            </>
          ) : (
            <form className="stack" onSubmit={record}>
              <label>
                Equipment
                <select
                  value={selected}
                  disabled={busy}
                  required
                  onChange={(e) => {
                    select(e.target.value);
                    setAll(!e.target.value);
                    setError("");
                    setSaved("");
                  }}
                >
                  <option value="">Select equipment</option>
                  {equipment.map((e) => (
                    <option value={e.id} key={e.id}>
                      {label(e)} · {e.id.slice(0, 6)}
                    </option>
                  ))}
                </select>
              </label>
              {train && (
                <div className="meta">
                  Assigned to {train.name}. Use Consists to move the group or
                  detach this member.
                </div>
              )}
              {pos && (
                <div className="last">
                  Last recorded{" "}
                  <strong>{locationName(layout, pos.locationId)}</strong>
                </div>
              )}
              <label>
                Destination
                <select
                  key={selected + "-" + pos?.revision}
                  name="destination"
                  disabled={!!train || !pos || busy}
                  defaultValue="choose"
                  required
                >
                  <option value="choose" disabled>
                    Choose destination
                  </option>
                  {layout.locations.map((l) => (
                    <option
                      key={l.id}
                      disabled={l.id === pos?.locationId}
                      value={l.id}
                    >
                      {l.name} · {l.kind}
                    </option>
                  ))}
                  {pos?.locationId && (
                    <option value="unknown">Unknown · clear location</option>
                  )}
                </select>
              </label>
              <label>
                Movement note
                <textarea
                  name="note"
                  key={selected}
                  rows={3}
                  maxLength={500}
                  placeholder="Optional switching or correction details"
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                disabled={!!train || !pos || busy}
              >
                Record move
              </Button>
            </form>
          )}
          {saved && <p role="status">{saved}</p>}
          {error && <p role="alert">{error}</p>}
        </section>
        <section>
          <h2>Movement history</h2>
          <div className="historyTools">
            <label>
              Show
              <select
                value={filter ? "selected" : "all"}
                onChange={(e) => setAll(e.target.value === "all")}
              >
                <option value="all">All equipment</option>
                {item && <option value="selected">{label(item)}</option>}
              </select>
            </label>
            <RefreshButton
              disabled={busy}
              onClick={() => {
                void refresh();
                setVersion((v) => v + 1);
                setError("");
                setSaved("");
              }}
            />
          </div>
          <Journal key={filter + "-" + version} filter={filter} />
        </section>
      </div>
    </>
  );
}
