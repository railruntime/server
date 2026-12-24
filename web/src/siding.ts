// SPDX-License-Identifier: AGPL-3.0-only
import type { Layout } from "./layoutModel";
import type { Order } from "./freight";
import type { LocalPlan } from "./localFreight";

type Car = { id: string; kind: string };
export function recordedCars(layout: Layout, equipment: Car[]) {
  const cars = new Set(
    equipment
      .filter((e) => e.kind.toLowerCase() !== "locomotive")
      .map((e) => e.id),
  );
  const byPlace = new Map<string, Set<string>>();
  for (const p of layout.positions) {
    if (!p.locationId || !cars.has(p.equipmentId)) continue;
    if (!byPlace.has(p.locationId)) byPlace.set(p.locationId, new Set());
    byPlace.get(p.locationId)!.add(p.equipmentId);
  }
  return byPlace;
}

// Conservative demand across active orders, before assuming any departures.
export function freightWarnings(
  layout: Layout,
  equipment: Car[],
  orders: Order[],
) {
  const cars = recordedCars(layout, equipment);
  return layout.locations.flatMap((p) => {
    if (!p.carLimit) return [];
    const present = cars.get(p.id) ?? new Set<string>();
    const planned = new Set(present);
    for (const o of orders) {
      if (
        o.dropoff === p.id ||
        (o.pickup === p.id && (o.stage === "assigned" || o.stage === "loading"))
      )
        planned.add(o.carId);
    }
    return planned.size > p.carLimit
      ? [
          p.name +
            " · " +
            present.size +
            " recorded, " +
            planned.size +
            " including orders, limit " +
            p.carLimit,
        ]
      : [];
  });
}

// Replay only this train's remaining moves. Coupling at a stop does not add
// another copy of the car. A setout stays behind on subsequent visits.
export function projectStops(
  layout: Layout,
  equipment: Car[],
  members: string[],
  tasks: LocalPlan["tasks"],
) {
  const locations = recordedCars(layout, equipment);
  const train = new Set(
    members.filter((id) =>
      equipment.some(
        (e) => e.id === id && e.kind.toLowerCase() !== "locomotive",
      ),
    ),
  );
  const limits = new Map(layout.locations.map((l) => [l.id, l.carLimit]));
  return tasks.map((t) => {
    for (const parked of locations.values())
      for (const car of train) parked.delete(car);
    const here = locations.get(t.location) ?? new Set<string>();
    locations.set(t.location, here);
    for (const car of train) here.add(car);
    if (t.kind === "pickup" && t.carId) train.add(t.carId);
    if (t.kind === "setout" && t.carId) train.delete(t.carId);
    return { count: here.size, limit: limits.get(t.location) ?? 0 };
  });
}
