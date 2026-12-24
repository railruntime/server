// SPDX-License-Identifier: AGPL-3.0-only
import type { Preset } from "./presetModel";

const format = "railruntime.presets";
const maxBytes = 2 * 1024 * 1024;
const maxCount = 500;
const settings = [
  "label",
  "enabled",
  "pulse",
  "pulseMs",
  "output",
  "behavior",
  "brightness",
  "intervalMs",
  "partner",
];
const rates = ["maximum", "acceleration", "braking", "momentum"];

function fields(
  value: unknown,
  allowed: string[],
  context: string,
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.entries(value).some(
      ([key, v]) => !allowed.includes(key) || v === null,
    )
  ) {
    throw Error(context + " contains unsupported fields or values.");
  }
}
export function checkSize(bytes: number) {
  if (bytes > maxBytes) throw Error("Preset files must be 2 MiB or smaller.");
}
export function readPresetFile(text: string) {
  checkSize(new TextEncoder().encode(text).length);
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw Error("Invalid JSON. Choose a RailRuntime preset file.");
  }
  fields(file, ["format", "version", "presets"], "File");
  if (file.format !== format || file.version !== 1)
    throw Error("Expected a RailRuntime preset file, version 1.");
  if (
    !Array.isArray(file.presets) ||
    !file.presets.length ||
    file.presets.length > maxCount
  )
    throw Error("A file must contain 1–500 presets.");
  for (const [i, item] of file.presets.entries()) {
    const context = "Preset " + (i + 1);
    fields(item, ["name", "profile", "performance"], context);
    if (typeof item.name !== "string" || (!item.profile && !item.performance))
      throw Error(context + " needs a name and settings.");
    if ("profile" in item) {
      if (!Array.isArray(item.profile) || item.profile.length !== 8)
        throw Error(context + " needs eight function slots.");
      for (const slot of item.profile) {
        fields(slot, settings, context);
        if (
          typeof slot.label !== "string" ||
          typeof slot.enabled !== "boolean" ||
          typeof slot.pulse !== "boolean"
        )
          throw Error(context + " has an incomplete function slot.");
      }
    }
    if ("performance" in item) {
      fields(item.performance, rates, context);
      const p = item.performance;
      if (
        typeof p.momentum !== "boolean" ||
        !rates.slice(0, 3).every((key) => Number.isInteger(p[key]))
      )
        throw Error(context + " has incomplete performance settings.");
    }
  }
  return documentFor(file.presets as Preset[]);
}
export function documentFor(items: Preset[]) {
  return {
    format,
    version: 1,
    presets: items.map(({ name, performance, profile }) => ({
      name,
      performance,
      profile,
    })),
  };
}
export function exportJSON(items: Preset[]) {
  if (!items.length || items.length > maxCount)
    throw Error("Export 1–500 presets at a time.");
  const text = JSON.stringify(documentFor(items), null, 2) + "\n";
  checkSize(new TextEncoder().encode(text).length);
  return text;
}
export function fileName(items: Preset[]) {
  const label = items.length === 1 ? items[0].name : "library";
  return (
    "railruntime-" +
    (label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "preset") +
    ".json"
  );
}

// Performance-only and combined presets occupy the same database namespace.
function nameKey(item: Preset) {
  return (
    (item.performance ? "driving:" : "functions:") +
    item.name.trim().toLowerCase()
  );
}
export function suggestNames(incoming: Preset[], library: Preset[]) {
  const used = new Set(library.map(nameKey));
  return incoming.map((item) => {
    let next = { ...item };
    for (let n = 1; used.has(nameKey(next)); n++) {
      const suffix = n === 1 ? " (copy)" : " (copy " + n + ")";
      next.name =
        Array.from(item.name)
          .slice(0, 48 - suffix.length)
          .join("")
          .trimEnd() + suffix;
    }
    used.add(nameKey(next));
    return next;
  });
}
export function conflicts(incoming: Preset[], library: Preset[]) {
  const used = new Set(library.map(nameKey));
  return incoming.map((item) => {
    const key = nameKey(item);
    const duplicate = used.has(key);
    used.add(key);
    return duplicate;
  });
}
