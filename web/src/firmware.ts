// SPDX-License-Identifier: AGPL-3.0-only
import type { Role } from "./commissioning";

export type Version = {
  role: Role;
  target: "esp32s3" | "esp32c3";
  profile: "pairing" | "wireless";
  app: string;
  protocol: string;
};

const clean = /^[a-f0-9]{40}$/;
const revision = /^(unknown|[a-f0-9]{40}(-dirty)?)$/;
export function parseVersion(line: string): Version | undefined {
  const fields = line.trim().split(" ");
  const [rr, command, format, role, target, profile, app, protocol] = fields;
  if (
    fields.length !== 8 ||
    rr !== "RR" ||
    command !== "VERSION" ||
    format !== "1" ||
    (role !== "1" && role !== "2") ||
    (target !== "esp32s3" && target !== "esp32c3") ||
    (profile !== "pairing" && profile !== "wireless") ||
    !revision.test(app) ||
    !revision.test(protocol)
  )
    return;
  return {
    role: role === "1" ? "decoder" : "throttle",
    target,
    profile,
    app,
    protocol,
  };
}

export function compareVersions(a?: Version, b?: Version) {
  if (!a || !b) return "Waiting for both reports";
  if (a.role === b.role) return "Select one decoder and one handheld";
  if (a.profile !== b.profile) return "Different image profiles";
  if (![a.app, b.app, a.protocol, b.protocol].every((r) => clean.test(r)))
    return "Unconfirmed build · unknown or modified source";
  if (a.protocol !== b.protocol) return "Protocol revisions differ";
  return "Matching profile and protocol revision";
}
