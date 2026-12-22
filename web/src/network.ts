// SPDX-License-Identifier: AGPL-3.0-only
import { createContext, useContext } from "react";
import { request } from "./request";
import type { Layout } from "./layoutModel";

export const NetworkContext = createContext("main");
export function useNetworkRequest() {
  const id = useContext(NetworkContext);
  return function scoped<T>(
    path: string,
    ...args: Parameters<typeof request> extends [string, ...infer R] ? R : never
  ) {
    return request<T>(
      path +
        (path.includes("?") ? "&" : "?") +
        "layoutId=" +
        encodeURIComponent(id),
      ...args,
    );
  };
}
export function onNetwork(layout: Layout, id: string): Layout {
  const locations = layout.locations.filter((l) => l.layoutId === id);
  const ids = new Set(locations.map((l) => l.id));
  return {
    ...layout,
    locations,
    tracks: layout.tracks.filter((t) => ids.has(t.a)),
    positions: layout.positions.filter((p) => ids.has(p.locationId)),
    industries: layout.industries.filter((i) => ids.has(i.locationId)),
  };
}
