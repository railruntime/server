// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { useDetection, type Hub, type HubTarget } from "./blocks";
import { Button } from "./ui";

function label(t: HubTarget) {
  return "turnout" in t
    ? "Output · " + t.turnout
    : "Input · " + t.block + " / " + t.section;
}

export function Hubs() {
  const monitor = useDetection("current");
  const [name, setName] = useState("");
  const [selected, select] = useState("");
  const hubs = monitor.hubs;
  const hub = hubs?.find((h) => h.id === selected) ?? hubs?.[0];
  if (!hubs)
    return <p role="status">{monitor.warning || "Loading layout hubs…"}</p>;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(260px,1fr)_minmax(0,2fr)]">
      <section>
        <h2>Virtual hubs</h2>
        <p className="meta">
          Wiring is saved for this layout. After a plan save or server restart,
          check the assignments and reconnect each hub.
        </p>
        <form
          className="flex flex-wrap gap-2 my-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const next = await monitor.hubAction({ action: "create", name });
            if (next) {
              setName("");
              select(next.hubs.find((h) => h.name === name.trim())?.id ?? "");
            }
          }}
        >
          <input
            className="min-w-0 flex-1"
            aria-label="Hub name"
            placeholder="Hub name"
            required
            maxLength={48}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            type="submit"
            disabled={!name.trim() || monitor.busy}
            variant="primary"
          >
            Add hub
          </Button>
        </form>
        {hubs.map((h) => (
          <button
            type="button"
            key={h.id}
            className="flex! w-full h-auto! justify-between gap-2 py-3! px-2! aria-pressed:bg-teal-50 aria-pressed:shadow-[inset_3px_0_0_#17665f]"
            aria-pressed={hub === h}
            onClick={() => select(h.id)}
          >
            <strong className="truncate">{h.name}</strong>
            <span>
              {h.status} · {h.channels.length}/32{" "}
              {h.channels.some((c) => c.review) ? " · Review" : ""}
            </span>
          </button>
        ))}
        {monitor.error && <p role="alert">{monitor.error}</p>}
      </section>
      {hub ? (
        <HubPanel key={hub.id} hub={hub} monitor={monitor} />
      ) : (
        <section>
          <h2>Connect a simulated layout</h2>
          <p>
            Add a hub, then assign turnout outputs or detection inputs from the
            saved track plan. Unassigned equipment continues to work
            independently.
          </p>
        </section>
      )}
    </div>
  );
}

function HubPanel({
  hub,
  monitor,
}: {
  hub: Hub;
  monitor: ReturnType<typeof useDetection>;
}) {
  const [code, showCode] = useState("");
  const [choice, choose] = useState("");
  const targets: HubTarget[] = [
    ...Object.keys(monitor.positions ?? {}).map((turnout) => ({ turnout })),
    ...monitor.blocks.flatMap((b) =>
      Object.keys(b.sections).map((section) => ({ block: b.name, section })),
    ),
  ].filter((t) => !monitor.binding(t));
  const target =
    targets.find((t) => JSON.stringify(t) === choice) ?? targets[0];
  const free = Array.from({ length: 32 }, (_, i) => i + 1).filter(
    (n) => !hub.channels.some((c) => c.number === n),
  );
  const [picked, pick] = useState(1);
  const channel = free.includes(picked) ? picked : free[0];
  const send = (action: string, number = 0) =>
    monitor.hubAction(
      number ? { id: hub.id, action, channel: number } : { id: hub.id, action },
    );
  const peer = hub.status === "external" || hub.status === "pairing";
  const connected = hub.status === "online" || hub.status === "silent";
  return (
    <section className="min-w-0">
      <h2 className="break-words">{hub.name}</h2>
      <p role="status">
        <strong>{hub.status}</strong>
        {hub.status === "pairing" ? (
          " · Waiting for a local process"
        ) : hub.status === "restored" ? (
          " · Awaiting reconnection"
        ) : (
          <>
            {" "}
            · Session {hub.session} · {hub.heartbeats} heartbeats · Last{" "}
            {Math.floor(hub.ageMs / 1000)} s ago
          </>
        )}
      </p>
      <fieldset disabled={monitor.busy}>
        <div className="flex flex-wrap gap-2 my-3">
          {peer ? (
            <Button onClick={() => send("disconnect")}>
              {hub.status === "pairing"
                ? "Cancel pairing"
                : "Disconnect process"}
            </Button>
          ) : connected ? (
            <>
              {hub.status === "online" && (
                <Button onClick={() => send("silence")}>Pause heartbeat</Button>
              )}
              <Button onClick={() => send("disconnect")}>Disconnect</Button>
              <Button onClick={() => send("restart")}>Restart hub</Button>
            </>
          ) : (
            <>
              <Button variant="primary" onClick={() => send("connect")}>
                Reconnect
              </Button>
              {hub.channels.length > 0 &&
                !hub.channels.some((c) => c.review) && (
                  <Button
                    onClick={async () => {
                      const result = await send("pair");
                      showCode(result?.pairingCode ?? "");
                    }}
                  >
                    Pair local process
                  </Button>
                )}
            </>
          )}
          {!hub.channels.length && (
            <Button onClick={() => send("remove")}>Remove hub</Button>
          )}
        </div>
        {hub.status === "pairing" && code && (
          <div className="my-3 grid gap-2">
            <label>
              One-use pairing code
              <input
                readOnly
                className="w-full font-mono"
                value={code}
                onFocus={(e) => e.target.select()}
              />
            </label>
            <small>
              Run <code>python3 -B peer.py</code> from the hub repository on the
              server computer. Paste this private code at the prompt within two
              minutes.
            </small>
          </div>
        )}
        <p className="meta">
          {connected &&
            hub.channels.length > 0 &&
            "Disconnect to pair a separate local process. "}
          {peer && "The external process supplies section and point readings. "}
          Five seconds without a heartbeat disconnects the hub. Reconnect starts
          a new session. Check the points and supply fresh section readings
          before releasing affected routes.
        </p>
        <h3 className="mt-5">Channels</h3>
        {hub.channels.map((c) => {
          const t = c.target;
          const state =
            "turnout" in t
              ? monitor.positions?.[t.turnout]
              : monitor.blocks.find((b) => b.name === t.block)?.sections[
                  t.section
                ];
          return (
            <div
              key={c.number}
              className="border-t border-stone-300 py-3 flex items-center justify-between flex-wrap gap-2"
            >
              <div className="min-w-0 break-words">
                <strong>
                  CH {c.number} · {label(t)}
                </strong>
                {c.review ? (
                  <p role="status" className="text-amber-800">
                    {c.review === "removed"
                      ? "Target removed. Unassign to reuse this channel."
                      : "Coverage or turnout legs changed. Verify, unassign and assign again."}
                  </p>
                ) : (
                  <div>
                    {state} · Sequence {c.sequence}
                  </div>
                )}
                <small className="font-mono">ID {c.targetId}</small>
                {c.rejected > 0 && (
                  <small role="status">
                    {c.rejected} rejected · {c.reason}
                  </small>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {!peer && c.saved && (
                  <Button onClick={() => send("replay", c.number)}>
                    Replay {c.saved}
                  </Button>
                )}
                <Button
                  disabled={peer}
                  onClick={() => send("unbind", c.number)}
                >
                  Unassign
                </Button>
              </div>
            </div>
          );
        })}
        {hub.status === "online" && channel && target ? (
          <div className="flex items-end flex-wrap gap-2 mt-3">
            <label>
              Channel
              <select
                aria-label="Channel"
                value={channel}
                onChange={(e) => pick(Number(e.target.value))}
              >
                {free.map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="min-w-0 flex-1">
              Assignment
              <select
                className="w-full"
                aria-label="Assignment"
                value={JSON.stringify(target)}
                onChange={(e) => choose(e.target.value)}
              >
                {targets.map((t) => (
                  <option key={JSON.stringify(t)} value={JSON.stringify(t)}>
                    {label(t)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="primary"
              onClick={() =>
                monitor.hubAction({
                  action: "bind",
                  id: hub.id,
                  channel,
                  target,
                })
              }
            >
              Assign
            </Button>
          </div>
        ) : (
          hub.status === "online" && (
            <p className="meta">
              {channel
                ? "No unassigned targets. Save turnouts or detection sections in Track layout."
                : "All channels assigned."}
            </p>
          )
        )}
        {hub.channels.length > 0 && (
          <p className="meta mt-3">
            Replay tests rejection of the first report saved on a channel.
            Unassigning returns the target to independent simulation.
          </p>
        )}
      </fieldset>
    </section>
  );
}
