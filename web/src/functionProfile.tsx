// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useState } from "react";
import { FunctionTemplates } from "./functionTemplates";
import { Button } from "./ui";
export type FunctionSetting = {
  label: string;
  enabled: boolean;
  pulse: boolean;
  pulseMs?: number;
  output?: number;
  behavior?: string;
  brightness?: number;
  intervalMs?: number;
  partner?: number;
};
const effects = [
  ["steady", "Steady"],
  ["forward", "Forward only"],
  ["reverse", "Reverse only"],
  ["flash", "Flashing beacon"],
  ["alternate", "Alternating pair"],
];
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
  controlled,
  profile,
  disabled,
  save,
}: {
  controlled?: [FunctionSetting[], (p: FunctionSetting[]) => void];
  profile: FunctionSetting[];
  disabled: boolean;
  save: (p: FunctionSetting[]) => Promise<boolean>;
}) {
  const form = useRef<HTMLFormElement>(null);
  const local = useState(profile);
  const [draft, edit] = controlled ?? local;
  const [failed, fail] = useState(false);
  const { duplicates, conflicts } = outputConflicts(draft);
  const invalid = conflicts.some(Boolean);
  const dirty = JSON.stringify(draft) !== JSON.stringify(profile);
  return (
    <>
      <h3>Function profile</h3>
      <FunctionTemplates
        validate={() => form.current?.reportValidity() ?? false}
        draft={draft}
        dirty={dirty}
        invalid={invalid}
        copy={(slots) => {
          edit(slots);
          fail(false);
        }}
      />
      <form
        ref={form}
        className="my-4 functionEditor"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!disabled && !invalid && dirty) fail(!(await save(draft)));
        }}
      >
        <p className="text-sm">
          Choose the buttons for this locomotive. Toggle stays on until switched
          off. Pulse runs for 100–5000 ms. The layout, browser and handheld
          share these settings. Assign each enabled button a separate simulated
          output. Applying the profile clears function outputs.
        </p>
        <FunctionFields
          draft={draft}
          edit={(slots) => {
            fail(false);
            edit(slots);
          }}
        />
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
                duplicates.map((n) => "OUT " + n).join(", ")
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
    </>
  );
}

export function outputConflicts(draft: FunctionSetting[]) {
  const channels = draft.map((f, i) => f.output || i + 1);
  const routes = draft.map((f, i) =>
    f.enabled || f.partner === channels[i]
      ? [channels[i], ...(f.partner ? [f.partner] : [])]
      : [],
  );
  const assigned = routes.flat();
  const duplicates = [
    ...new Set(assigned.filter((n, i) => assigned.indexOf(n) !== i)),
  ];
  const conflicts = routes.map((row) =>
    row.some((n) => duplicates.includes(n)),
  );

  return { channels, conflicts, duplicates, assigned };
}

export function FunctionFields({
  draft,
  edit,
}: {
  draft: FunctionSetting[];
  edit: (p: FunctionSetting[]) => void;
}) {
  const { channels, conflicts, assigned } = outputConflicts(draft);
  function update(index: number, changes: Partial<FunctionSetting>) {
    edit(
      draft.map((item, i) => (i === index ? { ...item, ...changes } : item)),
    );
  }

  return (
    <>
      {" "}
      {draft.map((f, i) => {
        const name = slotLabels[i];
        const mode = f.behavior || "steady";
        const timed = mode === "flash" || mode === "alternate";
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
            {(f.enabled || mode === "alternate") && (
              <details className="col-span-full text-sm">
                <summary className="cursor-pointer py-1">
                  Lighting · {effects.find(([id]) => id === mode)?.[1]} ·{" "}
                  {f.brightness ?? 100}%
                  {timed && " · " + (f.intervalMs ?? 500) + " ms"}
                  {f.partner && " · OUT " + f.partner}
                </summary>
                <div className="lightingSettings">
                  <label>
                    Behavior
                    <select
                      aria-label={name + " behavior"}
                      value={mode}
                      onChange={(e) => {
                        const behavior = e.target.value;
                        const partner =
                          behavior === "alternate"
                            ? (Array.from(
                                { length: 8 },
                                (_, index) => index + 1,
                              ).find(
                                (n) =>
                                  n !== channels[i] && !assigned.includes(n),
                              ) ?? (channels[i] % 8) + 1)
                            : undefined;
                        update(i, {
                          behavior,
                          partner,
                          intervalMs: ["flash", "alternate"].includes(behavior)
                            ? f.intervalMs
                            : undefined,
                        });
                      }}
                    >
                      {effects.map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Brightness (%)
                    <input
                      aria-label={name + " brightness"}
                      type="number"
                      min="1"
                      max="100"
                      required
                      value={f.brightness === 0 ? "" : (f.brightness ?? 100)}
                      onChange={(e) =>
                        update(i, { brightness: Number(e.target.value) })
                      }
                    />
                  </label>
                  {timed && (
                    <label>
                      Phase (ms)
                      <input
                        aria-label={name + " phase"}
                        type="number"
                        min="100"
                        max="5000"
                        required
                        value={f.intervalMs === 0 ? "" : (f.intervalMs ?? 500)}
                        onChange={(e) =>
                          update(i, { intervalMs: Number(e.target.value) })
                        }
                      />
                    </label>
                  )}
                  {mode === "alternate" && (
                    <label>
                      Second output
                      <select
                        aria-label={name + " second output"}
                        aria-invalid={conflicts[i]}
                        value={f.partner}
                        onChange={(e) =>
                          update(i, { partner: Number(e.target.value) })
                        }
                      >
                        {slotLabels.map((_, n) => (
                          <option key={n} value={n + 1}>
                            OUT {n + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {timed && (
                  <p>
                    Each phase lasts 100–5000 ms.{" "}
                    {mode === "alternate"
                      ? "The outputs take turns."
                      : "The light cycles on and off."}
                  </p>
                )}
                {(mode === "forward" || mode === "reverse") && (
                  <p>
                    Uses the last drive direction while stopped. Starts facing
                    forward.
                  </p>
                )}
              </details>
            )}
          </div>
        );
      })}
    </>
  );
}
