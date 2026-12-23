// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react";
import { readVersion, type Serial, type Role } from "./commissioning";
import { parseVersion, compareVersions, type Version } from "./firmware";
import { Button } from "./ui";

const labels = { decoder: "Decoder", throttle: "Handheld" };
const roles = ["decoder", "throttle"] as const;
const demos = {
  decoder:
    "RR VERSION 1 1 esp32c3 pairing " + "a".repeat(40) + " " + "c".repeat(40),
  throttle:
    "RR VERSION 1 2 esp32s3 pairing " + "b".repeat(40) + " " + "c".repeat(40),
};

export function Firmware() {
  const serial = (navigator as Navigator & { serial?: Serial }).serial;
  const [reports, setReports] = useState({ decoder: "", throttle: "" });
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<Role>();
  const [error, setError] = useState("");
  const run = useRef<AbortController | null>(null);
  useEffect(() => () => run.current?.abort(), []);
  const values = demo ? demos : reports;
  const versions = {
    decoder: parseVersion(values.decoder),
    throttle: parseVersion(values.throttle),
  };
  const mismatch = roles.some(
    (role) => versions[role] && versions[role]?.role !== role,
  );

  async function read(role: Role) {
    if (!serial || busy) return;
    setBusy(role);
    setError("");
    setReports((prev) => ({ ...prev, [role]: "" }));
    const controller = new AbortController();
    run.current = controller;
    try {
      const port = await serial.requestPort();
      const line = await readVersion(
        port,
        (s) => (parseVersion(s) ? s.trim() : undefined),
        controller.signal,
      );
      setReports((prev) => ({ ...prev, [role]: line }));
    } catch (e) {
      if ((e as Error).name !== "NotFoundError") setError((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      <section className="min-w-0 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Installed firmware</h2>
          <Button
            disabled={!!busy}
            onClick={() => {
              setDemo(!demo);
              setError("");
            }}
          >
            {demo ? "Exit example" : "Try example"}
          </Button>
        </div>
        {demo ? (
          <p className="my-3 bg-amber-50 p-3 font-semibold">
            Example only · Synthetic versions on two different chips
          </p>
        ) : (
          <p>
            Stop both devices and disconnect motor and track power. Opening a
            console can reset the board. Read each pairing or wireless image
            over USB, or paste its RR VERSION line from the 115200 baud console.
          </p>
        )}
        <div className="my-4 grid gap-5 md:grid-cols-2">
          {roles.map((role) => {
            const v = versions[role];
            return (
              <div key={role} className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3>{labels[role]}</h3>
                  {serial && !demo && (
                    <Button disabled={!!busy} onClick={() => void read(role)}>
                      {busy === role
                        ? "Reading…"
                        : "Read " + labels[role].toLowerCase()}
                    </Button>
                  )}
                </div>
                {!demo && (
                  <input
                    className="w-full font-mono text-sm"
                    aria-label={labels[role] + " version report"}
                    placeholder="RR VERSION …"
                    maxLength={180}
                    disabled={!!busy}
                    value={reports[role]}
                    onChange={(e) => {
                      setError("");
                      setReports({ ...reports, [role]: e.target.value });
                    }}
                  />
                )}
                {values[role] && !v && (
                  <p role="alert">
                    Unknown report. Paste one complete format 1 line.
                  </p>
                )}
                {v && (
                  <dl className="my-3 grid gap-2">
                    <div>
                      <dt className="meta">Reported image</dt>
                      <dd>
                        {labels[v.role]} · {v.target.toUpperCase()} ·{" "}
                        {v.profile}
                      </dd>
                    </div>
                    <div>
                      <dt className="meta">Application commit</dt>
                      <dd className="break-all font-mono text-sm">{v.app}</dd>
                    </div>
                    <div>
                      <dt className="meta">Protocol commit</dt>
                      <dd className="break-all font-mono text-sm">
                        {v.protocol}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            );
          })}
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="border-t border-stone-200 pt-3" role="status">
          <strong>
            {mismatch
              ? "Wrong device role · Check the selected ports"
              : compareVersions(versions.decoder, versions.throttle)}
          </strong>
          <p className="meta">
            Both roles need the same profile and a matching clean protocol
            build. Each has its own application revision. Check pairing and
            radio operation separately.
          </p>
        </div>
      </section>
      {!demo && (
        <UpdateGuide
          key={reports.decoder + "|" + reports.throttle}
          versions={versions}
        />
      )}
    </>
  );
}

function UpdateGuide({
  versions,
}: {
  versions: Record<Role, Version | undefined>;
}) {
  const [role, setRole] = useState<Role>("decoder");
  const [chip, setChip] = useState("");
  const [profile, setProfile] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const installed = versions[role];
  const mismatch =
    installed &&
    (installed.role !== role || (chip && installed.target !== chip));
  const build = "build-" + chip + "-" + profile;
  return (
    <section className="min-w-0 [overflow-wrap:anywhere]">
      <h2>USB update guide</h2>
      <p>
        Use one isolated test board at a time. Confirm the exact chip on the
        board. Save both identities in Board setup first. This guide prepares
        commands for an existing installation with a matching bootloader and
        partition table.
      </p>
      <div className="my-4 grid gap-3 sm:grid-cols-3">
        <label>
          Device
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as Role);
              setChip("");
              setProfile("");
              setConfirmed(false);
            }}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {labels[r]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chip
          <select
            value={chip}
            onChange={(e) => {
              setChip(e.target.value);
              setConfirmed(false);
            }}
          >
            <option value="">Select chip</option>
            <option value="esp32c3">ESP32-C3</option>
            <option value="esp32s3">ESP32-S3</option>
          </select>
        </label>
        <label>
          Image
          <select
            value={profile}
            onChange={(e) => {
              setProfile(e.target.value);
              setConfirmed(false);
            }}
          >
            <option value="">Select image</option>
            <option value="pairing">Pairing diagnostic</option>
            <option value="wireless">Wireless simulation</option>
          </select>
        </label>
      </div>
      {mismatch ? (
        <p role="alert">
          The selected role or chip conflicts with the installed report. Recheck
          the board.
        </p>
      ) : (
        chip &&
        profile && (
          <>
            <h3>1. Build and check revisions</h3>
            <p>
              In the ESP-IDF environment, run from the {role} repository with
              the pinned protocol checkout alongside it. Stop if the revision
              check fails or either checkout has local changes.
            </p>
            <pre className="my-3 whitespace-pre-wrap rounded bg-slate-800 p-4 text-sm text-white">
              {'git status --short\ngit -C ../protocol status --short\ntest "$(git -C ../protocol rev-parse HEAD)" = "$(cat protocol.rev)" &&\n  RAILRUNTIME_PROTOCOL=../protocol test/build.sh ' +
                chip +
                " " +
                profile}
            </pre>
            <h3>2. Review storage before writing</h3>
            <p>
              Older 103-byte pairing records cannot be loaded by images using
              the combined 111-byte record. Stop if the storage revision is
              unknown. Never erase or restore NVS to bypass this check.{" "}
              {profile === "wireless" &&
                "Wireless simulation requires an existing verified pair."}
            </p>
            <label className="my-3 flex items-center gap-2">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              I checked the target, storage and partition layout. Show the
              manual update command.
            </label>
            {confirmed && (
              <>
                <p>
                  Close serial viewers. Replace PORT with the actual USB path.
                  This overwrites the application on the selected board.
                </p>
                <pre className="my-3 whitespace-pre-wrap rounded bg-slate-800 p-4 text-sm text-white">
                  ESPPORT=PORT ninja -C {build} app-flash
                </pre>
                <h3>3. Check after restart</h3>
                <p>
                  Read both versions again. Compare the application commit to{" "}
                  <code>git rev-parse HEAD</code> in each repository and the
                  protocol commit to <code>protocol.rev</code>. Check identity
                  retention with the pairing image. Test the wireless image with
                  motors disconnected.
                </p>
              </>
            )}
          </>
        )
      )}
    </section>
  );
}
