// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import {
  Copy,
  Pencil,
  Plus,
  Trash2,
  ChevronRight,
  Gauge,
  TrainFront,
  SlidersHorizontal,
} from "lucide-react";
import { Button, PageHeading, RefreshButton } from "./ui";
import { request } from "./request";
import { FunctionFields, outputConflicts } from "./functionProfile";
import { PerformanceFields, PerformanceSummary } from "./performancePresets";
import {
  catalog,
  endpoint,
  findPresets,
  keyOf,
  kindOf,
  snapshot,
  type Kind,
  type Preset,
} from "./presetModel";
import { ImportButton, ImportReview, ExportPresets } from "./presetTransfer";
import "./presetLibrary.css";

const kinds = [
  ["Locomotives", TrainFront],
  ["Functions", SlidersHorizontal],
  ["Performance", Gauge],
] as const;
const labels = {
  Locomotives: "Locomotive preset",
  Functions: "Function template",
  Performance: "Performance template",
};
const effects: Record<string, string> = {
  steady: "Steady",
  forward: "Forward only",
  reverse: "Reverse only",
  flash: "Flashing",
  alternate: "Alternating",
};
const count = (item: Preset) => item.profile?.filter((f) => f.enabled).length;
function Summary({ item }: { item: Preset }) {
  const p = item.performance;
  return (
    <>
      {p && (
        <div className="presetPerformance">
          <dl>
            {[
              ["Speed limit", p.maximum + "%"],
              ["Acceleration", p.momentum ? p.acceleration + "%/s" : "Instant"],
              ["Braking", p.momentum ? p.braking + "%/s" : "Instant"],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="text-sm">
            <PerformanceSummary value={p} />
          </div>
        </div>
      )}
      {item.profile && (
        <>
          <h3 className="mt-5 mb-2 text-base">
            Functions{" "}
            <span className="font-normal text-slate-500">
              {" "}
              · {count(item)} of 8 enabled
            </span>
          </h3>
          <div className="presetRows">
            {item.profile.map(
              (f, i) =>
                f.enabled && (
                  <div key={i}>
                    <strong>{f.label}</strong>
                    <span className="font-mono text-xs">
                      OUT {f.output || i + 1}
                      {f.partner ? " + " + f.partner : ""}
                    </span>
                    <span>
                      {f.pulse ? (f.pulseMs ?? 1000) + " ms pulse" : "Toggle"}
                    </span>
                    <span>
                      {effects[f.behavior || "steady"]}
                      {["flash", "alternate"].includes(f.behavior ?? "")
                        ? " " + (f.intervalMs ?? 500) + " ms"
                        : ""}{" "}
                      · {f.brightness ?? 100}%
                    </span>
                  </div>
                ),
            )}
          </div>
        </>
      )}
    </>
  );
}

type Edit = { kind: Kind; source?: Preset; replace: boolean };
export function PresetLibrary() {
  const [items, update] = useState<Preset[]>([]);
  const [loading, load] = useState(true);
  const [refresh, retry] = useState(0);
  const [kind, filter] = useState<Kind>("Locomotives");
  const [query, search] = useState("");
  const [selected, select] = useState("");
  const [error, fail] = useState("");
  const [notice, announce] = useState("");
  const [editor, edit] = useState<Edit>();
  const [incoming, review] = useState<Preset[]>();
  const [saving, busy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    Promise.all(
      ["function-templates", "performance-presets", "driving-templates"].map(
        (path) => request<Preset[]>(path, undefined, "GET", undefined, signal),
      ),
    )
      .then((lists) => {
        if (!signal.aborted) update(catalog(...lists));
      })
      .catch((e) => {
        if (!signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!signal.aborted) load(false);
      });
    return () => controller.abort();
  }, [refresh]);
  const visible = findPresets(items, kind, query);
  const current = visible.find((t) => keyOf(t) === selected) ?? visible[0];
  function open(next?: Edit) {
    edit(next);
    fail("");
    announce("");
    window.scrollTo(0, 0);
  }
  async function remove(t: Preset) {
    if (
      !t.revision ||
      !confirm(
        "Delete “" +
          t.name +
          "” from the shared library? Existing locomotive copies stay unchanged.",
      )
    )
      return;
    busy(true);
    fail("");
    announce("");
    try {
      await request(
        endpoint(kindOf(t)),
        { id: t.id, revision: t.revision },
        "DELETE",
      );
      update(items.filter((x) => keyOf(x) !== keyOf(t)));
      select("");
      announce("Deleted “" + t.name + "”.");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      busy(false);
    }
  }
  if (incoming)
    return (
      <ImportReview
        incoming={incoming}
        library={items}
        preview={(item) => <Summary item={item} />}
        cancel={() => {
          review(undefined);
          open();
        }}
        saved={(saved) => {
          update(catalog(items, saved));
          search("");
          select(keyOf(saved[0]));
          filter(kindOf(saved[0]));
          review(undefined);
          open();
          announce(
            "Imported " +
              saved.length +
              (saved.length === 1 ? " preset." : " presets."),
          );
        }}
      />
    );
  if (editor)
    return (
      <PresetEditor
        initial={editor}
        items={items}
        cancel={() => open()}
        saved={(t) => {
          update(
            catalog(
              items.filter((x) => keyOf(t) !== keyOf(x)),
              [t],
            ),
          );
          search("");
          select(keyOf(t));
          filter(kindOf(t));
          open();
          announce("Saved “" + t.name + "” to the shared library.");
        }}
      />
    );
  return (
    <>
      <PageHeading
        title="Preset library"
        description="Browse and build shared settings for your locomotives."
      >
        <ImportButton
          disabled={saving || loading || !items.length}
          review={(presets) => {
            open();
            review(presets);
          }}
          fail={(message) => {
            fail(message);
            announce("");
          }}
        />
        <ExportPresets
          library
          items={items.filter((t) => t.revision)}
          disabled={loading || saving}
          fail={fail}
        />
        <RefreshButton
          disabled={loading || saving}
          onClick={() => {
            load(true);
            fail("");
            announce("");
            retry((n) => n + 1);
          }}
        />
        <Button
          variant="primary"
          disabled={loading || saving || !items.length}
          onClick={() => open({ kind, replace: false })}
        >
          <Plus size={16} />
          New preset
        </Button>
      </PageHeading>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <div className="presetFilters" role="group" aria-label="Preset type">
        {kinds.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={kind === name}
            disabled={saving}
            onClick={() => {
              filter(name);
              select("");
              search("");
              announce("");
            }}
          >
            <Icon size={16} />
            {name}
            <span>{items.filter((t) => kindOf(t) === name).length}</span>
          </button>
        ))}
      </div>
      {loading ? (
        <section role="status">Loading presets…</section>
      ) : (
        items.length > 0 && (
          <div className="presetBrowser">
            <section className="presetIndex">
              <input
                type="search"
                aria-label="Search presets"
                placeholder="Search presets"
                value={query}
                onChange={(e) => {
                  search(e.target.value);
                  select("");
                }}
              />
              <div className="presetList">
                {[true, false].map((shared) => {
                  const rows = visible.filter((t) => !!t.revision === shared);
                  return (
                    rows.length > 0 && (
                      <div key={String(shared)}>
                        <h3>{shared ? "Shared" : "Built-in"}</h3>
                        {rows.map((t) => (
                          <button
                            key={keyOf(t)}
                            aria-pressed={current === t}
                            onClick={() => {
                              select(keyOf(t));
                              announce("");
                            }}
                          >
                            <span>{t.name}</span>
                            <ChevronRight size={16} />
                          </button>
                        ))}
                      </div>
                    )
                  );
                })}
                {!current && <p className="mt-3!">No matching presets.</p>}
              </div>
            </section>
            {current && (
              <section className="presetDetail" aria-label="Preset details">
                <div className="flex flex-wrap justify-between items-center gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-600">
                      {labels[kind]} ·{" "}
                      {current.revision ? "Shared" : "Built-in"}
                    </div>
                    <h2 className="mt-1! wrap-anywhere">{current.name}</h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={saving}
                      onClick={() =>
                        open({ kind, source: current, replace: false })
                      }
                    >
                      <Copy size={15} />
                      Duplicate
                    </Button>
                    <ExportPresets
                      items={[current]}
                      disabled={saving}
                      fail={fail}
                    />
                    {current.revision && (
                      <>
                        <Button
                          disabled={saving}
                          onClick={() =>
                            open({ kind, source: current, replace: true })
                          }
                        >
                          <Pencil size={15} />
                          Edit
                        </Button>
                        <Button
                          variant="danger"
                          disabled={saving}
                          onClick={() => void remove(current)}
                        >
                          <Trash2 size={15} />
                          Delete
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <Summary item={current} />
                <p className="presetHint">
                  {current.revision
                    ? "Edits affect future copies only."
                    : "Duplicate this built-in preset to customize it."}{" "}
                  Apply it when adding or editing a locomotive in{" "}
                  <a href="#/roster">Roster</a>.
                </p>
              </section>
            )}
          </div>
        )
      )}
    </>
  );
}

function PresetEditor({
  initial,
  items,
  cancel,
  saved,
}: {
  initial: Edit;
  items: Preset[];
  cancel: () => void;
  saved: (t: Preset) => void;
}) {
  const { source, replace } = initial;
  const defaults = items.find((t) => t.id === "preset:default");
  const [kind, choose] = useState(initial.kind);
  const [name, rename] = useState(
    source
      ? replace
        ? source.name
        : source.name.slice(0, 41) + " (copy)"
      : "",
  );
  const [profile, edit] = useState(source?.profile ?? defaults?.profile);
  const [performance, set] = useState(
    source?.performance ?? defaults?.performance,
  );
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  if (!profile || !performance)
    return (
      <section>
        <p role="alert">
          Default settings unavailable. Refresh the library before editing.
        </p>
        <Button onClick={cancel}>Back to library</Button>
      </section>
    );
  const functions = kind !== "Performance",
    driving = kind !== "Functions";
  const duplicates = functions ? outputConflicts(profile).duplicates : [];
  async function save(asCopy: boolean) {
    if (busy || duplicates.length) return;
    wait(true);
    fail("");
    try {
      const update = replace && !asCopy;
      const body = snapshot(
        { ...source, name, profile, performance },
        kind,
        update,
      );
      const result = await request<Preset>(
        endpoint(kind),
        body,
        update ? "PUT" : "POST",
      );
      saved(result);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function importValues(type: "profile" | "performance") {
    return (
      <label>
        Copy {type === "profile" ? "functions" : "performance"} from
        <select
          value=""
          onChange={(e) => {
            const t = items.find((x) => keyOf(x) === e.target.value);
            if (type === "profile" && t?.profile) edit(t.profile);
            if (type === "performance" && t?.performance) set(t.performance);
          }}
        >
          <option value="">Choose a source…</option>
          {items
            .filter((t) => t[type])
            .map((t) => (
              <option key={keyOf(t)} value={keyOf(t)}>
                {t.name} · {labels[kindOf(t)]}
              </option>
            ))}
        </select>
      </label>
    );
  }
  return (
    <>
      <PageHeading
        title={
          replace ? "Edit preset" : source ? "Duplicate preset" : "New preset"
        }
        description="These settings are shared with other operators. Existing locomotives keep their own copies."
      />
      <form
        className="cab presetEditor"
        onSubmit={(e) => {
          e.preventDefault();
          void save(
            (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ===
              "copy",
          );
        }}
      >
        <fieldset className="m-0 p-0 border-0 min-w-0" disabled={busy}>
          <section className="grid gap-4 sm:grid-cols-2">
            <label>
              Preset name
              <input
                autoFocus
                required
                maxLength={48}
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <label>
              Preset type
              <select
                value={kind}
                disabled={replace}
                onChange={(e) => choose(e.target.value as Kind)}
              >
                {kinds.map(([k]) => (
                  <option key={k} value={k}>
                    {labels[k]}
                  </option>
                ))}
              </select>
            </label>
          </section>
          {driving && (
            <section>
              <h2>Layout performance</h2>
              {importValues("performance")}
              <PerformanceFields draft={performance} set={set} />
              {Object.values(performance).every(
                (v) =>
                  typeof v === "boolean" ||
                  (Number.isInteger(v) && v > 0 && v <= 100),
              ) && (
                <div className="text-sm">
                  <PerformanceSummary value={performance} />
                </div>
              )}
            </section>
          )}
          {functions && (
            <section className="functionEditor">
              <h2>Function assignments</h2>
              {importValues("profile")}
              <FunctionFields draft={profile} edit={edit} />
            </section>
          )}
          {duplicates.length > 0 && (
            <p role="alert">
              Choose distinct outputs. Conflicts on{" "}
              {duplicates.map((n) => "OUT " + n).join(", ")}.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              disabled={!name.trim() || !!duplicates.length}
            >
              {replace ? "Save changes" : "Create preset"}
            </Button>
            {replace && (
              <Button
                type="submit"
                value="copy"
                disabled={!name.trim() || !!duplicates.length}
              >
                Save as new
              </Button>
            )}
            <Button onClick={cancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </>
  );
}
