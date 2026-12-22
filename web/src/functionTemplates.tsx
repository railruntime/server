// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { request } from "./request";
import { Button } from "./ui";
import type { FunctionSetting } from "./functionProfile";

type Template = {
  id?: string;
  revision?: number;
  name: string;
  profile: FunctionSetting[];
};
const path = "function-templates";
const key = (t: Template) =>
  t.id ? t.id + ":" + t.revision : "preset:" + t.name;
export function FunctionTemplates({
  validate,
  draft,
  dirty,
  invalid,
  copy,
}: {
  validate: () => boolean;
  draft: FunctionSetting[];
  dirty: boolean;
  invalid: boolean;
  copy: (slots: FunctionSetting[]) => void;
}) {
  const [items, setItems] = useState<Template[]>([]);
  const [selection, select] = useState("");
  const [name, rename] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, announce] = useState("");
  const selected = items.find((t) => key(t) === selection);
  function choose(t?: Template) {
    select(t ? key(t) : "");
    rename(t?.id ? t.name : "");
    announce("");
  }
  async function reload(signal?: AbortSignal) {
    setBusy(true);
    try {
      const list = await request<Template[]>(
        path,
        undefined,
        "GET",
        undefined,
        signal,
      );
      if (!signal?.aborted) {
        setItems(list);
        choose();
      }
    } catch (e) {
      if (!signal?.aborted) announce((e as Error).message);
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    void reload(controller.signal);
    return () => controller.abort();
  }, []);
  async function write(method: "POST" | "PUT" | "DELETE") {
    if (method !== "DELETE" && !validate()) return;
    const identity = { id: selected?.id, revision: selected?.revision };
    if (method !== "POST" && !selected?.id) return;
    if (
      method === "DELETE" &&
      !window.confirm(
        "Delete “" +
          selected?.name +
          "” from the shared library? Existing locomotive copies stay unchanged.",
      )
    )
      return;
    if (
      method === "PUT" &&
      !window.confirm(
        "Replace “" +
          selected?.name +
          "” with the current editor settings for everyone? Existing locomotive copies stay unchanged.",
      )
    )
      return;
    setBusy(true);
    try {
      const payload =
        method === "DELETE"
          ? identity
          : { ...(method === "PUT" ? identity : {}), name, profile: draft };
      const saved = await request<Template>(path, payload, method);
      const remaining = items.filter((t) => t.id !== saved.id);
      if (method === "DELETE") {
        setItems(remaining);
        choose();
        announce("Removed from library.");
      } else {
        setItems([...remaining, saved]);
        choose(saved);
        announce("Saved to the shared library. Locomotive unchanged.");
      }
    } catch (e) {
      announce((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const validName = !!name.trim() && name.trim().length <= 48;
  return (
    <section className="my-3 border-y border-slate-200 py-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1 mb-0!">
          Function templates
          <select
            className="w-full mb-0!"
            disabled={busy}
            value={selection}
            onChange={(e) =>
              choose(items.find((t) => key(t) === e.target.value))
            }
          >
            <option value="">Preview a template…</option>
            <TemplateOptions items={items} />
          </select>
        </label>
        <Button disabled={busy} onClick={() => void reload()}>
          Refresh
        </Button>
      </div>
      {selected && (
        <div className="my-2">
          <TemplatePreview selected={selected} />
          <Button
            disabled={busy}
            onClick={() => {
              if (
                dirty &&
                !window.confirm(
                  "Replace all unsaved function edits with this template?",
                )
              )
                return;
              copy(selected.profile.map((slot) => ({ ...slot })));
              announce(
                "Copied all eight slots. Review the outputs and choose Save profile to apply.",
              );
            }}
          >
            Copy to editor
          </Button>
        </div>
      )}
      <details className="mt-3">
        <summary className="cursor-pointer font-medium">
          Save or manage shared templates
        </summary>
        <p>
          Save the eight settings currently in the editor for other locomotives.
          Changes here leave locomotive profiles untouched.
        </p>
        <label>
          Template name
          <input
            value={name}
            maxLength={48}
            onChange={(e) => {
              rename(e.target.value);
              announce("");
            }}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy || invalid || !validName}
            onClick={() => void write("POST")}
          >
            Save as new template
          </Button>
          {selected?.id && (
            <>
              <Button
                disabled={busy || invalid || !validName}
                onClick={() => void write("PUT")}
              >
                Replace with editor settings
              </Button>
              <Button
                disabled={busy}
                variant="danger"
                onClick={() => void write("DELETE")}
              >
                Delete template
              </Button>
            </>
          )}
        </div>
      </details>
      {message && <p role="status">{message}</p>}
    </section>
  );
}

function TemplateOptions({ items }: { items: Template[] }) {
  return (
    <>
      {" "}
      <optgroup label="Built-in presets">
        {items
          .filter((t) => !t.id)
          .map((t) => (
            <option key={key(t)} value={key(t)}>
              {t.name}
            </option>
          ))}
      </optgroup>
      <optgroup label="Shared library">
        {items
          .filter((t) => t.id)
          .map((t) => (
            <option key={key(t)} value={key(t)}>
              {t.name}
            </option>
          ))}
      </optgroup>
    </>
  );
}
function TemplatePreview({ selected }: { selected: Template }) {
  return (
    <>
      {" "}
      <ul className="pl-0! divide-y divide-slate-100">
        {selected.profile.map(
          (f, i) =>
            f.enabled && (
              <li
                className="flex flex-wrap justify-between gap-x-3 py-1 [overflow-wrap:anywhere]"
                key={i}
              >
                <strong>{f.label}</strong>
                <span>
                  OUT {f.output || i + 1}
                  {f.partner ? " + " + f.partner : ""} ·{" "}
                  {f.pulse ? (f.pulseMs ?? 1000) + " ms pulse" : "Toggle"} ·{" "}
                  {f.behavior || "steady"}
                  {["flash", "alternate"].includes(f.behavior ?? "")
                    ? " " + (f.intervalMs ?? 500) + " ms"
                    : ""}{" "}
                  · {f.brightness ?? 100}%
                </span>
              </li>
            ),
        )}
      </ul>
      {!selected.profile.some((f) => f.enabled) && (
        <p>All functions disabled.</p>
      )}
    </>
  );
}

export function RosterTemplate({ version }: { version?: string }) {
  const [items, setItems] = useState<Template[]>([]);
  const [selection, choose] = useState("");
  const [failed, fail] = useState(false);
  const [refresh, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    request<Template[]>(path, undefined, "GET", undefined, signal)
      .then((data) => {
        if (!signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [refresh]);
  const selected = items.find((t) => key(t) === selection);
  return (
    <div className="wide min-w-0">
      <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">
          Function template
          <select
            name="functionTemplate"
            value={selection}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">
              {version ? "Keep current functions" : "Default"}
            </option>
            <TemplateOptions
              items={
                version
                  ? items
                  : items.filter((t) => t.name !== "Default" || t.id)
              }
            />
          </select>
        </label>
        <Button
          aria-label="Refresh templates"
          onClick={() => {
            choose("");
            setItems([]);
            fail(false);
            reload((n) => n + 1);
          }}
        >
          Refresh
        </Button>
      </div>
      {failed && (
        <p role="alert">
          Templates unavailable. You can still save without selecting one.
        </p>
      )}
      {selected && (
        <div className="mt-2 text-sm">
          {version && (
            <input type="hidden" name="profileVersion" value={version} />
          )}
          <p className="meta">
            {version
              ? "Saving replaces all eight function slots. Release throttle control first."
              : "Saving copies all eight slots. You can customize them later in Throttle."}
          </p>
          <TemplatePreview selected={selected} />
        </div>
      )}
    </div>
  );
}
