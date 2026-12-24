// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { accountGroups, workRows } from "../src/sessionMetrics.ts";

const freight = {
  name: "Central",
  economyId: "main",
  deliveries: 2,
  revenue: "51.00",
  deliveryCost: "8.50",
  expenses: "7.20",
  profit: "35.30",
};

test("hourly throughput uses elapsed time and skips sub-second runs", () => {
  const a = { deliveries: 2, moves: 3, seconds: 1800 };
  const b = { ...a, seconds: 3600 };
  assert.deepEqual(workRows(a, b)[2], [
    "Deliveries / hour",
    "4.00",
    "2.00",
    "-2.00",
  ]);
  assert.deepEqual(workRows(a, { ...b, seconds: 0 })[2].slice(2), ["—", "—"]);
});

test("same-named economies stay separate and absent accounts have no delta", () => {
  const other = { ...freight, economyId: "other" };
  const shop = { ...freight, deliveries: 0, profit: "-1.25" };
  const [main, extra] = accountGroups(
    { railroad: [freight] },
    { railroad: [other, shop] },
  );
  assert.deepEqual(main.rows[4], [
    "Operating profit",
    "35.30",
    "-1.25",
    "-36.55",
  ]);
  assert.deepEqual(main.rows[5], ["Profit / delivery", "17.65", "—", "—"]);
  assert.deepEqual(extra.rows[4], ["Operating profit", "—", "35.30", "—"]);
});

test("negative half cents round away from zero and large totals retain cents", () => {
  const snapshot = (profit) => ({ railroad: [{ ...freight, profit }] });
  const [group] = accountGroups(
    snapshot("-0.01"),
    snapshot("900719925474099.91"),
  );
  assert.equal(group.rows[5][1], "-0.01");
  assert.equal(group.rows[4][3], "+900719925474099.92");
});
