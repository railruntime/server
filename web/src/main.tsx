// SPDX-License-Identifier: AGPL-3.0-only
import { useSightings, SightingButton, Sightings } from "./sightings";
import { RFID } from "./rfid";
import { HistoryButton, LocomotiveHistory } from "./locomotiveHistory";
import { EngineStatus, useFleetFrame } from "./fleetFrame";
import { FleetReadiness } from "./fleetReadiness";

import { EconomySelector } from "./economies";
import { NetworkContext, onNetwork } from "./network";
import { Sites } from "./sites";
import { LiveOperations } from "./liveOperations";
import { PresetLibrary } from "./presetLibrary";
import { RosterDriving } from "./drivingTemplates";
import { OperatingWorkspace } from "./operatingWorkspace";
import { Throttle } from "./throttle";
import { useChanges, useConnection } from "./live";
import { Button, PageHeading } from "./ui";
import {
  Maintenance,
  ServiceSummary,
  due,
  type ServiceState,
} from "./maintenance";
import { Activity } from "./activity";
import { Dispatcher } from "./dispatcher";
import { Sessions } from "./sessions";
import { Overview } from "./overview";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Plus,
  Wrench,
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
import { Freight, type FreightRun, type WorkFilter } from "./freight";
import { Economy } from "./economy";
import { Industries } from "./industries";
import { Consists } from "./consists";
import { Movements } from "./movements";

import { Settings, type Railroad } from "./settings";
import { Devices } from "./devices";
import { Accounts, type Identity } from "./accounts";
import {
  type Page,
  Navigation,
  usePage,
  navigate,
  canVisit,
} from "./navigation";
import "./theme.css";

export type Equipment = ServiceState & {
  photoVersion: string;
  profileVersion: string;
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
          autoFocus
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
      {loco && (
        <>
          {item && (
            <input
              type="hidden"
              name="profileVersion"
              value={item.profileVersion}
            />
          )}
          <RosterDriving editing={!!item} />
        </>
      )}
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
  const [identity, setIdentity] = useState<Identity>();
  const [run, setRun] = useState<FreightRun>();
  const [workspaceOrder, openOrder] = useState<number>();
  const [focusOrder, setFocusOrder] = useState<number>();
  const route = usePage();
  const page = identity && canVisit(identity.role, route) ? route : "Overview";
  useEffect(() => {
    if (identity && route !== page) navigate(page);
  }, [identity, page, route]);
  useEffect(() => {
    if (page !== "Movements") select("");
    if (page !== "Throttle") setRun(undefined);
    if (page !== "Workspace") openOrder(undefined);
    if (page !== "Freight") setFocusOrder(undefined);
  }, [page]);
  const [layout, setLayout] = useState<Layout>();
  const [network, setNetwork] = useState(
    () => localStorage.getItem("rr.layout") || "main",
  );
  const [dirtyPlan, markDirty] = useState(false);
  const active =
    layout?.layouts.find((l) => l.id === network) ??
    layout?.layouts.find((l) => l.id === "main");
  const [pickedEconomy, pickEconomy] = useState(
    () => localStorage.getItem("rr.economy") || "main",
  );
  const currentEconomy =
    layout?.economies.find((e) => e.id === pickedEconomy) ??
    layout?.economies.find((e) => e.id === "main");
  function changeEconomy(id: string) {
    setFocusOrder(undefined);
    pickEconomy(id);
    localStorage.setItem("rr.economy", id);
  }
  const followLayout = (to: Page) => {
    if (active?.economyId && ["Economy", "Freight"].includes(to))
      changeEconomy(active.economyId);
    navigate(to);
  };
  const networkId = active?.id ?? network;
  function changeNetwork(id: string) {
    if (
      id !== networkId &&
      dirtyPlan &&
      !confirm("Discard unsaved track plan edits and switch layouts?")
    )
      return;
    localStorage.setItem("rr.layout", id);
    setNetwork(id);
  }
  const showSites = [
    "Devices",
    "Overview",
    "Track layout",
    "Dispatcher",
    "Throttle",
  ].includes(page);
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
  const [editor, setEditor] = useState<"new" | Equipment>();
  const editing = editor === "new" ? undefined : editor;
  const [workFilter, setWorkFilter] = useState<WorkFilter>("all");
  const [readiness, showReadiness] = useState(false);
  const sightings = useSightings(
    page === "Roster" &&
      !!data?.railroad &&
      !!identity &&
      identity.role !== "viewer",
  );
  const [sightingID, openSightings] = useState("");
  const [differences, filterSightings] = useState(false);
  const sightingItem = data?.equipment.find((e) => e.id === sightingID);
  useEffect(() => {
    openSightings("");
    filterSightings(false);
  }, [page, identity?.username]);
  const [historyID, showHistory] = useState("");
  const historyItem = data?.equipment.find(
    (e) => e.id === historyID && e.kind === "Locomotive",
  );
  useEffect(() => showHistory(""), [page, identity?.username]);
  const [serviceID, setServiceID] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const serviceItem = data?.equipment.find((e) => e.id === serviceID);
  useEffect(() => {
    if (page !== "Roster") {
      setServiceID("");
      showReadiness(false);
    }
  }, [page]);
  const [filterKind, setFilterKind] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);
  function openEditor(button: HTMLButtonElement, item: "new" | Equipment) {
    opener.current = button;
    setError("");
    setEditor(item);
  }
  function closeEditor() {
    setEditor(undefined);
    setError("");
    requestAnimationFrame(() => opener.current?.focus());
  }
  const [search, setSearch] = useState("");
  const [login, setLogin] = useState(false);
  useEffect(() => {
    function reset() {
      setData(undefined);
      setLogin(true);
      setWorkFilter("all");
      setServiceID("");
      setIdentity(undefined);
      setEditor(undefined);
      setFilterKind("");
      setServiceFilter("");
      setError("");
      setSearch("");
    }
    window.addEventListener("signed-out", reset);
    return () => window.removeEventListener("signed-out", reset);
  }, []);
  async function signIn(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    ++rosterRead.current;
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
      window.alert("Could not sign out. Please retry.");
    }
  }
  useEffect(() => {
    request<Identity>("session")
      .then((user) => {
        setIdentity(user);
        return request<Roster>("roster");
      })
      .then(setData)
      .catch((e) => {
        if (e.message !== "Sign in required.")
          setError(
            "Could not load the roster. Check the server and try again.",
          );
      });
  }, []);
  const railroad = data?.railroad;
  const needsLayout = !["Preset library", "Activity", "Sessions"].includes(
    page,
  );
  const connection = useConnection(!!data);
  const fleet = useFleetFrame(
    !!railroad &&
      ["Roster", "Live operations", "Throttle", "Consists"].includes(page),
    identity?.role === "viewer",
  );
  const rosterRead = useRef(0);
  const [stale, setStale] = useState(false);
  useChanges(
    ["railroad"],
    () => {
      if (!data) return;
      const seq = ++rosterRead.current;
      request<Roster>("roster")
        .then((next) => {
          if (seq !== rosterRead.current) return;
          setStale(false);
          setData((prev) => (prev ? next : prev));
        })
        .catch(() => {
          if (seq === rosterRead.current) setStale(true);
        });
      if (railroad && needsLayout) void refreshLayout();
    },
    saving,
  );
  useEffect(() => {
    if (railroad && needsLayout) void refreshLayout();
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
    data?.equipment.filter(
      (e) =>
        (!differences ||
          (!!sightings.latest?.[e.id] &&
            (sightings.latest[e.id].conflicting ||
              sightings.latest[e.id].recordedId !==
                sightings.latest[e.id].locationId))) &&
        (!filterKind || e.kind === filterKind) &&
        (!serviceFilter ||
          (serviceFilter === "due" ? due(e) : e.outOfService)) &&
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
          " from the roster? Movement and maintenance history will remain. This cannot be undone.",
      )
    )
      return;
    ++rosterRead.current;
    setSaving(true);
    setError("");
    try {
      await request("equipment/" + item.id, {}, "DELETE");
      setData({
        ...data,
        equipment: data.equipment.filter((e) => e.id !== item.id),
      });

      if (
        !data.equipment.some((e) => e.id !== item.id && e.kind === filterKind)
      )
        setFilterKind("");
      setServiceFilter("");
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
    ++rosterRead.current;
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
        closeEditor();
        setFilterKind("");
        setServiceFilter("");
        setSearch("");
      } else if (railroad) {
        const item = await request<Equipment>("equipment", body);
        setData({ ...data, equipment: [item, ...data.equipment] });
        setSearch("");
        closeEditor();
        setFilterKind("");
        setServiceFilter("");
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
    <div
      className={
        railroad
          ? "shell lg:grid lg:grid-cols-[232px_minmax(0,1fr)]"
          : undefined
      }
    >
      {railroad ? (
        <Navigation
          identity={identity!}
          connection={connection}
          page={page}
          railroad={railroad.name}
          signOut={signOut}
          saving={saving}
        />
      ) : (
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
      )}
      <main id="workspace" tabIndex={-1}>
        {login ? (
          <section className="welcome">
            <div className="scene" aria-hidden="true" />
            <div className="setup">
              <b>Local operator</b>
              <h1>Sign in to RailRuntime</h1>
              <form onSubmit={signIn}>
                <label>
                  Username
                  <input
                    name="username"
                    autoComplete="username"
                    required
                    defaultValue="admin"
                  />
                </label>
                <label>
                  Password
                  <input
                    type="password"
                    name="password"
                    required
                    autoComplete="current-password"
                  />
                </label>
                {error && <p role="alert">{error}</p>}
                <Button type="submit" variant="primary" disabled={saving}>
                  Sign in <ArrowRight size={18} />
                </Button>
              </form>
            </div>
          </section>
        ) : !data ? (
          <section>
            {error ? (
              <>
                <p role="alert">{error}</p>
                <Button onClick={() => location.reload()}>Retry</Button>
              </>
            ) : (
              "Loading roster…"
            )}
          </section>
        ) : !railroad && identity?.role !== "admin" ? (
          <section>Ask the administrator to create the railroad first.</section>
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
                <Button type="submit" variant="primary" disabled={saving}>
                  Create railroad <ArrowRight size={18} />
                </Button>
              </form>
            </div>
          </section>
        ) : (
          <NetworkContext.Provider value={networkId}>
            {showSites && active && layout && (
              <Sites
                layout={layout}
                active={active}
                admin={identity?.role === "admin"}
                refresh={refreshLayout}
                change={changeNetwork}
              />
            )}
            {layout &&
              currentEconomy &&
              ["Economy", "Freight", "Settings"].includes(page) && (
                <EconomySelector
                  layout={layout}
                  current={currentEconomy}
                  change={changeEconomy}
                  refresh={refreshLayout}
                  manage={page === "Economy" && identity?.role === "admin"}
                />
              )}
            {stale && (
              <p role="alert">
                Roster refresh failed. Reload before making changes.
              </p>
            )}
            {needsLayout && layoutError && <p role="alert">{layoutError}</p>}
            {needsLayout && !layout && !layoutError && page !== "Roster" && (
              <section>Loading layout…</section>
            )}
            {page === "Live operations" && layout && (
              <LiveOperations
                history={identity?.role === "viewer" ? undefined : showHistory}
                fleet={fleet}
                equipment={data.equipment}
                consists={layout.consists}
                connection={connection}
              />
            )}
            {page === "Throttle" && identity && (
              <Throttle
                run={run}
                returnToFreight={() => {
                  if (!run) return;
                  changeEconomy(run.economyId);
                  setWorkFilter("all");
                  setFocusOrder(run.orderId);
                  navigate("Freight");
                }}
                fleet={fleet}
                layout={layout}
                equipment={data.equipment}
                viewer={identity.role === "viewer"}
              />
            )}
            {page === "Dispatcher" && identity && active && (
              <Dispatcher
                key={networkId + ":" + active.economyId}
                economyId={active.economyId}
                identity={identity}
                openOrder={(id) => {
                  setWorkFilter("all");
                  if (active.economyId) changeEconomy(active.economyId);
                  setFocusOrder(id);
                  navigate("Freight");
                }}
              />
            )}
            {page === "Overview" && active && (
              <Overview
                key={networkId + ":" + active.economyId}
                economyId={active.economyId}
                viewer={identity?.role === "viewer"}
                go={followLayout}
              />
            )}
            {page === "Sessions" && identity && (
              <Sessions identity={identity} equipment={data.equipment} />
            )}
            {page === "Preset library" && <PresetLibrary />}
            {page === "RFID" && identity && layout && (
              <RFID
                refreshLayout={refreshLayout}
                equipment={data.equipment}
                layout={layout}
                admin={identity.role === "admin"}
              />
            )}
            {page === "Devices" && (
              <Devices
                layoutId={networkId}
                equipment={data.equipment}
                consists={layout?.consists ?? []}
              />
            )}
            {page === "Activity" && <Activity />}
            {page === "Settings" && currentEconomy && (
              <>
                {" "}
                <Settings
                  economyId={currentEconomy.id}
                  railroad={railroad}
                  saved={(next) =>
                    setData((current) =>
                      current?.railroad?.id === next.id
                        ? { ...current, railroad: next }
                        : current,
                    )
                  }
                />
                <Accounts />
              </>
            )}
            {page === "Track layout" && layout && (
              <LayoutEditor
                key={networkId}
                onDirty={markDirty}
                layout={onNetwork(layout, networkId)}
                refresh={refreshLayout}
                equipment={data.equipment}
              />
            )}
            {page === "Workspace" && layout && identity && currentEconomy && (
              <OperatingWorkspace
                key={identity.username + ":" + currentEconomy.id}
                initial={workspaceOrder}
                economy={currentEconomy}
                layout={layout}
                equipment={data.equipment}
                identity={identity}
                stale={stale || !!layoutError}
                refreshLayout={refreshLayout}
                changeEconomy={(id) => {
                  openOrder(undefined);
                  changeEconomy(id);
                }}
                back={(id) => {
                  setWorkFilter("all");
                  setFocusOrder(id);
                  navigate("Freight");
                }}
              />
            )}
            {page === "Freight" && layout && identity && currentEconomy && (
              <Freight
                key={currentEconomy.id}
                economyId={currentEconomy.id}
                focusOrder={focusOrder}
                openWorkspace={(id) => {
                  openOrder(id);
                  navigate("Workspace");
                }}
                openCab={(next) => {
                  setRun(next);
                  navigate("Throttle");
                }}
                identity={identity}
                filter={workFilter}
                setFilter={setWorkFilter}
                defaults={railroad}
                equipment={data.equipment}
                layout={layout}
                refresh={refreshLayout}
                move={(id) => {
                  select(id);
                  navigate(membership.has(id) ? "Consists" : "Movements");
                }}
                clock={() => {
                  navigate("Economy");
                }}
              />
            )}
            {page === "Economy" && currentEconomy && (
              <Economy
                key={currentEconomy.id}
                economyId={currentEconomy.id}
                advanceMinutes={railroad.advanceMinutes}
                showIndustries={() => navigate("Industries")}
                showFreight={(id) => {
                  setWorkFilter("all");
                  setFocusOrder(id);
                  navigate("Freight");
                }}
              />
            )}
            {page === "Industries" && layout && (
              <Industries
                layout={layout}
                refresh={refreshLayout}
                showLayout={() => navigate("Track layout")}
              />
            )}
            {page === "Consists" && layout && (
              <Consists
                fleet={fleet}
                equipment={data.equipment}
                layout={layout}
                refresh={refreshLayout}
              />
            )}
            {page === "Movements" && layout && (
              <Movements
                viewer={identity?.role === "viewer"}
                layout={layout}
                equipment={data.equipment}
                selected={selected}
                select={select}
                refresh={refreshLayout}
                showLayout={() => navigate("Track layout")}
              />
            )}
            {page === "Roster" &&
              sightingItem &&
              layout &&
              identity &&
              identity.role !== "viewer" && (
                <Sightings
                  key={sightingItem.id}
                  item={sightingItem}
                  layout={layout}
                  feed={sightings}
                  close={() => openSightings("")}
                  refresh={refreshLayout}
                  stale={stale || !!layoutError}
                />
              )}
            {historyItem && identity && identity.role !== "viewer" && (
              <LocomotiveHistory
                key={historyItem.id}
                item={historyItem}
                close={() => showHistory("")}
              />
            )}
            {page === "Roster" && serviceItem && (
              <Maintenance
                key={serviceItem.id}
                item={serviceItem}
                showReports={readiness}
                close={() => setServiceID("")}
                saved={(state) => {
                  ++rosterRead.current;
                  setData(
                    (prev) =>
                      prev && {
                        ...prev,
                        equipment: prev.equipment.map((e) =>
                          e.id === serviceItem.id &&
                          e.serviceRevision <= state.serviceRevision
                            ? { ...e, ...state }
                            : e,
                        ),
                      },
                  );
                }}
              />
            )}
            <div hidden={page !== "Roster"}>
              <PageHeading title="Equipment roster">
                <Button
                  hidden={!!editor}
                  aria-pressed={readiness}
                  onClick={() => showReadiness(!readiness)}
                >
                  {readiness ? "Back to equipment" : "Fleet readiness"}
                </Button>
                <Button
                  hidden={!!editor || readiness}
                  variant="primary"
                  disabled={saving}
                  onClick={(e) => openEditor(e.currentTarget, "new")}
                >
                  <Plus size={17} />
                  Add equipment
                </Button>
              </PageHeading>
              {editor && (
                <section className="entry">
                  <h2>{editing ? "Edit equipment" : "Add equipment"}</h2>
                  <form onSubmit={submit}>
                    <EquipmentFields
                      key={editing?.id ?? "new"}
                      item={editing}
                    />
                    <div className="actions wide">
                      <Button type="submit" variant="primary" disabled={saving}>
                        {editing ? "Save changes" : "Save equipment"}
                      </Button>
                      <Button disabled={saving} onClick={closeEditor}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                </section>
              )}
              {error && <p role="alert">{error}</p>}
              {fleet.failed && page === "Roster" && (
                <p role="alert">Live locomotive state unavailable.</p>
              )}
              {readiness && page === "Roster" && (
                <FleetReadiness
                  review={setServiceID}
                  live={fleet}
                  history={showHistory}
                />
              )}
              <section className="list" hidden={readiness}>
                {sightings.failed && (
                  <p role="alert">
                    RFID summaries unavailable.{" "}
                    <Button onClick={() => void sightings.refresh()}>
                      Retry
                    </Button>
                  </p>
                )}
                <div className="tools rosterTools">
                  <div
                    aria-live="polite"
                    className="text-sm font-semibold text-rail"
                  >
                    {rows.length === data.equipment.length
                      ? rows.length
                      : rows.length + " of " + data.equipment.length}{" "}
                    {data.equipment.length === 1 ? "item" : "items"}
                  </div>
                  <select
                    aria-label="Filter by equipment type"
                    value={filterKind}
                    onChange={(e) => setFilterKind(e.target.value)}
                  >
                    <option value="">All equipment types</option>
                    {Array.from(new Set(data.equipment.map((e) => e.kind)))
                      .sort()
                      .map((kind) => (
                        <option key={kind}>{kind}</option>
                      ))}
                  </select>
                  <select
                    aria-label="Filter by maintenance"
                    value={serviceFilter}
                    onChange={(e) => setServiceFilter(e.target.value)}
                  >
                    <option value="">All service statuses</option>
                    <option value="out">Out of service</option>
                    <option value="due">Inspection due</option>
                  </select>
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
                  {(differences ||
                    Object.keys(sightings.latest ?? {}).length > 0) && (
                    <Button
                      aria-pressed={differences}
                      onClick={() => filterSightings(!differences)}
                    >
                      RFID discrepancies
                    </Button>
                  )}
                  {(filterKind || serviceFilter || search || differences) && (
                    <Button
                      onClick={() => {
                        filterSightings(false);
                        setSearch("");
                        setFilterKind("");
                        setServiceFilter("");
                      }}
                    >
                      Clear filters
                    </Button>
                  )}
                </div>
                {rows.length ? (
                  <table className="rosterTable">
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
                            <ServiceSummary item={e} />
                            {e.kind === "Locomotive" && (
                              <EngineStatus fleet={fleet} id={e.id} />
                            )}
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
                            <div className="flex flex-wrap items-center justify-between gap-x-2">
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  className="position"
                                  aria-label={
                                    "Move " + e.kind + " " + e.roadNumber
                                  }
                                  disabled={saving || !layout}
                                  onClick={() => {
                                    select(e.id);
                                    navigate("Movements");
                                  }}
                                >
                                  <MapPin size={14} />
                                  {places.get(e.id) ?? "Unknown"}
                                </button>
                                <SightingButton
                                  item={e}
                                  latest={sightings.latest?.[e.id]}
                                  disabled={!layout || saving || !!editor}
                                  open={() => openSightings(e.id)}
                                />
                                {membership.has(e.id) && (
                                  <button
                                    className="position"
                                    onClick={() => {
                                      navigate("Consists");
                                    }}
                                  >
                                    {membership.get(e.id)}
                                  </button>
                                )}
                              </div>
                              <div className="actions">
                                {e.kind === "Locomotive" && (
                                  <HistoryButton
                                    name={e.kind + " " + e.roadNumber}
                                    open={() => showHistory(e.id)}
                                  />
                                )}
                                <Button
                                  title="Maintenance"
                                  aria-label={
                                    "Maintenance for " +
                                    e.kind +
                                    " " +
                                    e.roadNumber
                                  }
                                  disabled={saving || !!editor}
                                  onClick={() => setServiceID(e.id)}
                                >
                                  <Wrench size={17} />
                                </Button>
                                <Button
                                  disabled={saving || !!editor}
                                  aria-label={
                                    "Edit " + e.kind + " " + e.roadNumber
                                  }
                                  onClick={(event) =>
                                    openEditor(event.currentTarget, e)
                                  }
                                >
                                  <Pencil size={17} />
                                </Button>
                                <Button
                                  variant="danger"
                                  title={
                                    membership.has(e.id)
                                      ? "Detach from consist first"
                                      : "Delete equipment"
                                  }
                                  disabled={
                                    saving || !!editor || membership.has(e.id)
                                  }
                                  aria-label={
                                    "Delete " + e.kind + " " + e.roadNumber
                                  }
                                  onClick={() => remove(e)}
                                >
                                  <Trash2 size={17} />
                                </Button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p className="empty">
                    {data.equipment.length
                      ? "No equipment matches these filters."
                      : "Use Add equipment to register your first locomotive or car."}
                  </p>
                )}
              </section>
            </div>
          </NetworkContext.Provider>
        )}
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
