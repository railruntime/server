// SPDX-License-Identifier: AGPL-3.0-only
import { projectStops } from "./siding";
import { useState } from "react";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { Board } from "./freight";
import type { Equipment } from "./main";
import { label, locationName, type Consist, type Layout } from "./layoutModel";
import { Button } from "./ui";

const names = {
  pickup: "Pick up",
  load: "Load",
  deliver: "Deliver",
  setout: "Set out empty",
  visit: "Visit",
};
type Task = {
  kind: keyof typeof names;
  location: string;
  carId?: string;
  orderId?: number;
};
export type LocalPlan = { consistId: string; revision: number; tasks: Task[] };

export function LocalFreight({
  username,
  train,
  layout,
  board,
  equipment,
  here,
  blocked,
  busy,
  selected,
  pick,
  save,
  arrive,
}: {
  username: string;
  train: Consist;
  layout: Layout;
  board: Board;
  equipment: Equipment[];
  here: string;
  blocked: boolean;
  busy: boolean;
  selected: number;
  pick: (id: number, train: string) => void;
  save: (fields: object, message: string) => void;
  arrive: (location: string) => void;
}) {
  const [mode, change] = useState("order");
  const [choice, choose] = useState("");
  const [dest, target] = useState("");
  const plan = board.locals.find((p) => p.consistId === train.id);
  const tasks = plan?.tasks ?? [];
  const projection = projectStops(layout, equipment, train.members, tasks);
  const first = tasks[0];
  const places = new Map(layout.locations.map((l) => [l.id, l]));
  const network = places.get(here)?.layoutId;
  const stops = layout.locations.filter((l) => l.layoutId === network);
  const cars = new Map(equipment.map((e) => [e.id, e]));
  const positions = new Map(
    layout.positions.map((p) => [p.equipmentId, p.locationId]),
  );
  const excluded = new Set([
    ...tasks.map((t) => t.carId),
    ...layout.consists
      .filter((c) => c.id !== train.id)
      .flatMap((c) => c.members),
  ]);
  const available = equipment.filter(
    (e) =>
      !excluded.has(e.id) &&
      !e.outOfService &&
      !["locomotive", "caboose", "passenger car"].includes(
        e.kind.toLowerCase(),
      ) &&
      places.get(positions.get(e.id) ?? "")?.layoutId === network,
  );
  const eligible = new Set(available.map((e) => e.id));
  const assigned = new Set(board.orders.map((o) => o.carId));
  const planned = new Set(
    board.locals.flatMap((p) => p.tasks.map((t) => t.orderId)),
  );
  const requests = board.orders.filter(
    (o) =>
      o.emptyFrom &&
      eligible.has(o.carId) &&
      !planned.has(o.id) &&
      (!o.owner || o.owner === username) &&
      places.get(o.pickup)?.layoutId === network &&
      o.emptyFrom === positions.get(o.carId),
  );
  const orders = board.orders.filter(
    (o) =>
      !planned.has(o.id) &&
      eligible.has(o.carId) &&
      places.get(o.dropoff)?.layoutId === network &&
      (["loaded", "unloading"].includes(o.stage) ||
        places.get(o.pickup)?.layoutId === network),
  );
  const empty = available.filter((e) => !assigned.has(e.id));
  const car = (id: string) => {
    const e = cars.get(id);
    return e ? label(e) : "Missing car";
  };
  const spot = (id: string) => locationName(layout, id);
  function pickupIssue(i: number) {
    const id = tasks[i]?.carId;
    if (!id || !projection[i].invalidPickup) return "";
    const actual = positions.get(id);
    const train = layout.consists.find((c) => c.members.includes(id));
    return (
      car(id) +
      (train
        ? " is already coupled to " + train.name
        : actual
          ? " is recorded at " + spot(actual)
          : " has no recorded location") +
      ". Verify its location or remove and replan this car."
    );
  }
  const canAdd =
    mode === "order"
      ? orders.some((o) => String(o.id) === choice)
      : stops.some((l) => l.id === dest) &&
        (mode === "visit" || empty.some((e) => e.id === choice));
  function edit(
    action: string,
    fields: object = {},
    message = "Switch list updated.",
  ) {
    save(
      {
        action,
        revision: plan?.revision ?? 0,
        consistId: train.id,
        consistRevision: train.revision,
        ...fields,
      },
      message,
    );
  }
  const job = first?.orderId
    ? board.orders.find((o) => o.id === first.orderId)
    : undefined;
  const handling = first?.kind === "load" || first?.kind === "deliver";
  const needsJob =
    handling && job && (first.kind === "deliver" || job.stage !== "loaded");
  const place = first && places.get(first.location);
  return (
    <details className="mt-3 rounded border border-stone-300 text-sm">
      <summary className="cursor-pointer bg-stone-100 px-3 py-2 font-semibold">
        Local switch list ·{" "}
        {tasks.length ? tasks.length + " remaining" : "Plan stops"}
        {requests.length > 0 &&
          " · " +
            requests.length +
            (requests.length === 1 ? " empty request" : " empty requests")}
      </summary>
      <div className="p-3">
        {first && (
          <div className="mb-3 border-l-4 border-teal-800 bg-teal-50 p-3">
            <strong>
              {place?.name ?? "Missing stop"} · {names[first.kind]}{" "}
              {first.carId && car(first.carId)}
            </strong>
            <div className="mt-2 flex flex-wrap gap-2">
              {projection[0].invalidPickup ? (
                <span role="alert">{pickupIssue(0)}</span>
              ) : !place || place.layoutId !== network ? (
                <span>Review the changed stop before moving.</span>
              ) : here !== first.location ? (
                <Button
                  variant="primary"
                  disabled={blocked}
                  onClick={() => arrive(first.location)}
                >
                  Record arrival at {place.name}
                </Button>
              ) : needsJob ? (
                selected === job.id ? (
                  <span>Use the job sheet below to finish handling.</span>
                ) : (
                  <Button
                    disabled={busy}
                    onClick={() => pick(job.id, train.id)}
                  >
                    Work order #{job.id}
                  </Button>
                )
              ) : (
                <Button
                  disabled={blocked}
                  variant="primary"
                  onClick={() =>
                    edit("complete", {}, "Switching step confirmed.")
                  }
                >
                  {first.kind === "pickup"
                    ? "Confirm pickup"
                    : first.kind === "setout"
                      ? "Confirm empty setout"
                      : first.kind === "visit"
                        ? "Confirm visit"
                        : first.kind === "load"
                          ? "Verify load"
                          : "Verify delivery"}
                </Button>
              )}
            </div>
          </div>
        )}
        {projection.some(
          (p) => p.reliable && p.limit > 0 && p.count > p.limit,
        ) && (
          <p
            role="status"
            className="mb-2 rounded bg-amber-50 p-2 text-amber-900"
          >
            Planned arrivals exceed a car limit. Review the highlighted steps
            before moving.
          </p>
        )}
        {projection.some((p) => !p.reliable) && (
          <p role="status">Capacity estimates pause after a changed pickup.</p>
        )}
        <ol
          aria-label="Planned switching"
          className="max-h-64 list-none divide-y divide-stone-200 overflow-auto p-0"
        >
          {tasks.map((t, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1 py-2">
              <div className="min-w-0 flex-1 basis-36">
                <strong>
                  {i + 1}. {spot(t.location)}
                </strong>
                <div>
                  {names[t.kind]} {t.carId && car(t.carId)}{" "}
                  {t.orderId ? "· #" + t.orderId : ""}
                  {i > 0 && projection[i].invalidPickup && (
                    <div className="font-semibold text-amber-800">
                      {pickupIssue(i)}
                    </div>
                  )}
                  {projection[i].reliable && projection[i].limit > 0 && (
                    <div
                      className={
                        projection[i].count > projection[i].limit
                          ? "font-semibold text-amber-800"
                          : "text-stone-600"
                      }
                    >
                      {projection[i].count} cars on arrival · limit{" "}
                      {projection[i].limit}
                      {projection[i].count > projection[i].limit
                        ? " · Over capacity"
                        : ""}
                    </div>
                  )}
                </div>
              </div>
              {([-1, 1] as const).map((delta) => (
                <Button
                  key={delta}
                  aria-label={
                    "Move step " + (i + 1) + (delta < 0 ? " earlier" : " later")
                  }
                  disabled={
                    busy ||
                    !tasks[i + delta] ||
                    (!!t.carId && tasks[i + delta].carId === t.carId)
                  }
                  onClick={() =>
                    edit(delta < 0 ? "earlier" : "later", { index: i })
                  }
                >
                  {delta < 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
                </Button>
              ))}
              <Button
                aria-label={"Remove work at step " + (i + 1)}
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      t.carId
                        ? "Remove all remaining steps for this car? Its order and location will stay unchanged."
                        : "Remove this visit?",
                    )
                  )
                    edit("remove", { index: i });
                }}
              >
                <X size={15} />
              </Button>
            </li>
          ))}
        </ol>
        {requests.length > 0 && (
          <div className="my-3 border-t border-stone-200 pt-2">
            <strong>Supply empty cars</strong>
            <p>
              Set out at the supplier. Loading and delivery stay on the original
              order.
            </p>
            {requests.map((o) => (
              <div
                key={o.id}
                className="mt-2 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  {car(o.carId)} · {spot(o.emptyFrom!)} → {spot(o.pickup)}
                  <div className="text-xs">
                    {o.supplier} · {o.cargo}
                  </div>
                </div>
                <Button
                  disabled={busy}
                  onClick={() =>
                    edit(
                      "supply",
                      { orderId: o.id, origin: o.emptyFrom },
                      "Added empty move for order #" + o.id + ".",
                    )
                  }
                >
                  Supply empty for #{o.id}
                </Button>
              </div>
            ))}
          </div>
        )}
        <fieldset
          disabled={busy || !network}
          className="mt-2 grid min-w-0 gap-2 border-t border-stone-200 pt-2"
        >
          <label>
            Plan work
            <select
              value={mode}
              onChange={(e) => {
                change(e.target.value);
                choose("");
                target("");
              }}
            >
              <option value="order">Freight order</option>
              <option value="empty">Reposition empty car</option>
              <option value="visit">Visit location</option>
            </select>
          </label>
          {mode !== "visit" && (
            <label>
              {mode === "order" ? "Planned order" : "Empty car"}
              <select
                className="w-full min-w-0"
                value={choice}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">
                  Choose {mode === "order" ? "an order" : "a car"}
                </option>
                {mode === "order"
                  ? orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        #{o.id} · {car(o.carId)} · {o.cargo}
                      </option>
                    ))
                  : empty.map((e) => (
                      <option key={e.id} value={e.id}>
                        {label(e)} · {spot(positions.get(e.id) ?? "")}
                      </option>
                    ))}
              </select>
            </label>
          )}
          {mode !== "order" && (
            <label>
              Planned destination
              <select value={dest} onChange={(e) => target(e.target.value)}>
                <option value="">Choose a stop</option>
                {stops.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            disabled={!canAdd}
            onClick={() => {
              edit(
                mode,
                mode === "order"
                  ? { orderId: Number(choice) }
                  : mode === "empty"
                    ? { carId: choice, destination: dest }
                    : { destination: dest },
              );
              choose("");
              target("");
            }}
          >
            Add to switch list
          </Button>
        </fieldset>
        <p className="mt-2 text-xs text-stone-600">
          {network
            ? "Planning reserves no cars or track. Confirm arrivals only after moving the train."
            : "Record a train location before planning."}
        </p>
      </div>
    </details>
  );
}
