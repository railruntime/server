import { useChanges } from "./live";
import { Button, RefreshButton, PageHeading, MinutesField } from "./ui";
import { useState, useEffect, useRef } from "react";
import { Economy } from "./economy";
import type { Board } from "./freight";
import { inEconomy } from "./economies";
import { request } from "./request";

export type Railroad = {
  id: string;
  name: string;
  revision: number;
  advanceMinutes: number;
  loadMinutes: number;
  unloadMinutes: number;
};

function Planning({ economyId }: { economyId: string }) {
  const [auto, setAuto] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  async function load() {
    const n = ++seq.current;
    try {
      const result = await request<Board>(inEconomy("freight", economyId));
      if (n !== seq.current) return;
      setAuto(result.auto);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  useChanges(["freight"], () => void load(), busy);
  async function toggle(enabled: boolean) {
    ++seq.current;
    setBusy(true);
    try {
      await request(inEconomy("freight", economyId), {
        action: enabled ? "enable" : "disable",
      });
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
  economyId,
  railroad,
  saved,
}: {
  railroad: Railroad;
  economyId: string;
  saved: (next: Railroad) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [draft, setDraft] = useState<Railroad>();
  const current = draft ?? railroad;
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
            ...current,
            name: f.get("name"),
            advanceMinutes: Number(f.get("advanceMinutes")),
            loadMinutes: Number(f.get("loadMinutes")),
            unloadMinutes: Number(f.get("unloadMinutes")),
          },
          "PUT",
        ),
      );
      setDraft(undefined);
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
          key={current.revision}
          onSubmit={save}
          onChange={() => {
            setDraft(current);
            setDone(false);
          }}
        >
          <label>
            Railroad name
            <input
              name="name"
              required
              maxLength={100}
              defaultValue={current.name}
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
                defaultValue={current[key]}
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
          {draft && draft.revision !== railroad.revision && (
            <p role="alert">
              Defaults changed in another session.{" "}
              <Button
                onClick={() => {
                  setDraft(undefined);
                  setError("");
                }}
              >
                Load saved defaults
              </Button>
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={busy || current.revision !== railroad.revision}
          >
            Save defaults
          </Button>
        </form>
      </section>
      <Planning key={"planner" + economyId} economyId={economyId} />
      <Economy
        key={economyId}
        economyId={economyId}
        advanceMinutes={railroad.advanceMinutes}
      />
    </>
  );
}
