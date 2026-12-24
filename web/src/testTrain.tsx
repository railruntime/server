import { useMemo, useEffect, useRef, useState } from "react";
import { TrainFront, Pause, Play } from "lucide-react";
import {
  routePath,
  routeSequence,
  type NamedRoute,
  type Drawing,
} from "./geometry";
import type { useDetection } from "./blocks";
import { Button } from "./ui";

export type TrainState = {
  approachSpeed?: number;
  restriction?: string;
  cab?: string;
  reverse?: boolean;
  route: string;
  speed: number;
  length: number;
  distance: number;
  total: number;
  paused: boolean;
};

const colors = [
  "#ffb321",
  "#37d3e9",
  "#f496d6",
  "#b8d845",
  "#ff8255",
  "#bcabff",
];
export function trainColor(d: Drawing, route: string) {
  const index = d.routes?.findIndex((r) => r.name === route) ?? 0;
  return colors[Math.max(0, index) % colors.length];
}

type Controls = {
  cabName: (id: string) => string;
  choose: (name: string) => void;
  monitor: ReturnType<typeof useDetection>;
  route?: NamedRoute;
  drawing: Drawing;
  operate: boolean;
};
export function RunningTrains(props: Controls) {
  if (!props.monitor.trains.length) return null;
  return (
    <div
      className="runningTrains"
      role="region"
      aria-label="Trains on the layout"
    >
      {props.monitor.trains.map((train) => (
        <TrainRow key={train.route} {...props} train={train} />
      ))}
    </div>
  );
}
function TrainRow({
  train,
  monitor,
  drawing,
  operate,
  cabName,
  choose,
  route,
}: Controls & { train: TrainState }) {
  const percent = Math.min(
    100,
    Math.floor((100 * train.distance) / (train.total + train.length)),
  );
  return (
    <div
      className="switchBar testTrain"
      role="group"
      aria-label={"Train on " + train.route}
    >
      <button
        type="button"
        className="pickTrain"
        aria-pressed={route?.name === train.route}
        onClick={() => choose(train.route)}
      >
        <TrainFront size={18} fill={trainColor(drawing, train.route)} />
        {train.cab ? cabName(train.cab) : "Test train"} · {train.route}
      </button>
      <span>
        {train.paused
          ? train.cab
            ? "Stopped"
            : "Paused"
          : (train.reverse ? "Reverse " : "") +
            Number(train.speed.toFixed(2)) +
            " in/s"}{" "}
        · {train.length} in · {percent}%
      </span>
      {!!train.approachSpeed && (
        <span role="status" className="font-medium">
          {train.paused
            ? "Signal enforcement paused"
            : (train.restriction ?? "Signals enforced")}
        </span>
      )}
      {operate && (
        <>
          {!train.cab && (
            <Button
              disabled={monitor.busy}
              onClick={() =>
                monitor.run(train.route, train.paused ? "resume" : "pause")
              }
            >
              {train.paused ? <Play size={14} /> : <Pause size={14} />}
              {train.paused ? "Resume" : "Pause"}
            </Button>
          )}
          <Button
            variant="danger"
            disabled={monitor.busy || (!!train.cab && !train.paused)}
            onClick={() => {
              if (
                confirm(
                  "Remove the train on " +
                    train.route +
                    "? Its occupied sections will become unknown. Restore their readings in Blocks before releasing the route.",
                )
              )
                void monitor.run(train.route, "remove");
            }}
          >
            Remove train
          </Button>
        </>
      )}
    </div>
  );
}

export function LaunchTrain({
  consists,
  monitor,
  route,
  drawing,
  operate,
}: Omit<Controls, "cabName" | "choose"> & {
  consists: import("./layoutModel").Consist[];
}) {
  const [selection, select] = useState("");
  const version = (c: (typeof consists)[number]) => c.id + "/" + c.revision;
  const hasReaders = route?.entries.some(
    (port) =>
      Object.keys(drawing.segments[Math.floor(port / 2)]?.checkpoints ?? {})
        .length,
  );
  const consist = hasReaders
    ? consists.find((c) => version(c) === selection)
    : undefined;
  const stale = !!hasReaders && !!selection && !consist;
  const [length, setLength] = useState("12");
  const [speed, setSpeed] = useState("6");
  const [enforce, setEnforce] = useState(false);
  const [approach, setApproach] = useState("2");
  const invalidApproach = enforce && !(+approach >= 0.5 && +approach <= +speed);
  const status = route && monitor.interlocking?.[route.name];
  if (
    !operate ||
    !route ||
    !status?.locked ||
    monitor.trains.some((t) => t.route === route.name)
  )
    return null;
  const invalid = !routeSequence(route, drawing.segments).length;
  const partial =
    status.progress && (status.progress.entered > 0 || status.progress.fault);
  if (invalid || partial)
    return (
      <div className="switchBar">
        {invalid
          ? "Test trains need continuous section coverage with no repeated visits."
          : "Release and lock again before starting a test train."}
      </div>
    );
  return (
    <div className="switchBar testTrain">
      <label>
        Length (in)
        <input
          type="number"
          min="1"
          max="240"
          step="any"
          value={length}
          onChange={(e) => setLength(e.target.value)}
        />
      </label>
      <label>
        Speed (in/s)
        <input
          type="number"
          min="0.5"
          max="48"
          step="any"
          value={speed}
          onChange={(e) => setSpeed(e.target.value)}
        />
      </label>
      <label>
        Signals
        <select
          aria-label="Signal enforcement"
          value={enforce ? "enforce" : "advisory"}
          onChange={(e) => setEnforce(e.target.value === "enforce")}
        >
          <option value="advisory">Advisory</option>
          <option value="enforce">Enforce</option>
        </select>
      </label>
      {enforce && (
        <>
          <label>
            Approach (in/s)
            <input
              type="number"
              min="0.5"
              max={speed}
              step="any"
              value={approach}
              onChange={(e) => setApproach(e.target.value)}
            />
          </label>
          <small className="basis-full">
            {invalidApproach
              ? "Use 0.5 in/s up to the train speed."
              : "Stops before blocked track. Resumes automatically on clearance unless paused."}
          </small>
        </>
      )}
      {hasReaders && (
        <label>
          RFID consist
          <select value={selection} onChange={(e) => select(e.target.value)}>
            <option value="">No tags</option>
            {stale && (
              <option value={selection} disabled>
                Consist changed · select again
              </option>
            )}
            {consists.map((c) => (
              <option key={c.id} value={version(c)}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button
        disabled={
          invalidApproach ||
          stale ||
          monitor.busy ||
          !!status.reason ||
          !(+length >= 1 && +length <= 240 && +speed >= 0.5 && +speed <= 48)
        }
        onClick={() =>
          monitor.run(
            route.name,
            "start",
            +length,
            +speed,
            consist,
            enforce ? +approach : 0,
          )
        }
      >
        <TrainFront size={16} />
        Run test train
      </Button>
    </div>
  );
}

export function TrainLayer({
  train,
  drawing,
  unit,
}: {
  train: TrainState;
  drawing: Drawing;
  unit: number;
}) {
  const route = drawing.routes?.find((r) => r.name === train.route);
  const path = useMemo(
    () => (route ? routePath(route, drawing.segments) : ""),
    [route, drawing.segments],
  );
  const group = useRef<SVGGElement>(null);
  useEffect(() => {
    const el = group.current;
    if (!el) return;
    const start = performance.now();
    let frame = 0;
    const fixed =
      !!train.approachSpeed ||
      train.paused ||
      matchMedia("(prefers-reduced-motion: reduce)").matches;
    function paint(now: number) {
      // Extrapolate only to the next expected snapshot. Detector state stays authoritative.
      const elapsed = fixed
        ? 0
        : Math.max(0, Math.min((now - start) / 1000, 1.1));
      const distance = Math.min(
        train.total + train.length,
        Math.max(
          0,
          train.distance + elapsed * train.speed * (train.reverse ? -1 : 1),
        ),
      );
      el!.setAttribute("stroke-dashoffset", String(train.length - distance));
      if (!fixed && elapsed < 1.1 && distance < train.total + train.length)
        frame = requestAnimationFrame(paint);
    }
    paint(start);
    return () => cancelAnimationFrame(frame);
  }, [train, path]);
  if (!path) return null;
  // Each dash is a car body. The gap after the head keeps the pattern
  // from wrapping back onto the route when the train leaves the table.
  const cars = Math.max(1, Math.min(24, Math.round(train.length / 8)));
  const pitch = train.length / cars;
  const gap = Math.min(unit * 4, pitch * 0.15);
  const bodies = Array.from({ length: cars }, (_, i) => [
    pitch - gap,
    i === cars - 1 ? train.total + train.length + 1 : gap,
  ])
    .flat()
    .join(" ");

  return (
    <g
      ref={group}
      role="img"
      aria-label={
        (train.cab ? "Cab train on " : "Test train on ") + train.route
      }
      pointerEvents="none"
      fill="none"
      strokeLinejoin="round"
      strokeLinecap="round"
      strokeDasharray={train.length + " " + (train.total + train.length + 1)}
      strokeDashoffset={train.length - train.distance}
    >
      <path
        d={path}
        pathLength={train.total}
        stroke="#fff"
        strokeWidth={unit * 19}
      />
      <path
        d={path}
        pathLength={train.total}
        stroke="#182e3f"
        strokeWidth={unit * 16}
      />
      <path
        d={path}
        pathLength={train.total}
        stroke={trainColor(drawing, train.route)}
        strokeLinecap="butt"
        strokeDasharray={bodies}
        strokeWidth={unit * 11}
      />
      <path
        d={path}
        pathLength={train.total}
        stroke="#fffae7"
        strokeLinecap="butt"
        strokeWidth={unit * 7}
        strokeDasharray={[
          0,
          train.length - pitch * 0.24,
          pitch * 0.15,
          train.total + train.length + 1,
        ].join(" ")}
      />
    </g>
  );
}
