// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { request } from "./request";
import { Button } from "./ui";

type Run = {
  id: string;
  importedBy: string;
  importedAt: string;
  clockError: boolean;
  changed: string[];
  report: {
    timestamp: string;
    suite?: string;
    wireVersion?: number;
    simulatorId?: string;
    configurationId?: string;
    locomotive: { name: string; model: string };
    checks: {
      id?: string;
      expected?: number;
      actual?: number;
      stage: string;
      passed: boolean;
      detail: string;
    }[];
  };
};
type Page = { records: Run[]; more: boolean };

function RunDetails({ run }: { run: Run }) {
  const { checks, locomotive, timestamp } = run.report;
  const legacy = !run.report.suite;
  const failed = checks.filter((check) => !check.passed).length;
  return (
    <details className="border-t border-slate-200 py-3">
      <summary className="cursor-pointer">
        <span className="font-semibold">
          {new Date(timestamp).toLocaleString()}
        </span>
        <span
          className={
            failed
              ? "ml-3 text-red-800"
              : legacy || run.clockError
                ? "ml-3 text-amber-800"
                : "ml-3 text-emerald-800"
          }
        >
          {failed
            ? failed + " failed"
            : legacy || run.clockError
              ? "Needs review"
              : checks.length + " passed"}
        </span>
        <div className="mt-1 text-sm text-slate-600">
          {run.changed.length
            ? "Different from current settings · " + run.changed.join(", ")
            : "Matches current settings"}
        </div>
        {run.clockError && (
          <div className="text-sm text-amber-800">
            Excluded from readiness · Run time is after import
          </div>
        )}
        {legacy && (
          <div className="text-sm text-amber-800">
            Legacy evidence · Run the updated bench for a current pass
          </div>
        )}
      </summary>
      <p className="my-2 text-sm">
        {locomotive.name} {locomotive.model} · Imported by {run.importedBy} on{" "}
        {new Date(run.importedAt).toLocaleString()}
      </p>
      {!legacy && (
        <details className="mb-3 text-sm">
          <summary className="cursor-pointer">
            Test suite {run.report.suite} · Wire v{run.report.wireVersion}
          </summary>
          <p>Simulator build</p>
          <code className="break-all">{run.report.simulatorId}</code>
          <p>Configuration</p>
          <code className="break-all">{run.report.configurationId}</code>
        </details>
      )}
      {Array.from(new Set(checks.map((c) => c.stage))).map((stage) => (
        <div key={stage} className="mb-3 text-sm">
          <h4 className="font-semibold">{stage}</h4>
          {checks
            .filter((c) => c.stage === stage)
            .map((c, i) => (
              <div
                key={i}
                className={
                  c.passed ? "text-slate-700" : "font-semibold text-red-800"
                }
              >
                {c.passed ? "Pass" : "Fail"} ·{" "}
                {c.expected != null && c.actual != null && c.id
                  ? Number(c.id.split(".")[1]) / 10 +
                    "% demand · expected " +
                    c.expected / 10 +
                    "% · observed " +
                    c.actual / 10 +
                    "%"
                  : c.detail}
              </div>
            ))}
        </div>
      ))}
      <details>
        <summary className="cursor-pointer text-sm font-semibold">
          Tested settings
        </summary>
        <pre className="max-h-64 overflow-auto bg-slate-50 p-2 text-xs">
          {JSON.stringify(locomotive, null, 2)}
        </pre>
      </details>
    </details>
  );
}

export function CommissionHistory({
  id,
  expanded,
}: {
  id: string;
  expanded?: boolean;
}) {
  const [page, setPage] = useState<Page>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const path = "equipment/" + id + "/commissioning";
  async function load(file?: File, before?: string) {
    setBusy(true);
    setMessage("");
    let imported = false;
    try {
      if (file) {
        if (file.size > 65536)
          throw Error("Choose a bench report up to 64 KiB.");
        const report = JSON.parse(await file.text());
        if (!report || typeof report !== "object")
          throw Error("Choose a JSON report.");
        await request(path, report);
        imported = true;
      }
      const next = await request<Page>(
        path + (before ? "?before=" + before : ""),
      );
      setPage((prev) =>
        before && prev
          ? { ...next, records: [...prev.records, ...next.records] }
          : next,
      );
      if (imported) setMessage("Report imported.");
    } catch (e) {
      setMessage(
        imported
          ? "Report saved. Refresh to see it."
          : e instanceof SyntaxError
            ? "Choose a valid JSON file."
            : (e as Error).message,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="my-4 rounded-md border border-slate-200 p-3"
      open={expanded}
      onToggle={(e) => {
        if (e.currentTarget.open && !busy && !page) void load();
      }}
    >
      <summary className="cursor-pointer font-semibold">
        Commissioning history · Simulation
      </summary>
      <p className="my-2 text-sm text-slate-600">
        Import a JSON report from the standalone bench. Reports are unverified
        and do not certify hardware or change service status.
      </p>
      <label className="block text-sm">
        Import bench report
        <input
          className="my-2 block w-full"
          type="file"
          accept=".json,application/json"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void load(file);
          }}
        />
      </label>
      <div className="my-2 flex items-center justify-between gap-2 text-sm">
        <span role="status">
          {busy
            ? "Loading…"
            : message ||
              (page?.records.length
                ? "Newest imports first"
                : "No reports yet")}
        </span>
        <Button disabled={busy} onClick={() => load()}>
          Refresh
        </Button>
      </div>
      {page?.records.map((run) => (
        <RunDetails key={run.id} run={run} />
      ))}
      {page?.more && (
        <Button
          disabled={busy}
          onClick={() =>
            load(undefined, page.records[page.records.length - 1].id)
          }
        >
          Older imports
        </Button>
      )}
    </details>
  );
}
