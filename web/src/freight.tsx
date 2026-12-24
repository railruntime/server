import { Deadline } from "./contracts";
import { freightWarnings, type SidingUsage } from "./siding";
import { Transfers, SendCargo, type Trip, type Link } from "./transfers";
import { stepIndex } from "./dispatchModel";
import { useChanges } from "./live";
import { Button, RefreshButton, PageHeading, MinutesField } from "./ui";
import { useState, useEffect, useRef } from "react";
import { ArrowRight } from "lucide-react";
import { label, locationName, type Layout } from "./layout";
import type { Equipment } from "./main";
import { inEconomy } from "./economies";
import { request } from "./request";
import "./freight.css";

type Capacity = {
  carId: string;
  commodityId: string;
  capacity: number;
  loadMinutes: number;
  unloadMinutes: number;
};
export type Order = {
  dueIn?: number;
  latePercent: number;
  emptyFrom?: string;
  spot: string;
  transloaded: boolean;
  owner: string;
  claimId: number;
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
  railFee?: string;
  railCost?: string;
  lateMinutes?: number;
  discount: string;
  id: number;
  car: string;
  cargo: string;
  origin: string;
  destination: string;
  date: string;
};
export type Board = {
  sidings: SidingUsage[];
  locals: import("./localFreight").LocalPlan[];
  links: Link[];
  trips: Trip[];
  transferCost: number;
  crew: string[];
  sessionId: number;
  sessionName: string;
  auto: boolean;
  orders: Order[];
  capacities: Capacity[];
  receipts: Receipt[];
};
export type WorkFilter = "all" | "mine" | "open";
export type FreightRun = {
  economyId: string;
  orderId: number;
  consistId: string;
  carId: string;
  carLabel: string;
};
type Props = {
  openWorkspace: (id: number) => void;
  openCab: (run: FreightRun) => void;
  economyId: string;
  focusOrder?: number;
  identity: import("./accounts").Identity;
  filter: WorkFilter;
  setFilter: (filter: WorkFilter) => void;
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
export const steps = {
  assigned: ["Start loading", "load"],
  loading: ["Confirm loaded", "depart"],
  loaded: ["Start unloading", "unload"],
  unloading: ["Confirm delivery", "deliver"],
};
export function pendingSetout(board: Board, layout: Layout, order: Order) {
  const train = layout.consists.find((c) => c.members.includes(order.carId));
  return (
    train &&
    board.locals
      .find((p) => p.consistId === train.id)
      ?.tasks.some((t) => t.kind === "setout" && t.orderId === order.id)
  );
}
export function HandlingAction({
  order,
  layout,
  board,
  disabled,
  act,
}: {
  order: Order;
  layout: Layout;
  board: Board;
  disabled: boolean;
  act: (action: string, spot: string) => void;
}) {
  const [choice, choose] = useState("");
  const [action, code] = steps[order.stage];
  if (code === "load" && pendingSetout(board, layout, order))
    return <p>Confirm the empty setout in Local switch list before loading.</p>;
  const destination = code === "load" ? order.pickup : order.dropoff;
  const place = layout.locations.find((l) => l.id === destination);
  const spots =
    (code === "load"
      ? place?.loadSpots
      : code === "unload"
        ? place?.unloadSpots
        : []) ?? [];
  const busy = new Set(
    board.orders
      .filter(
        (o) =>
          o.spot &&
          (o.stage === "loading" ? o.pickup : o.dropoff) === destination,
      )
      .map((o) => o.spot),
  );
  const selected = spots.includes(choice) && !busy.has(choice) ? choice : "";
  return (
    <>
      {spots.length > 0 && (
        <label>
          {code === "load" ? "Loading spot" : "Unloading spot"}
          <select
            disabled={disabled}
            value={selected}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">
              {spots.every((n) => busy.has(n))
                ? "All spots busy"
                : "Choose a spot"}
            </option>
            {spots.map((n) => (
              <option key={n} disabled={busy.has(n)} value={n}>
                {n}
                {busy.has(n) ? " · busy" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button
        variant="primary"
        disabled={disabled || (spots.length > 0 && !selected)}
        onClick={() => act(code, selected)}
      >
        {action}
      </Button>
    </>
  );
}
export function Instructions({
  order,
  layout,
  current,
}: {
  order: Order;
  layout: Layout;
  current: string;
}) {
  const next = stepIndex(order, current);
  const instructions = [
    "Spot empty car at " + locationName(layout, order.pickup),
    "Start loading at " + order.supplier,
    "Confirm load after handling" +
      (order.stage === "loading" && order.spot ? " at " + order.spot : ""),
    "Spot loaded car at " + locationName(layout, order.dropoff),
    "Start unloading at " + order.customer,
    "Confirm delivery after handling" +
      (order.stage === "unloading" && order.spot ? " at " + order.spot : ""),
  ];
  return (
    <ol
      aria-label={"Switching steps for order " + order.id}
      className="my-4 grid list-none gap-x-5 gap-y-1 p-0 text-sm sm:grid-flow-col sm:grid-rows-3 sm:grid-cols-2"
    >
      {instructions.map((step, i) => (
        <li
          key={i}
          aria-current={i === next ? "step" : undefined}
          className={
            "flex items-baseline gap-2 py-1 " +
            (i === next ? "font-bold text-rail" : "text-slate-600")
          }
        >
          <span
            className={
              "shrink-0 rounded-sm px-1.5 font-mono " +
              (i === next ? "bg-signal text-rail" : "bg-slate-100")
            }
          >
            {i < next ? "✓" : i + 1}
          </span>
          <span>{step}</span>
        </li>
      ))}
    </ol>
  );
}
export function FreightBrief({
  run,
  layout,
  back,
  blocked,
}: {
  run: FreightRun;
  layout: Layout;
  back: () => void;
  blocked: boolean;
}) {
  const [board, setBoard] = useState<Board>();
  const [failed, fail] = useState(false);
  const sequence = useRef(0);
  async function refresh() {
    const n = ++sequence.current;
    try {
      const result = await request<Board>(inEconomy("freight", run.economyId));
      if (sequence.current === n) {
        setBoard(result);
        fail(false);
      }
    } catch {
      if (sequence.current === n) fail(true);
    }
  }
  useEffect(() => {
    void refresh();
    return () => {
      sequence.current++;
    };
  }, [run.economyId]);
  useChanges(["railroad", "simulation", "freight"], () => void refresh());
  const order = board?.orders.find(
    (o) => o.id === run.orderId && o.carId === run.carId,
  );
  const train = layout.consists.find(
    (c) => c.id === run.consistId && c.members.includes(run.carId),
  );
  const current =
    layout.positions.find((p) => p.equipmentId === run.carId)?.locationId ?? "";
  return (
    <aside
      className="mt-4 border-t border-slate-200 pt-4"
      aria-label="Freight assignment"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          Order #{run.orderId} · {run.carLabel}
          {train && " · " + train.name}
        </strong>
        <Button disabled={blocked} onClick={back}>
          Return to freight
        </Button>
      </div>
      {blocked && (
        <p className="meta">
          Stop and release control before returning to the order.
        </p>
      )}
      {failed ? (
        <p role="alert">
          Could not refresh the order. Check Freight before moving.
        </p>
      ) : !board ? (
        <p>Checking order…</p>
      ) : !order || !train ? (
        <p role="status">
          The order or consist has changed. Check Freight before moving.
        </p>
      ) : (
        <>
          <p>
            {order.cargo} · {order.supplier} → {order.customer} ·{" "}
            {order.owner || "Unclaimed"}
          </p>
          <p className="meta">
            Car last recorded at {locationName(layout, current)}. Record moves
            separately.
          </p>
          <Instructions order={order} layout={layout} current={current} />
        </>
      )}
    </aside>
  );
}

export function Freight({
  openWorkspace,
  openCab,
  economyId,
  focusOrder,
  identity,
  filter,
  setFilter,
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
  const focused = useRef(false);
  useEffect(() => {
    if (!focusOrder || !board || focused.current) return;
    focused.current = true;
    const row = document.getElementById("order-" + focusOrder);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ block: "center" });
    } else setMessage("Order #" + focusOrder + " is no longer active.");
  }, [focusOrder, board]);
  const cars = equipment.filter(
    (e) =>
      !["locomotive", "caboose", "passenger car"].includes(
        e.kind.toLowerCase(),
      ),
  );
  const carName = (id: string) => {
    const e = equipment.find((e) => e.id === id);
    return e
      ? label(e) + (e.outOfService ? " · Out of service" : "")
      : "Unknown car";
  };
  const commodity = (id: string) => layout.commodities.find((c) => c.id === id);
  async function load() {
    const n = ++sequence.current;
    try {
      const result = await request<Board>(inEconomy("freight", economyId));
      if (n === sequence.current) setBoard(result);
    } catch (e) {
      if (n === sequence.current) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useChanges(["railroad", "simulation", "freight"], () => void load(), busy);
  async function write(payload: object, capacity = false) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    sequence.current++;
    try {
      const result = await request<{ created: number }>(
        capacity ? "freight/capacity" : inEconomy("freight", economyId),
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
            : "No new assignments. Check siding space, inventory demand and available cars.",
        );
      }
      await load();
    } catch (e) {
      setError((e as Error).message);
      await load();
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  }
  const profile = board?.capacities.find(
    (k) => k.carId === carId && k.commodityId === commodityId,
  );
  const orders = board?.orders ?? [];
  const warnings = freightWarnings(layout, board?.sidings ?? []);
  const mine = orders.filter((o) => o.owner === identity.username);
  const open = orders.filter((o) => !o.owner);
  const scope = board?.sessionId ? filter : "all";
  const visible = scope === "mine" ? mine : scope === "open" ? open : orders;
  const requests = visible.filter((o) => o.emptyFrom !== undefined);
  const assigned = (id: string) => board?.orders.some((o) => o.carId === id);
  return (
    <>
      <PageHeading
        title="Freight"
        description="Plan carloads from available supply and low stock. Verify the route yourself and record each physical move separately."
      />
      {error && <p role="alert">{error}</p>}
      {!board && !error && <section>Loading assignments…</section>}
      <div className="dispatchBar">
        <Button
          variant="primary"
          disabled={!board || busy}
          onClick={() => write({ action: "generate" })}
        >
          Generate orders
        </Button>
        <RefreshButton
          disabled={busy}
          onClick={() => {
            setMessage("");
            setError("");
            void refresh();
            void load();
          }}
        />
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
          <Transfers
            layout={layout}
            economyId={economyId}
            board={board}
            clock={clock}
            write={write}
            busy={busy}
            equipment={equipment}
            reload={load}
          />
          <section className="jobs">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2>
                Switching list <em>{visible.length}</em>
              </h2>
              {board.sessionId > 0 ? (
                <a href="#/sessions">{board.sessionName}</a>
              ) : (
                <a href="#/sessions">Start a session to claim jobs</a>
              )}
            </div>
            {warnings.length > 0 && (
              <aside
                role="status"
                className="my-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
              >
                <strong>Full sidings · before departures</strong>
                {warnings.map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
                <p>
                  New deliveries wait for space. Cars already at a full supplier
                  can still load. Record departures before generating more
                  orders.
                </p>
              </aside>
            )}
            {board.sessionId > 0 && (
              <div
                className="my-3 flex flex-wrap gap-2"
                role="group"
                aria-label="Filter switching list"
              >
                {(
                  [
                    ["all", "All jobs", orders.length],
                    ["mine", "My jobs", mine.length],
                    ["open", "Unclaimed", open.length],
                  ] as const
                ).map(([key, title, count]) => (
                  <Button
                    key={key}
                    aria-pressed={scope === key}
                    variant={scope === key ? "primary" : "secondary"}
                    onClick={() => setFilter(key)}
                  >
                    {title} ({count})
                  </Button>
                ))}
              </div>
            )}
            {requests.length > 0 && (
              <section
                aria-label="Empty car requests"
                className="my-4 rounded border border-stone-300"
              >
                <h3 className="bg-stone-100 px-3 py-2 text-sm">
                  Empty car requests · {requests.length}
                </h3>
                <ul className="list-none divide-y divide-stone-200 p-0">
                  {requests.map((o) => {
                    const planned = board.locals.find((p) =>
                      p.tasks.some((t) => t.orderId === o.id),
                    );
                    const train = layout.consists.find(
                      (t) => t.id === planned?.consistId,
                    );
                    return (
                      <li
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      >
                        <div>
                          <strong>
                            {carName(o.carId)} · {o.supplier}
                          </strong>
                          <div>
                            {o.emptyFrom
                              ? locationName(layout, o.emptyFrom)
                              : "Locate car first"}{" "}
                            → {locationName(layout, o.pickup)}
                            {train ? " · Planned on " + train.name : ""}
                            {o.owner ? " · " + o.owner : ""}
                          </div>
                        </div>
                        <Button
                          disabled={busy}
                          onClick={() => openWorkspace(o.id)}
                        >
                          Open request #{o.id}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {orders.length > 0 && !visible.length && (
              <p className="meta">
                {scope === "mine"
                  ? "You have no active claims. Choose All jobs to claim an order."
                  : "All jobs have been claimed."}
              </p>
            )}
            {!board.orders.length && (
              <div className="meta">
                No active car assignments. Check siding space, enabled
                inventories and compatible cars.
              </div>
            )}
            {visible.map((o) => {
              const owned = o.owner === identity.username;
              const locked = !!o.owner && !owned;
              const unavailable = equipment.find(
                (e) => e.id === o.carId,
              )?.outOfService;
              const act = (action: string, spot = "") =>
                write({
                  spot,
                  action,
                  id: o.id,
                  claimId: o.claimId,
                  sessionId: board.sessionId,
                });
              const current =
                layout.positions.find((p) => p.equipmentId === o.carId)
                  ?.locationId ?? "";
              const pickup = o.stage === "assigned" || o.stage === "loading";
              const destination = pickup ? o.pickup : o.dropoff;
              const spot = locationName(layout, destination);
              const train = layout.consists.find((c) =>
                c.members.includes(o.carId),
              );
              const power = equipment.filter(
                (e) => e.kind === "Locomotive" && train?.members.includes(e.id),
              );

              return (
                <article
                  className="job"
                  key={o.id}
                  id={"order-" + o.id}
                  tabIndex={-1}
                  aria-label={"Order " + o.id}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <b>
                      Order #{o.id} · {o.stage}
                      <Deadline dueIn={o.dueIn} latePercent={o.latePercent} />
                    </b>
                    <Button disabled={busy} onClick={() => openWorkspace(o.id)}>
                      Open workspace
                    </Button>
                    {board.sessionId > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <strong>
                          {owned
                            ? "Your job"
                            : o.owner
                              ? "Claimed by " + o.owner
                              : "Unclaimed"}
                        </strong>
                        {!o.owner ? (
                          <Button
                            disabled={busy || unavailable}
                            onClick={() => void act("claim")}
                          >
                            Claim job
                          </Button>
                        ) : (
                          (owned || identity.role === "admin") && (
                            <Button
                              disabled={busy}
                              onClick={() => {
                                if (
                                  owned ||
                                  confirm(
                                    "Release order #" +
                                      o.id +
                                      " from " +
                                      o.owner +
                                      "?",
                                  )
                                )
                                  void act("release");
                              }}
                            >
                              Release job
                            </Button>
                          )
                        )}
                      </div>
                    )}
                  </div>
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
                  {!locked && !unavailable && o.stage === "loaded" && (
                    <SendCargo
                      board={board}
                      layout={layout}
                      busy={busy}
                      write={write}
                      order={o}
                      current={current}
                      move={() => move(o.carId)}
                    />
                  )}
                  <Instructions order={o} layout={layout} current={current} />
                  {!locked && (
                    <div className="actions dispatchBar">
                      {train &&
                        !unavailable &&
                        power.length > 0 &&
                        power.every((e) => !e.outOfService) && (
                          <Button
                            disabled={busy}
                            onClick={() =>
                              openCab({
                                orderId: o.id,
                                consistId: train.id,
                                carLabel: carName(o.carId),
                                carId: o.carId,
                                economyId,
                              })
                            }
                          >
                            Open {train.name} throttle
                          </Button>
                        )}
                      {current !== destination ? (
                        <Button
                          variant="primary"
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
                        </Button>
                      ) : o.remaining > 0 ? (
                        <Button variant="primary" onClick={clock}>
                          {o.remaining} simulated min left · Open clock
                        </Button>
                      ) : (
                        <HandlingAction
                          key={o.stage}
                          order={o}
                          layout={layout}
                          board={board}
                          disabled={busy}
                          act={act}
                        />
                      )}
                      {pickup && (
                        <Button
                          variant="danger"
                          disabled={busy}
                          onClick={() => {
                            if (
                              confirm(
                                "Cancel order #" +
                                  o.id +
                                  " and release the car?",
                              )
                            )
                              void act("cancel");
                          }}
                        >
                          Cancel order
                        </Button>
                      )}
                    </div>
                  )}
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
                          {carName(e.id)} · {e.id.slice(0, 6)}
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
                  <MinutesField
                    name="loadMinutes"
                    label="Loading minutes"
                    allowZero
                    defaultValue={profile?.loadMinutes ?? defaults.loadMinutes}
                  />
                  <MinutesField
                    name="unloadMinutes"
                    label="Unloading minutes"
                    allowZero
                    defaultValue={
                      profile?.unloadMinutes ?? defaults.unloadMinutes
                    }
                  />
                </div>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={busy || assigned(carId)}
                >
                  Save capacity
                </Button>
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
                  <Button
                    disabled={busy || assigned(k.carId)}
                    onClick={() => {
                      setCar(k.carId);
                      setCommodity(k.commodityId);
                      document.querySelector(".compat")?.scrollIntoView();
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    disabled={busy || assigned(k.carId)}
                    onClick={() => {
                      if (confirm("Remove this car and commodity pairing?"))
                        void write({ ...k, remove: true }, true);
                    }}
                  >
                    Remove
                  </Button>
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
                    {r.railFee !== undefined && (
                      <div className="text-sm">
                        Railroad · {r.railFee} fee · {r.railCost} cost
                      </div>
                    )}
                    {r.lateMinutes !== undefined && <div className="text-sm">
                      {r.lateMinutes ? r.lateMinutes+" min late · "+r.discount+" credits off" : "On time"}
                    </div>}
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
