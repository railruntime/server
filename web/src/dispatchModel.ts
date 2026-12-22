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
