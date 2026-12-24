type Motion = { speed: number; target: number; reverse: boolean };
export type Reading = Motion & {
  owner: string;
  functions?: string[];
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
  decoders: FleetFrame["decoders"] = {},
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
      const benches = (row.group ? units : [row]).flatMap((u) =>
        decoders[u.id]
          ? [{ id: u.id, name: u.name, reading: decoders[u.id] }]
          : [],
      );
      const layoutFault = !!r && (r.emergency || !r.connected);
      const fault = layoutFault || benches.some((b) => decoderFault(b.reading));
      const active = !!r?.owner || benches.some((b) => !!b.reading.owner);
      const rank = fault ? 0 : active ? 1 : row.out ? 3 : 2;
      return {
        ...row,
        units,
        fault,
        layoutFault,
        benches,
        active,
        rank,
        search: [
          row.name,
          r?.owner,
          ...units.map((u) => u.name),
          ...benches.map((b) => decoderSummary(b.reading)),
        ]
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

export type DecoderReading = {
  link?: string;
  storageError?: boolean;
  outOfService: boolean;
  profileId: string;
  synced: boolean;
  controlState?: string;
  name: string;
  online: boolean;
  owner?: string;
  requestedBy?: string;
  reservedFor?: string;
  recovery?: boolean;
  uncertain?: boolean;
  trip: boolean;
  speed?: number;
  demand?: number;
  motion: number;
  functions: string[] | null;
};
export type FleetFrame = {
  layout: Feed;
  decoders: Record<string, DecoderReading>;
};

export function decoderFault(d: DecoderReading) {
  return (
    !d.online ||
    !!d.storageError ||
    (!!d.link && d.link !== "on") ||
    d.controlState === "rejected" ||
    d.trip ||
    !!d.recovery ||
    !!d.uncertain ||
    d.demand === undefined
  );
}
export function decoderSummary(d: DecoderReading) {
  if (!d.online) return d.name + " · Offline";
  return [
    d.name,
    d.owner,
    d.trip && "Tripped",
    d.storageError && "Storage fault",
    d.link && d.link !== "on" && "Radio loss · " + d.link,
    d.controlState === "rejected" && "Command rejected",
    d.recovery && "Stop required",
    d.uncertain && "Control uncertain",
    d.demand === undefined
      ? "Telemetry unknown"
      : d.speed !== undefined
        ? "Speed " + d.speed / 10 + "%"
        : ["Motion unknown", "Stationary", "Moving"][d.motion],
    d.demand !== undefined && "Demand " + d.demand / 10 + "%",
    d.demand !== undefined && (d.functions?.join(", ") ?? "Functions unknown"),
    d.requestedBy && "Requested by " + d.requestedBy,
    d.reservedFor && "Reserved for " + d.reservedFor,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function layoutByEngine(layout: Feed) {
  const index = new Map<string, Reading>();
  for (const [id, r] of Object.entries(layout)) {
    if (!id.startsWith("consist:")) index.set(id, r);
  }
  for (const r of Object.values(layout)) {
    for (const unit of r.units ?? []) index.set(unit.id, { ...r, ...unit });
  }
  return index;
}
export function layoutSummary(r: Reading) {
  return [
    r.owner,
    r.emergency && "E-stop",
    !r.connected && "Link down",
    r.speed + "% " + (r.reverse ? "reverse" : "forward"),
    r.functions?.join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
}
