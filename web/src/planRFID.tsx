// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { checkpointPoint, placeCheckpoint, type Segment } from "./geometry";
import { locationName, type Layout } from "./layoutModel";
import { membershipIndex, suggestConsist, suggestionText } from "./rfidReview";
import type { Registry } from "./rfid";
import { request } from "./request";
import { useChanges } from "./live";
import { Button } from "./ui";

export function CheckpointMarkers({
  segments,
  scale,
  active,
  interactive,
}: {
  segments: Segment[];
  scale: number;
  active: string;
  interactive: boolean;
}) {
  return (
    <g pointerEvents={interactive ? "all" : "none"}>
      {segments.flatMap((s) =>
        Object.entries(s.checkpoints ?? {}).map(([id, t]) => {
          const p = checkpointPoint(s, t);
          return (
            <g
              key={id}
              data-checkpoint={id}
              transform={`translate(${p.x} ${p.y}) scale(${scale})`}
              style={{ cursor: "pointer" }}
            >
              <title>RFID · {id}</title>
              <circle
                r={active === id ? 14 : 11}
                fill={active === id ? "#38206b" : "#6746a3"}
                stroke="white"
                strokeWidth="2"
              />
              <ScanLine x={-8} y={-8} width={16} height={16} color="white" />
            </g>
          );
        }),
      )}
    </g>
  );
}

export function CheckpointPanel({
  segments,
  layout,
  id,
  select,
  change,
}: {
  segments: Segment[];
  layout: Layout;
  id: string;
  select: (id: string) => void;
  change: (s: Segment[]) => void;
}) {
  const [data, set] = useState<Registry>();
  const [error, fail] = useState(false);
  const seq = useRef(0);
  async function load() {
    const token = ++seq.current;
    try {
      const value = await request<Registry>("rfid");
      if (token === seq.current) {
        set(value);
        fail(false);
      }
    } catch {
      if (token === seq.current) fail(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useChanges(["rfid"], () => void load());
  const places = new Set(layout.locations.map((l) => l.id));
  const registered =
    data?.checkpoints.filter((c) => c.locationId && places.has(c.locationId)) ??
    [];
  const ids = new Set(registered.map((c) => c.id));
  for (const s of segments)
    for (const key of Object.keys(s.checkpoints ?? {})) ids.add(key);
  const current = registered.find((c) => c.id === id);
  const index = segments.findIndex((s) =>
    Object.hasOwn(s.checkpoints ?? {}, id),
  );
  const membership = useMemo(
    () => membershipIndex(layout.consists),
    [layout.consists],
  );
  const recent =
    data?.passages.filter((e) => e.report.checkpoint === id).slice(0, 5) ?? [];
  return (
    <div className="grid gap-3 wrap-anywhere">
      <h2>RFID checkpoints</h2>
      {error && (
        <p role="alert">
          Could not refresh sightings.{" "}
          <Button onClick={() => void load()}>Retry</Button>
        </p>
      )}
      {!data && !error && <p>Loading checkpoints…</p>}
      {data && !ids.size && (
        <p>
          Register a checkpoint at a location on this layout under Railroad →
          RFID.
        </p>
      )}
      {!!ids.size && (
        <label>
          Checkpoint
          <select value={id} onChange={(e) => select(e.target.value)}>
            <option value="">Choose checkpoint</option>
            {[...ids].map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
      )}
      {current?.locationId && (
        <>
          <p>
            {locationName(layout, current.locationId)} · {current.reader}
          </p>
          <label>
            Track segment
            <select
              value={index}
              onChange={(e) =>
                change(placeCheckpoint(segments, id, Number(e.target.value)))
              }
            >
              <option value={-1} disabled>
                Tap track or choose
              </option>
              {segments.map((s, i) => (
                <option key={i} value={i}>
                  Track {i + 1} · {s.kind}
                </option>
              ))}
            </select>
          </label>
          {index >= 0 && (
            <label>
              Position from A to B
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(segments[index].checkpoints![id] * 1000)}
                onChange={(e) =>
                  change(
                    placeCheckpoint(
                      segments,
                      id,
                      index,
                      Number(e.target.value) / 1000,
                    ),
                  )
                }
              />
            </label>
          )}
        </>
      )}
      {data && !current && index >= 0 && (
        <p>Location unavailable. Remove this marker before saving.</p>
      )}
      {index >= 0 && (
        <Button onClick={() => change(placeCheckpoint(segments, id))}>
          Remove marker
        </Button>
      )}
      {current && (
        <>
          <h3>Recent sightings</h3>
          <p className="text-sm">
            Simulated reads only. They cannot establish occupancy or clearance.
          </p>
          {!recent.length && (
            <p>No matching passages in the last 50 receipts.</p>
          )}
          {recent.map(({ report, matches, simulatedRoute }) => (
            <div
              key={report.passageId}
              className="border-t border-slate-200 pt-2 text-sm"
            >
              {simulatedRoute && <div>Layout train · {simulatedRoute}</div>}
              <strong>{new Date(report.observedAt).toLocaleString()}</strong>
              <div>
                {report.reads.length} reads · {new Set(report.reads).size}{" "}
                distinct
              </div>
              {!!layout.consists.length && (
                <div className="font-semibold">
                  {suggestionText(
                    suggestConsist(membership, report.reads, matches),
                  )}
                </div>
              )}
              {[...new Set(report.reads)].map((tag) => (
                <div key={tag}>
                  {matches[tag]?.label ?? "Unknown tag"} · <code>{tag}</code>
                </div>
              ))}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
