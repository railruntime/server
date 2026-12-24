import type { Equipment } from "./main";
export type NamedEntry = { id: string; name: string; revision: number };
export type Site = NamedEntry;
export type EconomyInfo = NamedEntry;
export type Network = Site & {
  economyId: string;
  siteId: string;
  x: number;
  y: number;
};
export type Place = {
  carLimit: number;
  loadSpots: string[];
  unloadSpots: string[];
  layoutId: string;
  id: string;
  name: string;
  kind: string;
  x: number;
  y: number;
};
export type Track = {
  id: string;
  name: string;
  a: string;
  b: string;
  color: string;
  bend: number;
  showLabel: boolean;
};
export type Consist = {
  drive?: Record<string, { trim: number; reversed: boolean }>;
  id: string;
  name: string;
  revision: number;
  members: string[];
};
export type Commodity = {
  id: string;
  name: string;
  revision: number;
  unit: string;
};
export type Industry = Omit<Commodity, "unit"> & {
  locationId: string;
  produces: string[];
  consumes: string[];
};
export type Layout = {
  economies: EconomyInfo[];
  sites: Site[];
  layouts: Network[];
  commodities: Commodity[];
  industries: Industry[];
  consists: Consist[];
  locations: Place[];
  tracks: Track[];
  positions: { equipmentId: string; locationId: string; revision: number }[];
};
export const label = (e: Equipment) =>
  [e.kind, e.reportingMark, e.roadNumber].filter(Boolean).join(" ");
export function locationName(layout: Layout, id: string) {
  return layout.locations.find((l) => l.id === id)?.name ?? "Unknown";
}
