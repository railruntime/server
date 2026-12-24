// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import { Button } from "./ui";

type Totals = {
  economyId: string;
  name: string;
  enabled: boolean;
  deliveries: number;
  revenue: string;
  deliveryCost: string;
  expenses: string;
  profit: string;
};
export type RailroadAccount = { fee: string; cost: string; totals: Totals };
export type SessionFinances = {
  railroad: Totals[];
  expenseRevision: number;
  expenses: {
    id: number;
    economyId: string;
    label: string;
    amount: string;
    actor: string;
    voidedBy: string;
  }[];
};
const credits = {
  required: true,
  inputMode: "decimal",
  pattern: "[0-9]{1,10}([.][0-9]{1,2})?",
  title: "Use up to ten digits and two decimal places.",
} as const;

function Balance({ row }: { row: Totals }) {
  return (
    <dl className="my-3 grid grid-cols-2 gap-3 border-y border-stone-200 py-3 text-sm md:grid-cols-4">
      {[
        ["Freight revenue", row.revenue],
        ["Delivery costs", row.deliveryCost],
        ["Other expenses", row.expenses],
        ["Operating profit", row.profit],
      ].map(([title, value]) => (
        <div key={title}>
          <dt className="text-stone-600">{title}</dt>
          <dd
            className={
              "m-0 break-all font-mono text-lg font-semibold tabular-nums " +
              (value.startsWith("-") ? "text-red-800" : "")
            }
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function RailroadFinances({
  account,
  running,
  busy,
  save,
}: {
  account: RailroadAccount;
  running: boolean;
  busy: boolean;
  save: (fields: object) => Promise<boolean>;
}) {
  const [edit, setEdit] = useState(false);
  const { totals, fee, cost } = account;
  return (
    <section aria-label="Railroad finances">
      <div className="stockTools">
        <h2>Railroad finances</h2>
        {!edit && (
          <Button disabled={busy || running} onClick={() => setEdit(true)}>
            Edit railroad rates
          </Button>
        )}
      </div>
      <p className="meta">
        {totals.enabled
          ? "Per delivery · " +
            fee +
            " credits earned, " +
            cost +
            " operating cost"
          : "Tracking off · existing totals are retained."}{" "}
        {running && "Pause the economy to edit rates."}
      </p>
      {edit && !running && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            if (
              await save({
                enabled: f.has("enabled"),
                fee: f.get("fee"),
                cost: f.get("cost"),
              })
            )
              setEdit(false);
          }}
        >
          <label className="clear">
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={totals.enabled}
            />{" "}
            Track railroad finances
          </label>
          <div className="coords">
            <label>
              Freight fee per delivery
              <input {...credits} name="fee" defaultValue={fee} />
            </label>
            <label>
              Operating cost per delivery
              <input {...credits} name="cost" defaultValue={cost} />
            </label>
          </div>
          <p className="meta">
            Applies when delivery is confirmed. Industry prices, discounts and
            transfer fees stay in industry accounts.
          </p>
          <div className="actions">
            <Button variant="primary" type="submit" disabled={busy}>
              Save railroad rates
            </Button>
            <Button disabled={busy} onClick={() => setEdit(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {(totals.enabled ||
        totals.deliveries > 0 ||
        totals.expenses !== "0.00") && (
        <>
          <Balance row={totals} />
          <p className="meta">
            {totals.deliveries} tracked deliveries · All sessions and solo
            operations in this economy. Record extra costs in Sessions.
          </p>
        </>
      )}
    </section>
  );
}

export function SessionFinance({
  report,
  editable,
  busy,
  save,
}: {
  report: SessionFinances;
  editable: boolean;
  busy: boolean;
  save: (action: string, fields: object) => Promise<boolean>;
}) {
  if (!report.railroad.length) return null;
  return (
    <section aria-label="Session finances" className="mt-5">
      <h3>Railroad finances · credits</h3>
      {report.railroad.map((row) => (
        <div key={row.economyId} className="mt-4">
          <strong>{row.name}</strong> · {row.deliveries} tracked deliveries
          <Balance row={row} />
          {report.expenses
            .filter((e) => e.economyId === row.economyId)
            .map((e) => (
              <div
                key={e.id}
                className="flex flex-wrap items-center gap-2 py-1 text-sm"
              >
                <span className={e.voidedBy ? "line-through" : ""}>
                  {e.label} · {e.amount}
                </span>
                <span className="text-stone-600">
                  Entered by {e.actor}
                  {e.voidedBy ? " · Voided by " + e.voidedBy : ""}
                </span>
                {editable && !e.voidedBy && (
                  <Button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Void " + e.label + " for " + e.amount + " credits?",
                        )
                      )
                        void save("voidExpense", { expenseId: e.id });
                    }}
                  >
                    Void
                  </Button>
                )}
              </div>
            ))}
          {editable && row.enabled && (
            <form
              className="mt-3 flex flex-wrap items-end gap-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const f = new FormData(form);
                if (
                  await save("expense", {
                    economyId: row.economyId,
                    name: f.get("name"),
                    amount: f.get("amount"),
                  })
                )
                  form.reset();
              }}
            >
              <label>
                Expense description
                <input
                  name="name"
                  required
                  maxLength={100}
                  placeholder="Fuel or maintenance"
                />
              </label>
              <label>
                Amount in credits
                <input {...credits} name="amount" placeholder="0.00" />
              </label>
              <Button type="submit" disabled={busy}>
                Record expense
              </Button>
            </form>
          )}
        </div>
      ))}
    </section>
  );
}
