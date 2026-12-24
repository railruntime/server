import { Button, RefreshButton, PageHeading } from "./ui";
import { useState } from "react";
import { ArrowUp, ArrowDown, X } from "lucide-react";
import type { Equipment } from "./main";
import { label, locationName, type Layout, type Consist } from "./layout";
import { request } from "./request";

import { GroupStatus, powered } from "./consistBench";
import { ReadinessLabel, type FleetStatus } from "./fleetFrame";
type Props = {
  fleet: FleetStatus;
  layout: Layout;
  equipment: Equipment[];
  refresh: () => Promise<void>;
};
export function Consists({ fleet, layout, equipment, refresh }: Props) {
  const [draft, setDraft] = useState<Consist>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const items = new Map(equipment.map((e) => [e.id, e]));
  const positions = new Map(
    layout.positions.map((p) => [p.equipmentId, p.locationId]),
  );
  const place = (id: string) => locationName(layout, positions.get(id) ?? "");
  const describe = (id: string) => {
    const item = items.get(id);
    return item
      ? label(item) + (item.outOfService ? " · Out of service" : "")
      : "Missing equipment";
  };
  const assigned = new Set(
    layout.consists.filter((c) => c.id !== draft?.id).flatMap((c) => c.members),
  );
  const available = equipment.filter(
    (e) =>
      !e.outOfService && !assigned.has(e.id) && !draft?.members.includes(e.id),
  );
  function edit(train?: Consist) {
    setDraft(train);
    setMessage("");
    setError("");
    window.scrollTo(0, 0);
  }
  function tune(id: string, changes: { trim?: number; reversed?: boolean }) {
    if (!draft) return;
    const current = draft.drive?.[id] ?? { trim: 0, reversed: false };
    setDraft({
      ...draft,
      drive: { ...draft.drive, [id]: { ...current, ...changes } },
    });
  }
  function reorder(index: number, offset: number) {
    if (!draft) return;
    const members = [...draft.members];
    const [member] = members.splice(index, 1);
    if (offset) members.splice(index + offset, 0, member);
    setDraft({ ...draft, members });
  }
  async function save(
    path: string,
    method: string,
    body: object,
    success: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await request("consists" + path, body, method);
      await refresh();
      setDraft(undefined);
      setMessage(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      window.scrollTo(0, 0);
    }
  }
  return (
    <>
      <PageHeading
        title="Consists"
        description="Group equipment in order from front to rear. A move records the same location for every member without sending commands to trains."
      />
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {draft ? (
        <section>
          <h2>{draft.id ? "Edit consist" : "New consist"}</h2>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void save(
                draft.id ? "/" + draft.id : "",
                draft.id ? "PUT" : "POST",
                {
                  name: draft.name,
                  members: draft.members,
                  drive: Object.fromEntries(
                    Object.entries(draft.drive ?? {}).filter(
                      ([id]) =>
                        draft.members.includes(id) &&
                        items.get(id)?.kind === "Locomotive",
                    ),
                  ),
                  revision: draft.revision,
                },
                "Saved " + draft.name + ".",
              );
            }}
          >
            <label>
              Consist name
              <input
                required
                maxLength={80}
                placeholder="Local Freight 101"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </label>
            <label>
              Add equipment
              <select
                value=""
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    members: [...draft.members, e.target.value],
                  })
                }
              >
                <option disabled value="">
                  {available.length
                    ? "Select a locomotive or car"
                    : "No unassigned equipment"}
                </option>
                {available.map((e) => (
                  <option
                    key={e.id}
                    value={e.id}
                    disabled={
                      draft.members.length > 0 &&
                      positions.get(e.id) !== positions.get(draft.members[0])
                    }
                  >
                    {label(e)} · {place(e.id)} · {e.id.slice(0, 6)}
                  </option>
                ))}
              </select>
            </label>
            <div className="meta">
              Members must share the same recorded location. Use Movements to
              update individual locations first.
            </div>
            <p className="text-sm">
              The first locomotive runs the function buttons. Set each engine’s
              facing and speed adjustment for the simulated throttle. Trim
              scales speed by up to 20% in either direction.
            </p>
            <ol className="trainList">
              {draft.members.map((id, i) => (
                <li className="item" key={id}>
                  <div>
                    {i + 1}. {describe(id)}
                    <div className="meta">
                      {place(id)} · {id.slice(0, 6)}
                    </div>
                    {items.get(id)?.kind === "Locomotive" && (
                      <div className="flex flex-wrap gap-3 mt-2">
                        <label>
                          Facing
                          <select
                            aria-label={"Facing " + describe(id)}
                            value={
                              draft.drive?.[id]?.reversed ? "rear" : "front"
                            }
                            onChange={(e) =>
                              tune(id, { reversed: e.target.value === "rear" })
                            }
                          >
                            <option value="front">Front</option>
                            <option value="rear">Rear</option>
                          </select>
                        </label>
                        <label>
                          Trim (%)
                          <input
                            aria-label={"Trim " + describe(id)}
                            style={{ width: "6rem" }}
                            type="number"
                            min={-20}
                            max={20}
                            step={1}
                            required
                            value={
                              Number.isNaN(draft.drive?.[id]?.trim)
                                ? ""
                                : (draft.drive?.[id]?.trim ?? 0)
                            }
                            onChange={(e) =>
                              tune(id, { trim: e.target.valueAsNumber })
                            }
                          />
                        </label>
                      </div>
                    )}
                  </div>
                  <div className="actions">
                    <Button
                      aria-label={"Move " + describe(id) + " forward"}
                      disabled={i === 0}
                      onClick={() => reorder(i, -1)}
                    >
                      <ArrowUp size={16} />
                    </Button>
                    <Button
                      aria-label={"Move " + describe(id) + " back"}
                      disabled={i === draft.members.length - 1}
                      onClick={() => reorder(i, 1)}
                    >
                      <ArrowDown size={16} />
                    </Button>
                    <Button
                      aria-label={"Detach " + describe(id)}
                      onClick={() => reorder(i, 0)}
                    >
                      <X size={16} />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <div className="actions">
              <Button
                type="submit"
                variant="primary"
                disabled={busy || !draft.members.length}
              >
                Save consist
              </Button>
              <Button disabled={busy} onClick={() => edit()}>
                Cancel
              </Button>
            </div>
          </form>
        </section>
      ) : (
        <>
          <div className="actions trainTools">
            <Button
              variant="primary"
              disabled={busy || !available.length}
              onClick={() =>
                edit({ id: "", members: [], name: "", revision: 0 })
              }
            >
              New consist
            </Button>
            <RefreshButton
              disabled={busy}
              onClick={() => {
                setError("");
                setMessage("");
                void refresh();
              }}
            />
          </div>
          {!available.length && (
            <p>
              {equipment.length
                ? "No unassigned equipment is in service."
                : "Add equipment to the roster to create your first consist."}
            </p>
          )}
          {layout.consists.map((train) => {
            const current = positions.get(train.members[0]);
            return (
              <section key={train.id} className="train">
                <div className="tools">
                  <h2>{train.name}</h2>
                  <div className="actions">
                    <Button disabled={busy} onClick={() => edit(train)}>
                      Edit consist
                    </Button>
                    <Button
                      disabled={busy}
                      variant="danger"
                      onClick={() => {
                        if (
                          confirm(
                            "Disband " +
                              train.name +
                              "? Equipment, locations and history will remain.",
                          )
                        )
                          void save(
                            "/" + train.id + "?revision=" + train.revision,
                            "DELETE",
                            {},
                            "Disbanded " + train.name + ".",
                          );
                      }}
                    >
                      Disband
                    </Button>
                  </div>
                </div>
                <div className="meta">
                  Last recorded at {place(train.members[0])} ·{" "}
                  {train.members.length}{" "}
                  {train.members.length === 1 ? "member" : "members"}
                </div>
                <GroupStatus units={powered(train, equipment)} fleet={fleet} />
                <ol className="lineup">
                  {train.members.map((id) => (
                    <li key={id}>
                      {describe(id)}
                      {items.get(id)?.kind === "Locomotive" && (
                        <ReadinessLabel fleet={fleet} id={id} details />
                      )}
                    </li>
                  ))}
                </ol>
                {layout.locations.length ? (
                  <form
                    className="trainMove"
                    key={train.revision}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      const dest = String(f.get("destination"));
                      void save(
                        "/" + train.id + "/movements",
                        "POST",
                        {
                          revision: train.revision,
                          destination: dest === "unknown" ? "" : dest,
                          note: f.get("note"),
                        },
                        "Recorded " +
                          train.name +
                          " at " +
                          locationName(layout, dest) +
                          ".",
                      );
                    }}
                  >
                    <label>
                      Destination
                      <select required name="destination" defaultValue="">
                        <option value="" disabled>
                          Choose destination
                        </option>
                        {layout.locations.map((l) => (
                          <option
                            key={l.id}
                            value={l.id}
                            disabled={current === l.id}
                          >
                            {l.name}
                          </option>
                        ))}
                        {current && (
                          <option value="unknown">
                            Unknown · clear location
                          </option>
                        )}
                      </select>
                    </label>
                    <label>
                      Movement note
                      <input
                        name="note"
                        maxLength={500}
                        placeholder="Optional"
                      />
                    </label>
                    <Button type="submit" variant="primary" disabled={busy}>
                      Record consist move
                    </Button>
                  </form>
                ) : (
                  <p>Add a location in Track layout to record a move.</p>
                )}
              </section>
            );
          })}
        </>
      )}
    </>
  );
}
