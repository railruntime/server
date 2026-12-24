// SPDX-License-Identifier: AGPL-3.0-only
import type { ConsolePort } from "./commissioning";

export type Profile = {
  switched: boolean;
  invert: boolean;
  step: number;
  limit: number;
  multiplier: number;
  confirm: boolean;
  keys: number[];
};
export type SavedProfile = { id: string; revision: number; profile: Profile };
export const defaults: Profile = {
  switched: false,
  invert: false,
  step: 25,
  limit: 1000,
  multiplier: 1,
  confirm: false,
  keys: [0, 1, 2],
};

function integer(n: number, min: number, max: number) {
  return Number.isInteger(n) && n >= min && n <= max;
}
export function valid(p: Profile) {
  return (
    integer(p.step, 1, 1000) &&
    integer(p.limit, 1, 1000) &&
    integer(p.multiplier, 1, 4) &&
    p.keys.length === 3 &&
    p.keys.every((k, i) => integer(k, -1, i === 2 ? 7 : 8))
  );
}
export function encode(p: Profile) {
  if (!valid(p)) throw Error("Check input settings.");
  return [
    +p.switched,
    +p.invert,
    p.step,
    p.limit,
    p.multiplier,
    +p.confirm,
    ...p.keys,
  ].join(" ");
}

export function parseProfile(
  line: string,
  token: string,
): SavedProfile | undefined {
  const prefix = "RR HANDHELD " + token + " ";
  if (!line.startsWith(prefix)) return;
  const [id, version, ...fields] = line.slice(prefix.length).split(" ");
  if (version === "ERROR")
    throw Error(
      fields[0] === "STALE" || fields[0] === "DEVICE"
        ? "Board or revision changed. Read the handheld again."
        : "Handheld rejected the request. Check its storage and firmware.",
    );
  const [
    revision,
    switched,
    invert,
    step,
    limit,
    multiplier,
    confirm,
    ...keys
  ] = fields.map(Number);
  const profile = {
    switched: !!switched,
    invert: !!invert,
    step,
    limit,
    multiplier,
    confirm: !!confirm,
    keys,
  };
  if (
    !/^[0-9a-f]{12}$/.test(id) ||
    version !== "1" ||
    !integer(revision, 0, 2147483647) ||
    !valid(profile) ||
    fields.join(" ") !== revision + " " + encode(profile)
  )
    throw Error("Unexpected handheld report. Check the firmware version.");
  return { id, revision, profile };
}

function matches(a: SavedProfile, b: SavedProfile) {
  return (
    a.id === b.id &&
    a.revision === b.revision &&
    encode(a.profile) === encode(b.profile)
  );
}

// Open only for one explicit operation. Never retry a write after a timeout.
export async function transfer(
  port: ConsolePort,
  signal: AbortSignal,
  update?: { base: SavedProfile; profile: Profile },
): Promise<SavedProfile> {
  signal.throwIfAborted();
  await port.open({ baudRate: 115200 });
  const reader = port.readable?.getReader();
  const writer = port.writable?.getWriter();
  const cancel = () => {
    void reader?.cancel().catch(() => {});
    void writer?.abort().catch(() => {});
  };
  signal.addEventListener("abort", cancel);
  const timeout = setTimeout(cancel, 8500);
  const decoder = new TextDecoder();
  let buffer = "";
  async function query(command: string) {
    if (!reader || !writer) throw Error("USB console unavailable.");
    signal.throwIfAborted();
    const token = crypto
      .getRandomValues(new Uint32Array(1))[0]
      .toString(16)
      .padStart(8, "0");
    await writer.write(
      new TextEncoder().encode("RR INPUT " + token + " " + command + "\n"),
    );
    while (true) {
      const { value, done } = await reader.read();
      if (done)
        throw Error(
          "Console disconnected or timed out. Check the USB cable and simulation image.",
        );
      const lines = (buffer + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      buffer = lines.pop()!;
      if (buffer.length > 1024) throw Error("Unexpected console data.");
      for (const line of lines) {
        const text = line.trim();
        if (text === "RR STORAGE_ERROR" || text === "RR INPUT_TEST_FAILED")
          throw Error("Handheld startup check failed. Inspect the console.");
        const report = parseProfile(text, token);
        if (report) return report;
      }
    }
  }
  try {
    // Some USB bridges reset the board on open.
    await new Promise((resolve) => setTimeout(resolve, 1300));
    const current = await query("GET");
    if (!update) return current;
    const { base, profile } = update;
    if (!matches(current, base))
      throw Error("Board or revision changed. Read the handheld again.");
    if (encode(current.profile) === encode(profile)) return current;
    const expected = { ...base, revision: base.revision + 1, profile };
    const reply = await query(
      "SET " + base.id + " 1 " + base.revision + " " + encode(profile),
    );
    if (!matches(reply, expected) || !matches(await query("GET"), expected))
      throw Error("Readback did not match. Read the handheld again.");
    return expected;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
    writer?.releaseLock();
    await port.close();
  }
}
