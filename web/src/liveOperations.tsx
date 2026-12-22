import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  TrainFront,
  Unplug,
  OctagonAlert,
} from "lucide-react";
import { useChanges, type Connection } from "./live";
import { label, type Consist } from "./layoutModel";
import type { Equipment } from "./main";
import { monitorRows, type Feed, type Reading } from "./monitorModel";
import { PageHeading, RefreshButton } from "./ui";
import { request } from "./request";
import "./liveOperations.css";

function useReadings() {
  const [snapshot, set] = useState<{ feed: Feed; updated: Date }>();
  const [failed, fail] = useState(false);
  const active = useRef(false),
    pending = useRef(false);
  async function refresh() {
    if (active.current) {
      pending.current = true;
      return;
    }
    active.current = true;
    try {
      const feed = await request<Feed>(
        "throttle/live",
        undefined,
        "GET",
        undefined,
        AbortSignal.timeout(5000),
      );
      set({ feed, updated: new Date() });
      fail(false);
    } catch {
      fail(true);
    } finally {
      active.current = false;
      if (pending.current) {
        pending.current = false;
        void refresh();
      }
    }
  }
  useChanges(["throttle", "railroad"], refresh);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, []);
  return { snapshot, failed, refresh };
}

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
  equipment: Equipment[];
  consists: Consist[];
  connection: Connection;
};
export function LiveOperations({ equipment, consists, connection }: Props) {
  const { snapshot, failed, refresh } = useReadings();
  const [query, search] = useState("");
  const [filter, select] = useState("All");
  const rows = monitorRows(
    snapshot?.feed ?? {},
    equipment
      .filter((e) => e.kind === "Locomotive")
      .map((e) => ({ id: e.id, name: label(e), out: e.outOfService })),
    consists,
  );
  const active = rows.filter((row) => row.reading?.owner);
  const operators = new Set(active.map((r) => r.reading?.owner));
  const faults = rows.filter((row) => row.fault);
  const visible = (
    filter === "Active" ? active : filter === "Faults" ? faults : rows
  ).filter((row) => row.search.includes(query.trim().toLowerCase()));
  return (
    <>
      <PageHeading
        title="Live operations"
        description="Read-only simulator monitor. Keep the throttle open in a separate visible window."
      >
        {snapshot && (
          <span className="text-sm">
            Updated {snapshot.updated.toLocaleTimeString()}
          </span>
        )}
        <RefreshButton onClick={refresh} />
      </PageHeading>
      {failed ? (
        <p role="alert">
          Refresh failed.{" "}
          {snapshot
            ? "Showing the last received readings."
            : "Waiting for simulator readings."}
        </p>
      ) : (
        connection !== "Live" && (
          <p role="status">
            Live updates interrupted. Checking every five seconds.
          </p>
        )
      )}
      {!snapshot ? (
        !failed && <section>Loading simulator readings…</section>
      ) : (
        <section className="monitor">
          <div className="monitorCounts">
            {[
              [active.length, "Active throttles"],
              [operators.size, "Operators"],
              [active.filter((r) => r.reading!.speed > 0).length, "Moving"],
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
                    ? "No emergency stops or lost links."
                    : "No throttles in use."}
            </p>
          ) : (
            <>
              <div className="monitorLine monitorHeader" aria-hidden="true">
                <span>Throttle</span>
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
                          <strong>{row.name}</strong>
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
                          {row.out && <small>Out of service</small>}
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
                        className={row.fault ? "monitorFault" : "monitorLink"}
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
                        {!row.fault &&
                          (r
                            ? "Connected"
                            : row.out
                              ? "Unavailable"
                              : "Not opened")}
                      </span>
                    </div>
                    {row.units.map((u) => (
                      <div className="monitorLine monitorUnit" key={u.id}>
                        <span>{u.name}</span>
                        <Motion value={u} />
                      </div>
                    ))}
                  </article>
                );
              })}
            </>
          )}
          <div className="mt-4 text-sm text-slate-600">
            Each controlled consist counts once. Faults include latched
            emergency stops and simulated link loss.
          </div>
        </section>
      )}
    </>
  );
}
