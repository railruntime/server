import { useState } from "react";
import { junctions, type Drawing, type Turnout } from "./geometry";
import { Button } from "./ui";

export type Trace = {
  entries: number[];
  segments: number[];
  end: number;
  reason: "end" | "junction" | "blocked" | "loop";
  turnout?: string;
};
export const trackName = (port: number) =>
  "Track " + (Math.floor(port / 2) + 1) + " · " + (port % 2 ? "B" : "A");

type Props = {
  drawing: Drawing;
  focus: number;
  select: (i: number) => void;
  update: (items: Turnout[]) => void;
};
export function TurnoutPanel({ drawing, focus, select, update }: Props) {
  const joints = junctions(drawing);
  const current = joints[focus] ?? joints[0];
  const items = drawing.turnouts ?? [];
  return (
    <>
      <h2>Turnouts</h2>
      <p>
        Connect three track ends at one point. To add a siding to existing
        track, select it, split it and start the siding at the split.
      </p>
      {current ? (
        <>
          <label>
            Junction
            <select
              value={joints.indexOf(current)}
              onChange={(e) => select(Number(e.target.value))}
            >
              {joints.map(({ turnout, at }, i) => (
                <option key={i} value={i}>
                  {turnout?.name ?? "Junction " + (i + 1)} · {+at.x.toFixed(2)},{" "}
                  {+at.y.toFixed(2)}
                </option>
              ))}
            </select>
          </label>
          {current.group.length !== 3 ? (
            <p role="alert">
              This joint has {current.group.length} legs. Separate it into
              three-way joints to configure turnouts.
            </p>
          ) : (
            <Assignment
              key={JSON.stringify(current)}
              group={current.group}
              current={current.turnout}
              items={items}
              update={update}
            />
          )}
        </>
      ) : (
        <strong>No shared three-way endpoints yet.</strong>
      )}
      <p>
        These are starting positions for the plan and trace preview. Use
        Dispatcher to throw simulated turnouts. Saving resets all live
        positions.
      </p>
    </>
  );
}

function Assignment({
  group,
  current,
  items,
  update,
}: {
  group: number[];
  current?: Turnout;
  items: Turnout[];
  update: Props["update"];
}) {
  const [common, setCommon] = useState(current?.common ?? group[0]);
  const [through, setThrough] = useState(current?.through ?? group[1]);
  const [error, report] = useState("");
  const branch = group.find((p) => p !== common && p !== through)!;
  const others = items.filter((t) => t !== current);
  const [name, rename] = useState(current?.name ?? "");
  const [position, throwSwitch] = useState<Turnout["position"]>(
    current?.position ?? "normal",
  );
  function apply() {
    if (
      !name.trim() ||
      others.some((t) => t.name.toLowerCase() === name.trim().toLowerCase())
    ) {
      report("Choose a unique turnout name.");
      return;
    }
    report("");
    update([
      ...others,
      { id: current?.id, name: name.trim(), common, through, branch, position },
    ]);
  }
  return (
    <div className="planFields">
      <label>
        Turnout name
        <input
          value={name}
          maxLength={48}
          placeholder="West yard"
          onChange={(e) => rename(e.target.value)}
        />
      </label>
      <label>
        Common leg
        <select
          value={common}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (next === through) setThrough(common);
            setCommon(next);
          }}
        >
          {group.map((p) => (
            <option key={p} value={p}>
              {trackName(p)}
            </option>
          ))}
        </select>
      </label>
      <label>
        Through leg
        <select
          value={through}
          onChange={(e) => setThrough(Number(e.target.value))}
        >
          {group
            .filter((p) => p !== common)
            .map((p) => (
              <option key={p} value={p}>
                {trackName(p)}
              </option>
            ))}
        </select>
      </label>
      <div>Branch · {trackName(branch)}</div>
      <div className="flex gap-1">
        <Button
          aria-pressed={position === "normal"}
          onClick={() => throwSwitch("normal")}
        >
          Normal
        </Button>
        <Button
          aria-pressed={position === "reverse"}
          onClick={() => throwSwitch("reverse")}
        >
          Reverse
        </Button>
      </div>
      <div>
        {trackName(common)} ↔{" "}
        {trackName(position === "normal" ? through : branch)}
      </div>
      {error && <div role="alert">{error}</div>}
      <Button variant="primary" onClick={apply}>
        {current ? "Apply turnout" : "Add turnout"}
      </Button>
      {current && (
        <Button variant="danger" onClick={() => update(others)}>
          Remove turnout
        </Button>
      )}
    </div>
  );
}

export function TraceResult({ trace }: { trace: Trace }) {
  const reasons = {
    loop: "Closed loop",
    end: "End of track",
    junction: "Unconfigured junction",
    blocked: "Blocked by " + trace.turnout,
  };
  return (
    <div role="status" className="traceResult">
      <strong>{reasons[trace.reason]}</strong>
      <div>
        {trace.segments.length} segments · {trackName(trace.end)}
      </div>
      <div>
        Path{" "}
        {trace.segments
          .slice(0, 16)
          .map((i) => i + 1)
          .join(" → ")}
        {trace.segments.length > 16 ? " …" : ""}
      </div>
    </div>
  );
}
