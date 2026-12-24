// SPDX-License-Identifier: AGPL-3.0-only
import type { DecoderReading, Reading } from "./monitorModel";

export const reports = {
  failed: "Failed",
  changed: "Settings changed",
  review: "Needs review",
  untested: "Untested",
  passed: "Passed",
};
export type Evidence = {
  id: string;
  name: string;
  model: string;
  outOfService: boolean;
  nextInspection?: string;
  profileId: string;
  status: keyof typeof reports;
  clockError: boolean;
  tested?: string;
  changed: string[];
  failed: string[];
};

export const states = {
  attention: "Needs attention",
  review: "Review",
  unbound: "No bench",
  active: "In use",
  ready: "Bench ready",
  unknown: "Unknown",
};
export type Status = keyof typeof states;
export type Assessment = { status: Status; reasons: string[] };

// Advisory only. Neither a passed report nor a green indicator grants control.
export function assess(
  unit: Evidence,
  live: boolean,
  d: DecoderReading | undefined,
  r: Reading | undefined,
  today: string,
): Assessment {
  const faults: string[] = [],
    review: string[] = [],
    activity: string[] = [];
  if (unit.outOfService || d?.outOfService) faults.push("Out of service");
  if (unit.nextInspection && unit.nextInspection <= today)
    review.push("Inspection due " + unit.nextInspection);
  switch (unit.status) {
    case "failed":
      faults.push("Commissioning failed");
      break;
    case "review":
      review.push("Run updated commissioning checks");
      break;
    case "untested":
      review.push("Import a commissioning report");
      break;
    case "changed":
      review.push("Retest changed settings");
      break;
    case "passed":
      break;
    default:
      review.push("Verify commissioning evidence");
  }
  if (r?.emergency) faults.push("Layout emergency stop");
  if (r && !r.connected) faults.push("Layout link down");
  if (r?.owner) activity.push("Layout · " + r.owner);
  else if (r?.speed || r?.target)
    faults.push("Check layout motion without an owner");
  if (d) {
    if (!d.online) faults.push("Bench offline");
    else {
      if (d.storageError) faults.push("Decoder storage fault");
      if (d.trip) faults.push("Decoder tripped");
      if (d.recovery) faults.push("Stop and reclaim after supervision loss");
      if (d.link !== "on")
        faults.push(d.link ? "Radio loss · " + d.link : "Radio link unknown");
      if (d.demand === undefined) faults.push("Telemetry unavailable");
      else if (d.motion !== 1 && d.motion !== 2) faults.push("Motion unknown");
      if (!d.controlState) review.push("Web control unavailable");
      else {
        if (d.uncertain || !["accepted", "inhibited"].includes(d.controlState))
          faults.push("Check controller · " + d.controlState);
        if (!d.synced) review.push("Awaiting decoder settings");
        if (!d.profileId || unit.profileId !== d.profileId)
          review.push("Refresh changed roster settings");
        if (d.speed === undefined && d.demand !== undefined)
          review.push("Speed unknown");
      }
      if (d.owner) activity.push("Bench · " + d.owner);
      else if (d.motion === 2 || d.speed || d.demand)
        faults.push("Check motion without an owner");
      else if (d.controlState === "accepted")
        faults.push("Check control ownership");
      if (d.reservedFor) activity.push("Reserved for " + d.reservedFor);
    }
  }
  const reasons = [...faults];
  if (!live) reasons.push("Waiting for live readings");
  reasons.push(...review);
  if (live && !d) reasons.push("No configured bench");
  reasons.push(...activity);
  const status: Status = faults.length
    ? "attention"
    : !live
      ? "unknown"
      : review.length
        ? "review"
        : activity.length
          ? "active"
          : !d
            ? "unbound"
            : "ready";
  return { status, reasons };
}

// Aggregate only powered units. The saved order determines the lead.
export function consistReadiness(
  ids: string[],
  assessments: Map<string, Assessment>,
) {
  const priorities: Status[] = [
    "attention",
    "unknown",
    "review",
    "unbound",
    "active",
    "ready",
  ];
  const members = ids.map((id) => assessments.get(id)?.status ?? "unknown");
  const status = priorities.find((s) => members.includes(s)) ?? "unknown";
  return {
    status,
    ready: members.filter((s) => s === "ready").length,
    supported: ids.length >= 2 && ids.length <= 4,
  };
}
