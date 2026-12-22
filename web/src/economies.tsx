// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { Settings2, X } from "lucide-react";
import { Button } from "./ui";
import type { Layout, Network, EconomyInfo } from "./layoutModel";
import { request } from "./request";

export const inEconomy = (path: string, id: string) =>
  path + "?economyId=" + encodeURIComponent(id);

type Props = {
  layout: Layout;
  current: EconomyInfo;
  manage: boolean;
  change: (id: string) => void;
  refresh: () => Promise<void>;
};

export function EconomySelector(props: Props) {
  const { layout, current, change, manage } = props;
  const [open, toggle] = useState(false);
  const count = layout.layouts.filter((l) => l.economyId === current.id).length;
  return (
    <div className="mb-4 border-b border-stone-300 pb-3">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Selected economy"
          className="min-w-0! max-w-full w-auto!"
          value={current.id}
          onChange={(e) => change(e.target.value)}
        >
          {layout.economies.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <span className="meta">
          {count} {count === 1 ? "layout" : "layouts"}
        </span>
        {manage && (
          <Button aria-pressed={open} onClick={() => toggle(!open)}>
            <Settings2 size={16} />
            Manage economies
          </Button>
        )}
      </div>
      {manage && open && <Manager {...props} close={() => toggle(false)} />}
    </div>
  );
}

function Manager({
  layout,
  current,
  refresh,
  change,
  close,
}: Props & { close: () => void }) {
  const [create, setCreate] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState("");
  const [message, notify] = useState("");
  async function save(work: () => Promise<string>) {
    wait(true);
    report("");
    notify("");
    try {
      const message = await work();
      await refresh();
      notify(message);
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="mt-3">
      <div className="flex items-center justify-between gap-2">
        <h2>Economies</h2>
        <Button aria-label="Close economy manager" onClick={close}>
          <X size={16} />
        </Button>
      </div>
      <form
        className="flex flex-wrap items-end gap-2 my-3"
        key={current.id + ":" + current.revision + String(create)}
        onSubmit={(e) => {
          e.preventDefault();
          const name = new FormData(e.currentTarget).get("name");
          void save(async () => {
            const result = await request<EconomyInfo>(
              create ? "economies" : "economies/" + current.id,
              { name, revision: create ? undefined : current.revision },
              create ? "POST" : "PUT",
            );
            change(result.id);
            setCreate(false);
            return create
              ? "Created " + result.name + " with a paused clock."
              : "Saved " + result.name + ".";
          });
        }}
      >
        <label className="min-w-0">
          Economy name
          <input
            required
            maxLength={80}
            name="name"
            defaultValue={create ? "" : current.name}
          />
        </label>
        <Button variant="primary" type="submit" disabled={busy}>
          {create ? "Create economy" : "Rename economy"}
        </Button>
        <Button
          disabled={busy}
          onClick={() => {
            setCreate(!create);
            report("");
            notify("");
          }}
        >
          {create ? "Cancel" : "New economy"}
        </Button>
      </form>
      <h3>Layout assignments</h3>
      <p className="meta">
        Layouts in the same economy share a clock and freight demand. Pause both
        clocks and finish active orders before moving a layout. Stock stays with
        the layout and freezes when unassigned.
      </p>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {layout.sites.map((site) => {
        const items = layout.layouts.filter((l) => l.siteId === site.id);
        if (!items.length) return null;
        return (
          <div className="mt-4" key={site.id}>
            <strong>{site.name}</strong>
            {items.map((l) => (
              <Assignment
                key={l.id + ":" + l.revision}
                network={l}
                economies={layout.economies}
                busy={busy}
                submit={(id) =>
                  void save(async () => {
                    await request(
                      "layouts/" + l.id + "/economy",
                      { economyId: id, revision: l.revision },
                      "PUT",
                    );
                    return (
                      l.name +
                      " · " +
                      (layout.economies.find((e) => e.id === id)?.name ??
                        "No economy")
                    );
                  })
                }
              />
            ))}
          </div>
        );
      })}
    </section>
  );
}
function Assignment({
  network,
  economies,
  busy,
  submit,
}: {
  network: Network;
  economies: EconomyInfo[];
  busy: boolean;
  submit: (id: string) => void;
}) {
  const [id, choose] = useState(network.economyId);
  return (
    <div className="grid items-center grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2 border-t border-stone-200 py-2 mt-1">
      <span className="col-span-2 sm:col-span-1 break-words">
        {network.name}
      </span>
      <select
        aria-label={"Economy for " + network.name}
        className="min-w-0!"
        disabled={busy}
        value={id}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">No economy</option>
        {economies.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name}
          </option>
        ))}
      </select>
      <Button
        disabled={busy || id === network.economyId}
        onClick={() => submit(id)}
      >
        Apply
      </Button>
    </div>
  );
}
