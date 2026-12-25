// SPDX-License-Identifier: AGPL-3.0-only
import type { Cab } from "./decoderCab";
import { HandheldInputs } from "./handheldInputs";
import { Hubs } from "./hubs";
import { SpeedMatching } from "./speedMatching";
import { Firmware } from "./firmwarePanel";
import { BoardSetup } from "./boardSetup";
import { useState, useEffect } from "react";
import type { Consist } from "./layoutModel";
import type { Equipment } from "./main";
import { request } from "./request";
import { Button, PageHeading } from "./ui";

type Reading = {
  control?: { owner: string; state: string; offered: string };
  ready: boolean;
  trip: boolean;
  link: string;
  sample: null | {
    boot: string;
    seq: string;
    demand: number;
    motion: number;
    trip: boolean;
  };
  diagnostics: {
    cab: { dropped?: number };
    decoder: {
      tx?: number;
      rx?: number;
      dropped?: number;
      watchdog?: number;
      rejected?: number;
      storageError?: boolean;
    };
  };
};
type State = {
  name: string;
  pairedAt: string | null;
  configuredName: string;
  port: number;
  device: string;
  equipmentId: string;
  online: boolean;
  reading: Reading | null;
  events: { at: string; message: string }[];
};
const modes: Record<string, string> = {
  on: "Normal",
  off: "Interrupted",
  commands: "Dropping commands",
  replies: "Dropping replies",
  telemetry: "Dropping telemetry",
};

function health(state: State) {
  const r = state.reading;
  if (!state.online) return "Disconnected";
  if (r?.diagnostics.decoder.storageError) return "Storage failure";
  if (!r?.ready) return "Consoles offline";
  if (r.trip) return "Decoder tripped";
  if (r.link !== "on") return modes[r.link] ?? "Radio fault";
  return r.sample ? "Receiving telemetry" : "No fresh telemetry";
}
function nextStep(state: State, loco?: Equipment) {
  const r = state.reading;
  if (!state.online)
    return "Check the bench process, loopback port and matching private key.";
  if (r?.diagnostics.decoder.storageError)
    return "Inspect the simulator storage error before restarting the bench.";
  if (!r?.ready) return "Check both console processes in the desktop bench.";
  if (r.trip)
    return "Inspect the decoder trip at the bench before clearing it locally.";
  if (r.control?.state === "uncertain")
    return "Command outcome uncertain. Check the decoder console and use Local stop before a new offer.";
  if (r.link !== "on")
    return "Restore the simulated radio link and wait for fresh telemetry.";
  if (!state.pairedAt)
    return "Confirm the configured name, port and device fingerprint before pairing.";
  if (!state.equipmentId)
    return "Choose an available roster locomotive and bind it below.";
  if (loco?.outOfService)
    return "This locomotive is out of service. Review maintenance in Roster.";
  if (!r.control)
    return "Monitoring only. Start this simulator with --web-control to enable the web throttle.";
  if (r.control.owner !== "none")
    return "Controller active. Apply zero and release control before changing the binding.";
  if (r.control.offered === "web")
    return "Claim this simulator in Throttle → Decoder bench before the offer expires.";
  if (r.control.offered === "handheld")
    return "The simulated handheld has a pending offer. Claim it at the bench or wait for expiry.";
  if (!r.sample)
    return "Demand and motion are unknown. Check the decoder console before offering control.";
  return "Use Offer to browser at the bench, then claim in Throttle → Decoder bench.";
}

function name(e: Equipment) {
  return [e.reportingMark, e.roadNumber].filter(Boolean).join(" ");
}
export function Devices({
  layoutId,
  equipment,
  consists,
}: {
  layoutId: string;
  equipment: Equipment[];
  consists: Consist[];
}) {
  const [view, setView] = useState("Simulators");
  const [devices, setDevices] = useState<State[]>();
  const [selected, setSelected] = useState("");
  const [failed, setFailed] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (view !== "Simulators") return;
    let active = true;
    let timer: number;
    async function poll() {
      try {
        const next = await request<State[]>(
          "devices",
          undefined,
          "GET",
          undefined,
          AbortSignal.timeout(1500),
        );
        if (!active) return;
        setDevices(next);
        setFailed(false);
      } catch {
        if (!active) return;
        setFailed(true);
        setDevices(undefined);
      }
      timer = window.setTimeout(poll, 750);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [revision, view]);
  const current = devices?.find((d) => d.device === selected) ?? devices?.[0];
  const locos = equipment.filter((e) => e.kind === "Locomotive");
  const bound = (d: State) => locos.find((e) => e.id === d.equipmentId);
  return (
    <>
      <PageHeading
        title="Devices"
        description="Set up a simulator or check a wired decoder and handheld."
      >
        {[
          "Simulators",
          "Layout hubs",
          "Handheld",
          "Handheld inputs",
          "Speed matching",
          "Board setup",
          "Firmware",
        ].map((label) => (
          <Button
            key={label}
            aria-pressed={view === label}
            variant={view === label ? "primary" : "secondary"}
            onClick={() => {
              if (view !== label) {
                setDevices(undefined);
                setView(label);
              }
            }}
          >
            {label}
          </Button>
        ))}
      </PageHeading>
      {view === "Layout hubs" ? (
        <Hubs key={layoutId} />
      ) : view === "Speed matching" ? (
        <SpeedMatching equipment={locos} consists={consists} />
      ) : view === "Handheld" ? (
        <HandheldFleet equipment={locos} consists={consists} />
      ) : view === "Handheld inputs" ? (
        <HandheldInputs />
      ) : view === "Firmware" ? (
        <Firmware />
      ) : view === "Board setup" ? (
        <BoardSetup />
      ) : failed ? (
        <p role="alert">Device monitor unavailable. Retrying…</p>
      ) : !devices ? (
        <p>Loading devices…</p>
      ) : !current ? (
        <section>
          <h2>No simulators configured</h2>
          <p>
            Start the desktop bench and native server with the same private
            bench key. For multiple locomotives, set{" "}
            <code>RAILRUNTIME_BENCHES</code> on the server and restart it.
          </p>
          <p className="meta">
            See docs/bench.md in the server repository for setup instructions.
          </p>
        </section>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]">
          <section className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <h2>Simulators</h2>
              <span className="meta">
                {devices.filter((d) => d.online).length} of {devices.length}{" "}
                connected
              </span>
            </div>
            {devices.map((d) => {
              const e = bound(d),
                sample = d.reading?.sample;
              return (
                <button
                  key={d.device}
                  aria-pressed={current === d}
                  onClick={() => setSelected(d.device)}
                  className="my-1 grid! w-full h-auto! grid-cols-[1fr_auto] gap-x-3 gap-y-1 rounded-sm px-3! py-3! text-left hover:bg-stone-100 aria-pressed:bg-teal-50 aria-pressed:shadow-[inset_3px_0_0_#17665f]"
                >
                  <span className="truncate">{d.name}</span>
                  <span className="font-mono">
                    {sample ? sample.demand / 10 + "%" : "—"}
                  </span>
                  <span className="truncate text-sm font-normal">
                    {e
                      ? name(e)
                      : d.pairedAt
                        ? "Paired · Unassigned"
                        : d.online
                          ? "Ready to pair"
                          : "Unpaired"}
                  </span>
                  <span
                    className={
                      d.reading?.sample && health(d) === "Receiving telemetry"
                        ? "text-teal-800 text-xs"
                        : "text-amber-800 text-xs"
                    }
                  >
                    {health(d)}
                  </span>
                </button>
              );
            })}
          </section>
          <Details
            key={current.device + current.pairedAt + current.equipmentId}
            state={current}
            locos={locos}
            used={
              new Set(
                devices.filter((d) => d !== current).map((d) => d.equipmentId),
              )
            }
            refresh={() => reload((n) => n + 1)}
          />
        </div>
      )}
    </>
  );
}

function Details({
  state,
  locos,
  used,
  refresh,
}: {
  state: State;
  locos: Equipment[];
  used: Set<string>;
  refresh: () => void;
}) {
  const [label, setLabel] = useState("");
  const [forget, setForget] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { device, equipmentId, reading, events } = state;
  const stats = reading?.diagnostics.decoder;
  const sample = reading?.sample;
  const selected = draft ?? equipmentId;
  const status = health(state);
  const guidance = nextStep(
    state,
    locos.find((e) => e.id === equipmentId),
  );
  const invalid =
    !!selected && (used.has(selected) || !locos.some((e) => e.id === selected));
  async function save(paired?: boolean) {
    setSaving(true);
    setError("");
    try {
      await request(
        "devices",
        paired === undefined
          ? { device, equipmentId: selected }
          : { device, paired, label: paired ? label.trim() : "" },
        "PUT",
        undefined,
        AbortSignal.timeout(5000),
      );
      setDraft(undefined);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]">
        <h2>{state.name}</h2>
        <strong
          role="status"
          className={
            status === "Receiving telemetry"
              ? "text-teal-800"
              : "text-amber-800"
          }
        >
          {status}
        </strong>
      </div>
      <p className="meta">
        {state.configuredName} · Port {state.port} ·{" "}
        <code>{device.slice(0, 12)}</code>
      </p>
      <div className="my-4 border-l-2 border-teal-700 bg-teal-50 p-3">
        <strong>
          {state.online
            ? state.pairedAt
              ? equipmentId
                ? "3 · Check operation"
                : "2 · Assign locomotive"
              : "1 · Confirm identity"
            : "Check connection"}
        </strong>
        <p className="mt-1 text-sm">{guidance}</p>
      </div>
      <details className="my-3">
        <summary className="cursor-pointer">Device fingerprint</summary>
        <code className="break-all">{device}</code>
      </details>
      {!state.pairedAt ? (
        <div className="my-5 border-y border-stone-200 py-4">
          <h3>Pair simulator</h3>
          <p className="meta">
            {state.online
              ? "Check the bench name and port above. Pairing saves this identity on your railroad. Choose a locomotive next."
              : "Waiting for a signed response from the configured bench."}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="min-w-0 flex-1">
              Device name (optional)
              <input
                maxLength={48}
                placeholder={state.configuredName}
                value={label}
                disabled={saving}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
            <Button
              variant="primary"
              disabled={saving || !state.online}
              onClick={() => void save(true)}
            >
              Confirm pairing
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-teal-800">
              Paired {new Date(state.pairedAt).toLocaleDateString()}
            </span>
            {!equipmentId && !forget && (
              <Button disabled={saving} onClick={() => setForget(true)}>
                Unpair…
              </Button>
            )}
          </div>
          {forget ? (
            <div className="my-4">
              <p>
                Forget this device name and pairing? Monitoring and event
                history will remain. The simulator key stays configured.
              </p>
              <div className="mt-3 flex gap-2">
                <Button
                  variant="danger"
                  disabled={saving}
                  onClick={() => void save(false)}
                >
                  Confirm unpair
                </Button>
                <Button disabled={saving} onClick={() => setForget(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              {equipmentId && (
                <p className="meta">
                  Stop the locomotive before changing its assignment. Select
                  Unassigned and remove the binding to unpair.
                </p>
              )}
              <div className="my-4 flex flex-wrap items-end gap-3">
                <label className="min-w-0 flex-1">
                  Roster locomotive
                  <select
                    value={selected}
                    disabled={saving}
                    onChange={(e) => setDraft(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {locos.map((e) => (
                      <option key={e.id} value={e.id} disabled={used.has(e.id)}>
                        {name(e)}
                        {used.has(e.id) ? " · Assigned" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  disabled={
                    saving ||
                    invalid ||
                    selected === equipmentId ||
                    (!state.online && !!selected)
                  }
                  onClick={() => void save()}
                >
                  {selected || !equipmentId
                    ? "Bind locomotive"
                    : "Remove binding"}
                </Button>
              </div>
              {!locos.length && (
                <p className="meta">
                  Add a locomotive to the roster to bind this device.
                </p>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {Object.entries({
          "Reported demand": sample ? sample.demand / 10 + "%" : "Unknown",
          "Reported motion": sample
            ? ["Unknown", "Stationary", "Moving"][sample.motion]
            : "Unknown",
          "Radio mode": reading ? modes[reading.link] : "Unknown",
          "Boot / sample": sample ? sample.boot + " / " + sample.seq : "—",
          "Watchdog stops": stats?.watchdog ?? "—",
          "Rejected commands": stats?.rejected ?? "—",
          "Decoder frames out": stats?.tx ?? "—",
          "Decoder frames in": stats?.rx ?? "—",
          "Simulated drops":
            stats?.dropped != null && reading?.diagnostics.cab.dropped != null
              ? stats.dropped + reading.diagnostics.cab.dropped
              : "—",
        }).map(([label, value]) => (
          <div key={label}>
            <dt className="meta">{label}</dt>
            <dd className="m-0 font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6">
        <h3>Recent device events ({events.length})</h3>
        {!events.length && <p className="meta">No events recorded.</p>}
        {events.map((e, i) => (
          <div className="flex flex-wrap gap-3 py-1" key={i}>
            <time className="meta" dateTime={e.at}>
              {new Date(e.at).toLocaleString()}
            </time>
            {e.message}
          </div>
        ))}
      </div>
    </section>
  );
}

async function linkedFleet(ids: string[], locos: Equipment[]) {
  const [devices, cabs] = await Promise.all([
    request<State[]>("devices", undefined, "GET"),
    request<Cab[]>("decoder-cabs", undefined, "GET", {
      "X-RailRuntime-Controller": Array.from(
        crypto.getRandomValues(new Uint8Array(16)),
        (n) => n.toString(16).padStart(2, "0"),
      ).join(""),
    }),
  ]);
  return {
    format: "railruntime.linked-handheld.v1",
    locomotives: ids.map((id) => {
      const label = name(locos.find((e) => e.id === id)!);
      const cab = cabs.find((c) => c.equipmentId === id);
      const bench = devices.find(
        (d) => d.device === cab?.device && d.equipmentId === id,
      );
      if (
        !cab?.control ||
        !bench?.online ||
        !bench.pairedAt ||
        bench.port < 1024 ||
        !cab.instance ||
        cab.outOfService ||
        cab.groupId ||
        cab.control.handheldRevoked ||
        cab.control.profileId !== cab.profileId ||
        cab.control.decoderId !== "D" + cab.device.slice(0, 11)
      )
        throw Error(
          "Check the simulator binding, handheld access and confirmed profile for " +
            label +
            ".",
        );
      return {
        name: label,
        port: bench.port,
        decoderId: cab.control.decoderId,
        instance: cab.instance,
        profileId: cab.profileId,
      };
    }),
  };
}

function HandheldFleet({
  equipment,
  consists,
}: {
  equipment: Equipment[];
  consists: Consist[];
}) {
  const locos = equipment.filter((e) => !e.outOfService);
  const [group, setGroup] = useState("");
  const consist = consists.find((c) => c.id === group);
  const powered =
    consist?.members.filter((id) => equipment.some((e) => e.id === id)) ?? [];
  const eligible =
    powered.length >= 2 &&
    powered.length <= 4 &&
    powered.every((id) => locos.some((e) => e.id === id));
  const [ids, select] = useState<string[]>([]);
  const [error, fail] = useState("");
  const [busy, loading] = useState(false);
  const selected = group
    ? powered
    : ids.filter((id) => locos.some((e) => e.id === id));
  async function download(linked = false) {
    loading(true);
    fail("");
    try {
      const query = new URLSearchParams();
      if (group) query.set("consist", group);
      selected.forEach((id) => query.append("id", id));
      const fleet = linked
        ? await linkedFleet(selected, locos)
        : await request("handheld-fleet?" + query, undefined, "GET");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(fleet, null, 2)], {
          type: "application/json",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = linked ? "linked-handheld.json" : "handheld.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      fail(err instanceof Error ? err.message : "Fleet download failed.");
    } finally {
      loading(false);
    }
  }
  return (
    <section className="space-y-4">
      <h2>Handheld simulator</h2>
      <label>
        Control mode
        <select
          value={group}
          disabled={busy}
          onChange={(e) => {
            setGroup(e.target.value);
            fail("");
          }}
        >
          <option value="">Individual locomotives</option>
          {consists.map((c) => (
            <option key={c.id} value={c.id}>
              Consist · {c.name}
            </option>
          ))}
        </select>
      </label>
      {group ? (
        <>
          <p>
            One throttle controls every powered unit. Functions operate the
            first locomotive.
          </p>
          {powered.map((id) => {
            const e = equipment.find((l) => l.id === id)!;
            const drive = consist?.drive?.[id];
            return (
              <p key={id}>
                <strong>{name(e)}</strong> ·{" "}
                {drive?.reversed ? "Reversed" : "Forward"} · Trim{" "}
                {drive?.trim ?? 0}%{e.outOfService && " · Out of service"}
              </p>
            );
          })}
          {!eligible && (
            <p role="alert">
              Choose a consist with two to four locomotives, all in service.
            </p>
          )}
        </>
      ) : (
        <>
          <p>
            Choose one to four in-service locomotives in dial order. To check a
            single locomotive’s functions, direction and speed settings, export
            it alone and open Commissioning in the standalone bench.
          </p>
          {locos.length === 0 && (
            <p>Add an in-service locomotive in Roster to begin.</p>
          )}
          <div className="max-h-80 overflow-auto divide-y">
            {locos.map((e) => {
              const slot = selected.indexOf(e.id);
              return (
                <label key={e.id} className="flex items-center gap-3 py-3">
                  <input
                    type="checkbox"
                    checked={slot >= 0}
                    disabled={busy || (slot < 0 && selected.length === 4)}
                    onChange={() =>
                      select(
                        slot < 0
                          ? [...selected, e.id]
                          : selected.filter((id) => id !== e.id),
                      )
                    }
                  />
                  <strong>{name(e)}</strong> {e.classification}
                  {slot >= 0 && (
                    <span className="ml-auto">Slot {slot + 1}</span>
                  )}
                </label>
              );
            })}
          </div>
        </>
      )}
      <Button
        disabled={busy || (group ? !eligible : selected.length === 0)}
        onClick={() => download()}
      >
        Download handheld.json
      </Button>
      {!group && (
        <div className="space-y-2 border-l-2 border-teal-700 pl-4">
          <h3>Drive the running simulators</h3>
          <p>
            Use the same locomotives as the web throttle. Select paired,
            individually bound simulators with web control enabled. Download
            again after a simulator restarts or its locomotive settings change.
          </p>
          <Button
            disabled={busy || !selected.length}
            onClick={() => download(true)}
          >
            Download linked-handheld.json
          </Button>
          <p>Run from the throttle repository on the simulator computer.</p>
          <code className="break-all">
            python3 -B virtual/app.py --fleet /path/to/linked-handheld.json
          </code>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <p>
        For a separate offline simulation, run the protocol bench with
        handheld.json.
      </p>
      <code className="break-all">
        python3 -B reference/bench/app.py --roster /path/to/handheld.json
      </code>
      <details>
        <summary>Refresh saved settings automatically</summary>
        <p>
          Set the same private RAILRUNTIME_HANDHELD_KEY on the server and the
          bench. Restart both. Append the following option to the bench command.
          Use HTTPS over the network or a local tunnel to the server.
        </p>
        <code className="break-all">--sync {window.location.origin}</code>
        <p>
          Updates wait for release. The bench keeps a local copy for offline
          use. Without sync, download again after editing a locomotive.
        </p>
      </details>
    </section>
  );
}
