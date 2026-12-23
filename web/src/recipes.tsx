// SPDX-License-Identifier: AGPL-3.0-only
import type { Snapshot } from "./economy";
import { Button } from "./ui";

type Stocks = Snapshot["stocks"];

export function Recipes({
  stocks, running, busy, save,
}: {
  stocks: Stocks;
  running: boolean;
  busy: boolean;
  save: (body: object) => Promise<boolean>;
}) {
  const groups = new Map<string, Stocks>();
  for (const stock of stocks) {
    const group = groups.get(stock.industryId) ?? [];
    group.push(stock);
    groups.set(stock.industryId, group);
  }
  const eligible = [...groups].filter(([, group]) =>
    group.some((s) => s.direction === "consumes") &&
    group.some((s) => s.direction === "produces"),
  );
  if (!eligible.length) return null;
  return (
    <section className="recipes">
      <h2>Production recipes</h2>
      <p className="meta">
        Linked inventories run together at their hourly rates. Unchecked inventories
        run independently. {running ? "Pause the clock to edit." : "Clear all selections and save to unlink."}
      </p>
      {eligible.map(([industryId, group]) => {
        const linked = group.filter((s) => s.linked);
        const stops = linked.filter((s) => s.blocked).map((s) =>
          !s.enabled ? s.commodity + " disabled" : s.direction === "consumes"
            ? "Insufficient " + s.commodity : "No room for " + s.commodity,
        );
        return (
          <details key={industryId}>
            <summary>
              <strong>{group[0].industry}</strong> · {group[0].location}
              <span className={stops.length ? "demand" : "meta"}>
                {!linked.length ? "Independent" : stops.length
                  ? "Stopped · " + stops.join(", ")
                  : running ? "Producing" : "Ready"}
              </span>
            </summary>
            <form
              className="stack"
              onSubmit={async (event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                await save({ industryId, inputs: data.getAll("inputs"), outputs: data.getAll("outputs") });
              }}
            >
              <div className="coords">
                {(["consumes", "produces"] as const).map((dir) => (
                  <fieldset key={dir} disabled={running || busy}>
                    <legend>{dir === "consumes" ? "Inputs" : "Outputs"}</legend>
                    {group.filter((s) => s.direction === dir).map((s) => (
                      <label key={s.commodityId}>
                        <input type="checkbox" name={dir === "consumes" ? "inputs" : "outputs"}
                          value={s.commodityId} defaultChecked={s.linked} disabled={!s.rate} />
                        {s.commodity} · {s.rate ? s.rate + " " + s.unit + "/h" : "Set a positive inventory rate"}
                        {s.configured && !s.enabled && " (disabled)"}
                      </label>
                    ))}
                  </fieldset>
                ))}
              </div>
              {!running && <Button type="submit" disabled={busy}>Save recipe</Button>}
            </form>
          </details>
        );
      })}
    </section>
  );
}
