// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  readPresetFile,
  exportJSON,
  suggestNames,
  conflicts,
  checkSize,
  fileName,
} from "../src/presetFile.ts";

const sample = JSON.parse(
  readFileSync(
    new URL("../../docs/examples/railruntime-presets.json", import.meta.url),
    "utf8",
  ),
);
const [combined, functions, performance] = sample.presets;

test("single and mixed exports round trip without server metadata", () => {
  for (const items of [
    [combined],
    [functions],
    [performance],
    sample.presets,
  ]) {
    const text = exportJSON(
      items.map((item) => ({
        ...item,
        id: "internal",
        revision: 2,
        builtin: true,
      })),
    );
    assert.deepEqual(JSON.parse(text), { ...sample, presets: items });
    assert.equal(exportJSON(readPresetFile(text).presets), text);
  }
  assert.equal(fileName([combined]), "railruntime-mill-yard-switcher.json");
  assert.equal(fileName(sample.presets), "railruntime-library.json");
});
test("name suggestions respect separate function names and shared driving names", () => {
  const name = "x".repeat(48);
  const incoming = [combined, functions, performance].map((p) => ({
    ...p,
    name,
  }));
  const library = [{ ...performance, name: name.toUpperCase() }];
  assert.deepEqual(conflicts(incoming, library), [true, false, true]);
  const copies = suggestNames(incoming, library);
  assert.deepEqual(
    copies.map((p) => p.name),
    ["x".repeat(41) + " (copy)", name, "x".repeat(39) + " (copy 2)"],
  );
  assert.deepEqual(conflicts(copies, library), [false, false, false]);
});
test("reject malformed or incomplete documents before preview", () => {
  assert.throws(() => readPresetFile("{"));
  for (const patch of [
    { version: 2 },
    { format: "foreign" },
    { presets: [] },
    { presets: Array(501).fill(performance) },
  ]) {
    assert.throws(() =>
      readPresetFile(JSON.stringify({ ...sample, ...patch })),
    );
  }
  for (const item of [
    { ...combined, id: "id" },
    { ...functions, profile: [] },
    { ...functions, profile: Array(8).fill({ label: "Lamp" }) },
    {
      ...performance,
      performance: { ...performance.performance, momentum: null },
    },
    { name: "Empty" },
  ]) {
    assert.throws(() =>
      readPresetFile(JSON.stringify({ ...sample, presets: [item] })),
    );
  }
});
test("file limits apply in both directions", () => {
  assert.equal(
    readPresetFile(exportJSON(Array(500).fill(performance))).presets.length,
    500,
  );
  assert.throws(() => exportJSON(Array(501).fill(performance)));
  checkSize(2 ** 21);
  assert.throws(() => checkSize(2 ** 21 + 1));
  assert.throws(() => readPresetFile(" ".repeat(2 ** 21 + 1)), /2 MiB/);
});
