// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { ScanLine, X } from "lucide-react";
import type { Equipment } from "./main";
import { label, type Layout } from "./layoutModel";
import { useChanges } from "./live";
import { request } from "./request";
import { Button, RefreshButton } from "./ui";

type Observation = {
  passageId: string;
  locationId: string;
  place: string;
  checkpoint: string;
  observedAt: string;
};
type Latest = Observation & {
  recordedId: string | null;
  revision: number;
  superseded: boolean;
  conflicting: boolean;
};
type Entry = Observation & {
  receivedAt: string;
  actor: string;
  reader: string;
  simulatedRoute: string | null;
  tag: string;
  label: string;
  reads: number;
};
const when = (time: string) => new Date(time).toLocaleString();

export function useSightings(enabled: boolean) {
  const [latest, set] = useState<Record<string, Latest>>();
  const [failed, fail] = useState(false);
  const seq = useRef(0);
  async function refresh() {
    if (!enabled) return;
    const n = ++seq.current;
    try {
      const data = await request<Record<string, Latest>>("rfid/sightings");
      if (n === seq.current) {
        set(data);
        fail(false);
      }
    } catch {
      if (n === seq.current) fail(true);
    }
  }
  useEffect(() => {
    if (enabled) void refresh();
    else {
      set(undefined);
      fail(false);
    }
    return () => {
      ++seq.current;
    };
  }, [enabled]);
  useChanges(["rfid", "railroad"], () => void refresh());
  return { latest, failed, refresh };
}

export function SightingButton({
  item,
  latest,
  open,
  disabled,
}: {
  item: Equipment;
  latest?: Latest;
  open: () => void;
  disabled: boolean;
}) {
  const differs = latest && latest.recordedId !== latest.locationId;
  return (
    <button
      type="button"
      className="position text-left wrap-anywhere"
      disabled={disabled}
      onClick={open}
      aria-label={"RFID sightings for " + label(item)}
    >
      <ScanLine size={14} />
      <span>
        {latest ? (
          <>
            <span>Simulated RFID · {latest.place}</span>
            <span className="block text-xs text-slate-600">
              {when(latest.observedAt)}
            </span>
            {latest.conflicting ? (
              <strong>Conflicting sightings</strong>
            ) : (
              differs && (
                <strong>
                  {latest.superseded ? "Earlier sighting" : "Location differs"}
                </strong>
              )
            )}
          </>
        ) : (
          "RFID sightings"
        )}
      </span>
    </button>
  );
}

function place(layout: Layout, id: string) {
  const l = layout.locations.find((p) => p.id === id);
  if (!l) return id ? "Location removed" : "Unknown";
  const network = layout.layouts.find((n) => n.id === l.layoutId);
  return network ? network.name + " · " + l.name : l.name;
}

export function Sightings({
  item,
  layout,
  feed,
  close,
  refresh,
  stale,
}: {
  item: Equipment;
  layout: Layout;
  feed: ReturnType<typeof useSightings>;
  close: () => void;
  refresh: () => Promise<void>;
  stale: boolean;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const latest = feed.latest?.[item.id];
  const [entries, set] = useState<Entry[]>([]);
  const [more, older] = useState(false);
  const [loading, wait] = useState(false);
  const [failed, fail] = useState(false);
  const [busy, saving] = useState(false);
  const [message, status] = useState("");
  const [error, report] = useState("");
  const [verified, verify] = useState("");
  const seq = useRef(0);
  const pos = layout.positions.find((p) => p.equipmentId === item.id);
  const group = layout.consists.find((c) => c.members.includes(item.id));
  const destination =
    latest && layout.locations.find((l) => l.id === latest.locationId);
  const revisionOK =
    latest &&
    pos &&
    latest.revision === pos.revision &&
    (latest.recordedId ?? "") === pos.locationId;
  const matches = latest?.locationId === pos?.locationId;
  const check = JSON.stringify([
    item.id,
    label(item),
    latest?.passageId,
    pos?.revision,
    destination?.name,
    destination?.layoutId,
  ]);
  function reviewReason() {
    if (!latest) return "";
    if (latest.conflicting)
      return "The latest sightings disagree on location at the same observation time. Review them manually.";
    if (!destination) return "The checkpoint location was removed.";
    if (!revisionOK || stale || feed.failed || failed)
      return "Refresh the roster and sightings before reviewing a move.";
    if (matches) return "The recorded location matches this sighting.";
    if (latest.superseded)
      return "A movement was recorded at or after this observation.";
    if (group)
      return (
        "Part of " +
        group.name +
        ". Use Consists to move the group or detach this member."
      );
    return "";
  }
  const reason = reviewReason();
  async function load(before?: string) {
    const n = ++seq.current;
    wait(true);
    try {
      const rows = await request<Entry[]>(
        "rfid/sightings?equipmentId=" +
          item.id +
          (before ? "&before=" + before : ""),
      );
      if (n === seq.current) {
        set((old) => (before ? [...old, ...rows] : rows));
        older(rows.length === 50);
        fail(false);
      }
    } catch {
      if (n === seq.current) fail(true);
    } finally {
      if (n === seq.current) wait(false);
    }
  }
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  useEffect(() => {
    void load();
    verify("");
  }, [item.id, latest?.passageId]);
  async function reload() {
    verify("");
    await Promise.all([feed.refresh(), refresh(), load()]);
  }
  async function record() {
    if (!latest || !pos || reason || busy || verified !== check) return;
    saving(true);
    report("");
    status("");
    verify("");
    try {
      await request("movements", {
        equipmentId: item.id,
        destination: latest.locationId,
        revision: pos.revision,
        rfidPassageId: latest.passageId,
      });
      status("Move recorded at " + place(layout, latest.locationId) + ".");
    } catch (e) {
      report((e as Error).message);
    } finally {
      await reload();
      saving(false);
    }
  }
  return (
    <dialog
      ref={modal}
      onClose={close}
      onCancel={(e) => {
        if (busy) e.preventDefault();
      }}
      aria-labelledby="sightTitle"
      className="w-[min(43rem,95vw)] rounded-md border-0 p-4 text-rail wrap-anywhere sm:p-6"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Simulated RFID sightings
          </div>
          <h2 id="sightTitle">{label(item)}</h2>
        </div>
        <Button
          aria-label="Close sightings"
          disabled={busy}
          onClick={() => modal.current?.close()}
        >
          <X size={18} />
        </Button>
      </div>
      <dl className="my-4 grid gap-3 rounded-md bg-slate-50 p-3 sm:grid-cols-2">
        <div>
          <dt>Recorded location</dt>
          <dd className="m-0 font-semibold">
            {place(layout, pos?.locationId ?? "")}
          </dd>
        </div>
        <div>
          <dt>Last observed</dt>
          <dd className="m-0 font-semibold">
            {latest
              ? latest.place
              : feed.latest
                ? "No sightings"
                : "Unavailable"}
          </dd>
          {latest && (
            <small>
              {latest.checkpoint} · {when(latest.observedAt)}
            </small>
          )}
        </div>
      </dl>
      {reason && <p>{reason}</p>}
      {latest && !reason && (
        <div className="grid gap-2">
          <p>
            A simulated read cannot confirm the equipment’s current position.
            Check the layout before recording a move.
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              disabled={busy}
              checked={verified === check}
              onChange={(e) => verify(e.target.checked ? check : "")}
            />
            I verified {label(item)} at {place(layout, latest.locationId)}.
          </label>
          <Button
            variant="primary"
            disabled={busy || verified !== check}
            onClick={() => void record()}
          >
            Record verified move
          </Button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="mt-4 flex items-center justify-between">
        <h3>Observation history</h3>
        <RefreshButton
          disabled={loading || busy}
          onClick={() => void reload()}
        />
      </div>
      {(failed || feed.failed) && (
        <p role="alert">Could not refresh RFID sightings.</p>
      )}
      <ol className="max-h-[40vh] list-none overflow-y-auto p-0">
        {entries.map((e) => (
          <li
            key={e.passageId}
            className="border-t border-slate-200 py-3 text-sm"
          >
            <strong>
              {e.place} · {e.checkpoint}
            </strong>{" "}
            · <time dateTime={e.observedAt}>{when(e.observedAt)}</time>
            <div>
              {e.label} · <code>{e.tag}</code> × {e.reads} · {e.reader}
            </div>
            <div className="text-slate-600">
              {e.simulatedRoute
                ? "Layout train · " + e.simulatedRoute + " · Placed by "
                : "Imported by "}
              {e.actor} · Received {when(e.receivedAt)}
            </div>
          </li>
        ))}
      </ol>
      {loading ? (
        <p>Loading sightings…</p>
      ) : (
        more && (
          <Button onClick={() => void load(entries.at(-1)?.passageId)}>
            Older sightings
          </Button>
        )
      )}
    </dialog>
  );
}
