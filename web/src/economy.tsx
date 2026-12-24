import { RailroadFinances, type RailroadAccount } from "./finance";
import { ContractFields, ContractBalance, type Contract } from "./contracts";
import { useChanges } from "./live";
import { Button, RefreshButton, PageHeading, MinutesField } from "./ui";
import { useState, useEffect, useRef } from "react";
import { Pause, Play, FastForward, Settings2 } from "lucide-react";
import { inEconomy } from "./economies";
import { request } from "./request";
import { SupplyChain, type Shipment } from "./supplyChain";
import { Recipes } from "./recipes";
import "./economy.css";

type Clock = {
  date: string;
  multiplier: number;
  running: boolean;
  offline: boolean;
  revision: number;
};
export type Stock = {
  contract?: Contract;
  site: string;
  layout: string;
  locationId: string;
  available: number;
  needed: number;
  linked: boolean;
  flowMinutes: number;
  suppliedMinutes: number;
  blocked: boolean;
  industryId: string;
  commodityId: string;
  direction: "produces" | "consumes";
  industry: string;
  commodity: string;
  location: string;
  unit: string;
  configured: boolean;
  enabled: boolean;
  capacity: number;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  rate: number;
  threshold: number;
  target: number;
  demand: number;
};
type Runtime = { industryId: string; enabledMinutes: number; productiveMinutes: number };
type Statement = {
  received: number;
  sent: number;
  contractLoads: number;
  lateLoads: number;
  worstDelay: number;
  industryId: string;
  industry: string;
  sales: string;
  production: string;
  purchases: string;
  transfers: string;
  margin: string;
};
export type Snapshot = { runtime: Runtime[]; railroad: RailroadAccount; shipments: Shipment[]; clock: Clock; stocks: Stock[]; statements: Statement[] };

function Statements({ rows }: { rows: Statement[] }) {
  return (
    <section className="freightStatements">
      <h2>Industry accounts</h2>
      <p className="meta">
        All completed deliveries · credits. Freight margin is sales less production,
        purchases and transfer fees. Customers pay the transfer fee.
      </p>
      {rows.length === 0 ? (
        <p>Set prices and costs on producing inventories. Accounts appear after delivery.</p>
      ) : (
        <div className="statementScroll" tabIndex={0} role="region" aria-label="Industry balances">
          <table>
            <thead>
              <tr>
                <th>Industry</th><th>Sales</th><th>Production</th>
                <th>Purchases</th><th>Transfers</th><th>Freight margin</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.industryId}>
                  <th scope="row">{r.industry}</th>
                  <td>{r.sales}</td><td>{r.production}</td>
                  <td>{r.purchases}</td><td>{r.transfers}</td>
                  <td><strong>{r.margin}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
type Write = (body: object) => Promise<boolean>;
export const format = (v: number) =>
  v.toLocaleString(undefined, { maximumFractionDigits: 3 });

function ClockPanel({
  advanceMinutes,
  open,
  clock,
  busy,
  write,
}: {
  advanceMinutes: number;
  open: boolean;
  clock: Clock;
  busy: boolean;
  write: Write;
}) {
  const [settings, setSettings] = useState(open);
  const date = new Date(clock.date + "Z");
  return (
    <section className="clock">
      <div className="clockFace">
        <div>
          <b>Simulation clock · {clock.running ? "Running" : "Paused"}</b>
          <div className="simTime">
            {clock.date.slice(11)} <small>{clock.multiplier}×</small>
          </div>
          <div>
            {date.toLocaleDateString(undefined, {
              dateStyle: "long",
              timeZone: "UTC",
            })}
          </div>
        </div>
        <div className="clockActions">
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              setSettings(false);
              void write({ action: clock.running ? "pause" : "resume" });
            }}
          >
            {clock.running ? (
              <>
                <Pause size={16} />
                Pause
              </>
            ) : (
              <>
                <Play size={16} />
                Resume
              </>
            )}
          </Button>
          <Button
            disabled={busy || clock.running}
            onClick={() => setSettings(!settings)}
          >
            <Settings2 size={17} />
            Clock settings
          </Button>
        </div>
      </div>
      {clock.running ? (
        <p className="meta">
          Time advances on the server. Pause to edit inventories or advance
          manually.
        </p>
      ) : settings ? (
        <form
          className="stack"
          key={clock.revision}
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const next = String(f.get("date"));
            if (
              await write({
                action: "settings",
                multiplier: Number(f.get("multiplier")),
                date: next === clock.date ? "" : next,
                offline: f.has("offline"),
              })
            )
              setSettings(false);
          }}
        >
          <div className="fields">
            <label>
              Simulation date and time
              <input
                name="date"
                type="datetime-local"
                defaultValue={clock.date}
                required
              />
            </label>
            <label>
              Speed multiplier
              <input
                type="number"
                name="multiplier"
                required
                min="1"
                max="1440"
                defaultValue={clock.multiplier}
              />
            </label>
          </div>
          <label className="clear">
            <input
              type="checkbox"
              defaultChecked={clock.offline}
              name="offline"
            />
            Continue a running clock during server downtime
          </label>
          <div className="meta">
            Changing the calendar sets the displayed time without changing
            stock. Use Advance to process elapsed time.
          </div>
          <Button type="submit" variant="primary" disabled={busy}>
            Save clock settings
          </Button>
        </form>
      ) : (
        <form
          className="advance"
          key={clock.revision}
          onSubmit={(e) => {
            e.preventDefault();
            void write({
              action: "advance",
              minutes: Number(new FormData(e.currentTarget).get("minutes")),
            });
          }}
        >
          <MinutesField
            label="Simulated minutes"
            name="minutes"
            key={advanceMinutes}
            defaultValue={advanceMinutes}
          />
          <Button type="submit" variant="primary" disabled={busy}>
            <FastForward size={18} />
            Advance
          </Button>
        </form>
      )}
    </section>
  );
}
function StockPanel({
  stock: s,
  busy,
  running,
  write,
}: {
  stock: Stock;
  busy: boolean;
  running: boolean;
  write: Write;
}) {
  const [edit, setEdit] = useState(false);
  const isInput = s.direction === "consumes";
  const key = {
    industryId: s.industryId,
    commodityId: s.commodityId,
    direction: s.direction,
  };
  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const quantity = f.get("quantity");
    if (
      await write({
        ...key,
        contract: !isInput ? undefined : f.has("contract")
          ? {quantity: Number(f.get("cycleQuantity")), minutes: Number(f.get("cycleMinutes")), latePercent: Number(f.get("latePercent"))}
          : {quantity: 0, minutes: 0, latePercent: 0},
        capacity: Number(f.get("capacity")),
        quantity: quantity === "" ? undefined : Number(quantity),
        unitPrice: Number(f.get("unitPrice")),
        unitCost: Number(f.get("unitCost")),
        rate: Number(f.get("rate")),
        threshold: Number(f.get("threshold")),
        target: Number(f.get("target")),
        enabled: f.has("enabled"),
      })
    )
      setEdit(false);
  }
  const number = { type: "number", min: "0", step: "0.001", max: "1000000000" };
  return (
    <section className="stock">
      <div className="stockTitle">
        <b>
          {s.direction} · {s.commodity}
        </b>
        <span>
          {!s.configured
            ? "Not configured"
            : s.enabled
              ? "Enabled"
              : "Disabled"}
        </span>
      </div>
      <h2>{s.industry}</h2>
      <div className="meta">{s.location}</div>
      {s.configured && (
        <>
          <div className="balance">
            <strong>{format(s.quantity)}</strong> / {format(s.capacity)}{" "}
            {s.unit}
          </div>
          <progress
            aria-label={s.industry + " " + s.commodity + " inventory"}
            value={s.quantity}
            max={s.capacity}
          />
          <div className="meta">
            {isInput ? "Consumption" : "Production"} · {format(s.rate)} {s.unit}{" "}
            per hour{s.linked && " · Linked to recipe"}
          </div>
          {!isInput && (
            <div className="meta">
              Sale {s.unitPrice.toFixed(2)} · Cost {s.unitCost.toFixed(2)} credits per {s.unit}
            </div>
          )}
          {s.contract ? <ContractBalance stock={s} /> : s.demand > 0 && (
            <div className="demand">
              Low stock · Replenish {format(s.demand)} {s.unit}
            </div>
          )}
        </>
      )}
      {edit && !running ? (
        <form className="stack" onSubmit={submit}>
          <div className="coords">
            <label>
              Capacity ({s.unit})
              <input
                {...number}
                min="0.001"
                required
                name="capacity"
                defaultValue={s.capacity || ""}
              />
            </label>
            <label>
              {s.configured ? "Set stock" : "Starting stock"}
              <input
                {...number}
                name="quantity"
                required={!s.configured}
                placeholder={s.configured ? "Keep current" : "0"}
                defaultValue={s.configured ? "" : 0}
              />
            </label>
          </div>
          <label>
            {isInput ? "Consumption" : "Production"} rate ({s.unit}/hour)
            <input {...number} name="rate" required defaultValue={s.rate} />
          </label>
          {!isInput && (
            <div className="coords">
              <label>
                Sale price (credits/{s.unit})
                <input {...number} step="0.01" name="unitPrice" required defaultValue={s.unitPrice} />
              </label>
              <label>
                Production cost (credits/{s.unit})
                <input {...number} step="0.01" name="unitCost" required defaultValue={s.unitCost} />
              </label>
            </div>
          )}
          {isInput && (
            <>
              <div className="coords">
                <label>
                  Reorder at
                  <input
                    {...number}
                    name="threshold"
                    required
                    defaultValue={s.threshold}
                  />
                </label>
                <label>
                  Target stock
                  <input
                    {...number}
                    name="target"
                    required
                    defaultValue={s.target}
                  />
                </label>
              </div>
              <div className="meta">
                Without a contract, stock at or below the threshold triggers orders up to the target.
              </div>
              <ContractFields stock={s} />
            </>
          )}
          <label className="clear">
            <input
              name="enabled"
              type="checkbox"
              defaultChecked={!s.configured || s.enabled}
            />
            Enable this inventory
          </label>
          <div className="actions">
            <Button type="submit" variant="primary" disabled={busy}>
              Save inventory
            </Button>
            <Button disabled={busy} onClick={() => setEdit(false)}>
              Cancel
            </Button>
            {s.configured && (
              <Button
                variant="danger"
                disabled={busy}
                onClick={async () => {
                  if (
                    confirm(
                      "Remove " +
                        s.commodity +
                        " inventory and its settings at " +
                        s.industry +
                        "?",
                    ) &&
                    (await write({ ...key, remove: true }))
                  )
                    setEdit(false);
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </form>
      ) : (
        <Button
          className="mt-3"
          disabled={running || busy}
          onClick={() => setEdit(true)}
        >
          {s.configured ? "Edit inventory" : "Configure inventory"}
        </Button>
      )}
    </section>
  );
}

export function Economy({
  economyId,
  showIndustries,
  showFreight,
  advanceMinutes,
}: {
  advanceMinutes: number;
  economyId: string;
  showFreight?: (orderId?: number) => void;
  showIndustries?: () => void;
}) {
  const [state, setState] = useState<Snapshot>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const panel = useRef<HTMLDivElement>(null);
  const [waiting, setWaiting] = useState(false);
  async function load(background = false) {
    const n = ++seq.current;
    try {
      const next = await request<Snapshot>(inEconomy("economy", economyId));
      if (seq.current === n) {
        if (
          background &&
          panel.current?.querySelector("form[data-edited]") &&
          state?.clock.revision !== next.clock.revision
        ) {
          setWaiting(true);
          return;
        }
        setWaiting(false);
        setState(next);
        setError("");
      }
    } catch (e) {
      if (seq.current === n) setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useChanges(
    ["simulation", "freight", "railroad"],
    () => void load(true),
    busy,
  );
  async function write(resource: "inventory" | "clock" | "recipe" | "railroad", body: object) {
    if (!state || busy) return false;
    setBusy(true);
    seq.current++;
    try {
      await request(
        inEconomy("economy/" + resource, economyId),
        { ...body, revision: state.clock.revision },
        resource === "clock" ? "POST" : "PUT",
      );
      await load();
      return true;
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo(0, 0);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      ref={panel}
      onChangeCapture={(e) => {
        const input = e.target;
        if (
          (input instanceof HTMLInputElement ||
            input instanceof HTMLSelectElement) &&
          input.form
        )
          input.form.dataset.edited = "true";
      }}
    >
      {waiting && (
        <div role="alert">
          Simulation changed elsewhere. Your edits are still here.{" "}
          <Button onClick={() => void load()}>Discard edits and refresh</Button>
        </div>
      )}
      {showIndustries && (
        <>
          <PageHeading
            title="Economy"
            description="Run an operating session or advance by hand. Only enabled inventories change."
          />
        </>
      )}
      {error && (
        <div role="alert">
          {error} <RefreshButton onClick={() => void load()} />
        </div>
      )}
      {!state && !error && <section>Loading economy…</section>}
      {state && (
        <>
          <ClockPanel
            advanceMinutes={advanceMinutes}
            open={!showIndustries}
            clock={state.clock}
            busy={busy}
            write={(body) => write("clock", body)}
          />
          {showIndustries && (
            <>
              <SupplyChain state={state} openFreight={showFreight} />
              <Recipes
                key={state.clock.revision}
                stocks={state.stocks}
                running={state.clock.running}
                busy={busy}
                save={(body) => write("recipe", body)}
              />
              <RailroadFinances
                key={state.clock.revision}
                account={state.railroad}
                running={state.clock.running}
                busy={busy}
                save={(body) => write("railroad", body)}
              />
              <Statements rows={state.statements} />
              <div className="stockTools">
                <h2>
                  Industry inventories{" "}
                  <em>
                    {state.stocks.filter((s) => s.enabled).length} enabled
                  </em>
                </h2>
                <RefreshButton disabled={busy} onClick={() => void load()} />
              </div>
              {!state.stocks.length ? (
                <section>
                  <p>
                    Assign a layout to this economy, then define a producer or
                    consumer at one of its locations.
                  </p>
                  <Button onClick={showIndustries}>Open industries</Button>
                </section>
              ) : (
                <div className="stockGrid">
                  {state.stocks.map((s) => (
                    <StockPanel
                      key={
                        s.industryId +
                        s.commodityId +
                        s.direction +
                        state.clock.revision
                      }
                      stock={s}
                      running={state.clock.running}
                      busy={busy}
                      write={(body) => write("inventory", body)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
