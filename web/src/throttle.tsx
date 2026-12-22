import { useState, useEffect, useCallback } from "react";
import {
  Lamp,
  Bell,
  Volume2,
  ArrowRight,
  ArrowLeft,
  OctagonAlert,
} from "lucide-react";
import { request } from "./request";
import { useChanges } from "./live";
import { PageHeading, Button } from "./ui";
import type { Equipment } from "./main";
import { label } from "./layoutModel";
import "./throttle.css";

type State = {
  revision: number;
  owner: string;
  mine: boolean;
  connected: boolean;
  emergency: boolean;
  speed: number;
  reverse: boolean;
  light: boolean;
  bell: boolean;
  whistle: boolean;
  aux: boolean;
  label: string;
};

export function Throttle({
  equipment,
  viewer,
}: {
  equipment: Equipment[];
  viewer: boolean;
}) {
  const engines = equipment.filter(
    (e) => e.kind === "Locomotive" && !e.outOfService,
  );
  const [choice, select] = useState("");
  const engine = engines.find((e) => e.id === choice) ?? engines[0];
  return (
    <>
      <PageHeading
        title="Throttle"
        description="Simulation only. No commands reach hardware or change recorded positions."
      />
      {engine ? (
        <Cab
          key={engine.id}
          engine={engine}
          engines={engines}
          select={select}
          viewer={viewer}
        />
      ) : (
        <section>
          No in-service locomotives.{" "}
          {viewer
            ? "Ask an operator to add one."
            : "Add a locomotive in Roster to try the simulator."}
        </section>
      )}
    </>
  );
}

function Cab({
  engine,
  engines,
  select,
  viewer,
}: {
  engine: Equipment;
  engines: Equipment[];
  select: (id: string) => void;
  viewer: boolean;
}) {
  const [headers] = useState(() => ({
    "X-RailRuntime-Controller": Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join(""),
  }));
  const [state, set] = useState<State>();
  const [error, report] = useState("");
  const [offline, fail] = useState(false);
  const [busy, pending] = useState(false);
  const [draft, adjust] = useState<number>();
  const path = "throttle?id=" + engine.id;
  const sync = useCallback(
    async (body?: object) => {
      const next = await request<State>(path, body, "POST", headers);
      set((old) => (old && old.revision > next.revision ? old : next));
      fail(false);
    },
    [path, headers],
  );
  const mine = !!state?.mine;
  const refresh = useCallback(() => sync().catch(() => fail(true)), [sync]);
  useChanges(["throttle", "railroad"], refresh);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.hidden) return;
        if (mine && !offline)
          void sync({ action: "heartbeat" }).catch(() => fail(true));
        else void refresh();
      },
      mine ? 2000 : 5000,
    );
    return () => clearInterval(timer);
  }, [mine, offline, sync, refresh]);
  useEffect(() => {
    if (!mine || offline || state?.emergency) adjust(undefined);
  }, [mine, offline, state?.emergency]);
  async function send(action: string, fields: object = {}) {
    report("");
    pending(true);
    adjust(undefined);
    try {
      await sync({ action, revision: state?.revision, ...fields });
    } catch (e) {
      report((e as Error).message);
      await refresh();
    } finally {
      pending(false);
    }
  }
  const locked = !mine || busy || offline || state?.emergency;
  const stopped = state?.speed === 0;
  return (
    <section className="cab">
      <div className="flex flex-wrap items-end gap-4">
        <label className="grow min-w-0">
          Locomotive
          <select
            value={engine.id}
            disabled={mine || busy}
            onChange={(e) => select(e.target.value)}
          >
            {engines.map((e) => (
              <option key={e.id} value={e.id}>
                {label(e)}
              </option>
            ))}
          </select>
        </label>
        {state && (
          <div className="flex flex-wrap items-center gap-3">
            <strong>
              {mine
                ? "You have control"
                : state.owner
                  ? "Controlled by " + state.owner
                  : state.connected
                    ? "Available"
                    : "Link down"}
            </strong>
            {viewer ? (
              "View only"
            ) : mine ? (
              <Button
                disabled={!stopped || busy}
                onClick={() => send("release")}
              >
                Release control
              </Button>
            ) : state.connected ? (
              <Button
                variant="primary"
                disabled={busy || offline || !!state.owner}
                onClick={() => send("take")}
              >
                Take control
              </Button>
            ) : (
              <Button onClick={() => send("connect")}>
                Reconnect simulator
              </Button>
            )}
          </div>
        )}
      </div>
      {offline ? (
        <p role="alert">
          State unavailable. Controls paused while reconnecting.
        </p>
      ) : (
        error && <p role="alert">{error}</p>
      )}
      {state && (
        <>
          <div className="cabPanel">
            <div className="flex justify-between items-center gap-2 flex-wrap">
              <div>
                <div className="text-mist text-sm">
                  {offline
                    ? "Last known speed"
                    : state.emergency
                      ? "Emergency stop latched"
                      : state.reverse
                        ? "Reverse"
                        : "Forward"}
                </div>
                <output className="text-5xl font-semibold tabular-nums">
                  {state.speed}%
                </output>
              </div>
              {!viewer && (
                <Button
                  className="cabEmergency"
                  onClick={() => send("emergency")}
                >
                  <OctagonAlert size={20} />
                  Emergency stop
                </Button>
              )}
            </div>
            <div className="flex items-center gap-3 my-5">
              <Button
                aria-label="Decrease speed"
                disabled={locked || stopped}
                onClick={() =>
                  send("speed", { speed: Math.max(0, state.speed - 5) })
                }
              >
                −5
              </Button>
              <input
                aria-label="Target speed"
                type="range"
                min="0"
                max="100"
                disabled={locked}
                value={draft ?? state.speed}
                onChange={(e) => adjust(e.target.valueAsNumber)}
              />
              <Button
                aria-label="Increase speed"
                disabled={locked || state.speed === 100}
                onClick={() =>
                  send("speed", { speed: Math.min(100, state.speed + 5) })
                }
              >
                +5
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                disabled={locked || draft === undefined}
                onClick={() => send("speed", { speed: draft })}
              >
                Apply {draft ?? state.speed}%
              </Button>
              <Button disabled={!mine} onClick={() => send("stop")}>
                Stop
              </Button>
              <Button
                aria-pressed={state.reverse}
                disabled={locked || !stopped}
                onClick={() => send("reverse")}
              >
                <ArrowLeft size={16} />
                Reverse
              </Button>
              <Button
                aria-pressed={!state.reverse}
                disabled={locked || !stopped}
                onClick={() => send("forward")}
              >
                Forward
                <ArrowRight size={16} />
              </Button>
            </div>
            {state.emergency && mine && (
              <Button
                className="mt-3"
                disabled={busy || offline}
                onClick={() => send("reset")}
              >
                Reset emergency stop
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                ["light", "Headlight", Lamp],
                ["bell", "Bell", Bell],
                ["whistle", "Whistle", Volume2],
                ["aux", state.label, null],
              ] as const
            ).map(([action, title, Icon]) => (
              <Button
                key={action}
                aria-pressed={state[action]}
                disabled={locked}
                onClick={() => send(action)}
              >
                {Icon && <Icon size={17} />}
                {title}
              </Button>
            ))}
          </div>
          {mine && (
            <>
              <p className="text-sm">
                Stop before changing direction or releasing control. Leaving
                this screen or hiding the tab for six seconds stops the
                simulator and releases control.
              </p>
              <details>
                <summary>Simulator settings</summary>
                <form
                  className="flex items-end gap-2 my-4 flex-wrap"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send("configure", {
                      label: new FormData(e.currentTarget).get("label"),
                    });
                  }}
                >
                  <label>
                    Auxiliary function name
                    <input
                      key={state.label}
                      name="label"
                      maxLength={24}
                      required
                      defaultValue={state.label}
                    />
                  </label>
                  <Button type="submit" disabled={locked || !stopped}>
                    Rename
                  </Button>
                </form>
                <Button disabled={busy} onClick={() => send("disconnect")}>
                  Simulate link loss
                </Button>
              </details>
            </>
          )}
        </>
      )}
    </section>
  );
}
