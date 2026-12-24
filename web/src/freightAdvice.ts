// SPDX-License-Identifier: AGPL-3.0-only
import type { Snapshot, Stock } from "./economy";
import type { Shipment } from "./supplyChain";

type Priority = { minutes: number; reasons: string[] };
type Advice = Priority & { customer: Stock; supplier: Stock; load: Shipment };

function priority(due?: number): Priority {
  const reasons: string[] = [];
  if (due !== undefined) {
    reasons.push(
      due < 0
        ? "Contract overdue by " + -due + " min"
        : due === 0
          ? "Contract due now"
          : "Contract due in " + due + " min",
    );
  }
  return { minutes: due ?? Infinity, reasons };
}

// Use the first bottleneck across all linked flows. A single load may
// address only one of several tied constraints, or help at both ends.
function constraint(p: Priority, s: Stock, limits: Map<string, number>) {
  if (!s.enabled) return;
  const input = s.direction === "consumes";
  if (s.linked) {
    if (s.flowMinutes >= 60 || limits.get(s.industryId) !== s.flowMinutes)
      return;
    p.minutes = Math.min(p.minutes, s.flowMinutes);
    const when = s.flowMinutes
      ? " stops in " + s.flowMinutes + " min"
      : " stopped";
    p.reasons.push(
      s.industry +
        when +
        (input
          ? " · needs " + s.commodity
          : " · free " + s.commodity + " storage"),
    );
  } else if (input && s.rate > 0 && s.quantity < s.rate) {
    const minutes = Math.ceil((60 * s.quantity) / s.rate);
    p.minutes = Math.min(p.minutes, minutes);
    p.reasons.push(
      minutes ? "Stock runs out in about " + minutes + " min" : "Out of stock",
    );
  }
}

export function freightAdvice({
  stocks,
  shipments,
}: Pick<Snapshot, "stocks" | "shipments">) {
  const inputs = new Map<string, Stock>();
  const outputs = new Map<string, Stock>();
  const limits = new Map<string, number>();
  for (const s of stocks) {
    (s.direction === "consumes" ? inputs : outputs).set(
      s.industryId + ":" + s.commodityId,
      s,
    );
    if (s.linked) {
      const current = limits.get(s.industryId) ?? 60;
      // A freight move cannot restart a disabled recipe.
      limits.set(
        s.industryId,
        s.enabled ? Math.min(current, s.flowMinutes) : -1,
      );
    }
  }
  const booked: Advice[] = [];
  for (const load of shipments) {
    const customer = inputs.get(load.customerId + ":" + load.commodityId);
    const supplier = outputs.get(load.supplierId + ":" + load.commodityId);
    if (!customer || !supplier) continue;
    const p = priority(load.dueIn);
    constraint(p, customer, limits);
    // Loading confirmation debits stock. Later stages cannot free more space.
    if (load.stage === "assigned" || load.stage === "loading")
      constraint(p, supplier, limits);
    if (!p.reasons.length) p.reasons.push("Routine replenishment");
    booked.push({ ...p, load, customer, supplier });
  }
  booked.sort(
    (a, b) =>
      a.minutes - b.minutes ||
      Number(a.load.remaining > 0) - Number(b.load.remaining > 0) ||
      a.load.orderId - b.load.orderId,
  );

  const demand = [];
  for (const customer of inputs.values()) {
    if (!customer.enabled || customer.needed <= 0) continue;
    const p = priority(customer.contract?.dueIn);
    constraint(p, customer, limits);
    demand.push({ ...p, customer });
  }
  demand.sort(
    (a, b) =>
      a.minutes - b.minutes ||
      a.customer.industry.localeCompare(b.customer.industry),
  );
  return { booked, demand };
}
