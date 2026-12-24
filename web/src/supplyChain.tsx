// SPDX-License-Identifier: AGPL-3.0-only
import { Deadline } from "./contracts";
import { IndustryPerformance } from "./industryPerformance";
import { useRef, useState } from "react";
import { ArrowRight, Factory } from "lucide-react";
import type { Snapshot, Stock } from "./economy";
import { Button } from "./ui";
import "./supplyChain.css";

const stages = {
  assigned: "Assigned", loading: "Loading", loaded: "Loaded", unloading: "Unloading",
  transit: "In transit", confirmation: "Confirm arrival", pickup: "Awaiting pickup",
};

export type Shipment = {
  dueIn?: number;
  orderId: number;
  supplierId: string;
  customerId: string;
  commodityId: string;
  amount: number;
  stage: keyof typeof stages;
  remaining: number;
  connection: string;
};

const place = (s: Stock) => [s.site, s.layout, s.location].join(" · ");
const amount = (n: number, s: Stock) => n.toLocaleString(undefined, { maximumFractionDigits: 3 }) + " " + s.unit;

function balance(s: Stock) {
  if (!s.configured) return "Unconfigured";
  if (!s.enabled) return "Disabled";
  if (s.direction === "produces") return amount(s.available, s) + " available";
  if (s.needed) return amount(s.needed, s) + " needed";
  return s.demand ? "Demand covered" : "No open demand";
}

function issue(s: Stock) {
  if (s.blocked) {
    if (!s.enabled) return "Recipe disabled";
    return s.direction === "consumes" ? "Insufficient input" : "Storage limit";
  }
  if (s.needed) return s.contract ? "Contract demand" : "Low stock";
  if (s.enabled && s.quantity === s.capacity && s.direction === "produces") return "Full";
  return "";
}

function ProductionForecast({ local }: { local: Stock[] }) {
  const flows = local.filter((s) => s.linked);
  if (!flows.length) return null;
  const now = Math.min(...flows.map((s) => s.flowMinutes));
  const supplied = Math.min(...flows.map((s) => s.suppliedMinutes));
  const limits = flows.filter((s) => s.flowMinutes === now);
  const outputs = flows.filter((s) => s.direction === "produces");
  const forecast = (minutes: number) => outputs
    .map((s) => amount(s.rate * minutes / 60, s) + " " + s.commodity)
    .join(", ");
  return (
    <section aria-label="Production forecast" className="my-4 rounded border border-stone-300 p-4">
      <h3 className="mb-2 text-base">Next simulated hour · {local[0].industry}</h3>
      <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <div>
          <strong>On hand · {now} min</strong>
          <div>{forecast(now)}</div>
        </div>
        {supplied > now && (
          <div>
            <strong>With booked inputs · {supplied} min</strong>
            <div>{forecast(supplied)}</div>
          </div>
        )}
      </div>
      {now < 60 && (
        <p className="mt-2 text-sm">
          {limits.map((s) => !s.enabled ? "Enable " + s.commodity
            : s.direction === "consumes" ? "Deliver " + s.commodity
            : "Clear storage for " + s.commodity).join(" · ")}
        </p>
      )}
      <p className="meta">{supplied > now ? "The second estimate assumes all booked inputs arrive before the hour starts. " : ""}Assumes no outbound pickups.</p>
    </section>
  );
}

export function SupplyChain({ state, openFreight }: {
  state: Snapshot;
  openFreight?: (orderId?: number) => void;
}) {
  const { stocks, shipments } = state;
  const picker = useRef<HTMLSelectElement>(null);
  const [selected, select] = useState("");
  const industries = new Map(stocks.map((s) => [s.industryId, s]));
  const focus = industries.get(selected) ?? stocks.find((s) => s.linked) ?? stocks[0];
  if (!focus) return null;
  const local = stocks.filter((s) => s.industryId === focus.industryId);
  const attention = new Set(stocks.filter(issue).map((s) => s.industryId));

  function partners(inbound: boolean) {
    const flows = local.filter((s) => s.direction === (inbound ? "consumes" : "produces"));
    return (
      <div className="chainSide">
        <h3>{inbound ? "Suppliers" : "Customers"}</h3>
        {!flows.length && <p className="meta">{inbound ? "No inputs" : "No outputs"}</p>}
        {flows.map((flow) => {
          const peers = stocks.filter((s) => s.commodityId === flow.commodityId &&
            s.direction !== flow.direction && s.industryId !== focus.industryId &&
            s.locationId !== focus.locationId);
          return (
            <div key={flow.commodityId} className="chainFlow">
              <strong>{flow.commodity}</strong>
              {!peers.length && <div className="chainAlert">No matching {inbound ? "supplier" : "customer"}</div>}
              {peers.map((peer) => {
                const orders = shipments.filter((m) => m.commodityId === flow.commodityId &&
                  m.supplierId === (inbound ? peer.industryId : focus.industryId) &&
                  m.customerId === (inbound ? focus.industryId : peer.industryId));
                return (
                  <div key={peer.industryId}>
                    <button type="button" onClick={() => select(peer.industryId)}>
                      {peer.industry} <ArrowRight size={14} aria-hidden />
                    </button>
                    <div className="meta">{place(peer)}</div>
                    <div>{balance(peer)}</div>
                    {issue(peer) && <div className="chainAlert">{issue(peer)}</div>}
                    {orders.map((m) => (
                      <div key={m.orderId} className="chainOrder">
                        <b>#{m.orderId} · {amount(m.amount, peer)}</b>
                        <div>{m.connection && m.connection + " · "}{stages[m.stage]}
                          {m.remaining > 0 && " · " + m.remaining + " min"}
                        </div>
                        <Deadline dueIn={m.dueIn} />
                        {openFreight && !m.connection && (
                          <button type="button" onClick={() => openFreight(m.orderId)}>
                            Open order #{m.orderId}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <>
    <IndustryPerformance state={state} follow={id => {
      select(id);
      picker.current?.focus({preventScroll: true});
      picker.current?.scrollIntoView({block: "center"});
    }} />
    <section className="supplyChain">
      <div className="stockTools">
        <h2>Supply chain</h2>
        {openFreight && <Button onClick={() => openFreight()}>Open freight</Button>}
      </div>
      <label>
        Follow industry
        <select ref={picker} value={focus.industryId} onChange={(e) => select(e.target.value)}>
          {[...industries.values()].map((s) => (
            <option key={s.industryId} value={s.industryId}>
              {s.industry} · {place(s)}{attention.has(s.industryId) ? " · Needs attention" : ""}
            </option>
          ))}
        </select>
      </label>
      <ProductionForecast local={local} />
      <div className="chainDiagram">
        {partners(true)}
        <ArrowRight className="chainArrow" aria-hidden />
        <div className="chainHub">
          <Factory size={22} aria-hidden />
          <h3>{focus.industry}</h3>
          <div>{place(focus)}</div>
          {local.map((s) => (
            <div key={s.direction + s.commodityId} className="chainStock">
              <b>{s.direction === "consumes" ? "In" : "Out"} · {s.commodity}</b>
              {s.configured && <>
                <progress value={s.quantity} max={s.capacity} aria-label={s.commodity + " " + s.direction} />
                <div>{amount(s.quantity,s)} of {amount(s.capacity,s)}</div>
              </>}
              <div>{balance(s)}</div>
              {issue(s) && <strong>{issue(s)}</strong>}
            </div>
          ))}
        </div>
        <ArrowRight className="chainArrow" aria-hidden />
        {partners(false)}
      </div>
      <p className="meta">Select a partner to follow the chain. Matches share a commodity. Only numbered loads are booked. Available and needed quantities exclude reservations.</p>
    </section>
    </>
  );
}
