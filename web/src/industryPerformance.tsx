// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import type { Snapshot, Stock } from "./economy";

function industries(state: Snapshot) {
  const groups = new Map<string, Stock[]>();
  for (const stock of state.stocks) {
    const rows = groups.get(stock.industryId) ?? [];
    rows.push(stock);
    groups.set(stock.industryId, rows);
  }
  const accounts = new Map(state.statements.map((r) => [r.industryId, r]));
  const runtime = new Map(state.runtime.map((r) => [r.industryId, r]));
  return Array.from(groups, ([id, stocks]) => {
    const history = runtime.get(id);
    const account = accounts.get(id);
    const utilization =
      history && history.productiveMinutes / history.enabledMinutes;
    const demand = stocks.filter(
      (s) => s.enabled && s.direction === "consumes" && s.needed > 0,
    );
    const overdue = stocks.filter(
      (s) => s.enabled && s.contract && s.contract.dueIn < 0,
    );
    const recipe = stocks.filter((s) => s.linked);
    const limit = Math.min(60, ...recipe.map((s) => s.flowMinutes));
    const constraints = recipe.filter(
      (s) => limit < 60 && s.flowMinutes === limit,
    );
    return {
      id,
      stock: stocks[0],
      history,
      utilization,
      account,
      demand,
      overdue,
      constraints,
      limit,
    };
  });
}

export function IndustryPerformance({
  state,
  follow,
}: {
  state: Snapshot;
  follow: (id: string) => void;
}) {
  const [view, setView] = useState("all");
  const rows = industries(state).filter((r) => {
    switch (view) {
      case "demand":
        return r.demand.length;
      case "constraints":
        return r.constraints.length;
      case "late":
        return r.overdue.length || r.account?.lateLoads;
      case "runtime":
        return r.history;
      default:
        return true;
    }
  });
  if (view === "runtime") rows.sort((a, b) => a.utilization! - b.utilization!);
  if (view === "late")
    rows.sort(
      (a, b) => (b.account?.lateLoads ?? 0) - (a.account?.lateLoads ?? 0),
    );

  return (
    <section aria-label="Industry performance">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Industry performance</h2>
        <select
          aria-label="Industry performance filter"
          value={view}
          onChange={(e) => setView(e.target.value)}
        >
          <option value="all">All industries</option>
          <option value="demand">Unbooked demand</option>
          <option value="constraints">Production constraints</option>
          <option value="late">Late or overdue contracts</option>
          <option value="runtime">Lowest utilization first</option>
        </select>
      </div>
      <p className="meta">
        Select an industry to follow its supply chain. Service counts confirmed
        loads. Utilization measures productive minutes while a recipe was
        enabled in this economy.
      </p>
      {!rows.length && <p>No industries match this filter.</p>}
      {rows.map(
        ({
          id,
          stock,
          history,
          utilization,
          account,
          demand,
          overdue,
          constraints,
          limit,
        }) => (
          <div
            key={id}
            className="grid gap-3 border-t border-stone-200 py-3 text-sm sm:grid-cols-2 lg:grid-cols-4"
          >
            <div>
              <button
                type="button"
                aria-label={"Follow " + stock.industry}
                className="cursor-pointer text-left font-semibold underline underline-offset-4"
                onClick={() => follow(id)}
              >
                {stock.industry}
              </button>
              <div className="meta">
                {stock.site} · {stock.layout} · {stock.location}
              </div>
              <div>
                {account?.received ?? 0} received · {account?.sent ?? 0} sent
              </div>
            </div>
            <div>
              <strong>Supply now</strong>
              {demand.map((s) => (
                <div key={s.commodityId}>
                  {s.commodity} · {s.needed} {s.unit} unbooked
                </div>
              ))}
              {!demand.length && <div className="meta">No unbooked demand</div>}
              {overdue.map((s) => (
                <div key={s.commodityId} className="text-red-800">
                  {s.commodity} · {-s.contract!.dueIn} min overdue
                </div>
              ))}
            </div>
            <div>
              <strong>Contract service</strong>
              {account?.contractLoads ? (
                <>
                  <div>
                    {account.lateLoads} of {account.contractLoads} late
                  </div>
                  {account.lateLoads > 0 && (
                    <div className="meta">
                      Longest delay · {account.worstDelay} min
                    </div>
                  )}
                </>
              ) : (
                <div className="meta">No contract receipts</div>
              )}
            </div>
            <div>
              <strong>Recipe utilization</strong>
              {history && utilization !== undefined ? (
                <>
                  <div>
                    {(100 * utilization).toFixed(1)}% ·{" "}
                    {history.productiveMinutes} / {history.enabledMinutes} min
                  </div>
                  <progress
                    className="w-full accent-teal-700"
                    aria-label={stock.industry + " utilization"}
                    value={history.productiveMinutes}
                    max={history.enabledMinutes}
                  />
                </>
              ) : (
                <div className="meta">No measured runtime</div>
              )}
              {constraints.map((s) => (
                <div
                  key={s.direction + s.commodityId}
                  className="text-amber-900"
                >
                  {limit ? "Stops in " + limit + " min" : "Stopped"} ·{" "}
                  {!s.enabled
                    ? s.commodity + " disabled"
                    : s.direction === "consumes"
                      ? "Needs " + s.commodity
                      : "Clear " + s.commodity + " storage"}
                </div>
              ))}
            </div>
          </div>
        ),
      )}
      <p className="meta">
        Constraints assume current stock and no pickups or deliveries in the
        next simulated hour. History accumulates across sessions and recipe
        changes.
      </p>
    </section>
  );
}
