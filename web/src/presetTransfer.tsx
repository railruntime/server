// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { Button, PageHeading } from "./ui";
import { request } from "./request";
import { kindOf, type Preset } from "./presetModel";
import {
  checkSize,
  conflicts,
  documentFor,
  exportJSON,
  fileName,
  readPresetFile,
  suggestNames,
} from "./presetFile";

export function ExportPresets({
  items,
  library = false,
  disabled,
  fail,
}: {
  items: Preset[];
  library?: boolean;
  disabled: boolean;
  fail: (message: string) => void;
}) {
  function download() {
    try {
      const blob = new Blob([exportJSON(items)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName(items);
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <Button
      disabled={disabled || !items.length}
      title={
        library
          ? "Download all shared presets, excluding built-ins"
          : "Download this preset"
      }
      onClick={download}
    >
      <Download size={15} />
      {library ? "Export shared (" + items.length + ")" : "Export JSON"}
    </Button>
  );
}

export function ImportButton({
  disabled,
  review,
  fail,
}: {
  disabled: boolean;
  review: (items: Preset[]) => void;
  fail: (message: string) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  async function read(file: File) {
    setReading(true);
    fail("");
    try {
      checkSize(file.size);
      const contents = new TextDecoder("utf-8", { fatal: true }).decode(
        await file.arrayBuffer(),
      );
      const data = readPresetFile(contents);
      const presets = await request<Preset[]>("preset-import/preview", data);
      review(presets);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setReading(false);
    }
  }
  return (
    <>
      <input
        hidden
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        aria-label="Preset JSON file"
        className="hidden!"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void read(file);
        }}
      />
      <Button
        disabled={disabled || reading}
        onClick={() => fileInput.current?.click()}
      >
        <Upload size={15} />
        {reading ? "Checking…" : "Import JSON"}
      </Button>
    </>
  );
}

export function ImportReview({
  incoming,
  library,
  cancel,
  saved,
  preview,
}: {
  incoming: Preset[];
  library: Preset[];
  cancel: () => void;
  saved: (items: Preset[]) => void;
  preview: (item: Preset) => React.ReactNode;
}) {
  const [draft, edit] = useState(() =>
    suggestNames(incoming, library).map((item) => ({ item, include: true })),
  );
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const selected = draft.filter((row) => row.include).map((row) => row.item);
  const duplicates = conflicts(selected, library);
  const invalid =
    duplicates.some(Boolean) ||
    !selected.length ||
    selected.some((item) => !item.name.trim());
  function update(index: number, patch: Partial<(typeof draft)[number]>) {
    edit(draft.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    fail("");
  }
  async function submit() {
    if (invalid || busy) return;
    wait(true);
    fail("");
    try {
      saved(await request<Preset[]>("preset-import", documentFor(selected)));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  let index = 0;
  return (
    <>
      <PageHeading
        title="Review import"
        description="Selected presets will be added as new shared copies. Existing presets and locomotives will stay unchanged."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset className="m-0 p-0 border-0 min-w-0" disabled={busy}>
          <section className="importReview">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <strong className="mr-auto">
                {selected.length} of {incoming.length} selected
              </strong>
              {draft.length > 1 && (
                <Button
                  onClick={() => {
                    const include = selected.length !== draft.length;
                    edit(draft.map((row) => ({ ...row, include })));
                    fail("");
                  }}
                >
                  {selected.length === draft.length
                    ? "Clear selection"
                    : "Select all"}
                </Button>
              )}
            </div>
            {draft.map(({ item, include }, i) => {
              const duplicate = include && duplicates[index++];
              const renamed = item.name !== incoming[i].name;
              return (
                <div key={i} className="importRow">
                  <label className="flex items-center gap-2 wrap-anywhere">
                    <input
                      type="checkbox"
                      className="m-0! size-5! shrink-0"
                      checked={include}
                      onChange={(e) => update(i, { include: e.target.checked })}
                    />
                    {incoming[i].name}
                  </label>
                  <div>
                    <input
                      aria-label={"Import name " + (i + 1)}
                      value={item.name}
                      disabled={!include}
                      required
                      maxLength={48}
                      aria-invalid={duplicate}
                      onChange={(e) =>
                        update(i, { item: { ...item, name: e.target.value } })
                      }
                    />
                    {duplicate ? (
                      <div role="alert">
                        Name in use. Rename or skip this preset.
                      </div>
                    ) : (
                      renamed &&
                      include && (
                        <div className="meta">Importing under a new name</div>
                      )
                    )}
                  </div>
                  <details>
                    <summary>
                      {kindOf(item) === "Locomotives"
                        ? "Locomotive preset"
                        : item.performance
                          ? "Performance template"
                          : "Function template"}{" "}
                      · Preview
                    </summary>
                    {preview(item)}
                  </details>
                </div>
              );
            })}
          </section>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" type="submit" disabled={invalid || busy}>
              {busy
                ? "Importing…"
                : "Import " +
                  selected.length +
                  (selected.length === 1 ? " preset" : " presets")}
            </Button>
            <Button onClick={cancel}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </>
  );
}
