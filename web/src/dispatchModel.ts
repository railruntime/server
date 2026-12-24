import type { Order } from "./freight";

export function stepIndex(order: Order, current: string) {
  return {
    assigned: current === order.pickup ? 1 : 0,
    loading: 2,
    loaded: current === order.dropoff ? 4 : 3,
    unloading: 5,
  }[order.stage];
}

export function nextWork(order: Order, current: string) {
  const step = stepIndex(order, current);
  const handling = step === 2 || step === 5;
  if (handling && order.remaining > 0)
    return {
      status: "Waiting",
      action: order.remaining + " simulated min left",
    };
  const action = [
    "Spot empty car",
    "Start loading",
    "Confirm load",
    "Spot loaded car",
    "Start unloading",
    "Confirm delivery",
  ][step];
  return {
    status: handling ? "Ready" : step === 0 || step === 3 ? "Move" : "At stop",
    action,
  };
}

export function atLocation(order: Order, current: string, location: string) {
  if (location === "unknown") return !current;
  return (
    !location ||
    current === location ||
    order.pickup === location ||
    order.dropoff === location
  );
}

// A manifest follows the physical lineup. Keep train order inside each stop.
// Only the next task goes on the switch list. An empty car still shows its
// eventual destination on the waybill but cannot be delivered yet.
export function manifestFor(members: string[], orders: Order[], here: string) {
  const byCar = new Map(orders.map((o) => [o.carId, o]));
  const jobs = members.flatMap((id) => byCar.get(id) ?? []);
  const stops = new Map<string, Order[]>();
  for (const job of jobs) {
    const place =
      job.stage === "assigned" || job.stage === "loading"
        ? job.pickup
        : job.dropoff;
    const group = stops.get(place) ?? [];
    group.push(job);
    stops.set(place, group);
  }
  return {
    jobs,
    stops: [...stops].sort(
      ([a], [b]) => Number(b === here) - Number(a === here),
    ),
    handling: jobs.find(
      (o) => o.stage === "loading" || o.stage === "unloading",
    ),
  };
}
