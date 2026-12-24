// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { History, X } from "lucide-react";
import { Button, RefreshButton } from "./ui";
import { request } from "./request";
import { label } from "./layoutModel";
import type { Equipment } from "./main";

type Entry = { at: string; source: string; actor?: string; message: string };
export function HistoryButton({
  name,
  open,
}: {
  name: string;
  open: () => void;
}) {
  return (
    <Button
      aria-label={"History for " + name}
      title="Locomotive history"
      onClick={open}
    >
      <History size={16} />
    </Button>
  );
}
export function LocomotiveHistory({
  item,
  close,
}: {
  item: Equipment;
  close: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [entries, set] = useState<Entry[]>();
  const [filter, select] = useState("");
  const [failed, fail] = useState(false);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  useEffect(() => {
    let active = true,
      busy = false;
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const rows = await request<Entry[]>(
          "locomotives/history?id=" + item.id,
          undefined,
          "GET",
          undefined,
          AbortSignal.timeout(4000),
        );
        if (active) {
          set(rows);
          fail(false);
        }
      } catch {
        if (active) fail(true);
      } finally {
        busy = false;
      }
    }
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [item.id, refresh]);
  const visible = entries?.filter((row) => !filter || row.source === filter);
  return (
    <dialog
      ref={modal}
      onClose={close}
      aria-labelledby="historyTitle"
      className="w-[min(44rem,95vw)] rounded-md border-0 p-4 text-rail wrap-anywhere sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Locomotive history
          </span>
          <h2 id="historyTitle">{label(item)}</h2>
        </div>
        <Button
          aria-label="Close history"
          onClick={() => modal.current?.close()}
        >
          <X size={18} />
        </Button>
      </div>
      <div className="my-4 flex flex-wrap items-center justify-between gap-2">
        <label>
          Source{" "}
          <select value={filter} onChange={(e) => select(e.target.value)}>
            <option value="">All sources</option>
            {[
              "Layout",
              "Gateway",
              "Decoder",
              "Journal",
              "Movement",
              "Service",
              "Commissioning",
            ].map((source) => (
              <option key={source}>{source}</option>
            ))}
          </select>
        </label>
        <RefreshButton onClick={() => reload((n) => n + 1)} />
      </div>
      <p className="text-sm text-slate-600">
        Latest 100 events in local time. A forwarded command still needs decoder
        confirmation.
      </p>
      {failed && <p role="alert">History refresh failed. Retrying…</p>}
      {!entries && !failed && <p>Loading history…</p>}
      {visible?.length === 0 && (
        <p className="py-4">No matching events in recent history.</p>
      )}
      <ol className="mt-3 max-h-[52vh] list-none overflow-y-auto p-0">
        {visible?.map((e, i) => (
          <li
            className="grid gap-1 border-t border-slate-200 py-3 text-sm sm:grid-cols-[12rem_1fr]"
            key={e.at + e.source + i}
          >
            <time dateTime={e.at} className="text-slate-600 tabular-nums">
              {new Date(e.at).toLocaleString()}
            </time>
            <div>
              <strong>{e.message}</strong>
              <div className="text-slate-600">
                {e.source}
                {e.actor && " · " + e.actor}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </dialog>
  );
}
