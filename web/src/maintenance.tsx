import { CommissionHistory } from "./commissionHistory";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "./ui";
import { request } from "./request";
import { label } from "./layoutModel";
import type { Equipment } from "./main";

export type ServiceState = {
  outOfService: boolean;
  inspectionDays: number;
  nextInspection: string;
  serviceRevision: number;
};
type Entry = ServiceState & {
  kind: string;
  performed: string;
  notes: string;
  recordedBy: string;
  recordedAt: string;
  label: string;
};

export function today() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}
export function due(item: ServiceState) {
  return !!item.nextInspection && item.nextInspection <= today();
}

export function ServiceSummary({ item }: { item: ServiceState }) {
  return (
    <div className="font-sans text-xs font-semibold leading-5">
      {item.outOfService && <div className="text-red-800">Out of service</div>}
      {item.nextInspection && (
        <div className={due(item) ? "text-amber-900" : "text-slate-600"}>
          Inspection {due(item) ? "due" : "by"} {item.nextInspection}
        </div>
      )}
    </div>
  );
}

function History({ path }: { path: string }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const before = entries.at(-1)?.serviceRevision;
  async function load() {
    setLoading(true);
    setError("");
    try {
      const next = await request<Entry[]>(
        path + (before ? "?before=" + before : ""),
      );
      setEntries([...entries, ...next]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, [path]);
  return (
    <>
      <h3 className="mt-6">Service history</h3>
      {!entries.length && !loading && !error && (
        <p className="meta">No service records yet.</p>
      )}
      {entries.map((r) => (
        <article
          className="border-0 border-t border-solid border-slate-200 py-3 text-sm"
          key={r.serviceRevision}
        >
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {r.kind} · {r.performed}
            </strong>
            <span>{r.outOfService ? "Out of service" : "In service"}</span>
          </div>
          {r.notes && <div className="my-2 whitespace-pre-wrap">{r.notes}</div>}
          {r.kind === "Inspection" && (
            <div>
              {r.nextInspection
                ? `Next inspection ${r.nextInspection} · ${r.inspectionDays} days`
                : "No inspection scheduled"}
            </div>
          )}
          <div className="meta">
            {r.label} · Recorded by {r.recordedBy} on{" "}
            {new Date(r.recordedAt).toLocaleString()}
          </div>
        </article>
      ))}
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p>Loading history…</p>
      ) : error || (before && before > 1) ? (
        <Button onClick={() => void load()}>
          {error ? "Retry" : "Older records"}
        </Button>
      ) : null}
    </>
  );
}

type Props = {
  showReports?: boolean;
  item: Equipment;
  close: () => void;
  saved: (state: ServiceState) => void;
};
export function Maintenance({ item, close, saved, showReports }: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [base, setBase] = useState<ServiceState>(item);
  const [kind, setKind] = useState("Inspection");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const path = "equipment/" + item.id + "/maintenance";
  const stale = item.serviceRevision !== base.serviceRevision;
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (stale || busy) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setDone(false);
    setError("");
    try {
      const state = await request<ServiceState>(path, {
        kind,
        performed: form.get("performed"),
        notes: form.get("notes"),
        outOfService: form.get("status") === "out",
        inspectionDays:
          kind === "Inspection" ? Number(form.get("days")) : undefined,
        serviceRevision: base.serviceRevision,
      });
      saved(state);
      setBase(state);
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={modal}
      className="w-[min(38rem,95vw)] rounded-md border-0 p-4 text-rail wrap-anywhere sm:p-6"
      aria-labelledby="serviceTitle"
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      onClose={close}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Maintenance
          </div>
          <h2 id="serviceTitle" className="mt-1">
            {label(item)}
          </h2>
        </div>
        <Button
          disabled={busy}
          aria-label="Close maintenance"
          onClick={() => modal.current?.close()}
        >
          <X size={18} />
        </Button>
      </div>
      <ServiceSummary item={item} />
      {item.kind === "Locomotive" && (
        <CommissionHistory id={item.id} expanded={showReports} />
      )}
      <form
        key={"form-" + base.serviceRevision}
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={submit}
        onChange={() => setDone(false)}
      >
        <label>
          Work type
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option>Inspection</option>
            <option>Repair</option>
            <option>Service</option>
            <option value="Status">Status change</option>
          </select>
        </label>
        <label>
          Work date
          <input
            type="date"
            name="performed"
            required
            max={today()}
            defaultValue={today()}
          />
        </label>
        <label>
          Status after work
          <select name="status" defaultValue={base.outOfService ? "out" : "in"}>
            <option value="in">In service</option>
            <option value="out">Out of service</option>
          </select>
        </label>
        {kind === "Inspection" && (
          <label>
            Inspection interval (days)
            <input
              type="number"
              min="0"
              max="3650"
              required
              name="days"
              defaultValue={base.inspectionDays}
            />
            <span className="meta">Use 0 for no reminder.</span>
          </label>
        )}
        <label className="sm:col-span-2">
          Work notes
          <textarea rows={3} name="notes" maxLength={2000} />
        </label>
        <div className="sm:col-span-2 text-sm">
          Out-of-service equipment cannot join new consists or receive new
          freight orders. Review any existing assignments separately.
        </div>
        {stale && (
          <div className="sm:col-span-2" role="alert">
            Service history changed elsewhere. Review the latest entry below.{" "}
            <Button
              onClick={() => {
                setBase(item);
                setError("");
                setDone(false);
              }}
            >
              Discard draft and reload
            </Button>
          </div>
        )}
        {error && (
          <div className="sm:col-span-2" role="alert">
            {error}
          </div>
        )}
        <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={busy || stale}>
            Save record
          </Button>
          {done && <span role="status">Record saved.</span>}
        </div>
      </form>
      <History key={"history-" + item.serviceRevision} path={path} />
    </dialog>
  );
}
