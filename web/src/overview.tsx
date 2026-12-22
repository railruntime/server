import { useChanges, type Change } from "./live";
import { Button, RefreshButton, PageHeading } from "./ui";
import type { Page } from "./navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { request } from "./request";
import { BoardButton } from "./board";
import { Diagram } from "./schematic";
import { label, type Layout } from "./layout";
import { format, type Snapshot } from "./economy";
import type { Board } from "./freight";
import type { Movement } from "./movements";
import type { Roster } from "./main";
import "./overview.css";

async function readOverview() {
  const [layout, roster, economy, board, moves] = await Promise.all([
    request<Layout>("layout"),
    request<Roster>("roster"),
    request<Snapshot>("economy"),
    request<Board>("freight"),
    request<Movement[]>("movements"),
  ]);
  return { layout, roster, economy, board, moves, updated: new Date() };
}

export function Overview({
  go,
  viewer,
}: {
  viewer?: boolean;
  go: (page: Page) => void;
}) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readOverview>>>();
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);
  const pending = useRef(false);
  async function update(change: Change = "all") {
    if (loading.current) {
      pending.current = true;
      return;
    }
    loading.current = true;
    try {
      // Clock ticks and freight transfers leave the map and journal intact.
      if (
        data &&
        !failed &&
        (change === "simulation" || change === "freight")
      ) {
        const [economy, board] = await Promise.all([
          request<Snapshot>("economy"),
          request<Board>("freight"),
        ]);
        setData({ ...data, economy, board, updated: new Date() });
      } else setData(await readOverview());
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      if (pending.current) {
        pending.current = false;
        void update();
      }
    }
  }
  useChanges(["railroad", "simulation", "freight"], update);
  useEffect(() => {
    void update();
  }, []);
  const retry = <RefreshButton onClick={() => void update()} />;
  if (!data)
    return (
      <section>
        {failed ? (
          <div role="alert">Could not load overview. {retry}</div>
        ) : (
          "Loading overview…"
        )}
      </section>
    );
  const {
    layout,
    roster,
    economy: { clock, stocks },
    board: { orders, receipts },
    moves,
    updated,
  } = data;
  const inventory = stocks
    .filter((s) => s.configured && s.enabled)
    .sort((a, b) => Number(b.demand > 0) - Number(a.demand > 0));
  const low = inventory.filter((s) => s.demand > 0).length;
  const cars = new Map(roster.equipment.map((e) => [e.id, label(e)]));
  const heading = (title: string, page: Page) => (
    <h2>
      {viewer && page !== "Movements" ? (
        title
      ) : (
        <button onClick={() => go(page)}>
          {title}
          <ChevronRight size={17} />
        </button>
      )}
    </h2>
  );
  return (
    <div className="overview">
      <PageHeading title="Overview">
        <time className="text-xs">Updated {updated.toLocaleTimeString()}</time>
        {retry}
      </PageHeading>
      {failed && (
        <p role="alert">
          Refresh failed. Showing the last successful snapshot.
        </p>
      )}
      <section className="readouts grid grid-cols-3 sm:grid-cols-[1.6fr_repeat(3,1fr)]">
        <button
          disabled={viewer}
          onClick={() => go("Economy")}
          className="col-span-3 sm:col-span-1"
        >
          <div>
            Simulation time ·{" "}
            {clock.running ? clock.multiplier + "× speed" : "Paused"}
          </div>
          <strong>{clock.date.replace("T", " ").slice(0, 16)}</strong>
        </button>
        <button disabled={viewer} onClick={() => go("Roster")}>
          Equipment<strong>{cars.size}</strong>
        </button>
        <button disabled={viewer} onClick={() => go("Freight")}>
          Open orders<strong>{orders.length}</strong>
        </button>
        <button disabled={viewer} onClick={() => go("Economy")}>
          Low stock<strong>{low}</strong>
        </button>
      </section>
      <section className="schematic">
        {heading("Recorded locations", "Track layout")}
        {layout.locations.length ? (
          <>
            {viewer && (
              <BoardButton layout={layout} equipment={roster.equipment} />
            )}
            <Diagram
              equipment={roster.equipment}
              layout={layout}
              select={viewer ? undefined : () => go("Track layout")}
            />
            <div className="pt-3 text-xs">
              Manual position records only. Verify track occupancy on the
              railroad.
            </div>
          </>
        ) : viewer ? (
          "No locations recorded."
        ) : (
          <Button onClick={() => go("Track layout")}>
            Add your first location
          </Button>
        )}
      </section>
      <div className="overviewGrid grid items-start gap-x-8 md:grid-cols-2">
        <section>
          {heading("Switching list", "Freight")}
          {orders.length === 0 && "No open orders."}
          {orders.map((o) => (
            <div key={o.id}>
              <strong>
                {cars.get(o.carId) ?? "Car"} · {o.cargo}
              </strong>
              {o.supplier} → {o.customer}
              <b>
                {o.stage}
                {o.owner && " · " + o.owner}
                {o.remaining > 0
                  ? " · " + o.remaining + " simulated min left"
                  : ["loading", "unloading"].includes(o.stage)
                    ? " · Ready to confirm"
                    : ""}
              </b>
            </div>
          ))}
        </section>
        <section>
          {heading("Inventory", "Economy")}
          {!inventory.length && "No active inventory balances."}
          {inventory.map((s) => (
            <div key={[s.industryId, s.commodityId, s.direction].join(":")}>
              <strong>
                {s.industry} · {s.commodity}
              </strong>
              <progress
                aria-label={s.industry + " " + s.commodity}
                max={s.capacity}
                value={s.quantity}
              />
              {format(s.quantity)} / {format(s.capacity)} {s.unit} ·{" "}
              {s.direction}
              {s.demand > 0 && (
                <b>
                  Low stock · Replenish {format(s.demand)} {s.unit}
                </b>
              )}
            </div>
          ))}
        </section>
        <section>
          {heading("Recent movements", "Movements")}
          {!moves.length && "No movements recorded."}
          {moves.slice(0, 4).map((m) => (
            <div key={m.seq}>
              <time>
                {new Date(m.recordedAt).toLocaleString()}
                {m.recordedBy && " · " + m.recordedBy}
              </time>
              <strong>
                {m.label}
                {m.consistName && " · " + m.consistName}
              </strong>
              {m.origin} → {m.destination}
            </div>
          ))}
        </section>
        <section>
          {heading("Recent deliveries", "Freight")}
          {!receipts.length && "No confirmed deliveries."}
          {receipts.slice(0, 4).map((r) => (
            <div key={r.id}>
              <time>{r.date} · simulation time</time>
              <strong>
                {r.car} · {r.cargo}
              </strong>
              {r.origin} → {r.destination}
            </div>
          ))}
        </section>
        <section className="md:col-span-2">
          {heading("Named consists", "Consists")}
          {!layout.consists.length && "No consists assembled."}
          {layout.consists.map((c) => (
            <div key={c.id}>
              <strong>{c.name}</strong>
              {c.members.map((id) => cars.get(id) ?? "Unknown").join(" · ")}
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
