// SPDX-License-Identifier: AGPL-3.0-only
import { Deadline } from "./contracts";
import { useState } from "react";
import { ArrowRight, Pencil, Plus, Trash2 } from "lucide-react";
import { Button, MinutesField } from "./ui";
import { label, locationName, type Layout } from "./layoutModel";
import type { Equipment } from "./main";
import type { Board, Order } from "./freight";
import { request } from "./request";
import { inEconomy } from "./economies";

export type Link = {
  id: string;
  name: string;
  origin: string;
  destination: string;
  minutes: number;
  capacity: number;
  cost: number;
  automatic: boolean;
  revision: number;
};
export type Trip = {
  dueIn?: number;
  orderId: number;
  linkId: string;
  name: string;
  origin: string;
  destination: string;
  sourceCar: string;
  receivingCar: string;
  customer: string;
  cargo: string;
  commodityId: string;
  amount: number;
  automatic: boolean;
  departed: string;
  remaining: number;
  arrived: string;
  collected: string;
  cost: number;
};
type Write = (data: object) => Promise<void>;
type Props = {
  layout: Layout;
  board: Board;
  economyId: string;
  equipment: Equipment[];
  write: Write;
  busy: boolean;
  clock: () => void;
  reload: () => Promise<void>;
};
const used = (board: Board, id: string) =>
  board.trips.filter((t) => t.linkId === id && !t.arrived).length;
const charge = (cost: number) =>
  cost.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " credits";

function ConnectionForm({
  layout,
  economyId,
  link,
  save,
  close,
  busy,
}: Pick<Props, "layout" | "economyId" | "busy"> & {
  link?: Link;
  save: (body: object) => void;
  close: () => void;
}) {
  const networks = layout.layouts.filter((l) => l.economyId === economyId);
  const [from, choose] = useState(link?.origin ?? "");
  const origin = layout.locations.find((l) => l.id === from);
  function options(except?: string) {
    return networks
      .filter((n) => n.id !== except)
      .map((n) => (
        <optgroup
          key={n.id}
          label={
            layout.sites.find((s) => s.id === n.siteId)?.name + " / " + n.name
          }
        >
          {layout.locations
            .filter((l) => l.layoutId === n.id)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
        </optgroup>
      ));
  }
  return (
    <form
      className="stack my-4"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        save({
          revision: link?.revision,
          name: data.get("name"),
          origin: from,
          destination: link?.destination ?? data.get("destination"),
          minutes: Number(data.get("minutes")),
          capacity: Number(data.get("capacity")),
          cost: Number(data.get("cost")),
          automatic: data.get("mode") === "auto",
        });
      }}
    >
      <h3>{link ? "Edit connection" : "New connection"}</h3>
      <p className="meta">
        Choose existing locations on two layouts in this economy. This
        connection runs one way. Settings apply to future departures.
      </p>
      <label>
        Connection name
        <input
          name="name"
          defaultValue={link?.name}
          placeholder="River barge"
          required
          maxLength={80}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Departure terminal
          <select
            value={from}
            disabled={!!link}
            required
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Choose location</option>
            {options()}
          </select>
        </label>
        <label>
          Receiving terminal
          <select
            name="destination"
            key={from}
            defaultValue={link?.destination ?? ""}
            required
            disabled={!from || !!link}
          >
            <option value="">Choose location</option>
            {options(origin?.layoutId)}
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MinutesField
          name="minutes"
          label="Travel minutes"
          defaultValue={link?.minutes ?? 60}
        />
        <label>
          In-transit slots
          <input
            name="capacity"
            type="number"
            min={1}
            max={10000}
            required
            defaultValue={link?.capacity ?? 1}
          />
        </label>
        <label>
          Credits per load
          <input
            name="cost"
            type="number"
            min={0}
            max={1e9}
            step="0.01"
            required
            defaultValue={link?.cost ?? 0}
          />
        </label>
        <label>
          Arrival
          <select
            name="mode"
            defaultValue={link?.automatic ? "auto" : "manual"}
          >
            <option value="manual">Confirm manually</option>
            <option value="auto">Automatic</option>
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy}>
          Save connection
        </Button>
        <Button disabled={busy} onClick={close}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function Transfers(props: Props) {
  const { layout, economyId, board, clock, write, reload, equipment } = props;
  const [manage, toggle] = useState(false);
  const [draft, edit] = useState<Link | null>();
  const [error, report] = useState("");
  const [saving, wait] = useState(false);
  const busy = saving || props.busy;
  const pending = board.trips.filter((t) => !t.collected);
  const history = board.trips.filter((t) => t.collected);
  async function save(body: object, link?: Link | null, remove = false) {
    report("");
    wait(true);
    try {
      await request(
        inEconomy("freight/links" + (link ? "/" + link.id : ""), economyId),
        body,
        remove ? "DELETE" : link ? "PUT" : "POST",
      );
      edit(undefined);
      await reload();
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (
    !board.links.length &&
    !board.trips.length &&
    layout.layouts.filter((l) => l.economyId === economyId).length < 2
  )
    return null;
  function terminal(id: string) {
    const loc = layout.locations.find((l) => l.id === id);
    return (
      layout.layouts.find((n) => n.id === loc?.layoutId)?.name +
      " / " +
      locationName(layout, id)
    );
  }
  return (
    <section className="jobs">
      <div className="flex items-center gap-2 justify-between flex-wrap">
        <h2>
          Transfers <em>{pending.length}</em>
        </h2>
        <Button aria-expanded={manage} onClick={() => toggle(!manage)}>
          Connections ({board.links.length})
        </Button>
      </div>
      {manage && (
        <div className="mb-3">
          {board.links.map((l) => (
            <div
              key={l.id}
              className="job flex flex-wrap items-center justify-between gap-3"
            >
              <div>
                <strong>{l.name}</strong> · {used(board, l.id)} / {l.capacity}{" "}
                slots in use
                <div>
                  {terminal(l.origin)} → {terminal(l.destination)}
                </div>
                <div className="meta">
                  {l.minutes} min · {charge(l.cost)} per load ·{" "}
                  {l.automatic ? "Automatic" : "Manual"} arrival
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  disabled={busy || draft !== undefined}
                  aria-label={"Edit " + l.name}
                  onClick={() => edit(l)}
                >
                  <Pencil size={16} />
                </Button>
                <Button
                  disabled={
                    busy ||
                    draft !== undefined ||
                    pending.some((t) => t.linkId === l.id)
                  }
                  aria-label={"Remove " + l.name}
                  onClick={() => {
                    if (
                      confirm(
                        "Remove " +
                          l.name +
                          "? Completed transfers stay in history.",
                      )
                    )
                      void save({ revision: l.revision }, l, true);
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </div>
            </div>
          ))}
          {draft === undefined ? (
            <Button className="my-3" disabled={busy} onClick={() => edit(null)}>
              <Plus size={16} />
              New connection
            </Button>
          ) : (
            <ConnectionForm
              layout={layout}
              economyId={economyId}
              busy={busy}
              link={draft ?? undefined}
              save={(body) => void save(body, draft)}
              close={() => {
                edit(undefined);
                report("");
              }}
            />
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
      {!pending.length && (
        <p className="meta">
          Connect two layouts to transfer a loaded order between cars. Record
          each car’s location separately.
        </p>
      )}
      {pending.map((t) => {
        const link = board.links.find((l) => l.id === t.linkId);
        const cars = equipment.filter(
          (e) =>
            !e.outOfService &&
            !board.orders.some((o) => o.carId === e.id) &&
            layout.positions.some(
              (p) =>
                p.equipmentId === e.id && p.locationId === link?.destination,
            ) &&
            board.capacities.some(
              (k) =>
                k.carId === e.id &&
                k.commodityId === t.commodityId &&
                k.capacity >= t.amount,
            ),
        );
        return (
          <article className="job" key={t.orderId}>
            <div className="flex flex-wrap gap-2 justify-between">
              <strong>
                Order #{t.orderId} · {t.name}
                <Deadline dueIn={t.dueIn} />
              </strong>
              <b className="text-teal-800">
                {t.arrived
                  ? "Awaiting pickup"
                  : t.remaining
                    ? t.remaining + " min in transit"
                    : "Arrival due"}
              </b>
            </div>
            <h3>
              {t.cargo} for {t.customer}
            </h3>
            <div className="itinerary">
              {t.origin}
              <ArrowRight size={16} />
              {t.destination}
            </div>
            <p className="meta">
              Left {t.sourceCar} at {t.departed} · {charge(t.cost)} ·{" "}
              {t.arrived
                ? "Arrived " + t.arrived
                : t.automatic
                  ? "Automatic arrival"
                  : "Manual arrival"}
            </p>
            {t.remaining > 0 ? (
              <Button onClick={clock}>Open clock</Button>
            ) : !t.arrived ? (
              <Button
                disabled={busy}
                variant="primary"
                onClick={() => void write({ action: "arrive", id: t.orderId })}
              >
                Confirm arrival
              </Button>
            ) : cars.length ? (
              <form
                className="flex flex-wrap gap-2 items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  void write({
                    action: "collect",
                    id: t.orderId,
                    carId: new FormData(e.currentTarget).get("car"),
                  });
                }}
              >
                <label>
                  Receiving car
                  <select required name="car" defaultValue="">
                    <option value="">Choose a spotted car</option>
                    {cars.map((e) => (
                      <option key={e.id} value={e.id}>
                        {label(e)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button variant="primary" type="submit" disabled={busy}>
                  Confirm pickup
                </Button>
              </form>
            ) : (
              <p>
                Record an available car at {t.destination} with capacity for{" "}
                {t.cargo} to collect this load.
              </p>
            )}
          </article>
        );
      })}
      {board.trips.length > 0 && (
        <div className="mt-4 text-sm">
          Total transfer cost · <strong>{charge(board.transferCost)}</strong>
        </div>
      )}
      {!!history.length && (
        <details className="mt-3">
          <summary className="cursor-pointer">
            Recent pickups ({history.length})
          </summary>
          {history.map((t) => (
            <div key={t.orderId} className="job">
              <strong>
                #{t.orderId} · {t.name} · {t.cargo}
              </strong>{" "}
              · {charge(t.cost)}
              <div>
                {t.origin} · {t.sourceCar} → {t.destination} · {t.receivingCar}
              </div>
              <div className="meta">
                Departed {t.departed} · Arrived {t.arrived} · Collected{" "}
                {t.collected}
              </div>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}

export function SendCargo({
  board,
  layout,
  busy,
  write,
  order,
  current,
  move,
}: Pick<Props, "board" | "layout" | "busy" | "write"> & {
  order: Order;
  current: string;
  move: () => void;
}) {
  const network = (id: string) =>
    layout.locations.find((l) => l.id === id)?.layoutId;
  const links = board.links.filter(
    (l) =>
      network(l.origin) === network(order.pickup) &&
      network(l.destination) === network(order.dropoff),
  );
  if (!links.length || order.transloaded) return null;
  return (
    <div className="my-3 border-l-2 border-teal-700 pl-3">
      <strong>Transfer cargo to another car</strong>
      {links.map((l) => {
        const full = used(board, l.id) >= l.capacity;
        return (
          <div key={l.id} className="my-2 flex flex-wrap items-center gap-3">
            <div>
              <b>{l.name}</b> · {locationName(layout, l.origin)} →{" "}
              {locationName(layout, l.destination)}
              <div className="meta">
                {l.minutes} min · {charge(l.cost)} ·{" "}
                {l.automatic ? "Automatic" : "Manual"} arrival
              </div>
            </div>
            {current !== l.origin ? (
              <Button onClick={move}>
                Record car at {locationName(layout, l.origin)}
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={busy || full}
                onClick={() => {
                  if (
                    confirm(
                      "Send " +
                        order.cargo +
                        " via " +
                        l.name +
                        " for " +
                        charge(l.cost) +
                        "? This releases the source car and any crew claim.",
                    )
                  )
                    void write({
                      action: "send",
                      id: order.id,
                      carId: order.carId,
                      linkId: l.id,
                      linkRevision: l.revision,
                      claimId: order.claimId,
                    });
                }}
              >
                {full ? "Connection full" : "Send cargo"}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
