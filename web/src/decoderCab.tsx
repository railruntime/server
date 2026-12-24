// SPDX-License-Identifier: AGPL-3.0-only
import { EngineStatus, type FleetStatus } from "./fleetFrame";
import { useState, useEffect } from "react";
import { OctagonAlert } from "lucide-react";
import { ProfileEditor, type FunctionSetting } from "./functionProfile";
import { request } from "./request";
import { Button } from "./ui";
import { label, type Consist } from "./layoutModel";
import type { Equipment } from "./main";

import { ConsistBench, powered } from "./consistBench";

export type Cab = {
  groupId?: string;
  groupMine?: boolean;
  groupTarget?: number;
  device: string;
  equipmentId: string;
  name: string;
  instance: string;
  profile: FunctionSetting[] | null;
  performance: {
    maximum: number;
    acceleration: number;
    braking: number;
    momentum: boolean;
  };
  calibration?: object;
  profileId: string;
  outOfService: boolean;
  controller: string;
  ownerLabel?: string;
  requestedBy?: string;
  requested: boolean;
  reservedFor?: string;
  invited: boolean;
  mine: boolean;
  trip: boolean;
  control: null | {
    revision: number;
    peerControl?: boolean;
    decoderId?: string;
    handheldId?: string;
    handheldRevoked?: boolean;
    gatewayId?: string;
    recovery?: boolean;
    motionProfile?: boolean;
    speed?: number;
    profileId?: string;
    outputMapping?: boolean;
    outputEffects?: boolean;
    owner: string;
    offered: string;
    state: string;
    demand: number;
  };
  sample: null | {
    demand: number;
    motion: number;
    functions?: number;
    levels?: number[];
  };
};
const path = "decoder-cabs";
export function DecoderCab({
  consists,
  fleet,
  equipment,
  headers,
}: {
  consists: Consist[];
  fleet: FleetStatus;
  equipment: Equipment[];
  headers: Record<string, string>;
}) {
  const [list, setList] = useState<Cab[]>();
  const [selected, select] = useState("");
  const [failed, fail] = useState(false);
  const [stopMessage, showStop] = useState("");
  async function blindStop() {
    try {
      await request(
        "decoder-consists",
        { id: selected.slice("consist:".length), action: "stop" },
        "POST",
        headers,
        AbortSignal.timeout(1500),
      );
      showStop("Stop forwarded. Verify each unit at its bench.");
    } catch {
      showStop("Stop unconfirmed. Use Local stop on every bench.");
    }
  }
  useEffect(() => {
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await request<Cab[]>(
          path,
          undefined,
          "GET",
          headers,
          AbortSignal.timeout(1200),
        );
        if (!active) return;
        setList(next);
        showStop("");
        fail(false);
      } catch {
        if (!active) return;
        fail(true);
        setList(undefined);
      }
      timer = window.setTimeout(poll, 350);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [headers]);
  if (failed)
    return (
      <section role="alert">
        Decoder status unknown. Use Local stop at the bench.
        {selected.startsWith("consist:") && (
          <div>
            <Button variant="danger" onClick={() => void blindStop()}>
              Emergency stop all
            </Button>
            {stopMessage}
          </div>
        )}
      </section>
    );
  if (!list) return <section>Checking connections…</section>;
  if (!list.length)
    return (
      <section>
        Ask an administrator to bind an in-service locomotive in Devices.
      </section>
    );
  const groups = consists
    .map((train) => ({ train, units: powered(train, equipment) }))
    .filter(({ units }) => units.length >= 2 && units.length <= 4);
  const group = groups.find((g) => "consist:" + g.train.id === selected);
  const cab =
    list.find((d) => d.device === selected) ??
    (!selected ? list[0] : undefined);
  return (
    <section>
      <label>
        Simulated decoder
        <select
          value={group ? selected : (cab?.device ?? "")}
          onChange={(e) => select(e.target.value)}
        >
          {!cab && !group && (
            <option value="" disabled>
              Choose a decoder
            </option>
          )}
          {groups.map(({ train }) => (
            <option key={train.id} value={"consist:" + train.id}>
              Consist · {train.name}
            </option>
          ))}
          {list.map((d) => {
            const loco = equipment.find((e) => e.id === d.equipmentId);
            return (
              <option key={d.device} value={d.device}>
                {d.name}
                {loco ? " · " + label(loco) : ""}
              </option>
            );
          })}
        </select>
      </label>
      {cab && (
        <EngineStatus fleet={fleet} id={cab.equipmentId} source="layout" />
      )}
      {group ? (
        <ConsistBench
          key={group.train.id + ":" + group.train.revision}
          train={group.train}
          units={group.units}
          cabs={list}
          headers={headers}
          fleet={fleet}
        />
      ) : cab ? (
        <Controls
          key={cab.device + cab.equipmentId + cab.instance}
          cab={cab}
          headers={headers}
        />
      ) : (
        <p>Binding changed. Check the previous decoder at the bench.</p>
      )}
    </section>
  );
}

function Controls({
  cab,
  headers,
}: {
  cab: Cab;
  headers: Record<string, string>;
}) {
  const c = cab.control;
  const [target, setTarget] = useState(0);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<number>();
  const [error, report] = useState("");
  const waiting = busy || (pending === c?.revision && pending !== undefined);
  const active = !!c && cab.mine && c.state === "accepted" && !cab.trip;
  useEffect(() => {
    if (!active) setTarget(0);
  }, [active]);
  useEffect(() => {
    if (pending === undefined) return;
    if (pending !== c?.revision) {
      setPending(undefined);
      return;
    }
    const timer = setTimeout(() => {
      report("No confirmation. Check the bench before continuing.");
      setPending(undefined);
    }, 2000);
    return () => clearTimeout(timer);
  }, [pending, c?.revision]);
  const synced =
    !!cab.profile && !!c?.motionProfile && c.profileId === cab.profileId;
  const limit = cab.performance.maximum;
  useEffect(() => setTarget(0), [cab.profileId]);
  const braking = !!c?.speed && c.demand === 0;
  const mask = synced ? cab.sample?.functions : undefined;
  async function saveProfile(profile: FunctionSetting[]) {
    if (!c) return false;
    report("");
    setBusy(true);
    try {
      await request(
        path,
        {
          device: cab.device,
          equipmentId: cab.equipmentId,
          instance: cab.instance,
          revision: c.revision,
          profileId: cab.profileId,
          profile,
        },
        "PUT",
        headers,
        AbortSignal.timeout(3000),
      );
      return true;
    } catch (e) {
      report((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function send(action: string, output?: { slot: number; on: boolean }) {
    if (action === "stop" && cab.groupId) {
      try {
        await request(
          "decoder-consists",
          { id: cab.groupId, action: "stop" },
          "POST",
          headers,
          AbortSignal.timeout(1500),
        );
        report("Stop forwarded. Verify each unit at its bench.");
      } catch {
        report("Stop unconfirmed. Use Local stop on every bench.");
      }
      return;
    }
    if (!c) return;
    setBusy(true);
    report("");
    try {
      await request(
        path,
        {
          device: cab.device,
          equipmentId: cab.equipmentId,
          instance: cab.instance,
          revision: c.revision,
          action,
          ...output,
          ...(action === "drive" ? { demand: target * 10 } : {}),
        },
        "POST",
        headers,
        AbortSignal.timeout(1500),
      );
      setPending(c.revision);
    } catch (e) {
      report((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const status = !cab.instance
    ? "Disconnected"
    : cab.trip
      ? "Decoder tripped"
      : !c
        ? "Web control unavailable"
        : waiting
          ? "Awaiting confirmation"
          : c.state === "uncertain"
            ? "Command uncertain"
            : c.offered === "web"
              ? cab.invited
                ? "Your transfer is ready"
                : cab.reservedFor
                  ? "Reserved for " + cab.reservedFor
                  : "Browser may claim"
              : c.offered === "handheld"
                ? "Waiting for handheld claim"
                : active
                  ? "You have control"
                  : c.owner === "web"
                    ? "Another browser has control"
                    : c.owner === "handheld"
                      ? "Handheld has control"
                      : "No owner";
  return (
    <>
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <h2 role="status">{status}</h2>
        <Button
          variant="danger"
          disabled={!c && !cab.groupId}
          onClick={() => void send("stop")}
        >
          <OctagonAlert size={18} />{" "}
          {cab.groupId ? "Emergency stop all" : "Emergency stop"}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {cab.groupId ? (
        <p>
          Part of an active decoder group. Choose the consist above. Emergency
          stop applies to all its units.
        </p>
      ) : cab.outOfService || c?.recovery ? (
        <p role="alert">
          {cab.outOfService
            ? "Out of service. Emergency stop remains available while connected."
            : "Web supervision interrupted. Stop the decoder, then claim a fresh offer."}{" "}
          Use Local stop at the bench if needed.
        </p>
      ) : !c ? (
        <p>
          Check the simulator connection and start the keyed bench with{" "}
          <code>--web-control</code>. Use Local stop at the bench.
        </p>
      ) : (
        <>
          <p className="meta">
            Owner · {cab.mine ? "This browser" : c.owner} · Radio response ·{" "}
            {c.state}
          </p>
          {c.peerControl && (
            <div className="my-3 text-sm">
              <p>
                Decoder {c.decoderId} · Handheld {c.handheldId} · Gateway{" "}
                {c.gatewayId}
                {c.handheldRevoked && " · Handheld access revoked"}
              </p>
              <p>
                This tab {cab.controller}{" "}
                {cab.ownerLabel && " · Owner " + cab.ownerLabel}
              </p>
              {cab.requestedBy && (
                <p role="status">
                  {cab.requested
                    ? "Waiting for owner approval"
                    : cab.requestedBy + " requested control"}{" "}
                  · 10 s request window
                </p>
              )}
              <div className="flex flex-wrap gap-2 mt-2">
                {!cab.mine && !cab.requestedBy && c.owner !== "none" && (
                  <Button
                    disabled={!synced || waiting || c.state !== "accepted"}
                    onClick={() => void send("request")}
                  >
                    Request control
                  </Button>
                )}
                {cab.requested && (
                  <Button
                    disabled={waiting}
                    onClick={() => void send("cancel")}
                  >
                    Cancel request
                  </Button>
                )}
                {cab.mine && cab.requestedBy && (
                  <>
                    <Button
                      disabled={
                        !active ||
                        waiting ||
                        !synced ||
                        c.demand !== 0 ||
                        c.speed !== 0
                      }
                      onClick={() => void send("approve")}
                    >
                      Approve transfer
                    </Button>
                    <Button
                      disabled={!active || waiting}
                      onClick={() => void send("decline")}
                    >
                      Decline
                    </Button>
                    {(!!c.demand || !!c.speed) && (
                      <span>
                        Apply zero and wait for standstill to approve.
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          <div className="my-4 grid grid-cols-2 gap-4 rounded bg-rail p-5 text-white">
            <div>
              Reported demand
              <div className="text-xl sm:text-3xl font-semibold tabular-nums">
                {cab.sample ? cab.sample.demand / 10 + "%" : "Unknown"}
              </div>
            </div>
            <div>
              Last acknowledged
              <div className="text-xl sm:text-3xl font-semibold tabular-nums">
                {c.state === "accepted" ? c.demand / 10 + "%" : "—"}
              </div>
            </div>
          </div>
          <label>
            Demand {target}% · Limit {limit}% · Simulated speed{" "}
            {c.speed == null ? "—" : c.speed / 10 + "%"}
            <span className="block text-sm">
              {cab.performance.momentum
                ? "Accel " +
                  cab.performance.acceleration +
                  "%/s · Brake " +
                  cab.performance.braking +
                  "%/s"
                : "Direct response"}
              {cab.calibration ? " · Calibrated" : ""}
            </span>
            <input
              type="range"
              min={-limit}
              max={limit}
              value={target}
              disabled={!active || waiting || !synced}
              onChange={(e) => setTarget(Number(e.target.value))}
            />
          </label>
          <div className="my-4 flex flex-wrap gap-2">
            <Button
              disabled={
                waiting ||
                !synced ||
                c.offered !== "web" ||
                (!!cab.reservedFor && !cab.invited)
              }
              onClick={() => void send("claim")}
            >
              Claim decoder
            </Button>
            <Button
              variant="primary"
              disabled={
                !active ||
                waiting ||
                target * c.demand < 0 ||
                (target !== 0 &&
                  (!synced ||
                    Math.abs(target) > limit ||
                    (c.speed ?? 0) * target < 0))
              }
              onClick={() => void send("drive")}
            >
              Apply {target}%
            </Button>
            <Button disabled={!active || waiting} onClick={() => setTarget(0)}>
              Zero target
            </Button>
            <Button
              disabled={!active || waiting || !synced}
              onClick={() => void send("keep")}
            >
              Keep alive
            </Button>
            <Button
              disabled={
                !active ||
                waiting ||
                !synced ||
                !!c.handheldRevoked ||
                !!cab.requestedBy ||
                c.demand !== 0 ||
                c.speed !== 0
              }
              onClick={() => void send("handoff")}
            >
              {braking ? "Braking…" : "Pass to handheld"}
            </Button>
          </div>
          <h3>Locomotive functions</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {cab.profile?.map((f, slot) => {
              if (!f.enabled) return null;
              const levels = mask == null ? undefined : cab.sample?.levels;
              const channels = f.partner
                ? [f.output || slot + 1, f.partner]
                : [f.output || slot + 1];
              const on = !!((mask ?? 0) & (1 << slot));
              return (
                <Button
                  key={slot}
                  title={f.pulse ? (f.pulseMs ?? 1000) + " ms pulse" : "Toggle"}
                  aria-pressed={mask == null ? "mixed" : on}
                  variant={on ? "primary" : "secondary"}
                  className="min-w-0 [overflow-wrap:anywhere] h-auto! min-h-11 flex-wrap gap-1 px-1! py-2! disabled:opacity-100!"
                  disabled={!active || waiting || mask == null}
                  onClick={() =>
                    void send("function", { slot, on: f.pulse || !on })
                  }
                >
                  {f.label}
                  <span className="w-full whitespace-nowrap text-xs font-normal">
                    {mask == null ? "—" : on ? "On" : "Off"} ·{" "}
                    {f.behavior || "steady"}
                  </span>
                  <span className="w-full text-xs font-normal">
                    {channels
                      .map(
                        (n) =>
                          "OUT " +
                          n +
                          (levels ? " " + levels[n - 1] + "%" : ""),
                      )
                      .join(" / ")}
                  </span>
                </Button>
              );
            })}
          </div>
          <p className="meta">
            {!c.motionProfile ||
            c.profileId == null ||
            (!c.outputEffects &&
              cab.profile?.some(
                (f) => f.behavior || f.intervalMs || f.brightness || f.partner,
              )) ||
            (!c.outputMapping &&
              cab.profile?.some((f, i) => f.output && f.output !== i + 1))
              ? "Update the simulator for profile support."
              : !synced
                ? "Waiting for settings. Use Local stop at the bench and clear any fault."
                : mask == null
                  ? "Function state unknown"
                  : "Profile synchronized · Levels are snapshots and may miss flashes"}
          </p>
          {cab.profile && c.profileId != null && (
            <details className="cab my-4">
              <summary>Edit function profile</summary>
              <ProfileEditor
                key={cab.profileId}
                profile={cab.profile}
                save={saveProfile}
                disabled={
                  waiting ||
                  cab.trip ||
                  !synced ||
                  c.state === "uncertain" ||
                  (c.owner !== "none" && (!active || c.demand !== 0))
                }
              />
            </details>
          )}
          <p>
            {active
              ? "Send a request every few seconds. Apply zero before reversing or passing control."
              : c.state === "uncertain"
                ? "The command may have taken effect. Use Local stop at the bench if needed."
                : "Use Offer to browser or Pass to browser on the desktop bench, then claim here."}
          </p>
        </>
      )}
      <p className="meta">
        Manual supervision · 10 s bench window. Leaving this page sends no stop
        or keepalive. Wireless stops can be lost.
      </p>
    </>
  );
}
