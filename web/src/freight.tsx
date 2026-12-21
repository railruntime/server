import { useState, useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { label, locationName, type Layout } from "./layout";
import type { Equipment } from "./main";
import { request } from "./request";
import "./freight.css";

type Capacity = {
  carId: string;
  commodityId: string;
  capacity: number;
  loadMinutes: number;
  unloadMinutes: number;
};
type Order = {
  id: number;
  carId: string;
  cargo: string;
  supplier: string;
  customer: string;
  pickup: string;
  dropoff: string;
  stage: "assigned" | "loading" | "loaded" | "unloading";
  remaining: number;
};
type Receipt = {
  id: number;
  car: string;
  cargo: string;
  origin: string;
  destination: string;
  date: string;
};
export type Board = {
  auto: boolean;
  orders: Order[];
  capacities: Capacity[];
  receipts: Receipt[];
};
type Props = {
  defaults: Pick<
    import("./settings").Railroad,
    "loadMinutes" | "unloadMinutes"
  >;
  layout: Layout;
  equipment: Equipment[];
  move: (car: string) => void;
  clock: () => void;
  refresh: () => Promise<void>;
};
const steps = {
  assigned: ["Start loading", "load"],
  loading: ["Confirm loaded", "depart"],
  loaded: ["Start unloading", "unload"],
  unloading: ["Confirm delivery", "deliver"],
};
export function Freight({
  defaults,
  layout,
  equipment,
  move,
  clock,
  refresh,
}: Props) {
  const [board, setBoard] = useState<Board>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [carId, setCar] = useState("");
  const [commodityId, setCommodity] = useState("");
  const sequence = useRef(0);
  const cars = equipment.filter(
    (e) =>
      !["locomotive", "caboose", "passenger car"].includes(
        e.kind.toLowerCase(),
      ),
  );
  const carName = (id: string) => {
    const e = equipment.find((e) => e.id === id);
    return e ? label(e) : "Unknown car";
  };
  const commodity = (id: string) => layout.commodities.find((c) => c.id === id);
  async function load() {
    const n = ++sequence.current;
    try {
      const result = await request<Board>("freight");
      if (n === sequence.current) setBoard(result);
    } catch (e) {
      if (n === sequence.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  const live = board?.auto || board?.orders.some((o) => o.remaining > 0);
  useEffect(() => {
    if (!live || busy) return;
    const timer = setInterval(() => void load(), 2500);
    return () => clearInterval(timer);
  }, [live, busy]);
  async function write(payload: object, capacity = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    sequence.current++;
    try {
      const result = await request<{ created: number }>(
        capacity ? "freight/capacity" : "freight",
        payload,
        capacity ? "PUT" : "POST",
      );
      if (capacity) {
        setCar("");
        setCommodity("");
        setMessage("Car capacity updated.");
      } else if ("action" in payload && payload.action === "generate") {
        setMessage(
          result.created
            ? "New car assignments: " + result.created
            : "No new assignments. Check enabled inventories, demand, distinct service points and available cars.",
        );
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  }
  const profile = board?.capacities.find(
    (k) => k.carId === carId && k.commodityId === commodityId,
  );
  const assigned = (id: string) => board?.orders.some((o) => o.carId === id);
  return (
    <>
      <h1>Freight</h1>
      <p>
        Plan carloads from available supply and low stock. Verify the route
        yourself and record each physical move separately.
      </p>
      {error && <p role="alert">{error}</p>}
      {!board && !error && <section>Loading assignments…</section>}
      <div className="dispatchBar">
        <button
          disabled={!board || busy}
          onClick={() => write({ action: "generate" })}
        >
          Generate orders
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            setMessage("");
            setError("");
            void refresh();
            void load();
          }}
        >
          Refresh
        </button>
        {board && (
          <label className="clear">
            <input
              type="checkbox"
              disabled={busy}
              checked={board.auto}
              onChange={(e) =>
                write({ action: e.target.checked ? "enable" : "disable" })
              }
            />
            Generate on clock advances
          </label>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {board && (
        <>
          <section className="jobs">
            <h2>
              Switching list <em>{board.orders.length}</em>
            </h2>
            {!board.orders.length && (
              <div className="meta">
                No active orders. Configure compatible freight cars below and
                enable inventories in Economy.
              </div>
            )}
            {board.orders.map((o) => {
              const current =
                layout.positions.find((p) => p.equipmentId === o.carId)
                  ?.locationId ?? "";
              const pickup = o.stage === "assigned" || o.stage === "loading";
              const destination = pickup ? o.pickup : o.dropoff;
              const spot = locationName(layout, destination);
              const train = layout.consists.find((c) =>
                c.members.includes(o.carId),
              );
              const [action, code] = steps[o.stage];
              return (
                <article className="job" key={o.id}>
                  <b>
                    Order #{o.id} · {o.stage}
                  </b>
                  <h3>
                    {carName(o.carId)} · {o.cargo}
                  </h3>
                  <div className="itinerary">
                    <div>
                      {o.supplier}
                      <div className="meta">
                        {locationName(layout, o.pickup)}
                      </div>
                    </div>
                    <ArrowRight size={18} />
                    <div>
                      {o.customer}
                      <div className="meta">
                        {locationName(layout, o.dropoff)}
                      </div>
                    </div>
                  </div>
                  <div className="meta">
                    Last recorded at {locationName(layout, current)}
                    {train ? " · " + train.name : ""}
                  </div>
                  <div className="actions dispatchBar">
                    {current !== destination ? (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => move(o.carId)}
                      >
                        Record{" "}
                        {train
                          ? train.name
                          : pickup
                            ? "empty car"
                            : "loaded car"}{" "}
                        at {spot}
                      </button>
                    ) : o.remaining > 0 ? (
                      <button className="primary" onClick={clock}>
                        {o.remaining} simulated min left · Open clock
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => write({ action: code, id: o.id })}
                      >
                        {action}
                      </button>
                    )}
                    {pickup && (
                      <button
                        className="delete"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              "Cancel order #" + o.id + " and release the car?",
                            )
                          )
                            void write({ action: "cancel", id: o.id });
                        }}
                      >
                        Cancel order
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
          <section className="compat">
            <h2>Car capacities</h2>
            <p className="meta">
              Add one entry for each commodity a car can carry. Handling times
              use simulated minutes.
            </p>
            {!cars.length || !layout.commodities.length ? (
              <p>
                Add a freight car in Roster and a commodity in Industries first.
              </p>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void write(
                    {
                      carId,
                      commodityId,
                      capacity: Number(f.get("capacity")),
                      loadMinutes: Number(f.get("loadMinutes")),
                      unloadMinutes: Number(f.get("unloadMinutes")),
                    },
                    true,
                  );
                }}
              >
                <div className="coords">
                  <label>
                    Freight car
                    <select
                      name="car"
                      value={carId}
                      required
                      onChange={(e) => setCar(e.target.value)}
                    >
                      <option value="" disabled>
                        Select a car
                      </option>
                      {cars.map((e) => (
                        <option
                          key={e.id}
                          value={e.id}
                          disabled={assigned(e.id)}
                        >
                          {label(e)} · {e.id.slice(0, 6)}
                          {assigned(e.id) ? " · Assigned" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Commodity
                    <select
                      name="commodity"
                      value={commodityId}
                      required
                      onChange={(e) => setCommodity(e.target.value)}
                    >
                      <option value="" disabled>
                        Select commodity
                      </option>
                      {layout.commodities.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="fields" key={carId + commodityId}>
                  <label>
                    Capacity ({commodity(commodityId)?.unit ?? "units"})
                    <input
                      name="capacity"
                      type="number"
                      step="0.001"
                      min="0.001"
                      max="1000000000"
                      required
                      defaultValue={profile?.capacity}
                    />
                  </label>
                  <label>
                    Loading minutes
                    <input
                      name="loadMinutes"
                      type="number"
                      min="0"
                      max="525600"
                      required
                      defaultValue={
                        profile?.loadMinutes ?? defaults.loadMinutes
                      }
                    />
                  </label>
                  <label>
                    Unloading minutes
                    <input
                      name="unloadMinutes"
                      type="number"
                      min="0"
                      max="525600"
                      required
                      defaultValue={
                        profile?.unloadMinutes ?? defaults.unloadMinutes
                      }
                    />
                  </label>
                </div>
                <button disabled={busy || assigned(carId)}>
                  Save capacity
                </button>
              </form>
            )}
            {board.capacities.map((k) => (
              <div className="item" key={k.carId + k.commodityId}>
                <div>
                  <strong>{carName(k.carId)}</strong> · {k.capacity}{" "}
                  {commodity(k.commodityId)?.unit}{" "}
                  {commodity(k.commodityId)?.name}
                  <div className="meta">
                    Load {k.loadMinutes} min · Unload {k.unloadMinutes} min
                  </div>
                </div>
                <div className="actions">
                  <button
                    disabled={busy || assigned(k.carId)}
                    onClick={() => {
                      setCar(k.carId);
                      setCommodity(k.commodityId);
                      document.querySelector(".compat")?.scrollIntoView();
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="delete"
                    disabled={busy || assigned(k.carId)}
                    onClick={() => {
                      if (confirm("Remove this car and commodity pairing?"))
                        void write({ ...k, remove: true }, true);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </section>
          {board.receipts.length > 0 && (
            <section>
              <h2>Recent deliveries</h2>
              {board.receipts.map((r) => (
                <article className="event" key={r.id}>
                  <div>
                    <strong>
                      #{r.id} · {r.car} · {r.cargo}
                    </strong>
                    <time>{r.date}</time>
                  </div>
                  <div className="route">
                    {r.origin} → {r.destination}
                  </div>
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </>
  );
}
