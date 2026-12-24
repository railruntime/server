// SPDX-License-Identifier: AGPL-3.0-only
import { useRef, useEffect, useState } from "react";
import type { Serial, ConsolePort } from "./commissioning";
import {
  defaults,
  encode,
  valid,
  transfer,
  type SavedProfile,
} from "./handheldProfile";
import { Button } from "./ui";

export function HandheldInputs() {
  const serial = (navigator as Navigator & { serial?: Serial }).serial;
  const [loaded, setLoaded] = useState<{
    port: ConsolePort;
    base: SavedProfile;
  }>();
  const [draft, setDraft] = useState(defaults);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [verified, setVerified] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const dirty =
    !valid(draft) || encode(draft) !== encode(loaded?.base.profile ?? defaults);

  async function connect(save: boolean) {
    if (!serial || active.current || (save && !loaded)) return;
    if (
      !save &&
      dirty &&
      !window.confirm("Replace your edits with settings from the handheld?")
    )
      return;
    const operation = new AbortController();
    active.current = operation;
    setBusy(save ? "Saving and checking…" : "Reading…");
    setError("");
    setVerified(false);
    try {
      const port = save ? loaded!.port : await serial.requestPort();
      const base = await transfer(
        port,
        operation.signal,
        save ? { base: loaded!.base, profile: draft } : undefined,
      );
      setLoaded({ port, base });
      setDraft(base.profile);
      setVerified(save);
    } catch (e) {
      if (save) setLoaded(undefined);
      if (!(e instanceof DOMException && e.name === "NotFoundError" && !save))
        setError(
          (e instanceof Error ? e.message : "USB unavailable.") +
            (save ? " Save unverified. Read again before editing." : ""),
        );
    } finally {
      active.current = null;
      setBusy("");
    }
  }
  return (
    <section className="min-w-0 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2>Handheld inputs</h2>
          <p role="status" className="meta">
            {busy ||
              (loaded
                ? "Board " +
                  loaded.base.id +
                  " · Revision " +
                  loaded.base.revision +
                  (dirty
                    ? " · Unsaved edits"
                    : verified
                      ? " · Saved and verified"
                      : "")
                : "Preview only · Read a handheld to enable saving")}
          </p>
        </div>
        <Button disabled={!serial || !!busy} onClick={() => connect(false)}>
          Read handheld
        </Button>
      </div>
      <p className="my-3 text-sm">
        Use the throttle simulation image on an isolated bench. Opening USB can
        reset the board. Settings stay on this handheld and apply at startup.
        The wireless diagnostic uses separate controls.
      </p>
      {!serial && (
        <p role="alert">
          USB needs a Web Serial browser on localhost or HTTPS.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <fieldset
        disabled={!!busy}
        className="grid min-w-0 gap-6 border-y border-stone-200 py-5 lg:grid-cols-2"
      >
        <div className="grid min-w-0 content-start gap-3">
          <h3>Speed dial</h3>
          <label>
            Direction
            <select
              value={Number(draft.switched)}
              onChange={(e) =>
                setDraft({ ...draft, switched: e.target.value === "1" })
              }
            >
              <option value="0">Signed dial (negative is reverse)</option>
              <option value="1">Separate direction switch</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ["step", "Per detent"],
                ["limit", "Demand limit"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  className="w-full min-w-0"
                  type="number"
                  min={1}
                  max={1000}
                  value={draft[key] || ""}
                  onChange={(e) =>
                    setDraft({ ...draft, [key]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
          </div>
          <p className="meta">
            Use whole numbers from 1 to 1000. A step of 25 adds 2.5% of full
            demand per click.
          </p>
          <label>
            Fast turn multiplier
            <select
              value={draft.multiplier}
              onChange={(e) =>
                setDraft({ ...draft, multiplier: Number(e.target.value) })
              }
            >
              {[1, 2, 3, 4].map((n) => (
                <option value={n} key={n}>
                  {n}×
                </option>
              ))}
            </select>
          </label>
          <p className="meta">
            Applies from four detents per sample when increasing demand already
            above zero in either direction.
          </p>
          {(
            [
              ["invert", "Invert dial and menu scrolling"],
              ["confirm", "Require a click at rest before reversing"],
            ] as const
          ).map(([key, label]) => (
            <label className="flex items-center gap-2" key={key}>
              <input
                type="checkbox"
                checked={draft[key]}
                onChange={(e) =>
                  setDraft({ ...draft, [key]: e.target.checked })
                }
              />
              {label}
            </label>
          ))}
        </div>
        <div className="grid min-w-0 content-start gap-3">
          <h3>Function controls</h3>
          {["Left key", "Right key", "Whistle lever"].map((label, i) => (
            <label key={label}>
              {label}
              <select
                value={draft.keys[i]}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    keys: draft.keys.map((v, j) =>
                      j === i ? Number(e.target.value) : v,
                    ),
                  })
                }
              >
                <option value={-1}>Unused</option>
                {Array.from({ length: 8 }, (_, n) => (
                  <option key={n} value={n}>
                    F{n}
                  </option>
                ))}
                {i !== 2 && <option value={8}>Renew control</option>}
              </select>
            </label>
          ))}
          <p className="meta">
            The locomotive defines each function. The lever only triggers pulsed
            functions.
          </p>
          <p className="border-l-2 border-teal-700 pl-3 text-sm">
            Stop stays dedicated. Reversing always requires zero demand and
            confirmed standstill.
          </p>
        </div>
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          disabled={!loaded || !!busy || !dirty || !valid(draft)}
          onClick={() => connect(true)}
        >
          Save and verify
        </Button>
        <Button disabled={!!busy} onClick={() => setDraft(defaults)}>
          Use standard settings
        </Button>
        {dirty && (
          <Button
            disabled={!!busy}
            onClick={() => setDraft(loaded?.base.profile ?? defaults)}
          >
            Discard edits
          </Button>
        )}
        {!valid(draft) && (
          <span role="alert">Check the step and demand limit.</span>
        )}
      </div>
    </section>
  );
}
