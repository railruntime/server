// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { Eye, EyeOff, Layers, MapPinned, Settings2, X } from "lucide-react";
import { Button } from "./ui";
import { request } from "./request";
import { PlanBackground, PlanScene } from "./planScene";
import type { Layout, Network, Site } from "./layoutModel";
import type { Plan } from "./geometry";
import { onNetwork } from "./network";
import { useChanges } from "./live";

type Props = {
  layout: Layout;
  active: Network;
  admin: boolean;
  change: (id: string) => void;
  refresh: () => Promise<void>;
};
export function Sites({ layout, active, admin, change, refresh }: Props) {
  const [panel, show] = useState<"map" | "manage">();
  const site = layout.sites.find((s) => s.id === active.siteId)!;
  const layers = layout.layouts.filter((l) => l.siteId === site.id);
  return (
    <div className="mb-4 border-b border-stone-300 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <MapPinned size={18} className="text-teal-800" />
        <select
          aria-label="Site and layout"
          className="min-w-0! max-w-full w-auto! grow sm:grow-0"
          value={active.id}
          onChange={(e) => change(e.target.value)}
        >
          {layout.sites.map((s) => (
            <optgroup key={s.id} label={s.name}>
              {layout.layouts
                .filter((l) => l.siteId === s.id)
                .map((l) => (
                  <option key={l.id} value={l.id}>
                    {s.name} / {l.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <Button
          aria-pressed={panel === "map"}
          onClick={() => show(panel === "map" ? undefined : "map")}
        >
          <Layers size={16} />
          Site view ({layers.length})
        </Button>
        <span className="meta">
          {layout.economies.find((e) => e.id === active.economyId)?.name ??
            "No economy"}
        </span>
        {admin && (
          <Button
            aria-pressed={panel === "manage"}
            onClick={() => show(panel === "manage" ? undefined : "manage")}
          >
            <Settings2 size={16} />
            Manage sites
          </Button>
        )}
      </div>
      {panel && (
        <section className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <h2>{panel === "map" ? site.name : "Sites and layouts"}</h2>
            <Button aria-label="Close panel" onClick={() => show(undefined)}>
              <X size={16} />
            </Button>
          </div>
          {panel === "map" ? (
            <SiteMap key={site.id} layout={layout} layers={layers} />
          ) : (
            admin && (
              <Manage
                key={active.id}
                {...{ layout, active, admin, change, refresh }}
              />
            )
          )}
        </section>
      )}
    </div>
  );
}

function Manage({ layout, active, refresh, change }: Props) {
  const [siteId, site] = useState(active.siteId);
  const current = layout.sites.find((s) => s.id === siteId);
  const [editId, edit] = useState(active.id);
  const network = layout.layouts.find((l) => l.id === editId);
  const [error, report] = useState("");
  const [busy, wait] = useState(false);
  async function save(
    form: HTMLFormElement,
    group: "sites" | "layouts",
    value?: Site,
  ) {
    const fields = Object.fromEntries(new FormData(form));
    const body = {
      ...fields,
      revision: value?.revision,
      ...(group === "layouts"
        ? { siteId, x: Number(fields.x), y: Number(fields.y) }
        : {}),
    };
    wait(true);
    report("");
    try {
      const saved = await request<Site>(
        group + (value ? "/" + value.id : ""),
        body,
        value ? "PUT" : "POST",
      );
      await refresh();
      if (group === "sites") {
        site(saved.id);
        if (!value) edit("");
      } else {
        edit(saved.id);
        change(saved.id);
      }
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <p className="meta">
        A site groups layouts in one physical space. Moving a layout keeps its
        track plan, locations and operating state together.
      </p>
      <div className="grid gap-5 mt-3 md:grid-cols-2">
        <form
          key={siteId + ":" + current?.revision}
          className="grid gap-3 content-start"
          onSubmit={(e) => {
            e.preventDefault();
            void save(e.currentTarget, "sites", current);
          }}
        >
          <label>
            Site
            <select
              value={siteId}
              disabled={busy}
              onChange={(e) => {
                site(e.target.value);
                edit("");
              }}
            >
              {layout.sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="">+ New site</option>
            </select>
          </label>
          <label>
            Site name
            <input
              required
              maxLength={80}
              defaultValue={current?.name}
              name="name"
            />
          </label>
          <Button className="justify-self-start" type="submit" disabled={busy}>
            {current ? "Rename site" : "Create site"}
          </Button>
        </form>
        {current && (
          <form
            key={editId + ":" + network?.revision + ":" + siteId}
            className="grid gap-3 content-start"
            onSubmit={(e) => {
              e.preventDefault();
              void save(e.currentTarget, "layouts", network);
            }}
          >
            <label>
              Layout
              <select
                value={editId}
                disabled={busy}
                onChange={(e) => edit(e.target.value)}
              >
                <option value="">+ New layout</option>
                {layout.sites.map((s) => (
                  <optgroup key={s.id} label={s.name}>
                    {layout.layouts
                      .filter((l) => l.siteId === s.id)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label>
              Layout name
              <input
                required
                maxLength={80}
                defaultValue={network?.name}
                name="name"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label>
                Left offset (in)
                <input
                  type="number"
                  min="0"
                  max="50000"
                  required
                  name="x"
                  defaultValue={network?.x ?? 0}
                />
              </label>
              <label>
                Top offset (in)
                <input
                  type="number"
                  min="0"
                  max="50000"
                  required
                  name="y"
                  defaultValue={network?.y ?? 0}
                />
              </label>
            </div>
            <Button
              className="justify-self-start"
              variant="primary"
              type="submit"
              disabled={busy}
            >
              {!network
                ? "Create layout"
                : network.siteId !== siteId
                  ? "Move layout to " + current.name
                  : "Save layout"}
            </Button>
          </form>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

function SiteMap({ layout, layers }: { layout: Layout; layers: Network[] }) {
  const [plans, set] = useState<Record<string, Plan>>();
  const [failed, fail] = useState(false);
  const [hidden, hide] = useState<string[]>([]);
  const [background, choose] = useState("");
  const [version, reload] = useState(0);
  const ids = layers.map((l) => l.id).join(",");
  useChanges(["plan"], () => reload((v) => v + 1));
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const result: Record<string, Plan> = {};
      for (const id of ids.split(","))
        result[id] = await request<Plan>(
          "layout/plan?layoutId=" + encodeURIComponent(id),
          undefined,
          "GET",
          undefined,
          controller.signal,
        );
      if (!controller.signal.aborted) {
        set(result);
        fail(false);
      }
    }
    void load().catch(() => {
      if (!controller.signal.aborted) fail(true);
    });
    return () => controller.abort();
  }, [ids, version]);
  if (failed)
    return (
      <p role="alert">
        Could not load site plans.{" "}
        <Button onClick={() => reload((v) => v + 1)}>Retry</Button>
      </p>
    );
  if (!plans || layers.some((l) => !plans[l.id])) return <p>Loading site…</p>;
  const width = Math.max(...layers.map((l) => l.x + plans[l.id].drawing.width));
  const height = Math.max(
    ...layers.map((l) => l.y + plans[l.id].drawing.height),
  );
  const images = layers.filter((l) => plans[l.id].image);
  const base = images.find((l) => l.id === background) ?? images[0];
  return (
    <>
      <p className="meta">
        Saved plans at the same scale. Overlapping tracks remain independent.
        Open a single layout to edit or operate it.
      </p>
      <div className="my-3 flex items-center gap-4 flex-wrap">
        {layers.map((l) => (
          <Button
            key={l.id}
            aria-pressed={!hidden.includes(l.id)}
            onClick={() =>
              hide(
                hidden.includes(l.id)
                  ? hidden.filter((id) => id !== l.id)
                  : [...hidden, l.id],
              )
            }
          >
            {hidden.includes(l.id) ? <EyeOff size={16} /> : <Eye size={16} />}
            {l.name}
          </Button>
        ))}
        {!!images.length && (
          <label>
            Backdrop
            <select
              value={background || base?.id}
              onChange={(e) => choose(e.target.value)}
            >
              {images.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              <option value="none">None</option>
            </select>
          </label>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Combined site plan"
        className="w-full max-h-[60vh] bg-[#faf9f2] border border-stone-300"
      >
        {base && background !== "none" && (
          <g transform={`translate(${base.x} ${base.y})`}>
            <PlanBackground plan={plans[base.id]} />
          </g>
        )}
        {layers
          .filter((l) => !hidden.includes(l.id))
          .map((l) => (
            <g key={l.id} transform={`translate(${l.x} ${l.y})`}>
              <title>{l.name}</title>
              <rect
                width={plans[l.id].drawing.width}
                height={plans[l.id].drawing.height}
                fill="none"
                stroke="#8d998f"
                strokeDasharray="4 3"
                vectorEffect="non-scaling-stroke"
              />
              <PlanScene
                siteUnit={Math.max(width / 960, height / 650)}
                transparent
                plan={plans[l.id]}
                layout={onNetwork(layout, l.id)}
                signalReadings={new Map()}
              />
            </g>
          ))}
      </svg>
    </>
  );
}
