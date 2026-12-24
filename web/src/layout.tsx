import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  MousePointer2,
  Hand,
  Minus,
  Plus,
  Undo2,
  Redo2,
  Scan,
  ScanLine,
  MapPin,
  Trash2,
  Save,
  Slash,
  Orbit,
  Spline,
  GitFork,
  Layers,
  TrafficCone,
} from "lucide-react";
import { useNetworkRequest } from "./network";
import { Button, PageHeading } from "./ui";
import { BoardButton } from "./board";
import { CheckpointMarkers, CheckpointPanel } from "./planRFID";
import { PlanScene } from "./planScene";
import {
  checkpointParameter,
  placeCheckpoint,
  distance,
  geometry,
  divide,
  junctions,
  moveJoint,
  removeSegment,
  splitSegment,
  ports,
  snap,
  type Plan,
  type Segment,
  type Point,
} from "./geometry";
import type { Equipment } from "./main";
import { Dimensions, Locations, Radius } from "./planPanels";
import type { Layout } from "./layoutModel";
import { TurnoutPanel, TraceResult, type Trace } from "./turnouts";
import { BlockPanel, useDetection } from "./blocks";
import { RouteBuilder, SavedRoutes } from "./routes";
import { SignalPanel } from "./signals";
import "./physical.css";
export * from "./layoutModel";

const tools = [
  ["select", "Select", MousePointer2],
  ["pan", "Pan", Hand],
  ["straight", "Straight", Slash],
  ["arc", "Arc", Orbit],
  ["flex", "Flex", Spline],
  ["turnout", "Turnouts", GitFork],
  ["blocks", "Blocks", Layers],
  ["signals", "Signals", TrafficCone],
  ["rfid", "RFID", ScanLine],
  ["pin", "Pin", MapPin],
] as const;
type Tool = (typeof tools)[number][0];
type Props = {
  layout: Layout;
  equipment: Equipment[];
  refresh: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
};
const base = { zoom: 1, x: 0, y: 0 };
type Drag = { point: Point; start: Plan; part: string; camera: typeof base };

export function LayoutEditor(props: Props) {
  const request = useNetworkRequest();
  const [plan, set] = useState<Plan>();
  const [error, report] = useState("");
  function load() {
    report("");
    void request<Plan>("layout/plan")
      .then(set)
      .catch((e) => report(e.message));
  }
  useEffect(load, []);
  return plan ? (
    <Editor {...props} initial={plan} />
  ) : error ? (
    <section>
      <p role="alert">{error}</p>
      <Button onClick={load}>Retry</Button>
    </section>
  ) : (
    <section>Loading track plan…</section>
  );
}

function Editor({
  layout,
  refresh,
  equipment,
  initial,
  onDirty,
}: Props & { initial: Plan }) {
  const request = useNetworkRequest();
  const [saved, store] = useState(initial);
  const [plan, set] = useState(initial);
  const [past, undo] = useState<Plan[]>([]);
  const [future, redo] = useState<Plan[]>([]);
  const [tool, choose] = useState<Tool>("select");
  const [points, mark] = useState<Point[]>([]);
  const [cursor, hover] = useState<Point>();
  const [selected, pick] = useState<number>();
  const [checkpoint, selectCheckpoint] = useState("");
  const [pin, pinId] = useState("");
  const [camera, view] = useState(base);
  const [grid, toggle] = useState(true);
  const [busy, pending] = useState(false);
  const [error, report] = useState("");
  const [tab, show] = useState<
    "Plan" | "Image" | "Locations" | "Turnouts" | "Blocks" | "Signals" | "RFID"
  >("Plan");
  const [focus, focusJoint] = useState(0);
  const [count, trim] = useState(Infinity);
  const [trace, setTrace] = useState<Trace>();
  const [fraction, setFraction] = useState(50);
  const ticket = useRef(0);
  function clearTrace() {
    ticket.current++;
    trim(Infinity);
    setTrace(undefined);
  }
  async function follow(start: number) {
    clearTrace();
    const id = ticket.current;
    report("");
    try {
      const next = await request<Trace>("layout/trace", { drawing: d, start });
      if (ticket.current === id) setTrace(next);
    } catch (e) {
      if (ticket.current === id) report((e as Error).message);
    }
  }
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const d = plan.drawing,
    segment = selected === undefined ? undefined : d.segments[selected];
  const dirty = saved !== plan;
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const [selection, selectTracks] = useState<number[]>([]);
  const [signal, selectSignal] = useState(-1);
  const monitor = useDetection(
    !dirty && (tab === "Blocks" || !!d.signals?.length)
      ? saved.revision
      : undefined,
  );
  const unit = Math.max(d.width / 960, d.height / 650);
  const [size, resize] = useState({ w: 960, h: 650 });
  useEffect(() => {
    const el = svg.current!;
    const observer = new ResizeObserver(() =>
      resize({ w: el.clientWidth || 960, h: el.clientHeight || 650 }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const scale =
    Math.max((d.width + unit * 32) / size.w, (d.height + unit * 32) / size.h) /
    camera.zoom;
  const draw = tool === "straight" || tool === "flex" || tool === "arc";
  function cancel() {
    selectSignal(-1);
    selectTracks([]);
    clearTrace();
    mark([]);
    hover(undefined);
    pick(undefined);
    drag.current = null;
  }
  function mode(t: Tool) {
    cancel();
    choose(t);
    if (t === "turnout") {
      show("Turnouts");
      focusJoint(0);
    } else if (t === "blocks") show("Blocks");
    else if (t === "signals") show("Signals");
    else if (t === "rfid") show("RFID");
    else if (t === "pin") show("Locations");
    else if (t !== "pan") show("Plan");
  }
  function commit(next: Plan, previous = plan) {
    if (previous === next) return;
    clearTrace();
    if (
      next.drawing.segments !== previous.drawing.segments &&
      next.drawing.turnouts?.length &&
      junctions(next.drawing).some((j) => j.turnout && j.group.length !== 3)
    ) {
      set(previous);
      report(
        "A turnout needs exactly three legs. Split the track farther along for another branch.",
      );
      return;
    }
    undo((list) => [...list.slice(-49), previous]);
    redo([]);
    set(next);
    report("");
  }
  function patch(fields: Partial<Plan["drawing"]>) {
    commit({ ...plan, drawing: { ...d, ...fields } });
  }
  function back() {
    if (points.length) {
      mark(points.slice(0, -1));
      return;
    }
    if (!past.length) return;
    cancel();
    redo([...future, plan]);
    set(past[past.length - 1]);
    undo(past.slice(0, -1));
  }
  function forward() {
    if (!future.length) return;
    cancel();
    undo([...past, plan]);
    set(future[future.length - 1]);
    redo(future.slice(0, -1));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") mode("select");
    }
    function warn(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function leaving(e: MouseEvent) {
      if (
        !dirty ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        e.altKey ||
        e.button !== 0
      )
        return;
      const link =
        e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (
        link &&
        link.getAttribute("href") !== location.hash &&
        !confirm("Leave Track layout and discard unsaved plan edits?")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    document.addEventListener("click", leaving, true);
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("click", leaving, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", warn);
    };
  }, [dirty]);
  async function save() {
    pending(true);
    report("");
    try {
      const pins = Object.fromEntries(
        Object.entries(d.pins).filter(([id]) =>
          layout.locations.some((l) => l.id === id),
        ),
      );
      const next = {
        ...plan,
        drawing: { ...d, pins },
        revision: saved.revision,
      };
      const result = await request<Pick<Plan, "revision" | "drawing">>(
        "layout/plan?includeDrawing=true",
        next,
        "PUT",
      );
      next.revision = result.revision;
      next.drawing = result.drawing;
      store(next);
      set(next);
    } catch (e) {
      report((e as Error).message);
    } finally {
      pending(false);
    }
  }
  async function reload() {
    if (
      dirty &&
      !confirm("Discard unsaved drawing changes and load the saved plan?")
    )
      return;
    pending(true);
    try {
      const next = await request<Plan>("layout/plan");
      store(next);
      set(next);
      undo([]);
      redo([]);
      cancel();
      view(base);
      report("");
    } catch (e) {
      report((e as Error).message);
    } finally {
      pending(false);
    }
  }
  async function upload(file: File) {
    if (
      !["image/jpeg", "image/png"].includes(file.type) ||
      !file.size ||
      file.size > 5 * 1024 * 1024
    ) {
      report("Choose a JPEG or PNG up to 5 MiB.");
      return;
    }
    pending(true);
    try {
      const reader = new FileReader();
      const url = await new Promise<string>((ok, no) => {
        reader.onload = () => ok(String(reader.result));
        reader.onerror = no;
        reader.readAsDataURL(file);
      });
      const img = new Image();
      img.src = url;
      await img.decode();
      if (img.naturalWidth * img.naturalHeight > 16000000) throw Error();
      commit({
        ...plan,
        image: url.split(",")[1],
        drawing: { ...d, scale: 100, offset: { x: 0, y: 0 } },
      });
    } catch {
      report("Choose a readable image up to 16 megapixels.");
    } finally {
      pending(false);
    }
  }
  function coords(e: PointerEvent<SVGSVGElement>) {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    );
  }
  function world(p: Point, endpoints = true) {
    return snap(p, endpoints ? d : { ...d, segments: [] }, grid, scale * 11);
  }
  function down(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || busy || e.button !== 0) return;
    clearTrace();
    const point = coords(e);
    const target = e.target as SVGElement;
    const reader =
      target.closest<SVGGElement>("[data-checkpoint]")?.dataset.checkpoint;
    if (reader && (tool === "select" || tool === "rfid")) {
      mode("rfid");
      selectCheckpoint(reader);
      return;
    }
    if (tool === "rfid") {
      const hit = target.dataset.segment;
      if (hit !== undefined && checkpoint) {
        const index = Number(hit);
        patch({
          segments: placeCheckpoint(
            d.segments,
            checkpoint,
            index,
            checkpointParameter(d.segments[index], point),
          ),
        });
      }
      return;
    }
    if (tool === "signals") {
      const targetIndex =
        target.closest<SVGGElement>("[data-signal]")?.dataset.signal;
      if (targetIndex !== undefined) {
        selectSignal(Number(targetIndex));
        return;
      }
      if (point.x < 0 || point.y < 0 || point.x > d.width || point.y > d.height)
        return;
      const signals = [...(d.signals ?? [])],
        at = world(point, false);
      if (signals[signal]) signals[signal] = { ...signals[signal], at };
      else {
        const block = d.segments.find((s) => s.block)?.block;
        if (!block) {
          report("Assign a track block before placing signals.");
          return;
        }
        let n = signals.length + 1;
        const used = new Set(signals.map((s) => s.name.toLowerCase()));
        while (used.has("s" + n)) n++;
        selectSignal(signals.length);
        signals.push({ name: "S" + n, at, block });
      }
      patch({ signals });
      return;
    }
    if (tool === "blocks") {
      const index = target.dataset.segment;
      if (index !== undefined) {
        const i = Number(index);
        selectTracks((old) =>
          old.includes(i) ? old.filter((n) => n !== i) : [...old, i],
        );
      }
      return;
    }
    if (tool === "turnout") {
      const index =
        target.closest<SVGGElement>("[data-junction]")?.dataset.junction;
      if (index !== undefined) focusJoint(Number(index));
      show("Turnouts");
      return;
    }
    const part = target.dataset.part;
    if (tool === "pan" || part) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { point, start: plan, part: part ?? "pan", camera };
      return;
    }
    if (point.x < 0 || point.x > d.width || point.y < 0 || point.y > d.height)
      return;
    if (draw) {
      const p = world(point, points.length < 2);
      if (!points.length) {
        mark([p]);
        hover(p);
        return;
      }
      if (points.length === 1 && distance(p, points[0]) < 0.001) return;
      if (tool !== "straight" && points.length === 1) {
        mark([...points, p]);
        return;
      }
      const next: Segment = {
        a: points[0],
        b: points[1] ?? p,
        kind: tool,
        ...(tool === "straight" ? {} : { control: p }),
      };
      if (tool === "arc" && !geometry(next).radius) {
        report("Choose a third point off the straight line.");
        return;
      }
      patch({ segments: [...d.segments, next] });
      mode("select");
      pick(d.segments.length);
      return;
    }
    if (tool === "pin") {
      if (!pin) {
        show("Locations");
        report("Select a location to pin first.");
        return;
      }
      patch({ pins: { ...d.pins, [pin]: world(point, false) } });
      mode("select");
      show("Locations");
      return;
    }
    const marker =
      target.closest<SVGGElement>("[data-location]")?.dataset.location;
    if (marker) {
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { point, start: plan, part: "pin:" + marker, camera };

      pinId(marker);
      show("Locations");
      pick(undefined);
      return;
    }
    const index = target.dataset.segment;
    pick(index === undefined ? undefined : Number(index));
    if (index !== undefined) show("Plan");
  }
  function move(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary || busy) return;
    const a = drag.current;
    const p = coords(e);
    if (!a) {
      if (draw) hover(world(p, points.length < 2));
      return;
    }
    if (a.part === "pan") {
      view({
        ...camera,
        x: camera.x + a.point.x - p.x,
        y: camera.y + a.point.y - p.y,
      });
      return;
    }
    if (a.part.startsWith("pin:")) {
      const id = a.part.slice(4),
        origin = a.start.drawing.pins[id];
      const next = world(
        { x: origin.x + p.x - a.point.x, y: origin.y + p.y - a.point.y },
        false,
      );
      set({ ...plan, drawing: { ...d, pins: { ...d.pins, [id]: next } } });
      return;
    }
    if (selected === undefined) return;
    const source = a.start.drawing.segments;
    const old = source[selected];
    if (!old) return;
    const q = world(p, false);
    const segments =
      a.part === "control"
        ? source.map((s, i) => (i === selected ? { ...s, control: q } : s))
        : moveJoint(source, a.part === "a" ? old.a : old.b, q);
    set({ ...plan, drawing: { ...d, segments } });
  }
  function up(e: PointerEvent<SVGSVGElement>) {
    if (!e.isPrimary) return;
    const a = drag.current;
    drag.current = null;
    if (a && a.part !== "pan") commit(plan, a.start);
  }
  const preview: Segment | undefined =
    draw && points.length && cursor
      ? {
          kind: tool,
          a: points[0],
          b: points[1] ?? cursor,
          control: points[1] ? cursor : undefined,
        }
      : undefined;
  const help =
    tool === "rfid"
      ? checkpoint
        ? "Tap a rail to move the marker. Save the plan to keep changes."
        : "Choose a checkpoint, then tap the rail. Select a marker to inspect sightings."
      : tool === "signals"
        ? d.signals?.[signal]
          ? "Tap to move the selected signal or choose New signal to add another."
          : "Tap beside the track to add a simulated signal."
        : tool === "blocks"
          ? "Tap segments to select or deselect them. Split track first for partial coverage."
          : tool === "turnout"
            ? "Choose a marked joint. Normal connects the common and through legs. Reverse connects the branch."
            : draw
              ? !points.length
                ? "Choose the start point."
                : points.length === 1
                  ? "Choose the end point."
                  : tool === "arc"
                    ? "Choose a point on the arc."
                    : "Place the flex control handle."
              : tool === "pan"
                ? "Drag to pan."
                : tool === "pin"
                  ? "Select a location, then tap the plan to place it."
                  : segment
                    ? "Drag an endpoint or the orange curve handle."
                    : "Choose a track tool or select an existing segment.";
  const boxW = (d.width + unit * 32) / camera.zoom,
    boxH = (d.height + unit * 32) / camera.zoom;
  const measurement = segment && geometry(segment);
  const splitMark = segment && divide(segment, fraction / 100)?.mid;
  return (
    <>
      <PageHeading title="Track layout">
        <BoardButton equipment={equipment} layout={layout} />
        <Button disabled={busy} onClick={reload}>
          Reload
        </Button>
        <Button variant="primary" disabled={busy || !dirty} onClick={save}>
          <Save size={16} />
          Save plan
        </Button>
      </PageHeading>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy} className="planEditor">
        <div className="planMain">
          <div className="planTools">
            {tools.map(([id, text, Icon]) => (
              <Button
                key={id}
                aria-pressed={tool === id}
                onClick={() => mode(id)}
              >
                <Icon size={16} />
                {text}
              </Button>
            ))}
            <Button
              aria-label="Undo"
              disabled={!past.length && !points.length}
              onClick={back}
            >
              <Undo2 size={16} />
            </Button>
            <Button
              aria-label="Redo"
              disabled={!future.length}
              onClick={forward}
            >
              <Redo2 size={16} />
            </Button>
          </div>
          <div className="planHint">
            {help}
            {!!d.signals?.length && (
              <strong>
                {" "}
                · Simulated signals {dirty ? "" : "(live readings)"}
                {dirty
                  ? " · Draft shows Stop"
                  : monitor.warning
                    ? " · " + monitor.warning
                    : ""}
              </strong>
            )}
          </div>
          <svg
            ref={svg}
            className="planCanvas"
            aria-label="Physical track plan"
            data-tool={tool}
            viewBox={[
              d.width / 2 + camera.x - boxW / 2,
              d.height / 2 + camera.y - boxH / 2,
              boxW,
              boxH,
            ].join(" ")}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onPointerLeave={() => hover(undefined)}
          >
            <PlanScene
              plan={plan}
              layout={layout}
              grid={grid}
              zoom={camera.zoom}
              livePositions={
                tab === "Blocks" && !dirty
                  ? (monitor.positions ?? null)
                  : undefined
              }
              trains={tab === "Blocks" ? monitor.trains : undefined}
              signalMode={tool === "signals"}
              signalReadings={monitor.signals}
              selected={selected}
              blockLayer={
                tab === "Blocks" ? { readings: monitor.readings } : undefined
              }
              selection={selection}
              trace={trace?.segments.slice(0, count)}
              focus={tab === "Turnouts" ? focus : undefined}
              editing
              location={tab === "Locations" ? pin : ""}
            />
            <CheckpointMarkers
              segments={d.segments}
              scale={scale}
              active={tab === "RFID" ? checkpoint : ""}
              interactive={tool === "select" || tool === "rfid"}
            />
            {draw &&
              d.segments.map((s, i) => (
                <g key={i} pointerEvents="none">
                  {[s.a, s.b].map((p, n) => (
                    <circle
                      key={n}
                      cx={p.x}
                      cy={p.y}
                      r={scale * 4}
                      stroke="#fff"
                      strokeWidth={scale * 1.5}
                      fill="#006e63"
                    />
                  ))}
                </g>
              ))}
            {splitMark && !trace && (
              <circle
                pointerEvents="none"
                cx={splitMark.x}
                cy={splitMark.y}
                r={scale * 5}
                fill="#cf601d"
                stroke="white"
                strokeWidth={scale * 2}
              />
            )}
            {preview && (
              <path
                fill="none"
                stroke="#b95621"
                strokeWidth={scale * 4}
                strokeDasharray={scale * 7 + " " + scale * 4}
                d={geometry(preview).path}
              />
            )}
            {points.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={scale * 6} fill="#c96025" />
            ))}
            {segment &&
              tool === "select" &&
              [segment.a, segment.b].map((p, i) => (
                <text
                  key={i}
                  x={p.x}
                  y={p.y - scale * 14}
                  textAnchor="middle"
                  fontWeight="bold"
                  fontSize={scale * 15}
                  stroke="white"
                  strokeWidth={scale * 4}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {i ? "B" : "A"}
                </text>
              ))}
            {segment && tool === "select" && (
              <>
                {segment.control && (
                  <polyline
                    points={[segment.a, segment.control, segment.b]
                      .map((p) => p.x + "," + p.y)
                      .join(" ")}
                    fill="none"
                    stroke="#a65b20"
                    strokeWidth={scale * 1.5}
                    strokeDasharray={scale * 5 + " " + scale * 4}
                  />
                )}
                {(["a", "b", "control"] as const).map((part) => {
                  const p = segment[part];
                  return (
                    p && (
                      <circle
                        key={part}
                        data-part={part}
                        cx={p.x}
                        cy={p.y}
                        r={scale * 10}
                        stroke="#fff"
                        strokeWidth={scale * 2.5}
                        fill={part === "control" ? "#c6601c" : "#0a716f"}
                      />
                    )
                  );
                })}
              </>
            )}
          </svg>
          <div className="planTools">
            <Button
              aria-label="Zoom out"
              disabled={camera.zoom <= 1}
              onClick={() =>
                view({ ...camera, zoom: Math.max(1, camera.zoom / 1.5) })
              }
            >
              <Minus size={16} />
            </Button>
            {Math.round(camera.zoom * 100)}%
            <Button
              aria-label="Zoom in"
              disabled={camera.zoom >= 16}
              onClick={() =>
                view({ ...camera, zoom: Math.min(16, camera.zoom * 1.5) })
              }
            >
              <Plus size={16} />
            </Button>
            <Button onClick={() => view(base)}>
              <Scan size={16} />
              Fit
            </Button>
            <Button aria-pressed={grid} onClick={() => toggle(!grid)}>
              Snap grid
            </Button>
            <span>
              {d.segments.length} segments · {dirty ? "Unsaved" : "Saved"}
            </span>
          </div>
        </div>
        <aside>
          <div className="planTabs">
            {(["Plan", "Image", "Locations"] as const).map((t) => (
              <Button
                key={t}
                aria-pressed={tab === t}
                onClick={() => {
                  if (
                    tool === "rfid" ||
                    tool === "turnout" ||
                    tool === "signals" ||
                    tool === "blocks"
                  )
                    mode("select");
                  show(t);
                }}
              >
                {t}
              </Button>
            ))}
          </div>
          {tab === "RFID" && (
            <CheckpointPanel
              segments={d.segments}
              layout={layout}
              id={checkpoint}
              select={selectCheckpoint}
              change={(segments) => patch({ segments })}
            />
          )}
          {tab === "Signals" && (
            <SignalPanel
              drawing={d}
              index={signal}
              select={selectSignal}
              update={(signals) => patch({ signals })}
            />
          )}
          {tab === "Blocks" && (
            <BlockPanel
              drawing={d}
              monitor={monitor}
              revision={dirty ? undefined : saved.revision}
              selection={selection}
              select={selectTracks}
              change={(segments) => patch({ segments })}
            />
          )}
          {tab === "Turnouts" && (
            <TurnoutPanel
              drawing={d}
              focus={focus}
              select={focusJoint}
              update={(turnouts) => {
                const renamed = new Map(
                  turnouts.filter((t) => t.id).map((t) => [t.id, t.name]),
                );
                const signals = d.signals?.map((signal) => {
                  const t = d.turnouts?.find((t) => t.name === signal.turnout);
                  return t?.id && renamed.has(t.id)
                    ? { ...signal, turnout: renamed.get(t.id) }
                    : signal;
                });
                patch({ turnouts, signals });
              }}
            />
          )}
          {tab === "Plan" && (
            <>
              {segment && measurement && (
                <div className="planInspector">
                  <h2>
                    {segment.kind === "arc"
                      ? "Circular arc"
                      : segment.kind === "straight"
                        ? "Straight track"
                        : "Flex track"}
                  </h2>
                  <div>
                    Track {selected! + 1} · {measurement.length.toFixed(2)} in
                    {segment.block && (
                      <div>
                        {segment.block} · {segment.section || "No detector"}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Button onClick={() => follow(selected! * 2)}>
                      Trace A → B
                    </Button>
                    <Button onClick={() => follow(selected! * 2 + 1)}>
                      Trace B → A
                    </Button>
                  </div>
                  {trace && (
                    <>
                      <TraceResult trace={trace} />
                      <RouteBuilder
                        drawing={d}
                        trace={trace}
                        count={count}
                        trim={trim}
                        add={(route) =>
                          patch({ routes: [...(d.routes ?? []), route] })
                        }
                      />
                      <Button onClick={clearTrace}>Clear trace</Button>
                    </>
                  )}
                  <label>
                    Split point · {fraction}%
                    <input
                      type="range"
                      min={1}
                      max={99}
                      value={fraction}
                      onChange={(e) => {
                        clearTrace();
                        setFraction(e.target.valueAsNumber);
                      }}
                    />
                  </label>
                  <Button
                    onClick={() => {
                      const next = splitSegment(d, selected!, fraction / 100);
                      if (!next) {
                        report(
                          "Choose a different split point inside the plan.",
                        );
                        return;
                      }
                      patch(next);
                      cancel();
                    }}
                  >
                    Split track
                  </Button>
                  {measurement.radius ? (
                    <div>
                      Radius {measurement.radius.toFixed(2)} in ·{" "}
                      {measurement.degrees!.toFixed(1)}°
                    </div>
                  ) : (
                    segment.kind === "arc" && (
                      <div>Collinear points render straight.</div>
                    )
                  )}
                  {segment.kind === "arc" && (
                    <Radius
                      key={JSON.stringify(segment)}
                      segment={segment}
                      drawing={d}
                      update={(next) =>
                        patch({
                          segments: d.segments.map((s, i) =>
                            i === selected ? next : s,
                          ),
                        })
                      }
                    />
                  )}
                  <Button
                    variant="danger"
                    onClick={() => {
                      if (
                        (Object.keys(segment.checkpoints ?? {}).length > 0 ||
                          d.routes?.some((r) =>
                            r.entries.some(
                              (p) => Math.floor(p / 2) === selected,
                            ),
                          ) ||
                          d.turnouts?.some((t) =>
                            ports(t).some(
                              (p) => Math.floor(p / 2) === selected,
                            ),
                          )) &&
                        !confirm(
                          "Removing this segment also removes its RFID markers, turnout assignments and routes using this track. Continue?",
                        )
                      )
                        return;
                      patch(removeSegment(d, selected!));
                      cancel();
                    }}
                  >
                    <Trash2 size={15} />
                    Remove segment
                  </Button>
                </div>
              )}
              <SavedRoutes
                drawing={d}
                update={(routes) => {
                  const previous = d.routes ?? [];
                  const renamed = routes.length === previous.length
                    ? routes.findIndex((r, i) => r.name !== previous[i].name)
                    : -1;
                  if (renamed < 0) return patch({ routes });
                  const signals = d.signals?.map((s) =>
                    s.route === previous[renamed].name
                      ? { ...s, route: routes[renamed].name }
                      : s,
                  );
                  patch({ routes, signals });
                }}
              />
              <Dimensions
                key={[d.width, d.height, d.grid].join()}
                d={d}
                update={(fields) => {
                  patch(fields);
                  cancel();
                  view(base);
                }}
              />
              <p>
                Draw straight sections with two points. For an arc, pick both
                ends, then a point on the curve. Nearby endpoints snap together.
              </p>
            </>
          )}
          {tab === "Image" && (
            <>
              <h2>Tracing image</h2>
              <label>
                JPEG or PNG · up to 5 MiB
                <input
                  type="file"
                  accept="image/jpeg,image/png"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void upload(file);
                    e.target.value = "";
                  }}
                />
              </label>
              {plan.image ? (
                <>
                  <label>
                    Opacity · {d.opacity}%
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={d.opacity}
                      onChange={(e) =>
                        patch({ opacity: e.target.valueAsNumber })
                      }
                    />
                  </label>
                  <label>
                    Scale · {d.scale}%
                    <input
                      type="range"
                      min="1"
                      max="500"
                      value={d.scale}
                      onChange={(e) => patch({ scale: e.target.valueAsNumber })}
                    />
                  </label>
                  {(["x", "y"] as const).map((k) => (
                    <label key={k}>
                      {k === "x" ? "Horizontal" : "Vertical"} offset ·{" "}
                      {d.offset[k]} in
                      <input
                        type="range"
                        min={-d[k === "x" ? "width" : "height"]}
                        max={d[k === "x" ? "width" : "height"]}
                        step=".1"
                        value={d.offset[k]}
                        onChange={(e) =>
                          patch({
                            offset: {
                              ...d.offset,
                              [k]: e.target.valueAsNumber,
                            },
                          })
                        }
                      />
                    </label>
                  ))}
                  <Button onClick={() => commit({ ...plan, image: null })}>
                    Remove image
                  </Button>
                </>
              ) : (
                <p>
                  Upload an overhead photo or track plan, align it with the
                  table and trace the rails. The image keeps its proportions.
                </p>
              )}
            </>
          )}
          {tab === "Locations" && (
            <Locations
              equipment={equipment}
              layout={layout}
              refresh={refresh}
              pins={d.pins}
              pin={pin}
              pick={(id) => {
                pinId(id);
                mode("pin");
              }}
              unpin={(id) => {
                const pins = { ...d.pins };
                delete pins[id];
                patch({ pins });
                mode("select");
                show("Locations");
              }}
            />
          )}
        </aside>
      </fieldset>
    </>
  );
}
