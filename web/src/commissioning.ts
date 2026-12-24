// SPDX-License-Identifier: AGPL-3.0-only
export type Role = "decoder" | "throttle";
type Identity = { id: string; address: string };
export type Identities = Record<Role, Identity>;
export type Board = Identity & { role: Role; peer: string; verified: boolean };
export type Pair = [Board, Board];

function validAddress(address: string) {
  return (
    /^[a-f0-9]{12}$/.test(address) &&
    address !== "000000000000" &&
    (parseInt(address.slice(0, 2), 16) & 1) === 0
  );
}

export function parseInfo(line: string): Board | undefined {
  const match =
    /^RR INFO ([12]) ([A-Z2-7]{12}) ([a-f0-9]{12}) (-|[A-Z2-7]{12}) ([01])$/.exec(
      line.trim(),
    );
  if (!match || !validAddress(match[3])) return;
  const [, role, id, address, peer, verified] = match;
  return {
    role: role === "1" ? "decoder" : "throttle",
    id,
    address,
    peer,
    verified: verified === "1",
  };
}

export function parseFile(text: string): Identities {
  const data = JSON.parse(text);
  const invalid = new Error(
    "Choose a pair.json identity file from the pairing utility.",
  );
  if (!data || Object.keys(data).length !== 2) throw invalid;
  for (const d of [data.decoder, data.throttle]) {
    if (
      !d ||
      Object.keys(d).length !== 2 ||
      typeof d.id !== "string" ||
      !/^[A-Z2-7]{12}$/.test(d.id) ||
      typeof d.address !== "string" ||
      !validAddress(d.address)
    )
      throw invalid;
  }
  if (
    data.decoder.id === data.throttle.id ||
    data.decoder.address === data.throttle.address
  )
    throw invalid;
  return data;
}

export function assess([a, b]: Pair, expected?: Identities) {
  if (a.role === b.role || a.id === b.id || a.address === b.address)
    return {
      title: "Duplicate device or role",
      hint: "Select one decoder and one throttle with distinct IDs and addresses.",
    };
  const ids = {} as Identities;
  for (const d of [a, b]) {
    ids[d.role] = { id: d.id, address: d.address };
    const saved = expected?.[d.role];
    if (saved && (saved.id !== d.id || saved.address !== d.address))
      return {
        title: "Identity mismatch",
        hint:
          "Check the " +
          d.role +
          " and its station address against the saved file before changing anything.",
      };
  }
  if (a.peer === "-" && b.peer === "-" && !a.verified && !b.verified)
    return {
      ids,
      title: "Both boards unpaired",
      hint: "Save the identities and compare them at the wired pairing prompt.",
    };
  if (a.peer === "-" || b.peer === "-")
    return {
      title: "Incomplete binding",
      hint: "Inspect both consoles. Revoke any saved side before pairing again.",
    };
  if (a.peer !== b.id || b.peer !== a.id)
    return {
      title: "Peer mismatch",
      hint: "These devices report different partners. Check the ports and peer IDs.",
    };
  if (!a.verified || !b.verified)
    return {
      title: "Waiting for verification",
      hint:
        "No live report from " +
        [a, b]
          .filter((d) => !d.verified)
          .map((d) => d.role)
          .join(" or ") +
        ". Check radio power and retry.",
    };
  return {
    ids,
    title: "Both peers verified",
    hint: "Both boards reported reciprocal IDs and live verification during this check. Power-cycle each board and repeat with the saved identities.",
  };
}

// Web Serial is optional. Keep this adapter limited to read-only diagnostic queries.
export type ConsolePort = {
  open(options: { baudRate: number }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  close(): Promise<void>;
};
export type Serial = { requestPort(): Promise<ConsolePort> };

function observe<T>(
  port: ConsolePort,
  command: "RR INFO" | "RR VERSION",
  parse: (line: string) => T | undefined,
) {
  if (!port.readable || !port.writable) throw new Error("Console unavailable.");
  const reader = port.readable.getReader();
  const writer = port.writable.getWriter();
  const decoder = new TextDecoder();
  let buffer = "";
  let board: T | undefined;
  let error: Error | undefined;
  const stream = (async () => {
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        const lines = (
          buffer + decoder.decode(result.value, { stream: true })
        ).split("\n");
        buffer = lines.pop()!.slice(-256);
        for (const line of lines) {
          if (line.trim() === "RR STORAGE_ERROR") {
            error = new Error(
              "Storage error. Inspect the console before continuing.",
            );
          }
          const info = parse(line);
          if (info) board = info;
        }
      }
    } catch {
      /* Report disconnection below without displaying raw serial data. */
    }
    error ??= new Error("Console disconnected. Check the USB cable.");
  })();
  return {
    async query(signal: AbortSignal): Promise<T> {
      signal.throwIfAborted();
      if (error) throw error;
      board = undefined;
      await writer.write(new TextEncoder().encode(command + "\n"));
      for (let i = 0; i < 15; i++) {
        signal.throwIfAborted();
        if (error) throw error;
        if (board) return board;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      throw new Error(
        command === "RR INFO"
          ? "No identity response. Check the pairing image and 115200 baud console."
          : "No version response. Check the image and console or paste the boot report.",
      );
    },
    async close() {
      writer.releaseLock();
      await reader.cancel().catch(() => {});
      await stream;
      reader.releaseLock();
    },
  };
}

export async function readVersion<T>(
  port: ConsolePort,
  parse: (line: string) => T | undefined,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  await port.open({ baudRate: 115200 });
  try {
    const reader = observe(port, "RR VERSION", parse);
    try {
      await settle(signal);
      return await reader.query(signal);
    } finally {
      await reader.close();
    }
  } finally {
    await port.close();
  }
}

async function settle(signal: AbortSignal) {
  for (let i = 0; i < 40; i++) {
    signal.throwIfAborted();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

export async function inspectPorts(
  a: ConsolePort,
  b: ConsolePort,
  signal: AbortSignal,
): Promise<Pair> {
  if (a === b) throw new Error("Select two different ports.");
  const opened: ConsolePort[] = [];
  const readers: ReturnType<typeof observe<Board>>[] = [];
  try {
    for (const port of [a, b]) {
      signal.throwIfAborted();
      await port.open({ baudRate: 115200 });
      opened.push(port);
      readers.push(observe(port, "RR INFO", parseInfo));
    }
    // Discard boot announcements. Keep both consoles open during radio probes.
    await settle(signal);
    const deadline = Date.now() + 10000;
    let ids: Identities | undefined;
    while (true) {
      const [left, right] = await Promise.allSettled(
        readers.map((r) => r.query(signal)),
      );
      if (left.status === "rejected") throw left.reason;
      if (right.status === "rejected") throw right.reason;
      const pair: Pair = [left.value, right.value];
      const [d, t] =
        left.value.role === "decoder" ? pair : [right.value, left.value];
      if (
        ids &&
        (ids.decoder.id !== d.id ||
          ids.throttle.id !== t.id ||
          ids.decoder.address !== d.address ||
          ids.throttle.address !== t.address ||
          d.role !== "decoder" ||
          t.role !== "throttle")
      )
        throw new Error("Identity changed during check. Inspect both boards.");
      if (
        d.role === t.role ||
        d.peer !== t.id ||
        t.peer !== d.id ||
        (d.verified && t.verified) ||
        Date.now() >= deadline
      )
        return pair;
      ids = { decoder: d, throttle: t };
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  } catch (e) {
    if (signal.aborted) throw new Error("Check cancelled.");
    throw e;
  } finally {
    await Promise.allSettled(readers.map((reader) => reader.close()));
    await Promise.all(opened.map((port) => port.close()));
  }
}
