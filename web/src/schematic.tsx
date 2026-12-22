import { useRef, useState, useLayoutEffect, type PointerEvent } from "react";
import {
  MousePointer2,
  MapPinPlus,
  Waypoints,
  Plus,
  Minus,
  Scan,
  Factory,
  Warehouse,
  Landmark,
  GitBranch,
  Route,
  Signpost,
  ArrowLeftRight,
  TrainFront,
  MapPin,
  type LucideIcon,
} from "lucide-react";
import {
  newTrack,
  label,
  type Layout,
  type Place,
  type Track,
} from "./layoutModel";
import type { Equipment } from "./main";
import { Button } from "./ui";
import "./schematic.css";

import {
  W,
  H,
  SIZE,
  type Cell,
  fitGrid,
  gridCell,
  trackPaths,
  trackBounds,
  captionPoint,
} from "./grid";
const symbols: Record<string, LucideIcon> = {
  Yard: Warehouse,
  Industry: Factory,
  Station: Landmark,
  Turnout: GitBranch,
  Junction: Waypoints,
  Mainline: Route,
  Interchange: ArrowLeftRight,
  Siding: Signpost,
  "Engine terminal": TrainFront,
};
type DiagramProps = {
  equipment: Equipment[];
  layout: Layout;
  select?: (place: Place) => void;
};
export function Diagram({ layout, select, equipment }: DiagramProps) {
  if (!layout.locations.length) return null;
  return (
    <div className="mapWindow" tabIndex={0} aria-label="Track schematic">
      <Layer
        equipment={equipment}
        layout={layout}
        select={select}
        {...trackBounds(layout.locations, layout.tracks)}
      />
    </div>
  );
}

export function Layer({
  equipment,
  layout,
  select,
  width,
  height,
  left = 0,
  top = 0,
  highlight = [],
  pins,
  activeTrack,
}: DiagramProps & {
  width: number;
  height: number;
  left?: number;
  top?: number;
  highlight?: string[];
  pins?: Record<string, string>;
  activeTrack?: string;
}) {
  const { locations, tracks } = layout;
  const centers = new Map(
    locations.map((l) => [
      l.id,
      { x: (l.x - left - 0.5) * W, y: (l.y - top - 0.5) * H },
    ]),
  );
  const roster = new Map(equipment.map((item) => [item.id, label(item)]));
  const at = new Map<string, string[]>();
  for (const p of layout.positions) {
    if (!p.locationId) continue;
    const list = at.get(p.locationId) ?? [];
    list.push(roster.get(p.equipmentId) ?? "Unlisted equipment");
    at.set(p.locationId, list);
  }
  const captions: Cell[] = [];
  return (
    <div className="mapGrid" style={{ width, height }}>
      <svg width={width} height={height} aria-hidden="true">
        {trackPaths(locations, tracks).map(({ track: t, curve }) => {
          const d = curve.path;
          const caption =
            t.name.length > 20 ? t.name.slice(0, 19) + "…" : t.name;
          const point =
            t.showLabel && caption
              ? captionPoint(
                  { x: curve.x - left * W, y: curve.y - top * H },
                  centers.values(),
                  captions,
                  width,
                  height,
                )
              : undefined;
          if (point) captions.push(point);
          return (
            <g
              key={t.id}
              className={t.id === activeTrack ? "selectedLine" : undefined}
            >
              <title>{t.name}</title>
              <g transform={`translate(${-left * W} ${-top * H})`}>
                <path
                  d={d}
                  stroke="#a4adb0"
                  strokeWidth="12"
                  strokeDasharray="2 7"
                />
                <path d={d} stroke="#23353a" strokeWidth="9" />
                <path d={d} stroke={t.color} strokeWidth="7" />
                <path
                  className="railCore"
                  d={d}
                  stroke="#f9f8f4"
                  strokeWidth="2"
                />
              </g>
              {point && (
                <text className="lineLabel" x={point.x} y={point.y}>
                  {caption}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {locations.map((l) => {
        const c = centers.get(l.id)!;
        const listed = at.get(l.id) ?? [];
        const Symbol = symbols[l.kind] ?? MapPin;
        return (
          <button
            type="button"
            key={l.id}
            className="node"
            data-location={l.id}
            aria-pressed={select ? highlight.includes(l.id) : undefined}
            data-selected={highlight.includes(l.id) || undefined}
            style={{ left: c.x, top: c.y }}
            title={[l.name + " · " + l.x + ", " + l.y, ...listed].join("\n")}
            disabled={!select}
            onClick={() => select?.(l)}
          >
            {pins?.[l.id] && <span className="dispatchPin">{pins[l.id]}</span>}
            <strong>{l.name}</strong>
            <span className="nodeInfo">
              <Symbol size={14} aria-hidden />
              {l.kind}
              {listed.length > 0 && (
                <b aria-label={listed.length + " recorded here"}>
                  <TrainFront size={12} />
                  {listed.length}
                </b>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

const tools = [
  ["Select", MousePointer2],
  ["Place", MapPinPlus],
  ["Connect", Waypoints],
] as const;
type Tool = (typeof tools)[number][0];
type Gesture = {
  id: number;
  startX: number;
  startY: number;
  left: number;
  top: number;
  node?: Place;
  moved: boolean;
};
type PlannerProps = {
  equipment: Equipment[];
  layout: Layout;
  place?: Place;
  track?: Track;
  busy: boolean;
  onPlace: (p: Place) => void;
  onTrack: (t: Track) => void;
};
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
export function Planner({
  equipment,
  layout,
  place,
  track,
  busy,
  onPlace,
  onTrack,
}: PlannerProps) {
  const { locations, tracks } = layout;
  const view = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [tool, setTool] = useState<Tool>("Select");
  const [origin, setOrigin] = useState<string>();
  const first = locations.find((l) => l.id === origin);
  const [point, setPoint] = useState<Cell>();
  const [drag, setDrag] = useState<Place>();
  const [notice, setNotice] = useState("");
  const [zoom, setZoom] = useState(1);
  const center = useRef<Cell | null>(null);
  const draft = drag ?? place;
  const preview =
    draft?.id && !occupied(draft, draft.id)
      ? locations.map((l) => (l.id === draft.id ? draft : l))
      : locations;
  function changeTool(next: Tool) {
    gesture.current = null;
    setTool(next);
    setOrigin(undefined);
    setDrag(undefined);
    setPoint(undefined);
    setNotice("");
  }
  function scaleTo(scale: number, x?: number, y?: number) {
    const el = view.current!;
    const next = {
      x: x ?? (el.scrollLeft + el.clientWidth / 2) / zoom,
      y: y ?? (el.scrollTop + el.clientHeight / 2) / zoom,
    };
    if (scale === zoom)
      el.scrollTo(
        next.x * zoom - el.clientWidth / 2,
        next.y * zoom - el.clientHeight / 2,
      );
    else {
      center.current = next;
      setZoom(scale);
    }
  }
  useLayoutEffect(() => {
    const el = view.current!;
    if (center.current) {
      el.scrollTo(
        center.current.x * zoom - el.clientWidth / 2,
        center.current.y * zoom - el.clientHeight / 2,
      );
      center.current = null;
    }
  }, [zoom]);
  function fit() {
    const el = view.current!;
    const frame = fitGrid(
      preview,
      el.clientWidth,
      el.clientHeight,
      preview.length ? trackBounds(preview, lines) : undefined,
    );
    scaleTo(frame.scale, frame.x, frame.y);
  }
  useLayoutEffect(() => {
    fit();
  }, []);
  function select(l: Place) {
    if (busy) return;
    if (tool === "Place") {
      setNotice("That cell is occupied. Choose an empty cell.");
      return;
    }
    if (tool === "Connect") {
      if (!first) {
        setOrigin(l.id);
        setNotice("");
        return;
      }
      if (first.id === l.id) {
        setNotice("Choose a different location for the second endpoint.");
        return;
      }
      onTrack(newTrack(first.id, l.id));
    } else onPlace(l);
    changeTool("Select");
  }
  function cellAt(e: PointerEvent<HTMLDivElement>) {
    const el = e.currentTarget,
      rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left - el.clientLeft,
      y = e.clientY - rect.top - el.clientTop;
    if (x < 0 || y < 0 || x >= el.clientWidth || y >= el.clientHeight) return;
    return gridCell(el.scrollLeft + x, el.scrollTop + y, zoom);
  }
  function occupied(cell: Cell, id?: string) {
    return locations.some((l) => l.id !== id && same(l, cell));
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || busy || !cellAt(e)) return;
    const el = e.currentTarget;
    const node = (e.target as HTMLElement).closest<HTMLElement>(
      "[data-location]",
    );
    gesture.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      left: el.scrollLeft,
      top: el.scrollTop,
      node: preview.find((l) => l.id === node?.dataset.location),
      moved: false,
    };
    el.setPointerCapture(e.pointerId);
    setNotice("");
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    const g = gesture.current,
      cell = cellAt(e);
    if (!g) {
      if (tool === "Place") setPoint(cell);
      return;
    }
    if (g.id !== e.pointerId) return;
    const dx = e.clientX - g.startX,
      dy = e.clientY - g.startY;
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    g.moved = true;
    if (g.node && tool === "Select") {
      setPoint(cell);
      setDrag(
        cell && !occupied(cell, g.node.id) ? { ...g.node, ...cell } : undefined,
      );
    } else {
      setPoint(undefined);
      e.currentTarget.scrollTo(g.left - dx, g.top - dy);
    }
  }
  function stop(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    setDrag(undefined);
    setPoint(undefined);
    const cell = cellAt(e);
    if (!cell || busy) return;
    if (g.moved) {
      if (!g.node || tool !== "Select" || same(cell, g.node)) return;
      if (occupied(cell, g.node.id)) {
        setNotice("That cell is occupied. The location stayed in place.");
        return;
      }
      onPlace({ ...g.node, ...cell });
      return;
    }
    if (g.node) {
      select(g.node);
      return;
    }
    if (tool === "Place") {
      if (occupied(cell)) {
        setNotice("That cell is occupied. Choose an empty cell.");
        return;
      }
      onPlace({ id: "", name: "", kind: "Yard", ...cell });
      changeTool("Select");
    }
  }
  const lines = track?.id
    ? tracks.map((t) => (t.id === track.id ? track : t))
    : track
      ? [...tracks, track]
      : tracks;
  const target =
    point ??
    (place && (!place.id || occupied(place, place.id)) ? place : undefined);
  const help =
    tool === "Connect"
      ? first
        ? "From " + first.name + " · Select the other endpoint."
        : "Select the first endpoint."
      : tool === "Place"
        ? "Choose an empty cell, then name the location below."
        : !locations.length && !place
          ? "Choose Place and select a grid cell, or use the form below."
          : place
            ? "Check the location below and save or cancel the preview."
            : track
              ? "Review the endpoints below, then add or save the track."
              : "Drag the grid to pan. Drag a location to reposition it. Select a location to edit.";
  return (
    <section
      className="list planner"
      onKeyDown={(e) => {
        if (e.key === "Escape") changeTool("Select");
      }}
    >
      <div className="plannerBar">
        <div role="group" aria-label="Editing tools">
          {tools.map(([name, Icon]) => (
            <Button
              key={name}
              aria-pressed={tool === name}
              disabled={busy || (name === "Connect" && locations.length < 2)}
              onClick={() => changeTool(name)}
            >
              <Icon size={16} />
              {name}
            </Button>
          ))}
        </div>
        <div role="group" aria-label="Zoom controls">
          <Button
            aria-label="Zoom out"
            disabled={zoom <= 0.015}
            onClick={() => scaleTo(Math.max(0.015, zoom / 1.25))}
          >
            <Minus size={16} />
          </Button>
          <Button
            aria-label="Reset zoom"
            title="Actual size"
            onClick={() => scaleTo(1)}
          >
            {Math.round(zoom * 100)}%
          </Button>
          <Button
            aria-label="Zoom in"
            disabled={zoom >= 2}
            onClick={() => scaleTo(Math.min(2, zoom * 1.25))}
          >
            <Plus size={16} />
          </Button>
          <Button onClick={fit}>
            <Scan size={16} />
            Fit
          </Button>
        </div>
      </div>
      <div className="plannerHint" role="status">
        {notice || help}
      </div>
      <div
        ref={view}
        tabIndex={0}
        role="region"
        aria-label="Track schematic"
        className="plot"
        data-tool={tool}
        // Pointer-up already handles taps. Keep keyboard and assistive clicks.
        onClickCapture={(e) => {
          if (e.detail > 0) e.stopPropagation();
        }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerLeave={() => {
          if (!gesture.current) setPoint(undefined);
        }}
        onLostPointerCapture={(e) => {
          if (gesture.current?.id === e.pointerId) {
            gesture.current = null;
            setDrag(undefined);
            setPoint(undefined);
          }
        }}
      >
        <div
          className="paper"
          style={{
            width: SIZE * W * zoom,
            height: SIZE * H * zoom,
            backgroundSize: W * zoom + "px " + H * zoom + "px",
          }}
        >
          <div
            style={{
              width: SIZE * W,
              transform: "scale(" + zoom + ")",
              transformOrigin: "top left",
            }}
          >
            <Layer
              equipment={equipment}
              layout={{ ...layout, locations: preview, tracks: lines }}
              width={W * SIZE}
              height={H * SIZE}
              select={select}
              highlight={
                first
                  ? [first.id]
                  : draft
                    ? [draft.id]
                    : track
                      ? [track.a, track.b]
                      : []
              }
              activeTrack={track?.id}
            />
            {target && (
              <div
                className="cellMark"
                data-blocked={occupied(target, drag?.id) || undefined}
                style={{
                  left: (target.x - 1) * W,
                  top: (target.y - 1) * H,
                  width: W,
                  height: H,
                }}
              >
                {target.x}, {target.y}
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="plannerFoot">
        <div>
          {locations.length} {locations.length === 1 ? "location" : "locations"}{" "}
          · {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
        </div>
        <div>Manual records only · Crossings connect only at endpoints</div>
      </div>
    </section>
  );
}
