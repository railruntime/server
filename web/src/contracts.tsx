// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import type { Stock } from "./economy";

export type Contract = {
  quantity: number;
  minutes: number;
  latePercent: number;
  delivered: number;
  dueIn: number;
};

export function Deadline({
  dueIn,
  latePercent,
}: {
  dueIn?: number;
  latePercent?: number;
}) {
  if (dueIn === undefined) return null;
  return (
    <span
      className={
        "block text-sm font-semibold " +
        (dueIn < 0
          ? "text-red-700"
          : dueIn === 0
            ? "text-amber-800"
            : "text-teal-800")
      }
    >
      {dueIn < 0
        ? -dueIn + " min overdue"
        : dueIn === 0
          ? "Due now"
          : "Due in " + dueIn + " min"}
      {!!latePercent && " · " + latePercent + "% late discount"}
    </span>
  );
}

export function ContractBalance({ stock: s }: { stock: Stock }) {
  const c = s.contract;
  if (!c) return null;
  return (
    <div className="mt-2 border-t border-stone-200 pt-2 text-sm">
      <strong>
        Contract · {c.quantity} {s.unit} every {c.minutes} min
      </strong>
      {c.dueIn > c.minutes ? (
        <div>Cycle complete · next release in {c.dueIn - c.minutes} min</div>
      ) : (
        <>
          <Deadline dueIn={c.dueIn} latePercent={c.latePercent} />
          <div>
            {c.delivered} delivered · {s.needed} {s.unit} to book
          </div>
          {s.demand < c.quantity - c.delivered - 0.0005 && (
            <div className="text-amber-800">Storage limits new bookings.</div>
          )}
        </>
      )}
    </div>
  );
}

export function ContractFields({ stock: s }: { stock: Stock }) {
  const [active, toggle] = useState(!!s.contract);
  return (
    <>
      <label className="clear">
        <input
          type="checkbox"
          name="contract"
          checked={active}
          onChange={(e) => toggle(e.target.checked)}
        />
        Recurring customer contract
      </label>
      {active && (
        <fieldset className="grid gap-3 rounded border border-stone-300 p-3">
          <label>
            Quantity per cycle ({s.unit})
            <input
              type="number"
              name="cycleQuantity"
              required
              min="0.001"
              step="0.001"
              max="1000000000"
              defaultValue={s.contract?.quantity}
            />
          </label>
          <div className="coords">
            <label>
              Cycle minutes
              <input
                type="number"
                required
                name="cycleMinutes"
                min={1}
                max={525600}
                defaultValue={s.contract?.minutes ?? 1440}
              />
            </label>
            <label>
              Late discount (%)
              <input
                type="number"
                required
                name="latePercent"
                min={0}
                max={100}
                defaultValue={s.contract?.latePercent ?? 0}
              />
            </label>
          </div>
          <p className="meta">
            Replaces threshold orders. Changing terms starts a fresh cycle now.
            Late deliveries reduce the sale price.
          </p>
        </fieldset>
      )}
      {!active && s.contract && (
        <p className="meta">
          Saving ends the contract and restores threshold orders.
        </p>
      )}
    </>
  );
}
