// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { request } from "./request";
import { RefreshButton, Button } from "./ui";

const labels = {
  all: "All",
  failed: "Failed",
  changed: "Settings changed",
  review: "Needs review",
  untested: "Untested",
  passed: "Passed",
};
const colors = {
  failed: "text-red-800",
  changed: "text-amber-800",
  review: "text-amber-800",
  untested: "text-slate-600",
  passed: "text-emerald-800",
};
type Filter = keyof typeof labels;
type Unit = {
  id: string;
  name: string;
  model: string;
  outOfService: boolean;
  clockError: boolean;
  status: Exclude<Filter, "all">;
  tested?: string;
  changed: string[];
  failed: string[];
};

export function FleetReadiness({
  review,
  reviewing,
}: {
  review: (id: string) => void;
  reviewing: boolean;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [fleet, setFleet] = useState<Unit[]>([]);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (reviewing) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    request<Unit[]>(
      "commissioning",
      undefined,
      "GET",
      undefined,
      controller.signal,
    )
      .then((rows) => {
        if (!controller.signal.aborted) setFleet(rows);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [revision, reviewing]);
  const query = search.toLowerCase().trim();
  const visible = fleet.filter(
    (u) =>
      (filter === "all" || filter === u.status) &&
      (u.name + " " + u.model).toLowerCase().includes(query),
  );
  return (
    <section aria-label="Fleet readiness">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Fleet readiness · Simulation</h2>
          <p className="mt-1 text-sm text-slate-600">
            Latest run by bench time. A pass does not verify hardware or clear
            service restrictions.
          </p>
        </div>
        <RefreshButton
          onClick={() => refresh((n) => n + 1)}
          disabled={loading}
        />
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : loading ? (
        <p role="status">Checking reports…</p>
      ) : !fleet.length ? (
        <p className="mt-5">
          Add a locomotive to the roster to start commissioning.
        </p>
      ) : (
        <>
          <div className="my-5 flex flex-wrap items-center gap-2">
            {(Object.keys(labels) as Filter[]).map((key) => (
              <Button
                key={key}
                aria-pressed={filter === key}
                variant={filter === key ? "primary" : "secondary"}
                onClick={() => setFilter(key)}
              >
                {labels[key]}{" "}
                <span className="tabular-nums">
                  {
                    fleet.filter((u) => key === "all" || key === u.status)
                      .length
                  }
                </span>
              </Button>
            ))}
            <input
              type="search"
              className="max-w-full sm:ml-auto"
              placeholder="Find locomotive"
              aria-label="Find locomotive"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {!visible.length && <p>No locomotives match these filters.</p>}
          {visible.map((u) => (
            <div
              key={u.id}
              className="grid items-center gap-2 border-t border-slate-200 py-4 sm:grid-cols-[1fr_1.5fr_1fr_auto] sm:gap-4"
            >
              <div className="wrap-anywhere">
                <strong>{u.name}</strong>
                <div className="text-sm text-slate-600">{u.model}</div>
                {u.outOfService && (
                  <div className="text-sm font-semibold text-red-800">
                    Out of service
                  </div>
                )}
              </div>
              <div>
                <strong className={colors[u.status]}>{labels[u.status]}</strong>
                {u.clockError && (
                  <div className="text-sm text-amber-800">
                    Future-dated evidence excluded
                  </div>
                )}
                {u.status === "review" && u.tested && (
                  <div className="text-sm">
                    Legacy report · Run the updated bench
                  </div>
                )}
                {!!u.failed.length && (
                  <div className="text-sm">Failed · {u.failed.join(", ")}</div>
                )}
                {!!u.changed.length && (
                  <div className="text-sm">
                    Changed · {u.changed.join(", ")}
                  </div>
                )}
              </div>
              <div className="text-sm text-slate-600">
                {u.tested
                  ? new Date(u.tested).toLocaleString()
                  : u.clockError
                    ? "No eligible run"
                    : "No report imported"}
              </div>
              <Button
                aria-label={"Reports for " + u.name}
                onClick={() => review(u.id)}
              >
                Reports
              </Button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
