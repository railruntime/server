import { useChanges, type Change } from "./live";
import { useEffect, useRef, useState } from "react";
import { request } from "./request";
import type { Layout } from "./layoutModel";
import type { Snapshot } from "./economy";
import type { Board } from "./freight";
import type { Movement } from "./movements";
import type { Roster } from "./main";
import { inEconomy } from "./economies";
async function readEconomy(id: string) {
  if (!id) return { clock: null, stocks: [] };
  return request<Snapshot>(inEconomy("economy", id));
}
async function readFreight(id: string) {
  if (!id)
    return {
      trips: [],
      orders: [],
      receipts: [],
      crew: [],
      sessionName: "",
    } as Pick<Board, "trips" | "orders" | "crew" | "receipts" | "sessionName">;
  return request<Board>(inEconomy("freight", id));
}
async function readSnapshot(id: string) {
  const [layout, roster, economy, board, moves] = await Promise.all([
    request<Layout>("layout"),
    request<Roster>("roster"),
    readEconomy(id),
    readFreight(id),
    request<Movement[]>("movements"),
  ]);
  return { layout, roster, economy, board, moves, updated: new Date() };
}

export function useSnapshot(id: string) {
  const [data, setData] = useState<Awaited<ReturnType<typeof readSnapshot>>>();
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);
  const pending = useRef(false);
  async function update(change: Change = "all") {
    if (loading.current) {
      pending.current = true;
      return;
    }
    loading.current = true;
    try {
      // Clock ticks and freight transfers leave the map and journal intact.
      if (
        data &&
        !failed &&
        (change === "simulation" || change === "freight")
      ) {
        const [economy, board] = await Promise.all([
          readEconomy(id),
          readFreight(id),
        ]);
        setData({ ...data, economy, board, updated: new Date() });
      } else setData(await readSnapshot(id));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      if (pending.current) {
        pending.current = false;
        void update();
      }
    }
  }
  useChanges(["railroad", "simulation", "freight"], update);
  useEffect(() => {
    void update();
  }, []);
  return { data, failed, update };
}
