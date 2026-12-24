// SPDX-License-Identifier: AGPL-3.0-only
import { useState, useEffect } from "react";
import { Button } from "./ui";
import type { Equipment } from "./main";
import type { Consist } from "./layoutModel";
import { request } from "./request";
import {
  linear,
  straight,
  project,
  groupLimit,
  type MatchUnit,
  type Curve,
} from "./speedCurve";
import "./speedMatching.css";

const colors = ["#a0440a", "#006f69", "#5255ad", "#9f3169"];
const pct = (n: number) => n / 10 + "%";
const label = (e: Equipment) =>
  [e.reportingMark, e.roadNumber].filter(Boolean).join(" ");

export function SpeedMatching({
  equipment,
  consists,
}: {
  equipment: Equipment[];
  consists: Consist[];
}) {
  const [units, setUnits] = useState<MatchUnit[]>();
  const [id, choose] = useState("");
  const [group, setGroup] = useState("");
  const [draft, edit] = useState<{ id: string; value: Curve }>();
  const [busy, saving] = useState(false);
  const [error, fail] = useState("");
  const [notice, say] = useState("");
  const [version, reload] = useState(0);
  const [reverse, setReverse] = useState(false);
  const [point, setPoint] = useState(250);
  useEffect(() => {
    let live = true;
    request<MatchUnit[]>("speed-calibration", undefined, "GET")
      .then((data) => {
        if (live) setUnits(data);
      })
      .catch(() => {
        if (live) fail("Could not load locomotive settings.");
      });
    return () => {
      live = false;
    };
  }, [version]);
  const available = equipment.filter(
    (e) => !e.outOfService && units?.some((u) => u.id === e.id),
  );
  const options = consists
    .map((c) => ({
      ...c,
      powered: c.members.filter((m) => equipment.some((e) => e.id === m)),
    }))
    .filter(
      (c) =>
        c.powered.length >= 2 &&
        c.powered.length <= 4 &&
        c.powered.every((m) => available.some((e) => e.id === m)),
    );
  const consist = options.find((c) => c.id === group);
  const locos = consist
    ? consist.powered.map((m) => available.find((e) => e.id === m)!)
    : available;
  const engine = locos.find((e) => e.id === id) ?? locos[0];
  const unit = units?.find((u) => u.id === engine?.id);
  const reset = () => {
    edit(undefined);
    fail("");
    say("");
  };
  const refresh = (
    <Button
      disabled={busy}
      onClick={() => {
        reset();
        choose("");
        setGroup("");
        setUnits(undefined);
        reload(version + 1);
      }}
    >
      Reload saved values
    </Button>
  );
  if (!unit || !units)
    return (
      <section>
        <p>
          {error ||
            (!units
              ? "Loading calibration…"
              : "Add an in-service locomotive in Roster to begin.")}
        </p>
        {refresh}
      </section>
    );
  if (draft && draft.id !== engine.id) {
    return (
      <section>
        <p role="alert">
          The selected locomotive is no longer available. Reload before editing
          another unit.
        </p>
        {refresh}
      </section>
    );
  }
  const c = draft?.value ?? unit.calibration;
  const update = (next: Curve) => {
    edit({ id: engine.id, value: next });
    fail("");
    say("");
  };
  const valid =
    c.curve.every(
      (n, i) =>
        Number.isInteger(n) &&
        n >= 1 &&
        n <= 100 &&
        (!i || n >= c.curve[i - 1]),
    ) &&
    Number.isInteger(c.minimum) &&
    c.minimum >= 0 &&
    c.minimum <= 25 &&
    [c.forward, c.reverse].every(
      (n) => Number.isInteger(n) && Math.abs(n) <= 20,
    );
  const rows = (consist ? locos : [engine]).map((e, i) => {
    const saved = units.find((u) => u.id === e.id)!;
    const mount = consist?.drive?.[e.id] ?? straight;
    const preview =
      e.id === engine.id && valid ? { ...saved, calibration: c } : saved;
    return {
      e,
      mount,
      color: colors[i],
      limit: groupLimit(saved, mount),
      speed: (x: number) => project(preview, mount, reverse ? -x : x),
    };
  });
  const limit = Math.min(...rows.map((r) => r.limit));
  const selected = Math.min(point, limit);
  const speeds = rows.map((r) => Math.abs(r.speed(selected)));
  const x = (v: number) => 40 + v * 0.42,
    y = (v: number) => 216 - Math.abs(v) * 0.2;
  async function save(current: MatchUnit) {
    saving(true);
    fail("");
    say("");
    try {
      const revision = await request<number>(
        "speed-calibration/" + current.id,
        { revision: current.revision, calibration: c },
        "PUT",
      );
      setUnits((old) =>
        old?.map((u) =>
          u.id === current.id ? { ...u, revision, calibration: c } : u,
        ),
      );
      edit(undefined);
      say("Saved. Release the synced handheld or download a fresh fleet.");
    } catch (e) {
      fail(e instanceof Error ? e.message : "Could not save calibration.");
    } finally {
      saving(false);
    }
  }
  function field(
    title: string,
    n: number,
    min: number,
    max: number,
    change: (v: number) => void,
  ) {
    return (
      <label key={title}>
        {title}
        <input
          type="number"
          min={min}
          max={max}
          value={Number.isNaN(n) ? "" : n}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
      </label>
    );
  }
  return (
    <section className="matching">
      <h2>Speed matching</h2>
      <p>
        Preview simulated steady speeds. Layout cabs round to whole percentages.
        No commands are sent.
      </p>
      <div className="matchPick">
        <label>
          Compare
          <select
            disabled={busy || !!draft}
            value={consist?.id ?? ""}
            onChange={(e) => {
              setGroup(e.target.value);
              choose("");
              reset();
            }}
          >
            <option value="">Single locomotive</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Edit locomotive
          <select
            disabled={busy || !!draft}
            value={engine.id}
            onChange={(e) => {
              choose(e.target.value);
              reset();
            }}
          >
            {locos.map((e) => (
              <option key={e.id} value={e.id}>
                {label(e)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="matchBody">
        <div>
          <div className="matchRow">
            <strong>Steady speed</strong>
            <div className="flex gap-1">
              {["Forward", "Reverse"].map((s, i) => (
                <Button
                  key={s}
                  aria-pressed={reverse === !!i}
                  variant={reverse === !!i ? "primary" : "secondary"}
                  onClick={() => setReverse(!!i)}
                >
                  {s}
                </Button>
              ))}
            </div>
          </div>
          <svg
            viewBox="0 0 480 248"
            role="img"
            aria-label="Simulated speed magnitude against throttle command"
          >
            {[0, 250, 500, 750, 1000].map((t) => (
              <g key={t} stroke="#d9dedf">
                <path d={`M40 ${y(t)}H460 M${x(t)} 16V216`} />
                <g stroke="none" fontSize="12" fill="#535b63">
                  <text x="34" y={y(t) + 4} textAnchor="end">
                    {pct(t)}
                  </text>
                  <text x={x(t)} y="236" textAnchor="middle">
                    {pct(t)}
                  </text>
                </g>
              </g>
            ))}
            <path d="M40 216L460 16" stroke="#879097" strokeDasharray="4 4" />
            {rows.map(({ e, speed, color }) => (
              <polyline
                key={e.id}
                fill="none"
                stroke={color}
                strokeWidth={e.id === engine.id ? 3 : 2}
                points={Array.from(
                  { length: limit + 1 },
                  (_, v) => x(v) + "," + y(speed(v)),
                ).join(" ")}
              />
            ))}
            <path
              d={`M${x(selected)} 16V216`}
              stroke="#303639"
              strokeDasharray="3 2"
            />
            {rows.map((r) => (
              <circle
                key={r.e.id}
                cx={x(selected)}
                cy={y(r.speed(selected))}
                r={4}
                fill={r.color}
              />
            ))}
          </svg>
          <label>
            Throttle · {pct(selected)}{" "}
            <span className="float-right">Limit {pct(limit)}</span>
            <input
              type="range"
              min={0}
              max={limit}
              value={selected}
              onChange={(e) => setPoint(+e.target.value)}
            />
          </label>
          {rows.map((r) => (
            <div className="matchRow matchUnit" key={r.e.id}>
              <strong style={{ color: r.color }}>{label(r.e)}</strong>
              <span>
                {r.mount.reversed ? "Reversed · " : ""}
                {consist ? "Trim " + r.mount.trim + "%" : ""}
              </span>
              <strong>{pct(r.speed(selected))}</strong>
            </div>
          ))}
          {consist && (
            <p>
              Speed spread · {pct(Math.max(...speeds) - Math.min(...speeds))} of
              full scale
            </p>
          )}
        </div>
        <div>
          <fieldset disabled={busy}>
            <legend>Output at each demand (%)</legend>
            <div className="matchFields">
              {c.curve.map((v, i) =>
                field((i + 1) * 25 + "%", v, 1, 100, (n) =>
                  update({
                    ...c,
                    curve: c.curve.map((a, j) => (j === i ? n : a)),
                  }),
                ),
              )}
            </div>
            {field("Minimum starting speed (%)", c.minimum, 0, 25, (minimum) =>
              update({ ...c, minimum }),
            )}
            <div className="matchFields">
              {field("Forward trim (%)", c.forward, -20, 20, (forward) =>
                update({ ...c, forward }),
              )}
              {field("Reverse trim (%)", c.reverse, -20, 20, (reverse) =>
                update({ ...c, reverse }),
              )}
            </div>
          </fieldset>
          <p>
            Use increasing or equal outputs. Starting speed applies only above
            zero. Direction trim is relative to the locomotive. Its{" "}
            {unit.maximum}% maximum still applies.
          </p>
          {!valid && (
            <p role="alert">
              Use whole numbers within range and a nondecreasing curve. Preview
              shows saved settings.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              disabled={!valid || busy || !draft}
              onClick={() => save(unit)}
            >
              Save calibration
            </Button>
            <Button disabled={busy} onClick={() => update(linear)}>
              Reset to linear
            </Button>
            {draft && (
              <Button disabled={busy} onClick={reset}>
                Discard
              </Button>
            )}
            {error && refresh}
          </div>
        </div>
      </div>
    </section>
  );
}
