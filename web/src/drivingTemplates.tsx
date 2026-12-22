// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { request } from "./request";
import { Button } from "./ui";
import { RosterTemplate, TemplatePreview } from "./functionTemplates";
import {
  RosterPerformance,
  PerformanceSummary,
  type Performance,
} from "./performancePresets";
import type { FunctionSetting } from "./functionProfile";

type DrivingTemplate = {
  id: string;
  revision?: number;
  name: string;
  performance: Performance;
  profile?: FunctionSetting[];
};
const path = "driving-templates";
const ref = (t: DrivingTemplate) =>
  t.revision ? t.id + ":" + t.revision : t.id;
function useDrivingLibrary() {
  const [items, setItems] = useState<DrivingTemplate[]>([]);
  const [loading, busy] = useState(true);
  const [message, announce] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    request<DrivingTemplate[]>(path, undefined, "GET", undefined, signal)
      .then((list) => {
        if (!signal.aborted) setItems(list);
      })
      .catch((e) => {
        if (!signal.aborted) announce(e.message);
      })
      .finally(() => {
        if (!signal.aborted) busy(false);
      });
    return () => controller.abort();
  }, [attempt]);
  function refresh() {
    announce("");
    busy(true);
    retry((n) => n + 1);
  }
  return { items, setItems, loading, busy, message, announce, refresh };
}

function Options({ items }: { items: DrivingTemplate[] }) {
  return (
    <>
      {items.map((t) => (
        <option key={t.id} value={ref(t)}>
          {t.name}
        </option>
      ))}
    </>
  );
}
function Preview({ item }: { item: DrivingTemplate }) {
  const p = item.performance;
  return (
    <div className="my-2 text-sm">
      <p>
        <strong>{p.maximum}% limit</strong> ·{" "}
        {p.momentum
          ? "Acceleration " +
            p.acceleration +
            "%/s · Braking " +
            p.braking +
            "%/s"
          : "Momentum off"}
      </p>
      <p>
        <PerformanceSummary value={p} />
      </p>
      {item.profile && <TemplatePreview selected={{ profile: item.profile }} />}
    </div>
  );
}

export function RosterDriving({ editing }: { editing: boolean }) {
  const { items, loading, message, refresh } = useDrivingLibrary();
  const [choice, choose] = useState("");
  const selected = items.find((t) => ref(t) === choice);
  return (
    <>
      <div className="wide min-w-0">
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1">
            Locomotive preset
            <select
              name="locomotivePreset"
              value={choice}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">Separate settings</option>
              <optgroup label="Built-in combinations">
                <Options items={items.filter((t) => !t.revision)} />
              </optgroup>
              <optgroup label="Shared combinations">
                <Options items={items.filter((t) => t.revision && t.profile)} />
              </optgroup>
            </select>
          </label>
          <Button
            disabled={loading}
            aria-label="Refresh driving templates"
            onClick={() => {
              choose("");
              refresh();
            }}
          >
            Refresh
          </Button>
        </div>
        {message && <p role="alert">{message}</p>}
        {selected && (
          <>
            <p className="meta">
              {editing
                ? "Saving replaces all eight slots and layout performance. Release control first."
                : "Copies all eight slots and layout performance. Motor commands are unchanged."}
            </p>
            <Preview item={selected} />
          </>
        )}
      </div>
      {!selected && (
        <>
          <RosterTemplate editing={editing} />
          <RosterPerformance
            editing={editing}
            shared={items
              .filter((t) => !t.profile)
              .map((t) => ({ ...t, id: ref(t) }))}
          />
        </>
      )}
    </>
  );
}

type Draft = { performance: Performance; profile: FunctionSetting[] };
export function DrivingLibrary({
  draft,
  dirty,
  disabled,
  copy,
  apply,
}: {
  draft: Draft;
  dirty: boolean;
  disabled: boolean;
  copy: (performance: Performance, profile?: FunctionSetting[]) => void;
  apply: () => Promise<boolean>;
}) {
  const { items, setItems, loading, busy, message, announce, refresh } =
    useDrivingLibrary();
  const [choice, choose] = useState("");
  const [name, rename] = useState("");
  const [combined, pair] = useState(true);
  const selected = items.find((t) => ref(t) === choice);
  function select(t?: DrivingTemplate) {
    choose(t ? ref(t) : "");
    rename(t?.revision ? t.name : "");
    pair(!t || !!t.profile);
    announce("");
  }
  function valid(includeFunctions: boolean) {
    const { maximum, acceleration, braking } = draft.performance;
    if (
      ![maximum, acceleration, braking].every(
        (n) => Number.isInteger(n) && n >= 1 && n <= 100,
      )
    ) {
      announce("Use whole numbers from 1 to 100 for performance.");
      return false;
    }
    if (
      includeFunctions &&
      draft.profile.some(
        (f) =>
          !f.label.trim() ||
          f.brightness === 0 ||
          f.intervalMs === 0 ||
          f.pulseMs === 0,
      )
    ) {
      announce(
        "Complete the function labels and numeric settings before saving.",
      );
      return false;
    }
    return true;
  }
  async function write(method: "POST" | "PUT" | "DELETE") {
    if (method !== "DELETE" && !valid(combined)) return;
    if (method !== "POST" && !selected?.revision) return;
    if (
      method !== "POST" &&
      !confirm(
        (method === "PUT" ? "Replace" : "Delete") +
          " “" +
          selected?.name +
          "” for everyone? Existing locomotive copies stay unchanged.",
      )
    )
      return;
    const identity =
      method === "POST"
        ? {}
        : { id: selected?.id, revision: selected?.revision };
    const payload =
      method === "DELETE"
        ? identity
        : {
            ...identity,
            name,
            performance: draft.performance,
            profile: combined ? draft.profile : undefined,
          };
    busy(true);
    try {
      const response = await request<DrivingTemplate | string>(
        path,
        payload,
        method,
      );
      if (typeof response === "string") {
        setItems(items.filter((t) => t.id !== selected?.id));
        select();
        announce("Removed from the library.");
      } else {
        setItems([...items.filter((t) => t.id !== response.id), response]);
        select(response);
        announce("Saved to the library. Locomotive unchanged.");
      }
    } catch (e) {
      announce((e as Error).message);
    } finally {
      busy(false);
    }
  }
  return (
    <div className="my-3 border-y border-slate-200 py-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 mb-0!">
          Locomotive presets and saved performance
          <select
            className="w-full mb-0!"
            disabled={loading}
            value={choice}
            onChange={(e) =>
              select(items.find((t) => ref(t) === e.target.value))
            }
          >
            <option value="">Preview a preset…</option>
            <optgroup label="Built-in combinations">
              <Options items={items.filter((t) => !t.revision)} />
            </optgroup>
            <optgroup label="Shared combinations">
              <Options items={items.filter((t) => t.revision && t.profile)} />
            </optgroup>
            <optgroup label="Shared performance">
              <Options items={items.filter((t) => !t.profile)} />
            </optgroup>
          </select>
        </label>
        <Button
          disabled={loading}
          onClick={() => {
            select();
            refresh();
          }}
        >
          Refresh
        </Button>
      </div>
      {selected && (
        <>
          <Preview item={selected} />
          <Button
            disabled={loading}
            onClick={() => {
              if (
                dirty &&
                !confirm(
                  selected.profile
                    ? "Replace both editor drafts?"
                    : "Replace the performance draft?",
                )
              )
                return;
              copy(
                { ...selected.performance },
                selected.profile?.map((f) => ({ ...f })),
              );
              announce(
                selected.profile
                  ? "Copied to both editors. Review the assignments before saving."
                  : "Copied performance only. Choose Save performance to apply.",
              );
            }}
          >
            Copy to editor
          </Button>
        </>
      )}
      <details className="my-3">
        <summary>Save or manage driving templates</summary>
        <p>
          Save the current editor values for other locomotives, including
          unsaved edits.
        </p>
        <label>
          Save as
          <select
            value={combined ? "combined" : "performance"}
            onChange={(e) => pair(e.target.value === "combined")}
          >
            <option value="combined">
              Locomotive preset · functions and performance
            </option>
            <option value="performance">Performance only</option>
          </select>
        </label>
        <label>
          Driving template name
          <input
            maxLength={48}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2 mt-2">
          <Button
            disabled={loading || !name.trim()}
            onClick={() => void write("POST")}
          >
            Save new template
          </Button>
          {selected?.revision && (
            <>
              <Button
                disabled={
                  loading || !name.trim() || combined !== !!selected.profile
                }
                onClick={() => void write("PUT")}
              >
                Replace with editor settings
              </Button>
              <Button
                variant="danger"
                disabled={loading}
                onClick={() => void write("DELETE")}
              >
                Delete template
              </Button>
            </>
          )}
        </div>
      </details>
      {message && <p role="status">{message}</p>}
      {dirty && (
        <div className="mt-3">
          <Button
            variant="primary"
            disabled={disabled || loading}
            onClick={async () => {
              if (valid(true) && (await apply()))
                announce("Saved both settings to this locomotive.");
            }}
          >
            Save functions and performance
          </Button>
          <p>
            Applies both editors to the stopped locomotive and clears outputs.
          </p>
        </div>
      )}
    </div>
  );
}
