// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  assess,
  inspectPorts,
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
