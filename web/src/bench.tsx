// SPDX-License-Identifier: AGPL-3.0-only
import { useState, useEffect } from "react";
import type { Equipment } from "./main";
import { request } from "./request";
import { Button } from "./ui";

type Reading = {
  ready: boolean;
  trip: boolean;
  link: string;
  sample: null | {
    boot: string;
    seq: string;
    demand: number;
    motion: number;
    trip: boolean;
  };
  diagnostics: {
    decoder: { watchdog?: number; rejected?: number; storageError?: boolean };
  };
};
type State = {
  device: string;
  equipmentId: string;
  online: boolean;
  reading: Reading | null;
  events: { at: string; message: string }[];
};
const modes: Record<string, string> = {
  on: "Normal",
  off: "Interrupted",
  commands: "Dropping commands",
  replies: "Dropping replies",
  telemetry: "Dropping telemetry",
};

export function BenchMonitor({ equipment }: { equipment: Equipment[] }) {
  const [state, setState] = useState<State>();
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (saving) return;
    let active = true;
    let timer: number;
    async function refresh() {
      try {
        const next = await request<State>(
          "bench",
          undefined,
          "GET",
          undefined,
          AbortSignal.timeout(1500),
        );
        if (!active) return;
        setState(next);
        setLoadError(false);
        if (!next.device) return;
      } catch {
        if (!active) return;
        setState(undefined);
        setLoadError(true);
      }
      timer = window.setTimeout(refresh, 750);
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [saving]);
  if (loadError)
    return <section role="alert">Bench monitor unavailable. Retrying…</section>;
  if (!state?.device) return null;
  const { device, equipmentId, reading, events } = state;
  const stats = reading?.diagnostics.decoder;
  const sample = reading?.sample;
  const selected = draft ?? equipmentId;
  const locos = equipment.filter((e) => e.kind === "Locomotive");
  const name = (e: Equipment) =>
    [e.reportingMark, e.roadNumber].filter(Boolean).join(" ");
  const bound = locos.find((e) => e.id === equipmentId);
  const health = !state.online
    ? "Disconnected"
    : stats?.storageError
      ? "Storage failure"
      : !reading?.ready
        ? "Consoles offline"
        : reading.trip
          ? "Decoder tripped"
          : sample
            ? "Receiving telemetry"
            : "No fresh telemetry";
  async function save() {
    setSaving(true);
    setError("");
    try {
      await request("bench", { device, equipmentId: selected }, "PUT");
      setDraft(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Simulator bench{bound ? " · " + name(bound) : ""}</h2>
        <strong
          role="status"
          className={
            health === "Receiving telemetry"
              ? "text-teal-800"
              : "text-amber-800"
          }
        >
          {health}
        </strong>
      </div>
      <p className="meta">
        Read-only · Device {device.slice(0, 12)} · Independent of the server
        throttle
      </p>
      <div className="my-4 flex flex-wrap items-end gap-3">
        <label>
          Roster locomotive
          <select
            value={selected}
            disabled={saving}
            onChange={(e) => setDraft(e.target.value)}
          >
            <option value="">Unassigned</option>
            {locos.map((e) => (
              <option key={e.id} value={e.id}>
                {name(e)}
              </option>
            ))}
          </select>
        </label>
        <Button
          disabled={
            saving || selected === equipmentId || (!state.online && !!selected)
          }
          onClick={() => void save()}
        >
          {selected ? "Bind locomotive" : "Remove binding"}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {Object.entries({
          "Reported demand": sample ? sample.demand / 10 + "%" : "Unknown",
          "Reported motion": sample
            ? ["Unknown", "Stationary", "Moving"][sample.motion]
            : "Unknown",
          "Radio mode": reading ? modes[reading.link] : "Unknown",
          "Boot / sample": sample ? sample.boot + " / " + sample.seq : "—",
          "Watchdog stops": stats?.watchdog ?? "—",
          "Rejected commands": stats?.rejected ?? "—",
        }).map(([label, value]) => (
          <div key={label}>
            <dt className="meta">{label}</dt>
            <dd className="m-0 font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary className="cursor-pointer font-semibold">
          Recent device events ({events.length})
        </summary>
        {events.map((e, i) => (
          <div className="flex flex-wrap gap-3 py-1" key={i}>
            <time className="meta" dateTime={e.at}>
              {new Date(e.at).toLocaleString()}
            </time>
            {e.message}
          </div>
        ))}
      </details>
    </section>
  );
}
