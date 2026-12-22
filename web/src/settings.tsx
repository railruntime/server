import { Button, RefreshButton, PageHeading, MinutesField } from "./ui";
import { useState, useEffect } from "react";
import { Economy } from "./economy";
import type { Board } from "./freight";
import { request } from "./request";

export type Railroad = {
  id: string;
  name: string;
  revision: number;
  advanceMinutes: number;
  loadMinutes: number;
  unloadMinutes: number;
};

function Planning() {
  const [auto, setAuto] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    try {
      setAuto((await request<Board>("freight")).auto);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function toggle(enabled: boolean) {
    setBusy(true);
    try {
      await request("freight", { action: enabled ? "enable" : "disable" });
      setAuto(enabled);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Freight planning</h2>
      {error && (
        <div role="alert">
          {error} <RefreshButton onClick={() => void load()} />
        </div>
      )}
      {auto === undefined ? (
        !error && "Loading planner…"
      ) : (
        <label className="clear">
          <input
            type="checkbox"
            checked={auto}
            disabled={busy}
            onChange={(e) => void toggle(e.target.checked)}
          />
          Generate on clock advances
        </label>
      )}
      <p className="meta">
        This switch saves immediately. The planner assigns compatible cars to
        demand as simulation time advances. Switching it off keeps existing
        orders.
      </p>
    </section>
  );
}

export function Settings({
  railroad,
  saved,
}: {
  railroad: Railroad;
  saved: (next: Railroad) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function save(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    setDone(false);
    try {
      saved(
        await request<Railroad>(
          "railroad",
          {
            ...railroad,
            name: f.get("name"),
            advanceMinutes: Number(f.get("advanceMinutes")),
            loadMinutes: Number(f.get("loadMinutes")),
            unloadMinutes: Number(f.get("unloadMinutes")),
          },
          "PUT",
        ),
      );
      setDone(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Settings"
        description="These preferences apply to everyone using this railroad."
      />
      <section>
        <h2>Railroad defaults</h2>
        <form
          className="stack"
          key={railroad.revision}
          onSubmit={save}
          onChange={() => setDone(false)}
        >
          <label>
            Railroad name
            <input
              name="name"
              required
              maxLength={100}
              defaultValue={railroad.name}
              disabled={busy}
            />
          </label>
          <div className="fields">
            {(
              [
                ["advanceMinutes", "Manual advance"],
                ["loadMinutes", "Loading"],
                ["unloadMinutes", "Unloading"],
              ] as const
            ).map(([key, title]) => (
              <MinutesField
                key={key}
                label={title + " (min)"}
                name={key}
                allowZero={key !== "advanceMinutes"}
                defaultValue={railroad[key]}
                disabled={busy}
              />
            ))}
          </div>
          <div className="meta">
            These simulated minutes prefill manual advances and new car
            capacities. Existing capacities and orders keep their times.
          </div>
          {error && <p role="alert">{error}</p>}
          {done && <p role="status">Railroad defaults saved.</p>}
          <Button type="submit" variant="primary" disabled={busy}>
            Save defaults
          </Button>
        </form>
      </section>
      <Planning />
      <Economy advanceMinutes={railroad.advanceMinutes} />
    </>
  );
}
