import { useId, useMemo } from "react";
import type { Layout } from "./layoutModel";
import { geometry, type Plan } from "./geometry";

export function PlanScene({
  plan,
  layout,
  grid = false,
  zoom = 1,
  selected,
  location,
  select,
  pins = {},
  editing = false,
}: {
  plan: Plan;
  layout: Layout;
  grid?: boolean;
  zoom?: number;
  selected?: number;
  location?: string;
  select?: (id: string) => void;
  pins?: Record<string, string>;
  editing?: boolean;
}) {
  const d = plan.drawing;
  const pattern = useId();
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
  const unit = Math.max(d.width / 960, d.height / 650);
  const stroke = unit * 10;
  const size = Math.max(d.grid, Math.ceil((unit * 6) / zoom / d.grid) * d.grid);
  const counts = new Map<string, number>();
  for (const p of layout.positions)
    if (p.locationId)
      counts.set(p.locationId, (counts.get(p.locationId) ?? 0) + 1);
  return (
    <>
      <rect width={d.width} height={d.height} fill="#faf9f2" />
      {background && (
        <image
          href={background}
          x={d.offset.x}
          y={d.offset.y}
          width={(d.width * d.scale) / 100}
          height={(d.height * d.scale) / 100}
          preserveAspectRatio="xMinYMin meet"
          opacity={d.opacity / 100}
        />
      )}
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
            {i === selected && (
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
    </>
  );
}
