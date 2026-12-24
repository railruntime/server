// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import type { Snapshot } from "./economy";
import { freightAdvice } from "./freightAdvice";
import { Button } from "./ui";

export const stages = {
  assigned: "Assigned",
  loading: "Loading",
  loaded: "Loaded",
  unloading: "Unloading",
  transit: "In transit",
  confirmation: "Awaiting arrival confirmation",
  pickup: "Awaiting pickup",
};

export function DispatchAdvice({
  state,
  openFreight,
  follow,
}: {
  state: Snapshot;
  openFreight?: (id?: number) => void;
  follow: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { booked, demand } = freightAdvice(state);
  if (!booked.length && !demand.length) return null;
  const count = expanded ? undefined : 3;
  return (
    <section aria-label="Dispatch suggestions">
      <h2>Dispatch suggestions</h2>
      <p className="meta">
        Earliest deadlines, production stops and stockouts first. Estimates use
        current stocks and simulated minutes. Check crew assignments and routes
        in Freight.
      </p>
      {booked.length > 0 && (
        <h3 className="mt-4">Booked loads · {booked.length}</h3>
      )}
      {booked
        .slice(0, count)
        .map(({ load, supplier, customer, reasons }, index) => (
          <div
            key={load.orderId}
            className="flex flex-wrap items-center gap-3 border-t border-stone-200 py-3 text-sm"
          >
            <span className="font-mono text-stone-500">{index + 1}</span>
            <div className="min-w-0 grow basis-60">
              <strong>
                {supplier.industry} → {customer.industry}
              </strong>
              <div>
                #{load.orderId} · {load.amount} {customer.unit}{" "}
                {customer.commodity} · {stages[load.stage]}
                {load.connection && " · " + load.connection}
                {load.remaining > 0 &&
                  " · " + load.remaining + " min remaining"}
              </div>
              {load.dueIn !== undefined &&
                load.dueIn >= 0 &&
                load.remaining > load.dueIn && (
                  <div className="text-amber-900">
                    Current stage ends after the deadline
                  </div>
                )}
              {reasons.map((reason) => (
                <div className="meta" key={reason}>
                  {reason}
                </div>
              ))}
            </div>
            {openFreight && (
              <Button
                onClick={() =>
                  openFreight(load.connection ? undefined : load.orderId)
                }
              >
                {load.connection
                  ? "Review transfers"
                  : "Review order #" + load.orderId}
              </Button>
            )}
          </div>
        ))}
      {demand.length > 0 && (
        <h3 className="mt-4">Still to book · {demand.length}</h3>
      )}
      {demand.slice(0, count).map(({ customer, reasons }) => (
        <div
          key={customer.industryId + ":" + customer.commodityId}
          className="flex flex-wrap items-center gap-3 border-t border-stone-200 py-3 text-sm"
        >
          <div className="min-w-0 grow basis-60">
            <strong>{customer.industry}</strong> · {customer.needed}{" "}
            {customer.unit} {customer.commodity}
            <div className="meta">
              {customer.site} · {customer.layout} · {customer.location}
            </div>
            {reasons.map((reason) => (
              <div key={reason} className="meta">
                {reason}
              </div>
            ))}
          </div>
          <Button onClick={() => follow(customer.industryId)}>
            Check suppliers
          </Button>
        </div>
      ))}
      {(booked.length > 3 || demand.length > 3) && (
        <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer suggestions" : "Show all suggestions"}
        </Button>
      )}
    </section>
  );
}
