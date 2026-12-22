// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { Button } from "./ui";
export type FunctionSetting = {
  label: string;
  enabled: boolean;
  pulse: boolean;
  pulseMs?: number;
  output?: number;
};
const slotLabels = [
  "Headlight",
  "Bell",
  "Whistle",
  "Cab light",
  "Smoke",
  "Engine sound",
  "Accessory 1",
  "Accessory 2",
];
export function ProfileEditor({
  profile,
  disabled,
  save,
}: {
  profile: FunctionSetting[];
  disabled: boolean;
  save: (p: FunctionSetting[]) => Promise<boolean>;
}) {
  const [draft, edit] = useState(profile);
  const [failed, fail] = useState(false);
  function update(index: number, changes: Partial<FunctionSetting>) {
    fail(false);
    edit(
      draft.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    );
  }
  const channels = draft.map((f, i) => f.output || i + 1);
  const conflicts = channels.map(
    (channel, i) =>
      draft[i].enabled &&
      channels.some(
        (other, j) => i !== j && draft[j].enabled && other === channel,
      ),
  );
  const invalid = conflicts.some(Boolean);
  const dirty = JSON.stringify(draft) !== JSON.stringify(profile);
  return (
    <form
      className="my-4 functionEditor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!disabled && !invalid && dirty) fail(!(await save(draft)));
      }}
    >
      <h3>Function profile</h3>
      <p className="text-sm">
        Choose the buttons for this locomotive. Toggle stays on until switched
        off. Pulse runs for 100–5000 ms. The layout, browser and handheld share
        these settings. Assign each enabled button a separate simulated output.
        Applying the profile clears function outputs.
      </p>
      {draft.map((f, i) => {
        const name = slotLabels[i];
        return (
          <div key={name} className="functionRow">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={f.enabled}
                onChange={(e) => update(i, { enabled: e.target.checked })}
              />
              {name}
            </label>
            <input
              aria-label={name + " name"}
              value={f.label}
              maxLength={24}
              required
              onChange={(e) => update(i, { label: e.target.value })}
            />
            <select
              aria-label={name + " mode"}
              value={f.pulse ? "pulse" : "toggle"}
              onChange={(e) => update(i, { pulse: e.target.value === "pulse" })}
            >
              <option value="toggle">Toggle</option>
              <option value="pulse">Pulse</option>
            </select>
            <select
              aria-label={name + " output"}
              aria-invalid={conflicts[i]}
              value={channels[i]}
              onChange={(e) => update(i, { output: Number(e.target.value) })}
            >
              {slotLabels.map((_, n) => (
                <option key={n} value={n + 1}>
                  OUT {n + 1}
                </option>
              ))}
            </select>
            {f.pulse && (
              <label className="duration">
                Pulse (ms)
                <input
                  aria-label={name + " duration (ms)"}
                  type="number"
                  min="100"
                  max="5000"
                  required
                  value={f.pulseMs === 0 ? "" : (f.pulseMs ?? 1000)}
                  onChange={(e) =>
                    update(i, { pulseMs: Number(e.target.value) })
                  }
                />
              </label>
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <Button
          type="submit"
          variant="primary"
          disabled={!dirty || disabled || invalid}
        >
          Save profile
        </Button>
        <Button
          disabled={!dirty}
          onClick={() => {
            edit(profile);
            fail(false);
          }}
        >
          Discard edits
        </Button>
        <span role="status" className="text-sm">
          {invalid
            ? "Choose a different output for each enabled function. Conflicts on " +
              [...new Set(channels.filter((_, i) => conflicts[i]))]
                .map((n) => "OUT " + n)
                .join(", ")
            : failed
              ? "Save failed. Check the message above."
              : dirty
                ? disabled
                  ? "Stop and clear any emergency before saving."
                  : "Unsaved changes"
                : "Current profile"}
        </span>
      </div>
    </form>
  );
}
