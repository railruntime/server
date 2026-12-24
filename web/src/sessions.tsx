import { accountGroups, workRows } from "./sessionMetrics";
import { SessionFinance, type SessionFinances } from "./finance";
import { useEffect, useRef, useState } from "react";
import type { Identity } from "./accounts";
import type { Equipment } from "./main";
import { label } from "./layoutModel";
import { useChanges } from "./live";
import { request } from "./request";
import { Button, PageHeading, RefreshButton } from "./ui";

const path = "operating-sessions";
type Session = {
  id: number;
  name: string;
  started: string;
  startedBy: string;
  ended: string | null;
  endedBy: string;
  seconds: number;
  minutes: number;
  moves: number;
  deliveries: number;
};
type EventRow = {
  label: string;
  origin: string;
  destination: string;
  actor: string;
};
type Report = Session &
  SessionFinances & {
    jobs: {
      orderId: number;
      car: string;
      actor: string;
      origin: string;
      destination: string;
      outcome: string;
    }[];
    crew: string[];
    equipment: { id: string; label: string }[];
    movements: EventRow[];
    receipts: EventRow[];
  };
const stamp = (value: string) => new Date(value).toLocaleString();
function duration(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function Elapsed({ seconds, asOf }: { seconds: number; asOf: number }) {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return duration(seconds + Math.max(0, Math.floor((now - asOf) / 1000)));
}

function Events({
  title,
  rows,
  total,
}: {
  title: string;
  rows: EventRow[];
  total: number;
}) {
  return (
    <div className="min-w-0">
      <h3>{title}</h3>
      {!rows.length && <div className="meta">None recorded.</div>}
      {total > rows.length && (
        <div className="meta">
          Latest {rows.length} of {total}
        </div>
      )}
      {rows.map((e, i) => (
        <div
          key={i}
          className="border-0 border-t border-solid border-slate-200 py-3 text-sm"
        >
          <strong>{e.label}</strong>
          <div>
            {e.origin} → {e.destination}
          </div>
          <div className="meta">{e.actor}</div>
        </div>
      ))}
    </div>
  );
}

function Summary({ report: r, asOf }: { report: Report; asOf: number }) {
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-4 rounded-sm bg-rail p-4 text-sm text-mist md:grid-cols-4">
        {[
          [
            "Elapsed",
            r.ended ? (
              duration(r.seconds)
            ) : (
              <Elapsed seconds={r.seconds} asOf={asOf} />
            ),
          ],
          ["Simulated minutes", r.minutes],
          ["Moves", r.moves],
          ["Deliveries", r.deliveries],
        ].map(([title, value]) => (
          <div key={String(title)}>
            {title}
            <strong className="mt-1 block font-mono text-xl text-white">
              {value}
            </strong>
          </div>
        ))}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <h3>Crew</h3>
          {r.crew.join(", ")}
        </div>
        <div>
          <h3>Equipment</h3>
          {r.equipment.map((e) => e.label).join(", ") || "None recorded."}
        </div>
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Events title="Movements" total={r.moves} rows={r.movements} />
        <Events
          title="Freight deliveries"
          total={r.deliveries}
          rows={r.receipts}
        />
      </div>
      {r.jobs.length > 0 && (
        <div className="mt-4">
          <h3>Switching assignments</h3>
          {r.jobs.map((j, i) => (
            <div
              key={i}
              className="flex flex-wrap items-baseline justify-between gap-2 border-0 border-t border-solid border-slate-200 py-3 text-sm"
            >
              <div>
                <strong>
                  #{j.orderId} · {j.car}
                </strong>
                <div>
                  {j.origin} → {j.destination}
                </div>
              </div>
              <span>
                {j.actor} · {j.outcome}
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

type Props = { identity: Identity; equipment: Equipment[] };
function Comparison({ first, second }: { first: Report; second: Report }) {
  const [a, b] = first.id < second.id ? [first, second] : [second, first];
  const groups = accountGroups(a, b);
  function rows(values: string[][]) {
    return values.map(([label, earlier, later, delta]) => (
      <tr key={label} className="border-b border-slate-200">
        <th scope="row" className="py-2 pr-2 text-left font-normal">
          {label}
        </th>
        {[earlier, later, delta].map((v, i) => (
          <td key={i} className="pl-2 tabular-nums">
            {v}
          </td>
        ))}
      </tr>
    ));
  }
  return (
    <section aria-label="Session comparison">
      <h2>Session comparison</h2>
      <div className="my-3 grid gap-2 sm:grid-cols-2">
        {[a, b].map((r, i) => (
          <div key={r.id}>
            <div className="meta">
              {i ? "Later" : "Earlier"} · #{r.id}
            </div>
            <strong>{r.name}</strong>
            <div className="meta">
              {stamp(r.started)} · {duration(r.seconds)}
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-right text-sm">
          <thead>
            <tr>
              <th className="text-left">Railroad</th>
              <th>Earlier</th>
              <th>Later</th>
              <th>Change</th>
            </tr>
          </thead>
          <tbody>{rows(workRows(a, b))}</tbody>
          {groups.map((g) => (
            <tbody key={g.id}>
              <tr>
                <th
                  scope="rowgroup"
                  colSpan={4}
                  className="pt-4 pb-1 text-left"
                >
                  {g.name} · credits
                </th>
              </tr>
              {rows(g.rows)}
            </tbody>
          ))}
        </table>
      </div>
      <p className="meta mt-3">
        Hourly rates use elapsed time. Profit per delivery includes session
        expenses and uses tracked deliveries only. A dash means missing records
        or a zero divisor.
      </p>
    </section>
  );
}

export function Sessions({ identity, equipment }: Props) {
  const [data, setData] = useState<{
    rows: Session[];
    report?: Report;
    asOf: number;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState("");
  const [pinned, setPinned] = useState<Report>();
  const [selected, setSelected] = useState(0);
  const [pages, setPages] = useState<number[]>([]);
  const version = useRef(0);
  const before = pages.at(-1);
  const viewer = identity.role === "viewer";
  async function load(selection = selected) {
    const seq = ++version.current;
    setLoading(true);
    try {
      const rows = await request<Session[]>(
        path + (before ? "?before=" + before : ""),
      );
      const id = selection || rows[0]?.id;
      const report = id ? await request<Report>(path + "/" + id) : undefined;
      if (seq === version.current) {
        setData({ rows, report, asOf: performance.now() });
        setError("");
      }
    } catch (e) {
      if (seq === version.current) setError((e as Error).message);
    } finally {
      if (seq === version.current) setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [selected, before]);
  useChanges(
    ["railroad", "freight", "simulation"],
    (change) => {
      if (!before && (change !== "simulation" || data?.rows[0]?.ended === null))
        void load();
    },
    busy || loading,
  );
  const rows = data?.rows ?? [];
  const active = !before && rows[0]?.ended === null ? rows[0] : undefined;
  const report = data?.report;
  const completed = rows.filter((s) => s.ended);
  const peak = Math.max(1, ...completed.map((s) => s.deliveries));
  const included = new Set(report?.equipment.map((e) => e.id));
  const available = equipment.filter(
    (e) => !e.outOfService && !included.has(e.id),
  );
  const [writeError, setWriteError] = useState("");
  async function change(action: string, equipmentId?: string, fields?: object) {
    if (busy) return false;
    const id = action === "start" ? undefined : active?.id;
    if (
      action === "end" &&
      !window.confirm(
        "End " +
          active?.name +
          " for everyone? Unfinished claims will be released. Freight progress and clock settings will be kept.",
      )
    )
      return false;
    setBusy(true);
    setWriteError("");
    ++version.current;
    let selection = selected;
    try {
      await request(path, {
        action,
        id,
        name: action === "start" ? name.trim() : undefined,
        equipmentId,
        ...fields,
      });
      if (action === "add") window.scrollTo(0, 0);
      if (action === "start") {
        setName("");
        selection = 0;
        setSelected(0);
      }
      return true;
    } catch (e) {
      setWriteError((e as Error).message);
      return false;
    } finally {
      await load(selection);
      setBusy(false);
    }
  }
  function select(id: number) {
    setSelected(id);
    setWriteError("");
    window.scrollTo(0, 0);
  }
  function page(next: number[]) {
    setPages(next);
    setData(undefined);
    select(0);
  }
  return (
    <div className="wrap-anywhere">
      <PageHeading
        title="Sessions"
        description="Track crew, equipment and work across the railroad. Simulated session duration follows the default economy."
      >
        <RefreshButton disabled={busy || loading} onClick={() => void load()} />
      </PageHeading>
      {error && <p role="alert">{error}</p>}
      {writeError && <p role="alert">{writeError}</p>}
      {!data && !error && <section>Loading sessions…</section>}
      {data && !before && !active && (
        <section>
          {viewer ? (
            <h2>No active session</h2>
          ) : (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void change("start");
              }}
            >
              <label className="min-w-0 grow">
                Session name
                <input
                  name="sessionName"
                  maxLength={100}
                  required
                  placeholder="Saturday local freight"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !name.trim()}
              >
                Start session
              </Button>
            </form>
          )}
        </section>
      )}
      {active && report?.id !== active.id && (
        <section>
          <Button disabled={busy} onClick={() => select(0)}>
            Return to active session
          </Button>{" "}
          {active.name}
        </section>
      )}
      {pinned && (
        <section className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>
              Pinned · {pinned.name} (#{pinned.id})
            </strong>
            <div className="meta">
              Review another completed session in history to compare.
            </div>
          </div>
          <Button onClick={() => setPinned(undefined)}>Clear comparison</Button>
        </section>
      )}
      {pinned && report?.ended && pinned.id !== report.id && (
        <Comparison first={pinned} second={report} />
      )}
      {report && data && (
        <section>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                {report.ended ? "Session summary" : "Active session"}
              </div>
              <h2 className="mt-1">{report.name}</h2>
              <div className="meta">
                Started by {report.startedBy} · {stamp(report.started)}
              </div>
              {report.ended && (
                <div className="meta">
                  Ended by {report.endedBy} · {stamp(report.ended)}
                </div>
              )}
            </div>
            {report.ended && pinned?.id !== report.id && (
              <Button onClick={() => setPinned(report)}>
                {pinned ? "Pin this session instead" : "Pin for comparison"}
              </Button>
            )}
            {!viewer && !report.ended && report.id === active?.id && (
              <div className="flex flex-wrap gap-2">
                {!report.crew.includes(identity.username) && (
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => void change("join")}
                  >
                    Join session
                  </Button>
                )}
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() => void change("end")}
                >
                  End session
                </Button>
              </div>
            )}
          </div>
          <Summary report={report} asOf={data.asOf} />
          <SessionFinance
            key={report.id}
            report={report}
            editable={!viewer && !report.ended && active?.id === report.id}
            busy={busy}
            save={(action, fields) =>
              change(action, undefined, {
                ...fields,
                expenseRevision: report.expenseRevision,
              })
            }
          />
          {!viewer && !report.ended && active?.id === report.id && (
            <>
              <div className="meta mt-4">
                <a href="#/freight">Open switching list</a> · Claims, moves and
                deliveries add crew and equipment automatically.
              </div>
              {available.length > 0 && (
                <form
                  key={report.id}
                  className="mt-3 flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void change(
                      "add",
                      String(new FormData(e.currentTarget).get("equipmentId")),
                    );
                  }}
                >
                  <label className="min-w-0 grow">
                    Additional equipment
                    <select name="equipmentId" required defaultValue="">
                      <option value="">Choose equipment</option>
                      {available.map((e) => (
                        <option key={e.id} value={e.id}>
                          {label(e)} · {e.id.slice(0, 6)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" disabled={busy}>
                    Include equipment
                  </Button>
                </form>
              )}
            </>
          )}
        </section>
      )}
      {data && (
        <section>
          <h2>Session history</h2>
          {completed.length > 1 && (
            <p className="meta">
              Delivery volume · newest first · bars relative to the busiest
              session on this page
            </p>
          )}
          {!completed.length && (
            <div className="meta">No completed sessions yet.</div>
          )}
          {completed.map((s) => (
            <div
              key={s.id}
              className="flex flex-wrap items-center justify-between gap-2 border-0 border-t border-solid border-slate-200 py-3"
            >
              <div className="min-w-0 flex-1">
                <strong>{s.name}</strong>
                {pinned?.id === s.id && " · Pinned"}
                <div className="meta">
                  {stamp(s.started)} · {duration(s.seconds)} · Moves {s.moves} ·
                  Deliveries {s.deliveries}
                </div>
                {completed.length > 1 && (
                  <div aria-hidden="true" className="mt-2 h-1 bg-slate-100">
                    <div
                      className="h-full bg-rail"
                      style={{ width: (100 * s.deliveries) / peak + "%" }}
                    />
                  </div>
                )}
              </div>
              <Button
                aria-label={"Review " + s.name}
                disabled={busy || report?.id === s.id}
                onClick={() => select(s.id)}
              >
                {report?.id === s.id ? "Viewing" : "Review"}
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {before && (
              <Button disabled={busy} onClick={() => page(pages.slice(0, -1))}>
                Newer sessions
              </Button>
            )}
            {rows.length === 25 && (
              <Button
                disabled={busy}
                onClick={() => page([...pages, rows[24].id])}
              >
                Older sessions
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
