// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  encode,
  parseProfile,
  transfer,
} from "../src/handheldProfile.ts";

const token = "abcdef12",
  id = "001122334455";
const prefix = "RR HANDHELD " + token + " " + id + " ";
const base = { id, revision: 0, profile: defaults };
test("only accept correlated canonical handheld reports", () => {
  const line = prefix + "1 0 " + encode(defaults);
  assert.deepEqual(parseProfile(line, token), base);
  assert.equal(parseProfile(line, "12345678"), undefined);
  for (const suffix of [
    "2 0 " + encode(defaults),
    "1 0 2 0 25 1000 1 0 0 1 2",
    "1 0 0 0 025 1000 1 0 0 1 2",
    "1 0 0 0 25 1000 1 0 0 1 8",
    "1 0 0 0 25 1001 1 0 0 1 2",
    "ERROR STORAGE",
  ])
    assert.throws(() => parseProfile(prefix + suffix, token));
});

for (const fault of ["wrong board", "lost write", "disconnect"]) {
  test("USB save rejects " + fault, async () => {
    let stream,
      closed = false;
    const commands = [];
    const port = {
      async open() {
        this.readable = new ReadableStream({
          start(c) {
            stream = c;
          },
        });
        this.writable = new WritableStream({
          write(bytes) {
            const [, , nonce, cmd] = new TextDecoder()
              .decode(bytes)
              .trim()
              .split(" ");
            commands.push(cmd);
            if (fault === "disconnect") return stream.close();
            const board = fault === "wrong board" ? "aabbccddeeff" : id;
            const msg =
              "boot\r\nRR HANDHELD " +
              nonce +
              " " +
              board +
              " 1 " +
              (cmd === "SET"
                ? "1 " + encode({ ...defaults, limit: 600 })
                : "0 " + encode(defaults)) +
              "\r\n";
            stream.enqueue(new TextEncoder().encode(msg.slice(0, 22)));
            stream.enqueue(new TextEncoder().encode(msg.slice(22)));
          },
        });
      },
      async close() {
        closed = true;
      },
    };
    await assert.rejects(
      transfer(port, new AbortController().signal, {
        base,
        profile: { ...defaults, limit: 600 },
      }),
      /revision changed|Readback|disconnected/,
    );
    assert.deepEqual(
      commands,
      fault === "lost write" ? ["GET", "SET", "GET"] : ["GET"],
    );
    assert.ok(closed && !port.readable.locked && !port.writable.locked);
  });
}
