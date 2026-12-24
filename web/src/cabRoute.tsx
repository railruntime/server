import { NetworkContext } from "./network";
import { useContext, useState } from "react";
import { usePhysicalPlan } from "./board";
import { useDetection } from "./blocks";
import { PlanScene } from "./planScene";
import { routeSequence } from "./geometry";
import type { Layout } from "./layoutModel";
import { Button } from "./ui";

export function useCabRoute(
  id: string,
  layout: Layout | undefined,
  headers: Record<string, string>,
  mine: boolean,
  ready: boolean,
) {
  const network = useContext(NetworkContext);
  return <CabRoute key={network} {...{ id, layout, headers, mine, ready }} />;
}
function CabRoute({
  id,
  layout,
  headers,
  mine,
  ready,
}: {
  id: string;
  layout: Layout | undefined;
  headers: Record<string, string>;
  mine: boolean;
  ready: boolean;
}) {
  const { plan, failed } = usePhysicalPlan();
  const d = plan?.drawing;
  const monitor = useDetection(
    !failed && d?.routes?.length ? plan?.revision : undefined,
  );
  const [choice, choose] = useState("");
  const [length, setLength] = useState("12");
  const [speed, setSpeed] = useState("12");
  const active = monitor.trains.find((t) => t.cab === id);
  const occupiedRoutes = new Set(monitor.trains.map((t) => t.route));
  if (!mine && !active) return null;
  if (failed || monitor.warning)
    return (
      <p role="alert">
        Route display unavailable. Check Dispatcher before driving.
      </p>
    );
  if (!layout || !plan || !d?.routes?.length) return null;
  const route =
    d.routes.find((r) => r.name === (active?.route ?? choice)) ??
    d.routes.find(
      (r) =>
        !occupiedRoutes.has(r.name) && monitor.interlocking?.[r.name]?.locked,
    ) ??
    d.routes.find(
      (r) =>
        !occupiedRoutes.has(r.name) && !monitor.interlocking?.[r.name]?.reason,
    ) ??
    d.routes[0];
  const status = monitor.interlocking?.[route.name];
  const busy = !ready || monitor.busy || !status;
  const blocked = occupiedRoutes.has(route.name)
    ? "Another train is already on this route."
    : !routeSequence(route, d.segments).length
      ? "Use a route with continuous detector coverage."
      : status?.reason ||
        (status?.locked && (status.progress?.entered || status.progress?.fault)
          ? "Release the route before another run."
          : "");
  return (
    <div className="cabRoute">
      {active ? (
        <div className="flex flex-wrap justify-between gap-1">
          <strong>
            {active.route} ·{" "}
            {active.paused ? "Stopped" : active.reverse ? "Backing" : "Forward"}
          </strong>
          <span>
            {active.distance.toFixed(1)} /{" "}
            {(active.total + active.length).toFixed(1)} in ·{" "}
            {active.speed.toFixed(1)} in/s
          </span>
        </div>
      ) : (
        <>
          <div className="cabPlacement">
            <label>
              Simulated route
              <select
                value={route.name}
                onChange={(e) => choose(e.target.value)}
              >
                {d.routes.map((r) => (
                  <option key={r.name} value={r.name}>
                    {r.name}
                    {occupiedRoutes.has(r.name)
                      ? " · In use"
                      : monitor.interlocking?.[r.name]?.locked
                        ? " · Locked"
                        : ""}
                  </option>
                ))}
              </select>
            </label>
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
              100% (in/s)
              <input
                type="number"
                min="0.5"
                max="48"
                step="any"
                value={speed}
                onChange={(e) => setSpeed(e.target.value)}
              />
            </label>
            {status?.locked ? (
              <Button
                disabled={
                  busy ||
                  !!blocked ||
                  !(
                    +length >= 1 &&
                    +length <= 240 &&
                    +speed >= 0.5 &&
                    +speed <= 48
                  )
                }
                onClick={() =>
                  monitor.place(id, headers, route.name, +length, +speed)
                }
              >
                Place on track
              </Button>
            ) : (
              <Button
                disabled={busy || !!blocked}
                onClick={() => {
                  choose(route.name);
                  void monitor.setLock(route.name, false);
                }}
              >
                Align and lock
              </Button>
            )}
            {status?.locked && !occupiedRoutes.has(route.name) && (
              <Button
                disabled={monitor.busy || !status.canRelease}
                onClick={() => monitor.setLock(route.name, true)}
              >
                Release route
              </Button>
            )}
          </div>
          <div>
            {blocked ||
              (!ready
                ? "Stop in Forward with emergency reset before placement."
                : "Simulated movement only. The cab stops at the route boundaries.")}
          </div>
        </>
      )}
      {monitor.error && <p role="alert">{monitor.error}</p>}
      {(active || status?.locked) && (
        <svg
          aria-label="Cab route map"
          viewBox={[-1, -1, d.width + 2, d.height + 2].join(" ")}
        >
          <PlanScene
            plan={plan}
            layout={layout}
            trains={monitor.trains}
            livePositions={monitor.positions ?? null}
            signalReadings={monitor.readings}
            blockLayer={{ readings: monitor.readings }}
            route={route}
            aligned={
              status?.locked &&
              Object.entries(monitor.routes?.[route.name] ?? {}).every(
                ([name, target]) => monitor.positions?.[name] === target,
              )
            }
          />
        </svg>
      )}
      {status?.progress?.fault && (
        <strong>
          {status.progress.fault} Manual release required when clear.
        </strong>
      )}
      {active && (
        <div>
          {route.releaseMode &&
            !status?.progress?.fault &&
            "Backing up disables automatic release. "}
          Signals are advisory.
        </div>
      )}
    </div>
  );
}
