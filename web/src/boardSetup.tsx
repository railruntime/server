// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";
import {
  assess,
  inspectPorts,
  parseFile,
  type ConsolePort,
  type Identities,
  type Pair,
  type Serial,
} from "./commissioning";

const examples: Record<string, Pair> = {};
const decoder = {
  role: "decoder",
  id: "ABCDEFGHIJKL",
  address: "021234567890",
  peer: "-",
  verified: false,
} as const;
const throttle = {
  role: "throttle",
  id: "MNOPQRSTUVWX",
  address: "021234567891",
  peer: "-",
  verified: false,
} as const;
const bound = { ...decoder, peer: throttle.id };
const partner = { ...throttle, peer: decoder.id };
examples["First setup"] = [decoder, throttle];
examples["Interrupted pairing"] = [bound, throttle];
examples["Radio offline"] = [bound, partner];
examples["Verified pair"] = [
  { ...bound, verified: true },
  { ...partner, verified: true },
];

function download(ids: Identities) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(ids, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "pair.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BoardSetup() {
  const serial = (navigator as Navigator & { serial?: Serial }).serial;
  const [demo, setDemo] = useState("");
  const [ports, setPorts] = useState<(ConsolePort | undefined)[]>([]);
  const [reading, setReading] = useState<Pair>();
  const [checked, setChecked] = useState("");
  const [baseline, setBaseline] = useState<Identities>();
  const [fileError, setFileError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  const pair = demo ? examples[demo] : reading;
  const result = pair && assess(pair, demo ? undefined : baseline);

  async function choose(index: number) {
    if (!serial) return;
    setReading(undefined);
    setError("");
    try {
      const port = await serial.requestPort();
      if (port === ports[1 - index])
        throw new Error("Choose a different port for each board.");
      const next = [...ports];
      next[index] = port;
      setPorts(next);
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setError((e as Error).message);
    }
  }

  async function inspect() {
    if (!ports[0] || !ports[1] || busy) return;
    setBusy(true);
    setReading(undefined);
    setError("");
    run.current = new AbortController();
    try {
      const data = await inspectPorts(ports[0], ports[1], run.current.signal);
      setReading(data);
      setChecked(new Date().toLocaleString());
    } catch (e) {
      setError(
        (e as Error).message +
          " Close other serial viewers and check both ports.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="min-w-0 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Decoder and handheld</h2>
        <Button
          disabled={busy}
          onClick={() => {
            setDemo(demo ? "" : "First setup");
            setError("");
            setReading(undefined);
          }}
        >
          {demo ? "Exit rehearsal" : "Rehearse without boards"}
        </Button>
      </div>
      {demo ? (
        <div className="my-4 border-l-4 border-amber-600 bg-amber-50 p-4">
          <strong>Rehearsal · Synthetic readings only</strong>
          <label className="mt-2">
            Scenario
            <select value={demo} onChange={(e) => setDemo(e.target.value)}>
              {Object.keys(examples).map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <>
          <p>
            Use the pairing diagnostic on isolated boards with motors and track
            power disconnected. Opening a USB console can reset a board.
          </p>
          <h3 className="mt-5">1. Identify both boards</h3>
          <p className="meta">
            Close other serial viewers. The browser sends only RR INFO at 115200
            baud and closes both ports after reading. Identities stay on this
            computer.
          </p>
          {serial ? (
            <div className="my-4 flex flex-wrap items-center gap-3">
              {[0, 1].map((i) => (
                <Button key={i} disabled={busy} onClick={() => void choose(i)}>
                  {ports[i] ? "Change" : "Select"} port {i + 1}
                </Button>
              ))}
              <Button
                variant="primary"
                disabled={busy || !ports[0] || !ports[1]}
                onClick={() => void inspect()}
              >
                {busy ? "Checking consoles…" : "Check boards"}
              </Button>
              {busy && (
                <Button onClick={() => run.current?.abort()}>
                  Cancel check
                </Button>
              )}
            </div>
          ) : (
            <p role="status">
              USB access unavailable. Use a browser with Web Serial on localhost
              or HTTPS, or follow the local commands below.
            </p>
          )}
          <label className="mt-3">
            Compare saved identities (optional)
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                setBaseline(undefined);
                setFileError(false);
                if (!file) return;
                try {
                  if (file.size > 4096) throw new Error();
                  setBaseline(parseFile(await file.text()));
                } catch {
                  setFileError(true);
                }
              }}
            />
          </label>
          {fileError && (
            <p role="alert">
              Invalid identity file. Choose a pair.json file from the pairing
              utility.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      {pair && result && (
        <div className="my-5" role="status">
          {!demo && (
            <p className="meta">
              Snapshot · {checked} ·{" "}
              {baseline ? "Comparing saved identities" : "No comparison file"}
            </p>
          )}
          <div className="my-3 grid gap-3 sm:grid-cols-2">
            {pair.map((d, i) => (
              <div key={i} className="border-l-2 border-stone-300 pl-3">
                <h3>
                  Port {i + 1} · {d.role === "decoder" ? "Decoder" : "Handheld"}
                </h3>
                <div>
                  ID <code>{d.id}</code>
                </div>
                <div>
                  Station <code>{d.address}</code>
                </div>
                <div>
                  Peer <code>{d.peer === "-" ? "Unassigned" : d.peer}</code>
                </div>
                <div>{d.verified ? "Verified at check" : "Unverified"}</div>
              </div>
            ))}
          </div>
          {(!fileError || demo) && (
            <>
              <strong
                className={result.ids ? "text-teal-800" : "text-amber-800"}
              >
                {result.title}
              </strong>
              <p>{result.hint}</p>
              {!demo && result.ids && (
                <Button onClick={() => download(result.ids!)}>
                  Save identities
                </Button>
              )}
            </>
          )}
        </div>
      )}
      {!demo && (
        <>
          <h3 className="mt-6">2. Pair on the local computer</h3>
          <p>
            From the protocol checkout, use the ESP-IDF Python environment.
            Replace PORT_A and PORT_B with the actual console paths. Skip the
            first command if you already saved pair.json here.
          </p>
          <pre className="my-3 whitespace-pre-wrap rounded bg-slate-800 p-4 text-sm text-white">
            {
              "python reference/pair.py check PORT_A PORT_B --unpaired --save-ids pair.json\npython reference/pair.py bind PORT_A PORT_B --expect-ids pair.json"
            }
          </pre>
          <h3>3. Verify after restart</h3>
          <p>
            Load the saved file and check both boards again after each power
            cycle. If USB access is unavailable, run the check locally.
          </p>
          <pre className="my-3 whitespace-pre-wrap rounded bg-slate-800 p-4 text-sm text-white">
            python reference/pair.py check PORT_A PORT_B --expect-ids pair.json
          </pre>
          <p className="meta">
            The identity file holds IDs and station addresses only. Verification
            does not enable driving or register boards as simulators.
          </p>
        </>
      )}
    </section>
  );
}
