import { Overview } from "./overview";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Plus,
  Pencil,
  Trash2,
  TrainFront,
  Container,
  Search,
  MapPin,
  Database,
} from "lucide-react";
import "./style.css";
import { request } from "./request";
import { LayoutEditor, type Layout } from "./layout";
import "./layout.css";
import { Freight } from "./freight";
import { Economy } from "./economy";
import { Industries } from "./industries";
import { Consists } from "./consists";
import { Movements } from "./movements";

import { Settings, type Railroad } from "./settings";
export type Equipment = {
  photoVersion: string;
  id: string;
  kind: string;
  roadNumber: string;
  reportingMark: string;
  manufacturer: string;
  classification: string;
  notes: string;
};
export type Roster = { railroad: Railroad | null; equipment: Equipment[] };

const kinds = [
  "Locomotive",
  "Hopper",
  "Boxcar",
  "Flatcar",
  "Tank car",
  "Gondola",
  "Caboose",
  "Passenger car",
  "Refrigerator car",
  "Covered hopper",
  "Autorack",
  "Intermodal car",
  "Other",
];
function photoURL(item: Equipment) {
  return "/api/equipment/" + item.id + "/photo?v=" + item.photoVersion;
}
function readPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > 5 * 1024 * 1024 || !file.size) {
      reject(Error("Choose a nonempty photo up to 5 MiB."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(Error("Could not read this file."));
    reader.readAsDataURL(file);
  });
}
function EquipmentFields({ item }: { item?: Equipment }) {
  const [kind, setKind] = useState(item?.kind ?? "Locomotive");
  const loco = kind === "Locomotive";
  return (
    <>
      <label>
        Equipment type
        <select
          name="kind"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {[...new Set([...kinds, kind])].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </label>
      <label>
        Road number
        <input
          name="roadNumber"
          defaultValue={item?.roadNumber}
          placeholder="e.g. 0204"
          required
          maxLength={32}
        />
      </label>
      <details className="details" open={Boolean(item)}>
        <summary>Equipment details &amp; photo</summary>
        <div className="fields">
          <label>
            Reporting mark
            <input
              name="reportingMark"
              maxLength={16}
              placeholder="e.g. PRR"
              defaultValue={item?.reportingMark}
            />
          </label>
          <label>
            Manufacturer
            <input
              name="manufacturer"
              maxLength={100}
              placeholder="e.g. Lionel"
              defaultValue={item?.manufacturer}
            />
          </label>
          <label>
            {loco ? "Locomotive class" : "Car subtype"}
            <input
              key={String(loco)}
              name="classification"
              maxLength={80}
              placeholder={loco ? "e.g. K4s" : "e.g. Three-bay"}
              defaultValue={
                item && (item.kind === "Locomotive") === loco
                  ? item.classification
                  : ""
              }
            />
          </label>
          <label className="wide">
            Notes
            <textarea
              name="notes"
              rows={3}
              maxLength={2000}
              defaultValue={item?.notes}
            />
          </label>
        </div>
        <div className="photoEdit">
          {item?.photoVersion && (
            <img src={photoURL(item)} alt="Current equipment" />
          )}
          <label>
            {item?.photoVersion ? "Replace photo" : "Photo"} · JPEG or PNG, up
            to 5 MiB and 16 MP
            <input type="file" accept="image/png,image/jpeg" name="upload" />
          </label>
          {item?.photoVersion && (
            <label className="clear">
              <input type="checkbox" name="clear" />
              Remove photo
            </label>
          )}
        </div>
      </details>
    </>
  );
}
function App() {
  const [selected, select] = useState("");
  const [page, setPage] = useState("Overview");
  const [layout, setLayout] = useState<Layout>();
  const [layoutError, setLayoutError] = useState("");
  const layoutRequest = useRef(0);
  async function refreshLayout() {
    const seq = ++layoutRequest.current;
    try {
      const snapshot = await request<Layout>("layout");
      if (seq !== layoutRequest.current) return;
      setLayout(snapshot);
      setLayoutError("");
    } catch {
      if (seq !== layoutRequest.current) return;
      setLayoutError(
        "Could not refresh the layout. Reload before making changes.",
      );
    }
  }

  const [data, setData] = useState<Roster>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [addKey, setAddKey] = useState(0);
  const [editing, setEditing] = useState<Equipment>();
  const [search, setSearch] = useState("");
  const [login, setLogin] = useState(false);
  useEffect(() => {
    function reset() {
      setData(undefined);
      setLogin(true);
      setError("");
      setSearch("");
    }
    window.addEventListener("signed-out", reset);
    return () => window.removeEventListener("signed-out", reset);
  }, []);
  async function signIn(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      await request(
        "session",
        Object.fromEntries(new FormData(event.currentTarget)),
      );
      location.reload();
    } catch (e) {
      setSaving(false);
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    }
  }
  async function signOut() {
    try {
      await request("session", {}, "DELETE");
      location.reload();
    } catch {
      setError("Could not sign out. Please retry.");
    }
  }
  useEffect(() => {
    request<Roster>("roster")
      .then(setData)
      .catch((e) => {
        if (e.message !== "Sign in required.")
          setError(
            "Could not load the roster. Check the server and try again.",
          );
      });
  }, []);
  const railroad = data?.railroad;
  useEffect(() => {
    if (railroad && page !== "Settings" && page !== "Overview")
      void refreshLayout();
  }, [railroad?.id, page, data?.equipment.length]);
  const names = new Map(layout?.locations.map((l) => [l.id, l.name]));
  const places = new Map(
    layout?.positions.map((p) => [
      p.equipmentId,
      names.get(p.locationId) ?? "Unknown",
    ]),
  );
  const membership = new Map(
    layout?.consists.flatMap((c) =>
      c.members.map((id) => [id, c.name] as const),
    ),
  );
  const rows =
    data?.equipment.filter((e) =>
      [
        e.kind,
        e.reportingMark,
        e.roadNumber,
        e.manufacturer,
        e.classification,
        e.notes,
        places.get(e.id),
        membership.get(e.id),
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];
  async function remove(item: Equipment) {
    if (
      !data ||
      saving ||
      !window.confirm(
        "Permanently delete " +
          [item.kind, item.reportingMark].filter(Boolean).join(" ") +
          " " +
          item.roadNumber +
          " from the roster? Movement history will remain. This cannot be undone.",
      )
    )
      return;
    setSaving(true);
    setError("");
    try {
      await request("equipment/" + item.id, {}, "DELETE");
      setData({
        ...data,
        equipment: data.equipment.filter((e) => e.id !== item.id),
      });
      if (editing?.id === item.id) setEditing(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete equipment.");
    } finally {
      setSaving(false);
    }
  }
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || saving) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setSaving(true);
    setError("");
    try {
      const { upload, clear } = body;
      delete body.upload;
      delete body.clear;
      if (upload instanceof File && upload.name) {
        if (clear) throw Error("Select only one photo action.");
        body.photo = await readPhoto(upload);
      } else if (clear) {
        body.photo = "";
      }
      if (editing) {
        const item = await request<Equipment>(
          "equipment/" + editing.id,
          body,
          "PUT",
        );
        setData({
          ...data,
          equipment: data.equipment.map((e) => (e.id === item.id ? item : e)),
        });
        setEditing(undefined);
        setSearch("");
      } else if (railroad) {
        const item = await request<Equipment>("equipment", body);
        setData({ ...data, equipment: [item, ...data.equipment] });
        setSearch("");
        setAddKey((k) => k + 1);
      } else {
        const created = await request<Railroad>("railroad", body);
        setData({ ...data, railroad: created });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <header>
        <div className="bar">
          <img src="/mark.svg" width="36" alt="" />
          <strong>
            Rail<span>Runtime</span>
          </strong>
          <small>
            <Database size={15} /> Local server
          </small>
          {data && (
            <button className="logout" disabled={saving} onClick={signOut}>
              Sign out
            </button>
          )}
        </div>
      </header>
      <main>
        {login ? (
          <section className="welcome">
            <div className="scene" aria-hidden="true" />
            <div className="setup">
              <b>Local operator</b>
              <h1>Sign in to RailRuntime</h1>
              <form onSubmit={signIn}>
                <label>
                  Operator password
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <button disabled={saving}>
                  Sign in <ArrowRight size={18} />
                </button>
              </form>
            </div>
          </section>
        ) : !data ? (
          <section>
            {error ? (
              <>
                <p role="alert">{error}</p>
                <button onClick={() => location.reload()}>Retry</button>
              </>
            ) : (
              "Loading roster…"
            )}
          </section>
        ) : !railroad ? (
          <section className="welcome">
            <div className="scene" aria-hidden="true" />
            <div className="setup">
              <b>Getting started</b>
              <h1>Create your railroad</h1>
              <p>
                Give your railroad a name to start cataloging your locomotives
                and rolling stock.
              </p>
              <form onSubmit={submit}>
                <label>
                  Railroad name
                  <input
                    name="name"
                    required
                    maxLength={100}
                    placeholder="North Valley Railroad"
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <button disabled={saving}>
                  Create railroad <ArrowRight size={18} />
                </button>
              </form>
            </div>
          </section>
        ) : (
          <>
            <div className="identity">
              <MapPin size={16} />
              {railroad.name}
            </div>
            <nav className="views">
              {[
                "Overview",
                "Roster",
                "Track layout",
                "Consists",
                "Movements",
                "Industries",
                "Economy",
                "Freight",
                "Settings",
              ].map((name) => (
                <button
                  key={name}
                  disabled={saving}
                  aria-pressed={page === name}
                  onClick={() => {
                    if (name === "Movements" && page !== "Movements")
                      select("");
                    setPage(name);
                  }}
                >
                  {name}
                </button>
              ))}
            </nav>
            {page !== "Settings" && page !== "Overview" && layoutError && (
              <p role="alert">{layoutError}</p>
            )}
            {page !== "Settings" &&
              page !== "Overview" &&
              !layout &&
              !layoutError &&
              page !== "Roster" && <section>Loading layout…</section>}
            {page === "Overview" && <Overview go={setPage} />}
            {page === "Settings" && (
              <Settings
                railroad={railroad}
                saved={(next) =>
                  setData((current) =>
                    current?.railroad?.id === next.id
                      ? { ...current, railroad: next }
                      : current,
                  )
                }
              />
            )}
            {page === "Track layout" && layout && (
              <LayoutEditor
                layout={layout}
                refresh={refreshLayout}
                equipment={data.equipment}
              />
            )}
            {page === "Freight" && layout && (
              <Freight
                defaults={railroad}
                equipment={data.equipment}
                layout={layout}
                refresh={refreshLayout}
                move={(id) => {
                  select(id);
                  setPage(membership.has(id) ? "Consists" : "Movements");
                  window.scrollTo(0, 0);
                }}
                clock={() => {
                  setPage("Economy");
                  window.scrollTo(0, 0);
                }}
              />
            )}
            {page === "Economy" && (
              <Economy
                advanceMinutes={railroad.advanceMinutes}
                showIndustries={() => setPage("Industries")}
              />
            )}
            {page === "Industries" && layout && (
              <Industries
                layout={layout}
                refresh={refreshLayout}
                showLayout={() => setPage("Track layout")}
              />
            )}
            {page === "Consists" && layout && (
              <Consists
                equipment={data.equipment}
                layout={layout}
                refresh={refreshLayout}
              />
            )}
            {page === "Movements" && layout && (
              <Movements
                layout={layout}
                equipment={data.equipment}
                selected={selected}
                select={select}
                refresh={refreshLayout}
                showLayout={() => setPage("Track layout")}
              />
            )}
            <div hidden={page !== "Roster"}>
              <h1>Equipment roster</h1>
              <section className="entry">
                <h2>{editing ? "Edit equipment" : "Add equipment"}</h2>
                <form key={editing?.id ?? addKey} onSubmit={submit}>
                  <EquipmentFields item={editing} />{" "}
                  <button disabled={saving}>
                    {editing ? (
                      "Save changes"
                    ) : (
                      <>
                        <Plus size={18} /> Add equipment
                      </>
                    )}
                  </button>
                </form>
                {editing && (
                  <button
                    className="cancel"
                    disabled={saving}
                    onClick={() => {
                      setEditing(undefined);
                      setError("");
                    }}
                  >
                    Cancel
                  </button>
                )}
                {error && <p role="alert">{error}</p>}
              </section>
              <section className="list">
                <div className="tools">
                  <h2>
                    Roster <em>{data.equipment.length}</em>
                  </h2>
                  <label className="search">
                    <Search size={17} />
                    <input
                      type="search"
                      placeholder="Search roster"
                      aria-label="Search roster"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </label>
                </div>
                {rows.length ? (
                  <table>
                    <thead>
                      <tr>
                        <th>Equipment type</th>
                        <th>Mark / number</th>
                        <th>Last recorded / actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((e) => (
                        <tr key={e.id}>
                          <td>
                            {e.photoVersion ? (
                              <a
                                href={photoURL(e)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                <img
                                  className="thumb"
                                  loading="lazy"
                                  src={photoURL(e)}
                                  alt={
                                    "View photo of " +
                                    e.kind +
                                    " " +
                                    e.roadNumber
                                  }
                                />
                              </a>
                            ) : e.kind === "Locomotive" ? (
                              <TrainFront />
                            ) : (
                              <Container />
                            )}
                            {e.kind}
                            <div className="meta">
                              {[e.classification, e.manufacturer]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                            {e.notes && (
                              <details className="notes">
                                <summary>Notes</summary>
                                <div>{e.notes}</div>
                              </details>
                            )}
                          </td>
                          <td>
                            {[e.reportingMark, e.roadNumber]
                              .filter(Boolean)
                              .join(" ")}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="position"
                              aria-label={"Move " + e.kind + " " + e.roadNumber}
                              disabled={saving || !layout}
                              onClick={() => {
                                select(e.id);
                                setPage("Movements");
                                window.scrollTo(0, 0);
                              }}
                            >
                              <MapPin size={14} />
                              {places.get(e.id) ?? "Unknown"}
                            </button>
                            {membership.has(e.id) && (
                              <button
                                className="position"
                                onClick={() => {
                                  setPage("Consists");
                                  window.scrollTo(0, 0);
                                }}
                              >
                                {membership.get(e.id)}
                              </button>
                            )}
                            <div className="actions">
                              <button
                                disabled={saving}
                                aria-label={
                                  "Edit " + e.kind + " " + e.roadNumber
                                }
                                onClick={() => {
                                  setEditing(e);
                                  setError("");
                                  document
                                    .querySelector(".entry")
                                    ?.scrollIntoView({ block: "center" });
                                }}
                              >
                                <Pencil size={17} />
                              </button>
                              <button
                                className="delete"
                                title={
                                  membership.has(e.id)
                                    ? "Detach from consist first"
                                    : "Delete equipment"
                                }
                                disabled={saving || membership.has(e.id)}
                                aria-label={
                                  "Delete " + e.kind + " " + e.roadNumber
                                }
                                onClick={() => remove(e)}
                              >
                                <Trash2 size={17} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="empty">
                    {data.equipment.length
                      ? "No equipment matches your search."
                      : "Your roster is empty. Add your first locomotive or car above."}
                  </p>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
