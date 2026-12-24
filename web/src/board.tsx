import { LaunchTrain, RunningTrains } from "./testTrain";
import { useState, useRef, useLayoutEffect } from "react";
import { Maximize2, X, Scan, Minus, Plus } from "lucide-react";
import {
  colors,
  SectionReading,
  useDetection,
  type TurnoutSimulation,
} from "./blocks";
import { SignalList } from "./signals";
import { PlanScene } from "./planScene";
import { useNetworkRequest } from "./network";
import { routeSequence, type Plan } from "./geometry";
import { useChanges } from "./live";
import "./schematic.css";

import { Button } from "./ui";

import { label, type Layout } from "./layoutModel";
import type { Equipment } from "./main";
type BoardProps = { layout: Layout; equipment: Equipment[] };

export function BoardButton(props: BoardProps) {
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          modal.current?.showModal();
          setOpen(true);
        }}
      >
        <Maximize2 size={16} />
        Full screen
      </Button>
      <dialog
        ref={modal}
        className="layoutBoard"
        aria-label="Full screen track layout"
        onClose={() => setOpen(false)}
      >
        {open && <Board {...props} close={() => modal.current?.close()} />}
      </dialog>
    </>
  );
}

function Board({
  layout,
  equipment,
  close,
}: BoardProps & { close: () => void }) {
  const { locations, positions } = layout;
  const [id, setId] = useState("");

  const located = positions.filter(
    (p) => p.locationId && (!id || p.locationId === id),
  );
  const roster = new Map(equipment.map((item) => [item.id, item]));
  const byId = new Map(locations.map((l) => [l.id, l.name]));
  return (
    <div className="boardBody">
      <div className="boardHeader">
        <h2>Track layout</h2>
        <Button onClick={close}>
          <X size={16} />
          Close
        </Button>
      </div>
      <BoardMap layout={layout} equipment={equipment} id={id} select={setId} />
      <div className="boardDetails">
        <label>
          Recorded equipment
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          Saved manual records only. Verify actual occupancy on the railroad.
        </p>
        {located.length === 0 && <p>No equipment recorded here.</p>}
        {located.map((p) => {
          const item = roster.get(p.equipmentId);
          return (
            <div className="boardRow" key={p.equipmentId}>
              <strong>{item ? label(item) : "Unlisted equipment"}</strong>
              <div>{byId.get(p.locationId)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function usePhysicalPlan() {
  const request = useNetworkRequest();
  const [plan, setPlan] = useState<Plan>();
  const [failed, fail] = useState(false);
  const seq = useRef(0);
  function read() {
    const ticket = ++seq.current;
    request<Plan>("layout/plan")
      .then((next) => {
        if (ticket === seq.current) {
          setPlan(next);
          fail(false);
        }
      })
      .catch(() => {
        if (ticket === seq.current) fail(true);
      });
  }
  useChanges(["plan"], read);
  useLayoutEffect(() => {
    read();
  }, []);
  return { plan, failed };
}

export function BoardMap({
  layout,
  equipment,
  id,
  select,
  pins,
  dispatch,
}: BoardProps & {
  dispatch?: "view" | "operate";
  id: string;
  select: (id: string) => void;
  pins?: Record<string, string>;
}) {
  const { plan, failed } = usePhysicalPlan();
  const area = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const pin = Array.from(
      el.querySelectorAll<SVGGElement>("[data-location]"),
    ).find((n) => n.dataset.location === id);
    if (pin) {
      const a = el.getBoundingClientRect(),
        b = pin.getBoundingClientRect();
      el.scrollBy(
        b.left + b.width / 2 - a.left - a.width / 2,
        b.top + b.height / 2 - a.top - a.height / 2,
      );
    }
  }, [id, zoom, plan]);
  const d = plan?.drawing;
  const [filter, choose] = useState("");
  const names = Array.from(
    new Set(d?.segments.flatMap((s) => (s.block ? [s.block] : [])) ?? []),
  );
  const monitor = useDetection(
    !failed && (names.length || d?.turnouts?.length)
      ? plan?.revision
      : undefined,
  );
  function cabName(cab: string) {
    const loco = equipment.find((e) => e.id === cab);
    return loco
      ? label(loco)
      : (layout.consists.find((c) => "consist:" + c.id === cab)?.name ?? "Cab");
  }
  const [routeName, setRoute] = useState("");
  const route = dispatch
    ? d?.routes?.find((r) => r.name === routeName)
    : undefined;
  const settings = route && monitor.routes?.[route.name];
  const status = route && monitor.interlocking?.[route.name];
  const locks = Object.entries(monitor.interlocking ?? {})
    .filter(([, s]) => s.locked)
    .map(([name]) => name);
  const progress = status?.progress;
  const sequence =
    route?.releaseMode && d ? routeSequence(route, d.segments) : [];
  const aligned =
    !!settings &&
    Object.entries(settings).every(
      ([key, value]) => monitor.positions?.[key] === value,
    );
  const [picked, pick] = useState("");
  function focusRoute(next: string) {
    setRoute(next);
    const first = Object.keys(monitor.routes?.[next] ?? {})[0];
    if (first) pick(first);
  }
  const turnout =
    d?.turnouts?.find((t) => t.name === picked) ?? d?.turnouts?.[0];
  const name = turnout?.name ?? "";
  const position = monitor.positions?.[name];
  const owner = monitor.lockedTurnouts.get(name);
  const feedback = monitor.feedback?.[name];
  const binding = monitor.binding({ turnout: name });
  const inUse = monitor.trains.some((t) => t.route === owner);
  const active = names.includes(filter) || filter === " " ? filter : "";
  const selectedBlock = monitor.blocks.find((b) => b.name === active);
  const controlled = monitor.trains.some((train) =>
    d?.routes
      ?.find((r) => r.name === train.route)
      ?.entries.some(
        (port) => d.segments[Math.floor(port / 2)].block === active,
      ),
  );

  return (
    <>
      {dispatch && !!d?.routes?.length && (
        <div className="switchBar">
          <label>
            Route
            <select
              aria-label="Simulated route"
              value={route?.name ?? ""}
              onChange={(e) => focusRoute(e.target.value)}
            >
              <option value="">Choose a route</option>
              {d.routes.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name}
                  {monitor.interlocking?.[r.name]?.locked ? " · Locked" : ""}
                </option>
              ))}
            </select>
          </label>
          {!route && locks.length > 0 && (
            <strong className="routeSettings">
              Locked · {locks.join(", ")}
            </strong>
          )}
          {route && (
            <>
              <strong role="status">
                {!status
                  ? "Unavailable"
                  : status.locked
                    ? aligned
                      ? "Locked"
                      : "Reserved · alignment unconfirmed"
                    : status.reason
                      ? "Blocked"
                      : aligned
                        ? "Aligned"
                        : "Preview"}
              </strong>
              {dispatch === "operate" && (
                <Button
                  disabled={
                    monitor.busy ||
                    !status ||
                    (status.locked ? !status.canRelease : !!status.reason)
                  }
                  onClick={() =>
                    status && void monitor.setLock(route.name, status.locked)
                  }
                >
                  {status?.locked ? "Release route" : "Align and lock"}
                </Button>
              )}
              {settings && (
                <div className="routeSettings">
                  {Object.entries(settings)
                    .map(([key, value]) => key + " · " + value)
                    .join(" / ")}{" "}
                  ·{" "}
                  {route.allowUnassigned
                    ? "Unassigned track allowed"
                    : "Full coverage required"}
                  {route.group && " · Group " + route.group}
                  {route.releaseMode && (
                    <div role="status">
                      {progress?.released ? (
                        "Last lock released automatically."
                      ) : progress?.fault ? (
                        <strong>
                          {progress.fault} Release manually when clear.
                        </strong>
                      ) : (
                        <>
                          Automatic release ·{" "}
                          {route.releaseMode === "overlap"
                            ? "Overlap required"
                            : "In order"}
                          {progress && (
                            <>
                              {" "}
                              · Entered {progress.entered}/{progress.total} ·
                              Cleared {progress.cleared}/{progress.total}
                            </>
                          )}
                          <div>{sequence.join(" → ")}</div>
                        </>
                      )}
                    </div>
                  )}
                  {status?.reason && (
                    <strong className="block" role="status">
                      {status.reason}
                    </strong>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {dispatch && d && (
        <LaunchTrain
          key={route?.name}
          consists={layout.consists}
          monitor={monitor}
          route={route}
          drawing={d}
          operate={dispatch === "operate"}
        />
      )}
      {dispatch && turnout && (
        <div className="switchBar">
          <label>
            Simulated turnout
            <select
              aria-label="Simulated turnout"
              value={name}
              onChange={(e) => pick(e.target.value)}
            >
              {d?.turnouts?.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </label>
          {dispatch === "operate" ? (
            <div role="group" aria-label="Set simulated position">
              {(["normal", "reverse"] as const).map((pos) => (
                <Button
                  key={pos}
                  aria-pressed={position === pos}
                  disabled={
                    monitor.busy ||
                    !!owner ||
                    !position ||
                    position === "unknown" ||
                    position === pos
                  }
                  onClick={() => void monitor.throwSwitch(name, pos)}
                >
                  {pos === "normal" ? "Normal" : "Reverse"}
                </Button>
              ))}
            </div>
          ) : null}
          <div
            className="pointReadout"
            role="status"
            data-warning={
              feedback?.moving ||
              feedback?.fault !== "none" ||
              (!!feedback?.requested && feedback.requested !== position)
            }
          >
            <span>
              Requested <b>{feedback?.requested ?? "—"}</b>
            </span>
            <span>
              Reported <b>{position ?? "Unavailable"}</b>
            </span>
            {feedback?.moving
              ? binding?.external
                ? feedback.acknowledged
                  ? "Acknowledged · awaiting points"
                  : "Awaiting acknowledgement"
                : "Moving…"
              : feedback?.fault === "offline"
                ? "Sensor offline"
                : feedback?.fault === "stuck"
                  ? "Stuck"
                  : feedback?.requested && feedback.requested !== position
                    ? "Retry required"
                    : ""}
          </div>
          {binding && <small>{binding.label}</small>}
          {feedback && dispatch === "operate" && !binding?.external && (
            <details className="pointControls">
              <summary>
                Simulate ·{" "}
                {feedback.delayMs ? feedback.delayMs / 1000 + " s" : "Instant"}
              </summary>
              <fieldset
                disabled={
                  monitor.busy || feedback.moving || inUse || binding?.offline
                }
              >
                <label>
                  Throw delay
                  <select
                    value={feedback.delayMs}
                    onChange={(e) =>
                      void monitor.configure(name, {
                        delayMs: Number(e.target.value),
                        fault: feedback.fault,
                      })
                    }
                  >
                    {Array.from(
                      new Set([
                        0,
                        500,
                        1000,
                        2000,
                        5000,
                        10000,
                        30000,
                        feedback.delayMs,
                      ]),
                    )
                      .sort((a, b) => a - b)
                      .map((ms) => (
                        <option key={ms} value={ms}>
                          {ms ? ms / 1000 + " s" : "Instant"}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Turnout fault
                  <select
                    value={feedback.fault}
                    onChange={(e) =>
                      void monitor.configure(name, {
                        delayMs: feedback.delayMs,
                        fault: e.target.value as TurnoutSimulation["fault"],
                      })
                    }
                  >
                    <option value="none">None</option>
                    <option value="stuck">Stuck points</option>
                    <option value="offline">Sensor offline</option>
                  </select>
                </label>
              </fieldset>
              {inUse && (
                <small>Remove the train before changing feedback.</small>
              )}
              {owner &&
                position !== "unknown" &&
                feedback.requested !== position && (
                  <small>
                    Clear the fault, release the route and align it again.
                  </small>
                )}
            </details>
          )}
          {owner && (
            <strong className="routeSettings">Locked by {owner}</strong>
          )}
          {monitor.error && <span role="alert">{monitor.error}</span>}
        </div>
      )}
      <div className="boardMap">
        <div className="boardZoom">
          <Button
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => setZoom(Math.max(1, zoom / 1.5))}
          >
            <Minus size={15} />
          </Button>
          <Button aria-label="Reset zoom" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            aria-label="Zoom in"
            disabled={zoom >= 8}
            onClick={() => setZoom(Math.min(8, zoom * 1.5))}
          >
            <Plus size={15} />
          </Button>
          <Button onClick={() => setZoom(1)}>
            <Scan size={16} />
            Fit
          </Button>
          {names.length > 0 && (
            <select
              className="blockFilter"
              aria-label="Simulated block coverage"
              value={active}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">All blocks · simulated</option>
              <option value=" ">Hide blocks</option>
              {names.map((n) => (
                <option key={n} value={n}>
                  {n} · {monitor.readings.get(n) ?? "unknown"}
                </option>
              ))}
            </select>
          )}
        </div>
        {names.length > 0 && active !== " " && (
          <div className="blockLegend">
            Simulated
            {(["occupied", "clear", "unknown"] as const).map((state) => (
              <span key={state} style={{ borderColor: colors[state] }}>
                {
                  names.filter(
                    (name) =>
                      (!active || name === active) &&
                      (monitor.readings.get(name) ?? "unknown") === state,
                  ).length
                }{" "}
                {state}
              </span>
            ))}
          </div>
        )}
        {active === " " && !!d?.signals?.length && (
          <div className="blockLegend">Simulated signals</div>
        )}
        {monitor.warning && (names.length > 0 || !!turnout) && (
          <div role="alert">{monitor.warning}</div>
        )}
        {failed && <div role="alert">Unable to refresh the plan.</div>}
        {d && id && id !== "unknown" && !d.pins[id] && (
          <small>Location has no map pin.</small>
        )}
        <div
          className="boardScroll"
          ref={area}
          role="region"
          aria-label="Saved physical plan"
          tabIndex={0}
        >
          {plan &&
            d &&
            (d.segments.length || plan.image || Object.keys(d.pins).length ? (
              <svg
                style={{
                  width: zoom * 100 + "%",
                  height: zoom * 100 + "%",
                  flexShrink: 0,
                }}
                viewBox={[-1, -1, d.width + 2, d.height + 2].join(" ")}
              >
                <PlanScene
                  trains={monitor.trains}
                  livePositions={monitor.positions ?? null}
                  chooseTurnout={dispatch ? pick : undefined}
                  activeTurnout={dispatch ? name : undefined}
                  route={route}
                  aligned={aligned}
                  signalReadings={monitor.signals}
                  plan={plan}
                  blockLayer={
                    active === " "
                      ? undefined
                      : { name: active, readings: monitor.readings }
                  }
                  layout={layout}
                  location={id}
                  select={select}
                  pins={pins}
                />
              </svg>
            ) : (
              <div className="m-auto p-4">No physical plan drawn yet.</div>
            ))}
        </div>
      </div>
      {dispatch && !!d?.signals?.length && <SignalList signals={d.signals} readings={monitor.signals} />}
      {dispatch && selectedBlock && (
        <section className="blockCard deskSensors" key={active}>
          <strong>{active} sensors</strong>
          <span
            className="blockState"
            style={{ borderColor: colors[selectedBlock.state] }}
          >
            {selectedBlock.state}
          </span>
          {selectedBlock.uncovered > 0 && (
            <small>{selectedBlock.uncovered} segments without detection</small>
          )}
          {Object.keys(selectedBlock.sections).map((area) => (
            <SectionReading
              key={area}
              monitor={monitor}
              block={active}
              area={area}
              controlled={controlled}
              viewOnly={dispatch === "view"}
            />
          ))}
          {!turnout && monitor.error && (
            <small role="alert">{monitor.error}</small>
          )}
        </section>
      )}
      {dispatch && d && (
        <RunningTrains
          cabName={cabName}
          choose={focusRoute}
          monitor={monitor}
          route={route}
          drawing={d}
          operate={dispatch === "operate"}
        />
      )}
    </>
  );
}
