type Motion = { speed: number; target: number; reverse: boolean };
export type Reading = Motion & {
  owner: string;
  connected: boolean;
  emergency: boolean;
  units?: (Motion & { id: string })[];
};
export type Feed = Record<string, Reading>;
type Engine = { id: string; name: string; out: boolean };
export function monitorRows(
  feed: Feed,
  engines: Engine[],
  consists: { id: string; name: string }[],
) {
  const names = new Map(engines.map((e) => [e.id, e]));
  const grouped = new Set<string>();
  const rows: {
    id: string;
    name: string;
    out: boolean;
    group: boolean;
    reading?: Reading;
  }[] = [];
  for (const train of consists) {
    const id = "consist:" + train.id;
    const reading = feed[id];
    if (!reading) continue;
    for (const u of reading.units ?? []) grouped.add(u.id);
    rows.push({
      id,
      name: train.name,
      group: true,
      reading,
      out: !!reading.units?.some((u) => names.get(u.id)?.out),
    });
  }
  for (const e of engines) {
    if (!grouped.has(e.id))
      rows.push({ ...e, group: false, reading: feed[e.id] });
  }
  return rows
    .map((row) => {
      const r = row.reading;
      const units =
        r?.units?.map((u) => ({
          ...u,
          name: names.get(u.id)?.name ?? "Unknown locomotive",
        })) ?? [];
      const fault = !!r && (r.emergency || !r.connected);
      const rank = fault ? 0 : r?.owner ? 1 : row.out ? 3 : 2;
      return {
        ...row,
        units,
        fault,
        rank,
        search: [row.name, r?.owner, ...units.map((u) => u.name)]
          .join(" ")
          .toLowerCase(),
      };
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        a.name.localeCompare(b.name, undefined, { numeric: true }) ||
        a.id.localeCompare(b.id),
    );
}
