// SPDX-License-Identifier: AGPL-3.0-only
import { test } from "node:test";
import assert from "node:assert/strict";
import { assess, consistReadiness } from "../src/readiness.ts";

const unit = { status: "passed", profileId: "A", outOfService: false };
const idle = {
  online: true,
  link: "on",
  demand: 0,
  speed: 0,
  motion: 1,
  controlState: "inhibited",
  profileId: "A",
  synced: true,
};
const date = "2026-12-21";
function status(report = {}, decoder = {}, layout) {
  return assess(
    { ...unit, ...report },
    true,
    { ...idle, ...decoder },
    layout,
    date,
  );
}

test("a bench needs current evidence and a fresh synchronized idle decoder", () => {
  assert.deepEqual(status(), { status: "ready", reasons: [] });
  for (const field of [
    "link",
    "controlState",
    "profileId",
    "synced",
    "demand",
    "speed",
    "motion",
    "online",
  ]) {
    assert.notEqual(status({}, { [field]: undefined }).status, "ready", field);
  }
  for (const changes of [
    { synced: false },
    { profileId: "B" },
    { motion: 0 },
    { motion: 2 },
    { demand: 10 },
    { speed: -1 },
    { controlState: "accepted" },
    { controlState: "stale" },
    { uncertain: true },
    { storageError: true },
    { outOfService: true },
    { link: "replies" },
    { link: "commands" },
    { link: "telemetry" },
    { link: "off" },
    { trip: true },
    { recovery: true },
  ]) {
    assert.notEqual(
      status({}, changes).status,
      "ready",
      JSON.stringify(changes),
    );
  }
  assert.equal(
    assess(unit, true, undefined, undefined, date).status,
    "unbound",
  );
  assert.equal(
    assess(unit, false, undefined, undefined, date).status,
    "unknown",
  );
});

test("commissioning, maintenance and independent layout restrictions stack", () => {
  for (const state of ["review", "changed", "untested"])
    assert.equal(status({ status: state }).status, "review");
  assert.equal(status({ status: "failed" }).status, "attention");
  assert.equal(status({ nextInspection: date }).status, "review");
  assert.equal(status({ nextInspection: "2026-12-22" }).status, "ready");
  const combined = status(
    { nextInspection: date, outOfService: true },
    { trip: true },
    { connected: false, emergency: true },
  );
  assert.equal(combined.status, "attention");
  for (const reason of [
    "Out of service",
    "Decoder tripped",
    "Layout link down",
    "Layout emergency stop",
    "Inspection due " + date,
  ])
    assert.ok(combined.reasons.includes(reason));
});
test("active owners and reserved offers never appear available", () => {
  assert.equal(
    status(
      {},
      { owner: "Handheld", controlState: "accepted", motion: 2, speed: 300 },
    ).status,
    "active",
  );
  assert.equal(status({}, { reservedFor: "Browser" }).status, "active");
  assert.equal(
    status({}, {}, { owner: "Alex", connected: true }).status,
    "active",
  );
  assert.equal(
    status({}, { owner: "Handheld", trip: true }).status,
    "attention",
  );
});

test("a group needs every powered unit, including a missing or faulted rear unit", () => {
  const statuses = new Map([
    ["a", { status: "ready" }],
    ["b", { status: "ready" }],
  ]);
  const group = (...ids) => consistReadiness(ids, statuses);
  assert.deepEqual(group("a", "b"), {
    ready: 2,
    supported: true,
    status: "ready",
  });
  assert.equal(group("a").supported, false);
  assert.equal(group("a", "b", "c", "d", "e").supported, false);
  assert.equal(group("a", "b", "c").status, "unknown");
  statuses.set("c", { status: "unbound" });
  assert.equal(group("a", "b", "c").status, "unbound");
  statuses.set("d", { status: "attention" });
  assert.deepEqual(group("a", "b", "c", "d"), {
    ready: 2,
    status: "attention",
    supported: true,
  });
});
