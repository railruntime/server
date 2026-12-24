import { CheckpointMarkers } from "./planRFID";
import { TrainLayer, type TrainState } from "./testTrain";
import { SignalLayer } from "./signals";
import { colors, type Layer } from "./blocks";
import { useId, useMemo } from "react";
import type { Layout } from "./layoutModel";
import {
  divide,
  geometry,
  junctions,
  type Plan,
  type NamedRoute,
} from "./geometry";

export function PlanScene({
  plan,
  trains,
  route,
  aligned,
  livePositions,
  chooseTurnout,
  activeTurnout,
  layout,
  transparent = false,
  siteUnit,
  grid = false,
  zoom = 1,
  selected,
  blockLayer,
  signalMode = false,
  signalReadings,
  selection,
  focus,
  trace,
  location,
  select,
  pins = {},
  editing = false,
}: {
  plan: Plan;
  trains?: TrainState[];
  route?: NamedRoute;
  aligned?: boolean;
  livePositions?: Record<string, "normal" | "reverse" | "unknown"> | null;
  chooseTurnout?: (name: string) => void;
  activeTurnout?: string;
  layout: Layout;
  transparent?: boolean;
  siteUnit?: number;
  grid?: boolean;
  zoom?: number;
  selected?: number;
  blockLayer?: Layer;
  signalMode?: boolean;
  signalReadings: ReadonlyMap<string, string>;
  selection?: number[];
  focus?: number;
  trace?: number[];
  location?: string;
  select?: (id: string) => void;
  pins?: Record<string, string>;
  editing?: boolean;
}) {
  const d = plan.drawing;
  const positions = new Map(
    d.turnouts?.map((t) => [
      t.name,
      livePositions === undefined
        ? t.position
        : (livePositions?.[t.name] ?? "unknown"),
    ]),
  );
  const pattern = useId();
  const unit = siteUnit ?? Math.max(d.width / 960, d.height / 650);
  const stroke = unit * 10;
  const size = Math.max(d.grid, Math.ceil((unit * 6) / zoom / d.grid) * d.grid);
  const chosen = new Set(selection);
  const pathSegments = new Set(route?.entries.map((p) => Math.floor(p / 2)));
  const highlighted = new Set(trace);
  const joints = useMemo(() => junctions(d), [d]);
  const routes = new Set<number>();
  for (const t of d.turnouts ?? []) {
    const position = positions.get(t.name);
    if (position !== "normal" && position !== "reverse") continue;
    routes.add(t.common);
    routes.add(position === "normal" ? t.through : t.branch);
  }
  const group =
    focus === undefined ? undefined : (joints[focus] ?? joints[0])?.group;
  const counts = new Map<string, number>();
  for (const p of layout.positions)
    if (p.locationId)
      counts.set(p.locationId, (counts.get(p.locationId) ?? 0) + 1);
  return (
    <>
      {!transparent && (
        <rect width={d.width} height={d.height} fill="#faf9f2" />
      )}
      {!transparent && <PlanBackground plan={plan} />}
      {grid && (
        <>
          <defs>
            <pattern
              id={pattern}
              width={size}
              height={size}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={"M0 " + size + "V0H" + size}
                fill="none"
                stroke="#789297"
                strokeOpacity=".38"
                strokeWidth={unit}
              />
            </pattern>
          </defs>
          <rect
            width={d.width}
            height={d.height}
            fill={"url(#" + pattern + ")"}
          />
        </>
      )}
      {d.segments.map((s, i) => {
        const path = geometry(s).path;
        return (
          <g key={i} fill="none" strokeLinejoin="round">
            {pathSegments.has(i) && (
              <path
                data-route={route?.name}
                data-aligned={aligned}
                d={path}
                stroke="#2469c5"
                strokeWidth={stroke + unit * 22}
                strokeDasharray={
                  aligned ? undefined : unit * 14 + " " + unit * 9
                }
                pointerEvents="none"
              />
            )}
            {blockLayer &&
              s.block &&
              (!blockLayer.name || s.block === blockLayer.name) && (
                <path
                  data-block={s.block}
                  data-state={blockLayer.readings.get(s.block) ?? "unknown"}
                  d={path}
                  stroke={colors[blockLayer.readings.get(s.block) ?? "unknown"]}
                  strokeWidth={stroke + unit * 12}
                  strokeLinecap="round"
                />
              )}
            {chosen.has(i) && (
              <path
                d={path}
                stroke="#f5a328"
                strokeWidth={stroke + unit * 8}
                strokeLinecap="round"
              />
            )}
            {highlighted.has(i) && (
              <path
                d={path}
                stroke="#0a9381"
                strokeWidth={stroke + unit * 10}
                strokeLinecap="round"
              />
            )}
            {i === selected && !trace && (
              <path
                d={path}
                stroke="#ed9439"
                strokeWidth={stroke + unit * 8}
                strokeLinecap="round"
              />
            )}
            <path
              d={path}
              stroke="#977960"
              strokeWidth={stroke}
              strokeDasharray={stroke * 0.23 + " " + stroke * 0.34}
            />
            <path d={path} stroke="#30454a" strokeWidth={stroke * 0.69} />
            <path d={path} stroke="#e1d9c8" strokeWidth={stroke * 0.39} />
            {[0, 1].map((n) => {
              const port = i * 2 + n;
              const relevant = group?.includes(port);
              if (!relevant && !routes.has(port)) return null;

              return (
                <g key={n} pointerEvents="none">
                  <path
                    d={path}
                    pathLength="100"
                    stroke={routes.has(port) ? "#087d68" : "#de8720"}
                    strokeWidth={stroke * 0.58}
                    strokeDasharray={n ? "0 78 22 0" : "22 78"}
                  />
                </g>
              );
            })}
            {editing && (
              <path
                data-segment={i}
                d={path}
                stroke="transparent"
                strokeWidth={Math.max(stroke, unit * 18)}
              />
            )}
          </g>
        );
      })}
      {!editing && (
        <CheckpointMarkers
          segments={d.segments}
          interactive={false}
          scale={unit}
          active=""
        />
      )}
      {trains?.map((train) => (
        <TrainLayer key={train.route} train={train} drawing={d} unit={unit} />
      ))}
      {group?.map((port) => {
        const idx = Math.floor(port / 2);
        const point = divide(d.segments[idx], port % 2 ? 0.54 : 0.46)?.mid;
        if (!point) return null;
        return (
          <text
            key={port}
            x={point.x}
            y={point.y - unit * 10}
            pointerEvents="none"
            textAnchor="middle"
            fontSize={unit * 17}
            fontWeight="bold"
            fill="#102d34"
            stroke="#faf9f2"
            strokeWidth={unit * 5}
            paintOrder="stroke"
          >
            {idx + 1}
            {port % 2 ? "B" : "A"}
          </text>
        );
      })}
      {joints.map(({ at, turnout, group: legs }, i) => {
        const interactive = !!(turnout && chooseTurnout);
        const indicator =
          !turnout || positions.get(turnout.name) === "unknown"
            ? "?"
            : positions.get(turnout.name) === "normal"
              ? "N"
              : "R";
        const name = turnout
          ? turnout.name + " · " + indicator
          : "J" + (i + 1) + " ?";
        const edge =
          at.x < unit * 90
            ? "start"
            : at.x > d.width - unit * 90
              ? "end"
              : "middle";
        return (
          <g
            key={i}
            data-junction={i}
            pointerEvents={
              !interactive && focus === undefined ? "none" : "auto"
            }
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-label={
              interactive ? "Select turnout " + turnout.name : undefined
            }
            aria-pressed={
              interactive ? activeTurnout === turnout.name : undefined
            }
            style={interactive ? { cursor: "pointer" } : undefined}
            onClick={() => {
              if (interactive) chooseTurnout(turnout.name);
            }}
            onKeyDown={(e) => {
              if (interactive && (e.key === "Enter" || e.key === " ")) {
                e.preventDefault();
                chooseTurnout(turnout.name);
              }
            }}
            transform={
              "translate(" + at.x + " " + at.y + ") scale(" + unit + ")"
            }
          >
            <circle
              r={
                group === legs ||
                (interactive && activeTurnout === turnout.name)
                  ? 14
                  : 9
              }
              fill={indicator !== "?" ? "#066959" : "#9f4d10"}
              stroke="#fff"
              strokeWidth={2}
            />
            <text
              textAnchor="middle"
              y="4"
              fontSize="12"
              fill="#fff"
              fontWeight="bold"
            >
              {indicator}
            </text>
            <text
              y={at.y > d.height - unit * 44 ? -38 : 38}
              textAnchor={edge}
              fontSize="15"
              fontWeight="bold"
              fill="#213f43"
              stroke="#faf9f2"
              strokeWidth="5"
              paintOrder="stroke"
            >
              {name}
            </text>
          </g>
        );
      })}
      {layout.locations.map((l) => {
        const p = d.pins[l.id];
        if (!p) return null;
        const text = [l.name, counts.get(l.id), pins[l.id]]
          .filter(Boolean)
          .join(" · ");
        const left = p.x > d.width / 2;
        const active = location === l.id || pins[l.id];
        return (
          <g
            key={l.id}
            data-location={l.id}
            transform={"translate(" + p.x + " " + p.y + ") scale(" + unit + ")"}
            className="planPin"
            role={select ? "button" : undefined}
            tabIndex={select ? 0 : undefined}
            aria-label={text}
            onClick={() => select?.(l.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                select?.(l.id);
              }
            }}
          >
            <circle
              r="9"
              stroke="#fff"
              strokeWidth="2.5"
              fill={active ? "#cd581f" : "#086d69"}
            />
            <text
              textAnchor={left ? "end" : "start"}
              x={left ? -14 : 14}
              y={p.y < unit * 22 ? 17 : -6}
              fontSize="16"
              fontWeight="700"
              stroke="#faf9f2"
              strokeWidth="5"
              paintOrder="stroke"
              fill={active ? "#963909" : "#172f33"}
            >
              {text}
            </text>
          </g>
        );
      })}
      <SignalLayer
        positions={positions}
        drawing={d}
        readings={signalReadings}
        unit={unit}
        interactive={signalMode}
      />
    </>
  );
}

export function PlanBackground({ plan }: { plan: Plan }) {
  const d = plan.drawing;
  const background = useMemo(
    () =>
      plan.image
        ? "data:image/" +
          (plan.image.startsWith("/9j/") ? "jpeg" : "png") +
          ";base64," +
          plan.image
        : undefined,
    [plan.image],
  );
  return background ? (
    <image
      href={background}
      x={d.offset.x}
      y={d.offset.y}
      width={(d.width * d.scale) / 100}
      height={(d.height * d.scale) / 100}
      preserveAspectRatio="xMinYMin meet"
      opacity={d.opacity / 100}
    />
  ) : null;
}
