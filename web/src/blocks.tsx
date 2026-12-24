import { latestDetection } from "./detectionModel";
import type { TrainState } from "./testTrain";
import { useEffect, useRef, useState } from "react";
import {
  assignSection,
  type Drawing,
  type SignalReading,
  type Segment,
  type Turnout,
} from "./geometry";
import { useChanges } from "./live";
import { useNetworkRequest } from "./network";
import { Button } from "./ui";
import "./blocks.css";

type Indication = "unknown" | "occupied" | "clear";
type SensorSimulation = {
  delayMs: number;
  expireMs: number;
  fault: "none" | "intermittent" | "stuck";
};
type Block = {
  sensors?: Record<
    string,
    SensorSimulation & {
      input: Indication;
      status:
        "waiting" | "pending" | "reported" | "stale" | "dropped" | "stuck";
    }
  >;
  name: string;
  state: Indication;
  sections: Record<string, Indication>;
  uncovered: number;
};
export type TurnoutSimulation = {
  delayMs: number;
  fault: "none" | "stuck" | "offline";
};
export type HubTarget =
  { turnout: string } | { block: string; section: string };
export type Hub = {
  id: string;
  name: string;
  status:
    | "online"
    | "offline"
    | "silent"
    | "timeout"
    | "restarted"
    | "restored"
    | "pairing"
    | "external";
  session: number;
  heartbeats: number;
  ageMs: number;
  channels: {
    number: number;
    target: HubTarget;
    targetId: string;
    review?: "changed" | "removed";
    sequence: number;
    rejected: number;
    reason?: string;
    saved?: string;
  }[];
};
type Detection = {
  signals: Record<string,SignalReading>;
  pairingCode?: string;
  hubs: Hub[];
  feedback: Record<
    string,
    TurnoutSimulation & {
      requested?: Turnout["position"];
      moving: boolean;
      acknowledged?: boolean;
    }
  >;
  trains: TrainState[];
  interlocking: Record<
    string,
    {
      locked: boolean;
      canRelease: boolean;
      reason?: string;
      progress?: {
        entered: number;
        cleared: number;
        total: number;
        fault?: string;
        released: boolean;
      };
    }
  >;
  lockedTurnouts: Record<string, string>;
  routes: Record<string, Record<string, Turnout["position"]>>;
  positions: Record<string, Turnout["position"] | "unknown">;
  revision: number;
  version: number;
  blocks: Block[];
};
const states = { unknown: "Unknown", occupied: "Occupied", clear: "Clear" };
export const colors = {
  unknown: "#817099",
  occupied: "#c63727",
  clear: "#178476",
};
export type Layer = { name?: string; readings: Map<string, Indication> };

export function useDetection(revision?: number | "current") {
  const request = useNetworkRequest();
  const [data, set] = useState<Detection>();
  const [failed, fail] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const seq = useRef(0);
  async function read() {
    const n = ++seq.current;
    if (revision === undefined) {
      set(undefined);
      fail(false);
      return;
    }
    try {
      const next = await request<Detection>(
        "layout/detection",
        undefined,
        "GET",
        undefined,
        AbortSignal.timeout(5000),
      );
      if (n === seq.current) {
        set((old) => latestDetection(old, next));
        fail(false);
      }
    } catch {
      if (n === seq.current) fail(true);
    }
  }
  useEffect(() => {
    report("");
    if (revision !== "current") {
      void read();
      return;
    }
    let stopped = false;
    let timer: number;
    async function poll() {
      await read();
      if (!stopped) timer = window.setTimeout(poll, 1000);
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [revision]);
  useChanges(["detection", "plan"], read);
  async function write(
    path: string,
    fields: Record<
      string,
      | string
      | boolean
      | number
      | TurnoutSimulation
      | SensorSimulation
      | HubTarget
    >,
    headers?: Record<string, string>,
  ) {
    if (
      !data ||
      busy ||
      failed ||
      (revision !== "current" && data.revision !== revision)
    )
      return;
    ++seq.current;
    wait(true);
    report("");
    try {
      const next = await request<Detection>(
        path,
        { revision: data.revision, version: data.version, ...fields },
        headers ? "POST" : "PUT",
        headers,
      );
      set((old) => latestDetection(old, next));
      return next;
    } catch (e) {
      report((e as Error).message);
      await read();
    } finally {
      wait(false);
    }
  }
  const stale = !!data && revision !== "current" && data.revision !== revision;
  const snapshot = revision === undefined || failed || stale ? undefined : data;
  const blocks = snapshot?.blocks ?? [];
  const readings = new Map(blocks.map((b) => [b.name, b.state]));
  return {
    blocks,
    signals: new Map(Object.entries(snapshot?.signals ?? {})),
    hubs: snapshot?.hubs,
    hubAction: (fields: Record<string, string | number | HubTarget>) =>
      write("layout/hub", fields),
    binding: (target: HubTarget) => {
      for (const hub of snapshot?.hubs ?? []) {
        const channel = hub.channels.find(
          ({ target: t, review }) =>
            review !== "removed" &&
            ("turnout" in t
              ? "turnout" in target && t.turnout === target.turnout
              : "block" in target &&
                t.block === target.block &&
                t.section === target.section),
        );
        if (channel)
          return {
            label:
              hub.name +
              " · CH " +
              channel.number +
              " · " +
              (channel.review ? "Review wiring" : hub.status),
            external: hub.status === "external",
            offline:
              !!channel.review ||
              (hub.status !== "online" &&
                hub.status !== "silent" &&
                hub.status !== "external"),
          };
      }
    },
    readings,
    trains: snapshot?.trains ?? [],
    place: (
      id: string,
      headers: Record<string, string>,
      route: string,
      length: number,
      speed: number,
    ) =>
      write(
        "throttle/place?id=" + encodeURIComponent(id),
        { route, length, speed, action: "start" },
        headers,
      ),
    run: (
      route: string,
      action: "start" | "pause" | "resume" | "remove",
      length = 0,
      speed = 0,
      consist?: import("./layoutModel").Consist,
      approachSpeed = 0,
    ) =>
      write("layout/train", {
        approachSpeed,
        route,
        action,
        length,
        speed,
        rfidConsist: consist?.id ?? "",
        rfidRevision: consist?.revision ?? 0,
      }),
    positions: snapshot?.positions,
    feedback: snapshot?.feedback,
    configure: (name: string, simulation: TurnoutSimulation) =>
      write("layout/turnout", { name, simulation }),
    interlocking: snapshot?.interlocking,
    lockedTurnouts: new Map(Object.entries(snapshot?.lockedTurnouts ?? {})),
    configureSensor: (
      block: string,
      section: string,
      simulation: SensorSimulation,
    ) => write("layout/detection", { block, section, simulation }),
    simulate: (block: string, section: string, state: Indication) =>
      write("layout/detection", { block, section, state }),
    routes: snapshot?.routes,
    setLock: (name: string, release: boolean) =>
      write("layout/route", { name, release }),
    throwSwitch: (name: string, position: Turnout["position"]) =>
      write("layout/turnout", { name, position }),
    busy,
    error,
    read,
    warning: failed
      ? "Simulation refresh failed. Live state unavailable."
      : stale
        ? "Plan changed. Reload for current readings."
        : "",
  };
}

type Props = {
  monitor: ReturnType<typeof useDetection>;
  drawing: Drawing;
  revision?: number;
  selection: number[];
  select: (indices: number[]) => void;
  change: (segments: Segment[]) => void;
};
export function BlockPanel({
  monitor,
  drawing,
  revision,
  selection,
  select,
  change,
}: Props) {
  const { segments } = drawing;
  const activeRoutes = new Set(monitor.trains.map((t) => t.route));
  const controlled = new Set(
    drawing.routes
      ?.filter((r) => activeRoutes.has(r.name))
      .flatMap((r) => r.entries.map((p) => segments[Math.floor(p / 2)].block)),
  );
  const [name, rename] = useState("");
  const [section, detect] = useState("");
  const [message, report] = useState("");

  const blocks = Array.from(
    new Set(segments.map((s) => s.block).filter((s): s is string => !!s)),
  );
  const detectors = Array.from(
    new Set(
      segments
        .filter((s) => s.block === name)
        .map((s) => s.section)
        .filter((s): s is string => !!s),
    ),
  );
  const selected = new Set(selection);
  function assign(remove = false) {
    const block = remove ? "" : name.trim(),
      area = remove ? "" : section.trim();
    if (!remove && !block) {
      report("Enter a block name.");
      return;
    }
    if (
      blocks.some(
        (b) => b !== block && b.toLowerCase() === block.toLowerCase(),
      ) ||
      detectors.some(
        (s) => s !== area && s.toLowerCase() === area.toLowerCase(),
      )
    ) {
      report("Match the capitalization of the saved names.");
      return;
    }
    change(assignSection(segments, selected, block, area));
    select([]);
    report("");
  }
  function highlight(block: string, area?: string) {
    rename(block);
    detect(area ?? "");
    select(
      segments.flatMap((s, i) =>
        s.block === block && (area === undefined || s.section === area)
          ? [i]
          : [],
      ),
    );
  }
  return (
    <>
      <h2>Track blocks</h2>
      <p>
        Select track on the plan. Each segment belongs to one block and can have
        one detection section. Assigning replaces its current labels.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong>{selection.length} selected</strong>
        <Button disabled={!selection.length} onClick={() => select([])}>
          Deselect
        </Button>
      </div>
      <label>
        Block name
        <input
          list="blockNames"
          maxLength={48}
          value={name}
          placeholder="Main line"
          onChange={(e) => {
            rename(e.target.value);
            detect("");
          }}
        />
      </label>
      <datalist id="blockNames">
        {blocks.map((b) => (
          <option value={b} key={b} />
        ))}
      </datalist>
      <label>
        Detection section
        <input
          list="detectorNames"
          maxLength={48}
          value={section}
          placeholder="Optional"
          onChange={(e) => detect(e.target.value)}
        />
      </label>
      <datalist id="detectorNames">
        {detectors.map((s) => (
          <option value={s} key={s} />
        ))}
      </datalist>
      {message && <div role="alert">{message}</div>}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!selection.length || !name.trim()}
          onClick={() => assign()}
        >
          Assign
        </Button>
        <Button disabled={!selection.length} onClick={() => assign(true)}>
          Unassign
        </Button>
      </div>
      <h2>Simulated detection</h2>
      {monitor.trains.map((t) => (
        <p key={t.route}>
          {t.cab ? "Cab train" : "Test train"} on {t.route} controls its block
          readings.
        </p>
      ))}
      <p>
        {revision === undefined
          ? "Save the plan to simulate readings."
          : "Select a name to highlight its track. Saving the plan resets all readings."}
      </p>
      {monitor.warning && revision !== undefined && (
        <>
          <div role="alert">{monitor.warning}</div>
          <Button onClick={monitor.read}>Refresh readings</Button>
        </>
      )}
      {monitor.error && <div role="alert">{monitor.error}</div>}
      {blocks.map((block) => {
        const saved = monitor.blocks.find((b) => b.name === block);
        const members = segments.filter((s) => s.block === block);
        const uncovered = members.filter((s) => !s.section).length;
        const areas = Array.from(
          new Set(members.flatMap((s) => (s.section ? [s.section] : []))),
        );
        const state = saved?.state ?? "unknown";
        return (
          <div className="blockCard" key={block}>
            <button type="button" onClick={() => highlight(block)}>
              {block}
            </button>
            <span className="blockState" style={{ borderColor: colors[state] }}>
              {states[state]}
            </span>
            <small>
              {members.length} segments · {uncovered} without coverage
            </small>
            {areas.map((area) => (
              <SectionReading
                key={area}
                monitor={monitor}
                block={block}
                area={area}
                controlled={controlled.has(block)}
                highlight={() => highlight(block, area)}
              />
            ))}
          </div>
        );
      })}
    </>
  );
}

const sensorMessages = {
  waiting: "Awaiting input",
  pending: "Report pending",
  reported: "Reported",
  stale: "Reading expired",
  dropped: "Report dropped",
  stuck: "Stuck occupied",
};

export function SectionReading({
  monitor,
  block,
  area,
  controlled,
  highlight,
  viewOnly = false,
}: {
  monitor: ReturnType<typeof useDetection>;
  block: string;
  area: string;
  controlled: boolean;
  highlight?: () => void;
  viewOnly?: boolean;
}) {
  const saved = monitor.blocks.find((b) => b.name === block);
  const report = saved?.sensors?.[area];
  const { delayMs = 0, expireMs = 0, fault = "none" } = report ?? {};
  const reported = saved?.sections[area] ?? "unknown";
  const id = block + " / " + area;
  const binding = monitor.binding({ block, section: area });
  const disabled =
    !saved || monitor.busy || viewOnly || binding?.offline || binding?.external;
  function configure(changes: Partial<SensorSimulation>) {
    void monitor.configureSensor(block, area, {
      delayMs,
      expireMs,
      fault,
      ...changes,
    });
  }
  function timing(
    label: string,
    key: "delayMs" | "expireMs",
    value: number,
    values: number[],
  ) {
    return (
      <label>
        {label}
        <select
          aria-label={id + " " + label}
          value={value}
          disabled={fault === "stuck"}
          onChange={(e) => configure({ [key]: Number(e.target.value) })}
        >
          <option value={0}>{key === "delayMs" ? "Instant" : "Never"}</option>
          {Array.from(new Set([...values, value]))
            .filter(Boolean)
            .sort((a, b) => a - b)
            .map((ms) => (
              <option key={ms} value={ms}>
                {ms / 1000} s
              </option>
            ))}
        </select>
      </label>
    );
  }
  return (
    <div className="sectionReading">
      {highlight ? (
        <button type="button" onClick={highlight}>
          {area}
        </button>
      ) : (
        <strong>{area}</strong>
      )}
      {viewOnly ? (
        <span>{states[reported]}</span>
      ) : (
        <select
          aria-label={id + " simulated reading"}
          disabled={disabled || controlled || fault === "stuck"}
          value={report?.status === "pending" ? report.input : reported}
          onChange={(e) =>
            void monitor.simulate(block, area, e.target.value as Indication)
          }
        >
          {Object.entries(states).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      )}
      {binding && <small>{binding.label}</small>}
      {report && (
        <small
          role="status"
          className="sensorStatus"
          data-status={report.status}
        >
          {sensorMessages[report.status]} · Input {report.input} · Indication{" "}
          {reported}
        </small>
      )}
      {!viewOnly && !binding?.external && (
        <details className="sensorOptions">
          <summary>
            Sensor{fault === "intermittent" ? " · intermittent" : ""}
            {delayMs && fault !== "stuck"
              ? " · " + delayMs / 1000 + " s delay"
              : ""}
            {expireMs && fault !== "stuck"
              ? " · expires after " + expireMs / 1000 + " s"
              : ""}
          </summary>
          <fieldset disabled={disabled}>
            <label>
              Fault
              <select
                aria-label={id + " sensor fault"}
                value={fault}
                onChange={(e) =>
                  configure({
                    fault: e.target.value as SensorSimulation["fault"],
                  })
                }
              >
                <option value="none">None</option>
                <option value="intermittent">Drop every second report</option>
                <option value="stuck">Stuck occupied</option>
              </select>
            </label>
            {timing(
              "Report delay",
              "delayMs",
              delayMs,
              [500, 1000, 2000, 5000, 10000, 30000],
            )}
            {timing(
              "Expire after",
              "expireMs",
              expireMs,
              [2000, 5000, 10000, 30000, 60000, 300000],
            )}
            <small>
              Changing settings resets the indication. Expiry includes delay.
            </small>
            {expireMs > 0 && delayMs >= expireMs && fault !== "stuck" && (
              <small>Reports will expire before delivery.</small>
            )}
            {controlled ? (
              <small>Train controls the input.</small>
            ) : (
              report &&
              fault !== "stuck" &&
              report.input !== "unknown" &&
              report.status !== "pending" && (
                <button
                  type="button"
                  onClick={() =>
                    void monitor.simulate(block, area, report.input)
                  }
                >
                  Resend {report.input}
                </button>
              )
            )}
          </fieldset>
        </details>
      )}
    </div>
  );
}
