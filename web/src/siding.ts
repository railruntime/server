// SPDX-License-Identifier: AGPL-3.0-only
import type { Layout } from "./layoutModel";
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

export type SidingUsage = {
  locationId: string;
  recorded: number;
  planned: number;
  limit: number;
};

// The server includes uncollected transfers, which have no car on the job board.
export function freightWarnings(layout: Layout, sidings: SidingUsage[]) {
  const names = new Map(layout.locations.map((l) => [l.id, l.name]));
  return sidings
    .filter((s) => s.planned >= s.limit)
    .map((s) => {
      const name = names.get(s.locationId) ?? "Unknown location";
      return (
        name +
        " · " +
        s.recorded +
        " recorded, " +
        s.planned +
        " including orders, limit " +
        s.limit
      );
    })
    .sort();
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
