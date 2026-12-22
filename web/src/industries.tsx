import { Button, PageHeading } from "./ui";
import { useState } from "react";
import { Pencil, Trash2, ArrowRight } from "lucide-react";
import {
  locationName,
  type Layout,
  type Commodity,
  type Industry,
} from "./layout";
import { request } from "./request";

type Props = {
  layout: Layout;
  refresh: () => Promise<void>;
  showLayout: () => void;
};
type Resource = "commodities" | "industries";

function FreightPairs({ layout }: { layout: Layout }) {
  const { industries, commodities } = layout;
  const byLayout = new Map(layout.layouts.map((l) => [l.id, l.economyId]));
  const membership = new Map(
    layout.locations.map((l) => [l.id, byLayout.get(l.layoutId)]),
  );
  const pairs = commodities.flatMap((c) => {
    const sources = industries.filter((i) => i.produces.includes(c.id));
    const customers = industries.filter((i) => i.consumes.includes(c.id));
    return sources.flatMap((from) =>
      customers
        .filter(
          (to) =>
            to.locationId !== from.locationId &&
            membership.get(from.locationId) &&
            membership.get(from.locationId) === membership.get(to.locationId),
        )
        .map((to) => ({ c, from, to })),
    );
  });
  return (
    <section className="freight">
      <h2>
        Potential shipments <em>{pairs.length}</em>
      </h2>
      <p className="meta">
        Matches require a shared economy and different service points. Check
        track access separately.
      </p>
      {!pairs.length && (
        <div className="meta">
          Assign both layouts to the same economy and link a producer and
          consumer of the same commodity.
        </div>
      )}
      {pairs.map(({ c, from, to }) => (
        <div key={c.id + from.id + to.id} className="pair">
          <strong>{c.name}</strong>
          <div>
            {from.name}
            <div className="meta">{locationName(layout, from.locationId)}</div>
          </div>
          <ArrowRight size={18} aria-label="to" />
          <div>
            {to.name}
            <div className="meta">{locationName(layout, to.locationId)}</div>
          </div>
        </div>
      ))}
    </section>
  );
}

export function Industries({ layout, refresh, showLayout }: Props) {
  const { industries, commodities, locations } = layout;
  const economies = new Map(layout.economies.map((e) => [e.id, e.name]));
  const scopes = new Map(
    layout.layouts.map((l) => [
      l.id,
      l.name + " · " + (economies.get(l.economyId) ?? "No economy"),
    ]),
  );
  const descriptions = new Map(
    locations.map((l) => [l.id, l.name + " · " + scopes.get(l.layoutId)]),
  );
  const [formKeys, setFormKeys] = useState({ commodities: 0, industries: 0 });
  const [commodity, setCommodity] = useState<Commodity>();
  const [industry, setIndustry] = useState<Industry>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const names = new Map(commodities.map((c) => [c.id, c.name]));
  async function write(
    resource: Resource,
    entry: Commodity | Industry | undefined,
    body?: object,
  ) {
    if (busy) return;
    if (
      !body &&
      entry &&
      !confirm("Delete " + entry.name + "? This cannot be undone.")
    )
      return;
    setBusy(true);
    setError("");
    try {
      const path =
        resource +
        (entry ? "/" + entry.id : "") +
        (body ? "" : "?revision=" + entry?.revision);
      await request(
        path,
        body ? { ...body, revision: entry?.revision } : {},
        body ? (entry ? "PUT" : "POST") : "DELETE",
      );
      if (body)
        setFormKeys((old) => ({ ...old, [resource]: old[resource] + 1 }));
      if (resource === "commodities") setCommodity(undefined);
      else setIndustry(undefined);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      window.scrollTo(0, 0);
    } finally {
      setBusy(false);
    }
  }
  function actions(entry: Commodity | Industry) {
    const resource = "locationId" in entry ? "industries" : "commodities";
    return (
      <div className="actions">
        <Button
          disabled={busy}
          aria-label={"Edit " + entry.name}
          onClick={() => {
            setError("");
            if ("locationId" in entry) setIndustry(entry);
            else setCommodity(entry);
            document
              .getElementById(resource)
              ?.scrollIntoView({ block: "start" });
          }}
        >
          <Pencil size={16} />
        </Button>
        <Button
          disabled={busy}
          variant="danger"
          aria-label={"Delete " + entry.name}
          onClick={() => write(resource, entry)}
        >
          <Trash2 size={16} />
        </Button>
      </div>
    );
  }
  return (
    <>
      <PageHeading
        title="Industries &amp; commodities"
        description="Define what your railroad carries and which businesses send or receive it."
      />
      {error && <p role="alert">{error}</p>}
      <div className="panels">
        <section id="commodities">
          <h2>
            Commodities <em>{commodities.length}</em>
          </h2>
          <form
            className="stack"
            key={commodity?.id ?? formKeys.commodities}
            onSubmit={(e) => {
              e.preventDefault();
              void write("commodities", commodity, {
                name: new FormData(e.currentTarget).get("name"),
                unit: new FormData(e.currentTarget).get("unit"),
              });
            }}
          >
            <label>
              Commodity name
              <input
                required
                name="name"
                defaultValue={commodity?.name}
                maxLength={80}
                placeholder="Coal"
              />
            </label>
            <label>
              Measurement unit
              <input
                name="unit"
                maxLength={24}
                defaultValue={commodity?.unit ?? "units"}
                placeholder="tons"
                required
              />
            </label>
            <div className="actions">
              <Button type="submit" variant="primary" disabled={busy}>
                {commodity ? "Save commodity" : "Add commodity"}
              </Button>
              {commodity && (
                <Button onClick={() => setCommodity(undefined)}>Cancel</Button>
              )}
            </div>
          </form>
          {commodities.map((c) => (
            <div className="item" key={c.id}>
              <div>
                <strong>{c.name}</strong> · {c.unit}
                <div className="meta">
                  Produced by{" "}
                  {industries.filter((i) => i.produces.includes(c.id)).length} ·
                  Consumed by{" "}
                  {industries.filter((i) => i.consumes.includes(c.id)).length}
                </div>
              </div>
              {actions(c)}
            </div>
          ))}
        </section>
        <section id="industries">
          <h2>
            Industries <em>{industries.length}</em>
          </h2>
          {!locations.length ? (
            <>
              <p>Add a service point such as a yard or siding.</p>
              <Button onClick={showLayout}>Open track layout</Button>
            </>
          ) : !commodities.length ? (
            <p>Add a commodity first.</p>
          ) : (
            <form
              className="stack"
              key={industry?.id ?? formKeys.industries}
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const produces = form.getAll("produces"),
                  consumes = form.getAll("consumes");
                if (!produces.length && !consumes.length) {
                  setError(
                    "Select at least one commodity the industry produces or consumes.",
                  );
                  window.scrollTo(0, 0);
                  return;
                }
                void write("industries", industry, {
                  name: form.get("name"),
                  locationId: form.get("locationId"),
                  produces,
                  consumes,
                });
              }}
            >
              <label>
                Industry name
                <input
                  required
                  name="name"
                  defaultValue={industry?.name}
                  maxLength={80}
                  placeholder="Mountain Coal Mine"
                />
              </label>
              <label>
                Service point
                <select
                  required
                  name="locationId"
                  defaultValue={industry?.locationId ?? ""}
                >
                  <option disabled value="">
                    Select a location
                  </option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {descriptions.get(l.id)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flows">
                {(["produces", "consumes"] as const).map((direction) => (
                  <fieldset key={direction}>
                    <legend>
                      {direction === "produces" ? "Produces" : "Consumes"}
                    </legend>
                    {commodities.map((c) => (
                      <label className="clear" key={c.id}>
                        <input
                          type="checkbox"
                          name={direction}
                          value={c.id}
                          defaultChecked={industry?.[direction].includes(c.id)}
                        />
                        {c.name}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              <div className="actions">
                <Button type="submit" variant="primary" disabled={busy}>
                  {industry ? "Save industry" : "Add industry"}
                </Button>
                {industry && (
                  <Button onClick={() => setIndustry(undefined)}>Cancel</Button>
                )}
              </div>
            </form>
          )}
          {industries.map((i) => (
            <div className="item" key={i.id}>
              <div>
                <strong>{i.name}</strong>
                <div className="meta">{descriptions.get(i.locationId)}</div>
                {i.produces.length > 0 && (
                  <div className="meta">
                    Produces {i.produces.map((id) => names.get(id)).join(", ")}
                  </div>
                )}
                {i.consumes.length > 0 && (
                  <div className="meta">
                    Consumes {i.consumes.map((id) => names.get(id)).join(", ")}
                  </div>
                )}
              </div>
              {actions(i)}
            </div>
          ))}
        </section>
      </div>
      <FreightPairs layout={layout} />
    </>
  );
}
