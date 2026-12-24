import { ReadinessLabel } from "./fleetFrame";
import { HistoryButton } from "./locomotiveHistory";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  TrainFront,
  Unplug,
  OctagonAlert,
} from "lucide-react";
import { type Connection } from "./live";
import { label, type Consist } from "./layoutModel";
import type { Equipment } from "./main";
import {
  monitorRows,
  decoderFault,
  decoderSummary,
  type Reading,
} from "./monitorModel";
import { PageHeading, RefreshButton } from "./ui";
import type { FleetStatus } from "./fleetFrame";
import "./liveOperations.css";

function Motion({
  value,
}: {
  value: Pick<Reading, "speed" | "target" | "reverse">;
}) {
  const Direction = value.reverse ? ArrowLeft : ArrowRight;
  return (
    <>
      <div className="monitorSpeed">
        <div className="flex justify-between gap-2">
          <strong>{value.speed}%</strong>
          <span>Target {value.target}%</span>
        </div>
        <progress aria-label="Simulated speed" max={100} value={value.speed} />
      </div>
      <span className="monitorDirection">
        <Direction size={16} />
        {value.reverse ? "Reverse" : "Forward"}
      </span>
    </>
  );
}

type Props = {
  history?: (id: string) => void;
  fleet: FleetStatus;
  equipment: Equipment[];
  consists: Consist[];
  connection: Connection;
};
export function LiveOperations({
  history,
  fleet,
  equipment,
  consists,
  connection,
}: Props) {
  const { snapshot, failed, refresh } = fleet;
  const [query, search] = useState("");
  const [filter, select] = useState("All");
  const rows = monitorRows(
    snapshot?.frame.layout ?? {},
    equipment
      .filter((e) => e.kind === "Locomotive")
      .map((e) => ({ id: e.id, name: label(e), out: e.outOfService })),
    consists,
    snapshot?.frame.decoders,
  );
  const active = rows.filter((row) => row.active);
  const benches = rows.flatMap((row) => row.benches);
  const faults = rows.filter((row) => row.fault);
  const visible = (
    filter === "Active" ? active : filter === "Faults" ? faults : rows
  ).filter((row) => row.search.includes(query.trim().toLowerCase()));
  return (
    <>
      <PageHeading
        title="Live operations"
        description="Read-only monitor. Layout and bench controls operate independently."
      >
        {snapshot && (
          <span className="text-sm">
            Updated {snapshot.updated.toLocaleTimeString()}
          </span>
        )}
        <RefreshButton onClick={refresh} />
      </PageHeading>
      {failed ? (
        <p role="alert">Live readings unavailable. Retrying…</p>
      ) : (
        connection !== "Live" && (
          <p role="status">Live updates interrupted. Checking every second.</p>
        )
      )}
      {!snapshot ? (
        !failed && <section>Loading simulator readings…</section>
      ) : (
        <section className="monitor">
          <div className="monitorCounts">
            {[
              [
                active.filter((row) => row.reading?.owner).length,
                "Layout cabs",
              ],
              benches.length
                ? [
                    benches.filter((b) => b.reading.owner).length,
                    "Owned benches",
                  ]
                : [
                    new Set(active.map((r) => r.reading?.owner)).size,
                    "Operators",
                  ],
              [
                rows.filter(
                  (row) =>
                    (row.reading?.speed ?? 0) > 0 ||
                    row.benches.some(
                      (b) => b.reading.motion === 2 || !!b.reading.speed,
                    ),
                ).length,
                "Moving",
              ],
              [faults.length, "Faults"],
            ].map(([count, title]) => (
              <div
                key={title}
                className={title === "Faults" && count ? "monitorFault" : ""}
              >
                <strong>{count}</strong>
                {title}
              </div>
            ))}
          </div>
          <div className="flex items-end flex-wrap gap-3 my-5">
            <label className="grow min-w-0">
              Search
              <input
                type="search"
                placeholder="Train or operator"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <label>
              Show
              <select value={filter} onChange={(e) => select(e.target.value)}>
                {["All", "Active", "Faults"].map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          </div>
          {!visible.length ? (
            <p>
              {!rows.length
                ? "No locomotives in the roster."
                : query.trim()
                  ? "No matching readings."
                  : filter === "Faults"
                    ? "No reported faults."
                    : "No throttles in use."}
            </p>
          ) : (
            <>
              <div className="monitorLine monitorHeader" aria-hidden="true">
                <span>Layout throttle</span>
                <span>Operator</span>
                <span>Speed</span>
                <span>Direction</span>
                <span>Simulator</span>
              </div>
              {visible.map((row) => {
                const r = row.reading;
                return (
                  <article className="monitorRow" key={row.id}>
                    <div className="monitorLine">
                      <div className="monitorName">
                        <TrainFront size={18} />
                        <div>
                          <strong>{row.name}</strong>{" "}
                          {history && !row.group && (
                            <HistoryButton
                              name={row.name}
                              open={() => history(row.id)}
                            />
                          )}
                          {row.group && (
                            <small>
                              Consist
                              {row.units.length
                                ? " · " +
                                  row.units.length +
                                  (row.units.length === 1
                                    ? " locomotive"
                                    : " locomotives")
                                : ""}
                            </small>
                          )}
                          {!row.group && fleet.assessment.has(row.id) ? (
                            <ReadinessLabel fleet={fleet} id={row.id} />
                          ) : (
                            row.out && <small>Out of service</small>
                          )}
                        </div>
                      </div>
                      <span className="monitorOperator">
                        {r?.owner || "Unassigned"}
                      </span>
                      {r && (r.owner || !row.group) ? (
                        <Motion value={r} />
                      ) : (
                        <span className="monitorIdle">No active throttle</span>
                      )}
                      <span
                        className={
                          row.layoutFault ? "monitorFault" : "monitorLink"
                        }
                      >
                        {r?.emergency && (
                          <span>
                            <OctagonAlert size={16} />
                            E-stop
                          </span>
                        )}
                        {r && !r.connected && (
                          <span>
                            <Unplug size={16} />
                            Link down
                          </span>
                        )}
                        {!row.layoutFault &&
                          (r
                            ? "Connected"
                            : row.out
                              ? "Unavailable"
                              : "Not opened")}
                      </span>
                    </div>
                    {r?.functions?.length ? (
                      <div className="pb-2 text-sm">
                        Layout functions · {r.functions.join(", ")}
                      </div>
                    ) : null}
                    {row.units.map((u) => (
                      <div className="monitorLine monitorUnit" key={u.id}>
                        <span>
                          {u.name}{" "}
                          {fleet.assessment.has(u.id) && (
                            <ReadinessLabel fleet={fleet} id={u.id} />
                          )}
                          {history && (
                            <HistoryButton
                              name={u.name}
                              open={() => history(u.id)}
                            />
                          )}
                        </span>
                        <Motion value={u} />
                      </div>
                    ))}
                    {row.benches.map((b) => (
                      <div
                        key={b.id}
                        className={
                          "pb-3 text-sm " +
                          (decoderFault(b.reading)
                            ? "monitorFault"
                            : "text-slate-700")
                        }
                      >
                        <strong>Bench{row.group ? " · " + b.name : ""}</strong>{" "}
                        · {decoderSummary(b.reading)}
                      </div>
                    ))}
                  </article>
                );
              })}
            </>
          )}
          <div className="mt-4 text-sm text-slate-600">
            Moving and fault counts include each row once. Bench speed is
            simulated. Missing telemetry appears as a fault.
          </div>
        </section>
      )}
    </>
  );
}
