// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { ReadinessLabel, type FleetStatus } from "./fleetFrame";
import { reports, states, type Status } from "./readiness";
import { RefreshButton, Button } from "./ui";
import { HistoryButton } from "./locomotiveHistory";
const labels = { all: "All", ...reports };
const colors = {
  failed: "text-red-800",
  changed: "text-amber-800",
  review: "text-amber-800",
  untested: "text-slate-600",
  passed: "text-emerald-800",
};
type Filter = keyof typeof labels;
export function FleetReadiness({
  review,
  history,
  live,
}: {
  review: (id: string) => void;
  history: (id: string) => void;
  live: FleetStatus;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [state, choose] = useState<Status | "all">("all");
  const [search, setSearch] = useState("");
  const fleet = live.evidence ?? [];
  const error = live.reportError;
  const loading = !live.evidence && !error;
  const query = search.toLowerCase().trim();
  const visible = fleet.filter(
    (u) =>
      (state === "all" || state === live.assessment.get(u.id)?.status) &&
      (filter === "all" || filter === u.status) &&
      [u.name, u.model, live.snapshot?.frame.decoders[u.id]?.name]
        .join(" ")
        .toLowerCase()
        .includes(query),
  );
  return (
    <section aria-label="Fleet readiness">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Fleet readiness · Simulation</h2>
          <p className="mt-1 text-sm text-slate-600">
            Bench readiness combines service, commissioning and live checks. It
            grants no control and cannot verify hardware.
          </p>
        </div>
        <RefreshButton onClick={live.recheck} disabled={loading} />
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
            {(["all", ...Object.keys(states)] as (Status | "all")[]).map(
              (key) => (
                <Button
                  key={key}
                  aria-pressed={state === key}
                  variant={state === key ? "primary" : "secondary"}
                  onClick={() => choose(key)}
                >
                  {key === "all" ? "All" : states[key]}{" "}
                  <span className="tabular-nums">
                    {
                      fleet.filter(
                        (u) =>
                          key === "all" ||
                          live.assessment.get(u.id)?.status === key,
                      ).length
                    }
                  </span>
                </Button>
              ),
            )}
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <label>
              Commissioning{" "}
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
              >
                {(Object.keys(labels) as Filter[]).map((key) => (
                  <option value={key} key={key}>
                    {labels[key]} (
                    {
                      fleet.filter((u) => key === "all" || u.status === key)
                        .length
                    }
                    )
                  </option>
                ))}
              </select>
            </label>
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
              className="grid items-center gap-2 border-t border-slate-200 py-4 sm:grid-cols-[1fr_1.4fr_1.3fr_auto] sm:gap-4"
            >
              <div className="wrap-anywhere">
                <strong>{u.name}</strong>
                <div className="text-sm text-slate-600">{u.model}</div>
                {live.snapshot?.frame.decoders[u.id] && (
                  <div className="text-sm text-slate-600">
                    Bench · {live.snapshot.frame.decoders[u.id].name}
                  </div>
                )}
              </div>
              <div>
                <ReadinessLabel fleet={live} id={u.id} details />
                {live.assessment.get(u.id)?.status === "ready" && (
                  <div className="text-sm text-slate-600">
                    Settings confirmed · Stationary
                  </div>
                )}
              </div>
              <div className="text-sm">
                <span>Report · </span>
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
                <div className="text-sm text-slate-600">
                  {u.tested
                    ? new Date(u.tested).toLocaleString()
                    : u.clockError
                      ? "No eligible run"
                      : "No report imported"}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <HistoryButton name={u.name} open={() => history(u.id)} />
                <Button
                  aria-label={"Reports for " + u.name}
                  onClick={() => review(u.id)}
                >
                  Reports
                </Button>
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
