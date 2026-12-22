import { useState, useRef, useLayoutEffect } from "react";
import { Maximize2, X, Scan, Minus, Plus } from "lucide-react";
import { Layer } from "./schematic";
import { Button } from "./ui";
import { trackBounds } from "./grid";
import { label, type Layout } from "./layoutModel";
import type { Equipment } from "./main";
type BoardProps = { layout: Layout; equipment: Equipment[] };

export function BoardButton(props: BoardProps) {
  const modal = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        disabled={!props.layout.locations.length}
        onClick={() => {
          modal.current?.showModal();
          setOpen(true);
        }}
      >
        <Maximize2 size={16} />
        Full screen
      </Button>
      <dialog
        ref={modal}
        className="layoutBoard"
        aria-label="Full screen track layout"
        onClose={() => setOpen(false)}
      >
        {open && <Board {...props} close={() => modal.current?.close()} />}
      </dialog>
    </>
  );
}

function Board({
  layout,
  equipment,
  close,
}: BoardProps & { close: () => void }) {
  const { locations, positions, tracks } = layout;
  const [id, setId] = useState("");
  const current = locations.find((l) => l.id === id);
  const located = positions.filter(
    (p) => p.locationId && (!id || p.locationId === id),
  );
  const roster = new Map(equipment.map((item) => [item.id, item]));
  const byId = new Map(locations.map((l) => [l.id, l.name]));
  return (
    <div className="boardBody">
      <div className="boardHeader">
        <h2>Track layout</h2>
        <Button onClick={close}>
          <X size={16} />
          Close
        </Button>
      </div>
      <BoardMap layout={layout} equipment={equipment} id={id} select={setId} />
      <div className="boardDetails">
        <label>
          Recorded equipment
          <select value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <p>
          Saved manual records only. Verify actual occupancy on the railroad.
        </p>
        {located.length === 0 && <p>No equipment recorded here.</p>}
        {located.map((p) => {
          const item = roster.get(p.equipmentId);
          return (
            <div className="boardRow" key={p.equipmentId}>
              <strong>{item ? label(item) : "Unlisted equipment"}</strong>
              <div>{byId.get(p.locationId)}</div>
            </div>
          );
        })}
        <h2>{current ? "Connecting tracks" : "Tracks"}</h2>
        {tracks
          .filter((t) => !current || t.a === id || t.b === id)
          .map((t) => (
            <div key={t.id} className="boardRow">
              <strong>
                <i className="railSwatch" style={{ background: t.color }} />
                {t.name || "Unnamed track"}
              </strong>
              <div>
                {byId.get(t.a)} ↔ {byId.get(t.b)}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}

export function BoardMap({
  layout,
  equipment,
  id,
  select,
  pins,
}: BoardProps & {
  id: string;
  select: (id: string) => void;
  pins?: Record<string, string>;
}) {
  const { locations, tracks } = layout;
  const area = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  const [scale, setScale] = useState<number>();
  const box = trackBounds(locations, tracks);
  const zoom = scale ?? fit;
  useLayoutEffect(() => {
    const el = area.current!;
    const observer = new ResizeObserver(() => {
      setFit(
        Math.min(2, el.clientWidth / box.width, el.clientHeight / box.height),
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [box.width, box.height]);

  useLayoutEffect(() => {
    const el = area.current;
    if (!id || !el) return;
    const node = Array.from(
      el.querySelectorAll<HTMLElement>("[data-location]"),
    ).find((n) => n.dataset.location === id);
    if (!node) return;
    const outer = el.getBoundingClientRect(),
      inner = node.getBoundingClientRect();
    el.scrollBy(
      inner.left + inner.width / 2 - outer.left - outer.width / 2,
      inner.top + inner.height / 2 - outer.top - outer.height / 2,
    );
  }, [id, zoom]);
  return (
    <div className="boardMap">
      <div className="boardZoom">
        <Button
          aria-label="Zoom out"
          disabled={zoom <= 0.015}
          onClick={() => setScale(Math.max(0.015, zoom / 1.25))}
        >
          <Minus size={15} />
        </Button>
        <Button aria-label="Reset zoom" onClick={() => setScale(1)}>
          {Math.round(zoom * 100)}%
        </Button>
        <Button
          aria-label="Zoom in"
          disabled={zoom >= 2}
          onClick={() => setScale(Math.min(2, zoom * 1.25))}
        >
          <Plus size={15} />
        </Button>
        <Button onClick={() => setScale(undefined)}>
          <Scan size={16} />
          Fit
        </Button>
      </div>
      <div
        ref={area}
        className="boardScroll"
        tabIndex={0}
        role="region"
        aria-label="Saved schematic"
      >
        <div
          style={{
            width: box.width * zoom,
            height: box.height * zoom,
            margin: "auto",
            flexShrink: 0,
            overflow: "clip",
          }}
        >
          <div
            style={{
              width: box.width,
              transform: "scale(" + zoom + ")",
              transformOrigin: "top left",
            }}
          >
            <Layer
              equipment={equipment}
              layout={layout}
              {...box}
              select={(p) => select(p.id === id ? "" : p.id)}
              pins={pins}
              highlight={[id]}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
