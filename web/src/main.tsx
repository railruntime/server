import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Plus,
  TrainFront,
  Container,
  Search,
  MapPin,
  Database,
} from "lucide-react";
import "./style.css";

type Railroad = { id: string; name: string };
type Equipment = { id: string; kind: string; roadNumber: string };
type Roster = { railroad: Railroad | null; equipment: Equipment[] };

async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await response.json();
  if (!response.ok)
    throw Error(typeof data === "string" ? data : "Request failed");
  return data;
}
function App() {
  const [data, setData] = useState<Roster>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    request<Roster>("roster")
      .then(setData)
      .catch(() =>
        setError("Could not load the roster. Check the server and try again."),
      );
  }, []);
  const railroad = data?.railroad;
  const rows =
    data?.equipment.filter((e) =>
      (e.kind + " " + e.roadNumber)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) ?? [];
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || saving) return;
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setSaving(true);
    setError("");
    try {
      if (railroad) {
        const item = await request<Equipment>("equipment", body);
        setData({ ...data, equipment: [item, ...data.equipment] });
        setSearch("");
        form.reset();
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
        </div>
      </header>
      <main>
        {!data ? (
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
            <h1>Equipment roster</h1>
            <section className="entry">
              <h2>Add equipment</h2>
              <form onSubmit={submit}>
                <label>
                  Equipment type
                  <select name="kind">
                    {[
                      "Locomotive",
                      "Hopper",
                      "Boxcar",
                      "Flatcar",
                      "Tank car",
                      "Gondola",
                      "Caboose",
                      "Passenger car",
                      "Other",
                    ].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Road number
                  <input
                    name="roadNumber"
                    placeholder="e.g. 0204"
                    required
                    maxLength={32}
                  />
                </label>
                <button disabled={saving}>
                  <Plus size={18} /> Add equipment
                </button>
              </form>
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
                      <th>Road number</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((e) => (
                      <tr key={e.id}>
                        <td>
                          {e.kind === "Locomotive" ? (
                            <TrainFront />
                          ) : (
                            <Container />
                          )}
                          {e.kind}
                        </td>
                        <td>{e.roadNumber}</td>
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
          </>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
