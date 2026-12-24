import { FreightBrief, type FreightRun } from "./freight";
import { EngineStatus, type FleetStatus } from "./fleetFrame";
import { DrivingLibrary } from "./drivingTemplates";
import {
  PerformanceFields,
  PerformancePicker,
  PerformanceSummary,
  type Performance,
} from "./performancePresets";
import { ProfileEditor, type FunctionSetting } from "./functionProfile";
import { DecoderCab } from "./decoderCab";
import { useCabRoute } from "./cabRoute";
import { CabMode } from "./cabMode";
import { useState, useEffect, useCallback } from "react";
import {
  Maximize2,
  Lamp,
  Cloud,
  Lightbulb,
  AudioLines,
  ToggleLeft,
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
import { label, type Layout } from "./layoutModel";
import "./throttle.css";

const slots = [
  ["light", "Headlight", Lamp],
  ["bell", "Bell", Bell],
  ["whistle", "Whistle", Volume2],
  ["aux", "Cab light", Lightbulb],
  ["smoke", "Smoke", Cloud],
  ["sound", "Engine sound", AudioLines],
  ["accessory1", "Accessory 1", ToggleLeft],
  ["accessory2", "Accessory 2", ToggleLeft],
] as const;

type Choice = { id: string; name: string };
export type ThrottleState = {
  blocked?: string;
  units?: {
    id: string;
    reversed: boolean;
    trim: number;
    reverse: boolean;
    speed: number;
    speedGoal: number;
    target: number;
  }[];
  performance: Performance;
  frame: number;
  speedGoal: number;
  target: number;
  revision: number;
  owner: string;
  mine: boolean;
  pending?: boolean;
  requested?: boolean;
  requester?: string;
  outcome?: "declined" | "expired" | "ended";
  connected: boolean;
  emergency: boolean;
  speed: number;
  reverse: boolean;
  profile: FunctionSetting[];
  active: boolean[];
};

export function Throttle({
  run,
  returnToFreight,
  fleet,
  equipment,
  layout,
  viewer,
}: {
  run?: FreightRun;
  returnToFreight: () => void;
  fleet: FleetStatus;
  equipment: Equipment[];
  layout?: Layout;
  viewer: boolean;
}) {
  const locomotives = new Map(
    equipment.filter((e) => e.kind === "Locomotive").map((e) => [e.id, e]),
  );
  const engines: Choice[] = [
    ...Array.from(locomotives.values())
      .filter((e) => !e.outOfService)
      .map((e) => ({ id: e.id, name: label(e) })),
    ...(layout?.consists ?? [])
      .filter(
        (t) =>
          t.members.some((id) => locomotives.has(id)) &&
          !t.members.some((id) => locomotives.get(id)?.outOfService),
      )
      .map((t) => ({ id: "consist:" + t.id, name: "Consist · " + t.name })),
  ];

  const [decoder, setDecoder] = useState(false);
  const [headers] = useState(() => ({
    "X-RailRuntime-Controller": Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join(""),
  }));
  const [choice, select] = useState(
    run ? "consist:" + run.consistId : (engines[0]?.id ?? ""),
  );
  const engine = choice ? engines.find((e) => e.id === choice) : engines[0];
  const benchIDs = engine?.id.startsWith("consist:")
    ? (layout?.consists.find((t) => "consist:" + t.id === engine.id)?.members ??
      [])
    : engine
      ? [engine.id]
      : [];
  return (
    <>
      <PageHeading
        title="Throttle"
        description="Simulation only. No commands reach hardware or change recorded positions."
      />
      {!viewer && (
        <div className="mb-4 flex flex-wrap gap-2">
          <Button
            aria-pressed={!decoder}
            variant={!decoder ? "primary" : "secondary"}
            onClick={() => setDecoder(false)}
          >
            Layout simulator
          </Button>
          <Button
            aria-pressed={decoder}
            variant={decoder ? "primary" : "secondary"}
            onClick={() => setDecoder(true)}
          >
            Decoder bench
          </Button>
        </div>
      )}
      {fleet.failed && (
        <p role="status">
          Cross-check unavailable. Verify each simulator separately.
        </p>
      )}
      {!decoder &&
        benchIDs
          .filter((id) => locomotives.has(id))
          .map((id) => (
            <div key={id} className="mb-2">
              {benchIDs.length > 1 && !viewer && (
                <strong className="text-sm">
                  {label(locomotives.get(id)!)}
                </strong>
              )}
              <EngineStatus id={id} fleet={fleet} source="bench" />
            </div>
          ))}
      {decoder && !viewer ? (
        <DecoderCab
          consists={layout?.consists ?? []}
          fleet={fleet}
          equipment={equipment}
          headers={headers}
        />
      ) : !engine && engines.length > 0 ? (
        <section>
          <p>The selected locomotive or consist is no longer available.</p>
          <Button onClick={() => select(engines[0].id)}>
            View {engines[0].name}
          </Button>
        </section>
      ) : engine ? (
        <Cab
          run={
            run && engine.id === "consist:" + run.consistId ? run : undefined
          }
          returnToFreight={returnToFreight}
          key={engine.id}
          layout={layout}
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

export type CabGuard = { pinned: boolean; occupied: boolean };
export function Cab({
  worksheet,
  claimBlock,
  run,
  returnToFreight,
  layout,
  engine,
  engines,
  select,
  viewer,
}: {
  worksheet?: (guard: CabGuard) => React.ReactNode;
  claimBlock?: string;
  layout?: Layout;
  run?: FreightRun;
  returnToFreight?: () => void;
  engine: Choice;
  engines: Choice[];
  select?: (id: string) => void;
  viewer: boolean;
}) {
  const [headers] = useState(() => ({
    "X-RailRuntime-Controller": Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      (n) => n.toString(16).padStart(2, "0"),
    ).join(""),
  }));
  const [state, set] = useState<ThrottleState>();
  const [error, report] = useState("");
  const [offline, fail] = useState(false);
  const [busy, pending] = useState(false);
  const [draft, adjust] = useState<number>();
  const path = "throttle?id=" + engine.id;
  const sync = useCallback(
    async (body?: object) => {
      const next = await request<ThrottleState>(path, body, "POST", headers);
      set((old) =>
        old &&
        (old.revision > next.revision ||
          (old.revision === next.revision && old.frame > next.frame))
          ? old
          : next,
      );
      fail(false);
    },
    [path, headers],
  );
  const mine = !!state?.mine;
  const waiting = !!state?.requested;
  const refresh = useCallback(() => sync().catch(() => fail(true)), [sync]);
  useChanges(["throttle", "railroad"], refresh);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.hidden) return;
        if ((mine || waiting) && !offline)
          void sync({ action: mine ? "heartbeat" : "wait" }).catch(
            () => void refresh(),
          );
        else void refresh();
      },
      mine || waiting ? 2000 : 5000,
    );
    return () => clearInterval(timer);
  }, [mine, waiting, offline, sync, refresh]);
  useEffect(() => {
    if (!mine || offline || state?.emergency) adjust(undefined);
  }, [mine, offline, state?.emergency]);
  async function send(action: string, fields: object = {}) {
    report("");
    pending(true);
    adjust(undefined);
    try {
      await sync({ action, revision: state?.revision, ...fields });
      return true;
    } catch (e) {
      report((e as Error).message);
      await refresh();
      return false;
    } finally {
      pending(false);
    }
  }
  const locked = !mine || busy || offline || state?.emergency;
  const stopped = state?.speed === 0 && state.target === 0;
  const track = useCabRoute(
    engine.id,
    layout,
    headers,
    mine,
    !!stopped && !state?.reverse && !locked,
  );
  const [expanded, expand] = useState(false);
  const owner = state && (
    <div className="flex flex-wrap items-center gap-3">
      <strong>
        {mine
          ? "You have control"
          : state.owner
            ? "Controlled by " + state.owner
            : state.connected
              ? state.blocked
                ? "Unavailable"
                : claimBlock || "Available"
              : "Link down"}
      </strong>
      {viewer ? (
        "View only"
      ) : mine ? (
        <Button disabled={!stopped || busy} onClick={() => send("release")}>
          Release control
        </Button>
      ) : waiting ? (
        <Button disabled={busy || offline} onClick={() => send("cancel")}>
          Cancel request
        </Button>
      ) : claimBlock ? null : state.owner && !state.blocked ? (
        <Button
          disabled={busy || offline || state.emergency || state.pending}
          onClick={() => send("request")}
        >
          {state.pending ? "Request pending" : "Request control"}
        </Button>
      ) : state.connected ? (
        <Button
          variant="primary"
          disabled={busy || offline || !!state.owner || !!state.blocked}
          onClick={() => send("take")}
        >
          Take control
        </Button>
      ) : (
        <Button onClick={() => send("connect")}>Reconnect simulator</Button>
      )}
    </div>
  );
  const notice = (
    <>
      {offline ? (
        <p role="alert">
          State unavailable. Controls paused while reconnecting.
        </p>
      ) : (
        error && <p role="alert">{error}</p>
      )}
      {!viewer &&
        state &&
        (state.requester ? (
          <div className="handoff">
            <div role="status">
              <strong>{state.requester} requests control</strong>
              <div>
                {stopped
                  ? "Approval transfers this throttle and switches all functions off."
                  : "Stop completely to approve the transfer."}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={!stopped || busy || offline}
                onClick={() => send("approve")}
              >
                Approve transfer
              </Button>
              <Button
                disabled={busy || offline}
                onClick={() => send("decline")}
              >
                Decline
              </Button>
            </div>
          </div>
        ) : waiting ? (
          <div role="status" className="handoff">
            Waiting for {state.owner} to approve. Keep this screen visible.
            Requests expire after 30 seconds.
          </div>
        ) : state.outcome ? (
          <div role="status" className="handoff">
            {
              {
                declined: "Control request declined.",
                expired: "Control request expired.",
                ended: "Control request ended without a transfer.",
              }[state.outcome]
            }
          </div>
        ) : null)}
    </>
  );
  const emergency = state && !viewer && !(state.units && state.blocked) && (
    <Button className="cabEmergency" onClick={() => send("emergency")}>
      <OctagonAlert size={20} />
      Emergency stop
    </Button>
  );
  const drive = state && (
    <>
      <div className="flex items-center gap-3 my-5">
        <Button
          aria-label="Decrease speed"
          disabled={locked || state.target === 0}
          onClick={() =>
            send("speed", { speed: Math.max(0, state.target - 5) })
          }
        >
          −5
        </Button>
        <input
          aria-label="Target speed"
          type="range"
          min="0"
          max={state.performance.maximum}
          disabled={locked}
          value={draft ?? state.target}
          onChange={(e) => adjust(e.target.valueAsNumber)}
        />
        <Button
          aria-label="Increase speed"
          disabled={locked || state.target === state.performance.maximum}
          onClick={() =>
            send("speed", {
              speed: Math.min(state.performance.maximum, state.target + 5),
            })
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
          Apply {draft ?? state.target}%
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
    </>
  );
  const units = state && state.units && (
    <div className="my-4">
      <h3>Locomotives</h3>
      {state.units.map((u, i) => (
        <div
          key={u.id}
          className="flex flex-wrap items-center justify-between gap-2 py-2"
        >
          <div>
            <strong>
              {engines.find((e) => e.id === u.id)?.name ?? "Locomotive"}
            </strong>
            <div className="text-sm">
              {i === 0 ? "Lead · " : ""}Faces {u.reversed ? "rear" : "front"} ·
              Trim {u.trim > 0 ? "+" : ""}
              {u.trim}%
            </div>
          </div>
          <div className="text-sm tabular-nums">
            {u.reverse ? "Reverse" : "Forward"} · {u.speed}% · Goal{" "}
            {u.speedGoal}% · Demand {u.target}%
          </div>
        </div>
      ))}
      <p className="text-sm">
        Function buttons operate the lead locomotive. Edit facing and trim in
        Consists.
      </p>
    </div>
  );
  const functions = state && (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
      {slots.map(([action, , Icon], i) => {
        const f = state.profile[i];
        return (
          f.enabled && (
            <Button
              key={action}
              aria-pressed={state.active[i]}
              disabled={locked}
              title={
                f.pulse ? (f.pulseMs ?? 1000) + " ms pulse" : "Toggle on or off"
              }
              onClick={() => send(action)}
            >
              <Icon size={17} />
              {f.label}
            </Button>
          )
        );
      })}
    </div>
  );
  return (
    <>
      {worksheet?.({
        pinned: mine || waiting || busy,
        occupied:
          !state ||
          offline ||
          busy ||
          !!state.owner ||
          waiting ||
          !stopped ||
          !!state.blocked,
      })}
      <section
        className="cab min-w-0"
        id={worksheet ? "layout-cab" : undefined}
        tabIndex={worksheet ? -1 : undefined}
      >
        <div className="flex flex-wrap items-end gap-4">
          {select ? (
            <label className="grow min-w-0">
              Locomotive or consist
              <select
                value={engine.id}
                disabled={mine || waiting || busy}
                onChange={(e) => select(e.target.value)}
              >
                {engines.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <h2 className="grow">{engine.name}</h2>
          )}
          {worksheet && !expanded && (
            <Button
              className="xl:hidden!"
              onClick={() => document.getElementById("work-order")?.focus()}
            >
              Job sheet
            </Button>
          )}
          {!expanded && owner}
          <Button disabled={!state} onClick={() => expand(true)}>
            <Maximize2 size={17} />
            Cab mode
          </Button>
        </div>
        {run && returnToFreight && layout && !expanded && (
          <FreightBrief
            run={run}
            layout={layout}
            back={returnToFreight}
            blocked={mine || busy || waiting}
          />
        )}
        {expanded && state ? (
          <CabMode
            name={engine.name}
            state={state}
            offline={offline}
            close={() => expand(false)}
            owner={owner}
            emergency={emergency}
            drive={drive}
            units={units}
            functions={functions}
            notice={notice}
            track={track}
          />
        ) : (
          <>
            {notice}
            {state && (
              <>
                {state.blocked && <p role="status">{state.blocked}</p>}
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
                      <div className="text-mist text-sm tabular-nums mt-2">
                        Demand {state.target}% · Goal {state.speedGoal}% · Limit{" "}
                        {state.performance.maximum}%
                      </div>
                      {state.performance.momentum && (
                        <div className="text-signal text-sm">
                          {state.speedGoal > state.speed
                            ? "Accelerating"
                            : state.speedGoal < state.speed
                              ? "Braking"
                              : "Momentum on"}
                        </div>
                      )}
                    </div>
                    {worksheet && mine ? (
                      <div className="max-xl:fixed max-xl:inset-x-0 max-xl:bottom-0 max-xl:z-10 max-xl:flex max-xl:items-center max-xl:justify-between max-xl:gap-2 max-xl:bg-rail max-xl:p-3">
                        <span className="xl:hidden text-sm font-semibold truncate">
                          {engine.name} ·{" "}
                          {offline ? "Offline" : state.speed + "%"}
                        </span>
                        {emergency}
                      </div>
                    ) : (
                      emergency
                    )}
                  </div>
                  {drive}
                </div>
                {track}
                {units}
                {functions}
              </>
            )}
          </>
        )}
        {state && mine && (
          <>
            <p className="text-sm">
              Stop before changing direction or releasing control. Leaving this
              screen or hiding the tab for six seconds stops the simulator and
              releases control.
            </p>
            <details>
              <summary>Simulator settings</summary>
              {!state.units && (
                <DrivingEditor
                  key={engine.id}
                  value={state.performance}
                  profile={state.profile}
                  disabled={!!locked || !stopped}
                  save={(fields) => send("configure", fields)}
                />
              )}
              <Button disabled={busy} onClick={() => send("disconnect")}>
                Simulate link loss
              </Button>
            </details>
          </>
        )}
      </section>
    </>
  );
}

function DrivingEditor({
  value,
  profile,
  disabled,
  save,
}: {
  value: Performance;
  profile: FunctionSetting[];
  disabled: boolean;
  save: (patch: {
    performance?: Performance;
    profile?: FunctionSetting[];
  }) => Promise<boolean>;
}) {
  const [performanceDraft, change] = useState<Performance>();
  const [functionDraft, edit] = useState<FunctionSetting[]>();
  const performance = performanceDraft ?? value;
  const slots = functionDraft ?? profile;
  const dirty =
    JSON.stringify([performance, slots]) !== JSON.stringify([value, profile]);
  return (
    <>
      <DrivingLibrary
        draft={{ performance, profile: slots }}
        dirty={dirty}
        disabled={disabled}
        copy={(p, f) => {
          change(p);
          if (f) edit(f);
        }}
        apply={async () => {
          if (!(await save({ performance, profile: slots }))) return false;
          change(undefined);
          edit(undefined);
          return true;
        }}
      />
      <PerformanceEditor
        value={value}
        draft={performance}
        set={change}
        disabled={disabled}
        save={async (p) => {
          if (!(await save({ performance: p }))) return false;
          change(undefined);
          return true;
        }}
      />
      <ProfileEditor
        profile={profile}
        controlled={[slots, edit]}
        disabled={disabled}
        save={async (f) => {
          if (!(await save({ profile: f }))) return false;
          edit(undefined);
          return true;
        }}
      />
    </>
  );
}
function PerformanceEditor({
  draft,
  set,
  value,
  disabled,
  save,
}: {
  value: Performance;
  draft: Performance;
  set: (p: Performance) => void;
  disabled: boolean;
  save: (p: Performance) => Promise<boolean>;
}) {
  const dirty = JSON.stringify(value) !== JSON.stringify(draft);
  const valid = [draft.maximum, draft.acceleration, draft.braking].every(
    (n) => Number.isInteger(n) && n >= 1 && n <= 100,
  );
  return (
    <form
      className="my-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && valid && !disabled) void save(draft);
      }}
    >
      <h3>Performance</h3>
      <PerformancePicker draft={draft} change={set} />
      <PerformanceFields draft={draft} set={set} />
      <p className="text-sm">
        {!valid ? (
          "Use whole numbers from 1 to 100."
        ) : (
          <>
            <PerformanceSummary value={draft} />
            {!draft.momentum &&
              " Enable momentum to use the acceleration and braking rates."}
          </>
        )}{" "}
        Emergency stop is always immediate. Saving switches all functions off.
      </p>
      <div className="flex items-center gap-2 flex-wrap">
        <Button
          type="submit"
          variant="primary"
          disabled={disabled || !dirty || !valid}
        >
          Save performance
        </Button>
        <Button disabled={!dirty} onClick={() => set(value)}>
          Discard changes
        </Button>
        {dirty && (
          <span className="text-sm">
            {disabled
              ? "Stop and clear any emergency before saving."
              : "Unsaved changes"}
          </span>
        )}
      </div>
    </form>
  );
}
