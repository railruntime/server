import { useState, useRef, useEffect } from "react";
import {
  ArrowRight,
  Maximize2,
  Minimize2,
  MapPin,
  TrainFront,
  Clock3,
  Users,
} from "lucide-react";
import { useContext } from "react";
import { NetworkContext, onNetwork } from "./network";
import { BoardMap } from "./board";
import { useSnapshot } from "./snapshot";
import { Button, PageHeading, RefreshButton } from "./ui";
import { label, locationName } from "./layoutModel";
import { atLocation, nextWork } from "./dispatchModel";
import type { Identity } from "./accounts";
import "./dispatcher.css";

type Props = {
  economyId: string;
  identity: Identity;
  openOrder: (id: number) => void;
};

export function Dispatcher({ economyId, identity, openOrder }: Props) {
  const network = useContext(NetworkContext);
  const { data, failed, update } = useSnapshot(economyId);
  const [place, setPlace] = useState("");
  const [owner, setOwner] = useState("");
  const [order, setOrder] = useState<number>();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const map = useRef<HTMLElement>(null);
  const work = useRef<HTMLElement>(null);
  const viewer = identity.role === "viewer";
  useEffect(() => {
    if (!expanded) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);
  const refresh = <RefreshButton onClick={() => void update()} />;
  if (!data)
    return (
      <section>
        {failed ? (
          <div role="alert">Could not load dispatcher. {refresh}</div>
        ) : (
          "Loading dispatcher…"
        )}
      </section>
    );
  const {
    layout,
    board,
    roster,
    moves,
    updated,
    economy: { clock },
  } = data;
  const { equipment } = roster;
  const { orders, crew } = board;
  const at = new Map(
    layout.positions.map((p) => [p.equipmentId, p.locationId]),
  );
  const items = new Map(equipment.map((e) => [e.id, e]));
  const trains = new Map(
    layout.consists.flatMap((c) =>
      c.members.map((id) => [id, c.name] as const),
    ),
  );
  const names = new Map(layout.locations.map((p) => [p.id, p.name]));
  const here = names.has(place) || place === "unknown" ? place : "";
  const crewFilter = crew.includes(owner) || owner === "*" ? owner : "";
  const current = (id: string) => at.get(id) || "";
  const car = (id: string) => {
    const e = items.get(id);
    return e ? label(e) : "Unlisted equipment";
  };
  const unknown = equipment.filter((e) => !current(e.id)).length;
  const visible = orders.filter(
    (o) =>
      atLocation(o, current(o.carId), here) &&
      (!crewFilter || (crewFilter === "*" ? !o.owner : o.owner === crewFilter)),
  );
  const selected = visible.find((o) => o.id === order);
  const pins: Record<string, string> = {};
  if (selected) {
    pins[selected.pickup] = "Pickup";
    pins[selected.dropoff] = "Delivery";
    const last = current(selected.carId);
    if (last) pins[last] = pins[last] ? pins[last] + " · Car" : "Car";
  }
  const positioned = equipment
    .filter(
      (e) =>
        (!here ||
          (here === "unknown" ? !current(e.id) : current(e.id) === here)) &&
        [car(e.id), trains.get(e.id), names.get(current(e.id))]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        (trains.get(a.id) || "").localeCompare(trains.get(b.id) || "") ||
        car(a.id).localeCompare(car(b.id), undefined, { numeric: true }),
    );
  function location(id: string) {
    setPlace(id);
    setOrder(undefined);
    setQuery("");
  }
  function filter(value: string) {
    setOwner(value);
    setOrder(undefined);
  }
  function inspect(id: number) {
    setOrder(id === order ? undefined : id);
    if (window.matchMedia("(max-width: 900px)").matches && id !== order)
      map.current?.scrollIntoView({ block: "start" });
  }
  return (
    <div className={"dispatcher" + (expanded ? " deskExpanded" : "")}>
      <PageHeading title="Dispatcher">
        <span className="text-xs text-slate-600">
          Updated {updated.toLocaleTimeString()}
        </span>
        {refresh}
        <Button aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          {expanded ? "Exit focus" : "Focus mode"}
        </Button>
      </PageHeading>
      {failed && (
        <p role="alert">
          Refresh failed. Showing the last successful snapshot.
        </p>
      )}
      <div className="deskStrip">
        <a href="#/sessions">
          <Users size={16} />
          {board.sessionName || (clock ? "No active session" : "Sessions")}
        </a>
        <span>
          <Clock3 size={16} />
          {clock ? (
            <>
              {clock.date.replace("T", " ").slice(0, 16)} ·{" "}
              {clock.running ? clock.multiplier + "×" : "Paused"}
            </>
          ) : (
            "No economy"
          )}
        </span>
        <span>
          {orders.length} open · {orders.filter((o) => !o.owner).length}{" "}
          unclaimed
          {board.trips.some((t) => !t.collected) &&
            " · " +
              board.trips.filter((t) => !t.collected).length +
              " transferring"}
        </span>
      </div>
      <div className="deskGrid">
        <section className="deskMap" ref={map}>
          <div className="deskHeading">
            <h2>Layout and trains</h2>
            <select
              aria-label="Filter by location"
              value={here}
              onChange={(e) => location(e.target.value)}
            >
              <option value="">All locations</option>
              <option value="unknown">Unknown ({unknown})</option>
              {layout.locations
                .filter((p) => p.layoutId === network)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </div>
          {
            <BoardMap
              dispatch={viewer ? "view" : "operate"}
              layout={onNetwork(layout, network)}
              equipment={equipment}
              id={here}
              select={location}
              pins={pins}
            />
          }
          {selected && (
            <div className="deskFocus">
              <div>
                <strong>
                  #{selected.id} · {car(selected.carId)}
                </strong>
                <div>
                  {locationName(layout, selected.pickup)} →{" "}
                  {locationName(layout, selected.dropoff)}
                </div>
                <div>
                  Car recorded at{" "}
                  {locationName(layout, current(selected.carId))}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {!viewer && (
                  <Button
                    variant="primary"
                    onClick={() => openOrder(selected.id)}
                  >
                    Open order <ArrowRight size={15} />
                  </Button>
                )}
                <Button onClick={() => setOrder(undefined)}>Clear order</Button>
              </div>
            </div>
          )}
          <div className="deskNote">
            Pins show manual records. Trains and detectors are simulated. Verify
            actual occupancy and clearance on the railroad.
          </div>
        </section>
        <div className="grid gap-3.5 min-w-0">
          <section className="deskWork" ref={work}>
            <div className="deskHeading">
              <h2>
                Work list <em>{visible.length}</em>
              </h2>
              <select
                aria-label="Filter by crew"
                value={crewFilter}
                onChange={(e) => filter(e.target.value)}
              >
                <option value="">All crew</option>
                <option value="*">Unclaimed</option>
                {crew.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            {(here || crewFilter) && (
              <div className="deskFilters">
                <span>
                  {here === "unknown" ? "Unknown positions" : names.get(here)}
                  {here && crewFilter ? " · " : ""}
                  {crewFilter === "*" ? "Unclaimed" : crewFilter}
                </span>
                <button
                  onClick={() => {
                    location("");
                    filter("");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
            <div className="jobQueue">
              {!visible.length && (
                <div className="p-4 text-sm">
                  {orders.length
                    ? "No matching orders."
                    : "No open freight orders."}{" "}
                  {!viewer && <a href="#/freight">Open Freight</a>}
                </div>
              )}
              {visible.map((o) => {
                const position = current(o.carId);
                const next = nextWork(o, position);
                const unavailable = items.get(o.carId)?.outOfService;
                return (
                  <button
                    key={o.id}
                    aria-pressed={selected?.id === o.id}
                    className="deskJob"
                    onClick={() => inspect(o.id)}
                  >
                    <span className="flex flex-wrap justify-between gap-1">
                      <span className="font-mono">
                        #{o.id} · {o.owner || "Unclaimed"}
                      </span>
                      <span
                        className="deskStage"
                        data-ready={next.status === "Ready"}
                      >
                        {next.status === "Ready" ? "Ready to confirm" : o.stage}
                      </span>
                    </span>
                    <strong>
                      {car(o.carId)} · {o.cargo}
                    </strong>
                    <span>
                      {o.supplier} → {o.customer}
                    </span>
                    <span className="text-xs text-slate-600">
                      {trains.get(o.carId) || "Single car"} ·{" "}
                      {names.get(position) || "Position unknown"}
                    </span>
                    <span className="deskNext">
                      {unavailable
                        ? "Out of service · Review order"
                        : next.action}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
          <section>
            {" "}
            <div className="deskHeading">
              <h2>Session crew</h2>
              <a href="#/sessions">Session history</a>
            </div>
            {!crew.length && (
              <div className="p-4 text-sm">No active session.</div>
            )}
            {crew.map((name) => (
              <button
                key={name}
                className="crewRow"
                aria-pressed={crewFilter === name}
                onClick={() => {
                  filter(name === crewFilter ? "" : name);
                  work.current?.scrollIntoView({ block: "nearest" });
                }}
              >
                <strong>
                  {name}
                  {name === identity.username ? " (you)" : ""}
                </strong>
                <span>
                  {orders.filter((o) => o.owner === name).length} open
                </span>
              </button>
            ))}
          </section>
        </div>
      </div>
      <div className="deskGrid">
        <section>
          <div className="deskHeading">
            <h2>
              Equipment <em>{positioned.length}</em>
            </h2>
            <input
              type="search"
              aria-label="Find equipment or consist"
              placeholder="Find car, train or location"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="deskRoster">
            {!positioned.length && (
              <div className="p-4 text-sm">No matching equipment.</div>
            )}
            {positioned.map((e) => {
              const id = current(e.id) || "unknown";
              return (
                <div className="deskRow" key={e.id}>
                  <div>
                    <strong>{label(e)}</strong>
                    {trains.has(e.id) && (
                      <div className="flex items-center gap-1 text-slate-600">
                        <TrainFront size={14} />
                        {trains.get(e.id)}
                      </div>
                    )}
                    {e.outOfService && (
                      <div className="text-red-800">Out of service</div>
                    )}
                  </div>
                  <button
                    aria-pressed={here === id}
                    onClick={() => {
                      location(here === id ? "" : id);
                      map.current?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    <MapPin size={14} />
                    {names.get(id) || "Unknown"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
        <section>
          <div className="deskHeading">
            <h2>Latest moves</h2>
            <a href="#/movements">History</a>
          </div>
          {!moves.length && (
            <div className="p-4 text-sm">No moves recorded.</div>
          )}
          {moves.slice(0, 4).map((m) => (
            <div className="deskRow" key={m.seq}>
              <div>
                <strong>{m.label}</strong>
                <div>
                  {m.origin} → {m.destination}
                </div>
                <div className="text-xs text-slate-600">
                  {m.recordedBy && m.recordedBy + " · "}
                  {new Date(m.recordedAt).toLocaleString()}
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
