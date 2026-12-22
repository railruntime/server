// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { request } from "./request";
import { Button } from "./ui";

export type Performance = {
  maximum: number;
  acceleration: number;
  braking: number;
  momentum: boolean;
};
type Preset = { id: string; name: string; performance: Performance };

function usePresets() {
  const [items, setItems] = useState<Preset[]>([]);
  const [failed, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    request<Preset[]>(
      "performance-presets",
      undefined,
      "GET",
      undefined,
      signal,
    )
      .then((data) => {
        if (!signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [attempt]);
  const error = failed && (
    <p role="alert" className="text-sm">
      Performance presets unavailable.{" "}
      <Button
        onClick={() => {
          fail(false);
          retry((n) => n + 1);
        }}
      >
        Retry
      </Button>
    </p>
  );
  return { items, error };
}

export function PerformanceSummary({ value: p }: { value: Performance }) {
  return p.momentum ? (
    <>
      From rest to {p.maximum}% in {(p.maximum / p.acceleration).toFixed(2)} s.
      Stop from that speed in {(p.maximum / p.braking).toFixed(2)} s.
    </>
  ) : (
    <>Speed changes instantly.</>
  );
}

export function RosterPerformance({
  editing,
  shared,
}: {
  editing: boolean;
  shared: Preset[];
}) {
  const { items, error } = usePresets();
  const [selection, choose] = useState("");
  const p = [...items, ...shared].find((t) => t.id === selection)?.performance;
  return (
    <div className="wide min-w-0">
      <label>
        Performance preset
        <select
          name="performancePreset"
          value={p ? selection : ""}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">
            {editing
              ? "Keep current performance"
              : "Default · Instant response"}
          </option>
          {items
            .filter((t) => editing || t.id !== "default")
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.performance.maximum}% limit
              </option>
            ))}
          {shared.length > 0 && (
            <optgroup label="Shared performance">
              {shared.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} · {t.performance.maximum}% limit
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {error}
      {p && (
        <div className="mt-2 text-sm">
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              ["Speed limit", p.maximum + "%"],
              ["Momentum", p.momentum ? "On" : "Off"],
              ["Acceleration", p.momentum ? p.acceleration + "%/s" : "—"],
              ["Braking", p.momentum ? p.braking + "%/s" : "—"],
            ].map(([label, value]) => (
              <div className="border-l-2 border-slate-200 pl-3" key={label}>
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd className="m-0 font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p>
            <PerformanceSummary value={p} />
          </p>
        </div>
      )}
      <p className="meta">
        Layout simulator only.{" "}
        {editing
          ? "Release layout control before replacing performance settings."
          : "Fine-tune in Throttle → Simulator settings."}
      </p>
    </div>
  );
}

export function PerformancePicker({
  draft,
  change,
}: {
  draft: Performance;
  change: (p: Performance) => void;
}) {
  const { items, error } = usePresets();
  const match = items.find(
    ({ performance: p }) =>
      p.maximum === draft.maximum &&
      p.acceleration === draft.acceleration &&
      p.braking === draft.braking &&
      p.momentum === draft.momentum,
  );
  return (
    <>
      <label>
        Performance preset
        <select
          value={match?.id ?? ""}
          onChange={(e) => {
            const selected = items.find((t) => t.id === e.target.value);
            if (selected) change({ ...selected.performance });
          }}
        >
          <option value="" disabled>
            Custom settings
          </option>
          {items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {error}
    </>
  );
}

export function PerformanceFields({
  draft,
  set,
}: {
  draft: Performance;
  set: (p: Performance) => void;
}) {
  return (
    <>
      {" "}
      <label className="momentumSwitch">
        <input
          type="checkbox"
          checked={draft.momentum}
          onChange={(e) => set({ ...draft, momentum: e.target.checked })}
        />
        Simulate momentum
      </label>
      <div className="grid gap-3 sm:grid-cols-3 my-4">
        {(
          [
            ["maximum", "Speed limit (%)"],
            ["acceleration", "Acceleration (%/s)"],
            ["braking", "Braking (%/s)"],
          ] as const
        ).map(([key, title]) => (
          <label key={key}>
            {title}
            <input
              type="number"
              required
              min={1}
              max={100}
              step={1}
              value={Number.isNaN(draft[key]) ? "" : draft[key]}
              onChange={(e) => set({ ...draft, [key]: e.target.valueAsNumber })}
            />
          </label>
        ))}
      </div>
    </>
  );
}
