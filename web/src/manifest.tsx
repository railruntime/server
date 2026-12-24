// SPDX-License-Identifier: AGPL-3.0-only
import { Deadline } from "./contracts";
import { manifestFor, nextWork } from "./dispatchModel";
import { locationName, type Consist, type Layout } from "./layoutModel";
import type { Board } from "./freight";
import { Button } from "./ui";

export function Manifest({
  train,
  layout,
  board,
  sheet,
  here,
  describe,
  username,
  selected,
  pick,
  locked,
  busy,
  assign,
}: {
  train: Consist;
  layout: Layout;
  board: Board;
  sheet: ReturnType<typeof manifestFor>;
  here: string;
  describe: (id: string) => string;
  username: string;
  selected: number;
  pick: (id: number, candidate?: string) => void;
  locked: boolean;
  busy: boolean;
  assign: (action: "claimManifest" | "releaseManifest") => void;
}) {
  const { jobs, stops } = sheet;
  const coupled = new Set(layout.consists.flatMap((t) => t.members));
  const local = new Set(
    layout.positions
      .filter((p) => here && p.locationId === here)
      .map((p) => p.equipmentId),
  );
  const pickups = board.orders.filter(
    (o) =>
      local.has(o.carId) &&
      !coupled.has(o.carId) &&
      (o.stage === "assigned" || o.stage === "loaded"),
  );
  const other = jobs.find((o) => o.owner && o.owner !== username);
  const mine = jobs.filter((o) => o.owner === username).length;
  return (
    <div
      className="my-3 max-h-96 overflow-auto rounded border border-stone-300 text-sm"
      role="region"
      aria-label="Train manifest"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-100 px-3 py-2">
        <div>
          <strong>{train.name} · Manifest</strong>
          <div>
            {jobs.length} active {jobs.length === 1 ? "order" : "orders"} ·{" "}
            {train.members.length} units at {locationName(layout, here)}
          </div>
        </div>
        {board.sessionId > 0 && jobs.length > 1 && !other && (
          <div className="flex flex-wrap gap-2">
            {mine < jobs.length && (
              <Button disabled={busy} onClick={() => assign("claimManifest")}>
                Claim manifest
              </Button>
            )}
            {mine > 0 && (
              <Button disabled={busy} onClick={() => assign("releaseManifest")}>
                Release manifest
              </Button>
            )}
          </div>
        )}
      </div>
      {other && (
        <p className="px-3 py-2 text-amber-900">
          Coordinate with {other.owner} on order #{other.id} before moving this
          train.
        </p>
      )}
      {stops.length === 0 && (
        <p className="px-3 py-2">No active orders aboard in this economy.</p>
      )}
      {stops.map(([place, rows]) => (
        <div key={place}>
          <div className="border-t border-stone-200 px-3 py-2 font-semibold">
            {locationName(layout, place)} ·{" "}
            {place === here ? "Work here" : "Next work"}
          </div>
          {rows.map((o) => (
            <button
              key={o.id}
              type="button"
              className="block w-full border-l-4 border-transparent px-3 py-2 text-left hover:bg-stone-50 aria-pressed:border-teal-800 aria-pressed:bg-teal-50 disabled:opacity-70"
              aria-label={"Open order #" + o.id}
              aria-pressed={o.id === selected}
              disabled={locked}
              onClick={() => pick(o.id)}
            >
              <span className="flex flex-wrap justify-between gap-1">
                <strong>
                  #{o.id} · {describe(o.carId)}
                </strong>
                <span>{o.owner || "Unclaimed"}</span>
              </span>
              <span className="block">
                {o.cargo} · {o.supplier} → {o.customer}
              </span>
              <Deadline dueIn={o.dueIn} />
              <span className="font-medium text-teal-900">
                {nextWork(o, here).action}
              </span>
            </button>
          ))}
        </div>
      ))}
      {pickups.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-stone-200 px-3 py-2">
          <strong>Available here</strong>
          {pickups.map((o) => (
            <Button
              key={o.id}
              disabled={locked || (!!o.owner && o.owner !== username)}
              onClick={() => pick(o.id, train.id)}
            >
              Pick up #{o.id} · {describe(o.carId)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
