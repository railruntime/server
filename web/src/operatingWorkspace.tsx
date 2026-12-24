// SPDX-License-Identifier: AGPL-3.0-only
import { Deadline } from "./contracts";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock3, FastForward } from "lucide-react";
import type { Identity } from "./accounts";
import type { Equipment } from "./main";
import {
  label,
  locationName,
  type EconomyInfo,
  type Layout,
} from "./layoutModel";
import { Cab, type CabGuard } from "./throttle";
import { LocalFreight } from "./localFreight";
import { Manifest } from "./manifest";
import { manifestFor } from "./dispatchModel";
import {
  Instructions,
  HandlingAction,
  pendingSetout,
  type Board,
} from "./freight";
import type { Snapshot } from "./economy";
import { inEconomy } from "./economies";
import { request } from "./request";
import { useChanges } from "./live";
import { Button, PageHeading, RefreshButton } from "./ui";

type Props = {
  identity: Identity;
  equipment: Equipment[];
  layout: Layout;
  economy: EconomyInfo;
  initial?: number;
  stale: boolean;
  refreshLayout: () => Promise<void>;
  changeEconomy: (id: string) => void;
  back: (id?: number) => void;
};

export function OperatingWorkspace({
  identity,
  equipment,
  layout,
  economy,
  initial,
  stale,
  refreshLayout,
  changeEconomy,
  back,
}: Props) {
  const key = "rr.workspace." + identity.username + "." + economy.id;
  const [selected, select] = useState(
    () => initial ?? (Number(sessionStorage.getItem(key)) || 0),
  );
  const [candidate, choose] = useState("");
  const [data, setData] = useState<{
    board: Board;
    clock: Snapshot["clock"];
  }>();
  const [failed, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, notify] = useState("");
  const version = useRef(0);
  // Keep the current cab reachable if another operator closes the order.
  const [lastCar, remember] = useState("");
  const path = (name: string) => inEconomy(name, economy.id);
  async function load() {
    const n = ++version.current;
    try {
      const [board, snapshot] = await Promise.all([
        request<Board>(path("freight")),
        request<Snapshot>(path("economy")),
      ]);
      if (n === version.current) {
        setData({ board, clock: snapshot.clock });
        fail(false);
      }
    } catch {
      if (n === version.current) fail(true);
    }
  }
  useEffect(() => {
    void load();
    return () => {
      version.current++;
    };
  }, []);
  useChanges(["freight", "simulation", "railroad"], () => void load(), busy);
  useEffect(() => {
    sessionStorage.setItem(key, String(selected));
  }, [key, selected]);
  const board = data?.board,
    clock = data?.clock;
  const order = board?.orders.find((o) => o.id === selected);
  useEffect(() => {
    if (order) remember(order.carId);
  }, [order?.carId]);
  const carId = order?.carId ?? lastCar;
  const byId = new Map(equipment.map((e) => [e.id, e]));
  const car = byId.get(carId);
  const describe = (id: string) => {
    const e = byId.get(id);
    return e ? label(e) : "Unknown car";
  };
  const position = (id: string) =>
    layout.positions.find((p) => p.equipmentId === id);
  const pos = position(carId);
  const current = pos?.locationId ?? "";
  const attached = layout.consists.find((t) => t.members.includes(carId));
  const options = layout.consists.filter(
    (t) =>
      t.members.some((id) => byId.get(id)?.kind === "Locomotive") &&
      t.members.every((id) => byId.has(id) && !byId.get(id)?.outOfService),
  );
  const train = attached ?? options.find((t) => t.id === candidate);
  const cab = train && options.includes(train);
  const trainPlace = train ? position(train.members[0])?.locationId : "";
  const manifest = manifestFor(
    train?.members ?? [],
    board?.orders ?? [],
    trainPlace ?? "",
  );
  const foreign = manifest.jobs.find(
    (o) => o.owner && o.owner !== identity.username,
  );
  const immobilized = !!manifest.handling || !!foreign;
  const owned = order?.owner === identity.username;
  const locked = !!order?.owner && !owned;
  const disabled = busy || failed || stale;
  const unavailable = disabled || locked || !car || car.outOfService;
  const pickup = order?.stage === "assigned" || order?.stage === "loading";
  const destination = order ? (pickup ? order.pickup : order.dropoff) : "";
  const handling = order?.stage === "loading" || order?.stage === "unloading";

  const spot = (id: string) => locationName(layout, id);
  const trainReady = !train || !!attached;
  const local = board?.locals.find(
    (p) => p.consistId === train?.id && p.tasks.length,
  );
  const claimBlock =
    !order && !local
      ? "No active job"
      : foreign
        ? "Coordinate with " + foreign.owner
        : manifest.handling
          ? "Handling order #" + manifest.handling.id
          : locked
            ? "Job claimed by " + order.owner
            : handling
              ? pickup
                ? "Loading in progress"
                : "Unloading in progress"
              : disabled || (!!order && unavailable)
                ? "Cab unavailable"
                : undefined;
  function pick(id: number, candidateId = "") {
    remember("");
    choose(candidateId);
    select(id);
    notify("");
    setError("");
  }
  async function write(
    url: string,
    body: object,
    success: string,
    method = "POST",
  ) {
    if (busy) return;
    ++version.current;
    setBusy(true);
    notify("");
    setError("");
    try {
      await request(url, body, method);
      notify(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await Promise.all([load(), refreshLayout()]);
      setBusy(false);
    }
  }
  function dispatch(action: string, spot = "") {
    if (!order || !board) return;
    if (
      action === "release" &&
      !owned &&
      !confirm("Release order #" + order.id + " from " + order.owner + "?")
    )
      return;
    void write(
      path("freight"),
      {
        action,
        spot,
        id: order.id,
        claimId: order.claimId,
        sessionId: board.sessionId,
      },
      action === "deliver"
        ? "Delivered order #" + order.id + " · " + order.cargo
        : "",
    );
  }
  function assign(action: "claimManifest" | "releaseManifest") {
    if (!train || !board) return;
    void write(
      path("freight"),
      {
        action,
        sessionId: board.sessionId,
        consistId: train.id,
        consistRevision: train.revision,
        manifest: manifest.jobs.map(({ id, claimId }) => ({ id, claimId })),
      },
      action === "claimManifest" ? "Manifest claimed." : "Manifest released.",
    );
  }
  function setOut() {
    if (
      !attached ||
      !current ||
      !confirm("Set out " + describe(carId) + " at " + spot(current) + "?")
    )
      return;
    const drive = { ...attached.drive };
    delete drive[carId];
    choose(attached.id);
    void write(
      "consists/" + attached.id,
      {
        name: attached.name,
        drive,
        revision: attached.revision,
        members: attached.members.filter((id) => id !== carId),
      },
      "Set out " + describe(carId) + " at " + spot(current) + ".",
      "PUT",
    );
  }
  function move(to: string) {
    if (!pos || !order || !to) return;
    const note =
      train && manifest.jobs.length > 1
        ? (
            train.name +
            " · " +
            manifest.jobs.map((o) => "#" + o.id).join(", ")
          ).slice(0, 500)
        : "Order #" + order.id;
    if (train)
      void write(
        "consists/" + train.id + "/movements",
        { destination: to, revision: train.revision, note },
        "Recorded " + train.name + " at " + spot(to) + ".",
      );
    else
      void write(
        "movements",
        { destination: to, equipmentId: carId, revision: pos.revision, note },
        "Recorded " + describe(carId) + " at " + spot(to) + ".",
      );
  }
  function changeClock(action: "advance" | "pause" | "resume") {
    if (!clock) return;
    const minutes = action === "advance" ? order?.remaining : undefined;
    void write(
      path("economy/clock"),
      { action, minutes, revision: clock.revision },
      minutes
        ? "Advanced " + economy.name + " by " + minutes + " min."
        : "Clock updated.",
    );
  }
  function sheet({ pinned, occupied }: CabGuard) {
    const hold = busy || pinned;
    const blocked = unavailable || occupied;
    return (
      <div className="min-w-0">
        <section
          aria-label="Operating assignment"
          id="work-order"
          tabIndex={-1}
        >
          <div className="flex flex-wrap items-end gap-3">
            {layout.economies.length > 1 && (
              <label className="grow">
                Economy
                <select
                  disabled={hold}
                  value={economy.id}
                  onChange={(e) => changeEconomy(e.target.value)}
                >
                  {layout.economies.map((ec) => (
                    <option key={ec.id} value={ec.id}>
                      {ec.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="w-full min-w-0">
              Freight order
              <select
                disabled={hold || !board}
                value={selected}
                onChange={(e) => pick(Number(e.target.value))}
              >
                <option value={0}>Choose a job</option>
                {selected !== 0 && !order && (
                  <option value={selected}>Order #{selected} · Inactive</option>
                )}
                {board?.orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.id} · {describe(o.carId)} ·{" "}
                    {o.owner === identity.username
                      ? "Yours"
                      : o.owner || "Unclaimed"}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="my-3 flex flex-wrap items-center justify-between gap-2">
            <Button disabled={hold} onClick={() => back(order?.id)}>
              Return to freight
            </Button>
            {cab && (
              <Button
                className="xl:hidden!"
                onClick={() => document.getElementById("layout-cab")?.focus()}
              >
                Jump to cab
              </Button>
            )}
            <RefreshButton
              disabled={busy}
              onClick={() => {
                void load();
                void refreshLayout();
              }}
            />
          </div>
          {failed && (
            <p role="alert">
              Order or clock unavailable. Refresh before recording work.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {board && !order && options.length > 0 && (
            <label>
              View train
              <select
                disabled={hold}
                value={train?.id ?? ""}
                onChange={(e) => pick(0, e.target.value)}
              >
                <option value="">Select a consist</option>
                {options.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {train && board && cab && (
            <LocalFreight
              username={identity.username}
              key={train.id}
              train={train}
              board={board}
              layout={layout}
              equipment={equipment}
              here={trainPlace ?? ""}
              blocked={hold || disabled || occupied || immobilized}
              busy={hold || disabled}
              selected={selected}
              pick={pick}
              save={(fields, message) =>
                void write(path("freight/local"), fields, message)
              }
              arrive={(location) =>
                void write(
                  "consists/" + train.id + "/movements",
                  {
                    destination: location,
                    revision: train.revision,
                    localRevision: local?.revision,
                    economyId: economy.id,
                    note: "Local switch list · " + train.name,
                  },
                  "Recorded " + train.name + " at " + spot(location) + ".",
                )
              }
            />
          )}
          {train && board && (
            <Manifest
              train={train}
              board={board}
              layout={layout}
              sheet={manifest}
              here={trainPlace ?? ""}
              describe={describe}
              username={identity.username}
              selected={selected}
              pick={pick}
              locked={hold || failed || stale}
              busy={hold || disabled || occupied}
              assign={assign}
            />
          )}
          {attached &&
            current &&
            car &&
            car.kind !== "Locomotive" &&
            attached.members.length > 1 &&
            !(order && board && pendingSetout(board, layout, order)) &&
            !handling &&
            !locked && (
              <Button
                disabled={blocked || hold || immobilized}
                onClick={setOut}
              >
                Set out {describe(carId)} at {spot(current)}
              </Button>
            )}
          {board && !order && !notice && (
            <p className="meta">
              {selected
                ? "This order is no longer active. Choose another job."
                : board.orders.length
                  ? "Select an order to begin."
                  : "No active orders. Generate orders in Freight."}
            </p>
          )}
          {board && order && clock && (
            <>
              <div className="border-y border-stone-200 py-3">
                <b>
                  {order.cargo} · {order.stage}
                  <Deadline dueIn={order.dueIn} latePercent={order.latePercent} />
                </b>
                <h2 className="my-2 flex flex-wrap items-center gap-2">
                  {order.supplier}
                  <ArrowRight size={17} />
                  {order.customer}
                </h2>
                <div className="text-sm">
                  Car recorded at <strong>{spot(current)}</strong> ·{" "}
                  {pickup ? "Pickup" : "Delivery"} at{" "}
                  <strong>{spot(destination)}</strong>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span>
                    {board.sessionName || "Solo operation"} ·{" "}
                    {owned
                      ? "Your job"
                      : order.owner
                        ? "Claimed by " + order.owner
                        : "Unclaimed"}
                  </span>
                  {board.sessionId > 0 &&
                    (!order.owner ? (
                      <Button
                        disabled={disabled || pinned || car?.outOfService}
                        onClick={() => dispatch("claim")}
                      >
                        Claim job
                      </Button>
                    ) : (
                      (owned || identity.role === "admin") && (
                        <Button
                          disabled={disabled || pinned}
                          onClick={() => dispatch("release")}
                        >
                          Release job
                        </Button>
                      )
                    ))}
                </div>
              </div>
              <Instructions order={order} current={current} layout={layout} />
              {car?.outOfService && (
                <p role="alert">This car is out of service.</p>
              )}
              {order.emptyFrom !== undefined && (
                <p className="my-2 text-sm font-medium">
                  {order.emptyFrom === ""
                    ? "Record this empty car’s location before planning its pickup."
                    : layout.locations.find((l) => l.id === order.emptyFrom)
                          ?.layoutId !==
                        layout.locations.find((l) => l.id === order.pickup)
                          ?.layoutId
                      ? "The empty car and supplier are on different layouts. Review the assignment before moving."
                      : "Choose a local train and open Local switch list to supply the empty car separately, or work the entire order here."}
                </p>
              )}
              {!attached && !handling && (
                <label className="mb-3">
                  Consist for pickup
                  <select
                    disabled={hold || locked}
                    value={train?.id ?? ""}
                    onChange={(e) => {
                      choose(e.target.value);
                      notify("");
                      setError("");
                    }}
                  >
                    <option value="">Move car individually</option>
                    {options.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ·{" "}
                        {spot(position(t.members[0])?.locationId ?? "")}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {train && (
                <div className="mb-3 text-sm">
                  <strong>{train.name}</strong> · {train.members.length} units
                  at {spot(trainPlace ?? "")}
                  <div>{train.members.map(describe).join(" · ")}</div>
                </div>
              )}
              {manifest.handling && manifest.handling.id !== selected && (
                <p className="meta">
                  Finish handling order #{manifest.handling.id} before moving or
                  changing this train.
                </p>
              )}
              {occupied && (
                <p className="meta">
                  Stop and release the layout cab before recording work.
                </p>
              )}
              {!locked && (
                <div className="flex flex-wrap gap-2">
                  {!trainReady && train ? (
                    !current ? (
                      <p>
                        Record the car location in Movements before coupling.
                      </p>
                    ) : trainPlace !== current ? (
                      <Button
                        disabled={blocked || immobilized}
                        variant="primary"
                        onClick={() => move(current)}
                      >
                        Record {train.name} at {spot(current)}
                      </Button>
                    ) : (
                      <Button
                        disabled={blocked || immobilized}
                        variant="primary"
                        onClick={() =>
                          void write(
                            "consists/" + train.id,
                            {
                              name: train.name,
                              drive: train.drive ?? {},
                              members: [...train.members, carId],
                              revision: train.revision,
                            },
                            "Added " +
                              describe(carId) +
                              " to " +
                              train.name +
                              ".",
                            "PUT",
                          )
                        }
                      >
                        Add car to {train.name}
                      </Button>
                    )
                  ) : current !== destination ? (
                    <Button
                      variant="primary"
                      disabled={blocked || !pos || handling || immobilized}
                      onClick={() => move(destination)}
                    >
                      Record {train?.name ?? describe(carId)} at{" "}
                      {spot(destination)}
                    </Button>
                  ) : order.remaining > 0 ? (
                    <strong>{order.remaining} simulated min left</strong>
                  ) : (
                    <HandlingAction
                      key={order.id + order.stage}
                      order={order}
                      layout={layout}
                      board={board}
                      disabled={blocked}
                      act={dispatch}
                    />
                  )}
                </div>
              )}
            </>
          )}
          {clock && (order || clock.running) && (
            <div className="mt-4 border-t border-stone-200 pt-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Clock3 className="shrink-0" size={17} />
                <span>
                  {economy.name} · {clock.date.replace("T", " ")} ·{" "}
                  {clock.running ? clock.multiplier + "×" : "Paused"}
                </span>
              </div>
              <div className="meta">
                Clock changes affect every job in this economy.
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {order &&
                  handling &&
                  order.remaining > 0 &&
                  !locked &&
                  !clock.running && (
                    <Button
                      disabled={blocked}
                      onClick={() => changeClock("advance")}
                    >
                      <FastForward size={16} /> Advance {order.remaining} min
                    </Button>
                  )}
                <Button
                  disabled={disabled || pinned}
                  onClick={() =>
                    changeClock(clock.running ? "pause" : "resume")
                  }
                >
                  {clock.running ? "Pause clock" : "Resume clock"}
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }
  return (
    <>
      <PageHeading
        title="Operating workspace"
        description="Layout simulation only. Driving never records a move."
      />
      <div className="grid grid-cols-1 items-start gap-x-5 max-xl:pb-20 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        {train && cab ? (
          <Cab
            key={train.id}
            layout={layout}
            engine={{ id: "consist:" + train.id, name: train.name }}
            engines={equipment.map((e) => ({ id: e.id, name: label(e) }))}
            viewer={false}
            claimBlock={claimBlock}
            worksheet={sheet}
          />
        ) : (
          <>
            {sheet({ pinned: false, occupied: false })}
            {order && (
              <section>
                <h2>Layout throttle</h2>
                <p className="meta">
                  {train
                    ? "This consist needs in-service power."
                    : "Select a powered consist to drive here. Individual car moves can be recorded without a cab."}
                </p>
                <a href="#/consists">Manage consists</a>
              </section>
            )}
          </>
        )}
      </div>
    </>
  );
}
