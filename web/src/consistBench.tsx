// SPDX-License-Identifier: AGPL-3.0-only
import { useState, useRef, useEffect } from "react";
import { OctagonAlert } from "lucide-react";
import type { Cab } from "./decoderCab";
import type { Equipment } from "./main";
import { label, type Consist } from "./layoutModel";
import { ReadinessLabel, type FleetStatus } from "./fleetFrame";
import { consistReadiness, states } from "./readiness";
import { groupLimit, straight } from "./speedCurve";
import { request } from "./request";
import { Button } from "./ui";

export function powered(train: Consist, equipment: Equipment[]) {
  const units = new Map(
    equipment.filter((e) => e.kind === "Locomotive").map((e) => [e.id, e]),
  );
  return train.members.flatMap((id) => units.get(id) ?? []);
}
export function GroupStatus({
  units,
  fleet,
}: {
  units: Equipment[];
  fleet: FleetStatus;
}) {
  const result = consistReadiness(
    units.map((u) => u.id),
    fleet.assessment,
  );
  return (
    <p className="my-2 text-sm">
      <strong>
        Decoder group ·{" "}
        {result.supported ? states[result.status] : "Requires 2–4 locomotives"}
      </strong>{" "}
      · {result.ready} of {units.length} bench ready
    </p>
  );
}

const pct = (v?: number) => (v === undefined ? "Unknown" : v / 10 + "%");
export function ConsistBench({
  train,
  units,
  cabs,
  headers,
  fleet,
}: {
  train: Consist;
  units: Equipment[];
  cabs: Cab[];
  headers: Record<string, string>;
  fleet: FleetStatus;
}) {
  const rows = units.map((e) => ({
    e,
    mount: train.drive?.[e.id] ?? straight,
    cab: cabs.find((c) => c.equipmentId === e.id),
  }));
  const active = rows.some(({ cab }) => cab?.groupId === train.id);
  const mine =
    active &&
    rows.every(
      ({ cab }) =>
        cab?.groupId === train.id &&
        cab.groupMine &&
        cab.control?.state === "accepted" &&
        !cab.control.recovery,
    );
  const [target, setTarget] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState("");
  const sequence = useRef(0);
  const wasActive = useRef(false);
  const cap = Math.min(
    ...rows.map(({ cab, mount }) =>
      cab ? groupLimit(cab.performance, mount) : 0,
    ),
  );
  const commanded = rows[0]?.cab?.groupTarget ?? 0;
  useEffect(() => {
    if (!active && wasActive.current)
      report(
        "Group ended. Verify every unit is stopped before making fresh offers.",
      );
    if (!mine) setTarget(0);
    wasActive.current = active;
  }, [active, mine]);
  const offered = rows.every(
    ({ cab }) =>
      cab?.control?.offered === "web" &&
      !cab.reservedFor &&
      !cab.groupId &&
      !cab.outOfService &&
      cab.sample?.motion === 1 &&
      cab.control.speed === 0 &&
      cab.control.state === "inhibited" &&
      !cab.trip &&
      !cab.control.recovery &&
      cab.control.motionProfile &&
      cab.control.profileId === cab.profileId,
  );
  const functions =
    rows[0]?.cab?.profile?.flatMap((f, i) =>
      f.enabled &&
      !f.pulse &&
      rows.every(({ cab }) => {
        const slot = cab?.profile?.[i];
        return (
          slot?.enabled &&
          !slot.pulse &&
          slot.label === f.label &&
          cab?.sample?.functions !== undefined
        );
      })
        ? [{ slot: i, name: f.label }]
        : [],
    ) ?? [];
  async function send(action: string, fields: object = {}) {
    const n = ++sequence.current;
    setBusy(true);
    report("");
    try {
      const members = rows.map(({ e, cab }) => ({
        equipmentId: e.id,
        instance: cab?.instance,
        revision: cab?.control?.revision,
      }));
      const result = await request<string>(
        "decoder-consists",
        { id: train.id, revision: train.revision, action, members, ...fields },
        "POST",
        headers,
        AbortSignal.timeout(3500),
      );
      if (n === sequence.current) report(result);
    } catch (e) {
      if (n === sequence.current)
        report(
          e instanceof Error && e.name === "Error"
            ? e.message
            : "Outcome unknown. Use Local stop on each bench.",
        );
    } finally {
      if (n === sequence.current) setBusy(false);
    }
  }
  return (
    <div className="cab">
      <div className="my-4 flex flex-wrap items-center justify-between gap-2">
        <h2>
          {mine
            ? "You control the consist"
            : active
              ? "Group control active"
              : train.name}
        </h2>
        <Button
          variant="danger"
          disabled={!active && !busy}
          onClick={() => void send("stop")}
        >
          <OctagonAlert size={18} />
          Emergency stop all
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      <GroupStatus units={units} fleet={fleet} />
      {rows.map(({ e, cab, mount }, i) => (
        <div
          key={e.id}
          className="flex flex-wrap justify-between gap-2 border-t border-slate-200 py-3"
        >
          <div>
            <strong>{label(e)}</strong> · {i === 0 ? "Lead" : "Unit " + (i + 1)}{" "}
            · {mount.reversed ? "Reversed" : "Forward"} · Trim {mount.trim}%
            <ReadinessLabel fleet={fleet} id={e.id} details />
          </div>
          <div className="text-sm tabular-nums">
            {cab?.name ?? "No bench"} ·{" "}
            {cab?.ownerLabel ??
              (cab?.control?.offered === "web" && !cab.reservedFor
                ? "Offered"
                : "Awaiting offer")}
            <div>
              Demand {pct(cab?.sample?.demand)} · Speed{" "}
              {pct(cab?.sample ? cab.control?.speed : undefined)}
            </div>
          </div>
        </div>
      ))}
      {!active ? (
        <>
          <p>
            Choose Offer to browser on every bench. Review the checks above
            before claiming at zero.
          </p>
          <Button
            disabled={busy || !offered}
            onClick={() => void send("claim")}
          >
            Claim all
          </Button>
        </>
      ) : (
        mine && (
          <>
            <div className="cabPanel">
              <label>
                Consist target {pct(target)} · Limit {pct(cap)}
                <input
                  type="range"
                  min={-cap}
                  max={cap}
                  step={1}
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                />
              </label>
              <div className="my-3">
                Confirmed target {pct(commanded)} · Apply zero before reversing.
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={
                    busy || target * commanded < 0 || Math.abs(target) > cap
                  }
                  onClick={() => void send("drive", { demand: target })}
                >
                  Apply {pct(target)}
                </Button>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setTarget(0);
                    void send("drive", { demand: 0 });
                  }}
                >
                  Zero all
                </Button>
                <Button disabled={busy} onClick={() => void send("keep")}>
                  Keep all alive
                </Button>
              </div>
            </div>
            <h3>Shared functions</h3>
            <div className="my-3 flex flex-wrap gap-2">
              {functions.map(({ slot, name }) => {
                const on = rows.map(
                  ({ cab }) => !!((cab?.sample?.functions ?? 0) & (1 << slot)),
                );
                const mixed = on.some(Boolean) && !on.every(Boolean);
                return (
                  <Button
                    key={slot}
                    aria-pressed={mixed ? "mixed" : on.every(Boolean)}
                    disabled={busy}
                    onClick={() =>
                      void send("function", { slot, on: !on.some(Boolean) })
                    }
                  >
                    {name} · {mixed ? "Mixed" : on[0] ? "On" : "Off"}
                  </Button>
                );
              })}
            </div>
            <p className="meta">
              Matching toggle slots only. Renew every few seconds. Each decoder
              has its own watchdog.
            </p>
          </>
        )
      )}
      <p className="meta">
        Use Local stop on each bench if any response is uncertain. Stop all to
        end group control.
      </p>
    </div>
  );
}
