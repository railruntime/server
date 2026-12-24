// SPDX-License-Identifier: AGPL-3.0-only
import type { FunctionSetting } from "./functionProfile";
import type { Performance } from "./performancePresets";

export type Kind = "Locomotives" | "Functions" | "Performance";
export type Preset = {
  id?: string;
  revision?: number;
  name: string;
  profile?: FunctionSetting[];
  performance?: Performance;
};
export const kindOf = (item: Preset): Kind =>
  item.performance
    ? item.profile
      ? "Locomotives"
      : "Performance"
    : "Functions";
export const keyOf = (item: Preset) =>
  kindOf(item) + ":" + (item.revision ? item.id : "builtin:" + item.name);
export const endpoint = (kind: Kind) =>
  kind === "Functions" ? "function-templates" : "driving-templates";
export function catalog(...lists: Preset[][]) {
  return lists
    .flat()
    .sort(
      (a, b) =>
        Number(!!b.revision) - Number(!!a.revision) ||
        a.name.localeCompare(b.name, undefined, { numeric: true }),
    );
}
export function findPresets(items: Preset[], kind: Kind, query: string) {
  const text = query.trim().toLowerCase();
  return items.filter(
    (t) =>
      kindOf(t) === kind &&
      (t.name.toLowerCase().includes(text) ||
        t.profile?.some(
          (f) => f.enabled && f.label.toLowerCase().includes(text),
        )),
  );
}
export function snapshot(item: Preset, kind: Kind, replace: boolean) {
  return {
    ...(replace ? { id: item.id, revision: item.revision } : {}),
    name: item.name.trim(),
    ...(kind !== "Functions" ? { performance: item.performance } : {}),
    ...(kind !== "Performance" ? { profile: item.profile } : {}),
  };
}
