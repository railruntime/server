// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { parseVersion, compareVersions } from "../src/firmware.ts";
import {
  assess,
  inspectPorts,
  readVersion,
  parseFile,
  parseInfo,
} from "../src/commissioning.ts";

const decoder = "RR INFO 1 ABCDEFGHIJKL 021234567890 - 0";
const throttle = "RR INFO 2 MNOPQRSTUVWX 021234567891 - 0";
const a = parseInfo(decoder),
  b = parseInfo(throttle);
const paired = [
  { ...a, peer: b.id, verified: true },
  { ...b, peer: a.id, verified: true },
];

test("identity file round trip is order independent and contains no pairing state", () => {
  const ids = assess([a, b]).ids;
  assert.deepEqual(Object.keys(ids.decoder).sort(), ["address", "id"]);
  assert.deepEqual(
    assess([...paired].reverse(), parseFile(JSON.stringify(ids))).ids,
    ids,
  );
  assert.throws(() =>
    parseFile(JSON.stringify({ ...ids, keys: "unexpected" })),
  );
  assert.throws(() =>
    parseFile(JSON.stringify({ ...ids, throttle: ids.decoder })),
  );
  assert.equal(
    assess([{ ...a, address: "021234567892" }, b], ids).title,
    "Identity mismatch",
  );
});

test("inconsistent and stale reports cannot produce a verified result", () => {
  assert.equal(parseInfo(decoder.replace("02", "03")), undefined);
  assert.equal(parseInfo(decoder + " extra"), undefined);
  assert.equal(parseInfo("RR SAVED"), undefined);
  assert.equal(assess([a, a]).title, "Duplicate device or role");
  assert.equal(assess([paired[0], b]).title, "Incomplete binding");
  assert.equal(
    assess([{ ...paired[0], peer: a.id }, paired[1]]).title,
    "Peer mismatch",
  );
  assert.equal(
    assess([paired[0], { ...paired[1], verified: false }]).title,
    "Waiting for verification",
  );
});

function fake(line) {
  const enc = new TextEncoder();
  let controller;
  const writes = [];
  return {
    writes,
    closed: false,
    async open(opts) {
      assert.equal(opts.baudRate, 115200);
    },
    readable: new ReadableStream({
      start(c) {
        controller = c;
        c.enqueue(enc.encode("boot\n" + decoder + "\r\n"));
      },
    }),
    writable: new WritableStream({
      write(bytes) {
        writes.push(new TextDecoder().decode(bytes));
        if (line === null) controller.close();
        else {
          controller.enqueue(enc.encode(line.slice(0, 10)));
          controller.enqueue(enc.encode(line.slice(10) + "\r\n"));
        }
      },
    }),
    async close() {
      assert.equal(this.readable.locked, false);
      assert.equal(this.writable.locked, false);
      this.closed = true;
    },
  };
}

test("only INFO is sent and split responses replace boot reports", async () => {
  const ports = [fake(decoder), fake(throttle)];
  assert.deepEqual(await inspectPorts(...ports, new AbortController().signal), [
    a,
    b,
  ]);
  for (const port of ports) {
    assert.deepEqual(port.writes, ["RR INFO\n"]);
    assert.equal(port.closed, true);
  }
});

test("serial disconnect, cancellation and duplicate selection", async () => {
  const ports = [fake(null), fake(throttle)];
  const abort = new AbortController();
  await assert.rejects(
    inspectPorts(ports[0], ports[0], abort.signal),
    /different ports/,
  );
  await assert.rejects(inspectPorts(...ports, abort.signal), /disconnected/);
  assert.ok(ports.every((p) => p.closed));
  const pending = [fake(decoder), fake(throttle)];
  const read = inspectPorts(...pending, abort.signal);
  await new Promise((resolve) => setTimeout(resolve, 10));
  abort.abort();
  await assert.rejects(read, /cancelled/);
  assert.ok(pending.every((p) => p.closed && !p.writes.length));
});

const revision = "c".repeat(40);
const versionLine =
  "RR VERSION 1 1 esp32c3 pairing " + "a".repeat(40) + " " + revision;
test("firmware matches across chips and independent app revisions only with clean shared sources", () => {
  const d = parseVersion(versionLine);
  const h = parseVersion(
    "RR VERSION 1 2 esp32s3 pairing " + "b".repeat(40) + " " + revision,
  );
  assert.equal(compareVersions(d, h), "Matching profile and protocol revision");
  assert.match(compareVersions(d, d), /one decoder/);
  assert.match(
    compareVersions(d, { ...h, profile: "wireless" }),
    /Different image/,
  );
  assert.match(
    compareVersions(d, { ...h, protocol: "d".repeat(40) }),
    /revisions differ/,
  );
  assert.match(
    compareVersions(
      d,
      parseVersion(versionLine.replace("1 1", "1 2") + "-dirty"),
    ),
    /Unconfirmed/,
  );
  assert.match(compareVersions(d, { ...h, app: "unknown" }), /Unconfirmed/);
  for (const invalid of [
    decoder,
    versionLine + " extra",
    versionLine.replace("esp32c3", "esp32"),
    versionLine.replace("1 1", "2 1"),
    versionLine.slice(0, -1),
  ])
    assert.equal(parseVersion(invalid), undefined);
});
test("version check sends only RR VERSION and closes its port", async () => {
  const port = fake(versionLine);
  const report = await readVersion(
    port,
    parseVersion,
    new AbortController().signal,
  );
  assert.equal(report.protocol, revision);
  assert.deepEqual(port.writes, ["RR VERSION\n"]);
  assert.equal(port.closed, true);
});
