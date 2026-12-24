// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef, useState } from "react";
import { label, locationName, type Layout } from "./layoutModel";
import type { Equipment } from "./main";
import {
  comparePassage,
  membershipIndex,
  suggestConsist,
  suggestionText,
  type Suggestion,
  type TagMatch,
} from "./rfidReview";
import { useChanges } from "./live";
import { request } from "./request";
import { Button, PageHeading, RefreshButton } from "./ui";

type Passage = {
  simulatedRoute: string | null;
  report: {
    passageId: string;
    observedAt: string;
    reader: string;
    checkpoint: string;
    reads: string[];
  };
  matches: Record<string, TagMatch>;
  place: string;
  receivedAt: string;
  actor: string;
};
export type Registry = {
  tags: Record<string, string>;
  checkpoints: { id: string; reader: string; locationId: string | null }[];
  passages: Passage[];
};

const version = (c: Layout["consists"][number]) => c.id + "/" + c.revision;

function ConsistReview({
  suggestion,
  entry,
  layout,
  names,
}: {
  suggestion: Suggestion;
  entry: Passage;
  layout: Layout;
  names: Map<string, string>;
}) {
  const { suggested, candidates } = suggestion;
  // Freeze the comparison on open. Live updates must never switch a review.
  const [selection, select] = useState(() =>
    suggested ? version(suggested.consist) : "",
  );
  const counts = new Map(candidates.map((c) => [c.consist.id, c.count]));
  const consist = layout.consists.find((c) => version(c) === selection);
  const review =
    consist &&
    comparePassage(consist.members, entry.report.reads, entry.matches);
  const name = (id: string) => names.get(id) ?? id;
  return (
    <div className="my-3 grid min-w-0 gap-2 rounded-md bg-slate-50 p-3">
      {candidates.length > 1 && (
        <p className="text-sm">
          This passage includes members of multiple current consists. Compare
          the matching counts below.
        </p>
      )}
      {suggested?.count === 1 && (
        <p className="text-sm">
          Only one member matched. Check the remaining equipment before
          identifying the train.
        </p>
      )}
      {layout.consists.length ? (
        <label>
          Compare with current consist
          <select
            className="w-full min-w-0"
            value={consist ? selection : ""}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Choose a consist</option>
            {layout.consists.map((c) => (
              <option key={c.id} value={version(c)}>
                {c.name} · {counts.get(c.id) ?? 0} of {c.members.length}{" "}
                observed
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>Add a consist on the Consists page to compare equipment.</p>
      )}
      {suggested && selection !== version(suggested.consist) && (
        <Button onClick={() => select(version(suggested.consist))}>
          Compare with {suggested.consist.name}
        </Button>
      )}
      {selection && !consist && (
        <p role="status">
          The selected consist changed or was disbanded. Choose again to
          compare.
        </p>
      )}
      {consist && review && (
        <div aria-live="polite" className="grid gap-2 text-sm">
          <strong>
            {review.observed.length} of {consist.members.length} expected units
            observed
          </strong>
          <div>
            Unobserved ({review.unobserved.length}) ·{" "}
            {review.unobserved.map(name).join(", ") || "None"}
          </div>
          <div>
            Unexpected ({review.unexpected.length}) ·{" "}
            {review.unexpected.map((m) => m.label).join(", ") || "None"}
          </div>
          <div>
            Unknown tags ({review.unknown.length}) ·{" "}
            {review.unknown.join(", ") || "None"}
          </div>
          {review.observed.length > 0 && (
            <div>Observed · {review.observed.map(name).join(", ")}</div>
          )}
          <p>
            Compared with current membership, revision {consist.revision}.
            Missed reads are possible. This cannot confirm coupling or
            clearance.
          </p>
        </div>
      )}
    </div>
  );
}

function Sighting({
  membership,
  entry,
  layout,
  names,
}: {
  membership: ReturnType<typeof membershipIndex>;
  entry: Passage;
  layout: Layout;
  names: Map<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const { report, matches } = entry;
  const suggestion = suggestConsist(membership, report.reads, matches);
  const delay = Math.floor(
    (Date.parse(entry.receivedAt) - Date.parse(report.observedAt)) / 1000,
  );
  const counts = new Map<string, number>();
  for (const tag of report.reads) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="border-t border-slate-200 py-3 wrap-anywhere"
    >
      <summary className="cursor-pointer">
        <strong>{entry.place}</strong> · {report.checkpoint} ·{" "}
        {new Date(report.observedAt).toLocaleString()}
        <div className="text-sm">
          {report.reader} ·{" "}
          {entry.simulatedRoute && (
            <>Layout train · {entry.simulatedRoute} · </>
          )}{" "}
          {delay > 0 ? "Received " + delay + " s later" : "Received within 1 s"}
        </div>
        <div className="text-sm">
          {report.reads.length} reads · {counts.size} distinct ·{" "}
          {counts.size - Object.keys(matches).length} unknown
        </div>
        {!!layout.consists.length && (
          <div className="mt-1 text-sm font-semibold">
            {suggestionText(suggestion)}
          </div>
        )}
      </summary>
      {open && (
        <ConsistReview
          suggestion={suggestion}
          entry={entry}
          layout={layout}
          names={names}
        />
      )}
      <ul className="divide-y divide-slate-200">
        {Array.from(counts, ([tag, n]) => {
          const match = matches[tag];
          const location =
            match &&
            layout.positions.find((p) => p.equipmentId === match.equipmentId)
              ?.locationId;
          return (
            <li key={tag} className="py-2">
              <code>{tag}</code> × {n} ·{" "}
              <strong>{match?.label ?? "Unknown tag"}</strong>
              {match && (
                <div className="text-sm">
                  Current roster location ·{" "}
                  {location ? locationName(layout, location) : "Unrecorded"}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-sm">
        Reader {report.reader} ·{" "}
        {entry.simulatedRoute ? "Placed by" : "Imported by"} {entry.actor} on{" "}
        {new Date(entry.receivedAt).toLocaleString()}
      </p>
      <p className="text-sm">
        Read order · {report.reads.join(" → ") || "No reads"}
      </p>
    </details>
  );
}

export function RFID({
  equipment,
  layout,
  refreshLayout,
  admin,
}: {
  equipment: Equipment[];
  layout: Layout;
  refreshLayout: () => Promise<void>;
  admin: boolean;
}) {
  const [data, setData] = useState<Registry>();
  const [id, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, status] = useState("");
  const [error, fail] = useState("");
  const [paused, pause] = useState(false);
  const [feedError, setFeedError] = useState(false);
  const sequence = useRef(0);
  async function readRegistry() {
    const seq = ++sequence.current;
    try {
      const next = await request<Registry>("rfid");
      if (seq === sequence.current) {
        setData(next);
        setFeedError(false);
      }
    } catch {
      if (seq === sequence.current) setFeedError(true);
    }
  }
  useChanges(["rfid"], () => void readRegistry(), busy || paused);
  async function refresh(action?: () => Promise<string>) {
    ++sequence.current;
    setBusy(true);
    fail("");
    status("");
    try {
      if (action) status(await action());
      await readRegistry();
    } catch (e) {
      fail(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const membership = useMemo(
    () => membershipIndex(layout.consists),
    [layout.consists],
  );
  const names = new Map(equipment.map((e) => [e.id, label(e)]));
  const previous = data?.tags[id] ?? "";
  return (
    <>
      <PageHeading
        title="RFID checkpoints"
        description="Simulated sightings only. Reads can be missed or repeated. They never move equipment or confirm track clearance."
      >
        <RefreshButton
          disabled={busy}
          onClick={() => {
            void refreshLayout();
            void refresh();
          }}
        />
      </PageHeading>
      {feedError && (
        <p role="alert">Passage updates unavailable. Refresh to retry.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {data && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,2fr)_minmax(0,3fr)]">
          <div className="grid min-w-0 gap-4">
            <section>
              <h2>Checkpoints</h2>
              {data.checkpoints.map((c) => (
                <p className="wrap-anywhere" key={c.id}>
                  <strong>{c.id}</strong> · {c.reader} ·{" "}
                  {c.locationId
                    ? locationName(layout, c.locationId)
                    : "Location removed"}
                </p>
              ))}
              {!data.checkpoints.length && <p>No checkpoints registered.</p>}
              {admin &&
                (layout.locations.length ? (
                  <form
                    className="mt-3 grid gap-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const body = Object.fromEntries(
                        new FormData(e.currentTarget),
                      );
                      void refresh(() =>
                        request<string>("rfid/checkpoints", body),
                      );
                    }}
                  >
                    <label>
                      Checkpoint ID
                      <input
                        required
                        name="id"
                        pattern="[a-z0-9][a-z0-9\-]{0,47}"
                        placeholder="west-yard"
                      />
                    </label>
                    <label>
                      Reader ID
                      <input
                        required
                        name="reader"
                        pattern="[a-z0-9][a-z0-9\-]{0,47}"
                        placeholder="reader-1"
                      />
                    </label>
                    <label>
                      Location
                      <select required name="locationId" defaultValue="">
                        <option value="">Choose location</option>
                        {layout.locations.map((l) => (
                          <option key={l.id} value={l.id}>
                            {
                              layout.layouts.find((n) => n.id === l.layoutId)
                                ?.name
                            }{" "}
                            · {l.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button type="submit" disabled={busy}>
                      Register checkpoint
                    </Button>
                  </form>
                ) : (
                  <p>Add a location in Track layout first.</p>
                ))}
            </section>
            {admin && (
              <section>
                <h2>Equipment tags</h2>
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const tag = String(
                      new FormData(e.currentTarget).get("tag"),
                    ).toUpperCase();
                    void refresh(() =>
                      request<string>(
                        "rfid/tags",
                        { equipmentId: id, previous, tag },
                        "PUT",
                      ),
                    );
                  }}
                >
                  <label>
                    Equipment
                    <select
                      required
                      value={id}
                      onChange={(e) => select(e.target.value)}
                    >
                      <option value="">Choose equipment</option>
                      {equipment.map((e) => (
                        <option key={e.id} value={e.id}>
                          {label(e)} {data.tags[e.id]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {previous && (
                    <p className="wrap-anywhere">Assigned · {previous}</p>
                  )}
                  <label>
                    New tag (hex pairs)
                    <input
                      key={id + previous}
                      name="tag"
                      required
                      pattern="([a-fA-F0-9]{2}){1,32}"
                      placeholder="00A1"
                    />
                  </label>
                  <Button type="submit" disabled={busy || !id}>
                    {previous ? "Replace tag" : "Assign tag"}
                  </Button>
                  {previous && (
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void refresh(() =>
                          request<string>(
                            "rfid/tags",
                            { equipmentId: id, previous, tag: "" },
                            "PUT",
                          ),
                        )
                      }
                    >
                      Remove tag
                    </Button>
                  )}
                </form>
              </section>
            )}
          </div>
          <section className="min-w-0">
            <h2>Simulated passages</h2>
            <p>
              Register the checkpoint and tags, then run the virtual reader or
              import a JSON file.
            </p>
            <label className="my-4 block">
              Import passage
              <input
                className="w-full min-w-0"
                type="file"
                accept=".json,application/json"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file)
                    void refresh(async () => {
                      if (file.size > 16384)
                        throw Error("File exceeds 16 KiB.");
                      const payload = JSON.parse(await file.text());
                      if (
                        !payload ||
                        typeof payload !== "object" ||
                        Array.isArray(payload)
                      )
                        throw Error("Expected a JSON object.");
                      return request<string>("rfid/passages", payload);
                    });
                }}
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3>Last 50 passages</h3>
              <Button
                disabled={busy}
                onClick={() => {
                  ++sequence.current;
                  if (paused) void readRegistry();
                  pause(!paused);
                }}
              >
                {paused ? "Resume updates" : "Pause updates"}
              </Button>
            </div>
            <p className="text-sm">
              {paused
                ? "Automatic updates paused. Readers can still report passages."
                : "Suggestions use distinct equipment in current consists. Expand a passage to review or choose another consist."}
            </p>
            {!data.passages.length && <p>No simulated passages yet.</p>}
            {data.passages.map((entry) => (
              <Sighting
                membership={membership}
                key={entry.report.passageId}
                entry={entry}
                names={names}
                layout={layout}
              />
            ))}
          </section>
        </div>
      )}
    </>
  );
}
