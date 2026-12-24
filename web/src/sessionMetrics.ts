// SPDX-License-Identifier: AGPL-3.0-only
import type { SessionFinances } from "./finance";

type Snapshot = Pick<SessionFinances, "railroad"> & {
  seconds: number;
  deliveries: number;
  moves: number;
};
type Account = Snapshot["railroad"][number];
type Value = bigint | undefined;

function divide(value: bigint, count: number): Value {
  if (count <= 0) return undefined;
  const n = BigInt(count);
  return (value + (value < 0n ? -1n : 1n) * (n / 2n)) / n;
}

function format(value: Value, decimals: boolean, signed = false) {
  if (value === undefined) return "—";
  const sign = value < 0n ? "-" : signed && value > 0n ? "+" : "";
  const digits = (value < 0n ? -value : value)
    .toString()
    .padStart(decimals ? 3 : 1, "0");
  return (
    sign + (decimals ? digits.slice(0, -2) + "." + digits.slice(-2) : digits)
  );
}

function metric(label: string, a: Value, b: Value, decimals = false) {
  const delta = a === undefined || b === undefined ? undefined : b - a;
  return [
    label,
    format(a, decimals),
    format(b, decimals),
    format(delta, decimals, true),
  ];
}

export function hourly(s: Pick<Snapshot, "seconds" | "deliveries">) {
  return divide(BigInt(s.deliveries) * 360000n, s.seconds);
}

export function workRows(a: Snapshot, b: Snapshot) {
  return [
    metric("Moves", BigInt(a.moves), BigInt(b.moves)),
    metric("Deliveries", BigInt(a.deliveries), BigInt(b.deliveries)),
    metric("Deliveries / hour", hourly(a), hourly(b), true),
  ];
}

// PostgreSQL returns fixed two-place credits. Keep the entire calculation in cents.
function cents(amount: string) {
  const [whole, fraction = ""] = amount.split(".");
  return BigInt(whole + fraction.padEnd(2, "0"));
}
function perLoad(row?: Account) {
  return row && divide(cents(row.profit), row.deliveries);
}

export function accountGroups(a: Snapshot, b: Snapshot) {
  const first = new Map(a.railroad.map((r) => [r.economyId, r]));
  const second = new Map(b.railroad.map((r) => [r.economyId, r]));
  return Array.from(new Map([...first, ...second]), ([id, account]) => {
    const x = first.get(id);
    const y = second.get(id);
    const money = (
      label: string,
      key: "revenue" | "deliveryCost" | "expenses" | "profit",
    ) => metric(label, x && cents(x[key]), y && cents(y[key]), true);
    return {
      id,
      name: account.name,
      rows: [
        metric(
          "Tracked deliveries",
          x && BigInt(x.deliveries),
          y && BigInt(y.deliveries),
        ),
        money("Freight revenue", "revenue"),
        money("Delivery costs", "deliveryCost"),
        money("Other expenses", "expenses"),
        money("Operating profit", "profit"),
        metric("Profit / delivery", perLoad(x), perLoad(y), true),
      ],
    };
  });
}
